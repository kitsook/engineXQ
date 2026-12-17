import { generateLegalMoves } from './movegen';
import {
  BOARD_FILES,
  BOARD_SIZE,
  type BoardState,
  type Move,
  type Piece,
  type PieceType,
  type Side,
  type Square,
  fileOf,
  rankOf,
  squareOf,
} from './types';

export type ChineseScript = 'traditional' | 'simplified';

const FILE_CHARS = 'abcdefghi';

const RED_NUMERALS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;
const BLACK_NUMERALS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const PIECE_NAMES: Record<ChineseScript, Record<Side, Record<PieceType, string>>> = {
  traditional: {
    red: { k: '帥', a: '仕', b: '相', n: '傌', r: '俥', c: '炮', p: '兵' },
    black: { k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒' },
  },
  simplified: {
    red: { k: '帅', a: '仕', b: '相', n: '马', r: '车', c: '炮', p: '兵' },
    black: { k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒' },
  },
};

const CHAR_TO_PIECE_TYPE: Record<string, PieceType> = {
  帥: 'k',
  帅: 'k',
  將: 'k',
  将: 'k',
  仕: 'a',
  士: 'a',
  相: 'b',
  象: 'b',
  傌: 'n',
  馬: 'n',
  马: 'n',
  俥: 'r',
  車: 'r',
  车: 'r',
  炮: 'c',
  砲: 'c',
  兵: 'p',
  卒: 'p',
};

const FULLWIDTH_TO_ASCII: Record<string, string> = {
  '１': '1',
  '２': '2',
  '３': '3',
  '４': '4',
  '５': '5',
  '６': '6',
  '７': '7',
  '８': '8',
  '９': '9',
};

const CHINESE_NUM_TO_INT: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
};

export function toIccsSquare(sq: Square): string {
  const f = fileOf(sq);
  const r = rankOf(sq);
  return `${FILE_CHARS[f]}${r}`;
}

export function fromIccsSquare(str: string): Square | null {
  const s = str.trim().toLowerCase();
  if (s.length !== 2) return null;
  const f = FILE_CHARS.indexOf(s[0]!);
  const r = Number(s[1]!);
  if (f < 0 || f >= BOARD_FILES || !Number.isInteger(r) || r < 0 || r > 9) {
    return null;
  }
  return squareOf(f, r);
}

export function moveToIccs(move: Pick<Move, 'from' | 'to'>): string {
  return `${toIccsSquare(move.from)}${toIccsSquare(move.to)}`;
}

export function parseIccsMove(state: BoardState, iccs: string): Move | null {
  const s = iccs.trim().toLowerCase();
  if (s.length !== 4) return null;
  const from = fromIccsSquare(s.slice(0, 2));
  const to = fromIccsSquare(s.slice(2, 4));
  if (from === null || to === null) return null;

  const legalMoves = generateLegalMoves(state);
  return legalMoves.find((m) => m.from === from && m.to === to) ?? null;
}

function formatNumeral(num: number, side: Side): string {
  return side === 'red' ? RED_NUMERALS[num]! : BLACK_NUMERALS[num]!;
}

/**
 * Returns the file number in Chinese notation perspective:
 * Red counts 1..9 from right to left (file 8 -> 1, file 0 -> 9).
 * Black counts 1..9 from Black's right to left (file 0 -> 1, file 8 -> 9).
 */
export function fileToNotationNumber(file: number, side: Side): number {
  return side === 'red' ? 9 - file : file + 1;
}

export function notationNumberToFile(num: number, side: Side): number {
  return side === 'red' ? 9 - num : num - 1;
}

function findSameTypeOnFile(state: BoardState, side: Side, type: PieceType, file: number): Square[] {
  const squares: Square[] = [];
  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const p = state.squares[sq];
    if (p && p.side === side && p.type === type && fileOf(sq) === file) {
      squares.push(sq);
    }
  }
  // Sort front-to-back from `side`'s perspective:
  // Red's front is higher rank; Black's front is lower rank.
  squares.sort((a, b) => (side === 'red' ? rankOf(b) - rankOf(a) : rankOf(a) - rankOf(b)));
  return squares;
}

