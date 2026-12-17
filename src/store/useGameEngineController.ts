import { useEffect } from 'react';
import { isSideAi, useEngineStore } from './engineStore';
import { useGameStore } from './gameStore';

/**
 * Orchestrates automatic AI turns for Human vs Machine (HvM) and Machine vs Machine (MvM).
 * Only triggers when the cursor sits at a leaf node (children.length === 0) so users can
 * freely scrub back through history without triggering unwanted AI moves.
 */
export function useGameEngineController(): void {
  const version = useGameStore((s) => s.version);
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

  useEffect(() => {
    if (!hydrated) return;
    if (statusState !== 'ongoing') {
      if (useEngineStore.getState().mvmPlaying) {
        useEngineStore.getState().setMvmPlaying(false);
      }
      return;
    }
    if (engineError) return;

    const currentNode = useGameStore.getState().tree.getCurrentNode();
    // Do not auto-play while browsing past history nodes that already have continuations
    if (currentNode.children.length > 0) return;

    const aiTurn = isSideAi(gameMode, humanSide, boardTurn);
    if (!aiTurn) return;

    if (gameMode === 'mvm' && !mvmPlaying) return;

    const delay = gameMode === 'mvm' ? mvmDelayMs : 120;
    const timer = window.setTimeout(() => {
      void useEngineStore.getState().requestMachineMove();
    }, delay);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    hydrated,
    version,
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
