import { create } from 'zustand';
import type { NormalizedScore } from '@/analysis/evalUtils';
import {
  runGameReview,
  type GameReviewReport,
  type ReviewProgress,
  type ReviewSpeed,
} from '@/analysis/gameReviewer';
import {
  liveAnalyzer,
  type AnalysisLine,
  type AnalysisSpeed,
  type HintResult,
} from '@/analysis/liveAnalyzer';
import { serializeFen } from '@/core/xiangqi';
import {
  EngineAssetsMissingError,
  engineRegistry,
  type EngineInitProgress,
} from '@/engines';
import { useEngineStore } from './engineStore';
import { useGameStore } from './gameStore';

let reviewAbortController: AbortController | null = null;
let liveAnalysisRunId = 0;
let hintRunId = 0;

export interface PersistedAnalysisPrefs {
  engineId: string;
  analysisSpeed: AnalysisSpeed;
  multiPV: number;
  showArrows: boolean;
  reviewSpeed: ReviewSpeed;
  showBestMoveArrow: boolean;
}

export const ANALYSIS_PREFS_KEY = 'enginexq.analysisPrefs.v1';

const DEFAULT_ANALYSIS_PREFS: PersistedAnalysisPrefs = {
  engineId: 'wukong-js',
  analysisSpeed: 'standard',
  multiPV: 3,
  showArrows: true,
  reviewSpeed: 'fast',
  showBestMoveArrow: true,
};

function isAnalysisSpeed(value: unknown): value is AnalysisSpeed {
  return value === 'fast' || value === 'standard' || value === 'deep' || value === 'infinite';
}

function isReviewSpeed(value: unknown): value is ReviewSpeed {
  return value === 'fast' || value === 'standard' || value === 'deep';
}

function clampMultiPV(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_ANALYSIS_PREFS.multiPV;
  }
  return Math.max(1, Math.min(5, Math.floor(value)));
}

export function loadAnalysisPrefs(): PersistedAnalysisPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_ANALYSIS_PREFS };
  try {
    const raw = window.localStorage.getItem(ANALYSIS_PREFS_KEY);
    if (!raw) return { ...DEFAULT_ANALYSIS_PREFS };
    const parsed = JSON.parse(raw) as Partial<PersistedAnalysisPrefs>;
    const engineId =
      typeof parsed.engineId === 'string' && engineRegistry.has(parsed.engineId)
        ? parsed.engineId
        : DEFAULT_ANALYSIS_PREFS.engineId;
    return {
      engineId,
      analysisSpeed: isAnalysisSpeed(parsed.analysisSpeed)
        ? parsed.analysisSpeed
        : DEFAULT_ANALYSIS_PREFS.analysisSpeed,
      multiPV: clampMultiPV(parsed.multiPV),
      showArrows:
        typeof parsed.showArrows === 'boolean'
          ? parsed.showArrows
          : DEFAULT_ANALYSIS_PREFS.showArrows,
      reviewSpeed: isReviewSpeed(parsed.reviewSpeed)
        ? parsed.reviewSpeed
        : DEFAULT_ANALYSIS_PREFS.reviewSpeed,
      showBestMoveArrow:
        typeof parsed.showBestMoveArrow === 'boolean'
          ? parsed.showBestMoveArrow
          : DEFAULT_ANALYSIS_PREFS.showBestMoveArrow,
    };
  } catch {
    return { ...DEFAULT_ANALYSIS_PREFS };
  }
}

