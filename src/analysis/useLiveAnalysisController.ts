import { useEffect } from 'react';
import { serializeFen } from '@/core/xiangqi';
import { useAnalysisStore } from '@/store/analysisStore';
import { shouldAutoTriggerAi, useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';

/**
 * Triggers Live Analysis whenever the board position changes and analysis is enabled,
 * pauses/clears live analysis while a gameplay AI move is pending or thinking,
 * and clears stale hint arrows on position updates.
 */
export function useLiveAnalysisController(): void {
  const board = useGameStore((s) => s.board);
  const currentNodeId = useGameStore((s) => s.currentNodeId);
  const lastAction = useGameStore((s) => s.lastAction);
  const statusState = useGameStore((s) => s.status.state);
  const hydrated = useGameStore((s) => s.hydrated);

  const enabled = useAnalysisStore((s) => s.enabled);
  const engineId = useAnalysisStore((s) => s.engineId);
  const analysisSpeed = useAnalysisStore((s) => s.analysisSpeed);
  const multiPV = useAnalysisStore((s) => s.multiPV);
  const reviewRunning = useAnalysisStore((s) => s.reviewRunning);
  const clearHint = useAnalysisStore((s) => s.clearHint);

  const gameMode = useEngineStore((s) => s.gameMode);
  const humanSide = useEngineStore((s) => s.humanSide);
  const mvmPlaying = useEngineStore((s) => s.mvmPlaying);
  const engineError = useEngineStore((s) => s.engineError);
  const isGameEngineThinking = useEngineStore((s) => s.isThinking);

  const fen = serializeFen(board);
  const aiAutoMovePending = shouldAutoTriggerAi({
    hydrated,
    statusState,
    engineError,
    gameMode,
    humanSide,
    boardTurn: board.turn,
    mvmPlaying,
    lastAction,
  });
  // In HvM, pause Live Analysis while the AI opponent is about to reply or thinking so
  // stale/opponent PV arrows don't flash between human turns. In MvM, allow the dedicated
  // LiveAnalyzer instance to analyze each position live alongside the match.
  const pauseForGameAi = gameMode !== 'mvm' && (isGameEngineThinking || aiAutoMovePending);

  // Clear hint arrow (and cancel any in-flight hint) whenever position changes
  useEffect(() => {
    clearHint();
  }, [fen, currentNodeId, clearHint]);

  // Run live analysis on position/settings change
  useEffect(() => {
    const shouldPause =
      !enabled ||
      reviewRunning ||
      pauseForGameAi ||
      statusState !== 'ongoing';

    if (shouldPause) {
      const analysis = useAnalysisStore.getState();
      if (analysis.analyzing || analysis.lines.length > 0 || analysis.linesFen !== null) {
        void analysis.stopLiveAnalysis();
      }
      return;
    }

    const debounceMs = gameMode === 'mvm' ? 50 : 100;
    const timer = window.setTimeout(() => {
      const latestAnalysis = useAnalysisStore.getState();
      const latestGame = useGameStore.getState();
      const latestEngine = useEngineStore.getState();
      if (
        !latestAnalysis.enabled ||
        latestAnalysis.reviewRunning ||
        latestGame.status.state !== 'ongoing'
      ) {
        return;
      }
      if (latestEngine.gameMode !== 'mvm') {
        if (latestEngine.isThinking) return;
        if (
          shouldAutoTriggerAi({
            hydrated: latestGame.hydrated,
            statusState: latestGame.status.state,
            engineError: latestEngine.engineError,
            gameMode: latestEngine.gameMode,
            humanSide: latestEngine.humanSide,
            boardTurn: latestGame.board.turn,
            mvmPlaying: latestEngine.mvmPlaying,
            lastAction: latestGame.lastAction,
          })
        ) {
          return;
        }
      }
      if (serializeFen(latestGame.board) !== fen) return;
      void latestAnalysis.runLiveAnalysis(fen);
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
      void useAnalysisStore.getState().stopLiveAnalysis();
    };
  }, [
    enabled,
    fen,
    currentNodeId,
    engineId,
    analysisSpeed,
    multiPV,
    reviewRunning,
    gameMode,
    pauseForGameAi,
    statusState,
  ]);
}
