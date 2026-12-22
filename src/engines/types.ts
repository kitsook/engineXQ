export type EngineTransport = 'worker-js' | 'worker-wasm' | 'websocket';

export type EngineProtocol = 'uci' | 'ucci';

/** Relative playing strength tier for built-in engines (3 = strongest, 2 = strong, 1 = light). */
export type EngineStrengthTier = 1 | 2 | 3;

export type DifficultyPresetId =
  | 'beginner'
  | 'casual'
  | 'intermediate'
  | 'advanced'
  | 'master'
  | 'max'
  | 'custom';

export interface EngineCapabilities {
  multiPV: boolean;
  skillLevel: boolean;
  eloLimit: boolean;
  threads: boolean;
  hash: boolean;
  nodesLimit?: boolean;
  noiseCp?: boolean;
  maxDepth?: number;
}

export interface EngineDescriptor {
  id: string;
  name: string;
  author: string;
  license: string;
  transport: EngineTransport;
  protocol: EngineProtocol;
  descriptionKey: string;
  strengthTier?: EngineStrengthTier;
  capabilities: EngineCapabilities;
}

export interface EngineOptions {
  threads?: number;
  hash?: number;
  multiPV?: number;
  skillLevel?: number;
  uciLimitStrength?: boolean;
  uciElo?: number;
  noiseCp?: number;
}

export interface SearchRequest {
  fen: string;
  moves?: string[];
  depth?: number;
  movetimeMs?: number;
  nodes?: number;
  multiPV?: number;
  infinite?: boolean;
  /** Optional difficulty tuning for JS engines */
  skillLevel?: number;
  noiseCp?: number;
}

export interface EngineScore {
  /** 'cp' = centipawns from side-to-move perspective; 'mate' = plies/moves to mate from side-to-move */
  type: 'cp' | 'mate';
  value: number;
  bound?: 'lowerbound' | 'upperbound';
}

export interface EngineInfo {
  depth?: number;
  seldepth?: number;
  multipv?: number;
  score?: EngineScore;
  nodes?: number;
  nps?: number;
  timeMs?: number;
  pv?: string[];
  raw?: string;
}

export interface SearchResult {
  bestMove: string;
  ponder?: string;
  info?: EngineInfo;
  lines?: EngineInfo[];
}

export interface EngineInitProgress {
  stage: 'loading-wasm' | 'downloading-nnue' | 'initializing' | 'ready';
  loadedBytes?: number;
  totalBytes?: number;
  message?: string;
}

export interface XiangqiEngine {
  readonly descriptor: EngineDescriptor;
  init(onProgress?: (progress: EngineInitProgress) => void): Promise<void>;
  setOptions(options: EngineOptions): Promise<void>;
  newGame(): Promise<void>;
  search(request: SearchRequest, onInfo?: (info: EngineInfo) => void): Promise<SearchResult>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
}

export class EngineAssetsMissingError extends Error {
  readonly code = 'ASSETS_MISSING';
  readonly engineId?: string;
  constructor(message: string, engineId?: string) {
    super(message);
    this.name = 'EngineAssetsMissingError';
    this.engineId = engineId;
  }
}

export interface CustomDifficultyConfig {
  depth: number;
  movetimeMs: number;
  skillLevel: number;
  noiseCp: number;
  nodesLimit: number;
  threads: number;
  hashMb: number;
}
