import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Copy,
  Eraser,
  Hand,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BoardGridSvg } from '@/components/board/BoardGridSvg';
import { Piece } from '@/components/board/Piece';
import {
  BOARD_SVG_HEIGHT,
  BOARD_SVG_WIDTH,
  PIECE_RADIUS,
  pointToSquare,
  squareToPoint,
} from '@/components/board/boardGeometry';
import { soundManager } from '@/core/audio/soundEffects';
import {
  BOARD_SIZE,
  INITIAL_FEN,
  MAX_PIECE_COUNTS,
  type BoardState,
  type Piece as XiangqiPiece,
  type PieceType,
  type Side,
  type Square,
  cloneBoard,
  computeHash,
  parseFen,
  serializeFen,
  setPieceAt,
  validateBoardState,
} from '@/core/xiangqi';
import { useUiStore } from '@/store/uiStore';
import { BOARD_THEMES } from '@/themes/boardThemes';
import { PIECE_THEMES } from '@/themes/pieceThemes';

type EditorTool =
  | { kind: 'move' }
  | { kind: 'erase' }
  | { kind: 'place'; piece: XiangqiPiece };

interface EditorDrag {
  from: Square;
  piece: XiangqiPiece;
  startX: number;
  startY: number;
  currX: number;
  currY: number;
  active: boolean;
  isTouch: boolean;
  pointerId: number;
}

const PIECE_ORDER: readonly PieceType[] = ['k', 'a', 'b', 'n', 'r', 'c', 'p'];
const KINGS_ONLY_FEN = '4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1';

interface BoardEditorProps {
  initialFen: string;
  onStartFromFen: (fen: string) => void;
  onClose: () => void;
}

