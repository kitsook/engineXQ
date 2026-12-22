import { useEffect } from 'react';
import { soundManager } from '@/core/audio/soundEffects';
import { shouldAutoTriggerAi, useEngineStore } from './engineStore';
import { useGameStore } from './gameStore';

const HVM_REPLY_DELAY_MS = 300;

/**
 * Orchestrates automatic AI turns for Human vs Machine (HvM) and Machine vs Machine (MvM).
 * - Cancels any in-flight AI search and pauses MvM playback when the position changes
 *   externally (e.g. history navigation, loading a saved game, or reset).
 * - In HvM, triggers AI replies strictly after an active human move, while waiting for
 *   explicit user action on loaded, navigated, or reset AI-turn positions.
 * - In MvM, plays continuously from the current node whenever `mvmPlaying` is active,
 *   including after stepping back into an existing move tree.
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

  // Keep the audio stream warm strictly while MvM auto-play is actively running,
  // releasing it to the short idle cooldown + auto-suspend when paused or ended.
  useEffect(() => {
    const activeMvm = gameMode === 'mvm' && mvmPlaying && statusState === 'ongoing';
    soundManager.setKeepWarm(activeMvm);
    return () => {
      soundManager.setKeepWarm(false);
    };
  }, [gameMode, mvmPlaying, statusState]);

  // Cancel any in-flight search (and pause MvM playback) when the position changes
  // externally via navigation, loading, or reset rather than an active move.
  useEffect(() => {
    const engine = useEngineStore.getState();
    const action = useGameStore.getState().lastAction;
    if (action !== 'move') {
      if (engine.lastEval !== null) {
        engine.clearLastEval();
      }
      if (engine.mvmPlaying) {
        engine.setMvmPlaying(false);
        return;
      }
    }
    if (engine.isThinking) {
      void engine.cancelSearch();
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

    const shouldTrigger = shouldAutoTriggerAi({
      hydrated,
      statusState,
      engineError,
      gameMode,
      humanSide,
      boardTurn,
      mvmPlaying,
      lastAction,
    });
    if (!shouldTrigger) return;

    const delay = gameMode === 'mvm' ? mvmDelayMs : HVM_REPLY_DELAY_MS;
    const timer = window.setTimeout(() => {
      const latestGame = useGameStore.getState();
      const latestEngine = useEngineStore.getState();
      if (latestEngine.isThinking) return;

      if (
        !shouldAutoTriggerAi({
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
