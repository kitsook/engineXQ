import {
  BOARD_FILES,
  BOARD_RANKS,
  type Square,
  fileOf,
  rankOf,
  squareOf,
} from '@/core/xiangqi';

export const MARGIN_X = 68;
export const MARGIN_Y = 72;
export const CELL = 96;
export const PIECE_RADIUS = 41;

export const BOARD_SVG_WIDTH = MARGIN_X * 2 + (BOARD_FILES - 1) * CELL; // 904
export const BOARD_SVG_HEIGHT = MARGIN_Y * 2 + (BOARD_RANKS - 1) * CELL; // 1008

export interface BoardPoint {
  x: number;
  y: number;
}

export function squareToPoint(sq: Square, flipped: boolean): BoardPoint {
  const file = fileOf(sq);
  const rank = rankOf(sq);
  const visualCol = flipped ? BOARD_FILES - 1 - file : file;
  const visualRow = flipped ? rank : BOARD_RANKS - 1 - rank;
  return {
    x: MARGIN_X + visualCol * CELL,
    y: MARGIN_Y + visualRow * CELL,
  };
}

export function fileRankToPoint(file: number, rank: number, flipped: boolean): BoardPoint {
  return squareToPoint(squareOf(file, rank), flipped);
}

export function pointToSquare(svgX: number, svgY: number, flipped: boolean): Square | null {
  const visualCol = Math.round((svgX - MARGIN_X) / CELL);
  const visualRow = Math.round((svgY - MARGIN_Y) / CELL);
  if (
    visualCol < 0 ||
    visualCol >= BOARD_FILES ||
    visualRow < 0 ||
    visualRow >= BOARD_RANKS
  ) {
    return null;
  }

  const cx = MARGIN_X + visualCol * CELL;
  const cy = MARGIN_Y + visualRow * CELL;
  const dist = Math.hypot(svgX - cx, svgY - cy);
  if (dist > CELL * 0.49) return null;

  const file = flipped ? BOARD_FILES - 1 - visualCol : visualCol;
  const rank = flipped ? visualRow : BOARD_RANKS - 1 - visualRow;
  return squareOf(file, rank);
}
