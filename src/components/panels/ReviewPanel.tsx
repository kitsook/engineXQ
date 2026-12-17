import {
  AlertCircle,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Play,
  Square,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  classificationSymbol,
  formatPvMoves,
  formatRedScore,
  type MoveClassification,
} from '@/analysis/evalUtils';
import type { ReviewSpeed, ReviewedPly } from '@/analysis/gameReviewer';
import { useAnalysisStore } from '@/store/analysisStore';
import { useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';
import { useUiStore } from '@/store/uiStore';

const CLASS_COLORS: Record<MoveClassification, string> = {
  best: '#10b981',
  good: '#38bdf8',
  inaccuracy: '#eab308',
  mistake: '#f97316',
  blunder: '#ef4444',
};

const SPEEDS: readonly ReviewSpeed[] = ['fast', 'standard', 'deep'];

export function ReviewPanel() {
  const { t } = useTranslation();

  const tree = useGameStore((s) => s.tree);
  const version = useGameStore((s) => s.version);
  const currentNodeId = useGameStore((s) => s.currentNodeId);
  const goToNode = useGameStore((s) => s.goToNode);
  const notationFormat = useUiStore((s) => s.notationFormat);

  const availableEngines = useEngineStore((s) => s.availableEngines);
  const engineId = useAnalysisStore((s) => s.engineId);
  const setEngineId = useAnalysisStore((s) => s.setEngineId);
  const analysisError = useAnalysisStore((s) => s.analysisError);
  const fallbackToWukong = useAnalysisStore((s) => s.fallbackToWukong);

  const reviewSpeed = useAnalysisStore((s) => s.reviewSpeed);
  const reviewRunning = useAnalysisStore((s) => s.reviewRunning);
  const reviewProgress = useAnalysisStore((s) => s.reviewProgress);
  const reviewReport = useAnalysisStore((s) => s.reviewReport);
  const showBestMoveArrow = useAnalysisStore((s) => s.showBestMoveArrow);

  const setReviewSpeed = useAnalysisStore((s) => s.setReviewSpeed);
  const startGameReview = useAnalysisStore((s) => s.startGameReview);
  const cancelGameReview = useAnalysisStore((s) => s.cancelGameReview);
  const toggleShowBestMoveArrow = useAnalysisStore((s) => s.toggleShowBestMoveArrow);

  void version;
  const mainLineLen = tree.getMainLine().length;
  const canReview = mainLineLen > 1;

  const currentReviewedPly: ReviewedPly | undefined = reviewReport?.plies.find(
    (p) => p.nodeId === currentNodeId,
  );

  const notablePlies =
    reviewReport?.plies.filter(
      (p) =>
        p.classification === 'inaccuracy' ||
        p.classification === 'mistake' ||
        p.classification === 'blunder',
    ) ?? [];

  const jumpToError = (dir: 'prev' | 'next') => {
    if (notablePlies.length === 0) return;
    const currPly = tree.getCurrentNode().ply;
    if (dir === 'next') {
      const target = notablePlies.find((p) => p.ply > currPly) ?? notablePlies[0]!;
      goToNode(target.nodeId);
    } else {
      const reversed = [...notablePlies].reverse();
      const target = reversed.find((p) => p.ply < currPly) ?? reversed[0]!;
      goToNode(target.nodeId);
    }
  };

  // Format played vs best move for the currently selected ply
  let bestMoveLabel = '';
  let playedMoveLabel = '';
  if (currentReviewedPly) {
    const node = tree.getNode(currentReviewedPly.nodeId);
    const parent = node?.parentId ? tree.getNode(node.parentId) : undefined;
    if (node && parent) {
      playedMoveLabel = tree.getMoveLabel(node, notationFormat);
      if (currentReviewedPly.bestMoveIccs) {
        bestMoveLabel =
          formatPvMoves(parent.fen, [currentReviewedPly.bestMoveIccs], notationFormat, 1)[0] ??
          currentReviewedPly.bestMoveIccs;
      }
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
      {/* Engine & Speed Selector Row */}
      <div className="flex items-center gap-1.5">
        <select
          aria-label={t('engines.selectEngine')}
          disabled={reviewRunning}
          value={engineId}
          onChange={(e) => setEngineId(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-stone-700 bg-stone-900 px-2 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none disabled:opacity-50"
        >
          {availableEngines.map((eng) => (
            <option key={eng.id} value={eng.id}>
              {eng.name}
            </option>
          ))}
        </select>

        <div className="inline-flex shrink-0 rounded-lg border border-stone-700 bg-stone-950/70 p-0.5 text-[11px]">
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              disabled={reviewRunning}
              onClick={() => setReviewSpeed(sp)}
              className={`rounded-md px-2 py-1 font-medium transition ${
                reviewSpeed === sp
                  ? 'bg-stone-700 text-amber-200'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {t(`review.speed.${sp}`)}
            </button>
          ))}
        </div>
      </div>

      {/* Start / Cancel Review Button */}
      {reviewRunning ? (
        <button
          type="button"
          onClick={cancelGameReview}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-red-700 py-2 text-xs font-semibold text-white transition hover:bg-red-600"
        >
          <Square className="h-3 w-3" />
          <span>{t('review.cancel')}</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={!canReview}
          onClick={() => void startGameReview()}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 py-2 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-40"
        >
          <Play className="h-3.5 w-3.5" />
          <span>{t('review.analyzeGame')}</span>
        </button>
      )}

      {/* Engine Error Helper */}
      {analysisError && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-red-700/60 bg-red-950/50 p-2.5 text-xs text-red-200">
          <div className="flex items-start gap-1.5">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>
              {analysisError.code === 'ASSETS_MISSING'
                ? t('engines.pikafishAssetsMissing')
                : analysisError.message}
            </span>
          </div>
          {analysisError.engineId !== 'wukong-js' && (
            <button
              type="button"
              onClick={fallbackToWukong}
              className="self-start rounded-md border border-amber-500/60 bg-amber-700/50 px-2.5 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-600/60"
            >
              {t('engines.switchToWukong')}
            </button>
          )}
        </div>
      )}

      {/* Progress Bar */}
      {reviewRunning && reviewProgress && (
        <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-2 text-xs">
          <div className="mb-1 flex items-center justify-between text-stone-300">
            <span className="flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              {t('review.analyzing')}
            </span>
            <span className="font-mono text-[11px]">
              {reviewProgress.current} / {reviewProgress.total}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-800">
            <div
              className="h-full bg-amber-500 transition-all duration-200"
              style={{
                width: `${Math.round((reviewProgress.current / Math.max(1, reviewProgress.total)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {!reviewReport && !reviewRunning && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-stone-800 p-6 text-center text-xs text-stone-500">
          <BarChart3 className="h-7 w-7 text-stone-600" />
          <p>{canReview ? t('review.emptyPrompt') : t('review.needMoves')}</p>
        </div>
      )}

      {reviewReport && (
        <>
          {/* Interactive SVG Evaluation Graph */}
          <div className="rounded-lg border border-stone-800 bg-stone-950/70 p-2">
            <div className="mb-1 flex items-center justify-between text-[11px] text-stone-400">
              <span>{t('review.evalGraph')}</span>
              <span>{t('review.clickToJump')}</span>
            </div>
            <EvalGraph
              initialWp={reviewReport.initialRedWinProb}
              plies={reviewReport.plies}
              activeNodeId={currentNodeId}
              onSelectNode={goToNode}
            />
          </div>

          {/* Accuracy Cards */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg border border-red-900/50 bg-red-950/25 p-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-red-200">{t('sides.red')}</span>
                <span className="font-mono text-base font-bold text-amber-200">
                  {reviewReport.redAccuracy.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                <span className="text-yellow-400">?! {reviewReport.redCounts.inaccuracy}</span>
                <span className="text-orange-400">? {reviewReport.redCounts.mistake}</span>
                <span className="text-red-400">?? {reviewReport.redCounts.blunder}</span>
              </div>
            </div>

            <div className="rounded-lg border border-stone-700/70 bg-stone-900/70 p-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-stone-200">{t('sides.black')}</span>
                <span className="font-mono text-base font-bold text-amber-200">
                  {reviewReport.blackAccuracy.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                <span className="text-yellow-400">?! {reviewReport.blackCounts.inaccuracy}</span>
                <span className="text-orange-400">? {reviewReport.blackCounts.mistake}</span>
                <span className="text-red-400">?? {reviewReport.blackCounts.blunder}</span>
              </div>
            </div>
          </div>

          {/* Error Jump & Best Move Toggle */}
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              disabled={notablePlies.length === 0}
              onClick={() => jumpToError('prev')}
              className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-800 py-1.5 font-medium text-stone-200 hover:bg-stone-700 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>{t('review.prevMistake')}</span>
            </button>
            <button
              type="button"
              disabled={notablePlies.length === 0}
              onClick={() => jumpToError('next')}
              className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-800 py-1.5 font-medium text-stone-200 hover:bg-stone-700 disabled:opacity-40"
            >
              <span>{t('review.nextMistake')}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={toggleShowBestMoveArrow}
              title={t('review.showBestArrow')}
              className={`rounded-lg border px-2.5 py-1.5 transition ${
                showBestMoveArrow
                  ? 'border-emerald-600/70 bg-emerald-950/50 text-emerald-200'
                  : 'border-stone-700 bg-stone-900 text-stone-400'
              }`}
            >
              {showBestMoveArrow ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Selected Move Detail */}
          {currentReviewedPly && (
            <div className="rounded-lg border border-stone-800 bg-stone-900/80 p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-stone-100">
                  #{currentReviewedPly.ply} {playedMoveLabel}{' '}
                  <span
                    className="ml-1 font-mono font-bold"
                    style={{ color: CLASS_COLORS[currentReviewedPly.classification] }}
                  >
                    {classificationSymbol(currentReviewedPly.classification)}{' '}
                    {t(`review.class.${currentReviewedPly.classification}`)}
                  </span>
                </span>
                <span className="font-mono text-stone-300">
                  {formatRedScore(currentReviewedPly.redScoreAfter)}
                </span>
              </div>
              {bestMoveLabel &&
                currentReviewedPly.bestMoveIccs !== currentReviewedPly.playedIccs && (
                  <p className="mt-1 text-[11px] text-emerald-300">
                    {t('review.bestWas', { move: bestMoveLabel })}
                  </p>
                )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EvalGraph({
  initialWp,
  plies,
  activeNodeId,
  onSelectNode,
}: {
  initialWp: number;
  plies: ReviewedPly[];
  activeNodeId: string;
  onSelectNode: (nodeId: string) => void;
}) {
  const width = 320;
  const height = 84;
  const padX = 6;
  const padY = 6;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const totalPoints = plies.length + 1;

  const xAt = (idx: number) =>
    totalPoints <= 1 ? padX : padX + (idx / (totalPoints - 1)) * plotW;
  const yAt = (wp: number) => padY + (1 - wp) * plotH;

  const coords = [
    { x: xAt(0), y: yAt(initialWp), nodeId: 'root', ply: null as ReviewedPly | null },
    ...plies.map((p, i) => ({
      x: xAt(i + 1),
      y: yAt(p.redWinProbAfter),
      nodeId: p.nodeId,
      ply: p,
    })),
  ];

  const midY = padY + plotH / 2;
  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${midY} L ${coords[0]!.x.toFixed(1)} ${midY} Z`;

  const activePoint = coords.find((c) => c.nodeId === activeNodeId);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="block h-20 w-full cursor-pointer">
      {/* Background halves */}
      <rect x={padX} y={padY} width={plotW} height={plotH / 2} fill="rgba(185, 28, 28, 0.14)" />
      <rect
        x={padX}
        y={midY}
        width={plotW}
        height={plotH / 2}
        fill="rgba(28, 25, 23, 0.45)"
      />

      {/* Midline */}
      <line
        x1={padX}
        y1={midY}
        x2={padX + plotW}
        y2={midY}
        stroke="rgba(168, 162, 158, 0.35)"
        strokeDasharray="3 3"
      />

      {/* Area & Line */}
      <path d={areaPath} fill="rgba(245, 158, 11, 0.22)" />
      <path d={linePath} fill="none" stroke="#fbbf24" strokeWidth={1.8} />

      {/* Active cursor */}
      {activePoint && (
        <line
          x1={activePoint.x}
          y1={padY}
          x2={activePoint.x}
          y2={padY + plotH}
          stroke="#38bdf8"
          strokeWidth={1.5}
        />
      )}

      {/* Clickable hit markers & blunder dots */}
      {coords.map((pt) => {
        const cls = pt.ply?.classification;
        const showDot =
          pt.nodeId === activeNodeId ||
          cls === 'inaccuracy' ||
          cls === 'mistake' ||
          cls === 'blunder';
        const dotColor =
          pt.nodeId === activeNodeId
            ? '#38bdf8'
            : cls
              ? CLASS_COLORS[cls]
              : '#fbbf24';

        return (
          <g key={pt.nodeId} onClick={() => onSelectNode(pt.nodeId)}>
            <rect
              x={pt.x - Math.max(4, plotW / totalPoints / 2)}
              y={padY}
              width={Math.max(8, plotW / totalPoints)}
              height={plotH}
              fill="transparent"
            />
            {showDot && (
              <circle
                cx={pt.x}
                cy={pt.y}
                r={pt.nodeId === activeNodeId ? 4 : 3}
                fill={dotColor}
                stroke="#0c0a09"
                strokeWidth={1}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
