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

export function unpackLibraryPack(pack: LibraryPackFile): LibraryItem[] {
  return pack.items.map((tuple, index) => {
    const [title, red, black, date, result, ecco, fen, moves, subgroup] = tuple;
    const isCustomFen = Boolean(fen);
    const initialFen = isCustomFen ? fen : INITIAL_FEN;
    const plyCount = Math.floor(moves.length / 4);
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
 * Reconstructs a MoveTree from a compact LibraryItem, positioned at the starting position
 * (ready for stepping through moves, Live Analysis, or Post-Game Review).
 */
export function buildMoveTreeFromLibraryItem(item: LibraryItem): MoveTree {
  const tree = new MoveTree(item.initialFen);
  const { movesIccs } = item;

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

export function resetLibraryCache(): void {
  catalogPromise = null;
  packCache.clear();
}
