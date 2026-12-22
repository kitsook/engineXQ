import { ArrowUpDown, Loader2, Play, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { soundManager } from '@/core/audio/soundEffects';
import { useAnalysisStore } from '@/store/analysisStore';
import { isSideAi, shouldAutoTriggerAi, useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';
import { useUiStore } from '@/store/uiStore';

interface GameControlsProps {
  compact?: boolean;
}

export function GameControls({ compact = false }: GameControlsProps) {
  const { t } = useTranslation();
  const board = useGameStore((s) => s.board);
  const status = useGameStore((s) => s.status);
  const inCheckSide = useGameStore((s) => s.inCheckSide);
  const tree = useGameStore((s) => s.tree);
  const version = useGameStore((s) => s.version);
  const lastAction = useGameStore((s) => s.lastAction);
  const hydrated = useGameStore((s) => s.hydrated);
  const redo = useGameStore((s) => s.redo);
  const newGame = useGameStore((s) => s.newGame);
  const toggleFlipped = useUiStore((s) => s.toggleFlipped);

  const gameMode = useEngineStore((s) => s.gameMode);
  const humanSide = useEngineStore((s) => s.humanSide);
  const mvmPlaying = useEngineStore((s) => s.mvmPlaying);
  const engineError = useEngineStore((s) => s.engineError);
  const smartUndo = useEngineStore((s) => s.smartUndo);
  const cancelSearch = useEngineStore((s) => s.cancelSearch);
  const clearEngineError = useEngineStore((s) => s.clearEngineError);
  const setMvmPlaying = useEngineStore((s) => s.setMvmPlaying);
  const requestMachineMove = useEngineStore((s) => s.requestMachineMove);
  const isThinking = useEngineStore((s) => s.isThinking);
  const activeInfo = useEngineStore((s) => s.activeInfo);
  const initProgress = useEngineStore((s) => s.initProgress);

  void version;
  const currentNode = tree.getCurrentNode();
  const canUndo = currentNode.parentId !== null;
  const canRedo = currentNode.children.length > 0 && !isThinking;
  const hasAnyMoves = tree.getRoot().children.length > 0;

  const isLoadingEngine = Boolean(initProgress && initProgress.stage !== 'ready');
  const isWaitingForAiTrigger =
    hydrated &&
    gameMode === 'hvm' &&
    status.state === 'ongoing' &&
    !isThinking &&
    !isLoadingEngine &&
    !engineError &&
    isSideAi(gameMode, humanSide, board.turn) &&
    !shouldAutoTriggerAi({
      hydrated,
      statusState: status.state,
      engineError,
      gameMode,
      humanSide,
      boardTurn: board.turn,
      mvmPlaying,
      lastAction,
    });
  const nnuePct =
    isLoadingEngine &&
    initProgress?.stage === 'downloading-nnue' &&
    initProgress.totalBytes &&
    initProgress.loadedBytes !== undefined
      ? Math.min(100, Math.round((initProgress.loadedBytes / initProgress.totalBytes) * 100))
      : null;

  let statusText: string;
  let statusTone = 'bg-stone-800/90 text-stone-200 border-stone-700';
  let statusRight: string = t('status.plyCount', { count: currentNode.ply });
  let showSpinner = false;
  let spinnerClass = 'text-amber-400';

  if (isLoadingEngine) {
    showSpinner = true;
    spinnerClass = 'text-sky-400';
    statusTone = 'bg-sky-950/50 text-sky-200 border-sky-700/60';
    if (initProgress?.stage === 'downloading-nnue' && initProgress.totalBytes) {
      statusText = t('engines.downloadingNnue');
      statusRight = `${((initProgress.loadedBytes ?? 0) / 1048576).toFixed(1)} / ${(initProgress.totalBytes / 1048576).toFixed(1)} MB`;
    } else {
      statusText = t('engines.loadingEngine');
    }
  } else if (isThinking) {
    showSpinner = true;
    spinnerClass = 'text-amber-400';
    statusTone = 'bg-amber-950/45 text-amber-200 border-amber-700/60';
    statusText = t('engines.thinking');
    if (activeInfo?.depth !== undefined) {
      statusRight = `d${activeInfo.depth}${activeInfo.nodes ? ` · ${activeInfo.nodes.toLocaleString()}n` : ''}`;
    }
  } else if (status.state === 'checkmate') {
    statusText = t(status.winner === 'red' ? 'status.checkmateRed' : 'status.checkmateBlack');
    statusTone = 'bg-emerald-950/70 text-emerald-200 border-emerald-600/60';
  } else if (status.state === 'stalemate') {
    statusText = t(status.winner === 'red' ? 'status.stalemateRed' : 'status.stalemateBlack');
    statusTone = 'bg-emerald-950/70 text-emerald-200 border-emerald-600/60';
  } else if (status.state === 'draw') {
    const key =
      status.reason === 'sixty-move'
        ? 'status.drawSixtyMove'
        : status.reason === 'insufficient-material'
          ? 'status.drawInsufficient'
          : 'status.drawRepetition';
    statusText = t(key);
    statusTone = 'bg-amber-950/60 text-amber-200 border-amber-600/60';
  } else {
    statusText = t(board.turn === 'red' ? 'status.redTurn' : 'status.blackTurn');
    if (inCheckSide) {
      statusText = `${statusText} · ${t('status.check')}`;
      statusTone = 'bg-red-950/70 text-red-200 border-red-500/60';
    } else if (isWaitingForAiTrigger) {
      statusTone = 'bg-stone-800/90 text-stone-200 border-emerald-600/60';
    }
  }

  const handleNewGame = async () => {
    if (hasAnyMoves && typeof window !== 'undefined') {
      if (!window.confirm(t('actions.confirmNewGame'))) return;
    }
    setMvmPlaying(false);
    await cancelSearch();
    clearEngineError();
    useAnalysisStore.getState().clearReview();
    newGame();
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        className={`relative flex h-9 items-center justify-between gap-2 overflow-hidden rounded-lg border px-3 text-sm font-medium transition-colors duration-150 ${statusTone}`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {showSpinner && <Loader2 className={`h-3.5 w-3.5 shrink-0 animate-spin ${spinnerClass}`} />}
          <span className="truncate">{statusText}</span>
        </span>
        {isWaitingForAiTrigger ? (
          <button
            type="button"
            onClick={() => {
              soundManager.unlock();
              soundManager.warmUp(useUiStore.getState().soundEnabled);
              void requestMachineMove();
            }}
            title={t('engines.playAiMoveTitle')}
            className="flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-emerald-500"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>{t('engines.playAiMove')}</span>
          </button>
        ) : (
          <span className="shrink-0 font-mono text-xs tabular-nums opacity-80">{statusRight}</span>
        )}
        {nnuePct !== null && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-0.5 bg-sky-400/80 transition-[width] duration-150"
            style={{ width: `${nnuePct}%` }}
          />
        )}
      </div>

      <div className={`grid grid-cols-4 gap-2 ${compact ? 'text-xs' : 'text-sm'}`}>
        <button
          type="button"
          onClick={() => void smartUndo()}
          disabled={!canUndo}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-2 font-medium text-stone-100 transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Undo2 className="h-4 w-4 shrink-0" />
          <span className="truncate">{t('actions.undo')}</span>
        </button>

        <button
          type="button"
          onClick={() => redo()}
          disabled={!canRedo}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-2 font-medium text-stone-100 transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Redo2 className="h-4 w-4 shrink-0" />
          <span className="truncate">{t('actions.redo')}</span>
        </button>

        <button
          type="button"
          onClick={toggleFlipped}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-stone-700 bg-stone-800 px-2.5 py-2 font-medium text-stone-100 transition hover:bg-stone-700"
        >
          <ArrowUpDown className="h-4 w-4 shrink-0" />
          <span className="truncate">{t('actions.flipBoard')}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleNewGame()}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-700/70 bg-amber-900/50 px-2.5 py-2 font-medium text-amber-100 transition hover:bg-amber-800/60"
        >
          <RotateCcw className="h-4 w-4 shrink-0" />
          <span className="truncate">{t('actions.newGame')}</span>
        </button>
      </div>
    </div>
  );
}
