import type { Side } from '@/core/xiangqi';

export type LibraryCategoryId =
  | 'checkmate'
  | 'endgame'
  | 'midgame'
  | 'opening'
  | 'tactics'
  | 'classical'
  | 'matches';

export const LIBRARY_CATEGORY_ORDER: LibraryCategoryId[] = [
  'checkmate',
  'endgame',
  'midgame',
  'opening',
  'tactics',
  'classical',
  'matches',
];

export interface LibrarySourceInfo {
  id: string;
  name: string;
  license: string;
  licenseUrl: string;
  attribution: string;
  url: string;
}

export interface LibrarySubgroupMeta {
  id: string;
  count: number;
}

export interface LibraryPackMeta {
  id: string;
  category: LibraryCategoryId;
  source: string;
  file: string;
  labelKey: string;
  count: number;
  customFenCount: number;
  bytes: number;
  subgroups?: LibrarySubgroupMeta[];
}

export interface LibraryCatalog {
  version: number;
  sources: LibrarySourceInfo[];
  packs: LibraryPackMeta[];
}

export type CompactLibraryTuple = [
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

export interface LibraryPackFile {
  version: number;
  id: string;
  category: LibraryCategoryId;
  source: string;
  items: CompactLibraryTuple[];
}

export interface LibraryItem {
  id: string;
  packId: string;
  category: LibraryCategoryId;
  source: string;
  title: string;
  red: string;
  black: string;
  date: string;
  result: string;
  ecco: string;
  initialFen: string;
  isCustomFen: boolean;
  movesIccs: string;
  plyCount: number;
  hasVariations: boolean;
  startTurn: Side;
  subgroup: string;
  searchText: string;
}
