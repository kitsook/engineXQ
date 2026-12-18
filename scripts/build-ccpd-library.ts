#!/usr/bin/env npx tsx
/**
 * Builds deduplicated, compact UTF-8 JSON library packs from the
 * Chinese Chess Practical Dataset (CCPD, CC BY 4.0) into public/library/.
 *
 * Usage:
 *   npx tsx scripts/build-ccpd-library.ts <path-to-ccpd-repo>
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { validateFen } from '../src/core/xiangqi/fen.ts';
import { parsePgn } from '../src/core/xiangqi/pgn.ts';
import { INITIAL_FEN } from '../src/core/xiangqi/types.ts';

type LibraryCategoryId =
  | 'checkmate'
  | 'endgame'
  | 'midgame'
  | 'opening'
  | 'tactics'
  | 'matches';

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

interface ParsedEntry {
  title: string;
  red: string;
  black: string;
  date: string;
  result: string;
  ecco: string;
  fen: string; // "" for INITIAL_FEN
  moves: string; // concatenated 4-char ICCS moves
  subgroup: string;
  score: number; // metadata richness score for deduplication
}

interface PackDefinition {
  id: string;
  category: LibraryCategoryId;
  file: string;
  labelKey: string;
  items: ParsedEntry[];
}

const sourceRoot = process.argv[2];
if (!sourceRoot) {
  console.error('Usage: npx tsx scripts/build-ccpd-library.ts <path-to-ccpd-repo>');
  process.exit(1);
}

const datasetDir = path.join(sourceRoot, 'Dataset');
if (!fs.existsSync(datasetDir)) {
  console.error(`Dataset directory not found at ${datasetDir}`);
  process.exit(1);
}

const outRoot = path.resolve(process.cwd(), 'public/library');
const ccpdOutDir = path.join(outRoot, 'ccpd');
fs.mkdirSync(ccpdOutDir, { recursive: true });

const decBig5 = new TextDecoder('big5');
const decUtf8Fatal = new TextDecoder('utf-8', { fatal: true });

function decodePgn(buf: Buffer): string {
  try {
    return decUtf8Fatal.decode(buf);
  } catch {
    return decBig5.decode(buf);
  }
}

function cleanText(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim();
}

function normalizeResult(raw: string | undefined): string {
  const r = cleanText(raw);
  if (r === '1-0' || r === '0-1' || r === '1/2-1/2' || r === '*') return r;
  return '*';
}

function collectPgnFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectPgnFiles(full, acc);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pgn')) {
      acc.push(full);
    }
  }
  return acc;
}

function metadataRichness(e: Omit<ParsedEntry, 'score'>): number {
  let s = 0;
  if (e.title) s += Math.min(e.title.length, 40) / 10;
  if (e.red) s += 3;
  if (e.black) s += 3;
  if (e.date) s += 2;
  if (e.ecco) s += 2;
  if (e.result !== '*') s += 1;
  return s;
}

function parseSingleFile(
  filePath: string,
  subgroup: string,
  forceInitialFen = false,
): ParsedEntry | null {
  const buf = fs.readFileSync(filePath);
  let raw = decodePgn(buf);
  if (forceInitialFen) {
    // Repair upstream CCPD opening PGNs whose [FEN] accidentally dropped/corrupted 1 piece
    raw = raw.replace(/^\[FEN\s+".*"\]/m, `[FEN "${INITIAL_FEN}"]`);
  }
  try {
    const parsed = parsePgn(raw);
    const rootFen = parsed.tree.getRoot().fen;
    if (!validateFen(rootFen).valid) return null;

    const mainLine = parsed.tree.getMainLine();
    if (mainLine.length <= 1) return null; // skip 0-move files

    const moves = mainLine
      .slice(1)
      .map((n) => n.iccs ?? '')
      .join('');
    if (!moves || moves.length % 4 !== 0) return null;

    const fen = rootFen === INITIAL_FEN ? '' : rootFen;
    const title = cleanText(parsed.headers.Event);
    const red = cleanText(parsed.headers.Red);
    const black = cleanText(parsed.headers.Black);
    const date = cleanText(parsed.headers.Date);
    const result = normalizeResult(parsed.headers.Result);
    const ecco = cleanText(parsed.headers.ECCO).toUpperCase();

    const base = { title, red, black, date, result, ecco, fen, moves, subgroup };
    return { ...base, score: metadataRichness(base) };
  } catch {
    return null;
  }
}

function dedupeMerge(map: Map<string, ParsedEntry>, entry: ParsedEntry, preferSubgroup = false): void {
  const key = `${entry.fen}|${entry.moves}`;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, entry);
    return;
  }
  if (entry.score > existing.score) {
    map.set(key, {
      ...entry,
      title: entry.title || existing.title,
      red: entry.red || existing.red,
      black: entry.black || existing.black,
      date: entry.date || existing.date,
      ecco: entry.ecco || existing.ecco,
      result: entry.result !== '*' ? entry.result : existing.result,
      subgroup: preferSubgroup ? entry.subgroup || existing.subgroup : existing.subgroup || entry.subgroup,
    });
  } else {
    if (!existing.title && entry.title) existing.title = entry.title;
    if (!existing.red && entry.red) existing.red = entry.red;
    if (!existing.black && entry.black) existing.black = entry.black;
    if (!existing.date && entry.date) existing.date = entry.date;
    if (!existing.ecco && entry.ecco) existing.ecco = entry.ecco;
    if (existing.result === '*' && entry.result !== '*') existing.result = entry.result;
    if (preferSubgroup && entry.subgroup) existing.subgroup = entry.subgroup;
  }
}

function processFlatCategory(
  folderName: string,
  assignSubgroup: (entry: ParsedEntry) => string,
  forceInitialFen = false,
): { items: ParsedEntry[]; rawCount: number; skippedCount: number } {
  const dir = path.join(datasetDir, folderName);
  const files = collectPgnFiles(dir).sort();
  const deduped = new Map<string, ParsedEntry>();
  let skipped = 0;

  for (const file of files) {
    const parsed = parseSingleFile(file, '', forceInitialFen);
    if (!parsed) {
      skipped++;
      continue;
    }
    parsed.subgroup = assignSubgroup(parsed);
    dedupeMerge(deduped, parsed);
  }

  return {
    items: [...deduped.values()],
    rawCount: files.length,
    skippedCount: skipped,
  };
}

console.log('Parsing study & puzzle categories...');

const checkmateRes = processFlatCategory('殺局_殺法_練習題', (e) =>
  e.fen ? 'drill' : 'full-game',
);
const endgameRes = processFlatCategory('殘局', () => 'practical');
const midgameRes = processFlatCategory('中局', (e) => (e.fen ? 'position' : 'full-game'));
const openingRes = processFlatCategory('開局', (e) => (e.ecco ? e.ecco[0]! : 'other'), true);
const tacticsRes = processFlatCategory('全盤戰術', (e) => (e.ecco ? e.ecco[0]! : 'other'));

console.log('Parsing & deduplicating 對局 (Master & Computer Matches)...');
const matchesDir = path.join(datasetDir, '對局');
const matchFiles = collectPgnFiles(matchesDir).sort();
const matchMap = new Map<string, ParsedEntry>();
let matchSkipped = 0;

for (const file of matchFiles) {
  const rel = path.relative(matchesDir, file);
  const parts = rel.split(path.sep);
  let subgroup = '';
  let isComputer = false;
  if (parts[0] === '電腦對局') {
    isComputer = true;
    subgroup = parts[1] === '人機賽' ? 'ai-hvm' : 'ai-mvm';
  } else if (parts[1] === '以賽事分類' && parts[2]) {
    subgroup = parts[2];
  } else if (parts[1] === '以棋手分類' && parts[2]) {
    subgroup = parts[2];
  } else if (parts[1] === '以開局分類' && parts[2]) {
    subgroup = parts[2];
  }

  const parsed = parseSingleFile(file, subgroup);
  if (!parsed) {
    matchSkipped++;
    continue;
  }
  // Preserve computer match classification over master tags if a game appears in both
  dedupeMerge(matchMap, parsed, isComputer);
}

const matchAi: ParsedEntry[] = [];
const matchA: ParsedEntry[] = [];
const matchB: ParsedEntry[] = [];
const matchC1: ParsedEntry[] = [];
const matchC2: ParsedEntry[] = [];
const matchD: ParsedEntry[] = [];
const matchE: ParsedEntry[] = [];

for (const entry of matchMap.values()) {
  if (entry.subgroup === 'ai-hvm' || entry.subgroup === 'ai-mvm') {
    matchAi.push(entry);
    continue;
  }
  const ecco = entry.ecco;
  const letter = ecco[0] ?? '';
  if (letter === 'A') {
    matchA.push(entry);
  } else if (letter === 'B') {
    matchB.push(entry);
  } else if (letter === 'C') {
    const num = Number.parseInt(ecco.slice(1), 10);
    if (!Number.isNaN(num) && num >= 50) {
      matchC2.push(entry);
    } else {
      matchC1.push(entry);
    }
  } else if (letter === 'D') {
    matchD.push(entry);
  } else if (letter === 'E') {
    matchE.push(entry);
  } else {
    matchA.push(entry);
  }
}

const packs: PackDefinition[] = [
  {
    id: 'ccpd-checkmate',
    category: 'checkmate',
    file: 'ccpd/checkmate.json',
    labelKey: 'checkmate',
    items: checkmateRes.items,
  },
  {
    id: 'ccpd-endgame',
    category: 'endgame',
    file: 'ccpd/endgame.json',
    labelKey: 'endgame',
    items: endgameRes.items,
  },
  {
    id: 'ccpd-midgame',
    category: 'midgame',
    file: 'ccpd/midgame.json',
    labelKey: 'midgame',
    items: midgameRes.items,
  },
  {
    id: 'ccpd-opening',
    category: 'opening',
    file: 'ccpd/opening.json',
    labelKey: 'opening',
    items: openingRes.items,
  },
  {
    id: 'ccpd-tactics',
    category: 'tactics',
    file: 'ccpd/tactics.json',
    labelKey: 'tactics',
    items: tacticsRes.items,
  },
  {
    id: 'ccpd-matches-ai',
    category: 'matches',
    file: 'ccpd/matches-ai.json',
    labelKey: 'matchesAi',
    items: matchAi,
  },
  {
    id: 'ccpd-matches-ecco-a',
    category: 'matches',
    file: 'ccpd/matches-ecco-a.json',
    labelKey: 'matchesEccoA',
    items: matchA,
  },
  {
    id: 'ccpd-matches-ecco-b',
    category: 'matches',
    file: 'ccpd/matches-ecco-b.json',
    labelKey: 'matchesEccoB',
    items: matchB,
  },
  {
    id: 'ccpd-matches-ecco-c1',
    category: 'matches',
    file: 'ccpd/matches-ecco-c1.json',
    labelKey: 'matchesEccoC1',
    items: matchC1,
  },
  {
    id: 'ccpd-matches-ecco-c2',
    category: 'matches',
    file: 'ccpd/matches-ecco-c2.json',
    labelKey: 'matchesEccoC2',
    items: matchC2,
  },
  {
    id: 'ccpd-matches-ecco-d',
    category: 'matches',
    file: 'ccpd/matches-ecco-d.json',
    labelKey: 'matchesEccoD',
    items: matchD,
  },
  {
    id: 'ccpd-matches-ecco-e',
    category: 'matches',
    file: 'ccpd/matches-ecco-e.json',
    labelKey: 'matchesEccoE',
    items: matchE,
  },
];

let totalItems = 0;
let totalRawBytes = 0;
let totalGzBytes = 0;

const catalogPacks = packs.map((pack) => {
  // Sort deterministically: custom FEN drills first for checkmate/midgame, then by date desc / title
  const sorted = [...pack.items].sort((a, b) => {
    if (pack.category === 'checkmate' || pack.category === 'midgame') {
      const aCustom = a.fen ? 0 : 1;
      const bCustom = b.fen ? 0 : 1;
      if (aCustom !== bCustom) return aCustom - bCustom;
      return a.moves.length - b.moves.length || a.title.localeCompare(b.title);
    }
    if (pack.category === 'endgame') {
      return a.moves.length - b.moves.length || a.title.localeCompare(b.title);
    }
    if (pack.category === 'opening') {
      return a.ecco.localeCompare(b.ecco) || a.title.localeCompare(b.title);
    }
    return b.date.localeCompare(a.date) || a.title.localeCompare(b.title);
  });

  const tuples: CompactLibraryTuple[] = sorted.map((e) => [
    e.title,
    e.red,
    e.black,
    e.date,
    e.result,
    e.ecco,
    e.fen,
    e.moves,
    e.subgroup,
  ]);

  const payload = {
    version: 1,
    id: pack.id,
    category: pack.category,
    source: 'ccpd',
    items: tuples,
  };

  const json = JSON.stringify(payload);
  const outPath = path.join(outRoot, pack.file);
  fs.writeFileSync(outPath, json, 'utf8');

  const rawBytes = Buffer.byteLength(json, 'utf8');
  const gzBytes = zlib.gzipSync(json, { level: 9 }).length;
  totalItems += tuples.length;
  totalRawBytes += rawBytes;
  totalGzBytes += gzBytes;

  const customFenCount = sorted.filter((e) => Boolean(e.fen)).length;
  const subgroupCounts = new Map<string, number>();
  for (const e of sorted) {
    if (!e.subgroup) continue;
    subgroupCounts.set(e.subgroup, (subgroupCounts.get(e.subgroup) ?? 0) + 1);
  }
  const subgroups = [...subgroupCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([id, count]) => ({ id, count }));

  console.log(
    `  ${pack.file.padEnd(28)} ${String(tuples.length).padStart(5)} items | ${(rawBytes / 1024).toFixed(1).padStart(7)} KB | gz ${(gzBytes / 1024).toFixed(1).padStart(6)} KB`,
  );

  return {
    id: pack.id,
    category: pack.category,
    source: 'ccpd',
    file: pack.file,
    labelKey: pack.labelKey,
    count: tuples.length,
    customFenCount,
    bytes: rawBytes,
    subgroups,
  };
});

const catalogPath = path.join(outRoot, 'catalog.json');
const existingCatalog = fs.existsSync(catalogPath)
  ? (JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as {
      version: number;
      sources: Array<{ id: string; [k: string]: unknown }>;
      packs: Array<{ source: string; [k: string]: unknown }>;
    })
  : { version: 1, sources: [], packs: [] };

const ccpdSource = {
  id: 'ccpd',
  name: 'Chinese Chess Practical Dataset (CCPD)',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  attribution: 'Yu-Han Tseng & Bo-Nian Chen (2026)',
  url: 'https://github.com/Yvonne761/Chinese-Chess-Practical-Dataset',
};

const catalog = {
  version: 1,
  sources: [
    ccpdSource,
    ...existingCatalog.sources.filter((s) => s.id !== 'ccpd'),
  ],
  packs: [
    ...catalogPacks,
    ...existingCatalog.packs.filter((p) => p.source !== 'ccpd'),
  ],
};

fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');

console.log('\n=== SUMMARY ===');
console.log(
  `  Skipped/unparseable: checkmate=${checkmateRes.skippedCount}, endgame=${endgameRes.skippedCount}, midgame=${midgameRes.skippedCount}, opening=${openingRes.skippedCount}, tactics=${tacticsRes.skippedCount}, matches=${matchSkipped}`,
);
console.log(
  `  Total unique valid items: ${totalItems} | Total JSON: ${(totalRawBytes / 1024 / 1024).toFixed(2)} MB | Total gzip: ${(totalGzBytes / 1024 / 1024).toFixed(2)} MB`,
);