function hasMultipleStackedPawnFiles(state: BoardState, side: Side): boolean {
  let stackedFiles = 0;
  for (let f = 0; f < BOARD_FILES; f++) {
    let count = 0;
    for (let r = 0; r < 10; r++) {
      const p = state.squares[squareOf(f, r)];
      if (p && p.side === side && p.type === 'p') count += 1;
    }
    if (count >= 2) stackedFiles += 1;
  }
  return stackedFiles >= 2;
}

function getPositionPrefix(index: number, total: number, side: Side, script: ChineseScript): string {
  const backChar = script === 'traditional' ? '後' : '后';
  if (total === 2) {
    return index === 0 ? '前' : backChar;
  }
  if (total === 3) {
    if (index === 0) return '前';
    if (index === 1) return '中';
    return backChar;
  }
  // 4 or 5 pawns on the same file: 一/二/三/四/五 (or 1/2/3/4/5)
  return formatNumeral(index + 1, side);
}

/**
 * Converts a legal move in `state` into standard 4-character Chinese Xiangqi notation.
 */
export function moveToChinese(
  state: BoardState,
  move: Move,
  script: ChineseScript = 'traditional',
): string {
  const piece: Piece = state.squares[move.from] ?? move.piece;
  const { side, type } = piece;
  const fromFile = fileOf(move.from);
  const fromRank = rankOf(move.from);
  const toFile = fileOf(move.to);
  const toRank = rankOf(move.to);

  const pieceChar = PIECE_NAMES[script][side][type];
  const fromFileStr = formatNumeral(fileToNotationNumber(fromFile, side), side);
  const toFileStr = formatNumeral(fileToNotationNumber(toFile, side), side);

  // Direction & 4th character
  const advanceChar = script === 'traditional' ? '進' : '进';
  let dirChar: string;
  let destChar: string;

  if (toRank === fromRank) {
    dirChar = '平';
    destChar = toFileStr;
  } else {
    const isAdvancing = side === 'red' ? toRank > fromRank : toRank < fromRank;
    dirChar = isAdvancing ? advanceChar : '退';
    if (type === 'a' || type === 'b' || type === 'n') {
      destChar = toFileStr;
    } else {
      destChar = formatNumeral(Math.abs(toRank - fromRank), side);
    }
  }

  // Disambiguation: Advisors and Elephants are uniquely identified by direction + target file
  // so standard notation keeps <piece><file><dir><dest>.
  if (type === 'a' || type === 'b' || type === 'k') {
    return `${pieceChar}${fromFileStr}${dirChar}${destChar}`;
  }

  const sameFileSquares = findSameTypeOnFile(state, side, type, fromFile);
  if (sameFileSquares.length <= 1) {
    return `${pieceChar}${fromFileStr}${dirChar}${destChar}`;
  }

  const idx = sameFileSquares.indexOf(move.from);
  const prefix = getPositionPrefix(idx, sameFileSquares.length, side, script);

  // Multi-column stacked pawns: omit 兵/卒 and include file numeral (e.g., 前三進一)
  if (type === 'p' && hasMultipleStackedPawnFiles(state, side)) {
    return `${prefix}${fromFileStr}${dirChar}${destChar}`;
  }

  return `${prefix}${pieceChar}${dirChar}${destChar}`;
}

