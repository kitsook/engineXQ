import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BoardGridSvg } from '@/components/board/BoardGridSvg';
import { Piece, PieceThemeDefs } from '@/components/board/Piece';
import {
  BOARD_SVG_HEIGHT,
  BOARD_SVG_WIDTH,
  PIECE_RADIUS,
  squareToPoint,
} from '@/components/board/boardGeometry';
import {
  BOARD_SIZE,
  type PieceType,
  type Side,
  findKingSquare,
} from '@/core/xiangqi';
import type { NotationFormat } from '@/store/uiStore';
import type { BoardTheme } from '@/themes/boardThemes';
import type { PieceTheme } from '@/themes/pieceThemes';
import { getInlineFontCss } from './fontInliner';
import {
  REPLAY_SIZE_WIDTH,
  type ReplayFrameSpec,
  type ReplaySizePreset,
  type RgbColor,
} from './replayTimeline';

const ALL_SIDES: readonly Side[] = ['red', 'black'];
const ALL_PIECE_TYPES: readonly PieceType[] = ['k', 'a', 'b', 'n', 'r', 'c', 'p'];

const PIECE_SPRITE_VIEWBOX = 104;
const PIECE_SPRITE_HALF = PIECE_SPRITE_VIEWBOX / 2;

export interface ReplayCanvasDimensions {
  width: number;
  height: number;
  boardWidth: number;
  boardHeight: number;
  headerHeight: number;
  footerHeight: number;
  scale: number;
}

export function getReplayDimensions(
  sizePreset: ReplaySizePreset,
  showCaptionBar: boolean,
): ReplayCanvasDimensions {
  const boardWidth = REPLAY_SIZE_WIDTH[sizePreset];
  const scale = boardWidth / BOARD_SVG_WIDTH;
  const boardHeight = Math.round(BOARD_SVG_HEIGHT * scale);
  const headerHeight = showCaptionBar ? Math.round(72 * scale) : 0;
  const footerHeight = showCaptionBar ? (sizePreset === 'hd' ? 58 : 38) : 0;

  return {
    width: boardWidth,
    height: boardHeight + headerHeight + footerHeight,
    boardWidth,
    boardHeight,
    headerHeight,
    footerHeight,
    scale,
  };
}

export interface BoardSpriteCache {
  boardCanvas: HTMLCanvasElement;
  pieceCanvases: Record<string, HTMLCanvasElement>;
  pieceSpritePx: number;
  dimensions: ReplayCanvasDimensions;
}

export interface SpriteCacheOptions {
  boardTheme: BoardTheme;
  pieceTheme: PieceTheme;
  flipped: boolean;
  showCoordinates: boolean;
  notationFormat: NotationFormat;
  sizePreset: ReplaySizePreset;
  showCaptionBar: boolean;
}

export interface FrameCaptionInfo {
  redName: string;
  blackName: string;
  startLabel: string;
  totalMoves: number;
}

function pieceKey(side: Side, type: PieceType): string {
  return `${side}-${type}`;
}

function renderElementToSvgMarkup(element: React.ReactElement): string {
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    flushSync(() => {
      root.render(element);
    });
    const svg = container.querySelector('svg');
    if (!svg) {
      throw new Error('Failed to serialize SVG sprite');
    }
    if (!svg.getAttribute('xmlns')) {
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    return svg.outerHTML;
  } finally {
    root.unmount();
  }
}

