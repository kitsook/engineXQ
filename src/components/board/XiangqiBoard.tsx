import { useCallback, useRef, useState } from 'react';
import {
  BOARD_SIZE,
  type BoardState,
  type Move,
  type Side,
  type Square,
  findKingSquare,
} from '@/core/xiangqi';
import type { NotationFormat } from '@/store/uiStore';
import type { BoardTheme } from '@/themes/boardThemes';
import type { PieceTheme } from '@/themes/pieceThemes';
import { BoardGridSvg } from './BoardGridSvg';
import { BoardOverlays, type BoardArrow } from './BoardOverlays';
import {
  BOARD_SVG_HEIGHT,
  BOARD_SVG_WIDTH,
  pointToSquare,
  squareToPoint,
} from './boardGeometry';
import { Piece } from './Piece';

interface XiangqiBoardProps {
  board: BoardState;
  boardTheme: BoardTheme;
  pieceTheme: PieceTheme;
  flipped: boolean;
  showCoordinates: boolean;
  notationFormat: NotationFormat;
  useSimplifiedRiver?: boolean;
  selectedSquare: Square | null;
  legalMovesForSelected: Move[];
  lastMove: Move | null;
  inCheckSide: Side | null;
  arrows?: BoardArrow[];
  disabled?: boolean;
  onSelectSquare: (sq: Square) => void;
  onAttemptMove: (from: Square, to: Square) => boolean;
}

interface DragState {
  from: Square;
  startX: number;
  startY: number;
  currX: number;
  currY: number;
  active: boolean;
  isTouch: boolean;
  pointerId: number;
}

export function XiangqiBoard({
  board,
  boardTheme,
  pieceTheme,
  flipped,
  showCoordinates,
  notationFormat,
  useSimplifiedRiver = false,
  selectedSquare,
  legalMovesForSelected,
  lastMove,
  inCheckSide,
  arrows,
  disabled = false,
  onSelectSquare,
  onAttemptMove,
}: XiangqiBoardProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const clientToSvg = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * BOARD_SVG_WIDTH,
      y: ((clientY - rect.top) / rect.height) * BOARD_SVG_HEIGHT,
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (disabled) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const pt = clientToSvg(e.clientX, e.clientY);
      if (!pt) return;

      const sq = pointToSquare(pt.x, pt.y, flipped);
      if (sq === null) return;

      const piece = board.squares[sq];
      if (
        selectedSquare !== null &&
        selectedSquare !== sq &&
        legalMovesForSelected.some((m) => m.to === sq)
      ) {
        onAttemptMove(selectedSquare, sq);
        return;
      }

      if (piece && piece.side === board.turn) {
        e.currentTarget.setPointerCapture(e.pointerId);
        onSelectSquare(sq);
        setDrag({
          from: sq,
          startX: pt.x,
          startY: pt.y,
          currX: pt.x,
          currY: pt.y,
          active: false,
          isTouch: e.pointerType === 'touch',
          pointerId: e.pointerId,
        });
      } else {
        onSelectSquare(sq);
      }
    },
    [
      board,
      clientToSvg,
      disabled,
      flipped,
      legalMovesForSelected,
      onAttemptMove,
      onSelectSquare,
      selectedSquare,
    ],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const pt = clientToSvg(e.clientX, e.clientY);
      if (!pt) return;
      const movedDist = Math.hypot(pt.x - drag.startX, pt.y - drag.startY);
      const isNowActive = drag.active || movedDist > 10;
      setDrag((prev) =>
        prev
          ? {
              ...prev,
              currX: pt.x,
              currY: pt.y,
              active: isNowActive,
            }
          : null,
      );
    },
    [clientToSvg, drag],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      if (drag.active) {
        const pt = clientToSvg(e.clientX, e.clientY);
        if (pt) {
          const dropY = drag.isTouch ? pt.y - 34 : pt.y;
          const targetSq = pointToSquare(pt.x, dropY, flipped);
          if (targetSq !== null && targetSq !== drag.from) {
            onAttemptMove(drag.from, targetSq);
          }
        }
      }
      setDrag(null);
    },
    [clientToSvg, drag, flipped, onAttemptMove],
  );

  const handlePointerCancel = useCallback(() => {
    setDrag(null);
  }, []);

  const checkedKingSq = inCheckSide ? findKingSquare(board, inCheckSide) : -1;

  return (
    <div
      className="relative select-none overflow-hidden rounded-xl shadow-2xl"
      style={{
        backgroundColor: boardTheme.frameBg,
        border: `3px solid ${boardTheme.frameBorder}`,
        aspectRatio: `${BOARD_SVG_WIDTH} / ${BOARD_SVG_HEIGHT}`,
      }}
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${BOARD_SVG_WIDTH} ${BOARD_SVG_HEIGHT}`}
        className="block h-full w-full touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        role="application"
        aria-label="Chinese Chess Board"
      >
        <BoardGridSvg
          boardTheme={boardTheme}
          pieceTheme={pieceTheme}
          flipped={flipped}
          showCoordinates={showCoordinates}
          notationFormat={notationFormat}
          useSimplifiedRiver={useSimplifiedRiver}
        />

        {/* Static Pieces (non-dragged) */}
        {Array.from({ length: BOARD_SIZE }, (_, sq) => {
          const piece = board.squares[sq];
          if (!piece) return null;
          if (drag?.active && drag.from === sq) return null;
          const pt = squareToPoint(sq, flipped);
          return (
            <Piece
              key={`piece-${sq}`}
              piece={piece}
              cx={pt.x}
              cy={pt.y}
              theme={pieceTheme}
              isSelected={selectedSquare === sq}
              isInCheck={sq === checkedKingSq}
            />
          );
        })}

        {/* Overlays (last move, selected brackets, legal targets, PV arrows) */}
        <BoardOverlays
          theme={boardTheme}
          flipped={flipped}
          lastMove={lastMove}
          selectedSquare={selectedSquare}
          legalMovesForSelected={legalMovesForSelected}
          arrows={arrows}
        />

        {/* Actively Dragged Piece rendered on top */}
        {drag?.active && (() => {
          const draggedPiece = board.squares[drag.from];
          if (!draggedPiece) return null;
          const drawY = drag.isTouch ? drag.currY - 34 : drag.currY;
          return (
            <Piece
              key="dragged-piece"
              piece={draggedPiece}
              cx={drag.currX}
              cy={drawY}
              theme={pieceTheme}
              isDragging
            />
          );
        })()}
      </svg>
    </div>
  );
}
