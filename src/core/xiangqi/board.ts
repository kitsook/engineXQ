import {
  BOARD_SIZE,
  type BoardState,
  type Move,
  type Piece,
  type PieceType,
  type Side,
  type Square,
  oppositeSide,
} from './types';

const PIECE_INDEX: Record<PieceType, number> = {
  k: 0,
  a: 1,
  b: 2,
  n: 3,
  r: 4,
  c: 5,
  p: 6,
};

/**
 * Deterministic 64-bit PRNG (SplitMix64) for Zobrist keys so hashes are
 * reproducible across sessions, workers, and tests.
 */
function createZobristTables(): { pieceKeys: bigint[]; sideKey: bigint } {
  let state = 0x5849414e47514931n; // "XIANGQI1"
  const MASK_64 = 0xffffffffffffffffn;

  function next64(): bigint {
    state = (state + 0x9e3779b97f4a7c15n) & MASK_64;
    let z = state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK_64;
    return (z ^ (z >> 31n)) & MASK_64;
  }

  // 2 sides * 7 piece types * 90 squares = 1260 keys
  const pieceKeys: bigint[] = new Array(2 * 7 * BOARD_SIZE);
  for (let i = 0; i < pieceKeys.length; i++) {
    pieceKeys[i] = next64();
  }
  const sideKey = next64();
  return { pieceKeys, sideKey };
}

const ZOBRIST = createZobristTables();

function zobristIndex(piece: Piece, sq: Square): number {
  const sideOffset = piece.side === 'red' ? 0 : 7;
  return (sideOffset + PIECE_INDEX[piece.type]) * BOARD_SIZE + sq;
}

export function computeHash(squares: (Piece | null)[], turn: Side): bigint {
  let h = 0n;
  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const p = squares[sq];
    if (p) {
      h ^= ZOBRIST.pieceKeys[zobristIndex(p, sq)]!;
    }
  }
  if (turn === 'black') {
    h ^= ZOBRIST.sideKey;
  }
  return h;
}

export function createEmptyBoard(turn: Side = 'red'): BoardState {
  const squares: (Piece | null)[] = new Array(BOARD_SIZE).fill(null);
  return {
    squares,
    turn,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    hash: computeHash(squares, turn),
  };
}

export function cloneBoard(state: BoardState): BoardState {
  return {
    squares: state.squares.slice(),
    turn: state.turn,
    halfMoveClock: state.halfMoveClock,
    fullMoveNumber: state.fullMoveNumber,
    hash: state.hash,
  };
}

export function findKingSquare(state: BoardState, side: Side): Square {
  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const p = state.squares[sq];
    if (p && p.side === side && p.type === 'k') {
      return sq;
    }
  }
  return -1;
}

export function setPieceAt(state: BoardState, sq: Square, piece: Piece | null): BoardState {
  const next = cloneBoard(state);
  const existing = next.squares[sq];
  if (existing) {
    next.hash ^= ZOBRIST.pieceKeys[zobristIndex(existing, sq)]!;
  }
  next.squares[sq] = piece;
  if (piece) {
    next.hash ^= ZOBRIST.pieceKeys[zobristIndex(piece, sq)]!;
  }
  return next;
}

/**
 * Applies a move and returns a new immutable BoardState.
 */
export function applyMove(state: BoardState, move: Move): BoardState {
  const squares = state.squares.slice();
  let hash = state.hash;

  const movingPiece = squares[move.from];
  if (!movingPiece) {
    throw new Error(`No piece at source square ${move.from}`);
  }

  const capturedPiece = squares[move.to];
  hash ^= ZOBRIST.pieceKeys[zobristIndex(movingPiece, move.from)]!;
  if (capturedPiece) {
    hash ^= ZOBRIST.pieceKeys[zobristIndex(capturedPiece, move.to)]!;
  }
  hash ^= ZOBRIST.pieceKeys[zobristIndex(movingPiece, move.to)]!;
  hash ^= ZOBRIST.sideKey;

  squares[move.from] = null;
  squares[move.to] = movingPiece;

  const nextTurn = oppositeSide(state.turn);
  return {
    squares,
    turn: nextTurn,
    halfMoveClock: capturedPiece ? 0 : state.halfMoveClock + 1,
    fullMoveNumber: state.turn === 'black' ? state.fullMoveNumber + 1 : state.fullMoveNumber,
    hash,
  };
}

export interface UndoToken {
  from: Square;
  to: Square;
  captured: Piece | null;
  prevHalfMoveClock: number;
  prevFullMoveNumber: number;
  prevHash: bigint;
}

/**
 * Mutating makeMove/unmakeMove pair for fast internal legality checks and perft.
 */
export function makeMoveInPlace(state: BoardState, move: Move): UndoToken {
  const movingPiece = state.squares[move.from]!;
  const captured = state.squares[move.to] ?? null;

  const token: UndoToken = {
    from: move.from,
    to: move.to,
    captured,
    prevHalfMoveClock: state.halfMoveClock,
    prevFullMoveNumber: state.fullMoveNumber,
    prevHash: state.hash,
  };

  let hash = state.hash;
  hash ^= ZOBRIST.pieceKeys[zobristIndex(movingPiece, move.from)]!;
  if (captured) {
    hash ^= ZOBRIST.pieceKeys[zobristIndex(captured, move.to)]!;
  }
  hash ^= ZOBRIST.pieceKeys[zobristIndex(movingPiece, move.to)]!;
  hash ^= ZOBRIST.sideKey;

  state.squares[move.from] = null;
  state.squares[move.to] = movingPiece;
  state.halfMoveClock = captured ? 0 : state.halfMoveClock + 1;
  if (state.turn === 'black') {
    state.fullMoveNumber += 1;
  }
  state.turn = oppositeSide(state.turn);
  state.hash = hash;

  return token;
}

export function unmakeMoveInPlace(state: BoardState, token: UndoToken): void {
  const movingPiece = state.squares[token.to]!;
  state.squares[token.from] = movingPiece;
  state.squares[token.to] = token.captured;
  state.turn = oppositeSide(state.turn);
  state.halfMoveClock = token.prevHalfMoveClock;
  state.fullMoveNumber = token.prevFullMoveNumber;
  state.hash = token.prevHash;
}
