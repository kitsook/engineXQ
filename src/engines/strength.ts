import type { EngineDescriptor, EngineStrengthTier } from './types';

export interface EngineStrengthMeta {
  tier: EngineStrengthTier;
  emoji: string;
  labelKey: string;
}

const ENGINE_STRENGTH_META: Record<EngineStrengthTier, EngineStrengthMeta> = {
  3: {
    tier: 3,
    emoji: '🥇',
    labelKey: 'engines.strengthTier3',
  },
  2: {
    tier: 2,
    emoji: '🥈',
    labelKey: 'engines.strengthTier2',
  },
  1: {
    tier: 1,
    emoji: '🥉',
    labelKey: 'engines.strengthTier1',
  },
};

export function getEngineStrengthMeta(
  descriptor?: Pick<EngineDescriptor, 'strengthTier'>,
): EngineStrengthMeta | null {
  if (!descriptor?.strengthTier) return null;
  return ENGINE_STRENGTH_META[descriptor.strengthTier] ?? null;
}

export function formatEngineOptionLabel(
  descriptor: Pick<EngineDescriptor, 'name' | 'strengthTier' | 'transport'>,
): string {
  const meta = getEngineStrengthMeta(descriptor);
  if (meta) {
    return `${meta.emoji} ${descriptor.name}`;
  }
  if (descriptor.transport === 'websocket') {
    return `🖥️ ${descriptor.name}`;
  }
  return descriptor.name;
}
