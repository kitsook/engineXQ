#!/usr/bin/env npx tsx
/**
 * Builds deduplicated, rule-validated compact UTF-8 JSON packs for 13 authentic
 * Ming/Qing Dynasty Public Domain classical Xiangqi manuals from .xqf sources
 * (stripping modern annotations) into public/library/classical/ and merges them
 * into public/library/catalog.json.
 *
 * Usage:
 *   npx tsx scripts/build-classical-library.ts <path-to-古谱篇-directory>
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { applyMove } from '../src/core/xiangqi/board.ts';
import { parseFen, validateFen } from '../src/core/xiangqi/fen.ts';
import { parseMove } from '../src/core/xiangqi/notation.ts';
import { INITIAL_FEN } from '../src/core/xiangqi/types.ts';
import { parseXqf, type XqfMoveNode } from './lib/xqfParser.ts';

type CompactLibraryTuple = [
  title: string,
  red: string,
  black: string,
  date: string,
  result: string,
  ecco: string,
  fen: string,
  moves: string,
  subgroup: string,
];

interface ClassicalBookSpec {
  id: string;
  file: string;
  labelKey: string;
  era: string;
  folders: { dirName: string; subgroupPrefix?: string }[];
}

interface ParsedClassicalEntry {
  title: string;
  date: string;
  result: string;
  fen: string; // "" for INITIAL_FEN
  moves: string; // linear concatenated ICCS or parenthesized ICCS tree
  subgroup: string;
  nodeCount: number;
  sortKey: string;
}

const sourceRoot = process.argv[2];
if (!sourceRoot) {
  console.error('Usage: npx tsx scripts/build-classical-library.ts <path-to-古谱篇-directory>');
  process.exit(1);
}

if (!fs.existsSync(sourceRoot)) {
  console.error(`Directory not found: ${sourceRoot}`);
  process.exit(1);
}

const BOOKS: ClassicalBookSpec[] = [
  {
    id: 'classical-shiqing-yaqu',
    file: 'classical/shiqing-yaqu.json',
    labelKey: 'classicalShiqingYaqu',
    era: '1570',
    folders: [{ dirName: '02《适情雅趣》550局全本' }],
  },
  {
    id: 'classical-juzhongmi',
    file: 'classical/juzhongmi.json',
    labelKey: 'classicalJuzhongmi',
    era: '1632',
    folders: [{ dirName: '03《橘中秘》朱晋桢' }],
  },
  {
    id: 'classical-meihuapu',
    file: 'classical/meihuapu.json',
    labelKey: 'classicalMeihuapu',
    era: '1692',
    folders: [
      { dirName: '01《梅花谱》王再越' },
      { dirName: '00《反梅花谱》巴吉人', subgroupPrefix: '反梅花谱' },
    ],
  },
  {
    id: 'classical-baiju',
    file: 'classical/baiju.json',
    labelKey: 'classicalBaiju',
    era: '1801',
    folders: [{ dirName: '05《百局象棋谱》三乐居士' }],
  },
  {
    id: 'classical-zhuxiangzhai',
    file: 'classical/zhuxiangzhai.json',
    labelKey: 'classicalZhuxiangzhai',
    era: '1804',
    folders: [{ dirName: '竹香斋象戏谱 张乔栋' }],
  },
  {
    id: 'classical-xinwu',
    file: 'classical/xinwu.json',
    labelKey: 'classicalXinwu',
    era: '1800',
    folders: [{ dirName: '10《心武残编》薛丙' }],
  },
  {
    id: 'classical-zichudonglai',
    file: 'classical/zichudonglai.json',
    labelKey: 'classicalZichudonglai',
    era: 'Ming',
    folders: [{ dirName: '04《自出洞来无敌手》' }],
  },
  {
    id: 'classical-jinpeng',
    file: 'classical/jinpeng.json',
    labelKey: 'classicalJinpeng',
    era: '1570',
    folders: [{ dirName: '金鹏十八变' }],
  },
  {
    id: 'classical-meihuaquan',
    file: 'classical/meihuaquan.json',
    labelKey: 'classicalMeihuaquan',
    era: 'Qing',
    folders: [{ dirName: '梅花泉' }],
  },
  {
    id: 'classical-yuanshen',
    file: 'classical/yuanshen.json',
    labelKey: 'classicalYuanshen',
    era: '1808',
    folders: [{ dirName: '渊深海阔' }],
  },
  {
    id: 'classical-xiangjuhuicun',
    file: 'classical/xiangjuhuicun.json',
    labelKey: 'classicalXiangjuhuicun',
    era: '1877',
    folders: [{ dirName: '象局汇存' }],
  },
  {
    id: 'classical-lanke',
    file: 'classical/lanke.json',
    labelKey: 'classicalLanke',
    era: 'Ming/Qing',
    folders: [{ dirName: '07《烂柯神机》' }],
  },
];

function collectXqfFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectXqfFiles(full, acc);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.xqf')) {
      acc.push(full);
    }
  }
  return acc;
}

/**
 * Recursively validates every move in an XQF tree against engineXQ rules,
 * pruning any illegal trailing/variation nodes and deduplicating identical sibling moves.
 */