function saveAnalysisPrefs(prefs: PersistedAnalysisPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ANALYSIS_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export interface AnalysisStoreState {
  enabled: boolean;
  engineId: string;
  analysisSpeed: AnalysisSpeed;
  multiPV: number;
  showArrows: boolean;
  analyzing: boolean;
  lines: AnalysisLine[];
  /** Canonical FEN that `lines` were computed for; prevents stale arrows/PVs after moves */
  linesFen: string | null;
  currentRedScore: NormalizedScore | null;
  initProgress: EngineInitProgress | null;
  analysisError: {
    code?: string;
    message: string;
    engineId: string;
    source?: 'live' | 'hint' | 'review';
  } | null;

  hintMove: HintResult | null;
  hintLoading: boolean;

  reviewSpeed: ReviewSpeed;
  reviewRunning: boolean;
  reviewTargetIsVariation: boolean;
  reviewProgress: ReviewProgress | null;
  reviewReport: GameReviewReport | null;
  showBestMoveArrow: boolean;

  setEnabled: (enabled: boolean) => void;
  toggleEnabled: () => void;
  setEngineId: (engineId: string) => void;
  setAnalysisSpeed: (speed: AnalysisSpeed) => void;
  setMultiPV: (count: number) => void;
  toggleShowArrows: () => void;
  toggleShowBestMoveArrow: () => void;
  setReviewSpeed: (speed: ReviewSpeed) => void;

  runLiveAnalysis: (fen: string) => Promise<void>;
  stopLiveAnalysis: () => Promise<void>;
  requestHint: () => Promise<HintResult | null>;
  clearHint: () => void;

  startGameReview: () => Promise<GameReviewReport | null>;
  cancelGameReview: () => void;
  clearReview: () => void;
  fallbackToWukong: () => void;
}

const initialPrefs = loadAnalysisPrefs();

function extractPrefs(s: AnalysisStoreState): PersistedAnalysisPrefs {
  return {
    engineId: s.engineId,
    analysisSpeed: s.analysisSpeed,
    multiPV: s.multiPV,
    showArrows: s.showArrows,
    reviewSpeed: s.reviewSpeed,
    showBestMoveArrow: s.showBestMoveArrow,
  };
}

export const useAnalysisStore = create<AnalysisStoreState>((set, get) => ({
  enabled: false,
  engineId: initialPrefs.engineId,
  analysisSpeed: initialPrefs.analysisSpeed,
  multiPV: initialPrefs.multiPV,
  showArrows: initialPrefs.showArrows,
  analyzing: false,
  lines: [],
  linesFen: null,
  currentRedScore: null,
  initProgress: null,
  analysisError: null,

  hintMove: null,
  hintLoading: false,

  reviewSpeed: initialPrefs.reviewSpeed,
  reviewRunning: false,
  reviewTargetIsVariation: false,
  reviewProgress: null,
  reviewReport: null,
  showBestMoveArrow: initialPrefs.showBestMoveArrow,

  setEnabled: (enabled) => {
    hintRunId += 1;
    if (!enabled) {
      liveAnalysisRunId += 1;
      void liveAnalyzer.stop();
      set({
        enabled: false,
        analyzing: false,
        initProgress: null,
        lines: [],
        linesFen: null,
        currentRedScore: null,
        hintMove: null,
        hintLoading: false,
      });
    } else {
      set({
        enabled: true,
        analysisError: null,
        hintMove: null,
        hintLoading: false,
      });
    }
  },

  toggleEnabled: () => {
    get().setEnabled(!get().enabled);
  },

  setEngineId: (engineId) => {
    liveAnalysisRunId += 1;
    hintRunId += 1;
    void liveAnalyzer.stop();
    set({
      engineId,
      analysisError: null,
      analyzing: false,
      initProgress: null,
      lines: [],
      linesFen: null,
      currentRedScore: null,
      hintMove: null,
      hintLoading: false,
    });
    saveAnalysisPrefs(extractPrefs(get()));
  },

  setAnalysisSpeed: (analysisSpeed) => {
    set({ analysisSpeed });
    saveAnalysisPrefs(extractPrefs(get()));
  },

  setMultiPV: (count) => {
    const clamped = Math.max(1, Math.min(5, Math.floor(count)));
    set({ multiPV: clamped });
    saveAnalysisPrefs(extractPrefs(get()));
  },

  toggleShowArrows: () => {
    set((s) => ({ showArrows: !s.showArrows }));
    saveAnalysisPrefs(extractPrefs(get()));
  },

  toggleShowBestMoveArrow: () => {
    set((s) => ({ showBestMoveArrow: !s.showBestMoveArrow }));
    saveAnalysisPrefs(extractPrefs(get()));
  },

  setReviewSpeed: (reviewSpeed) => {
    set({ reviewSpeed });
    saveAnalysisPrefs(extractPrefs(get()));
  },

  runLiveAnalysis: async (fen) => {
    const myRunId = ++liveAnalysisRunId;
    const { engineId, multiPV, analysisSpeed } = get();
    const { threads, hashMb } = useEngineStore.getState().redCustomDifficulty;
    const game = useGameStore.getState();
    const path = game.tree.getPathTo(game.currentNodeId);
    const rootFen = path[0]?.fen;
    const moves = path
      .slice(1)
      .map((n) => n.iccs)
      .filter(Boolean);
    set({
      analyzing: true,
      analysisError: null,
      lines: [],
      linesFen: null,
    });

    try {
      const lines = await liveAnalyzer.analyze(
        {
          fen,
          rootFen,
          moves: moves.length > 0 ? moves : undefined,
          engineId,
          multiPV,
          speed: analysisSpeed,
          options: { threads, hash: hashMb },
        },
        {
          onLines: (updated) => {
            if (myRunId !== liveAnalysisRunId) return;
            if (serializeFen(useGameStore.getState().board) !== fen) return;
            set({
              lines: updated,
              linesFen: fen,
              currentRedScore: updated[0]?.redScore ?? get().currentRedScore,
            });
          },
          onProgress: (progress) => {
            if (myRunId !== liveAnalysisRunId) return;
            set({ initProgress: progress });
          },
        },
      );
      if (myRunId !== liveAnalysisRunId) return;
      if (serializeFen(useGameStore.getState().board) !== fen) {
        set({ analyzing: false, initProgress: null, lines: [], linesFen: null });
        return;
      }
      const keepExisting = get().linesFen === fen;
      const finalLines = lines.length > 0 ? lines : keepExisting ? get().lines : [];
      set({
        analyzing: false,
        initProgress: null,
        lines: finalLines,
        linesFen: finalLines.length > 0 ? fen : null,
        currentRedScore: lines[0]?.redScore ?? get().currentRedScore,
      });
    } catch (err) {
      if (myRunId !== liveAnalysisRunId) return;
      const code =
        err instanceof EngineAssetsMissingError
          ? err.code
          : (err as { code?: string })?.code;
      set({
        analyzing: false,
        initProgress: null,
        lines: [],
        linesFen: null,
        enabled: false,
        analysisError: {
          engineId,
          code,
          message: err instanceof Error ? err.message : String(err),
          source: 'live',
        },
      });
    }
  },

  stopLiveAnalysis: async () => {
    liveAnalysisRunId += 1;
    // Clear state synchronously BEFORE awaiting stop so a subsequent runLiveAnalysis
    // started while stop resolves can never be clobbered.
    set({ analyzing: false, initProgress: null, lines: [], linesFen: null });
    await liveAnalyzer.stop();
  },

  requestHint: async () => {
    const game = useGameStore.getState();
    if (game.status.state !== 'ongoing') return null;

    const myHintId = ++hintRunId;
    liveAnalysisRunId += 1;

    const fen = serializeFen(game.board);
    const path = game.tree.getPathTo(game.currentNodeId);
    const rootFen = path[0]?.fen ?? fen;
    const moves = path
      .slice(1)
      .map((n) => n.iccs)
      .filter(Boolean);
    const { engineId, analysisSpeed } = get();
    const { threads, hashMb } = useEngineStore.getState().redCustomDifficulty;
    set({ hintLoading: true, analyzing: false, analysisError: null });

    try {
      const hint = await liveAnalyzer.computeHint(
        fen,
        engineId,
        { threads, hash: hashMb },
        analysisSpeed,
        { rootFen, moves: moves.length > 0 ? moves : undefined },
      );
      if (myHintId !== hintRunId) return null;
      if (serializeFen(useGameStore.getState().board) !== fen) {
        set({ hintLoading: false, hintMove: null });
        return null;
      }
      set({
        hintLoading: false,
        hintMove: hint,
        currentRedScore: hint?.redScore ?? get().currentRedScore,
      });
      return hint;
    } catch (err) {
      if (myHintId !== hintRunId) return null;
      const code =
        err instanceof EngineAssetsMissingError
          ? err.code
          : (err as { code?: string })?.code;
      set({
        hintLoading: false,
        analysisError: {
          engineId,
          code,
          message: err instanceof Error ? err.message : String(err),
          source: 'hint',
        },
      });
      return null;
    }
  },

  clearHint: () => {
    hintRunId += 1;
    const wasLoading = get().hintLoading;
    set({ hintMove: null, hintLoading: false });
    if (wasLoading) {
      void liveAnalyzer.stop();
    }
  },

  startGameReview: async () => {
    if (get().reviewRunning) return null;
    const game = useGameStore.getState();
    const targetNodeId = game.currentNodeId;
    const activeLine = game.tree.getActiveLine(targetNodeId);
    if (activeLine.length <= 1) return null;

    const mainLineIds = new Set(game.tree.getMainLine().map((n) => n.id));
    const targetIsVariation = !mainLineIds.has(targetNodeId);

    // Pause live analysis while batch review runs
    await liveAnalyzer.stop();
    reviewAbortController?.abort();
    reviewAbortController = new AbortController();

    const { engineId, reviewSpeed } = get();
    const { threads, hashMb } = useEngineStore.getState().redCustomDifficulty;
    set({
      reviewRunning: true,
      reviewTargetIsVariation: targetIsVariation,
      reviewProgress: { current: 0, total: activeLine.length },
      analysisError: null,
    });

    try {
      const report = await runGameReview({
        tree: game.tree,
        targetNodeId,
        engineId,
        speed: reviewSpeed,
        options: { threads, hash: hashMb },
        signal: reviewAbortController.signal,
        onProgress: (progress) => set({ reviewProgress: progress }),
      });

      if (report) {
        // Bump gameStore version so MoveLogPanel re-renders with new inline move badges
        useGameStore.setState((s) => ({ version: s.version + 1 }));
        set({
          reviewReport: report,
          reviewRunning: false,
          reviewTargetIsVariation: false,
          reviewProgress: null,
        });
      } else {
        set({ reviewRunning: false, reviewTargetIsVariation: false, reviewProgress: null });
      }
      return report;
    } catch (err) {
      const code =
        err instanceof EngineAssetsMissingError
          ? err.code
          : (err as { code?: string })?.code;
      set({
        reviewRunning: false,
        reviewTargetIsVariation: false,
        reviewProgress: null,
        analysisError: {
          engineId,
          code,
          message: err instanceof Error ? err.message : String(err),
          source: 'review',
        },
      });
      return null;
    }
  },

  cancelGameReview: () => {
    reviewAbortController?.abort();
    reviewAbortController = null;
    set({ reviewRunning: false, reviewTargetIsVariation: false, reviewProgress: null });
  },

  clearReview: () => set({ reviewReport: null, reviewProgress: null }),

  fallbackToWukong: () => {
    set({ engineId: 'wukong-js', analysisError: null });
    saveAnalysisPrefs(extractPrefs(get()));
  },
}));

engineRegistry.subscribe(() => {
  liveAnalyzer.evictStaleEngine();
  const curr = useAnalysisStore.getState().engineId;
  if (!engineRegistry.has(curr)) {
    useAnalysisStore.setState({ engineId: 'wukong-js' });
  }
});
