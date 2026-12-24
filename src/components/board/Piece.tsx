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
  idPrefix?: string;
}

export function SymbolicGlyph({ type, color }: { type: PieceType; color: string }) {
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

const WOOD_GRAIN_ANGLES: Record<PieceType, number> = {
  k: -12,
  a: 16,
  b: -24,
  n: 8,
  r: -6,
  c: 21,
  p: -17,
};

const STONE_VEIN_ANGLES: Record<PieceType, number> = {
  k: 18,
  a: -42,
  b: 64,
  n: -15,
  r: 112,
  c: -78,
  p: 39,
};

export function PieceThemeDefs({
  theme,
  idPrefix = '',
}: {
  theme: PieceTheme;
  idPrefix?: string;
}) {
  const gradId = `${idPrefix}piece-grad-${theme.id}`;
  const rimGradId = `${idPrefix}piece-rim-${theme.id}`;
  const textureId = `${idPrefix}piece-texture-${theme.id}`;

  if (!theme.surfaceTexture) {
    return (
      <radialGradient id={gradId} cx="35%" cy="28%" r="72%">
        <stop offset="0%" stopColor={theme.discHighlight} />
        <stop offset="100%" stopColor={theme.discFill} />
      </radialGradient>
    );
  }

  if (theme.surfaceTexture === 'stone') {
    return (
      <>
        {/* Honed marble / seal-stone radial lighting */}
        <radialGradient id={gradId} cx="33%" cy="26%" r="75%">
          <stop offset="0%" stopColor="#fdfbf7" />
          <stop offset="46%" stopColor="#efeae0" />
          <stop offset="82%" stopColor="#dbd4c6" />
          <stop offset="100%" stopColor="#bdb5a6" />
        </radialGradient>

        {/* Chiseled stone bevel rim */}
        <linearGradient id={rimGradId} x1="15%" y1="10%" x2="85%" y2="90%">
          <stop offset="0%" stopColor="#8d877e" />
          <stop offset="46%" stopColor="#57534e" />
          <stop offset="100%" stopColor="#2f2c29" />
        </linearGradient>

        {/* Pure-SVG veined marble & mineral speckle overlay */}
        <pattern
          id={textureId}
          width="1"
          height="1"
          patternContentUnits="objectBoundingBox"
          viewBox="0 0 100 100"
        >
          {/* Soft mineral cloud washes */}
          <path
            d="M-6,18 C18,6 42,28 68,14 C84,6 96,12 106,8 L106,36 C86,44 64,28 40,40 C18,50 4,36 -6,42 Z"
            fill="#6b655c"
            opacity="0.065"
          />
          <path
            d="M-6,62 C22,52 46,74 74,60 C88,53 96,60 106,56 L106,84 C84,92 58,76 34,88 C14,96 2,82 -6,86 Z"
            fill="#7d715c"
            opacity="0.06"
          />
          <ellipse cx="70" cy="36" rx="26" ry="14" transform="rotate(-18 70 36)" fill="#57534e" opacity="0.045" />
          <ellipse cx="28" cy="74" rx="24" ry="12" transform="rotate(14 28 74)" fill="#8c7d65" opacity="0.045" />

          {/* Branching marble veins + companion calcite highlights */}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {/* Primary diagonal mineral vein */}
            <path
              d="M-4,28 C12,24 22,34 36,30 C48,26 56,18 70,22 C82,25 90,14 104,16"
              stroke="#57534e"
              strokeWidth="1.5"
              opacity="0.14"
            />
            <path
              d="M-4,29.3 C12,25.3 22,35.3 36,31.3 C48,27.3 56,19.3 70,23.3 C82,26.3 90,15.3 104,17.3"
              stroke="#ffffff"
              strokeWidth="0.95"
              opacity="0.34"
            />
            {/* Secondary fork off primary vein */}
            <path
              d="M36,30 C44,36 52,44 64,46 C76,48 86,42 102,48"
              stroke="#44403c"
              strokeWidth="0.85"
              opacity="0.16"
            />
            <path
              d="M36,31.1 C44,37.1 52,45.1 64,47.1 C76,49.1 86,43.1 102,49.1"
              stroke="#ffffff"
              strokeWidth="0.65"
              opacity="0.28"
            />

            {/* Lower cross-vein */}
            <path
              d="M-4,74 C16,78 28,66 44,70 C58,74 68,84 84,78 C92,75 98,70 104,72"
              stroke="#57534e"
              strokeWidth="1.35"
              opacity="0.14"
            />
            <path
              d="M-4,75.2 C16,79.2 28,67.2 44,71.2 C58,75.2 68,85.2 84,79.2 C92,76.2 98,71.2 104,73.2"
              stroke="#ffffff"
              strokeWidth="0.85"
              opacity="0.32"
            />
            {/* Delicate hairline mineral fracture */}
            <path
              d="M44,70 C50,62 58,58 68,59 C76,60 82,54 90,56"
              stroke="#44403c"
              strokeWidth="0.7"
              opacity="0.15"
            />
            <path
              d="M14,48 C22,52 30,49 38,54 C46,58 50,55 56,58"
              stroke="#6b6358"
              strokeWidth="0.75"
              opacity="0.13"
            />
            <path
              d="M14,49 C22,53 30,50 38,55 C46,59 50,56 56,59"
              stroke="#ffffff"
              strokeWidth="0.6"
              opacity="0.26"
            />
          </g>

          {/* Fine mineral grain & mica speckles */}
          <g>
            <circle cx="19" cy="18" r="0.75" fill="#44403c" opacity="0.16" />
            <circle cx="48" cy="15" r="0.55" fill="#57534e" opacity="0.15" />
            <circle cx="79" cy="29" r="0.8" fill="#44403c" opacity="0.14" />
            <circle cx="24" cy="43" r="0.65" fill="#6b6358" opacity="0.16" />
            <circle cx="62" cy="39" r="0.55" fill="#ffffff" opacity="0.34" />
            <circle cx="84" cy="59" r="0.7" fill="#44403c" opacity="0.15" />
            <circle cx="34" cy="61" r="0.6" fill="#ffffff" opacity="0.32" />
            <circle cx="17" cy="83" r="0.75" fill="#57534e" opacity="0.15" />
            <circle cx="66" cy="84" r="0.65" fill="#44403c" opacity="0.16" />
            <circle cx="53" cy="74" r="0.55" fill="#ffffff" opacity="0.3" />
          </g>
        </pattern>
      </>
    );
  }

  return (
    <>
      {/* Turned dark-walnut wood radial lighting */}
      <radialGradient id={gradId} cx="34%" cy="26%" r="74%">
        <stop offset="0%" stopColor="#d1a97a" />
        <stop offset="50%" stopColor="#b88a58" />
        <stop offset="84%" stopColor="#9c6e3f" />
        <stop offset="100%" stopColor="#7a512a" />
      </radialGradient>

      {/* Directional deep-walnut bevel rim for strong board contrast */}
      <linearGradient id={rimGradId} x1="15%" y1="10%" x2="85%" y2="90%">
        <stop offset="0%" stopColor="#5d3a1c" />
        <stop offset="45%" stopColor="#3c230e" />
        <stop offset="100%" stopColor="#1e1005" />
      </linearGradient>

      {/* Pure-SVG dark walnut grain overlay */}
      <pattern
        id={textureId}
        width="1"
        height="1"
        patternContentUnits="objectBoundingBox"
        viewBox="0 0 100 100"
      >
        {/* Soft growth-ring tonal bands */}
        <path
          d="M-6,14 C24,9 58,20 106,12 L106,24 C58,31 24,20 -6,26 Z"
          fill="#361d0b"
          opacity="0.11"
        />
        <path
          d="M-6,46 C28,40 62,53 106,45 L106,59 C62,67 28,53 -6,60 Z"
          fill="#2c1708"
          opacity="0.125"
        />
        <path
          d="M-6,76 C26,71 64,82 106,74 L106,87 C64,94 26,83 -6,89 Z"
          fill="#361d0b"
          opacity="0.11"
        />

        {/* Organic fine wood fibers */}
        <g fill="none" strokeLinecap="round">
          <path d="M-4,8 C22,4 56,14 104,7" stroke="#311a09" strokeWidth="0.9" opacity="0.21" />
          <path d="M-4,17 C26,12 58,22 104,15" stroke="#261306" strokeWidth="1.25" opacity="0.21" />
          <path d="M-4,23 C30,19 60,28 104,22" stroke="#ebcca2" strokeWidth="0.85" opacity="0.18" />
          <path d="M-4,31 C24,27 64,37 104,30" stroke="#311a09" strokeWidth="0.85" opacity="0.19" />
          <path d="M-4,39 C28,33 60,45 104,38" stroke="#261306" strokeWidth="1.35" opacity="0.21" />
          <path d="M-4,44 C32,39 62,49 104,43" stroke="#ebcca2" strokeWidth="0.8" opacity="0.18" />
          <path d="M-4,52 C22,47 58,59 104,51" stroke="#311a09" strokeWidth="1.15" opacity="0.21" />
          <path d="M-4,61 C28,56 64,67 104,60" stroke="#261306" strokeWidth="0.9" opacity="0.2" />
          <path d="M-4,67 C26,63 62,72 104,66" stroke="#ebcca2" strokeWidth="0.9" opacity="0.18" />
          <path d="M-4,74 C30,69 60,80 104,73" stroke="#311a09" strokeWidth="1.3" opacity="0.21" />
          <path d="M-4,84 C24,79 62,89 104,82" stroke="#261306" strokeWidth="1.0" opacity="0.21" />
          <path d="M-4,92 C28,88 58,97 104,91" stroke="#311a09" strokeWidth="0.85" opacity="0.19" />

          {/* Subtle hardwood pore flecks aligned with fibers */}
          <path d="M18,21 Q23,20 28,21.5" stroke="#241205" strokeWidth="0.95" opacity="0.24" />
          <path d="M64,28 Q70,29.5 76,28.5" stroke="#241205" strokeWidth="0.85" opacity="0.24" />
          <path d="M32,48 Q39,47 45,48.5" stroke="#241205" strokeWidth="0.95" opacity="0.24" />
          <path d="M72,56 Q78,57 84,56" stroke="#241205" strokeWidth="0.85" opacity="0.24" />
          <path d="M22,71 Q28,70 35,71.5" stroke="#241205" strokeWidth="0.9" opacity="0.24" />
          <path d="M56,80 Q63,81 69,79.5" stroke="#241205" strokeWidth="0.95" opacity="0.24" />
        </g>
      </pattern>
    </>
  );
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
  idPrefix = '',
}: PieceProps) {
  const isRed = piece.side === 'red';
  const inkColor = isRed ? theme.redText : theme.blackText;
  const ringColor = isRed ? theme.redRing : theme.blackRing;
  const label = theme.labels[piece.side][piece.type];

  const scale = isDragging ? 1.12 : isSelected ? 1.05 : 1;
  const shadowOffsetY = isDragging ? 9 : isSelected ? 5 : 3.5;
  const shadowBlurOpacity = isDragging ? 0.48 : isSelected ? 0.36 : theme.surfaceTexture === 'wood' ? 0.42 : 0.32;
  const hasSurfaceTexture = Boolean(theme.surfaceTexture);
  const textureAngle =
    theme.surfaceTexture === 'stone'
      ? STONE_VEIN_ANGLES[piece.type] + (piece.side === 'black' ? 53 : -29)
      : WOOD_GRAIN_ANGLES[piece.type] + (piece.side === 'black' ? 11 : -7);
  const incisedHighlight = theme.surfaceTexture === 'stone' ? '#ffffff' : '#f1d6b0';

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
        fill={hasSurfaceTexture ? `url(#${idPrefix}piece-rim-${theme.id})` : theme.discBorder}
      />

      {/* Main disc face */}
      <circle
        cx={0}
        cy={-1.2}
        r={radius - 2.4}
        fill={`url(#${idPrefix}piece-grad-${theme.id})`}
      />

      {/* Procedural wood grain / marble stone overlay + bevel highlight */}
      {hasSurfaceTexture && (
        <>
          <circle
            cx={0}
            cy={-1.2}
            r={radius - 2.4}
            transform={`rotate(${textureAngle}, 0, -1.2)`}
            fill={`url(#${idPrefix}piece-texture-${theme.id})`}
          />
          <circle
            cx={0}
            cy={-1.2}
            r={radius - 3.1}
            fill="none"
            stroke={incisedHighlight}
            strokeWidth={1.1}
            opacity={theme.surfaceTexture === 'stone' ? 0.42 : 0.32}
          />
        </>
      )}

      {/* Incised carved-ring light catch */}
      {hasSurfaceTexture && (
        <>
          <circle
            cx={0}
            cy={-0.1}
            r={radius - 6.5}
            fill="none"
            stroke={incisedHighlight}
            strokeWidth={theme.hasDoubleRing ? 2.2 : 2.6}
            opacity={0.42}
          />
          {theme.hasDoubleRing && (
            <circle
              cx={0}
              cy={-0.2}
              r={radius - 10.5}
              fill="none"
              stroke={incisedHighlight}
              strokeWidth={1.1}
              opacity={0.35}
            />
          )}
        </>
      )}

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
        <>
          {hasSurfaceTexture && (
            <text
              x={0}
              y={-0.1 + radius * (theme.textYScale ?? 0.055)}
              lang="en"
              aria-hidden="true"
              textAnchor="middle"
              dominantBaseline="central"
              fill={incisedHighlight}
              opacity={theme.surfaceTexture === 'wood' ? 0.5 : 0.45}
              fontFamily={theme.fontFamily}
              fontSize={radius * (theme.fontSizeScale ?? 1.12)}
              fontWeight={theme.fontWeight ?? 700}
              style={{ userSelect: 'none' }}
            >
              {label}
            </text>
          )}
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
        </>
      )}
    </g>
  );
}

