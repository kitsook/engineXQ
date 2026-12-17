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
  PikafishAssetsMissingError,
  engineRegistry,
  type EngineInitProgress,
} from '@/engines';
import { useEngineStore } from './engineStore';
import { useGameStore } from './gameStore';

let reviewAbortController: AbortController | null = null;
let liveAnalysisRunId = 0;
let hintRunId = 0;

export interface AnalysisStoreState {
  enabled: boolean;
  engineId: string;
  analysisSpeed: AnalysisSpeed;
  multiPV: number;
  showArrows: boolean;
  analyzing: boolean;
  lines: AnalysisLine[];
  currentRedScore: NormalizedScore | null;
  initProgress: EngineInitProgress | null;
  analysisError: { code?: string; message: string; engineId: string } | null;

  hintMove: HintResult | null;
  hintLoading: boolean;

  reviewSpeed: ReviewSpeed;
  reviewRunning: boolean;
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

export const useAnalysisStore = create<AnalysisStoreState>((set, get) => ({
  enabled: false,
  engineId: 'wukong-js',
  analysisSpeed: 'standard',
  multiPV: 3,
  showArrows: true,
  analyzing: false,
  lines: [],
  currentRedScore: null,
  initProgress: null,
  analysisError: null,

  hintMove: null,
  hintLoading: false,

  reviewSpeed: 'fast',
  reviewRunning: false,
  reviewProgress: null,
  reviewReport: null,
  showBestMoveArrow: true,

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
    void liveAnalyzer.stop();
    set({ engineId, analysisError: null, lines: [], currentRedScore: null });
  },

  setAnalysisSpeed: (analysisSpeed) => {
    set({ analysisSpeed });
  },

  setMultiPV: (count) => {
    const clamped = Math.max(1, Math.min(5, Math.floor(count)));
    set({ multiPV: clamped });
  },

  toggleShowArrows: () => set((s) => ({ showArrows: !s.showArrows })),
  toggleShowBestMoveArrow: () => set((s) => ({ showBestMoveArrow: !s.showBestMoveArrow })),
  setReviewSpeed: (reviewSpeed) => set({ reviewSpeed }),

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
    set({ analyzing: true, analysisError: null });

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
            set({
              lines: updated,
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
      set({
        analyzing: false,
        initProgress: null,
        lines: lines.length > 0 ? lines : get().lines,
        currentRedScore: lines[0]?.redScore ?? get().currentRedScore,
      });
    } catch (err) {
      if (myRunId !== liveAnalysisRunId) return;
      const code =
        err instanceof PikafishAssetsMissingError
          ? err.code
          : (err as { code?: string })?.code;
      set({
        analyzing: false,
        initProgress: null,
        enabled: false,
        analysisError: {
          engineId,
          code,
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  },

  stopLiveAnalysis: async () => {
    liveAnalysisRunId += 1;
    await liveAnalyzer.stop();
    set({ analyzing: false, initProgress: null });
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
      set({
        hintLoading: false,
        hintMove: hint,
        currentRedScore: hint?.redScore ?? get().currentRedScore,
      });
      return hint;
    } catch (err) {
      if (myHintId !== hintRunId) return null;
      const code =
        err instanceof PikafishAssetsMissingError
          ? err.code
          : (err as { code?: string })?.code;
      set({
        hintLoading: false,
        analysisError: {
          engineId,
          code,
          message: err instanceof Error ? err.message : String(err),
        },
      });
      return null;
    }
  },

  clearHint: () => set({ hintMove: null }),

  startGameReview: async () => {
    if (get().reviewRunning) return null;
    const game = useGameStore.getState();
    if (game.tree.getMainLine().length <= 1) return null;

    // Pause live analysis while batch review runs
    await liveAnalyzer.stop();
    reviewAbortController?.abort();
    reviewAbortController = new AbortController();

    const { engineId, reviewSpeed } = get();
    const { threads, hashMb } = useEngineStore.getState().redCustomDifficulty;
    set({
      reviewRunning: true,
      reviewProgress: { current: 0, total: game.tree.getMainLine().length },
      analysisError: null,
    });

    try {
      const report = await runGameReview({
        tree: game.tree,
        engineId,
        speed: reviewSpeed,
        options: { threads, hash: hashMb },
        signal: reviewAbortController.signal,
        onProgress: (progress) => set({ reviewProgress: progress }),
      });

      if (report) {
        // Bump gameStore version so MoveLogPanel re-renders with new inline move badges
        useGameStore.setState((s) => ({ version: s.version + 1 }));
        set({ reviewReport: report, reviewRunning: false, reviewProgress: null });
      } else {
        set({ reviewRunning: false, reviewProgress: null });
      }
      return report;
    } catch (err) {
      const code =
        err instanceof PikafishAssetsMissingError
          ? err.code
          : (err as { code?: string })?.code;
      set({
        reviewRunning: false,
        reviewProgress: null,
        analysisError: {
          engineId,
          code,
          message: err instanceof Error ? err.message : String(err),
        },
      });
      return null;
    }
  },

  cancelGameReview: () => {
    reviewAbortController?.abort();
    reviewAbortController = null;
    set({ reviewRunning: false, reviewProgress: null });
  },

  clearReview: () => set({ reviewReport: null, reviewProgress: null }),

  fallbackToWukong: () => {
    set({ engineId: 'wukong-js', analysisError: null });
  },
}));

engineRegistry.subscribe(() => {
  const curr = useAnalysisStore.getState().engineId;
  if (!engineRegistry.has(curr)) {
    useAnalysisStore.setState({ engineId: 'wukong-js' });
  }
});
