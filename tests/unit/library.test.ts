import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { INITIAL_FEN, parsePgn, validateFen } from '@/core/xiangqi';
import {
  buildMoveTreeFromLibraryItem,
  unpackLibraryPack,
} from '@/library/libraryLoader';
import type { LibraryCatalog, LibraryPackFile } from '@/library/types';

const LIBRARY_DIR = path.resolve(process.cwd(), 'public/library');

describe('Built-in Xiangqi Library (CCPD)', () => {
  it('parses legacy PGN headers containing unescaped inner ASCII quotes', () => {
    const pgn = `[Game "Chinese Chess"]
[Event "首屆"味極王杯"象棋精英賽 004"]
[Red "許銀川"]
[Black "熊學元"]
[Result "1-0"]

1. 炮二平五 馬８進７ 1-0`;

    const parsed = parsePgn(pgn);
    expect(parsed.headers.Event).toBe('首屆"味極王杯"象棋精英賽 004');
    expect(parsed.headers.Red).toBe('許銀川');
    expect(parsed.tree.getMainLine()).toHaveLength(3);
  });

  it(
    'catalog.json references valid deduplicated packs with CC BY 4.0 attribution',
    () => {
      const catalogPath = path.join(LIBRARY_DIR, 'catalog.json');
      expect(fs.existsSync(catalogPath)).toBe(true);

      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as LibraryCatalog;
      expect(catalog.version).toBe(1);
      expect(catalog.sources.some((s) => s.id === 'ccpd' && s.license === 'CC BY 4.0')).toBe(true);
      expect(catalog.sources.some((s) => s.id === 'classical-pd')).toBe(true);
      expect(catalog.packs.length).toBeGreaterThanOrEqual(24);

      const matchKeys = new Set<string>();
      let totalItems = 0;

      for (const meta of catalog.packs) {
        const packPath = path.join(LIBRARY_DIR, meta.file);
        expect(fs.existsSync(packPath), `Missing pack file ${meta.file}`).toBe(true);
        const pack = JSON.parse(fs.readFileSync(packPath, 'utf8')) as LibraryPackFile;
        expect(pack.id).toBe(meta.id);
        expect(pack.category).toBe(meta.category);
        expect(pack.items.length).toBe(meta.count);
        totalItems += pack.items.length;

        if (meta.category === 'opening') {
          expect(meta.customFenCount).toBe(0);
        }

        // Every single item across all packs must have a legal Xiangqi starting FEN
        for (const tuple of pack.items) {
          const startFen = tuple[6] || INITIAL_FEN;
          const validation = validateFen(startFen);
          expect(
            validation.valid,
            `Invalid starting FEN in ${meta.id} (${tuple[0]}): ${validation.errors.map((e) => e.code).join(', ')}`,
          ).toBe(true);
        }

        // Verify zero duplicate (fen + moves) across all Master/AI match packs
        if (meta.category === 'matches') {
          for (const tuple of pack.items) {
            const key = `${tuple[6]}|${tuple[7]}`;
            expect(matchKeys.has(key), `Duplicate match in ${meta.id}`).toBe(false);
            matchKeys.add(key);
          }
        }
      }

      expect(totalItems).toBeGreaterThan(33_000);
    },
    15_000,
  );

  it('reconstructs sampled branching classical manual variation trees cleanly', () => {
    const catalog = JSON.parse(
      fs.readFileSync(path.join(LIBRARY_DIR, 'catalog.json'), 'utf8'),
    ) as LibraryCatalog;

    const classicalPacks = catalog.packs.filter((p) => p.category === 'classical');
    expect(classicalPacks).toHaveLength(12);

    let totalBranchingCount = 0;
    let verifiedSamples = 0;

    for (const meta of classicalPacks) {
      const pack = JSON.parse(
        fs.readFileSync(path.join(LIBRARY_DIR, meta.file), 'utf8'),
      ) as LibraryPackFile;
      const items = unpackLibraryPack(pack);
      const branching = items.filter((item) => item.hasVariations);
      totalBranchingCount += branching.length;

      // Sample up to 3 branching items per classical pack so CI stays fast
      for (const item of branching.slice(0, 3)) {
        const tree = buildMoveTreeFromLibraryItem(item);
        expect(tree.getCurrentNode().id).toBe('root');
        expect(tree.getMainLine().length - 1).toBe(item.plyCount);
        const serialized = tree.serialize();
        const hasBranchNode = Object.values(serialized.nodes).some((n) => n.children.length > 1);
        expect(hasBranchNode, `Expected branch node in ${item.id}`).toBe(true);
        verifiedSamples += 1;
      }
    }

    expect(totalBranchingCount).toBeGreaterThan(500);
    expect(verifiedSamples).toBeGreaterThanOrEqual(15);
  });

  // Exhaustive full-corpus reconstruction (~4-8s); run manually via VERIFY_FULL_LIBRARY=1 npm test
  it.runIf(process.env.VERIFY_FULL_LIBRARY === '1')(
    'reconstructs every single classical manual variation tree cleanly (exhaustive)',
    () => {
      const catalog = JSON.parse(
        fs.readFileSync(path.join(LIBRARY_DIR, 'catalog.json'), 'utf8'),
      ) as LibraryCatalog;

      for (const meta of catalog.packs.filter((p) => p.category === 'classical')) {
        const pack = JSON.parse(
          fs.readFileSync(path.join(LIBRARY_DIR, meta.file), 'utf8'),
        ) as LibraryPackFile;
        for (const item of unpackLibraryPack(pack)) {
          const tree = buildMoveTreeFromLibraryItem(item);
          expect(tree.getCurrentNode().id).toBe('root');
          expect(tree.getMainLine().length - 1).toBe(item.plyCount);
        }
      }
    },
    30_000,
  );

  it('unpacks items and reconstructs legal MoveTrees positioned at root across every pack', () => {
    const catalog = JSON.parse(
      fs.readFileSync(path.join(LIBRARY_DIR, 'catalog.json'), 'utf8'),
    ) as LibraryCatalog;

    for (const meta of catalog.packs) {
      const pack = JSON.parse(
        fs.readFileSync(path.join(LIBRARY_DIR, meta.file), 'utf8'),
      ) as LibraryPackFile;
      const items = unpackLibraryPack(pack);
      expect(items.length).toBe(meta.count);

      // Test first, middle, and last item of every pack
      const indices = new Set([0, Math.floor(items.length / 2), items.length - 1]);
      for (const idx of indices) {
        const item = items[idx]!;
        const tree = buildMoveTreeFromLibraryItem(item);
        expect(tree.getCurrentNode().id).toBe('root');
        expect(tree.getRoot().fen).toBe(item.initialFen);
        expect(tree.getMainLine().length - 1).toBe(item.plyCount);
      }
    }
  });
});
