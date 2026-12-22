import { useTranslation } from 'react-i18next';
import {
  formatEngineOptionLabel,
  getEngineStrengthMeta,
  type EngineDescriptor,
  type EngineStrengthTier,
} from '@/engines';

interface EngineSelectProps {
  ariaLabel: string;
  value: string;
  engines: readonly EngineDescriptor[];
  onChange: (engineId: string) => void;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}

const TIER_PILL_STYLES: Record<
  EngineStrengthTier,
  { container: string; activeBar: string }
> = {
  3: {
    container: 'border-amber-500/50 bg-amber-950/40',
    activeBar: 'bg-amber-400',
  },
  2: {
    container: 'border-sky-500/40 bg-sky-950/35',
    activeBar: 'bg-sky-300',
  },
  1: {
    container: 'border-stone-700 bg-stone-900',
    activeBar: 'bg-stone-400',
  },
};

export function EngineStrengthIndicator({
  engine,
  compact = false,
}: {
  engine?: EngineDescriptor;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const meta = getEngineStrengthMeta(engine);

  if (meta) {
    const styles = TIER_PILL_STYLES[meta.tier];
    const tooltip = t('engines.strengthTooltip', {
      tier: t(meta.labelKey),
      ranking: t('engines.strengthRanking'),
    });

    return (
      <span
        data-testid="engine-strength-indicator"
        data-strength-tier={meta.tier}
        title={tooltip}
        aria-label={tooltip}
        role="img"
        className={`inline-flex shrink-0 items-end justify-center gap-[2px] rounded-md border px-1.5 ${
          compact ? 'py-1' : 'py-1.5'
        } ${styles.container}`}
      >
        <span
          aria-hidden="true"
          className={`h-1.5 w-[3px] rounded-[1px] ${
            meta.tier >= 1 ? styles.activeBar : 'bg-stone-700/70'
          }`}
        />
        <span
          aria-hidden="true"
          className={`h-2.5 w-[3px] rounded-[1px] ${
            meta.tier >= 2 ? styles.activeBar : 'bg-stone-700/70'
          }`}
        />
        <span
          aria-hidden="true"
          className={`w-[3px] rounded-[1px] ${compact ? 'h-3' : 'h-3.5'} ${
            meta.tier >= 3 ? styles.activeBar : 'bg-stone-700/70'
          }`}
        />
      </span>
    );
  }

  if (engine?.transport === 'websocket') {
    const tooltip = t('engines.strengthNativeTooltip');
    return (
      <span
        data-testid="engine-strength-indicator"
        data-strength-tier="native"
        title={tooltip}
        aria-label={tooltip}
        role="img"
        className="inline-flex shrink-0 items-center justify-center rounded-md border border-emerald-600/50 bg-emerald-950/40 px-1.5 text-[11px] leading-none"
      >
        🖥️
      </span>
    );
  }

  return null;
}

export function EngineSelect({
  ariaLabel,
  value,
  engines,
  onChange,
  disabled = false,
  compact = false,
  className = '',
}: EngineSelectProps) {
  const selectedEngine = engines.find((e) => e.id === value);

  return (
    <div className={`flex min-w-0 items-stretch gap-1 ${className}`}>
      <select
        aria-label={ariaLabel}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`min-w-0 flex-1 rounded-md border border-stone-700 bg-stone-900 text-xs text-stone-100 focus:border-amber-500 focus:outline-none disabled:opacity-50 ${
          compact ? 'px-1.5 py-1' : 'px-2 py-1.5'
        }`}
      >
        {engines.map((eng) => (
          <option key={eng.id} value={eng.id}>
            {formatEngineOptionLabel(eng)}
          </option>
        ))}
      </select>
      <EngineStrengthIndicator engine={selectedEngine} compact={compact} />
    </div>
  );
}
