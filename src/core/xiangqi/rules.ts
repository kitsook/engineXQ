import { generateLegalMoves, isInCheck } from './movegen';
import {
  BOARD_SIZE,
  type BoardState,
  type GameStatus,
  type Side,
  oppositeSide,
} from './types';

export const SIXTY_MOVE_HALF_PLIES = 120;

export interface RepetitionEntry {
  hash: bigint;
  /** Side that made the move leading to this position */
  movedSide: Side;
  /** Whether the opponent (side now to move) is in check in this position */
  gaveCheck: boolean;
}

export interface RepetitionAnalysis {
  occurrences: number;
  isThreefold: boolean;
  perpetualCheckBy: Side | null;
}

/**
 * Returns true if neither side has any piece capable of crossing the river
 * (Chariot, Cannon, Horse, or Soldier).
 */
export function isInsufficientMaterial(state: BoardState): boolean {
  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const p = state.squares[sq];
    if (!p) continue;
    if (p.type === 'r' || p.type === 'c' || p.type === 'n' || p.type === 'p') {
      return false;
    }
  }
  return true;
}

/**
 * Counts how many times `hash` appears in `history` (including the latest entry if present).
 */
export function countPositionOccurrences(history: readonly bigint[], hash: bigint): number {
  let count = 0;
  for (let i = 0; i < history.length; i++) {
    if (history[i] === hash) count += 1;
  }
  return count;
}

/**
 * Analyzes repetition and detects basic perpetual check (长将) over the repeating cycle.
 * `entries` should contain all positions from the start of the game up to and including
 * the current position.
 */
export function analyzeRepetition(entries: readonly RepetitionEntry[]): RepetitionAnalysis {
  if (entries.length === 0) {
    return { occurrences: 0, isThreefold: false, perpetualCheckBy: null };
  }

  const currentHash = entries[entries.length - 1]!.hash;
  const indices: number[] = [];
  for (let i = 0; i < entries.length; i++) {
    if (entries[i]!.hash === currentHash) {
      indices.push(i);
    }
  }

  const occurrences = indices.length;
  const isThreefold = occurrences >= 3;

  if (!isThreefold) {
    return { occurrences, isThreefold: false, perpetualCheckBy: null };
  }

  // Inspect the repeating cycle from the first occurrence to the latest occurrence
  const cycleStart = indices[0]! + 1;
  let redMoves = 0;
  let redChecks = 0;
  let blackMoves = 0;
  let blackChecks = 0;

  for (let i = cycleStart; i < entries.length; i++) {
    const entry = entries[i]!;
    if (entry.movedSide === 'red') {
      redMoves += 1;
      if (entry.gaveCheck) redChecks += 1;
    } else {
      blackMoves += 1;
      if (entry.gaveCheck) blackChecks += 1;
    }
  }

  const redPerpetual = redMoves > 0 && redMoves === redChecks;
  const blackPerpetual = blackMoves > 0 && blackMoves === blackChecks;

  let perpetualCheckBy: Side | null = null;
  if (redPerpetual && !blackPerpetual) {
    perpetualCheckBy = 'red';
  } else if (blackPerpetual && !redPerpetual) {
    perpetualCheckBy = 'black';
  }

  return { occurrences, isThreefold, perpetualCheckBy };
}

/**
 * Evaluates the current game status according to Xiangqi rules.
 * Note: In Xiangqi, BOTH checkmate AND stalemate are a loss for the side with no legal moves.
 */
export function getGameStatus(
  state: BoardState,
  positionHashes?: readonly bigint[],
): GameStatus {
  const legalMoves = generateLegalMoves(state);
  if (legalMoves.length === 0) {
    const winner = oppositeSide(state.turn);
    return isInCheck(state, state.turn)
      ? { state: 'checkmate', winner }
      : { state: 'stalemate', winner };
  }

  if (state.halfMoveClock >= SIXTY_MOVE_HALF_PLIES) {
    return { state: 'draw', reason: 'sixty-move' };
  }

  if (isInsufficientMaterial(state)) {
    return { state: 'draw', reason: 'insufficient-material' };
  }

  if (positionHashes && countPositionOccurrences(positionHashes, state.hash) >= 3) {
    return { state: 'draw', reason: 'threefold-repetition' };
  }

  return { state: 'ongoing' };
}
