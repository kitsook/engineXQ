import { useEffect } from 'react';
import { shouldAutoTriggerAi, useEngineStore } from './engineStore';
import { useGameStore } from './gameStore';

/**
 * Orchestrates automatic AI turns for Human vs Machine (HvM) and Machine vs Machine (MvM).
 * - Cancels any in-flight AI search if the user navigates away from the searched position.
 * - Triggers AI replies after any active human move in HvM (even when replaying an existing
 *   branch node after rolling back / undoing), while avoiding unwanted auto-play during
 *   history scrubbing.
 */
export function useGameEngineController(): void {
  const tree = useGameStore((s) => s.tree);
  const currentNodeId = useGameStore((s) => s.currentNodeId);
  const lastAction = useGameStore((s) => s.lastAction);
  const boardTurn = useGameStore((s) => s.board.turn);
  const statusState = useGameStore((s) => s.status.state);
  const hydrated = useGameStore((s) => s.hydrated);

  const gameMode = useEngineStore((s) => s.gameMode);
  const humanSide = useEngineStore((s) => s.humanSide);
  const mvmPlaying = useEngineStore((s) => s.mvmPlaying);
  const mvmDelayMs = useEngineStore((s) => s.mvmDelayMs);
  const redEngineId = useEngineStore((s) => s.redEngineId);
  const blackEngineId = useEngineStore((s) => s.blackEngineId);
  const engineError = useEngineStore((s) => s.engineError);

  // Cancel any in-flight search if the position changes externally (e.g. MoveLog click or ArrowLeft)
  useEffect(() => {
    if (useEngineStore.getState().isThinking) {
      void useEngineStore.getState().cancelSearch();
    }
  }, [tree, currentNodeId]);

  useEffect(() => {
    if (!hydrated) return;
    if (statusState !== 'ongoing') {
      if (useEngineStore.getState().mvmPlaying) {
        useEngineStore.getState().setMvmPlaying(false);
      }
      return;
    }

    const hasChildren = (tree.getNode(currentNodeId)?.children.length ?? 0) > 0;
    const shouldTrigger = shouldAutoTriggerAi({
      hydrated,
      statusState,
      engineError,
      gameMode,
      humanSide,
      boardTurn,
      mvmPlaying,
      hasChildren,
      lastAction,
    });
    if (!shouldTrigger) return;

    const delay = gameMode === 'mvm' ? mvmDelayMs : 120;
    const timer = window.setTimeout(() => {
      const latestGame = useGameStore.getState();
      const latestEngine = useEngineStore.getState();
      if (latestEngine.isThinking) return;

      const latestHasChildren =
        (latestGame.tree.getNode(latestGame.currentNodeId)?.children.length ?? 0) > 0;
      if (
        !shouldAutoTriggerAi({
          hydrated: latestGame.hydrated,
          statusState: latestGame.status.state,
          engineError: latestEngine.engineError,
          gameMode: latestEngine.gameMode,
          humanSide: latestEngine.humanSide,
          boardTurn: latestGame.board.turn,
          mvmPlaying: latestEngine.mvmPlaying,
          hasChildren: latestHasChildren,
          lastAction: latestGame.lastAction,
        })
      ) {
        return;
      }

      void latestEngine.requestMachineMove();
    }, delay);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    hydrated,
    tree,
    currentNodeId,
    lastAction,
    boardTurn,
    statusState,
    gameMode,
    humanSide,
    mvmPlaying,
    mvmDelayMs,
    redEngineId,
    blackEngineId,
    engineError,
  ]);
}
