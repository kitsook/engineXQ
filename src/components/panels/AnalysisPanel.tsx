import { useState } from 'react';
import {
  Activity,
  AlertCircle,
  Eye,
  EyeOff,
  Lightbulb,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatPvMoves, formatRedScore } from '@/analysis/evalUtils';
import type { AnalysisSpeed } from '@/analysis/liveAnalyzer';
import { parseIccsMove, serializeFen } from '@/core/xiangqi';
import { useAnalysisStore } from '@/store/analysisStore';
import { clearEngineCache, confirmClearEngineCacheIfOffline } from '@/store/engineCacheActions';
import { isSideAi, shouldAutoTriggerAi, useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';
import { useUiStore } from '@/store/uiStore';

const ANALYSIS_SPEEDS: readonly AnalysisSpeed[] = ['fast', 'standard', 'deep', 'infinite'];

export function AnalysisPanel() {
  const { t } = useTranslation();

  const board = useGameStore((s) => s.board);
  const statusState = useGameStore((s) => s.status.state);
  const lastAction = useGameStore((s) => s.lastAction);
  const hydrated = useGameStore((s) => s.hydrated);
  const makeMove = useGameStore((s) => s.makeMove);

  const availableEngines = useEngineStore((s) => s.availableEngines);
  const gameMode = useEngineStore((s) => s.gameMode);
  const humanSide = useEngineStore((s) => s.humanSide);
  const mvmPlaying = useEngineStore((s) => s.mvmPlaying);
  const engineError = useEngineStore((s) => s.engineError);
  const isThinking = useEngineStore((s) => s.isThinking);
  const engineLastEval = useEngineStore((s) => s.lastEval);
  const notationFormat = useUiStore((s) => s.notationFormat);

  const enabled = useAnalysisStore((s) => s.enabled);
  const engineId = useAnalysisStore((s) => s.engineId);
  const analysisSpeed = useAnalysisStore((s) => s.analysisSpeed);
  const multiPV = useAnalysisStore((s) => s.multiPV);
  const showArrows = useAnalysisStore((s) => s.showArrows);
  const analyzing = useAnalysisStore((s) => s.analyzing);
  const reviewRunning = useAnalysisStore((s) => s.reviewRunning);
  const lines = useAnalysisStore((s) => s.lines);
  const linesFen = useAnalysisStore((s) => s.linesFen);
  const currentRedScore = useAnalysisStore((s) => s.currentRedScore);
  const hintLoading = useAnalysisStore((s) => s.hintLoading);
  const analysisError = useAnalysisStore((s) => s.analysisError);

  const toggleEnabled = useAnalysisStore((s) => s.toggleEnabled);
  const setEngineId = useAnalysisStore((s) => s.setEngineId);
  const setAnalysisSpeed = useAnalysisStore((s) => s.setAnalysisSpeed);
  const setMultiPV = useAnalysisStore((s) => s.setMultiPV);
  const toggleShowArrows = useAnalysisStore((s) => s.toggleShowArrows);
  const requestHint = useAnalysisStore((s) => s.requestHint);
  const fallbackToWukong = useAnalysisStore((s) => s.fallbackToWukong);
  const [clearingCache, setClearingCache] = useState(false);

  const errorEngineDesc = analysisError
    ? availableEngines.find((e) => e.id === analysisError.engineId)
    : undefined;
  const canClearCacheAndRetry = Boolean(
    analysisError &&
      analysisError.code !== 'ASSETS_MISSING' &&
      errorEngineDesc?.transport === 'worker-wasm',
  );

  const handleClearCacheAndRetry = async () => {
    if (!confirmClearEngineCacheIfOffline(t('engineSettings.clearCacheOfflineConfirm'))) {
      return;
    }
    const source = analysisError?.source;
    setClearingCache(true);
    try {
      await clearEngineCache();
      if (useGameStore.getState().status.state === 'ongoing') {
        if (source === 'hint') {
          void useAnalysisStore.getState().requestHint();
        } else {
          useAnalysisStore.getState().setEnabled(true);
        }
      }
    } finally {
      setClearingCache(false);
    }
  };

  const currentFen = serializeFen(board);
  const visibleLines = linesFen === currentFen ? lines : [];
  const topLine = visibleLines[0];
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
  const pauseAnalysisForGameAi = gameMode !== 'mvm' && (isThinking || aiAutoMovePending);
  const isPausedForAi =
    enabled && statusState === 'ongoing' && !reviewRunning && pauseAnalysisForGameAi;
  const displayScore = isPausedForAi
    ? (engineLastEval?.redScore ?? currentRedScore)
    : currentRedScore;
  const showTelemetrySpinner = analyzing || (isPausedForAi && isThinking);
  const canPlayMove =
    statusState === 'ongoing' && !isThinking && !isSideAi(gameMode, humanSide, board.turn);

  const handlePlayLineMove = (iccs: string) => {
    if (!canPlayMove) return;
    const move = parseIccsMove(board, iccs);
    if (move) {
      makeMove(move.from, move.to);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      {/* Live Analysis Toggle & Hint Button */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={toggleEnabled}
          className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-semibold transition ${
            enabled
              ? 'border-emerald-500/70 bg-emerald-600 text-white shadow-sm'
              : 'border-stone-700 bg-stone-800 text-stone-200 hover:bg-stone-700'
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          <span>{t(enabled ? 'analysis.stopLive' : 'analysis.startLive')}</span>
        </button>

        <button
          type="button"
          disabled={hintLoading || statusState !== 'ongoing' || isThinking || mvmPlaying}
          onClick={() => void requestHint()}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-amber-600/70 bg-amber-900/40 py-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-800/60 disabled:opacity-40"
        >
          {hintLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Lightbulb className="h-3.5 w-3.5 text-amber-300" />
          )}
          <span>{t('analysis.hint')}</span>
        </button>
      </div>

      {/* Engine, Multi-PV & Arrow Settings */}
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-1.5 text-xs">
        <select
          aria-label={t('engines.selectEngine')}
          value={engineId}
          onChange={(e) => setEngineId(e.target.value)}
          className="rounded-md border border-stone-700 bg-stone-900 px-2 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
        >
          {availableEngines.map((eng) => (
            <option key={eng.id} value={eng.id}>
              {eng.name}
            </option>
          ))}
        </select>

        <select
          aria-label={t('analysis.multiPv')}
          value={multiPV}
          onChange={(e) => setMultiPV(Number(e.target.value))}
          className="rounded-md border border-stone-700 bg-stone-900 px-2 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n} PV
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={toggleShowArrows}
          title={t('analysis.arrows')}
          className={`flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium transition ${
            showArrows
              ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
              : 'border-stone-700 bg-stone-900 text-stone-400'
          }`}
        >
          {showArrows ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Analysis & Hint Depth Level Selector (Fast / Standard / Deep / Continuous) */}
      <div className="grid grid-cols-4 gap-1 rounded-lg border border-stone-800 bg-stone-950/70 p-0.5 text-[11px]">
        {ANALYSIS_SPEEDS.map((sp) => (
          <button
            key={sp}
            type="button"
            onClick={() => setAnalysisSpeed(sp)}
            title={sp === 'infinite' ? t('review.speed.infiniteTitle') : undefined}
            className={`rounded-md py-1 font-medium transition ${
              analysisSpeed === sp
                ? 'bg-stone-700 text-amber-200 shadow-sm'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            {t(`review.speed.${sp}`)}
          </button>
        ))}
      </div>

      {/* Telemetry Header */}
      <div className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-950/60 px-2.5 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm font-bold text-amber-300">
            {formatRedScore(displayScore)}
          </span>
          {showTelemetrySpinner && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />}
        </div>
        <div className="font-mono text-[11px] text-stone-400">
          {topLine ? (
            <>
              d{topLine.depth}
              {topLine.nodes ? ` · ${topLine.nodes.toLocaleString()}n` : ''}
              {topLine.nps ? ` · ${Math.round(topLine.nps / 1000)}kn/s` : ''}
            </>
          ) : isPausedForAi ? (
            engineLastEval?.depth !== undefined ? (
              <>
                d{engineLastEval.depth}
                {engineLastEval.nodes ? ` · ${engineLastEval.nodes.toLocaleString()}n` : ''}
                {engineLastEval.nps ? ` · ${Math.round(engineLastEval.nps / 1000)}kn/s` : ''}
              </>
            ) : (
              t('analysis.pausedForAiShort')
            )
          ) : (
            t('analysis.idle')
          )}
        </div>
      </div>

      {/* Error Notice */}
      {analysisError && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-red-700/60 bg-red-950/50 p-2 text-xs text-red-200">
          <div className="flex items-start gap-1.5">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>
              {analysisError.code === 'ASSETS_MISSING'
                ? analysisError.engineId === 'fairy-stockfish-wasm'
                  ? t('engines.fairyStockfishAssetsMissing')
                  : analysisError.engineId === 'pikafish-wasm'
                    ? t('engines.pikafishAssetsMissing')
                    : analysisError.message
                : analysisError.message}
            </span>
          </div>
          {(canClearCacheAndRetry || analysisError.engineId !== 'wukong-js') && (
            <div className="flex flex-wrap items-center gap-1.5">
              {canClearCacheAndRetry && (
                <button
                  type="button"
                  disabled={clearingCache}
                  onClick={() => void handleClearCacheAndRetry()}
                  className="inline-flex items-center gap-1 rounded border border-sky-500/60 bg-sky-900/50 px-2 py-0.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-800/60 disabled:opacity-50"
                >
                  {clearingCache ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3 w-3" />
                  )}
                  <span>
                    {clearingCache ? t('engines.clearingCache') : t('engines.clearCacheAndRetry')}
                  </span>
                </button>
              )}
              {analysisError.engineId !== 'wukong-js' && (
                <button
                  type="button"
                  onClick={fallbackToWukong}
                  className="rounded border border-amber-500/60 bg-amber-700/50 px-2 py-0.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-600/60"
                >
                  {t('engines.switchToWukong')}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Multi-PV Candidate Lines */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto rounded-lg border border-stone-800 bg-stone-950/50 p-2">
        {visibleLines.length === 0 ? (
          <div
            data-testid={isPausedForAi ? 'analysis-paused-ai-notice' : undefined}
            className={`flex h-24 items-center justify-center px-2 text-center text-xs ${
              isPausedForAi ? 'text-stone-400' : 'text-stone-500'
            }`}
          >
            {isPausedForAi ? t('analysis.pausedForAi') : t('analysis.emptyPrompt')}
          </div>
        ) : (
          visibleLines.map((line) => {
            const formattedMoves = formatPvMoves(currentFen, line.pv, notationFormat, 6);
            const firstMoveIccs = line.pv[0];
            const scoreStr = formatRedScore(line.redScore);
            const favorsRed =
              line.redScore.type === 'mate'
                ? line.redScore.value > 0
                : line.redScore.value >= 0;

            return (
              <button
                key={`pv-${line.multipv}`}
                type="button"
                onClick={() => firstMoveIccs && handlePlayLineMove(firstMoveIccs)}
                className="flex w-full items-start gap-2 rounded-lg border border-stone-800 bg-stone-900/80 p-2 text-left transition hover:border-amber-600/60 hover:bg-stone-800/80"
                title={t('analysis.clickToPlay')}
              >
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-stone-800 font-mono text-[10px] font-bold text-stone-300">
                  {line.multipv}
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                    favorsRed
                      ? 'bg-red-900/70 text-red-100'
                      : 'bg-stone-800 text-stone-200'
                  }`}
                >
                  {scoreStr}
                </span>
                <span className="min-w-0 flex-1 break-words text-xs leading-relaxed text-stone-200">
                  {formattedMoves.join(' ')}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
