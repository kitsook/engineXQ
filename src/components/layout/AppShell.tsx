import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Cpu,
  Download,
  FolderOpen,
  LayoutGrid,
  Palette,
  ScrollText,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { NormalizedScore } from '@/analysis/evalUtils';
import { useLiveAnalysisController } from '@/analysis/useLiveAnalysisController';
import type { BoardArrow } from '@/components/board/BoardOverlays';
import { EvalBar } from '@/components/board/EvalBar';
import { XiangqiBoard } from '@/components/board/XiangqiBoard';
import { BoardEditor } from '@/components/editor/BoardEditor';
import { AnalysisPanel } from '@/components/panels/AnalysisPanel';
import { EngineModePanel } from '@/components/panels/EngineModePanel';
import { GameControls } from '@/components/panels/GameControls';
import { LibraryModal } from '@/components/panels/LibraryModal';
import { MoveLogPanel } from '@/components/panels/MoveLogPanel';
import { ReviewPanel } from '@/components/panels/ReviewPanel';
import { SavedGamesModal } from '@/components/panels/SavedGamesModal';
import { usePwaInstall } from '@/components/pwa/usePwaInstall';
import { EngineSettingsModal } from '@/components/settings/EngineSettingsModal';
import { ThemePicker } from '@/components/settings/ThemePicker';
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from '@/core/i18n';
import { fromIccsSquare, serializeFen, type Side } from '@/core/xiangqi';
import { buildMoveTreeFromLibraryItem } from '@/library/libraryLoader';
import type { LibraryItem } from '@/library/types';
import { useSessionAutoSave } from '@/storage/useSessionAutoSave';
import { useAnalysisStore } from '@/store/analysisStore';
import { isSideAi, shouldAutoTriggerAi, useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';
import { type PortraitTab, useUiStore } from '@/store/uiStore';
import { useGameEngineController } from '@/store/useGameEngineController';
import { BOARD_THEMES } from '@/themes/boardThemes';
import { PIECE_THEMES } from '@/themes/pieceThemes';
import { PlayerBar } from './PlayerBar';

function useIsLandscape(): boolean {
  const [isLandscape, setIsLandscape] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.innerWidth > window.innerHeight && window.innerWidth >= 720;
  });

  useEffect(() => {
    const update = () => {
      setIsLandscape(window.innerWidth > window.innerHeight && window.innerWidth >= 720);
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isLandscape;
}

const PV_ARROW_COLORS = ['#10b981', '#38bdf8', '#f59e0b', '#a78bfa', '#f472b6'];

export function AppShell() {
  const { t } = useTranslation();
  const isLandscape = useIsLandscape();
  useSessionAutoSave();
  useGameEngineController();
  useLiveAnalysisController();

  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [engineSettingsOpen, setEngineSettingsOpen] = useState(false);
  const [practiceItem, setPracticeItem] = useState<LibraryItem | null>(null);
  const { canInstall, promptInstall } = usePwaInstall();

  const tree = useGameStore((s) => s.tree);
  const treeVersion = useGameStore((s) => s.version);
  const board = useGameStore((s) => s.board);
  const currentNodeId = useGameStore((s) => s.currentNodeId);
  const lastAction = useGameStore((s) => s.lastAction);
  const hydrated = useGameStore((s) => s.hydrated);
  const status = useGameStore((s) => s.status);
  const inCheckSide = useGameStore((s) => s.inCheckSide);
  const lastMove = useGameStore((s) => s.lastMove);
  const selectedSquare = useGameStore((s) => s.selectedSquare);
  const legalMovesForSelected = useGameStore((s) => s.legalMovesForSelected);
  const selectSquare = useGameStore((s) => s.selectSquare);
  const makeMove = useGameStore((s) => s.makeMove);
  const goToStart = useGameStore((s) => s.goToStart);
  const goBack = useGameStore((s) => s.goBack);
  const goForward = useGameStore((s) => s.goForward);
  const goToEnd = useGameStore((s) => s.goToEnd);
  const newGame = useGameStore((s) => s.newGame);
  const loadTree = useGameStore((s) => s.loadTree);

  const gameMode = useEngineStore((s) => s.gameMode);
  const humanSide = useEngineStore((s) => s.humanSide);
  const redEngineId = useEngineStore((s) => s.redEngineId);
  const redDifficulty = useEngineStore((s) => s.redDifficulty);
  const blackEngineId = useEngineStore((s) => s.blackEngineId);
  const blackDifficulty = useEngineStore((s) => s.blackDifficulty);
  const availableEngines = useEngineStore((s) => s.availableEngines);
  const isThinking = useEngineStore((s) => s.isThinking);
  const thinkingSide = useEngineStore((s) => s.thinkingSide);
  const engineLastEval = useEngineStore((s) => s.lastEval);
  const mvmPlaying = useEngineStore((s) => s.mvmPlaying);
  const engineError = useEngineStore((s) => s.engineError);
  const bridgeConnected = useEngineStore((s) => s.bridgeConnected);
  const cancelSearch = useEngineStore((s) => s.cancelSearch);
  const clearEngineError = useEngineStore((s) => s.clearEngineError);
  const setMvmPlaying = useEngineStore((s) => s.setMvmPlaying);
  const setGameMode = useEngineStore((s) => s.setGameMode);
  const setHumanSide = useEngineStore((s) => s.setHumanSide);

  const analysisEnabled = useAnalysisStore((s) => s.enabled);
  const analysisLines = useAnalysisStore((s) => s.lines);
  const analysisLinesFen = useAnalysisStore((s) => s.linesFen);
  const showArrows = useAnalysisStore((s) => s.showArrows);
  const currentRedScore = useAnalysisStore((s) => s.currentRedScore);
  const hintMove = useAnalysisStore((s) => s.hintMove);
  const reviewReport = useAnalysisStore((s) => s.reviewReport);
  const showBestMoveArrow = useAnalysisStore((s) => s.showBestMoveArrow);
  const toggleAnalysisEnabled = useAnalysisStore((s) => s.toggleEnabled);
  const clearReview = useAnalysisStore((s) => s.clearReview);

  const language = useUiStore((s) => s.language);
  const boardThemeId = useUiStore((s) => s.boardThemeId);
  const pieceThemeId = useUiStore((s) => s.pieceThemeId);
  const notationFormat = useUiStore((s) => s.notationFormat);
  const flipped = useUiStore((s) => s.flipped);
  const soundEnabled = useUiStore((s) => s.soundEnabled);
  const showCoordinates = useUiStore((s) => s.showCoordinates);
  const activeTab = useUiStore((s) => s.activePortraitTab);
  const setLanguage = useUiStore((s) => s.setLanguage);
  const setFlipped = useUiStore((s) => s.setFlipped);
  const toggleSound = useUiStore((s) => s.toggleSound);
  const setActiveTab = useUiStore((s) => s.setActivePortraitTab);

  const boardTheme = BOARD_THEMES[boardThemeId];
  const pieceTheme = PIECE_THEMES[pieceThemeId];

  const handleStudyLibraryItem = (item: LibraryItem) => {
    setMvmPlaying(false);
    void cancelSearch();
    clearEngineError();
    clearReview();
    const tree = buildMoveTreeFromLibraryItem(item);
    loadTree(tree, {
      title: item.title || `${item.red || t('sides.red')} vs ${item.black || t('sides.black')}`,
      event: item.title || 'CCPD',
      red: item.red || t('sides.red'),
      black: item.black || t('sides.black'),
    });
    if (item.isCustomFen) {
      setFlipped(item.startTurn === 'black');
    } else {
      setFlipped(false);
    }
    setGameMode('hvh');
    setPracticeItem(null);
    setActiveTab('moves');
    setLibraryModalOpen(false);
  };

  const handlePlayAiLibraryItem = (item: LibraryItem) => {
    setMvmPlaying(false);
    void cancelSearch();
    clearEngineError();
    clearReview();
    newGame(item.initialFen, {
      title: item.title || `${item.red || t('sides.red')} vs ${item.black || t('sides.black')}`,
      event: item.title || 'CCPD',
      red: item.red || t('sides.red'),
      black: item.black || t('sides.black'),
    });
    setGameMode('hvm');
    setHumanSide(item.startTurn);
    setFlipped(item.startTurn === 'black');
    setPracticeItem(item);
    setLibraryModalOpen(false);
  };

  useEffect(() => {
    if (savedModalOpen || libraryModalOpen || editorOpen || engineSettingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goForward(0);
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToStart();
      } else if (e.key === 'End') {
        e.preventDefault();
        goToEnd();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editorOpen,
    engineSettingsOpen,
    goBack,
    goForward,
    goToEnd,
    goToStart,
    libraryModalOpen,
    savedModalOpen,
  ]);

  const topSide: Side = flipped ? 'red' : 'black';
  const bottomSide: Side = flipped ? 'black' : 'red';
  const winner =
    status.state === 'checkmate' || status.state === 'stalemate' ? status.winner : null;

  const boardInputDisabled = isThinking || isSideAi(gameMode, humanSide, board.turn);
  const currentFen = useMemo(() => serializeFen(board), [board]);
  const capturedBySide = useMemo(
    () => tree.getCapturedPieces(currentNodeId),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tree mutates in-place; treeVersion tracks updates
    [tree, currentNodeId, treeVersion],
  );
  const aiAutoMovePending = shouldAutoTriggerAi({
    hydrated,
    statusState: status.state,
    engineError,
    gameMode,
    humanSide,
    boardTurn: board.turn,
    mvmPlaying,
    lastAction,
  });
  const pauseAnalysisForGameAi = gameMode !== 'mvm' && (isThinking || aiAutoMovePending);

  // Compute board arrows (Hint > Live Multi-PV > Review Best Move comparison)
  const boardArrows = useMemo<BoardArrow[]>(() => {
    const arrows: BoardArrow[] = [];

    if (hintMove && hintMove.fen === currentFen) {
      arrows.push({
        from: hintMove.from,
        to: hintMove.to,
        color: '#10b981',
        opacity: 0.9,
      });
      return arrows;
    }

    if (
      analysisEnabled &&
      showArrows &&
      status.state === 'ongoing' &&
      !pauseAnalysisForGameAi &&
      analysisLinesFen === currentFen &&
      analysisLines.length > 0
    ) {
      const multiple = analysisLines.length > 1;
      for (let i = analysisLines.length - 1; i >= 0; i--) {
        const line = analysisLines[i]!;
        const first = line.pv[0];
        if (!first || first.length !== 4) continue;
        const from = fromIccsSquare(first.slice(0, 2));
        const to = fromIccsSquare(first.slice(2, 4));
        if (from === null || to === null) continue;
        arrows.push({
          from,
          to,
          color: PV_ARROW_COLORS[i % PV_ARROW_COLORS.length]!,
          opacity: i === 0 ? 0.88 : 0.54,
          label: multiple ? String(line.multipv) : undefined,
        });
      }
      return arrows;
    }

    if (activeTab === 'review' && reviewReport && showBestMoveArrow) {
      const reviewed = reviewReport.plies.find((p) => p.nodeId === currentNodeId);
      if (
        reviewed &&
        reviewed.bestMoveIccs &&
        reviewed.bestMoveIccs !== reviewed.playedIccs &&
        reviewed.bestMoveIccs.length === 4
      ) {
        const from = fromIccsSquare(reviewed.bestMoveIccs.slice(0, 2));
        const to = fromIccsSquare(reviewed.bestMoveIccs.slice(2, 4));
        if (from !== null && to !== null) {
          arrows.push({
            from,
            to,
            color: '#10b981',
            opacity: 0.85,
          });
        }
      }
    }

    return arrows;
  }, [
    activeTab,
    analysisEnabled,
    analysisLines,
    analysisLinesFen,
    currentFen,
    currentNodeId,
    hintMove,
    pauseAnalysisForGameAi,
    reviewReport,
    showArrows,
    showBestMoveArrow,
    status.state,
  ]);

  // Compute EvalBar score & visibility
  const reviewNodeScore: NormalizedScore | null = useMemo(() => {
    if (!reviewReport) return null;
    if (currentNodeId === 'root') return reviewReport.initialRedScore;
    return reviewReport.plies.find((p) => p.nodeId === currentNodeId)?.redScoreAfter ?? null;
  }, [currentNodeId, reviewReport]);

  const showReviewEvalBar = activeTab === 'review' && reviewNodeScore !== null;
  const hasCurrentHint = hintMove !== null && hintMove.fen === currentFen;
  const showEvalBar = analysisEnabled || showReviewEvalBar || hasCurrentHint;

  const evalBarScore: NormalizedScore | null = useMemo(() => {
    if (hasCurrentHint && hintMove) return hintMove.redScore;
    if (analysisEnabled) {
      if (pauseAnalysisForGameAi) {
        return engineLastEval?.redScore ?? currentRedScore;
      }
      return currentRedScore;
    }
    if (showReviewEvalBar) return reviewNodeScore;
    return null;
  }, [
    analysisEnabled,
    currentRedScore,
    engineLastEval,
    hasCurrentHint,
    hintMove,
    pauseAnalysisForGameAi,
    reviewNodeScore,
    showReviewEvalBar,
  ]);

  const getControllerBadge = (side: Side): string => {
    if (!isSideAi(gameMode, humanSide, side)) {
      return t('engines.human');
    }
    const engId = side === 'red' ? redEngineId : blackEngineId;
    const diff = side === 'red' ? redDifficulty : blackDifficulty;
    const name = availableEngines.find((e) => e.id === engId)?.name ?? engId;
    return `${name} · ${t(`difficulty.${diff}`)}`;
  };

  const boardElement = (
    <XiangqiBoard
      board={board}
      boardTheme={boardTheme}
      pieceTheme={pieceTheme}
      flipped={flipped}
      showCoordinates={showCoordinates}
      notationFormat={notationFormat}
      selectedSquare={selectedSquare}
      legalMovesForSelected={legalMovesForSelected}
      lastMove={lastMove}
      inCheckSide={inCheckSide}
      arrows={boardArrows}
      disabled={boardInputDisabled}
      onSelectSquare={selectSquare}
      onAttemptMove={makeMove}
    />
  );

  const tabs: { id: PortraitTab; labelKey: string; icon: React.ReactNode }[] = [
    { id: 'moves', labelKey: 'panels.moveLog', icon: <ScrollText className="h-3.5 w-3.5" /> },
    { id: 'analysis', labelKey: 'panels.analysis', icon: <Activity className="h-3.5 w-3.5" /> },
    { id: 'review', labelKey: 'panels.review', icon: <BarChart3 className="h-3.5 w-3.5" /> },
    { id: 'appearance', labelKey: 'panels.appearance', icon: <Palette className="h-3.5 w-3.5" /> },
  ];

  const tabSwitcher = (
    <div className="grid grid-cols-4 gap-1 rounded-lg border border-stone-800 bg-stone-950/80 p-1 text-[11px] font-medium">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => setActiveTab(tab.id)}
          className={`flex items-center justify-center gap-1 rounded-md py-1.5 transition ${
            activeTab === tab.id
              ? 'bg-stone-800 text-amber-200 shadow-sm'
              : 'text-stone-400 hover:text-stone-200'
          }`}
        >
          {tab.icon}
          <span className="truncate">{t(tab.labelKey)}</span>
        </button>
      ))}
    </div>
  );

  const activePanelContent =
    activeTab === 'moves' ? (
      <MoveLogPanel />
    ) : activeTab === 'analysis' ? (
      <AnalysisPanel />
    ) : activeTab === 'review' ? (
      <ReviewPanel />
    ) : (
      <ThemePicker />
    );

  return (
    <div
      className={`flex flex-col bg-stone-950 text-stone-100 ${
        isLandscape ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      }`}
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Top App Header */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-800/90 bg-stone-900/90 px-3 py-2 backdrop-blur sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span
            lang="en"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-500/50 bg-gradient-to-br from-red-700 to-red-900 text-sm font-bold text-amber-100 shadow"
          >
            帥
          </span>
          <div className="min-w-0 leading-tight">
            <h1 className="truncate text-sm font-bold tracking-tight text-stone-100 sm:text-base">
              {t('app.title')}
            </h1>
            <p className="hidden truncate text-[11px] text-stone-400 sm:block">
              {t('app.subtitle')} · {t(`modes.${gameMode}`)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Quick Live Analysis Toggle */}
          <button
            type="button"
            onClick={() => {
              toggleAnalysisEnabled();
              if (!analysisEnabled) setActiveTab('analysis');
            }}
            title={t(analysisEnabled ? 'analysis.stopLive' : 'analysis.startLive')}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition sm:px-2.5 ${
              analysisEnabled
                ? 'border-emerald-500/70 bg-emerald-900/50 text-emerald-100'
                : 'border-stone-700 bg-stone-900 text-stone-200 hover:bg-stone-800'
            }`}
          >
            <Activity className={`h-3.5 w-3.5 ${analysisEnabled ? 'text-emerald-300' : 'text-amber-400'}`} />
            <span className="hidden md:inline">{t('panels.analysis')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMvmPlaying(false);
              void cancelSearch();
              setEditorOpen(true);
            }}
            title={t('actions.setupBoard')}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-2 text-xs font-medium text-stone-200 transition hover:bg-stone-800 sm:px-2.5"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden sm:inline">{t('actions.setupBoard')}</span>
          </button>

          <button
            type="button"
            onClick={() => setLibraryModalOpen(true)}
            title={t('actions.library')}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-2 text-xs font-medium text-stone-200 transition hover:bg-stone-800 sm:px-2.5"
          >
            <BookOpen className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden sm:inline">{t('actions.library')}</span>
          </button>

          <button
            type="button"
            onClick={() => setSavedModalOpen(true)}
            title={t('actions.savedGames')}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-2 text-xs font-medium text-stone-200 transition hover:bg-stone-800 sm:px-2.5"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden sm:inline">{t('actions.savedGames')}</span>
          </button>

          <button
            type="button"
            onClick={() => setEngineSettingsOpen(true)}
            title={t('actions.engineSettings')}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition sm:px-2.5 ${
              bridgeConnected
                ? 'border-emerald-600/70 bg-emerald-950/50 text-emerald-100'
                : 'border-stone-700 bg-stone-900 text-stone-200 hover:bg-stone-800'
            }`}
          >
            <Cpu className={`h-3.5 w-3.5 ${bridgeConnected ? 'text-emerald-300' : 'text-amber-400'}`} />
            <span className="hidden lg:inline">{t('actions.engineSettings')}</span>
          </button>

          {canInstall && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              title={t('pwa.installApp')}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-amber-500/70 bg-amber-600/25 px-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-600/40 sm:px-2.5"
            >
              <Download className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden lg:inline">{t('pwa.installApp')}</span>
            </button>
          )}

          {/* Trilingual Language Dropdown */}
          <select
            aria-label="Language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
            className="h-8 min-w-8 cursor-pointer appearance-none rounded-lg border border-stone-700 bg-stone-900 px-2 text-center text-xs font-semibold text-stone-200 transition hover:bg-stone-800 hover:text-stone-100 focus:border-amber-500 focus:outline-none"
          >
            {SUPPORTED_LANGUAGES.map((lang: SupportedLanguage) => (
              <option key={lang} value={lang} className="bg-stone-900 text-stone-100">
                {lang === 'zh-TW' ? '繁' : lang === 'zh-CN' ? '简' : 'EN'}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={toggleSound}
            title={t(soundEnabled ? 'actions.soundOn' : 'actions.soundOff')}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-stone-700 bg-stone-900 text-stone-300 transition hover:bg-stone-800 hover:text-stone-100"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Library Practice Banner (when playing a Library position vs AI without spoilers) */}
      {practiceItem && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-emerald-700/50 bg-emerald-950/50 px-3 py-1.5 text-xs text-emerald-100 sm:px-4">
          <span className="truncate">
            {t('library.practiceBanner', {
              title:
                practiceItem.title ||
                `${practiceItem.red || t('sides.red')} vs ${practiceItem.black || t('sides.black')}`,
            })}
          </span>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => handleStudyLibraryItem(practiceItem)}
              className="rounded border border-emerald-500/60 bg-emerald-700/50 px-2 py-0.5 font-semibold hover:bg-emerald-600/60"
            >
              {t('library.loadSolution', { plies: practiceItem.plyCount })}
            </button>
            <button
              type="button"
              onClick={() => setPracticeItem(null)}
              aria-label={t('actions.dismiss')}
              className="rounded p-0.5 text-emerald-200/80 hover:bg-emerald-900/60 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Responsive Content: Horizontal (Landscape) vs Vertical (Portrait) */}
      {isLandscape ? (
        <main className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1 items-center justify-center gap-5 px-4 py-3">
          {/* Board Stage + Vertical EvalBar (anchored in reserved left gutter so board never resizes or shifts) */}
          <section className="flex h-full min-h-0 flex-1 items-center justify-center pl-10">
            <div
              className="flex h-full min-h-0 flex-col items-center justify-center gap-2"
              style={{ width: 'min(100%, calc((100dvh - 154px) * 0.8968))' }}
            >
              <PlayerBar
                side={topSide}
                isActiveTurn={status.state === 'ongoing' && board.turn === topSide}
                isInCheck={inCheckSide === topSide}
                isWinner={winner === topSide}
                controllerBadge={getControllerBadge(topSide)}
                isThinking={isThinking && thinkingSide === topSide}
                capturedPieces={capturedBySide[topSide]}
                pieceTheme={pieceTheme}
              />
              <div className="relative w-full">
                {showEvalBar && (
                  <div className="absolute top-0 bottom-0 right-full mr-2.5 flex items-center">
                    <EvalBar score={evalBarScore} orientation="vertical" flipped={flipped} />
                  </div>
                )}
                {boardElement}
              </div>
              <PlayerBar
                side={bottomSide}
                isActiveTurn={status.state === 'ongoing' && board.turn === bottomSide}
                isInCheck={inCheckSide === bottomSide}
                isWinner={winner === bottomSide}
                moveCount={board.fullMoveNumber}
                controllerBadge={getControllerBadge(bottomSide)}
                isThinking={isThinking && thinkingSide === bottomSide}
                capturedPieces={capturedBySide[bottomSide]}
                pieceTheme={pieceTheme}
              />
            </div>
          </section>

          {/* Right Side Panel */}
          <aside className="flex h-full min-h-0 w-[370px] shrink-0 flex-col gap-2.5 rounded-xl border border-stone-800 bg-stone-900/75 p-3 lg:w-[410px]">
            <EngineModePanel />
            <GameControls />
            {tabSwitcher}
            <div className="min-h-0 flex-1">{activePanelContent}</div>
          </aside>
        </main>
      ) : (
        <main className="mx-auto flex w-full max-w-[540px] flex-1 flex-col gap-2.5 px-2.5 py-2.5">
          {/* Vertical Board Stage + Horizontal EvalBar */}
          <section className="mx-auto flex w-full flex-col items-center gap-1.5">
            <div
              className="flex w-full flex-col gap-1.5"
              style={{ maxWidth: 'min(100%, calc(64dvh * 0.8968))' }}
            >
              <PlayerBar
                side={topSide}
                isActiveTurn={status.state === 'ongoing' && board.turn === topSide}
                isInCheck={inCheckSide === topSide}
                isWinner={winner === topSide}
                controllerBadge={getControllerBadge(topSide)}
                isThinking={isThinking && thinkingSide === topSide}
                capturedPieces={capturedBySide[topSide]}
                pieceTheme={pieceTheme}
              />
              {showEvalBar && (
                <EvalBar score={evalBarScore} orientation="horizontal" flipped={flipped} />
              )}
              <div className="w-full">{boardElement}</div>
              <PlayerBar
                side={bottomSide}
                isActiveTurn={status.state === 'ongoing' && board.turn === bottomSide}
                isInCheck={inCheckSide === bottomSide}
                isWinner={winner === bottomSide}
                moveCount={board.fullMoveNumber}
                controllerBadge={getControllerBadge(bottomSide)}
                isThinking={isThinking && thinkingSide === bottomSide}
                capturedPieces={capturedBySide[bottomSide]}
                pieceTheme={pieceTheme}
              />
            </div>
          </section>

          {/* Mode & Controls */}
          <section className="flex flex-col gap-2 rounded-xl border border-stone-800 bg-stone-900/75 p-2.5">
            <EngineModePanel />
            <GameControls compact />
          </section>

          {/* Lower Tabbed Panel (Move Log | Analysis | Review | Themes) */}
          <section className="flex min-h-[270px] flex-1 flex-col gap-2.5 rounded-xl border border-stone-800 bg-stone-900/75 p-2.5">
            {tabSwitcher}
            <div className="min-h-0 flex-1">{activePanelContent}</div>
          </section>
        </main>
      )}

      {/* Built-in Xiangqi Library Modal */}
      <LibraryModal
        open={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
        onStudyItem={handleStudyLibraryItem}
        onPlayAiItem={handlePlayAiLibraryItem}
      />

      {/* Saved Games / PGN / FEN Modal */}
      <SavedGamesModal open={savedModalOpen} onClose={() => setSavedModalOpen(false)} />

      {/* Engine Settings & Native Bridge Modal */}
      <EngineSettingsModal
        open={engineSettingsOpen}
        onClose={() => setEngineSettingsOpen(false)}
      />

      {/* Custom Board Editor */}
      {editorOpen && (
        <BoardEditor
          initialFen={serializeFen(board)}
          onStartFromFen={(fen) => {
            setMvmPlaying(false);
            void cancelSearch();
            clearEngineError();
            clearReview();
            newGame(fen);
            setEditorOpen(false);
          }}
          onClose={() => setEditorOpen(false)}
        />
      )}
    </div>
  );
}
