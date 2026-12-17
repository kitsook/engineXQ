import { computeHash, findKingSquare } from './board';
import { areGeneralsFacing, isInCheck } from './movegen';
import {
  BOARD_FILES,
  BOARD_RANKS,
  BOARD_SIZE,
  type BoardState,
  type FenValidationError,
  type FenValidationResult,
  INITIAL_FEN,
  MAX_PIECE_COUNTS,
  type Piece,
  type PieceType,
  type Side,
  type Square,
  fileOf,
  isInPalace,
  oppositeSide,
  rankOf,
  squareOf,
} from './types';

// Valid starting/reachable squares for Elephants (7 squares per side)
const RED_ELEPHANT_SQUARES = new Set<Square>([
  squareOf(2, 0),
  squareOf(6, 0),
  squareOf(0, 2),
  squareOf(4, 2),
  squareOf(8, 2),
  squareOf(2, 4),
  squareOf(6, 4),
]);

const BLACK_ELEPHANT_SQUARES = new Set<Square>([
  squareOf(2, 9),
  squareOf(6, 9),
  squareOf(0, 7),
  squareOf(4, 7),
  squareOf(8, 7),
  squareOf(2, 5),
  squareOf(6, 5),
]);

// Valid Advisor squares (5 squares in each palace)
const RED_ADVISOR_SQUARES = new Set<Square>([
  squareOf(3, 0),
  squareOf(5, 0),
  squareOf(4, 1),
  squareOf(3, 2),
  squareOf(5, 2),
]);

const BLACK_ADVISOR_SQUARES = new Set<Square>([
  squareOf(3, 9),
  squareOf(5, 9),
  squareOf(4, 8),
  squareOf(3, 7),
  squareOf(5, 7),
]);

function charToPiece(ch: string): Piece | null {
  const lower = ch.toLowerCase();
  const side: Side = ch === lower ? 'black' : 'red';
  let type: PieceType;
  switch (lower) {
    case 'k':
      type = 'k';
      break;
    case 'a':
      type = 'a';
      break;
    case 'b':
    case 'e': // Alternate Elephant letter in older Xiangqi FENs
      type = 'b';
      break;
    case 'n':
    case 'h': // Alternate Horse letter in older Xiangqi FENs
      type = 'n';
      break;
    case 'r':
      type = 'r';
      break;
    case 'c':
      type = 'c';
      break;
    case 'p':
      type = 'p';
      break;
    default:
      return null;
  }
  return { side, type };
}

export function pieceToFenChar(piece: Piece): string {
  return piece.side === 'red' ? piece.type.toUpperCase() : piece.type;
}

export function parseFen(fen: string): BoardState {
  const trimmed = fen.trim();
  const parts = trimmed.split(/\s+/);
  if (parts.length < 2) {
    throw new Error(`Invalid FEN: expected at least board and turn fields in "${fen}"`);
  }

  const boardPart = parts[0]!;
  const turnPart = parts[1]!.toLowerCase();
  const ranks = boardPart.split('/');
  if (ranks.length !== BOARD_RANKS) {
    throw new Error(`Invalid FEN: expected ${BOARD_RANKS} ranks, got ${ranks.length}`);
  }

  const squares: (Piece | null)[] = new Array(BOARD_SIZE).fill(null);

  for (let i = 0; i < BOARD_RANKS; i++) {
    // FEN lists rank 9 (Black back rank) first down to rank 0 (Red back rank)
    const rank = BOARD_RANKS - 1 - i;
    const rankStr = ranks[i]!;
    let file = 0;

    for (let c = 0; c < rankStr.length; c++) {
      const ch = rankStr[c]!;
      if (ch >= '1' && ch <= '9') {
        file += Number(ch);
      } else {
        const piece = charToPiece(ch);
        if (!piece) {
          throw new Error(`Invalid FEN piece character "${ch}" at rank ${rank}`);
        }
        if (file >= BOARD_FILES) {
          throw new Error(`Invalid FEN: too many files in rank ${rank}`);
        }
        squares[squareOf(file, rank)] = piece;
        file += 1;
      }
    }

    if (file !== BOARD_FILES) {
      throw new Error(`Invalid FEN: rank ${rank} has ${file} files instead of ${BOARD_FILES}`);
    }
  }

  let turn: Side;
  if (turnPart === 'w' || turnPart === 'r') {
    turn = 'red';
  } else if (turnPart === 'b') {
    turn = 'black';
  } else {
    throw new Error(`Invalid FEN turn indicator "${parts[1]}"`);
  }

  // Standard 6-field FEN: <board> <turn> - - <halfmove> <fullmove>
  // Also tolerate 4-field FEN: <board> <turn> <halfmove> <fullmove>
  let halfMoveClock = 0;
  let fullMoveNumber = 1;
  if (parts.length >= 6) {
    halfMoveClock = Math.max(0, Number.parseInt(parts[4]!, 10) || 0);
    fullMoveNumber = Math.max(1, Number.parseInt(parts[5]!, 10) || 1);
  } else if (parts.length === 4) {
    halfMoveClock = Math.max(0, Number.parseInt(parts[2]!, 10) || 0);
    fullMoveNumber = Math.max(1, Number.parseInt(parts[3]!, 10) || 1);
  }

  return {
    squares,
    turn,
    halfMoveClock,
    fullMoveNumber,
    hash: computeHash(squares, turn),
  };
}

