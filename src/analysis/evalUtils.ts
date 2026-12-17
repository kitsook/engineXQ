import {
  applyMove,
  moveToChinese,
  moveToIccs,
  parseFen,
  parseIccsMove,
  type Side,
} from '@/core/xiangqi';
import type { EngineScore } from '@/engines';
import type { NotationFormat } from '@/store/uiStore';

export interface NormalizedScore {
  /** Always from Red's perspective: positive favors Red, negative favors Black */
  type: 'cp' | 'mate';
  value: number;
}

export type MoveClassification = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

/**
 * Converts a UCI side-to-move score into Red's perspective.
 */
export function normalizeScoreToRed(score: EngineScore, sideToMove: Side): NormalizedScore {
  const sign = sideToMove === 'red' ? 1 : -1;
  return {
    type: score.type,
    value: score.value * sign,
  };
}

/**
 * Converts a Red-perspective normalized score into Red's win probability in [0, 1].
 * Uses a Xiangqi-tuned sigmoid (scale 400cp ≈ 73% win probability).
 */
export function redScoreToWinProb(score: NormalizedScore): number {
  if (score.type === 'mate') {
    if (score.value > 0) return 0.999;
    if (score.value < 0) return 0.001;
    return 0.5;
  }
  const clamped = Math.max(-4000, Math.min(4000, score.value));
  return 1 / (1 + Math.exp(-clamped / 400));
}

export function formatRedScore(score: NormalizedScore | null | undefined): string {
  if (!score) return '0.0';
  if (score.type === 'mate') {
    const abs = Math.abs(score.value);
    return score.value > 0 ? `+M${abs}` : `-M${abs}`;
  }
  const pawns = score.value / 100;
  const sign = pawns > 0.05 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

/**
 * Classifies a move based on win-probability drop (ΔWP) from the mover's perspective.
 */
export function classifyMove(
  redWpBefore: number,
  redWpAfter: number,
  mover: Side,
  isTopEngineMove: boolean,
): { classification: MoveClassification; deltaWp: number } {
  const moverWpBefore = mover === 'red' ? redWpBefore : 1 - redWpBefore;
  const moverWpAfter = mover === 'red' ? redWpAfter : 1 - redWpAfter;
  const deltaWp = Math.max(0, moverWpBefore - moverWpAfter);

  if (isTopEngineMove || deltaWp <= 0.01) {
    return { classification: 'best', deltaWp };
  }
  if (deltaWp <= 0.04) {
    return { classification: 'good', deltaWp };
  }
  if (deltaWp <= 0.1) {
    return { classification: 'inaccuracy', deltaWp };
  }
  if (deltaWp <= 0.2) {
    return { classification: 'mistake', deltaWp };
  }
  return { classification: 'blunder', deltaWp };
}

/**
 * Computes a 0..100 accuracy score for a player from their per-move ΔWP losses.
 */
export function computeAccuracyPercent(deltaWps: readonly number[]): number {
  if (deltaWps.length === 0) return 100;
  const avgLossPct = (deltaWps.reduce((sum, d) => sum + d, 0) / deltaWps.length) * 100;
  const raw = 103.1668 * Math.exp(-0.04354 * avgLossPct) - 3.1669;
  return Math.round(Math.max(0, Math.min(100, raw)) * 10) / 10;
}

/**
 * Formats a sequence of ICCS PV moves starting from `fen` into the chosen notation.
 */
export function formatPvMoves(
  fen: string,
  pvIccs: readonly string[],
  format: NotationFormat | 'simplified',
  maxMoves = 6,
): string[] {
  const out: string[] = [];
  let board = parseFen(fen);
  const limit = Math.min(pvIccs.length, maxMoves);

  for (let i = 0; i < limit; i++) {
    const iccs = pvIccs[i]!;
    const move = parseIccsMove(board, iccs);
    if (!move) break;
    if (format === 'iccs') {
      out.push(moveToIccs(move));
    } else {
      out.push(moveToChinese(board, move, format));
    }
    board = applyMove(board, move);
  }
  return out;
}

export function classificationSymbol(c: MoveClassification | undefined): string {
  switch (c) {
    case 'best':
      return '★';
    case 'inaccuracy':
      return '?!';
    case 'mistake':
      return '?';
    case 'blunder':
      return '??';
    default:
      return '';
  }
}
