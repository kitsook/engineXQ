import { BOARD_FILES, BOARD_RANKS } from '@/core/xiangqi';
import type { NotationFormat } from '@/store/uiStore';
import type { BoardTheme } from '@/themes/boardThemes';
import type { PieceTheme } from '@/themes/pieceThemes';
import { PieceThemeDefs } from './Piece';
import {
  BOARD_SVG_HEIGHT,
  BOARD_SVG_WIDTH,
  CELL,
  MARGIN_X,
  MARGIN_Y,
  fileRankToPoint,
} from './boardGeometry';

const STAR_POINTS: readonly [number, number][] = [
  [1, 2],
  [7, 2],
  [0, 3],
  [2, 3],
  [4, 3],
  [6, 3],
  [8, 3],
  [1, 7],
  [7, 7],
  [0, 6],
  [2, 6],
  [4, 6],
  [6, 6],
  [8, 6],
];

const RED_FILE_LABELS = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLACK_FILE_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ICCS_FILE_LABELS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];

function StarMarker({
  file,
  rank,
  flipped,
  stroke,
}: {
  file: number;
  rank: number;
  flipped: boolean;
  stroke: string;
}) {
  const { x, y } = fileRankToPoint(file, rank, flipped);
  const gap = 8;
  const arm = 14;
  const visualCol = flipped ? BOARD_FILES - 1 - file : file;
  const drawLeft = visualCol > 0;
  const drawRight = visualCol < BOARD_FILES - 1;

  const paths: string[] = [];
  if (drawLeft) {
    paths.push(`M ${x - gap - arm} ${y - gap} H ${x - gap} V ${y - gap - arm}`);
    paths.push(`M ${x - gap - arm} ${y + gap} H ${x - gap} V ${y + gap + arm}`);
  }
  if (drawRight) {
    paths.push(`M ${x + gap + arm} ${y - gap} H ${x + gap} V ${y - gap - arm}`);
    paths.push(`M ${x + gap + arm} ${y + gap} H ${x + gap} V ${y + gap + arm}`);
  }

  return (
    <path
      d={paths.join(' ')}
      fill="none"
      stroke={stroke}
      strokeWidth={2.2}
      strokeLinecap="square"
    />
  );
}

interface BoardGridSvgProps {
  boardTheme: BoardTheme;
  pieceTheme: PieceTheme;
  flipped: boolean;
  showCoordinates: boolean;
  notationFormat: NotationFormat;
  useSimplifiedRiver: boolean;
  gradientPrefix?: string;
}