async function rasterizeSvgToCanvas(
  svgMarkup: string,
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to rasterize SVG sprite to canvas'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }
    ctx.drawImage(img, 0, 0, width, height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Rasterizes the empty board (1 sprite) and all 14 unique piece types (14 sprites)
 * once at the target export resolution using the exact live SVG components and inlined fonts.
 */
export async function createBoardSpriteCache(
  options: SpriteCacheOptions,
): Promise<BoardSpriteCache> {
  const dimensions = getReplayDimensions(options.sizePreset, options.showCaptionBar);
  const { boardWidth, boardHeight, scale } = dimensions;
  const pieceSpritePx = Math.ceil(PIECE_SPRITE_VIEWBOX * scale);
  const fonts = await getInlineFontCss();

  const boardSvgMarkup = renderElementToSvgMarkup(
    createElement(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: `0 0 ${BOARD_SVG_WIDTH} ${BOARD_SVG_HEIGHT}`,
        width: boardWidth,
        height: boardHeight,
      },
      createElement('defs', null, createElement('style', null, fonts.riverCss)),
      createElement('rect', {
        x: 0,
        y: 0,
        width: BOARD_SVG_WIDTH,
        height: BOARD_SVG_HEIGHT,
        fill: options.boardTheme.frameBg,
      }),
      createElement(BoardGridSvg, {
        boardTheme: options.boardTheme,
        pieceTheme: options.pieceTheme,
        flipped: options.flipped,
        showCoordinates: options.showCoordinates,
        notationFormat: options.notationFormat,
        useSimplifiedRiver: false,
        gradientPrefix: 'exp-board-',
      }),
      createElement('rect', {
        x: 3,
        y: 3,
        width: BOARD_SVG_WIDTH - 6,
        height: BOARD_SVG_HEIGHT - 6,
        fill: 'none',
        stroke: options.boardTheme.frameBorder,
        strokeWidth: 6,
      }),
    ),
  );

  const pieceFontCss =
    options.pieceTheme.id === 'traditional-carved'
      ? fonts.pieceCssByTheme['traditional-carved']
      : options.pieceTheme.id === 'ink-seal'
        ? fonts.pieceCssByTheme['ink-seal']
        : '';

  const pieceEntries: { key: string; markup: string }[] = [];
  for (const side of ALL_SIDES) {
    for (const type of ALL_PIECE_TYPES) {
      const idPrefix = `exp-${side}-${type}-`;
      const markup = renderElementToSvgMarkup(
        createElement(
          'svg',
          {
            xmlns: 'http://www.w3.org/2000/svg',
            viewBox: `${-PIECE_SPRITE_HALF} ${-PIECE_SPRITE_HALF} ${PIECE_SPRITE_VIEWBOX} ${PIECE_SPRITE_VIEWBOX}`,
            width: pieceSpritePx,
            height: pieceSpritePx,
          },
          createElement(
            'defs',
            null,
            pieceFontCss ? createElement('style', null, pieceFontCss) : null,
            createElement(PieceThemeDefs, {
              theme: options.pieceTheme,
              idPrefix,
            }),
          ),
          createElement(Piece, {
            piece: { side, type },
            cx: 0,
            cy: 0,
            theme: options.pieceTheme,
            radius: PIECE_RADIUS,
            idPrefix,
          }),
        ),
      );
      pieceEntries.push({ key: pieceKey(side, type), markup });
    }
  }

  const [boardCanvas, ...pieceCanvasList] = await Promise.all([
    rasterizeSvgToCanvas(boardSvgMarkup, boardWidth, boardHeight),
    ...pieceEntries.map((entry) =>
      rasterizeSvgToCanvas(entry.markup, pieceSpritePx, pieceSpritePx),
    ),
  ]);

  const pieceCanvases: Record<string, HTMLCanvasElement> = {};
  pieceEntries.forEach((entry, idx) => {
    pieceCanvases[entry.key] = pieceCanvasList[idx]!;
  });

  return {
    boardCanvas,
    pieceCanvases,
    pieceSpritePx,
    dimensions,
  };
}

function drawCornerBrackets(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  arm: number,
  strokeStyle: string,
  lineWidth: number,
): void {
  const x1 = cx - size;
  const x2 = cx + size;
  const y1 = cy - size;
  const y2 = cy + size;

  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  // Top-left
  ctx.moveTo(x1, y1 + arm);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 + arm, y1);
  // Top-right
  ctx.moveTo(x2 - arm, y1);
  ctx.lineTo(x2, y1);
  ctx.lineTo(x2, y1 + arm);
  // Bottom-left
  ctx.moveTo(x1, y2 - arm);
  ctx.lineTo(x1, y2);
  ctx.lineTo(x1 + arm, y2);
  // Bottom-right
  ctx.moveTo(x2 - arm, y2);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2, y2 - arm);
  ctx.stroke();
  ctx.restore();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = '…';
  let len = text.length;
  while (len > 0 && ctx.measureText(text.slice(0, len) + ellipsis).width > maxWidth) {
    len -= 1;
  }
  return text.slice(0, len) + ellipsis;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Composites a single replay frame onto `ctx` using the cached board and piece sprites.
 */
