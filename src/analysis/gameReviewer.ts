import {
  generateLegalMoves,
  isInsufficientMaterial,
  parseFen,
  type MoveTree,
  type Side,
} from '@/core/xiangqi';
import {
  clampHashForEngine,
  engineRegistry,
  type EngineOptions,
  type XiangqiEngine,
} from '@/engines';
import {
  classifyMove,
  computeAccuracyPercent,
  normalizeScoreToRed,
  redScoreToWinProb,
  type MoveClassification,
  type NormalizedScore,
} from './evalUtils';

export type ReviewSpeed = 'fast' | 'standard' | 'deep';

export interface ReviewedPly {
  nodeId: string;
  ply: number;
  side: Side;
  playedIccs: string;
  bestMoveIccs: string;
  redScoreBefore: NormalizedScore;
  redScoreAfter: NormalizedScore;
  redWinProbAfter: number;
  deltaWp: number;
  classification: MoveClassification;
}

export type ClassificationCounts = Record<MoveClassification, number>;

export interface GameReviewReport {
  engineId: string;
  speed: ReviewSpeed;
  createdAt: number;
  /** True when the reviewed line diverges from the main line */
  isVariation: boolean;
  /** Ply number where this reviewed line first diverges from the main line (null for main line) */
  branchStartPly: number | null;
  /** Node ID of the first non-mainline move in this reviewed line (null for main line) */
  branchNodeId: string | null;
  /** Red win probability at root (ply 0) for graph origin */
  initialRedScore: NormalizedScore;
  initialRedWinProb: number;
  plies: ReviewedPly[];
  redAccuracy: number;
  blackAccuracy: number;
  redCounts: ClassificationCounts;
  blackCounts: ClassificationCounts;
}

const SPEED_PARAMS: Record<
  ReviewSpeed,
  { wukongDepth: number; wukongMs: number; uciDepth: number; uciMs: number }
> = {
  fast: { wukongDepth: 2, wukongMs: 220, uciDepth: 8, uciMs: 300 },
  standard: { wukongDepth: 3, wukongMs: 550, uciDepth: 11, uciMs: 800 },
  deep: { wukongDepth: 7, wukongMs: 2000, uciDepth: 22, uciMs: 2500 },
};

