import type { Piece as XiangqiPiece, PieceType } from '@/core/xiangqi';
import type { PieceTheme } from '@/themes/pieceThemes';
import { PIECE_RADIUS } from './boardGeometry';

interface PieceProps {
  piece: XiangqiPiece;
  cx: number;
  cy: number;
  theme: PieceTheme;
  isSelected?: boolean;
  isDragging?: boolean;
  isInCheck?: boolean;
  radius?: number;
}

function SymbolicGlyph({ type, color }: { type: PieceType; color: string }) {
  switch (type) {
    case 'k': // General: Crown + star
      return (
        <g fill={color} stroke={color} strokeWidth="1.5" strokeLinejoin="round">
          <path d="M-16 12 L-19 -6 L-8 2 L0 -14 L8 2 L19 -6 L16 12 Z" />
          <rect x="-15" y="14" width="30" height="4" rx="1.5" />
        </g>
      );
    case 'a': // Advisor: Palace Shield
      return (
        <g fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round">
          <path d="M0 -18 L16 -10 V3 C16 12 8 18 0 21 C-8 18 -16 12 -16 3 V-10 Z" fill={color} fillOpacity="0.14" />
          <path d="M0 -10 V12 M-9 0 H9" strokeWidth="2.6" />
        </g>
      );
    case 'b': // Elephant: Stylized Diamond / Minister Crest
      return (
        <g fill="none" stroke={color} strokeWidth="2.8" strokeLinejoin="round">
          <polygon points="0,-19 18,0 0,19 -18,0" fill={color} fillOpacity="0.14" />
          <circle cx="0" cy="0" r="6" fill={color} />
        </g>
      );
    case 'n': // Horse: Knight silhouette
      return (
        <path
          d="M-12 16 H14 V11 L8 8 C11 2 11 -8 5 -15 L2 -19 L-2 -14 C-10 -12 -16 -5 -15 2 L-8 0 L-4 -3 C-4 3 -8 8 -12 11 Z"
          fill={color}
        />
      );
    case 'r': // Chariot: Fortress Rook
      return (
        <g fill={color}>
          <path d="M-15 -16 H-8 V-10 H-3 V-16 H3 V-10 H8 V-16 H15 V-6 L11 -2 V10 L15 14 V17 H-15 V14 L-11 10 V-2 L-15 -6 Z" />
        </g>
      );
    case 'c': // Cannon: Barrel + Carriage Wheel
      return (
        <g fill={color} stroke={color} strokeLinecap="round">
          <path d="M-16 -2 L14 -14 L18 -6 L-12 6 Z" />
          <circle cx="-4" cy="10" r="8" fill="none" strokeWidth="3.2" />
          <circle cx="-4" cy="10" r="2.5" />
          <line x1="4" y1="12" x2="17" y2="16" strokeWidth="3.2" />
        </g>
      );
    case 'p': // Soldier: Spearhead + Banner
      return (
        <g fill={color}>
          <circle cx="0" cy="-9" r="7.5" />
          <path d="M-13 15 C-13 3 -7 -1 0 -1 C7 -1 13 3 13 15 Z" />
        </g>
      );
  }
}

export function Piece({
  piece,
  cx,
  cy,
  theme,
  isSelected = false,
  isDragging = false,
  isInCheck = false,
  radius = PIECE_RADIUS,
}: PieceProps) {
  const isRed = piece.side === 'red';
  const inkColor = isRed ? theme.redText : theme.blackText;
  const ringColor = isRed ? theme.redRing : theme.blackRing;
  const label = theme.labels[piece.side][piece.type];

  const scale = isDragging ? 1.12 : isSelected ? 1.05 : 1;
  const shadowOffsetY = isDragging ? 9 : isSelected ? 5 : 3;
  const shadowBlurOpacity = isDragging ? 0.45 : 0.32;

  return (
    <g
      transform={`translate(${cx}, ${cy}) scale(${scale})`}
      style={{
        pointerEvents: 'none',
        transition: isDragging ? 'none' : 'transform 110ms ease-out',
      }}
    >
      {/* Check halo */}
      {isInCheck && (
        <circle
          cx={0}
          cy={0}
          r={radius + 6}
          fill="none"
          stroke="#ef4444"
          strokeWidth={5}
          opacity={0.9}
        >
          <animate
            attributeName="r"
            values={`${radius + 3};${radius + 9};${radius + 3}`}
            dur="1.1s"
            repeatCount="indefinite"
          />
          <animate
            attributeName="opacity"
            values="0.95;0.35;0.95"
            dur="1.1s"
            repeatCount="indefinite"
          />
        </circle>
      )}

      {/* Drop shadow */}
      <circle
        cx={0}
        cy={shadowOffsetY}
        r={radius}
        fill={theme.discShadow}
        opacity={shadowBlurOpacity}
      />

      {/* Base rim */}
      <circle
        cx={0}
        cy={0}
        r={radius}
        fill={theme.discBorder}
      />

      {/* Main disc face */}
      <circle
        cx={0}
        cy={-1.2}
        r={radius - 2.4}
        fill={`url(#piece-grad-${theme.id})`}
      />

      {/* Outer decorative ring */}
      <circle
        cx={0}
        cy={-1}
        r={radius - 6.5}
        fill="none"
        stroke={ringColor}
        strokeWidth={theme.hasDoubleRing ? 2.4 : 2.8}
        opacity={0.88}
      />

      {theme.hasDoubleRing && (
        <circle
          cx={0}
          cy={-1}
          r={radius - 10.5}
          fill="none"
          stroke={ringColor}
          strokeWidth={1.1}
          opacity={0.55}
        />
      )}

      {/* Character or Symbolic Icon */}
      {theme.renderMode === 'symbolic' ? (
        <g transform="translate(0, -1) scale(0.95)">
          <SymbolicGlyph type={piece.type} color={inkColor} />
        </g>
      ) : (
        <text
          x={0}
          y={-1 + radius * (theme.textYScale ?? 0.055)}
          lang="en"
          textAnchor="middle"
          dominantBaseline="central"
          fill={inkColor}
          stroke={theme.textStrokeScale ? inkColor : undefined}
          strokeWidth={theme.textStrokeScale ? radius * theme.textStrokeScale : undefined}
          strokeLinejoin={theme.textStrokeScale ? 'round' : undefined}
          fontFamily={theme.fontFamily}
          fontSize={radius * (theme.fontSizeScale ?? 1.12)}
          fontWeight={theme.fontWeight ?? 700}
          style={{ userSelect: 'none' }}
        >
          {label}
        </text>
      )}
    </g>
  );
}

export function PiecePreview({ theme }: { theme: PieceTheme }) {
  return (
    <svg viewBox="0 0 110 56" className="h-9 w-[72px] shrink-0" aria-hidden="true">
      <defs>
        <radialGradient id={`piece-grad-${theme.id}`} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor={theme.discHighlight} />
          <stop offset="100%" stopColor={theme.discFill} />
        </radialGradient>
      </defs>
      <Piece
        piece={{ side: 'red', type: 'k' }}
        cx={29}
        cy={28}
        theme={theme}
        radius={23}
      />
      <Piece
        piece={{ side: 'black', type: 'n' }}
        cx={81}
        cy={28}
        theme={theme}
        radius={23}
      />
    </svg>
  );
}