export function renderReplayFrame(
  ctx: CanvasRenderingContext2D,
  cache: BoardSpriteCache,
  frame: ReplayFrameSpec,
  options: {
    boardTheme: BoardTheme;
    flipped: boolean;
    showCaptionBar: boolean;
    caption: FrameCaptionInfo;
  },
): void {
  const { width, height, boardHeight, headerHeight, footerHeight, scale } =
    cache.dimensions;
  const { boardTheme, flipped, showCaptionBar, caption } = options;

  ctx.clearRect(0, 0, width, height);

  // 1. Optional Top Header Bar (Red vs Black)
  if (showCaptionBar && headerHeight > 0) {
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, 0, width, headerHeight);

    ctx.fillStyle = boardTheme.frameBorder;
    ctx.fillRect(0, headerHeight - 1, width, 1);

    const padX = Math.round(14 * scale * 2);
    const dotRadius = Math.round(5.5 * (scale * 2));
    const fontSize = Math.round(13 * (scale * 2));
    const midY = headerHeight / 2;

    ctx.font = `600 ${fontSize}px system-ui, -apple-system, "PingFang TC", "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = 'middle';

    const maxNameWidth = Math.max(40, width / 2 - padX - dotRadius * 2 - 22 * scale * 2);

    // Center "vs"
    ctx.fillStyle = '#78716c';
    ctx.textAlign = 'center';
    ctx.fillText('vs', width / 2, midY);

    // Left: Red player
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(padX + dotRadius, midY, dotRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f5f5f4';
    ctx.textAlign = 'left';
    ctx.fillText(
      truncateText(ctx, caption.redName, maxNameWidth),
      padX + dotRadius * 2 + Math.round(7 * scale * 2),
      midY,
    );

    // Right: Black player
    ctx.fillStyle = '#a8a29e';
    ctx.beginPath();
    ctx.arc(width - padX - dotRadius, midY, dotRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#44403c';
    ctx.lineWidth = Math.max(1, scale * 2);
    ctx.stroke();

    ctx.fillStyle = '#e7e5e4';
    ctx.textAlign = 'right';
    ctx.fillText(
      truncateText(ctx, caption.blackName, maxNameWidth),
      width - padX - dotRadius * 2 - Math.round(7 * scale * 2),
      midY,
    );
  }

  // 2. Cached Board Sprite
  const boardOffsetY = headerHeight;
  ctx.drawImage(cache.boardCanvas, 0, boardOffsetY);

  // 3. Static Check Halo behind checked king
  if (frame.inCheckSide) {
    const kingSq = findKingSquare(frame.board, frame.inCheckSide);
    if (kingSq >= 0) {
      const pt = squareToPoint(kingSq, flipped);
      ctx.save();
      ctx.strokeStyle = boardTheme.checkGlow;
      ctx.lineWidth = 5 * scale;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(
        pt.x * scale,
        boardOffsetY + pt.y * scale,
        (PIECE_RADIUS + 6) * scale,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4. Last-Move Origin Circle (drawn on empty origin square)
  if (frame.lastMove) {
    const fromPt = squareToPoint(frame.lastMove.from, flipped);
    ctx.save();
    ctx.fillStyle = boardTheme.lastMoveFromFill;
    ctx.strokeStyle = boardTheme.lastMoveToStroke;
    ctx.lineWidth = 2 * scale;
    ctx.setLineDash([4 * scale, 4 * scale]);
    ctx.beginPath();
    ctx.arc(fromPt.x * scale, boardOffsetY + fromPt.y * scale, 18 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 5. Pieces
  const halfSprite = cache.pieceSpritePx / 2;
  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const piece = frame.board.squares[sq];
    if (!piece) continue;
    const sprite = cache.pieceCanvases[pieceKey(piece.side, piece.type)];
    if (!sprite) continue;
    const pt = squareToPoint(sq, flipped);
    ctx.drawImage(
      sprite,
      Math.round(pt.x * scale - halfSprite),
      Math.round(boardOffsetY + pt.y * scale - halfSprite),
    );
  }

  // 6. Last-Move Destination Corner Brackets (drawn over destination piece)
  if (frame.lastMove) {
    const toPt = squareToPoint(frame.lastMove.to, flipped);
    drawCornerBrackets(
      ctx,
      toPt.x * scale,
      boardOffsetY + toPt.y * scale,
      (PIECE_RADIUS + 3) * scale,
      13 * scale,
      boardTheme.lastMoveToStroke,
      3.5 * scale,
    );
  }

  // 7. Optional Bottom Footer Bar (Move Notation + Progress + Result)
  if (showCaptionBar && footerHeight > 0) {
    const footerY = headerHeight + boardHeight;
    ctx.fillStyle = '#1c1917';
    ctx.fillRect(0, footerY, width, footerHeight);

    // Subtle progress bar along top edge of footer
    const barH = Math.max(2, Math.round(3 * scale * 2));
    ctx.fillStyle = '#292524';
    ctx.fillRect(0, footerY, width, barH);
    const progressRatio =
      caption.totalMoves > 0 ? Math.min(1, frame.index / caption.totalMoves) : 0;
    if (progressRatio > 0) {
      ctx.fillStyle = '#d97706';
      ctx.fillRect(0, footerY, Math.round(width * progressRatio), barH);
    }

    const padX = Math.round(14 * scale * 2);
    const midY = footerY + barH + (footerHeight - barH) / 2;
    const fontSize = Math.round(13.5 * (scale * 2));

    ctx.textBaseline = 'middle';

    // Left: Current move notation (or Start label)
    if (frame.isStart || !frame.lastMove) {
      ctx.fillStyle = '#a8a29e';
      ctx.font = `600 ${fontSize}px system-ui, -apple-system, "PingFang TC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(caption.startLabel, padX, midY);
    } else {
      const movedSide = frame.lastMove.piece.side;
      const dotR = Math.round(4.5 * scale * 2);
      ctx.fillStyle = movedSide === 'red' ? '#dc2626' : '#a8a29e';
      ctx.beginPath();
      ctx.arc(padX + dotR, midY, dotR, 0, Math.PI * 2);
      ctx.fill();

      const moveText = `${frame.moveNumberPrefix} ${frame.moveLabel}`.trim();
      ctx.fillStyle = '#fde68a';
      ctx.font = `700 ${fontSize}px system-ui, -apple-system, "PingFang TC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(moveText, padX + dotR * 2 + Math.round(7 * scale * 2), midY);
    }

    // Right: Result pill (on terminal final frame) + ply counter
    const counterFontSize = Math.round(11.5 * (scale * 2));
    let rightCursor = width - padX;

    if (frame.resultText) {
      ctx.font = `700 ${counterFontSize}px system-ui, -apple-system, sans-serif`;
      const badgePadX = Math.round(8 * scale * 2);
      const badgeH = Math.round(20 * scale * 2);
      const textW = ctx.measureText(frame.resultText).width;
      const badgeW = textW + badgePadX * 2;
      const badgeX = rightCursor - badgeW;
      const badgeY = midY - badgeH / 2;

      const bgColor =
        frame.resultText === '1-0'
          ? '#7f1d1d'
          : frame.resultText === '0-1'
            ? '#292524'
            : '#064e3b';
      const textColor =
        frame.resultText === '1-0'
          ? '#fecaca'
          : frame.resultText === '0-1'
            ? '#e7e5e4'
            : '#a7f3d0';

      ctx.fillStyle = bgColor;
      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, Math.round(5 * scale * 2));
      ctx.fill();

      ctx.fillStyle = textColor;
      ctx.textAlign = 'center';
      ctx.fillText(frame.resultText, badgeX + badgeW / 2, midY + 0.5);

      rightCursor = badgeX - Math.round(10 * scale * 2);
    }

    ctx.fillStyle = '#a8a29e';
    ctx.font = `600 ${counterFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'right';
    ctx.fillText(`${frame.index}/${caption.totalMoves}`, rightCursor, midY);
  }
}

function parseHexToRgb(color: string): RgbColor | null {
  const hex = color.trim();
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return null;
  const val = Number.parseInt(match[1]!, 16);
  return [(val >> 16) & 0xff, (val >> 8) & 0xff, val & 0xff];
}

/**
 * Collects exact accent colors used in overlays and caption bars so the global
 * 256-color GIF palette always preserves crisp highlights, check halos, and text.
 */
export function collectThemeAccentColors(boardTheme: BoardTheme): RgbColor[] {
  const hexColors = [
    boardTheme.lastMoveToStroke,
    boardTheme.checkGlow,
    boardTheme.frameBg,
    boardTheme.frameBorder,
    '#1c1917',
    '#292524',
    '#d97706',
    '#fde68a',
    '#f5f5f4',
    '#a8a29e',
    '#78716c',
    '#dc2626',
    '#7f1d1d',
    '#fecaca',
    '#064e3b',
    '#a7f3d0',
  ];

  const out: RgbColor[] = [];
  for (const hex of hexColors) {
    const rgb = parseHexToRgb(hex);
    if (rgb) out.push(rgb);
  }
  return out;
}
