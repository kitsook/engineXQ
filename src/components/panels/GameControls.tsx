import { ArrowUpDown, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAnalysisStore } from '@/store/analysisStore';
import { useEngineStore } from '@/store/engineStore';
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
  const redo = useGameStore((s) => s.redo);
  const newGame = useGameStore((s) => s.newGame);
  const toggleFlipped = useUiStore((s) => s.toggleFlipped);

  const smartUndo = useEngineStore((s) => s.smartUndo);
  const cancelSearch = useEngineStore((s) => s.cancelSearch);
  const setMvmPlaying = useEngineStore((s) => s.setMvmPlaying);
  const isThinking = useEngineStore((s) => s.isThinking);

  void version;
  const currentNode = tree.getCurrentNode();
  const canUndo = currentNode.parentId !== null;
  const canRedo = currentNode.children.length > 0 && !isThinking;
  const hasAnyMoves = tree.getRoot().children.length > 0;

  let statusText: string;
  let statusTone = 'bg-stone-800/90 text-stone-200 border-stone-700';

  if (status.state === 'checkmate') {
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
    }
  }

  const handleNewGame = async () => {
    if (hasAnyMoves && typeof window !== 'undefined') {
      if (!window.confirm(t('actions.confirmNewGame'))) return;
    }
    setMvmPlaying(false);
    await cancelSearch();
    useAnalysisStore.getState().clearReview();
    newGame();
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm font-medium ${statusTone}`}
      >
        <span>{statusText}</span>
        <span className="text-xs opacity-75">
          {t('status.plyCount', { count: currentNode.ply })}
        </span>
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
