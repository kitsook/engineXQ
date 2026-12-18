import type { Move, Square } from '@/core/xiangqi';
import type { BoardTheme } from '@/themes/boardThemes';
import { PIECE_RADIUS, squareToPoint } from './boardGeometry';

export interface BoardArrow {
  from: Square;
  to: Square;
  color: string;
  opacity?: number;
  label?: string;
}

interface BoardOverlaysProps {
  theme: BoardTheme;
  flipped: boolean;
  lastMove: Move | null;
  selectedSquare: Square | null;
  legalMovesForSelected: Move[];
  arrows?: BoardArrow[];
}

function CornerBrackets({
  cx,
  cy,
  color,
  size = PIECE_RADIUS + 4,
  arm = 14,
  strokeWidth = 3.5,
}: {
  cx: number;
  cy: number;
  color: string;
  size?: number;
  arm?: number;
  strokeWidth?: number;
}) {
  const x1 = cx - size;
  const x2 = cx + size;
  const y1 = cy - size;
  const y2 = cy + size;
  const d = [
    `M ${x1} ${y1 + arm} V ${y1} H ${x1 + arm}`,
    `M ${x2 - arm} ${y1} H ${x2} V ${y1 + arm}`,
    `M ${x1} ${y2 - arm} V ${y2} H ${x1 + arm}`,
    `M ${x2 - arm} ${y2} H ${x2} V ${y2 - arm}`,
  ].join(' ');
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

export function BoardOverlays({
  theme,
  flipped,
  lastMove,
  selectedSquare,
  legalMovesForSelected,
  arrows = [],
}: BoardOverlaysProps) {
  return (
    <g style={{ pointerEvents: 'none' }}>
      {/* Last move origin + destination highlight */}
      {lastMove && (() => {
        const fromPt = squareToPoint(lastMove.from, flipped);
        const toPt = squareToPoint(lastMove.to, flipped);
        return (
          <>
            <circle
              cx={fromPt.x}
              cy={fromPt.y}
              r={18}
              fill={theme.lastMoveFromFill}
              stroke={theme.lastMoveToStroke}
              strokeWidth={2}
              strokeDasharray="4 4"
            />
            <CornerBrackets
              cx={toPt.x}
              cy={toPt.y}
              color={theme.lastMoveToStroke}
              size={PIECE_RADIUS + 3}
              arm={13}
              strokeWidth={3.5}
            />
          </>
        );
      })()}

      {/* Selected piece highlight */}
      {selectedSquare !== null && (() => {
        const pt = squareToPoint(selectedSquare, flipped);
        return (
          <CornerBrackets
            cx={pt.x}
            cy={pt.y}
            color={theme.selectedStroke}
            size={PIECE_RADIUS + 5}
            arm={16}
            strokeWidth={4}
          />
        );
      })()}

      {/* Legal move target dots / capture rings */}
      {legalMovesForSelected.map((move) => {
        const pt = squareToPoint(move.to, flipped);
        if (move.captured) {
          return (
            <circle
              key={`legal-${move.to}`}
              cx={pt.x}
              cy={pt.y}
              r={PIECE_RADIUS + 4}
              fill="none"
              stroke={theme.legalCaptureRing}
              strokeWidth={5}
            />
          );
        }
        return (
          <circle
            key={`legal-${move.to}`}
            cx={pt.x}
            cy={pt.y}
            r={13}
            fill={theme.legalDotFill}
          />
        );
      })}

      {/* Engine / Analysis PV Arrows (ready for Phase 5) */}
      {arrows.map((arrow, idx) => {
        const start = squareToPoint(arrow.from, flipped);
        const end = squareToPoint(arrow.to, flipped);
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const len = Math.hypot(dx, dy);
        if (len < 1) return null;

        const ux = dx / len;
        const uy = dy / len;
        const shortenStart = 20;
        const shortenEnd = 24;
        const sx = start.x + ux * shortenStart;
        const sy = start.y + uy * shortenStart;
        const ex = end.x - ux * shortenEnd;
        const ey = end.y - uy * shortenEnd;
        const opacity = arrow.opacity ?? 0.8;

        const headLen = 20;
        const headWidth = 14;
        const tipX = end.x - ux * 10;
        const tipY = end.y - uy * 10;
        const baseX = tipX - ux * headLen;
        const baseY = tipY - uy * headLen;
        const perpX = -uy;
        const perpY = ux;
        const p1x = baseX + perpX * headWidth;
        const p1y = baseY + perpY * headWidth;
        const p2x = baseX - perpX * headWidth;
        const p2y = baseY - perpY * headWidth;

        return (
          <g key={`arrow-${idx}`} data-board-arrow="true" opacity={opacity}>
            <line
              x1={sx}
              y1={sy}
              x2={ex}
              y2={ey}
              stroke={arrow.color}
              strokeWidth={10}
              strokeLinecap="round"
            />
            <polygon
              points={`${tipX},${tipY} ${p1x},${p1y} ${p2x},${p2y}`}
              fill={arrow.color}
            />
            {arrow.label && (
              <g transform={`translate(${(sx + ex) / 2}, ${(sy + ey) / 2})`}>
                <circle r={13} fill={arrow.color} stroke="#0c0a09" strokeWidth={2} />
                <text
                  x={0}
                  y={1}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#ffffff"
                  fontSize={14}
                  fontWeight={800}
                  fontFamily="system-ui, sans-serif"
                >
                  {arrow.label}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}