export function BoardEditor({ initialFen, onStartFromFen, onClose }: BoardEditorProps) {
  const { t } = useTranslation();
  const boardThemeId = useUiStore((s) => s.boardThemeId);
  const pieceThemeId = useUiStore((s) => s.pieceThemeId);
  const notationFormat = useUiStore((s) => s.notationFormat);
  const showCoordinates = useUiStore((s) => s.showCoordinates);
  const soundEnabled = useUiStore((s) => s.soundEnabled);

  const boardTheme = BOARD_THEMES[boardThemeId];
  const pieceTheme = PIECE_THEMES[pieceThemeId];

  const [board, setBoard] = useState<BoardState>(() => parseFen(initialFen));
  const [flipped, setFlipped] = useState(false);
  const [tool, setTool] = useState<EditorTool>({ kind: 'move' });
  const [drag, setDrag] = useState<EditorDrag | null>(null);
  const [fenDraft, setFenDraft] = useState(() => serializeFen(parseFen(initialFen)));
  const [fenError, setFenError] = useState<string | null>(null);
  const [copiedFen, setCopiedFen] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const updateBoard = useCallback((next: BoardState) => {
    setBoard(next);
    setFenDraft(serializeFen(next));
    setFenError(null);
  }, []);

  const counts = useMemo(() => {
    const c: Record<Side, Record<PieceType, number>> = {
      red: { k: 0, a: 0, b: 0, n: 0, r: 0, c: 0, p: 0 },
      black: { k: 0, a: 0, b: 0, n: 0, r: 0, c: 0, p: 0 },
    };
    for (let sq = 0; sq < BOARD_SIZE; sq++) {
      const p = board.squares[sq];
      if (p) c[p.side][p.type] += 1;
    }
    return c;
  }, [board]);

  const validation = useMemo(() => validateBoardState(board), [board]);
  const invalidSquares = useMemo(() => {
    const set = new Set<Square>();
    for (const err of validation.errors) {
      if (err.square !== undefined) set.add(err.square);
    }
    return set;
  }, [validation]);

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

  const handleSquareTap = useCallback(
    (sq: Square) => {
      if (tool.kind === 'erase') {
        if (board.squares[sq] !== null) {
          updateBoard(setPieceAt(board, sq, null));
        }
        return;
      }

      if (tool.kind === 'place') {
        const existing = board.squares[sq];
        // Tapping same piece toggles it off
        if (existing && existing.side === tool.piece.side && existing.type === tool.piece.type) {
          updateBoard(setPieceAt(board, sq, null));
          return;
        }
        const currentCount = counts[tool.piece.side][tool.piece.type];
        if (currentCount >= MAX_PIECE_COUNTS[tool.piece.type]) {
          return;
        }
        updateBoard(setPieceAt(board, sq, { ...tool.piece }));
        soundManager.play('move', soundEnabled);
      }
    },
    [board, counts, soundEnabled, tool, updateBoard],
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const pt = clientToSvg(e.clientX, e.clientY);
      if (!pt) return;
      const sq = pointToSquare(pt.x, pt.y, flipped);
      if (sq === null) return;

      const existing = board.squares[sq];
      if (tool.kind === 'move' && existing) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({
          from: sq,
          piece: existing,
          startX: pt.x,
          startY: pt.y,
          currX: pt.x,
          currY: pt.y,
          active: false,
          isTouch: e.pointerType === 'touch',
          pointerId: e.pointerId,
        });
        return;
      }

      handleSquareTap(sq);
    },
    [board.squares, clientToSvg, flipped, handleSquareTap, tool.kind],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const pt = clientToSvg(e.clientX, e.clientY);
      if (!pt) return;
      const moved = Math.hypot(pt.x - drag.startX, pt.y - drag.startY);
      setDrag((prev) =>
        prev ? { ...prev, currX: pt.x, currY: pt.y, active: prev.active || moved > 8 } : null,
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
          if (targetSq === null) {
            // Dragged off board -> remove piece
            updateBoard(setPieceAt(board, drag.from, null));
          } else if (targetSq !== drag.from) {
            let next = setPieceAt(board, drag.from, null);
            next = setPieceAt(next, targetSq, drag.piece);
            updateBoard(next);
            soundManager.play('move', soundEnabled);
          }
        }
      }
      setDrag(null);
    },
    [board, clientToSvg, drag, flipped, soundEnabled, updateBoard],
  );

  const setTurn = (turn: Side) => {
    const next = cloneBoard(board);
    next.turn = turn;
    next.hash = computeHash(next.squares, turn);
    updateBoard(next);
  };

  const handleApplyFen = () => {
    try {
      const parsed = parseFen(fenDraft);
      updateBoard(parsed);
    } catch (err) {
      setFenError(err instanceof Error ? err.message : t('storage.importFenError'));
    }
  };

  const handleCopyFen = async () => {
    try {
      await navigator.clipboard.writeText(fenDraft);
      setCopiedFen(true);
      window.setTimeout(() => setCopiedFen(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const renderPaletteRow = (side: Side) => (
    <div className="grid grid-cols-7 gap-1.5">
      {PIECE_ORDER.map((type) => {
        const remaining = MAX_PIECE_COUNTS[type] - counts[side][type];
        const isActive =
          tool.kind === 'place' && tool.piece.side === side && tool.piece.type === type;
        const label = pieceTheme.labels[side][type];
        const isRed = side === 'red';

        return (
          <button
            key={`${side}-${type}`}
            type="button"
            disabled={remaining <= 0 && !isActive}
            onClick={() => setTool({ kind: 'place', piece: { side, type } })}
            className={`relative flex flex-col items-center justify-center rounded-lg border py-1.5 transition ${
              isActive
                ? 'border-amber-400 bg-amber-500/25 ring-1 ring-amber-400'
                : 'border-stone-700 bg-stone-800/80 hover:border-stone-500'
            } disabled:cursor-not-allowed disabled:opacity-35`}
          >
            <span
              lang="en"
              className={`flex h-7 w-7 items-center justify-center rounded-full border text-sm font-bold ${
                isRed
                  ? 'border-red-400/80 bg-amber-100 text-red-700'
                  : 'border-stone-500 bg-amber-50 text-stone-900'
              }`}
              style={{ fontFamily: pieceTheme.fontFamily }}
            >
              {label}
            </span>
            <span className="mt-0.5 font-mono text-[10px] text-stone-400">×{remaining}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-stone-950 text-stone-100">
      {/* Top Bar */}
      <header className="flex shrink-0 items-center justify-between border-b border-stone-800 bg-stone-900 px-3 py-2.5 sm:px-5">
        <div>
          <h2 className="text-sm font-bold sm:text-base">{t('editor.title')}</h2>
          <p className="text-[11px] text-stone-400">{t('editor.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!validation.valid}
            onClick={() => onStartFromFen(serializeFen(board))}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 sm:text-sm"
          >
            <Play className="h-4 w-4" />
            <span>{t('editor.startGame')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 bg-stone-800 p-1.5 text-stone-300 transition hover:bg-stone-700 hover:text-white"
            aria-label={t('actions.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Main Editor Body */}
      <div className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 flex-col gap-4 overflow-y-auto p-3 lg:flex-row lg:items-center lg:justify-center lg:gap-5 lg:overflow-hidden lg:p-4">
        {/* Interactive Board */}
        <div className="mx-auto flex w-full max-w-[460px] shrink-0 items-center justify-center lg:mx-0 lg:h-full lg:min-h-0 lg:min-w-0 lg:max-w-none lg:flex-1">
          <div
            className="relative select-none overflow-hidden rounded-xl shadow-2xl"
            style={{
              backgroundColor: boardTheme.frameBg,
              border: `3px solid ${boardTheme.frameBorder}`,
              width: 'min(100%, calc((100dvh - 104px) * 0.8968))',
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
              onPointerCancel={() => setDrag(null)}
              role="application"
              aria-label="Board Editor"
            >
              <BoardGridSvg
                boardTheme={boardTheme}
                pieceTheme={pieceTheme}
                flipped={flipped}
                showCoordinates={showCoordinates}
                notationFormat={notationFormat}
                useSimplifiedRiver={false}
                gradientPrefix="editor-"
              />

              {/* Static Pieces */}
              {Array.from({ length: BOARD_SIZE }, (_, sq) => {
                const piece = board.squares[sq];
                if (!piece) return null;
                if (drag?.active && drag.from === sq) return null;
                const pt = squareToPoint(sq, flipped);
                return (
                  <g key={`ed-p-${sq}`}>
                    <Piece
                      piece={piece}
                      cx={pt.x}
                      cy={pt.y}
                      theme={pieceTheme}
                      idPrefix="editor-"
                    />
                    {invalidSquares.has(sq) && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={PIECE_RADIUS + 5}
                        fill="none"
                        stroke="#ef4444"
                        strokeWidth={5}
                        strokeDasharray="8 5"
                      />
                    )}
                  </g>
                );
              })}

              {/* Dragged piece */}
              {drag?.active && (
                <Piece
                  piece={drag.piece}
                  cx={drag.currX}
                  cy={drag.isTouch ? drag.currY - 34 : drag.currY}
                  theme={pieceTheme}
                  isDragging
                  idPrefix="editor-"
                />
              )}
            </svg>
          </div>
        </div>

        {/* Right Controls & Palette */}
        <div className="flex w-full shrink-0 flex-col gap-3 lg:h-full lg:w-[400px] lg:overflow-y-auto xl:w-[420px]">
          {/* Tools */}
          <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3">
            <div className="mb-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTool({ kind: 'move' })}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-semibold transition ${
                  tool.kind === 'move'
                    ? 'border-amber-500 bg-amber-600 text-white'
                    : 'border-stone-700 bg-stone-800 text-stone-300 hover:bg-stone-700'
                }`}
              >
                <Hand className="h-4 w-4" />
                <span>{t('editor.toolMove')}</span>
              </button>
              <button
                type="button"
                onClick={() => setTool({ kind: 'erase' })}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-semibold transition ${
                  tool.kind === 'erase'
                    ? 'border-red-500 bg-red-600 text-white'
                    : 'border-stone-700 bg-stone-800 text-stone-300 hover:bg-stone-700'
                }`}
              >
                <Eraser className="h-4 w-4" />
                <span>{t('editor.toolErase')}</span>
              </button>
            </div>

            <div className="space-y-2">
              <div>
                <div className="mb-1 text-[11px] font-semibold text-red-300">
                  {t('sides.red')}
                </div>
                {renderPaletteRow('red')}
              </div>
              <div>
                <div className="mb-1 text-[11px] font-semibold text-stone-300">
                  {t('sides.black')}
                </div>
                {renderPaletteRow('black')}
              </div>
            </div>
          </div>

          {/* Turn & Presets */}
          <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-300">
                {t('editor.sideToMove')}
              </span>
              <div className="inline-flex rounded-lg border border-stone-700 bg-stone-950 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTurn('red')}
                  className={`rounded-md px-3 py-1 font-semibold transition ${
                    board.turn === 'red'
                      ? 'bg-red-700 text-white'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {t('sides.red')}
                </button>
                <button
                  type="button"
                  onClick={() => setTurn('black')}
                  className={`rounded-md px-3 py-1 font-semibold transition ${
                    board.turn === 'black'
                      ? 'bg-stone-700 text-white'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {t('sides.black')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                onClick={() => updateBoard(parseFen(INITIAL_FEN))}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-800 py-2 font-medium text-stone-200 hover:bg-stone-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t('editor.presetStart')}</span>
              </button>
              <button
                type="button"
                onClick={() => updateBoard(parseFen(KINGS_ONLY_FEN))}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-800 py-2 font-medium text-stone-200 hover:bg-stone-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('editor.presetClear')}</span>
              </button>
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-800 py-2 font-medium text-stone-200 hover:bg-stone-700"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                <span>{t('actions.flipBoard')}</span>
              </button>
            </div>
          </div>

          {/* FEN Input */}
          <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-400">FEN</span>
              <button
                type="button"
                onClick={() => void handleCopyFen()}
                className="flex items-center gap-1 text-xs text-amber-300 hover:text-amber-200"
              >
                {copiedFen ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{t(copiedFen ? 'storage.copied' : 'storage.copy')}</span>
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={fenDraft}
                onChange={(e) => setFenDraft(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-[11px] text-amber-200 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyFen}
                className="shrink-0 rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-1.5 text-xs font-semibold text-stone-200 hover:bg-stone-700"
              >
                {t('editor.applyFen')}
              </button>
            </div>
            {fenError && <p className="mt-1.5 text-xs text-red-400">{fenError}</p>}
          </div>

          {/* Live Validation Status */}
          <div
            className={`rounded-xl border p-3 text-xs ${
              validation.valid
                ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-200'
                : 'border-red-700/60 bg-red-950/40 text-red-200'
            }`}
          >
            {validation.valid ? (
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>{t('editor.validPosition')}</span>
              </div>
            ) : (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-red-400" />
                  <span>{t('editor.invalidPosition')}</span>
                </div>
                <ul className="list-disc space-y-1 pl-5 text-[11px]">
                  {validation.errors.map((err, idx) => (
                    <li key={`${err.code}-${idx}`}>
                      {t(`editor.errors.${err.code}`, { defaultValue: err.message })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
