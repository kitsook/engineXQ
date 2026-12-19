import type {
  CustomDifficultyConfig,
  DifficultyPresetId,
  EngineCapabilities,
  EngineOptions,
  SearchRequest,
} from './types';

export interface DifficultyPreset {
  id: DifficultyPresetId;
  labelKey: string;
  skillLevel: number;
  pikafishDepth: number;
  pikafishTimeMs: number;
  wukongDepth: number;
  wukongTimeMs: number;
  noiseCp: number;
}

export const DIFFICULTY_PRESETS: Record<DifficultyPresetId, DifficultyPreset> = {
  beginner: {
    id: 'beginner',
    labelKey: 'difficulty.beginner',
    skillLevel: 0,
    pikafishDepth: 2,
    pikafishTimeMs: 180,
    wukongDepth: 2,
    wukongTimeMs: 200,
    noiseCp: 160,
  },
  casual: {
    id: 'casual',
    labelKey: 'difficulty.casual',
    skillLevel: 4,
    pikafishDepth: 5,
    pikafishTimeMs: 350,
    wukongDepth: 3,
    wukongTimeMs: 350,
    noiseCp: 65,
  },
  intermediate: {
    id: 'intermediate',
    labelKey: 'difficulty.intermediate',
    skillLevel: 9,
    pikafishDepth: 8,
    pikafishTimeMs: 650,
    wukongDepth: 4,
    wukongTimeMs: 650,
    noiseCp: 18,
  },
  advanced: {
    id: 'advanced',
    labelKey: 'difficulty.advanced',
    skillLevel: 14,
    pikafishDepth: 12,
    pikafishTimeMs: 1200,
    wukongDepth: 5,
    wukongTimeMs: 1200,
    noiseCp: 0,
  },
  master: {
    id: 'master',
    labelKey: 'difficulty.master',
    skillLevel: 18,
    pikafishDepth: 16,
    pikafishTimeMs: 2400,
    wukongDepth: 6,
    wukongTimeMs: 2200,
    noiseCp: 0,
  },
  max: {
    id: 'max',
    labelKey: 'difficulty.max',
    skillLevel: 20,
    pikafishDepth: 22,
    pikafishTimeMs: 4000,
    wukongDepth: 8,
    wukongTimeMs: 3500,
    noiseCp: 0,
  },
  custom: {
    id: 'custom',
    labelKey: 'difficulty.custom',
    skillLevel: 12,
    pikafishDepth: 10,
    pikafishTimeMs: 1000,
    wukongDepth: 5,
    wukongTimeMs: 1000,
    noiseCp: 0,
  },
};

export const DIFFICULTY_LIST: DifficultyPreset[] = [
  DIFFICULTY_PRESETS.beginner,
  DIFFICULTY_PRESETS.casual,
  DIFFICULTY_PRESETS.intermediate,
  DIFFICULTY_PRESETS.advanced,
  DIFFICULTY_PRESETS.master,
  DIFFICULTY_PRESETS.max,
  DIFFICULTY_PRESETS.custom,
];

export const DEFAULT_CUSTOM_DIFFICULTY: CustomDifficultyConfig = {
  depth: 6,
  movetimeMs: 1000,
  skillLevel: 12,
  noiseCp: 0,
  nodesLimit: 0,
  threads: 1,
  hashMb: 32,
};

export const WUKONG_THINK_TIME_STEPS_MS: readonly number[] = [
  200, 400, 600, 800, 1000, 1500, 2000, 3000, 4000, 5000, 7000, 10000,
];

export const ENGINE_THINK_TIME_STEPS_MS: readonly number[] = [
  200, 400, 600, 800, 1000, 1500, 2000, 3000, 5000, 8000, 10000, 15000, 20000, 30000, 45000, 60000,
];

export function getCustomThinkTimeSteps(engineId: string): readonly number[] {
  return engineId === 'wukong-js' ? WUKONG_THINK_TIME_STEPS_MS : ENGINE_THINK_TIME_STEPS_MS;
}

export function getMaxCustomThinkTimeMs(engineId: string): number {
  const steps = getCustomThinkTimeSteps(engineId);
  return steps[steps.length - 1] ?? 10000;
}

export function findNearestThinkTimeIndex(steps: readonly number[], movetimeMs: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < steps.length; i++) {
    const dist = Math.abs(steps[i]! - movetimeMs);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function formatThinkTimeLabel(movetimeMs: number): string {
  const seconds = movetimeMs / 1000;
  return movetimeMs >= 10000 ? `${Math.round(seconds)}s` : `${seconds.toFixed(1)}s`;
}

export interface ResolvedDifficulty {
  options: EngineOptions;
  searchParams: Omit<SearchRequest, 'fen' | 'moves'>;
}

export function resolveDifficulty(
  presetId: DifficultyPresetId,
  engineId: string,
  capabilities: EngineCapabilities,
  custom: CustomDifficultyConfig = DEFAULT_CUSTOM_DIFFICULTY,
): ResolvedDifficulty {
  if (presetId === 'custom') {
    const options: EngineOptions = {};
    if (capabilities.skillLevel) options.skillLevel = custom.skillLevel;
    if (capabilities.threads) options.threads = custom.threads;
    if (capabilities.hash) options.hash = custom.hashMb;

    const maxDepth = capabilities.maxDepth ?? 24;
    const clampedDepth = Math.max(1, Math.min(maxDepth, custom.depth));
    const maxTimeMs = getMaxCustomThinkTimeMs(engineId);
    const clampedTimeMs = Math.max(200, Math.min(maxTimeMs, custom.movetimeMs));

    return {
      options,
      searchParams: {
        depth: clampedDepth,
        movetimeMs: clampedTimeMs,
        nodes: capabilities.nodesLimit && custom.nodesLimit > 0 ? custom.nodesLimit : undefined,
        skillLevel: capabilities.skillLevel ? custom.skillLevel : undefined,
        noiseCp: capabilities.noiseCp ? Math.max(0, custom.noiseCp) : 0,
      },
    };
  }

  const preset = DIFFICULTY_PRESETS[presetId];
  const isWukong = engineId === 'wukong-js';

  const options: EngineOptions = {};
  if (capabilities.skillLevel) {
    options.skillLevel = preset.skillLevel;
  }
  if (capabilities.threads) {
    options.threads = custom.threads;
  }
  if (capabilities.hash) {
    options.hash = custom.hashMb;
  }

  return {
    options,
    searchParams: {
      depth: isWukong ? preset.wukongDepth : preset.pikafishDepth,
      movetimeMs: isWukong ? preset.wukongTimeMs : preset.pikafishTimeMs,
      skillLevel: capabilities.skillLevel ? preset.skillLevel : undefined,
      noiseCp: capabilities.noiseCp ? preset.noiseCp : 0,
    },
  };
}
