import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Side } from '@/core/xiangqi';

interface PlayerBarProps {
  side: Side;
  isActiveTurn: boolean;
  isInCheck: boolean;
  isWinner: boolean;
  moveCount?: number;
  controllerBadge?: string;
  isThinking?: boolean;
}

export function PlayerBar({
  side,
  isActiveTurn,
  isInCheck,
  isWinner,
  moveCount,
  controllerBadge,
  isThinking = false,
}: PlayerBarProps) {
  const { t } = useTranslation();
  const isRed = side === 'red';

  return (
    <div
      className={`flex w-full items-center justify-between rounded-lg border px-3 py-1.5 transition-colors ${
        isActiveTurn
          ? isRed
            ? 'border-red-500/60 bg-red-950/35 text-stone-100'
            : 'border-amber-400/50 bg-stone-800/90 text-stone-100'
          : 'border-stone-800 bg-stone-900/70 text-stone-400'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2">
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
          <span className="truncate rounded bg-stone-950/70 px-1.5 py-0.5 text-[11px] text-stone-300">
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

      <div className="flex shrink-0 items-center gap-2 text-xs">
        {isInCheck && (
          <span className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white">
            {t('status.check')}
          </span>
        )}
        {isWinner && (
          <span className="rounded bg-emerald-600 px-2 py-0.5 font-semibold text-white">
            ★
          </span>
        )}
        {moveCount !== undefined && (
          <span className="text-stone-400">{t('status.moveNumber', { count: moveCount })}</span>
        )}
      </div>
    </div>
  );
}
