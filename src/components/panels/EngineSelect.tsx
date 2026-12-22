import { useTranslation } from 'react-i18next';
import {
  formatEngineOptionLabel,
  getEngineStrengthMeta,
  type EngineDescriptor,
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

export function EngineSelect({
  ariaLabel,
  value,
  engines,
  onChange,
  disabled = false,
  compact = false,
  className = '',
}: EngineSelectProps) {
  const { t } = useTranslation();
  const selectedEngine = engines.find((e) => e.id === value);
  const meta = getEngineStrengthMeta(selectedEngine);

  const tooltip = meta
    ? t('engines.strengthTooltip', {
        tier: t(meta.labelKey),
        ranking: t('engines.strengthRanking'),
      })
    : selectedEngine?.transport === 'websocket'
      ? t('engines.strengthNativeTooltip')
      : undefined;

  return (
    <select
      aria-label={ariaLabel}
      title={tooltip}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`min-w-0 rounded-md border border-stone-700 bg-stone-900 text-xs text-stone-100 focus:border-amber-500 focus:outline-none disabled:opacity-50 ${
        compact ? 'px-1.5 py-1' : 'px-2 py-1.5'
      } ${className}`}
    >
      {engines.map((eng) => (
        <option key={eng.id} value={eng.id}>
          {formatEngineOptionLabel(eng)}
        </option>
      ))}
    </select>
  );
}