function sanitizeTree(
  board: ReturnType<typeof parseFen>,
  nodes: XqfMoveNode[],
): { clean: XqfMoveNode[]; nodeCount: number; hasBranch: boolean } {
  const clean: XqfMoveNode[] = [];
  const seenIccs = new Set<string>();
  let nodeCount = 0;
  let hasBranch = false;

  for (const node of nodes) {
    if (seenIccs.has(node.iccs)) continue;
    const mv = parseMove(board, node.iccs);
    if (!mv) continue;
    seenIccs.add(node.iccs);

    const nextBoard = applyMove(board, mv);
    const sub = sanitizeTree(nextBoard, node.children);
    clean.push({ iccs: node.iccs, children: sub.clean });
    nodeCount += 1 + sub.nodeCount;
    if (sub.hasBranch) hasBranch = true;
  }

  if (clean.length > 1) hasBranch = true;
  return { clean, nodeCount, hasBranch };
}

function serializeLinear(nodes: XqfMoveNode[]): string {
  const parts: string[] = [];
  let curr = nodes;
  while (curr.length > 0) {
    const main = curr[0]!;
    parts.push(main.iccs);
    curr = main.children;
  }
  return parts.join('');
}

function serializeVariationTree(siblings: XqfMoveNode[], out: string[]): void {
  if (siblings.length === 0) return;
  const main = siblings[0]!;
  out.push(main.iccs);
  for (let i = 1; i < siblings.length; i++) {
    const varTokens: string[] = [];
    serializeVariationTree([siblings[i]!], varTokens);
    out.push(`(${varTokens.join(' ')})`);
  }
  if (main.children.length > 0) {
    serializeVariationTree(main.children, out);
  }
}

