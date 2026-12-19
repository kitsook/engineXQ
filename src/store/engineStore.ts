import { create } from 'zustand';
import { normalizeScoreToRed, type NormalizedScore } from '@/analysis/evalUtils';
import {
  PikafishAssetsMissingError,
  createDefaultCustomDifficulty,
  engineRegistry,
  nativeBridgeClient,
  resolveDifficulty,
  type CustomDifficultyConfig,
  type DifficultyPresetId,
  type EngineDescriptor,
  type EngineInfo,
  type EngineInitProgress,
  type XiangqiEngine,
} from '@/engines';
import { parseIccsMove, serializeFen, type GameStatus, type Side } from '@/core/xiangqi';
import { type GameActionKind, useGameStore } from './gameStore';

export type GameMode = 'hvh' | 'hvm' | 'mvm';

interface PersistedEnginePrefs {
  gameMode: GameMode;
  humanSide: Side;
  redEngineId: string;
  redDifficulty: DifficultyPresetId;
  redCustomDifficulty: CustomDifficultyConfig;
  blackEngineId: string;
  blackDifficulty: DifficultyPresetId;
  blackCustomDifficulty: CustomDifficultyConfig;
  mvmDelayMs: number;
  bridgeUrl: string;
}

const ENGINE_PREFS_KEY = 'enginexq.enginePrefs.v1';

export const MVM_DELAY_OPTIONS = [500, 1000, 2000, 3000] as const;
export const DEFAULT_MVM_DELAY_MS = 1000;

export function normalizeMvmDelayMs(ms: unknown): number {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    return DEFAULT_MVM_DELAY_MS;
  }
  let nearest: number = MVM_DELAY_OPTIONS[0];
  let bestDist = Math.abs(ms - nearest);
  for (const opt of MVM_DELAY_OPTIONS) {
    const dist = Math.abs(ms - opt);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = opt;
    }
  }
  return nearest;
}

function createDefaultPrefs(): PersistedEnginePrefs {
  const defaultCustom = createDefaultCustomDifficulty();
  return {
    gameMode: 'hvh',
    humanSide: 'red',
    redEngineId: 'wukong-js',
    redDifficulty: 'intermediate',
    redCustomDifficulty: { ...defaultCustom },
    blackEngineId: 'wukong-js',
    blackDifficulty: 'intermediate',
    blackCustomDifficulty: { ...defaultCustom },
    mvmDelayMs: DEFAULT_MVM_DELAY_MS,
    bridgeUrl: 'ws://127.0.0.1:9090',
  };
}

