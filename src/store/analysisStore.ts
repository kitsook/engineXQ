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
  /** Canonical FEN that `lines` were computed for; prevents stale arrows/PVs after moves */
  linesFen: string | null;
  currentRedScore: NormalizedScore | null;
  initProgress: EngineInitProgress | null;
  analysisError: { code?: string; message: string; engineId: string } | null;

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

export const useAnalysisStore = create<AnalysisStoreState>((set, get) => ({
  enabled: false,
  engineId: 'wukong-js',
  analysisSpeed: 'standard',
  multiPV: 3,
  showArrows: true,
  analyzing: false,
  lines: [],
  linesFen: null,
  currentRedScore: null,
  initProgress: null,
  analysisError: null,

  hintMove: null,
  hintLoading: false,

  reviewSpeed: 'fast',
  reviewRunning: false,
  reviewTargetIsVariation: false,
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
        linesFen: null,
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
        err instanceof PikafishAssetsMissingError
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
        err instanceof PikafishAssetsMissingError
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
  },
}));

engineRegistry.subscribe(() => {
  const curr = useAnalysisStore.getState().engineId;
  if (!engineRegistry.has(curr)) {
    useAnalysisStore.setState({ engineId: 'wukong-js' });
  }
});
