export type Side = 'red' | 'black';

export type PieceType = 'k' | 'a' | 'b' | 'n' | 'r' | 'c' | 'p';

export interface Piece {
  side: Side;
  type: PieceType;
}

/**
 * Square index 0..89 where:
 * - file = sq % 9 (0='a' .. 8='i')
 * - rank = Math.floor(sq / 9) (0=Red back rank .. 9=Black back rank)
 */
export type Square = number;

export interface Move {
  from: Square;
  to: Square;
  piece: Piece;
  captured?: Piece;
}

export interface BoardState {
  /** Length-90 array; null means empty intersection */
  squares: (Piece | null)[];
  turn: Side;
  /** Half-moves since last capture (for 60-move / 120-ply rule) */
  halfMoveClock: number;
  /** Starts at 1, increments after Black moves */
  fullMoveNumber: number;
  /** 64-bit Zobrist position hash (includes side to move) */
  hash: bigint;
}

export type GameStatus =
  | { state: 'ongoing' }
  | { state: 'checkmate'; winner: Side }
  | { state: 'stalemate'; winner: Side }
  | { state: 'draw'; reason: 'sixty-move' | 'insufficient-material' | 'threefold-repetition' };

export interface FenValidationError {
  code:
    | 'INVALID_SYNTAX'
    | 'INVALID_RANK_COUNT'
    | 'INVALID_FILE_COUNT'
    | 'INVALID_PIECE_CHAR'
    | 'INVALID_TURN'
    | 'MISSING_RED_KING'
    | 'MISSING_BLACK_KING'
    | 'TOO_MANY_PIECES'
    | 'KING_OUT_OF_PALACE'
    | 'ADVISOR_OUT_OF_PALACE'
    | 'ELEPHANT_INVALID_SQUARE'
    | 'PAWN_INVALID_RANK'
    | 'FLYING_GENERALS'
    | 'OPPONENT_IN_CHECK';
  message: string;
  square?: Square;
}

export interface FenValidationResult {
  valid: boolean;
  errors: FenValidationError[];
}

export const BOARD_FILES = 9;
export const BOARD_RANKS = 10;
export const BOARD_SIZE = BOARD_FILES * BOARD_RANKS;

export const INITIAL_FEN =
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

export const MAX_PIECE_COUNTS: Record<PieceType, number> = {
  k: 1,
  a: 2,
  b: 2,
  n: 2,
  r: 2,
  c: 2,
  p: 5,
};

export function oppositeSide(side: Side): Side {
  return side === 'red' ? 'black' : 'red';
}

export function squareOf(file: number, rank: number): Square {
  return rank * BOARD_FILES + file;
}

export function fileOf(sq: Square): number {
  return sq % BOARD_FILES;
}

export function rankOf(sq: Square): number {
  return Math.floor(sq / BOARD_FILES);
}

export function isOnBoard(file: number, rank: number): boolean {
  return file >= 0 && file < BOARD_FILES && rank >= 0 && rank < BOARD_RANKS;
}

export function isInPalace(file: number, rank: number, side: Side): boolean {
  if (file < 3 || file > 5) return false;
  return side === 'red' ? rank >= 0 && rank <= 2 : rank >= 7 && rank <= 9;
}

export function isOnOwnSide(rank: number, side: Side): boolean {
  return side === 'red' ? rank <= 4 : rank >= 5;
}

export function hasCrossedRiver(rank: number, side: Side): boolean {
  return !isOnOwnSide(rank, side);
}