export function serializeFen(state: BoardState): string {
  const rankStrings: string[] = [];

  for (let rank = BOARD_RANKS - 1; rank >= 0; rank--) {
    let empty = 0;
    let str = '';
    for (let file = 0; file < BOARD_FILES; file++) {
      const piece = state.squares[squareOf(file, rank)];
      if (!piece) {
        empty += 1;
      } else {
        if (empty > 0) {
          str += String(empty);
          empty = 0;
        }
        str += pieceToFenChar(piece);
      }
    }
    if (empty > 0) {
      str += String(empty);
    }
    rankStrings.push(str);
  }

  const turnChar = state.turn === 'red' ? 'w' : 'b';
  return `${rankStrings.join('/')} ${turnChar} - - ${state.halfMoveClock} ${state.fullMoveNumber}`;
}

export function createInitialBoard(): BoardState {
  return parseFen(INITIAL_FEN);
}

export function isValidPiecePlacement(piece: Piece, sq: Square): boolean {
  const f = fileOf(sq);
  const r = rankOf(sq);
  switch (piece.type) {
    case 'k':
      return isInPalace(f, r, piece.side);
    case 'a':
      return piece.side === 'red' ? RED_ADVISOR_SQUARES.has(sq) : BLACK_ADVISOR_SQUARES.has(sq);
    case 'b':
      return piece.side === 'red' ? RED_ELEPHANT_SQUARES.has(sq) : BLACK_ELEPHANT_SQUARES.has(sq);
    case 'p':
      if (piece.side === 'red') {
        if (r < 3) return false;
        if (r <= 4 && f % 2 !== 0) return false; // Unpromoted red soldiers only on files a,c,e,g,i
        return true;
      } else {
        if (r > 6) return false;
        if (r >= 5 && f % 2 !== 0) return false; // Unpromoted black soldiers only on files a,c,e,g,i
        return true;
      }
    case 'n':
    case 'r':
    case 'c':
      return true;
  }
}

/**
 * Validates a BoardState for legality (used by the Board Editor and FEN import).
 */
export function validateBoardState(state: BoardState): FenValidationResult {
  const errors: FenValidationError[] = [];

  const counts: Record<Side, Record<PieceType, number>> = {
    red: { k: 0, a: 0, b: 0, n: 0, r: 0, c: 0, p: 0 },
    black: { k: 0, a: 0, b: 0, n: 0, r: 0, c: 0, p: 0 },
  };

  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const piece = state.squares[sq];
    if (!piece) continue;

    counts[piece.side][piece.type] += 1;

    if (!isValidPiecePlacement(piece, sq)) {
      switch (piece.type) {
        case 'k':
          errors.push({
            code: 'KING_OUT_OF_PALACE',
            message: `${piece.side} General must be inside its palace`,
            square: sq,
          });
          break;
        case 'a':
          errors.push({
            code: 'ADVISOR_OUT_OF_PALACE',
            message: `${piece.side} Advisor is on an unreachable palace square`,
            square: sq,
          });
          break;
        case 'b':
          errors.push({
            code: 'ELEPHANT_INVALID_SQUARE',
            message: `${piece.side} Elephant is on an unreachable square`,
            square: sq,
          });
          break;
        case 'p':
          errors.push({
            code: 'PAWN_INVALID_RANK',
            message: `${piece.side} Soldier cannot be placed on that square`,
            square: sq,
          });
          break;
      }
    }
  }

  if (counts.red.k === 0) {
    errors.push({ code: 'MISSING_RED_KING', message: 'Red General is missing' });
  }
  if (counts.black.k === 0) {
    errors.push({ code: 'MISSING_BLACK_KING', message: 'Black General is missing' });
  }

  for (const side of ['red', 'black'] as const) {
    for (const type of ['k', 'a', 'b', 'n', 'r', 'c', 'p'] as const) {
      if (counts[side][type] > MAX_PIECE_COUNTS[type]) {
        errors.push({
          code: 'TOO_MANY_PIECES',
          message: `Too many ${side} pieces of type "${type}" (max ${MAX_PIECE_COUNTS[type]})`,
        });
      }
    }
  }

  if (findKingSquare(state, 'red') !== -1 && findKingSquare(state, 'black') !== -1) {
    if (areGeneralsFacing(state)) {
      errors.push({
        code: 'FLYING_GENERALS',
        message: 'Red and Black Generals cannot face each other directly',
      });
    }

    const nonMovingSide = oppositeSide(state.turn);
    if (isInCheck(state, nonMovingSide)) {
      errors.push({
        code: 'OPPONENT_IN_CHECK',
        message: `Non-moving side (${nonMovingSide}) cannot already be in check`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function validateFen(fen: string): FenValidationResult {
  try {
    const state = parseFen(fen);
    return validateBoardState(state);
  } catch (err) {
    return {
      valid: false,
      errors: [
        {
          code: 'INVALID_SYNTAX',
          message: err instanceof Error ? err.message : 'Invalid FEN syntax',
        },
      ],
    };
  }
}