export function BoardGridSvg({
  boardTheme,
  pieceTheme,
  flipped,
  showCoordinates,
  notationFormat,
  useSimplifiedRiver,
  gradientPrefix = '',
}: BoardGridSvgProps) {
  const gridLeft = MARGIN_X;
  const gridRight = MARGIN_X + (BOARD_FILES - 1) * CELL;
  const gridTop = MARGIN_Y;
  const gridBottom = MARGIN_Y + (BOARD_RANKS - 1) * CELL;
  const riverTop = MARGIN_Y + 4 * CELL;
  const riverBottom = MARGIN_Y + 5 * CELL;
  const riverMidY = (riverTop + riverBottom) / 2;

  const topEdgeLabels =
    notationFormat === 'iccs'
      ? flipped
        ? [...ICCS_FILE_LABELS].reverse()
        : ICCS_FILE_LABELS
      : flipped
        ? [...RED_FILE_LABELS].reverse()
        : BLACK_FILE_LABELS;

  const bottomEdgeLabels =
    notationFormat === 'iccs'
      ? flipped
        ? [...ICCS_FILE_LABELS].reverse()
        : ICCS_FILE_LABELS
      : flipped
        ? [...BLACK_FILE_LABELS].reverse()
        : RED_FILE_LABELS;

  const riverRightLabel = useSimplifiedRiver ? '汉界' : '漢界';
  const leftRiverLabel = flipped ? riverRightLabel : '楚河';
  const rightRiverLabel = flipped ? '楚河' : riverRightLabel;
  const riverLeftX = MARGIN_X + 2 * CELL;
  const riverRightX = MARGIN_X + 6 * CELL;
  const riverCharOffset = CELL / 2;
  const boardGradId = `${gradientPrefix}board-grad-${boardTheme.id}`;

  return (
    <>
      <defs>
        <radialGradient id={boardGradId} cx="50%" cy="45%" r="65%">
          <stop offset="0%" stopColor={boardTheme.boardBg} />
          <stop offset="100%" stopColor={boardTheme.boardBgAccent} />
        </radialGradient>
        <PieceThemeDefs theme={pieceTheme} idPrefix={gradientPrefix} />
      </defs>

      {/* Board inner surface */}
      <rect
        x={20}
        y={24}
        width={BOARD_SVG_WIDTH - 40}
        height={BOARD_SVG_HEIGHT - 48}
        rx={10}
        fill={`url(#${boardGradId})`}
      />

      {/* Double outer decorative frame around the 9x10 grid */}
      <rect
        x={gridLeft - 10}
        y={gridTop - 10}
        width={gridRight - gridLeft + 20}
        height={gridBottom - gridTop + 20}
        fill="none"
        stroke={boardTheme.outerBorderStroke}
        strokeWidth={4.5}
      />
      <rect
        x={gridLeft}
        y={gridTop}
        width={gridRight - gridLeft}
        height={gridBottom - gridTop}
        fill="none"
        stroke={boardTheme.gridStroke}
        strokeWidth={2.2}
      />

      {/* Horizontal grid lines (ranks 1..8) */}
      {Array.from({ length: BOARD_RANKS - 2 }, (_, idx) => {
        const y = MARGIN_Y + (idx + 1) * CELL;
        return (
          <line
            key={`h-${idx}`}
            x1={gridLeft}
            y1={y}
            x2={gridRight}
            y2={y}
            stroke={boardTheme.gridStroke}
            strokeWidth={2.2}
          />
        );
      })}

      {/* Vertical grid lines (files 1..7 split across the river) */}
      {Array.from({ length: BOARD_FILES - 2 }, (_, idx) => {
        const x = MARGIN_X + (idx + 1) * CELL;
        return (
          <g key={`v-${idx}`}>
            <line
              x1={x}
              y1={gridTop}
              x2={x}
              y2={riverTop}
              stroke={boardTheme.gridStroke}
              strokeWidth={2.2}
            />
            <line
              x1={x}
              y1={riverBottom}
              x2={x}
              y2={gridBottom}
              stroke={boardTheme.gridStroke}
              strokeWidth={2.2}
            />
          </g>
        );
      })}

      {/* Top & Bottom Palace Diagonals */}
      <g stroke={boardTheme.gridStroke} strokeWidth={2.2}>
        <line
          x1={MARGIN_X + 3 * CELL}
          y1={MARGIN_Y}
          x2={MARGIN_X + 5 * CELL}
          y2={MARGIN_Y + 2 * CELL}
        />
        <line
          x1={MARGIN_X + 5 * CELL}
          y1={MARGIN_Y}
          x2={MARGIN_X + 3 * CELL}
          y2={MARGIN_Y + 2 * CELL}
        />
        <line
          x1={MARGIN_X + 3 * CELL}
          y1={MARGIN_Y + 7 * CELL}
          x2={MARGIN_X + 5 * CELL}
          y2={MARGIN_Y + 9 * CELL}
        />
        <line
          x1={MARGIN_X + 5 * CELL}
          y1={MARGIN_Y + 7 * CELL}
          x2={MARGIN_X + 3 * CELL}
          y2={MARGIN_Y + 9 * CELL}
        />
      </g>

      {/* Star points */}
      {STAR_POINTS.map(([file, rank]) => (
        <StarMarker
          key={`star-${file}-${rank}`}
          file={file}
          rank={rank}
          flipped={flipped}
          stroke={boardTheme.gridStroke}
        />
      ))}

      {/* River Calligraphy: true 180° physical board orientation (楚河 faces Black, 漢界 faces Red) */}
      <g
        lang="en"
        fill={boardTheme.riverTextColor}
        fontFamily='"MasaFont", "Kaiti TC", "STKaiti", "DFKai-SB", "KaiTi", "Noto Serif TC", Georgia, serif'
        fontSize={72}
        fontWeight={700}
        style={{ userSelect: 'none', pointerEvents: 'none' }}
      >
        <text
          x={riverLeftX}
          y={riverMidY}
          textAnchor="middle"
          dominantBaseline="central"
          transform={`rotate(180 ${riverLeftX} ${riverMidY})`}
        >
          <tspan x={riverLeftX - riverCharOffset}>{leftRiverLabel[0]}</tspan>
          <tspan x={riverLeftX + riverCharOffset}>{leftRiverLabel[1]}</tspan>
        </text>
        <text
          x={riverRightX}
          y={riverMidY}
          textAnchor="middle"
          dominantBaseline="central"
        >
          <tspan x={riverRightX - riverCharOffset}>{rightRiverLabel[0]}</tspan>
          <tspan x={riverRightX + riverCharOffset}>{rightRiverLabel[1]}</tspan>
        </text>
      </g>

      {/* Coordinates */}
      {showCoordinates && (
        <g
          lang="en"
          fill={boardTheme.coordColor}
          fontSize={22}
          fontWeight={600}
          fontFamily="system-ui, sans-serif"
          style={{ userSelect: 'none', pointerEvents: 'none' }}
        >
          {topEdgeLabels.map((label, col) => (
            <text
              key={`top-coord-${col}`}
              x={MARGIN_X + col * CELL}
              y={13}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {label}
            </text>
          ))}
          {bottomEdgeLabels.map((label, col) => (
            <text
              key={`bot-coord-${col}`}
              x={MARGIN_X + col * CELL}
              y={BOARD_SVG_HEIGHT - 12}
              textAnchor="middle"
              dominantBaseline="central"
            >
              {label}
            </text>
          ))}
          {notationFormat === 'iccs' &&
            Array.from({ length: BOARD_RANKS }, (_, row) => {
              const rankLabel = flipped ? row : BOARD_RANKS - 1 - row;
              return (
                <text
                  key={`rank-coord-${row}`}
                  x={10}
                  y={MARGIN_Y + row * CELL}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={18}
                >
                  {rankLabel}
                </text>
              );
            })}
        </g>
      )}
    </>
  );
}