function normalizeChineseNotation(raw: string): string {
  let s = raw.trim().replace(/\s+/g, '');
  // Strip trailing annotations like +, #, !, ?
  s = s.replace(/[+#!?]+$/, '');
  let out = '';
  for (const ch of s) {
    out += FULLWIDTH_TO_ASCII[ch] ?? ch;
  }
  return out;
}

/**
 * Parses a Chinese notation move (Traditional or Simplified, with tolerant disambiguation)
 * against the legal moves of `state`.
 */
export function parseChineseMove(state: BoardState, rawNotation: string): Move | null {
  const s = normalizeChineseNotation(rawNotation);
  if (s.length !== 4) return null;

  const legalMoves = generateLegalMoves(state);
  const side = state.turn;

  const c0 = s[0]!;
  const c1 = s[1]!;
  const c2 = s[2]!;
  const c3 = s[3]!;

  // Direction must be 平, 進/进, or 退
  let dir: 'flat' | 'advance' | 'retreat';
  if (c2 === '平') {
    dir = 'flat';
  } else if (c2 === '進' || c2 === '进') {
    dir = 'advance';
  } else if (c2 === '退') {
    dir = 'retreat';
  } else {
    return null;
  }

  const destVal = CHINESE_NUM_TO_INT[c3];
  if (!destVal) return null;

  const matchesDirAndDest = (move: Move): boolean => {
    const fromRank = rankOf(move.from);
    const toRank = rankOf(move.to);
    const toFile = fileOf(move.to);

    if (dir === 'flat') {
      if (toRank !== fromRank) return false;
      return fileToNotationNumber(toFile, side) === destVal;
    }

    const isAdvancing = side === 'red' ? toRank > fromRank : toRank < fromRank;
    if (dir === 'advance' && !isAdvancing) return false;
    if (dir === 'retreat' && isAdvancing) return false;
    if (toRank === fromRank) return false;

    const type = move.piece.type;
    if (type === 'a' || type === 'b' || type === 'n') {
      return fileToNotationNumber(toFile, side) === destVal;
    }
    return Math.abs(toRank - fromRank) === destVal;
  };

  // Case 1: Standard form <Piece><File><Dir><Dest>
  const pieceTypeFirst = CHAR_TO_PIECE_TYPE[c0];
  const fileNumSecond = CHINESE_NUM_TO_INT[c1];
  if (pieceTypeFirst && fileNumSecond) {
    const expectedFile = notationNumberToFile(fileNumSecond, side);
    const matches = legalMoves.filter(
      (m) =>
        m.piece.type === pieceTypeFirst &&
        fileOf(m.from) === expectedFile &&
        matchesDirAndDest(m),
    );
    if (matches.length === 1) return matches[0]!;
  }

  // Case 2: Disambiguated form <Prefix><Piece><Dir><Dest>
  const pieceTypeSecond = CHAR_TO_PIECE_TYPE[c1];
  if (pieceTypeSecond) {
    const candidates = legalMoves.filter(
      (m) => m.piece.type === pieceTypeSecond && matchesDirAndDest(m),
    );
    if (candidates.length === 0) return null;

    // Group all pieces of this type on each file to resolve prefix
    const matched = candidates.filter((m) => {
      const sameFile = findSameTypeOnFile(state, side, pieceTypeSecond, fileOf(m.from));
      if (sameFile.length < 2) return false;
      const idx = sameFile.indexOf(m.from);
      return prefixMatchesIndex(c0, idx, sameFile.length);
    });
    if (matched.length === 1) return matched[0]!;
  }

  // Case 3: Multi-column stacked pawn form <Prefix><File><Dir><Dest>
  if (!pieceTypeFirst && fileNumSecond) {
    const expectedFile = notationNumberToFile(fileNumSecond, side);
    const sameFilePawns = findSameTypeOnFile(state, side, 'p', expectedFile);
    if (sameFilePawns.length >= 2) {
      const matched = legalMoves.filter((m) => {
        if (m.piece.type !== 'p' || fileOf(m.from) !== expectedFile) return false;
        if (!matchesDirAndDest(m)) return false;
        const idx = sameFilePawns.indexOf(m.from);
        return prefixMatchesIndex(c0, idx, sameFilePawns.length);
      });
      if (matched.length === 1) return matched[0]!;
    }
  }

  return null;
}

function prefixMatchesIndex(prefix: string, index: number, total: number): boolean {
  if (prefix === '前') return index === 0;
  if (prefix === '後' || prefix === '后') return index === total - 1;
  if (prefix === '中') return total === 3 && index === 1;
  const num = CHINESE_NUM_TO_INT[prefix];
  if (num !== undefined) {
    return index === num - 1;
  }
  return false;
}

/**
 * Convenience parser that accepts either ICCS ("h2e2") or Chinese notation ("炮二平五").
 */
export function parseMove(state: BoardState, text: string): Move | null {
  return parseIccsMove(state, text) ?? parseChineseMove(state, text);
}
