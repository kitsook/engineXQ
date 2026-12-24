import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MiniPieceIcon } from '@/components/board/Piece';
import { type CapturedPieceGroup, type Side, oppositeSide } from '@/core/xiangqi';
import type { PieceTheme } from '@/themes/pieceThemes';

interface PlayerBarProps {
  side: Side;
  isActiveTurn: boolean;
  isInCheck: boolean;
  isWinner: boolean;
  moveCount?: number;
  controllerBadge?: string;
  isThinking?: boolean;
  capturedPieces?: readonly CapturedPieceGroup[];
  pieceTheme: PieceTheme;
}

export function PlayerBar({
  side,
  isActiveTurn,
  isInCheck,
  isWinner,
  moveCount,
  controllerBadge,
  isThinking = false,
  capturedPieces,
  pieceTheme,
}: PlayerBarProps) {
  const { t } = useTranslation();
  const isRed = side === 'red';
  const capturedSide = oppositeSide(side);
  const hasCaptured = Boolean(capturedPieces && capturedPieces.length > 0);

  return (
    <div
      data-testid={`player-bar-${side}`}
      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition-colors sm:px-3 ${
        isActiveTurn
          ? isRed
            ? 'border-red-500/60 bg-red-950/35 text-stone-100'
            : 'border-amber-400/50 bg-stone-800/90 text-stone-100'
          : 'border-stone-800 bg-stone-900/70 text-stone-400'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
        <span
          lang="en"
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold shadow-sm ${
            isRed
              ? 'border-red-400 bg-red-700/90 text-amber-50'
              : 'border-stone-400 bg-stone-950 text-stone-100'
          }`}
        >
          {isRed ? '帥' : '將'}
        </span>
        <span className="shrink-0 text-sm font-semibold tracking-wide">
          {t(isRed ? 'sides.red' : 'sides.black')}
        </span>
        {controllerBadge && (
          <span className="min-w-0 truncate rounded bg-stone-950/70 px-1.5 py-0.5 text-[11px] text-stone-300">
            {controllerBadge}
          </span>
        )}
        {isThinking ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
        ) : (
          isActiveTurn && (
            <span
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                isRed ? 'bg-red-400' : 'bg-amber-300'
              } animate-pulse`}
            />
          )
        )}
      </div>

      <div className="flex min-w-0 max-w-[75%] shrink-0 items-center gap-1.5 text-xs sm:max-w-none sm:gap-2">
        {hasCaptured && capturedPieces && (
          <div
            data-testid={`captured-pieces-${side}`}
            aria-label={t('status.capturedPieces')}
            className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] sm:gap-1.5"
          >
            {capturedPieces.map(({ type, count }) => {
              const pieceName = t(`pieces.${capturedSide}.${type}`);
              const label = count > 1 ? `${pieceName} ×${count}` : pieceName;
              return (
                <span
                  key={type}
                  data-testid={`captured-piece-${side}-${type}`}
                  title={label}
                  aria-label={label}
                  className="inline-flex shrink-0 items-center gap-px"
                >
                  <MiniPieceIcon
                    piece={{ side: capturedSide, type }}
                    theme={pieceTheme}
                    className="h-[18px] w-[18px] sm:h-[21px] sm:w-[21px]"
                  />
                  {count > 1 && (
                    <span
                      data-testid={`captured-count-${side}-${type}`}
                      className="text-[10px] font-semibold leading-none tabular-nums text-stone-300"
                    >
                      ×{count}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        )}
        {isInCheck && (
          <span className="shrink-0 rounded bg-red-600 px-2 py-0.5 font-semibold text-white">
            {t('status.check')}
          </span>
        )}
        {isWinner && (
          <span className="shrink-0 rounded bg-emerald-600 px-2 py-0.5 font-semibold text-white">
            ★
          </span>
        )}
        {moveCount !== undefined && (
          <span className="shrink-0 text-stone-400">
            {t('status.moveNumber', { count: moveCount })}
          </span>
        )}
      </div>
    </div>
  );
}