function loadEnginePrefs(): PersistedEnginePrefs {
  const defaults = createDefaultPrefs();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(ENGINE_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedEnginePrefs> & {
      customDifficulty?: Partial<CustomDifficultyConfig>;
    };
    const validMode: GameMode =
      parsed.gameMode === 'hvh' || parsed.gameMode === 'hvm' || parsed.gameMode === 'mvm'
        ? parsed.gameMode
        : defaults.gameMode;
    const validHumanSide: Side =
      parsed.humanSide === 'red' || parsed.humanSide === 'black'
        ? parsed.humanSide
        : defaults.humanSide;
    const legacyCustom = parsed.customDifficulty ?? {};
    return {
      ...defaults,
      ...parsed,
      gameMode: validMode,
      humanSide: validHumanSide,
      mvmDelayMs: normalizeMvmDelayMs(parsed.mvmDelayMs),
      redCustomDifficulty: {
        ...defaults.redCustomDifficulty,
        ...legacyCustom,
        ...(parsed.redCustomDifficulty ?? {}),
      },
      blackCustomDifficulty: {
        ...defaults.blackCustomDifficulty,
        ...legacyCustom,
        ...(parsed.blackCustomDifficulty ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

function saveEnginePrefs(prefs: PersistedEnginePrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ENGINE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota errors
  }
}

export function isSideAi(gameMode: GameMode, humanSide: Side, side: Side): boolean {
  if (gameMode === 'hvh') return false;
  if (gameMode === 'mvm') return true;
  return side !== humanSide;
}

export interface AutoTriggerAiParams {
  hydrated: boolean;
  statusState: GameStatus['state'];
  engineError: EngineErrorState | null;
  gameMode: GameMode;
  humanSide: Side;
  boardTurn: Side;
  mvmPlaying: boolean;
  lastAction: GameActionKind;
}

/**
 * Determines whether the gameplay AI controller should automatically request a move
 * for the current position. Shared with Live Analysis so analysis never races ahead
 * of a pending AI turn.
 */
export function shouldAutoTriggerAi(params: AutoTriggerAiParams): boolean {
  if (!params.hydrated) return false;
  if (params.statusState !== 'ongoing') return false;
  if (params.engineError) return false;
  if (!isSideAi(params.gameMode, params.humanSide, params.boardTurn)) return false;

  if (params.gameMode === 'mvm') {
    return params.mvmPlaying;
  }

  // In HvM, only auto-trigger in direct response to an active move on the board.
  // Loaded games, history navigation, resets, and mode/side switches wait for the
  // user to either move (on human's turn) or trigger the AI explicitly (on AI's turn).
  return params.lastAction === 'move';
}

// Engine instance pool: reuses one worker per engineId (keeps mobile memory safe in MvM)
const enginePool = new Map<string, XiangqiEngine>();
let searchGeneration = 0;

export function pruneStalePooledEngines(): void {
  for (const [id, engine] of enginePool.entries()) {
    const currentDesc = engineRegistry.getDescriptor(id);
    if (!currentDesc || engine.descriptor !== currentDesc) {
      enginePool.delete(id);
      void engine.dispose().catch(() => undefined);
    }
  }
}

export async function acquireEngine(
  engineId: string,
  onProgress?: (p: EngineInitProgress) => void,
): Promise<XiangqiEngine> {
  let instance = enginePool.get(engineId);
  const currentDesc = engineRegistry.getDescriptor(engineId);
  if (instance && (!currentDesc || instance.descriptor !== currentDesc)) {
    enginePool.delete(engineId);
    void instance.dispose().catch(() => undefined);
    instance = undefined;
  }
  if (!instance) {
    instance = engineRegistry.create(engineId);
    enginePool.set(engineId, instance);
  }
  try {
    await instance.init(onProgress);
    return instance;
  } catch (err) {
    enginePool.delete(engineId);
    throw err;
  }
}

export async function stopAllEngines(): Promise<void> {
  searchGeneration += 1;
  const tasks: Promise<void>[] = [];
  for (const engine of enginePool.values()) {
    tasks.push(engine.stop().catch(() => undefined));
  }
  await Promise.all(tasks);
}

export async function disposeAllEngines(): Promise<void> {
  searchGeneration += 1;
  const tasks: Promise<void>[] = [];
  for (const engine of enginePool.values()) {
    tasks.push(engine.dispose().catch(() => undefined));
  }
  enginePool.clear();
  await Promise.all(tasks);
}

export interface EngineErrorState {
  engineId: string;
  code?: string;
  message: string;
}

export interface EngineLiveEval {
  redScore: NormalizedScore;
  depth?: number;
  nodes?: number;
  nps?: number;
}

export interface EngineStoreState extends PersistedEnginePrefs {
  availableEngines: EngineDescriptor[];
  mvmPlaying: boolean;
  isThinking: boolean;
  thinkingSide: Side | null;
  activeInfo: EngineInfo | null;
  lastEval: EngineLiveEval | null;
  initProgress: EngineInitProgress | null;
  engineError: EngineErrorState | null;
  bridgeConnected: boolean;
  bridgeConnecting: boolean;
  bridgeError: string | null;

  refreshEngines: () => void;
  setBridgeUrl: (url: string) => void;
  connectBridge: (url?: string) => Promise<boolean>;
  disconnectBridge: () => void;
  setGameMode: (mode: GameMode) => void;
  setHumanSide: (side: Side) => void;
  setSideEngine: (side: Side, engineId: string) => void;
  setSideDifficulty: (side: Side, difficulty: DifficultyPresetId) => void;
  setSideCustomDifficulty: (side: Side, partial: Partial<CustomDifficultyConfig>) => void;
  setGlobalPerformance: (partial: Partial<Pick<CustomDifficultyConfig, 'threads' | 'hashMb'>>) => void;
  setMvmPlaying: (playing: boolean) => void;
  setMvmDelayMs: (delayMs: number) => void;
  clearLastEval: () => void;
  clearEngineError: () => void;
  fallbackToWukong: () => void;

  cancelSearch: () => Promise<void>;
  requestMachineMove: () => Promise<boolean>;
  smartUndo: () => Promise<boolean>;
}

const initialPrefs = loadEnginePrefs();

function extractPrefs(s: EngineStoreState): PersistedEnginePrefs {
  return {
    gameMode: s.gameMode,
    humanSide: s.humanSide,
    redEngineId: s.redEngineId,
    redDifficulty: s.redDifficulty,
    redCustomDifficulty: s.redCustomDifficulty,
    blackEngineId: s.blackEngineId,
    blackDifficulty: s.blackDifficulty,
    blackCustomDifficulty: s.blackCustomDifficulty,
    mvmDelayMs: s.mvmDelayMs,
    bridgeUrl: s.bridgeUrl,
  };
}

export const useEngineStore = create<EngineStoreState>((set, get) => ({
  ...initialPrefs,
  availableEngines: engineRegistry.listDescriptors(),
  mvmPlaying: false,
  isThinking: false,
  thinkingSide: null,
  activeInfo: null,
  lastEval: null,
  initProgress: null,
  engineError: null,
  bridgeConnected: nativeBridgeClient.isConnected(),
  bridgeConnecting: false,
  bridgeError: null,

  refreshEngines: () => {
    const descriptors = engineRegistry.listDescriptors();
    const ids = new Set(descriptors.map((d) => d.id));
    set((s) => ({
      availableEngines: descriptors,
      redEngineId: ids.has(s.redEngineId) ? s.redEngineId : 'wukong-js',
      blackEngineId: ids.has(s.blackEngineId) ? s.blackEngineId : 'wukong-js',
    }));
  },

  setBridgeUrl: (bridgeUrl) => {
    set({ bridgeUrl });
    saveEnginePrefs(extractPrefs(get()));
  },

  connectBridge: async (url) => {
    const targetUrl = (url ?? get().bridgeUrl).trim();
    if (!targetUrl) return false;
    set({ bridgeUrl: targetUrl, bridgeConnecting: true, bridgeError: null });
    saveEnginePrefs(extractPrefs(get()));
    try {
      await nativeBridgeClient.connect(targetUrl);
      set({
        bridgeConnected: true,
        bridgeConnecting: false,
        bridgeError: null,
        availableEngines: engineRegistry.listDescriptors(),
      });
      return true;
    } catch (err) {
      set({
        bridgeConnected: false,
        bridgeConnecting: false,
        bridgeError: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  },

  disconnectBridge: () => {
    nativeBridgeClient.disconnect();
    set({
      bridgeConnected: false,
      bridgeConnecting: false,
      bridgeError: null,
    });
    get().refreshEngines();
  },

  setGameMode: (gameMode) => {
    void stopAllEngines();
    useGameStore.getState().markIdle();
    set({
      gameMode,
      mvmPlaying: false,
      isThinking: false,
      thinkingSide: null,
      activeInfo: null,
      lastEval: null,
      initProgress: null,
      engineError: null,
    });
    saveEnginePrefs(extractPrefs(get()));
  },

  setHumanSide: (humanSide) => {
    void stopAllEngines();
    useGameStore.getState().markIdle();
    set({
      humanSide,
      isThinking: false,
      thinkingSide: null,
      activeInfo: null,
      lastEval: null,
      initProgress: null,
      engineError: null,
    });
    saveEnginePrefs(extractPrefs(get()));
  },

  setSideEngine: (side, engineId) => {
    void stopAllEngines();
    set(
      side === 'red'
        ? {
            redEngineId: engineId,
            engineError: null,
            isThinking: false,
            thinkingSide: null,
            activeInfo: null,
            initProgress: null,
          }
        : {
            blackEngineId: engineId,
            engineError: null,
            isThinking: false,
            thinkingSide: null,
            activeInfo: null,
            initProgress: null,
          },
    );
    saveEnginePrefs(extractPrefs(get()));
  },

  setSideDifficulty: (side, difficulty) => {
    set(side === 'red' ? { redDifficulty: difficulty } : { blackDifficulty: difficulty });
    saveEnginePrefs(extractPrefs(get()));
  },

  setSideCustomDifficulty: (side, partial) => {
    set((s) =>
      side === 'red'
        ? { redCustomDifficulty: { ...s.redCustomDifficulty, ...partial } }
        : { blackCustomDifficulty: { ...s.blackCustomDifficulty, ...partial } },
    );
    saveEnginePrefs(extractPrefs(get()));
  },

  setGlobalPerformance: (partial) => {
    set((s) => ({
      redCustomDifficulty: { ...s.redCustomDifficulty, ...partial },
      blackCustomDifficulty: { ...s.blackCustomDifficulty, ...partial },
    }));
    saveEnginePrefs(extractPrefs(get()));
  },

  setMvmPlaying: (mvmPlaying) => {
    if (!mvmPlaying) {
      void stopAllEngines();
      set({ mvmPlaying: false, isThinking: false, thinkingSide: null, activeInfo: null, initProgress: null });
    } else {
      set({ mvmPlaying: true, engineError: null });
    }
  },

  setMvmDelayMs: (mvmDelayMs) => {
    const normalized = normalizeMvmDelayMs(mvmDelayMs);
    set({ mvmDelayMs: normalized });
    saveEnginePrefs(extractPrefs(get()));
  },

  clearLastEval: () => set({ lastEval: null }),

  clearEngineError: () => set({ engineError: null }),

  fallbackToWukong: () => {
    const { gameMode, humanSide } = get();
    if (gameMode === 'hvm') {
      const aiSide = humanSide === 'red' ? 'black' : 'red';
      get().setSideEngine(aiSide, 'wukong-js');
    } else {
      set({
        redEngineId: 'wukong-js',
        blackEngineId: 'wukong-js',
        engineError: null,
      });
      saveEnginePrefs(extractPrefs(get()));
    }
  },

  cancelSearch: async () => {
    // Synchronously invalidate searchGeneration and clear thinking state BEFORE awaiting stop,
    // so a newer search started while stop resolves can never be clobbered.
    const stopPromise = stopAllEngines();
    set({ isThinking: false, thinkingSide: null, activeInfo: null, initProgress: null });
    await stopPromise;
  },

  requestMachineMove: async () => {
    const game = useGameStore.getState();
    if (game.status.state !== 'ongoing') return false;

    const expectedTree = game.tree;
    const expectedNodeId = game.currentNodeId;
    const side = game.board.turn;
    const state = get();
    const engineId = side === 'red' ? state.redEngineId : state.blackEngineId;
    const difficultyId = side === 'red' ? state.redDifficulty : state.blackDifficulty;

    const myGen = ++searchGeneration;
    set({
      isThinking: true,
      thinkingSide: side,
      activeInfo: null,
      engineError: null,
    });

    try {
      const engine = await acquireEngine(engineId, (progress) => {
        if (searchGeneration === myGen) {
          set({ initProgress: progress });
        }
      });

      if (searchGeneration !== myGen) return false;
      set({ initProgress: null });

      const customConfig =
        side === 'red' ? get().redCustomDifficulty : get().blackCustomDifficulty;
      const resolved = resolveDifficulty(
        difficultyId,
        engineId,
        engine.descriptor.capabilities,
        customConfig,
        engine.descriptor.transport,
      );
      await engine.setOptions(resolved.options);

      const gameNow = useGameStore.getState();
      if (
        searchGeneration !== myGen ||
        gameNow.tree !== expectedTree ||
        gameNow.currentNodeId !== expectedNodeId ||
        gameNow.status.state !== 'ongoing'
      ) {
        if (searchGeneration === myGen) {
          set({ isThinking: false, thinkingSide: null, initProgress: null });
        }
        return false;
      }

      const path = gameNow.tree.getPathTo(gameNow.currentNodeId);
      const rootFen = path[0]?.fen ?? serializeFen(gameNow.board);
      const historyMoves = path
        .slice(1)
        .map((n) => n.iccs)
        .filter(Boolean);

      const result = await engine.search(
        {
          fen: rootFen,
          moves: historyMoves.length > 0 ? historyMoves : undefined,
          ...resolved.searchParams,
        },
        (info) => {
          if (searchGeneration === myGen) {
            if (info.score) {
              set({
                activeInfo: info,
                lastEval: {
                  redScore: normalizeScoreToRed(info.score, side),
                  depth: info.depth,
                  nodes: info.nodes,
                  nps: info.nps,
                },
              });
            } else {
              set({ activeInfo: info });
            }
          }
        },
      );

      if (searchGeneration !== myGen) return false;

      if (result.info?.score) {
        set({
          isThinking: false,
          thinkingSide: null,
          lastEval: {
            redScore: normalizeScoreToRed(result.info.score, side),
            depth: result.info.depth,
            nodes: result.info.nodes,
            nps: result.info.nps,
          },
        });
      } else {
        set({ isThinking: false, thinkingSide: null });
      }

      const latestGame = useGameStore.getState();
      if (
        latestGame.tree !== expectedTree ||
        latestGame.currentNodeId !== expectedNodeId ||
        latestGame.status.state !== 'ongoing'
      ) {
        return false;
      }

      if (!result.bestMove) return false;
      const move = parseIccsMove(latestGame.board, result.bestMove);
      if (!move) return false;

      return latestGame.makeMove(move.from, move.to);
    } catch (err) {
      if (searchGeneration !== myGen) return false;
      const code =
        err instanceof PikafishAssetsMissingError
          ? err.code
          : (err as { code?: string })?.code;
      set({
        isThinking: false,
        thinkingSide: null,
        initProgress: null,
        mvmPlaying: false,
        engineError: {
          engineId,
          code,
          message: err instanceof Error ? err.message : String(err),
        },
      });
      return false;
    }
  },

  smartUndo: async () => {
    const { gameMode, humanSide, isThinking } = get();
    const game = useGameStore.getState();

    if (gameMode === 'hvh') {
      return game.undo();
    }

    if (gameMode === 'mvm') {
      set({ mvmPlaying: false });
      const cancelPromise = get().cancelSearch();
      const undone = useGameStore.getState().undo();
      await cancelPromise;
      return undone;
    }

    // Human vs Machine smart undo:
    // 1) If engine is thinking (it's AI's turn), cancel search and revert 1 ply (human's last move).
    // 2) If it's currently the human's turn and ply >= 2, revert 2 plies (AI reply + human move).
    // 3) Otherwise revert 1 ply if possible.
    if (isThinking || game.board.turn !== humanSide) {
      const cancelPromise = get().cancelSearch();
      const undone = useGameStore.getState().undo();
      await cancelPromise;
      return undone;
    }

    const cancelPromise = get().cancelSearch();
    const currentPly = useGameStore.getState().tree.getCurrentNode().ply;
    let undone: boolean;
    if (currentPly >= 2) {
      const first = useGameStore.getState().undo();
      const second = useGameStore.getState().undo();
      undone = first || second;
    } else {
      undone = useGameStore.getState().undo();
    }
    await cancelPromise;
    return undone;
  },
}));

engineRegistry.subscribe(() => {
  pruneStalePooledEngines();
  useEngineStore.getState().refreshEngines();
});

nativeBridgeClient.subscribeStatus((connected) => {
  if (!connected) {
    pruneStalePooledEngines();
  }
  useEngineStore.setState({ bridgeConnected: connected });
});
