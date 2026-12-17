import {
  formatRedScore,
  redScoreToWinProb,
  type NormalizedScore,
} from '@/analysis/evalUtils';

interface EvalBarProps {
  score: NormalizedScore | null;
  orientation: 'vertical' | 'horizontal';
  flipped: boolean;
}

export function EvalBar({ score, orientation, flipped }: EvalBarProps) {
  const redProb = score ? redScoreToWinProb(score) : 0.5;
  const redPct = Math.max(4, Math.min(96, Math.round(redProb * 1000) / 10));
  const label = formatRedScore(score);
  const redAdvantage = redProb >= 0.5;

  if (orientation === 'horizontal') {
    // Left = Red when not flipped, Right = Red when flipped
    return (
      <div
        className="relative flex h-5 w-full overflow-hidden rounded-md border border-stone-700 bg-stone-900 text-[10px] font-bold shadow-inner"
        aria-label={`Evaluation ${label}`}
      >
        <div
          className={`flex h-full w-full ${flipped ? 'flex-row-reverse' : 'flex-row'}`}
        >
          <div
            className="h-full bg-gradient-to-r from-red-700 to-red-600 transition-all duration-300"
            style={{ width: `${redPct}%` }}
          />
          <div className="h-full flex-1 bg-stone-800" />
        </div>
        {/* Center 50% tick */}
        <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-stone-400/50" />
        <span
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 font-mono text-[10px] tracking-tight ${
            redAdvantage
              ? flipped
                ? 'right-2 text-amber-100'
                : 'left-2 text-amber-100'
              : flipped
                ? 'left-2 text-stone-200'
                : 'right-2 text-stone-200'
          }`}
        >
          {label}
        </span>
      </div>
    );
  }

  // Vertical: Bottom = Red when not flipped, Top = Red when flipped
  return (
    <div
      className="relative flex h-full w-7 shrink-0 overflow-hidden rounded-lg border border-stone-700 bg-stone-900 shadow-inner"
      aria-label={`Evaluation ${label}`}
    >
      <div
        className={`flex h-full w-full ${flipped ? 'flex-col' : 'flex-col-reverse'}`}
      >
        <div
          className="w-full bg-gradient-to-t from-red-700 to-red-600 transition-all duration-300"
          style={{ height: `${redPct}%` }}
        />
        <div className="w-full flex-1 bg-stone-800" />
      </div>
      {/* Center 50% tick */}
      <div className="pointer-events-none absolute right-0 left-0 top-1/2 h-px bg-stone-400/50" />
      <span
        className={`pointer-events-none absolute left-1/2 -translate-x-1/2 font-mono text-[10px] font-bold ${
          redAdvantage
            ? flipped
              ? 'top-1.5 text-amber-100'
              : 'bottom-1.5 text-amber-100'
            : flipped
              ? 'bottom-1.5 text-stone-200'
              : 'top-1.5 text-stone-200'
        }`}
      >
        {label}
      </span>
    </div>
  );
}