function cleanSubgroupName(raw: string): string {
  return raw
    .replace(/^\d+(?=[卷“])/, '')
    .replace(/^《[^》]+》/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanFileTitle(filePath: string): string {
  const base = path.basename(filePath).replace(/\.xqf$/i, '');
  return base.replace(/\s+/g, ' ').trim();
}

const outRoot = path.resolve(process.cwd(), 'public/library');
const classicalOutDir = path.join(outRoot, 'classical');
fs.mkdirSync(classicalOutDir, { recursive: true });

let totalItems = 0;
let totalRawBytes = 0;
let totalGzBytes = 0;
let totalWithVars = 0;

const classicalPackMetas = BOOKS.map((book) => {
  const deduped = new Map<string, ParsedClassicalEntry>();

  for (const folderSpec of book.folders) {
    const folderDir = path.join(sourceRoot, folderSpec.dirName);
    if (!fs.existsSync(folderDir)) {
      console.warn(`  Warning: folder not found: ${folderDir}`);
      continue;
    }

    const files = collectXqfFiles(folderDir).sort((a, b) => a.localeCompare(b, 'zh'));
    for (const file of files) {
      let parsed;
      try {
        parsed = parseXqf(fs.readFileSync(file));
      } catch {
        continue;
      }

      if (!validateFen(parsed.initialFen).valid) continue;
      if (parsed.rootMoves.length === 0) continue;

      const board = parseFen(parsed.initialFen);
      const { clean, nodeCount, hasBranch } = sanitizeTree(board, parsed.rootMoves);
      if (clean.length === 0 || nodeCount === 0) continue;

      let movesStr: string;
      if (!hasBranch) {
        movesStr = serializeLinear(clean);
      } else {
        const tokens: string[] = [];
        serializeVariationTree(clean, tokens);
        movesStr = tokens.join(' ');
      }

      const relDir = path.relative(folderDir, path.dirname(file));
      const rawSub = relDir && relDir !== '.' ? relDir.split(path.sep)[0]! : '';
      const subgroup = folderSpec.subgroupPrefix
        ? rawSub
          ? `${folderSpec.subgroupPrefix} · ${cleanSubgroupName(rawSub)}`
          : folderSpec.subgroupPrefix
        : cleanSubgroupName(rawSub);

      const title = cleanFileTitle(file) || parsed.title;
      const fen = parsed.initialFen === INITIAL_FEN ? '' : parsed.initialFen;
      const key = `${fen}|${movesStr}`;
      const relSort = path.relative(folderDir, file);

      const entry: ParsedClassicalEntry = {
        title,
        date: book.era,
        result: parsed.result,
        fen,
        moves: movesStr,
        subgroup,
        nodeCount,
        sortKey: `${folderSpec.subgroupPrefix ? '1' : '0'}:${relSort}`,
      };

      const existing = deduped.get(key);
      if (!existing || entry.nodeCount > existing.nodeCount) {
        deduped.set(key, entry);
      }
    }
  }

  const sorted = [...deduped.values()].sort((a, b) =>
    a.sortKey.localeCompare(b.sortKey, 'zh', { numeric: true }),
  );

  const tuples: CompactLibraryTuple[] = sorted.map((e) => [
    e.title,
    '',
    '',
    e.date,
    e.result,
    '',
    e.fen,
    e.moves,
    e.subgroup,
  ]);

  const payload = {
    version: 1,
    id: book.id,
    category: 'classical' as const,
    source: 'classical-pd',
    items: tuples,
  };

  const json = JSON.stringify(payload);
  fs.writeFileSync(path.join(outRoot, book.file), json, 'utf8');

  const rawBytes = Buffer.byteLength(json, 'utf8');
  const gzBytes = zlib.gzipSync(json, { level: 9 }).length;
  const customFenCount = sorted.filter((e) => Boolean(e.fen)).length;
  const varCount = sorted.filter((e) => e.moves.includes('(')).length;

  totalItems += tuples.length;
  totalRawBytes += rawBytes;
  totalGzBytes += gzBytes;
  totalWithVars += varCount;

  const subgroupCounts = new Map<string, number>();
  for (const e of sorted) {
    if (!e.subgroup) continue;
    subgroupCounts.set(e.subgroup, (subgroupCounts.get(e.subgroup) ?? 0) + 1);
  }
  const subgroups = [...subgroupCounts.entries()].map(([id, count]) => ({ id, count }));

  console.log(
    `  ${book.file.padEnd(32)} ${String(tuples.length).padStart(4)} items (${String(varCount).padStart(3)} vars) | ${(rawBytes / 1024).toFixed(1).padStart(6)} KB | gz ${(gzBytes / 1024).toFixed(1).padStart(5)} KB`,
  );

  return {
    id: book.id,
    category: 'classical' as const,
    source: 'classical-pd',
    file: book.file,
    labelKey: book.labelKey,
    count: tuples.length,
    customFenCount,
    bytes: rawBytes,
    subgroups,
  };
});

// Merge into public/library/catalog.json preserving all non-classical sources & packs
const catalogPath = path.join(outRoot, 'catalog.json');
const existingCatalog = fs.existsSync(catalogPath)
  ? (JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
      version: number;
      sources: Array<{ id: string; [k: string]: unknown }>;
      packs: Array<{ source: string; [k: string]: unknown }>;
    })
  : { version: 1, sources: [], packs: [] };

const classicalSource = {
  id: 'classical-pd',
  name: 'Ming & Qing Classical Xiangqi Manuals (古譜)',
  license: 'Public Domain (MIT-licensed XQF source archive)',
  licenseUrl: 'https://github.com/zfdang/chinese-chess-fish-android/blob/main/LICENSE',
  attribution: 'Historical Ming/Qing treatises (1570–1877); XQF archive via chinese-chess-fish-android',
  url: 'https://github.com/zfdang/chinese-chess-fish-android',
};

const mergedCatalog = {
  version: 1,
  sources: [
    ...existingCatalog.sources.filter((s) => s.id !== 'classical-pd'),
    classicalSource,
  ],
  packs: [
    ...existingCatalog.packs.filter((p) => p.source !== 'classical-pd'),
    ...classicalPackMetas,
  ],
};

fs.writeFileSync(catalogPath, `${JSON.stringify(mergedCatalog, null, 2)}\n`, 'utf8');

console.log('\n=== CLASSICAL SUMMARY ===');
console.log(
  `  Total unique valid items: ${totalItems} (${totalWithVars} with variation trees) | Total JSON: ${(totalRawBytes / 1024).toFixed(1)} KB | Total gzip: ${(totalGzBytes / 1024).toFixed(1)} KB`,
);