function emptyCounts(): ClassificationCounts {
  return { best: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
}

export interface ReviewProgress {
  current: number;
  total: number;
}

/**
 * Batch post-game reviewer: evaluates every ply along the active line passing through
 * `targetNodeId` (defaults to the tree's current node, which equals the main line when
 * on the main line or at root), computes ΔWP, classifies inaccuracies/mistakes/blunders,
 * annotates MoveTree nodes, and returns a structured GameReviewReport.
 */
export async function runGameReview(params: {
  tree: MoveTree;
  targetNodeId?: string;
  engineId: string;
  speed: ReviewSpeed;
  options?: EngineOptions;
  signal?: AbortSignal;
  onProgress?: (progress: ReviewProgress) => void;
}): Promise<GameReviewReport | null> {
  const { tree, targetNodeId, engineId, speed, options, signal, onProgress } = params;
  const line = tree.getActiveLine(targetNodeId ?? tree.getCurrentId());
  if (line.length <= 1) return null;

  const mainLineIds = new Set(tree.getMainLine().map((n) => n.id));
  const firstVariationNode = line.slice(1).find((n) => !mainLineIds.has(n.id));
  const isVariation = Boolean(firstVariationNode);
  const branchStartPly = firstVariationNode?.ply ?? null;
  const branchNodeId = firstVariationNode?.id ?? null;

  const isWukong = engineId === 'wukong-js';
  const cfg = SPEED_PARAMS[speed];
  const depth = isWukong ? cfg.wukongDepth : cfg.uciDepth;
  const movetimeMs = isWukong ? cfg.wukongMs : cfg.uciMs;

  const engine: XiangqiEngine = engineRegistry.create(engineId);
  const onAbort = () => {
    void engine.stop();
  };
  signal?.addEventListener('abort', onAbort);

  try {
    await engine.init();
    if (signal?.aborted) return null;

    if (options) {
      const caps = engine.descriptor.capabilities;
      const filtered: EngineOptions = {};
      if (caps.threads && options.threads !== undefined) filtered.threads = options.threads;
      if (caps.hash && options.hash !== undefined) {
        filtered.hash = clampHashForEngine(
          options.hash,
          engine.descriptor.id,
          engine.descriptor.transport,
        );
      }
      if (Object.keys(filtered).length > 0) {
        await engine.setOptions(filtered);
        if (signal?.aborted) return null;
      }
    }

    const totalPositions = line.length;
    const rootFen = line[0]!.fen;
    const evals: { redScore: NormalizedScore; bestMove: string }[] = [];

    for (let i = 0; i < totalPositions; i++) {
      if (signal?.aborted) return null;
      onProgress?.({ current: i, total: totalPositions });

      const node = line[i]!;
      const board = parseFen(node.fen);

      // Handle terminal checkmate/stalemate or insufficient material directly without
      // asking the engine (which returns `bestmove (none)` with no score).
      if (generateLegalMoves(board).length === 0) {
        evals.push({
          redScore: { type: 'mate', value: board.turn === 'red' ? -1 : 1 },
          bestMove: '',
        });
        continue;
      }
      if (isInsufficientMaterial(board)) {
        evals.push({
          redScore: { type: 'cp', value: 0 },
          bestMove: '',
        });
        continue;
      }

      const historyMoves =
        i > 0
          ? line
              .slice(1, i + 1)
              .map((n) => n.iccs)
              .filter(Boolean)
          : undefined;

      const res = await engine.search({
        fen: rootFen,
        moves: historyMoves && historyMoves.length > 0 ? historyMoves : undefined,
        depth,
        movetimeMs,
        multiPV: 1,
      });

      if (signal?.aborted) return null;

      const rawScore = res.info?.score ?? { type: 'cp' as const, value: 0 };
      const redScore = normalizeScoreToRed(rawScore, board.turn);
      evals.push({
        redScore,
        bestMove: res.bestMove || res.info?.pv?.[0] || '',
      });
    }

    onProgress?.({ current: totalPositions, total: totalPositions });

    const initialRedScore = evals[0]!.redScore;
    const initialRedWinProb = redScoreToWinProb(initialRedScore);

    const plies: ReviewedPly[] = [];
    const redDeltas: number[] = [];
    const blackDeltas: number[] = [];
    const redCounts = emptyCounts();
    const blackCounts = emptyCounts();

    for (let i = 1; i < line.length; i++) {
      const node = line[i]!;
      const side: Side = node.move?.piece.side ?? (i % 2 === 1 ? 'red' : 'black');
      const before = evals[i - 1]!;
      const after = evals[i]!;

      const wpBefore = redScoreToWinProb(before.redScore);
      const wpAfter = redScoreToWinProb(after.redScore);
      const isTop = before.bestMove !== '' && before.bestMove === node.iccs;

      const { classification, deltaWp } = classifyMove(wpBefore, wpAfter, side, isTop);

      if (side === 'red') {
        redDeltas.push(deltaWp);
        redCounts[classification] += 1;
      } else {
        blackDeltas.push(deltaWp);
        blackCounts[classification] += 1;
      }

      // Annotate MoveTree node so inline badges appear in MoveLogPanel
      tree.setEvaluation(node.id, {
        cp: after.redScore.type === 'cp' ? after.redScore.value : undefined,
        mate: after.redScore.type === 'mate' ? after.redScore.value : undefined,
        depth,
        bestMoveIccs: before.bestMove,
        classification,
      });

      plies.push({
        nodeId: node.id,
        ply: node.ply,
        side,
        playedIccs: node.iccs,
        bestMoveIccs: before.bestMove,
        redScoreBefore: before.redScore,
        redScoreAfter: after.redScore,
        redWinProbAfter: wpAfter,
        deltaWp,
        classification,
      });
    }

    return {
      engineId,
      speed,
      createdAt: Date.now(),
      isVariation,
      branchStartPly,
      branchNodeId,
      initialRedScore,
      initialRedWinProb,
      plies,
      redAccuracy: computeAccuracyPercent(redDeltas),
      blackAccuracy: computeAccuracyPercent(blackDeltas),
      redCounts,
      blackCounts,
    };
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await engine.dispose();
  }
}
