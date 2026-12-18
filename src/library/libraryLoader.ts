import { INITIAL_FEN, MoveTree, parseMove, type Side } from '@/core/xiangqi';
import type {
  LibraryCatalog,
  LibraryItem,
  LibraryPackFile,
  LibraryPackMeta,
} from './types';

function libraryAssetUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanRel = relPath.replace(/^\/+/, '');
  return `${normalizedBase}library/${cleanRel}`;
}

let catalogPromise: Promise<LibraryCatalog> | null = null;
const packCache = new Map<string, Promise<LibraryItem[]>>();

export function extractTurnFromFen(fen: string): Side {
  const parts = fen.trim().split(/\s+/);
  return parts[1] === 'b' ? 'black' : 'red';
}

function isVariationTreeMoves(moves: string): boolean {
  return moves.includes('(') || moves.includes(' ');
}

/**
 * Counts main-line plies for either a compact linear ICCS string ("h2e2h9g7...")
 * or a parenthesized ICCS variation tree ("h2e2 h9g7 (b9c7 h0g2) h0g2").
 */
export function countMainLinePlies(moves: string): number {
  if (!isVariationTreeMoves(moves)) {
    return Math.floor(moves.length / 4);
  }
  let depth = 0;
  let count = 0;
  let i = 0;
  while (i < moves.length) {
    const ch = moves[i]!;
    if (ch === '(') {
      depth += 1;
      i += 1;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      i += 1;
    } else if (ch === ' ' || ch === '\t' || ch === '\n') {
      i += 1;
    } else {
      let j = i;
      while (j < moves.length && moves[j] !== ' ' && moves[j] !== '(' && moves[j] !== ')') {
        j += 1;
      }
      if (depth === 0 && j - i === 4) {
        count += 1;
      }
      i = j;
    }
  }
  return count;
}

export function unpackLibraryPack(pack: LibraryPackFile): LibraryItem[] {
  return pack.items.map((tuple, index) => {
    const [title, red, black, date, result, ecco, fen, moves, subgroup] = tuple;
    const isCustomFen = Boolean(fen);
    const initialFen = isCustomFen ? fen : INITIAL_FEN;
    const plyCount = countMainLinePlies(moves);
    const hasVariations = moves.includes('(');
    const startTurn: Side = isCustomFen ? extractTurnFromFen(initialFen) : 'red';
    const searchText = `${title} ${red} ${black} ${date} ${ecco} ${subgroup}`.toLowerCase();

    return {
      id: `${pack.id}:${index}`,
      packId: pack.id,
      category: pack.category,
      source: pack.source,
      title,
      red,
      black,
      date,
      result,
      ecco,
      initialFen,
      isCustomFen,
      movesIccs: moves,
      plyCount,
      hasVariations,
      startTurn,
      subgroup,
      searchText,
    };
  });
}

export function loadLibraryCatalog(): Promise<LibraryCatalog> {
  if (!catalogPromise) {
    catalogPromise = fetch(libraryAssetUrl('catalog.json'))
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to load library catalog (${res.status})`);
        }
        return res.json() as Promise<LibraryCatalog>;
      })
      .catch((err) => {
        catalogPromise = null;
        throw err;
      });
  }
  return catalogPromise;
}

export function loadLibraryPack(pack: LibraryPackMeta): Promise<LibraryItem[]> {
  const existing = packCache.get(pack.id);
  if (existing) return existing;

  const promise = fetch(libraryAssetUrl(pack.file))
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to load library pack "${pack.id}" (${res.status})`);
      }
      return res.json() as Promise<LibraryPackFile>;
    })
    .then((data) => unpackLibraryPack(data))
    .catch((err) => {
      packCache.delete(pack.id);
      throw err;
    });

  packCache.set(pack.id, promise);
  return promise;
}

/**
 * Reconstructs a MoveTree from a compact LibraryItem (supporting both linear ICCS strings
 * and parenthesized ICCS variation trees), positioned at the starting position.
 */
export function buildMoveTreeFromLibraryItem(item: LibraryItem): MoveTree {
  const tree = new MoveTree(item.initialFen);
  const { movesIccs } = item;

  if (!isVariationTreeMoves(movesIccs)) {
    for (let i = 0; i + 4 <= movesIccs.length; i += 4) {
      const iccs = movesIccs.slice(i, i + 4);
      const board = tree.getCurrentBoard();
      const move = parseMove(board, iccs);
      if (!move) {
        throw new Error(`Invalid library move "${iccs}" at ply ${i / 4} in ${item.id}`);
      }
      tree.addMove(move);
    }
    tree.goToStart();
    return tree;
  }

  // Parse parenthesized ICCS variation tree: e.g. "h2e2 h9g7 (b9c7 h0g2) h0g2"
  const branchStack: string[] = [];
  let lastParentId: string | null = null;
  let i = 0;

  while (i < movesIccs.length) {
    const ch = movesIccs[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch === '(') {
      branchStack.push(tree.getCurrentId());
      if (lastParentId !== null) {
        tree.goTo(lastParentId);
      }
      i += 1;
      continue;
    }
    if (ch === ')') {
      const resumeId = branchStack.pop();
      if (resumeId !== undefined) {
        tree.goTo(resumeId);
        lastParentId = tree.getCurrentNode().parentId;
      }
      i += 1;
      continue;
    }

    let j = i;
    while (j < movesIccs.length && movesIccs[j] !== ' ' && movesIccs[j] !== '(' && movesIccs[j] !== ')') {
      j += 1;
    }
    const iccs = movesIccs.slice(i, j);
    i = j;

    const board = tree.getCurrentBoard();
    const move = parseMove(board, iccs);
    if (!move) {
      throw new Error(`Invalid library move "${iccs}" in ${item.id}`);
    }
    lastParentId = tree.getCurrentId();
    tree.addMove(move);
  }

  tree.goToStart();
  return tree;
}

export function resetLibraryCache(): void {
  catalogPromise = null;
  packCache.clear();
}
