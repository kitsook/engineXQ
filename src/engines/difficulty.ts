import type {
  CustomDifficultyConfig,
  DifficultyPresetId,
  EngineCapabilities,
  EngineOptions,
  EngineTransport,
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

export const WASM_MAX_HASH_MB = 512;
export const WASM_MAX_THREADS = 8;

export const WASM_HASH_STEPS_MB: readonly number[] = [16, 32, 64, 128, 256, 512];
export const NATIVE_HASH_STEPS_MB: readonly number[] = [
  16, 32, 64, 128, 256, 512, 1024, 2048, 4096,
];

export interface DeviceMemoryProbe {
  userAgent?: string;
  maxTouchPoints?: number;
  deviceMemory?: number;
  hardwareConcurrency?: number;
  coarsePointer?: boolean;
  viewportWidth?: number;
}

/**
 * Picks a default CPU thread count equal to 0.5 of available logical CPU cores
 * (floored), clamped to [1, WASM_MAX_THREADS] (1..8).
 * Falls back to 1 when hardwareConcurrency is unavailable or invalid.
 */
export function detectDefaultThreads(
  probe?: Pick<DeviceMemoryProbe, 'hardwareConcurrency'>,
): number {
  if (!probe && typeof navigator === 'undefined') {
    return 1;
  }

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const cores =
    probe && 'hardwareConcurrency' in probe
      ? probe.hardwareConcurrency
      : nav?.hardwareConcurrency;

  if (typeof cores !== 'number' || !Number.isFinite(cores) || cores < 1) {
    return 1;
  }

  return Math.max(1, Math.min(WASM_MAX_THREADS, Math.floor(cores * 0.5)));
}

/**
 * Picks a safe default Hash size based on device class and available memory:
 * - Very low-RAM devices (<= 2 GB): 16 MB
 * - Mobile / touch-first or <= 4 GB RAM: 32 MB
 * - Desktop (> 4 GB or unspecified desktop): 128 MB (fits comfortably inside Pikafish WASM's 256 MB initial heap)
 */
export function detectDefaultHashMb(probe?: DeviceMemoryProbe): number {
  if (!probe && typeof window === 'undefined' && typeof navigator === 'undefined') {
    return 32;
  }

  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number })
      : undefined;
  const userAgent = probe?.userAgent ?? nav?.userAgent ?? '';
  const maxTouchPoints = probe?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0;
  const deviceMemory = probe?.deviceMemory ?? nav?.deviceMemory;
  const viewportWidth =
    probe?.viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : undefined);
  const coarsePointer =
    probe?.coarsePointer ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false);

  if (typeof deviceMemory === 'number' && Number.isFinite(deviceMemory) && deviceMemory <= 2) {
    return 16;
  }

  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(
    userAgent,
  );
  const isTouchNarrow = maxTouchPoints > 0 && viewportWidth !== undefined && viewportWidth < 1024;
  const isLowRam =
    typeof deviceMemory === 'number' && Number.isFinite(deviceMemory) && deviceMemory <= 4;

  if (coarsePointer || isMobileUa || isTouchNarrow || isLowRam) {
    return 32;
  }

  return 128;
}

export const DEFAULT_CUSTOM_DIFFICULTY: CustomDifficultyConfig = {
  depth: 6,
  movetimeMs: 1000,
  skillLevel: 12,
  noiseCp: 0,
  nodesLimit: 0,
  threads: 1,
  hashMb: 32,
};

export function createDefaultCustomDifficulty(probe?: DeviceMemoryProbe): CustomDifficultyConfig {
  return {
    ...DEFAULT_CUSTOM_DIFFICULTY,
    threads: detectDefaultThreads(probe),
    hashMb: detectDefaultHashMb(probe),
  };
}

export function isWasmEngine(engineId: string, transport?: EngineTransport): boolean {
  return (
    transport === 'worker-wasm' ||
    engineId === 'pikafish-wasm' ||
    engineId === 'fairy-stockfish-wasm'
  );
}

export function getHashStepsForEngine(
  engineId: string,
  transport?: EngineTransport,
): readonly number[] {
  return isWasmEngine(engineId, transport) ? WASM_HASH_STEPS_MB : NATIVE_HASH_STEPS_MB;
}

export function getMaxHashMbForEngine(engineId: string, transport?: EngineTransport): number {
  const steps = getHashStepsForEngine(engineId, transport);
  return steps[steps.length - 1] ?? WASM_MAX_HASH_MB;
}

export function clampHashForEngine(
  hashMb: number,
  engineId: string,
  transport?: EngineTransport,
): number {
  const maxHash = getMaxHashMbForEngine(engineId, transport);
  const normalized = Number.isFinite(hashMb) ? Math.floor(hashMb) : DEFAULT_CUSTOM_DIFFICULTY.hashMb;
  return Math.max(16, Math.min(maxHash, normalized));
}

export function findNearestHashIndex(steps: readonly number[], hashMb: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < steps.length; i++) {
    const dist = Math.abs(steps[i]! - hashMb);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function formatHashLabel(hashMb: number, compact = false): string {
  if (hashMb >= 1024 && hashMb % 1024 === 0) {
    const gb = hashMb / 1024;
    return compact ? `${gb}G` : `${gb} GB`;
  }
  return compact ? `${hashMb}M` : `${hashMb} MB`;
}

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
  transport?: EngineTransport,
): ResolvedDifficulty {
  if (presetId === 'custom') {
    const options: EngineOptions = {};
    if (capabilities.skillLevel) options.skillLevel = custom.skillLevel;
    if (capabilities.threads) options.threads = custom.threads;
    if (capabilities.hash) options.hash = clampHashForEngine(custom.hashMb, engineId, transport);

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
    options.hash = clampHashForEngine(custom.hashMb, engineId, transport);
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
