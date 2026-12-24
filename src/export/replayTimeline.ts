import {
  type BoardState,
  type Move,
  type MoveTree,
  type Side,
  getGameStatus,
  isInCheck,
  parseFen,
} from '@/core/xiangqi';
import type { NotationFormat } from '@/store/uiStore';

export type ReplaySpeedPreset = 'fast' | 'normal' | 'slow';
export type ReplaySizePreset = 'compact' | 'hd';
export type ReplayRangeMode = 'full' | 'toCurrent';

export const REPLAY_SPEED_MS: Record<ReplaySpeedPreset, number> = {
  fast: 500,
  normal: 900,
  slow: 1400,
};

export const REPLAY_START_HOLD_MS = 1000;
export const REPLAY_END_HOLD_MS = 2500;

export const REPLAY_SIZE_WIDTH: Record<ReplaySizePreset, number> = {
  compact: 452,
  hd: 678,
};

export interface ReplayFrameSpec {
  index: number;
  ply: number;
  board: BoardState;
  lastMove: Move | null;
  inCheckSide: Side | null;
  moveNumberPrefix: string;
  moveLabel: string;
  isStart: boolean;
  isEnd: boolean;
  delayMs: number;
  resultText: string | null;
}

export interface BuildReplayTimelineParams {
  tree: MoveTree;
  currentNodeId: string;
  range: ReplayRangeMode;
  notationFormat: NotationFormat;
  speed: ReplaySpeedPreset;
}

export function buildReplayTimeline({
  tree,
  currentNodeId,
  range,
  notationFormat,
  speed,
}: BuildReplayTimelineParams): ReplayFrameSpec[] {
  const nodes =
    range === 'toCurrent'
      ? tree.getPathTo(currentNodeId)
      : tree.getActiveLine(currentNodeId);

  if (nodes.length === 0) return [];

  const stepMs = REPLAY_SPEED_MS[speed];
  const positionHashes = nodes.map((n) => n.hash);

  return nodes.map((node, index) => {
    const board = parseFen(node.fen);
    const isStart = index === 0;
    const isEnd = index === nodes.length - 1;
    const inCheckSide = isInCheck(board, board.turn) ? board.turn : null;
    const moveNumberPrefix = node.move ? tree.getMoveNumberPrefix(node) : '';
    const moveLabel = node.move ? tree.getMoveLabel(node, notationFormat) : '';

    let delayMs = stepMs;
    if (isEnd) {
      delayMs = Math.max(REPLAY_END_HOLD_MS, stepMs);
    } else if (isStart) {
      delayMs = Math.max(REPLAY_START_HOLD_MS, stepMs);
    }

    let resultText: string | null = null;
    if (isEnd && nodes.length > 1) {
      const status = getGameStatus(board, positionHashes);
      if (status.state === 'checkmate' || status.state === 'stalemate') {
        resultText = status.winner === 'red' ? '1-0' : '0-1';
      } else if (status.state === 'draw') {
        resultText = '1/2-1/2';
      }
    }

    return {
      index,
      ply: node.ply,
      board,
      lastMove: node.move,
      inCheckSide,
      moveNumberPrefix,
      moveLabel,
      isStart,
      isEnd,
      delayMs,
      resultText,
    };
  });
}

export interface DirtyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes the tight bounding rectangle of RGBA pixels that differ between two
 * equal-sized frames. Returns `null` if the two frames are pixel-identical.
 */
export function computeDirtyRect(
  prevRgba: Uint8ClampedArray | Uint8Array,
  currRgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): DirtyRect | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      if (
        prevRgba[idx] !== currRgba[idx] ||
        prevRgba[idx + 1] !== currRgba[idx + 1] ||
        prevRgba[idx + 2] !== currRgba[idx + 2] ||
        prevRgba[idx + 3] !== currRgba[idx + 3]
      ) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export const GIF_TRANSPARENT_INDEX = 255;

export type RgbColor = [number, number, number];

/**
 * Merges a quantized base palette with guaranteed accent colors into:
 * - `activePalette` (up to 255 colors, indices 0..254) for `applyPalette`, and
 * - `globalPalette` (padded to 256 colors with slot 255 reserved for transparency).
 */
export function buildGlobalGifPalette(
  quantizedPalette: readonly RgbColor[],
  accentColors: readonly RgbColor[],
): { activePalette: RgbColor[]; globalPalette: RgbColor[] } {
  const activePalette: RgbColor[] = [];
  const seen = new Set<number>();

  const pushUnique = (rgb: RgbColor) => {
    if (activePalette.length >= GIF_TRANSPARENT_INDEX) return;
    const key = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
    if (seen.has(key)) return;
    seen.add(key);
    activePalette.push([rgb[0], rgb[1], rgb[2]]);
  };

  for (const color of quantizedPalette) {
    pushUnique(color);
  }
  for (const color of accentColors) {
    pushUnique(color);
  }

  const globalPalette: RgbColor[] = [...activePalette];
  while (globalPalette.length < GIF_TRANSPARENT_INDEX + 1) {
    globalPalette.push([0, 0, 0]);
  }
  return { activePalette, globalPalette };
}

/**
 * Produces a delta-indexed frame for GIF89a `dispose: 1` + transparency optimization:
 * pixels whose palette index matches `prevIndexed` are set to `transparentIndex`,
 * allowing LZW compression to collapse unchanged regions of the board to near-zero bytes.
 * Also updates `prevIndexed` in-place to reflect `currIndexed`.
 */
export function buildTransparentDeltaFrame(
  prevIndexed: Uint8Array,
  currIndexed: Uint8Array,
  transparentIndex: number = GIF_TRANSPARENT_INDEX,
): Uint8Array {
  const len = currIndexed.length;
  const delta = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const curr = currIndexed[i]!;
    if (curr === prevIndexed[i]) {
      delta[i] = transparentIndex;
    } else {
      delta[i] = curr;
      prevIndexed[i] = curr;
    }
  }
  return delta;
}

/**
 * Copies a sub-rectangle out of a full-frame RGBA buffer into a tightly packed RGBA Uint8Array.
 */
export function extractSubRectRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  fullWidth: number,
  rect: DirtyRect,
): Uint8Array {
  const out = new Uint8Array(rect.width * rect.height * 4);
  const srcStride = fullWidth * 4;
  const dstStride = rect.width * 4;

  for (let row = 0; row < rect.height; row++) {
    const srcStart = (rect.y + row) * srcStride + rect.x * 4;
    const dstStart = row * dstStride;
    out.set(rgba.subarray(srcStart, srcStart + dstStride), dstStart);
  }
  return out;
}