export interface MiniPieceIconProps {
  piece: XiangqiPiece;
  theme: PieceTheme;
  className?: string;
}

/**
 * Compact, theme-aware mini piece icon for PlayerBar captured trays.
 * Uses solid fills without SVG <defs> IDs so repeated instances never collide
 * and characters remain crisp at 18–22px while preserving `lang="en"`.
 */
export function MiniPieceIcon({ piece, theme, className = 'h-5 w-5' }: MiniPieceIconProps) {
  const isRed = piece.side === 'red';
  const inkColor = isRed ? theme.redText : theme.blackText;
  const ringColor = isRed ? theme.redRing : theme.blackRing;
  const label = theme.labels[piece.side][piece.type];
  const radius = 24;

  return (
    <svg viewBox="-26 -26 52 52" className={`shrink-0 ${className}`} aria-hidden="true">
      <circle cx={0} cy={0} r={radius} fill={theme.discBorder} />
      <circle cx={0} cy={0} r={radius - 2} fill={theme.discHighlight} />
      <circle
        cx={0}
        cy={0}
        r={radius - 5}
        fill="none"
        stroke={ringColor}
        strokeWidth={2.2}
        opacity={0.9}
      />
      {theme.renderMode === 'symbolic' ? (
        <g transform="scale(0.68)">
          <SymbolicGlyph type={piece.type} color={inkColor} />
        </g>
      ) : (
        <text
          x={0}
          y={radius * (theme.textYScale ?? 0.055)}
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
    </svg>
  );
}

export function PiecePreview({ theme }: { theme: PieceTheme }) {
  return (
    <svg viewBox="0 0 110 56" className="h-9 w-[72px] shrink-0" aria-hidden="true">
      <defs>
        <PieceThemeDefs theme={theme} idPrefix="preview-" />
      </defs>
      <Piece
        piece={{ side: 'red', type: 'k' }}
        cx={29}
        cy={28}
        theme={theme}
        radius={23}
        idPrefix="preview-"
      />
      <Piece
        piece={{ side: 'black', type: 'n' }}
        cx={81}
        cy={28}
        theme={theme}
        radius={23}
        idPrefix="preview-"
      />
    </svg>
  );
}
