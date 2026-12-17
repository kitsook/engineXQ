import { create } from 'zustand';
import {
  DEFAULT_CUSTOM_DIFFICULTY,
  PikafishAssetsMissingError,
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
import { parseIccsMove, serializeFen, type Side } from '@/core/xiangqi';
import { useGameStore } from './gameStore';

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

const DEFAULT_PREFS: PersistedEnginePrefs = {
  gameMode: 'hvh',
  humanSide: 'red',
  redEngineId: 'wukong-js',
  redDifficulty: 'intermediate',
  redCustomDifficulty: { ...DEFAULT_CUSTOM_DIFFICULTY },
  blackEngineId: 'wukong-js',
  blackDifficulty: 'intermediate',
  blackCustomDifficulty: { ...DEFAULT_CUSTOM_DIFFICULTY },
  mvmDelayMs: 650,
  bridgeUrl: 'ws://127.0.0.1:9090',
};

function loadEnginePrefs(): PersistedEnginePrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(ENGINE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<PersistedEnginePrefs> & {
      customDifficulty?: Partial<CustomDifficultyConfig>;
    };
    const validMode: GameMode =
      parsed.gameMode === 'hvh' || parsed.gameMode === 'hvm' || parsed.gameMode === 'mvm'
        ? parsed.gameMode
        : DEFAULT_PREFS.gameMode;
    const validHumanSide: Side =
      parsed.humanSide === 'red' || parsed.humanSide === 'black'
        ? parsed.humanSide
        : DEFAULT_PREFS.humanSide;
    const legacyCustom = parsed.customDifficulty ?? {};
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      gameMode: validMode,
      humanSide: validHumanSide,
      redCustomDifficulty: {
        ...DEFAULT_CUSTOM_DIFFICULTY,
        ...legacyCustom,
        ...(parsed.redCustomDifficulty ?? {}),
      },
      blackCustomDifficulty: {
        ...DEFAULT_CUSTOM_DIFFICULTY,
        ...legacyCustom,
        ...(parsed.blackCustomDifficulty ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_PREFS };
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

// Engine instance pool: reuses one worker per engineId (keeps mobile memory safe in MvM)
const enginePool = new Map<string, XiangqiEngine>();
let searchGeneration = 0;

export async function acquireEngine(
  engineId: string,
  onProgress?: (p: EngineInitProgress) => void,
): Promise<XiangqiEngine> {
  let instance = enginePool.get(engineId);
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

export interface EngineStoreState extends PersistedEnginePrefs {
  availableEngines: EngineDescriptor[];
  mvmPlaying: boolean;
  isThinking: boolean;
  thinkingSide: Side | null;
  activeInfo: EngineInfo | null;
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
    set({
      gameMode,
      mvmPlaying: false,
      isThinking: false,
      thinkingSide: null,
      activeInfo: null,
      engineError: null,
    });
    saveEnginePrefs(extractPrefs(get()));
  },

  setHumanSide: (humanSide) => {
    void stopAllEngines();
    set({
      humanSide,
      isThinking: false,
      thinkingSide: null,
      activeInfo: null,
      engineError: null,
    });
    saveEnginePrefs(extractPrefs(get()));
  },

  setSideEngine: (side, engineId) => {
    void stopAllEngines();
    set(
      side === 'red'
        ? { redEngineId: engineId, engineError: null, isThinking: false, thinkingSide: null }
        : { blackEngineId: engineId, engineError: null, isThinking: false, thinkingSide: null },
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
      set({ mvmPlaying: false, isThinking: false, thinkingSide: null });
    } else {
      set({ mvmPlaying: true, engineError: null });
    }
  },

  setMvmDelayMs: (mvmDelayMs) => {
    const clamped = Math.max(200, Math.min(3000, mvmDelayMs));
    set({ mvmDelayMs: clamped });
    saveEnginePrefs(extractPrefs(get()));
  },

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
    await stopAllEngines();
    set({ isThinking: false, thinkingSide: null, activeInfo: null });
  },

  requestMachineMove: async () => {
    const game = useGameStore.getState();
    if (game.status.state !== 'ongoing') return false;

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
      );
      await engine.setOptions(resolved.options);

      if (searchGeneration !== myGen) return false;

      const gameNow = useGameStore.getState();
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
            set({ activeInfo: info });
          }
        },
      );

      if (searchGeneration !== myGen) return false;

      set({ isThinking: false, thinkingSide: null });

      if (!result.bestMove) return false;
      const latestBoard = useGameStore.getState().board;
      const move = parseIccsMove(latestBoard, result.bestMove);
      if (!move) return false;

      return useGameStore.getState().makeMove(move.from, move.to);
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
      await get().cancelSearch();
      return game.undo();
    }

    // Human vs Machine smart undo:
    // 1) If engine is thinking (it's AI's turn), cancel search and revert 1 ply (human's last move).
    // 2) If it's currently the human's turn and ply >= 2, revert 2 plies (AI reply + human move).
    // 3) Otherwise revert 1 ply if possible.
    if (isThinking || game.board.turn !== humanSide) {
      await get().cancelSearch();
      return useGameStore.getState().undo();
    }

    await get().cancelSearch();
    const currentPly = useGameStore.getState().tree.getCurrentNode().ply;
    if (currentPly >= 2) {
      const first = useGameStore.getState().undo();
      const second = useGameStore.getState().undo();
      return first || second;
    }
    return useGameStore.getState().undo();
  },
}));

engineRegistry.subscribe(() => {
  useEngineStore.getState().refreshEngines();
});

nativeBridgeClient.subscribeStatus((connected) => {
  useEngineStore.setState({ bridgeConnected: connected });
});
