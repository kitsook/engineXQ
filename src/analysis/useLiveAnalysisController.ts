import { useEffect } from 'react';
import { serializeFen } from '@/core/xiangqi';
import { useAnalysisStore } from '@/store/analysisStore';
import { useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';

/**
 * Triggers Live Analysis whenever the board position changes and analysis is enabled,
 * and clears stale hint arrows on position updates.
 */
export function useLiveAnalysisController(): void {
  const board = useGameStore((s) => s.board);
  const currentNodeId = useGameStore((s) => s.currentNodeId);
  const statusState = useGameStore((s) => s.status.state);

  const enabled = useAnalysisStore((s) => s.enabled);
  const engineId = useAnalysisStore((s) => s.engineId);
  const analysisSpeed = useAnalysisStore((s) => s.analysisSpeed);
  const multiPV = useAnalysisStore((s) => s.multiPV);
  const reviewRunning = useAnalysisStore((s) => s.reviewRunning);
  const clearHint = useAnalysisStore((s) => s.clearHint);

  const isGameEngineThinking = useEngineStore((s) => s.isThinking);

  const fen = serializeFen(board);

  // Clear hint arrow whenever position changes
  useEffect(() => {
    clearHint();
  }, [fen, currentNodeId, clearHint]);

  // Run live analysis on position/settings change
  useEffect(() => {
    if (!enabled || reviewRunning || isGameEngineThinking) {
      return;
    }
    if (statusState !== 'ongoing') {
      void useAnalysisStore.getState().stopLiveAnalysis();
      return;
    }

    const timer = window.setTimeout(() => {
      void useAnalysisStore.getState().runLiveAnalysis(fen);
    }, 100);

    return () => {
      window.clearTimeout(timer);
      void useAnalysisStore.getState().stopLiveAnalysis();
    };
  }, [enabled, fen, engineId, analysisSpeed, multiPV, reviewRunning, isGameEngineThinking, statusState]);
}
