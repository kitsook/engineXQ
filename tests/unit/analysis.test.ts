import { describe, expect, it } from 'vitest';
import {
  classifyMove,
  computeAccuracyPercent,
  formatPvMoves,
  formatRedScore,
  normalizeScoreToRed,
  redScoreToWinProb,
} from '@/analysis/evalUtils';
import { runGameReview } from '@/analysis/gameReviewer';
import { LiveAnalyzer } from '@/analysis/liveAnalyzer';
import { INITIAL_FEN, MoveTree, fromIccsSquare, parseIccsMove, serializeFen } from '@/core/xiangqi';
import { ANALYSIS_PREFS_KEY, loadAnalysisPrefs, useAnalysisStore } from '@/store/analysisStore';
import { useEngineStore } from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';

describe('Evaluation Math & Move Classification', () => {
  it('normalizes side-to-move engine scores to Red perspective', () => {
    expect(normalizeScoreToRed({ type: 'cp', value: 150 }, 'red')).toEqual({
      type: 'cp',
      value: 150,
    });
    expect(normalizeScoreToRed({ type: 'cp', value: 150 }, 'black')).toEqual({
      type: 'cp',
      value: -150,
    });
    expect(normalizeScoreToRed({ type: 'mate', value: 3 }, 'black')).toEqual({
      type: 'mate',
      value: -3,
    });
  });

  it('maps Red scores to win probabilities symmetrically and formats labels cleanly', () => {
    expect(redScoreToWinProb({ type: 'cp', value: 0 })).toBeCloseTo(0.5, 4);
    const plus = redScoreToWinProb({ type: 'cp', value: 400 });
    const minus = redScoreToWinProb({ type: 'cp', value: -400 });
    expect(plus).toBeGreaterThan(0.7);
    expect(plus + minus).toBeCloseTo(1.0, 6);

    expect(formatRedScore({ type: 'cp', value: 145 })).toBe('+1.4');
    expect(formatRedScore({ type: 'cp', value: -230 })).toBe('-2.3');
    expect(formatRedScore({ type: 'mate', value: 2 })).toBe('+M2');
    expect(formatRedScore({ type: 'mate', value: -4 })).toBe('-M4');
  });

  it('classifies best, good, inaccuracy, mistake, and blunder accurately for both sides', () => {
    expect(classifyMove(0.55, 0.545, 'red', false).classification).toBe('best');
    expect(classifyMove(0.55, 0.52, 'red', false).classification).toBe('good');
    expect(classifyMove(0.55, 0.48, 'red', false).classification).toBe('inaccuracy');
    expect(classifyMove(0.55, 0.4, 'red', false).classification).toBe('mistake');
    expect(classifyMove(0.55, 0.25, 'red', false).classification).toBe('blunder');

    // Top engine choice always counts as best
    expect(classifyMove(0.55, 0.45, 'red', true).classification).toBe('best');

    // Black mover: Red WP rising from 0.45 to 0.75 is a 0.30 loss for Black -> blunder
    expect(classifyMove(0.45, 0.75, 'black', false).classification).toBe('blunder');
  });

  it('computes bounded 0..100 accuracy scores', () => {
    expect(computeAccuracyPercent([0, 0, 0])).toBe(100);
    const good = computeAccuracyPercent([0.01, 0.02, 0.01]);
    const rough = computeAccuracyPercent([0.15, 0.25, 0.2]);
    expect(good).toBeGreaterThan(rough);
    expect(rough).toBeGreaterThanOrEqual(0);
    expect(good).toBeLessThanOrEqual(100);
  });

  it('formats PV move sequences in Traditional Chinese, Simplified Chinese, and ICCS', () => {
    const pv = ['h2e2', 'h9g7', 'h0g2'];
    expect(formatPvMoves(INITIAL_FEN, pv, 'traditional')).toEqual([
      '炮二平五',
      '馬8進7',
      '傌二進三',
    ]);
    expect(formatPvMoves(INITIAL_FEN, pv, 'simplified')).toEqual([
      '炮二平五',
      '马8进7',
      '马二进三',
    ]);
    expect(formatPvMoves(INITIAL_FEN, pv, 'iccs')).toEqual(pv);
  });
});

describe('LiveAnalyzer & Batch Post-Game Blunder Reviewer', () => {
  it('runs Multi-PV live analysis and computes a valid hint', async () => {
    const analyzer = new LiveAnalyzer();
    const lines = await analyzer.analyze(
      { fen: INITIAL_FEN, engineId: 'wukong-js', multiPV: 3, depth: 2, movetimeMs: 600 },
      { onLines: () => undefined },
    );

    expect(lines.length).toBe(3);
    expect(lines[0]!.multipv).toBe(1);
    expect(lines[0]!.pv.length).toBeGreaterThan(0);

    const hint = await analyzer.computeHint(INITIAL_FEN, 'wukong-js');
    expect(hint).not.toBeNull();
    expect(hint!.iccs).toMatch(/^[a-i][0-9][a-i][0-9]$/);
    await analyzer.dispose();
  });

  it('reviews a multi-move game, annotates MoveTree nodes, and detects blunders', async () => {
    // Construct a short game where Red can capture a hanging Black Chariot on e5!
    const startFen = '5k3/9/9/9/4r4/9/9/4R4/9/3K5 w - - 0 1';
    const tree = new MoveTree(startFen);
    // Red plays a quiet rook slide instead of capturing the hanging Black rook on e5 (huge blunder!)
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'e2d2')!);
    // Black rescues the rook
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'e5a5')!);

    const progressUpdates: number[] = [];
    const report = await runGameReview({
      tree,
      engineId: 'wukong-js',
      speed: 'fast',
      onProgress: (p) => progressUpdates.push(p.current),
    });

    expect(report).not.toBeNull();
    expect(report!.isVariation).toBe(false);
    expect(report!.branchStartPly).toBeNull();
    expect(report!.branchNodeId).toBeNull();
    expect(report!.plies).toHaveLength(2);
    expect(progressUpdates.length).toBeGreaterThanOrEqual(2);

    // Move 1 (e2d2 instead of capturing e2e5) should be flagged as a blunder with bestMove e2e5
    const ply1 = report!.plies[0]!;
    expect(ply1.bestMoveIccs).toBe('e2e5');
    expect(ply1.classification).toBe('blunder');

    // MoveTree node should be annotated for inline MoveLogPanel badges
    const node1 = tree.getMainLine()[1]!;
    expect(node1.evaluation?.classification).toBe('blunder');
    expect(node1.evaluation?.bestMoveIccs).toBe('e2e5');
  });

  it('reviews the active side variation instead of only the main line', async () => {
    // Shared ply 1, then main line vs side variation diverging at ply 2
    const startFen = '5k3/9/9/9/4r4/9/9/4R4/9/3K5 w - - 0 1';
    const tree = new MoveTree(startFen);

    // Main line: 1. e2e5 (captures hanging rook), 1... f9f8
    const main1 = tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'e2e5')!);
    const main2 = tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'f9f8')!);

    // Side variation from root: 1. e2d2 (blunder!), 1... e5a5
    tree.goToStart();
    const branch1 = tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'e2d2')!);
    const branch2 = tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'e5a5')!);

    // Position cursor at the first move of the branch — review should still include its continuation to leaf
    tree.goTo(branch1.id);

    const report = await runGameReview({
      tree,
      targetNodeId: branch1.id,
      engineId: 'wukong-js',
      speed: 'fast',
    });

    expect(report).not.toBeNull();
    expect(report!.isVariation).toBe(true);
    expect(report!.branchStartPly).toBe(1);
    expect(report!.branchNodeId).toBe(branch1.id);
    expect(report!.plies.map((p) => p.nodeId)).toEqual([branch1.id, branch2.id]);
    expect(report!.plies[0]!.bestMoveIccs).toBe('e2e5');
    expect(report!.plies[0]!.classification).toBe('blunder');

    // Branch nodes are annotated while untouched main-line nodes remain clean
    expect(branch1.evaluation?.classification).toBe('blunder');
    expect(branch2.evaluation).toBeDefined();
    expect(main1.evaluation).toBeUndefined();
    expect(main2.evaluation).toBeUndefined();
  });

  it('startGameReview in analysisStore targets the active branch and records branchStartPly', async () => {
    const tree = new MoveTree(INITIAL_FEN);
    // Shared ply 1: h2e2
    const shared1 = tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'h2e2')!);
    // Main line ply 2: h9g7
    const main2 = tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'h9g7')!);

    // Side variation at ply 2: h7e7, then continuation ply 3: h0g2
    tree.goTo(shared1.id);
    const branch2 = tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'h7e7')!);
    const branch3 = tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'h0g2')!);

    useGameStore.getState().loadTree(tree);
    useGameStore.getState().goToNode(branch2.id);
    useAnalysisStore.getState().setEngineId('wukong-js');
    useAnalysisStore.getState().setReviewSpeed('fast');

    const report = await useAnalysisStore.getState().startGameReview();

    expect(report).not.toBeNull();
    expect(report!.isVariation).toBe(true);
    expect(report!.branchStartPly).toBe(2);
    expect(report!.branchNodeId).toBe(branch2.id);
    expect(report!.plies.map((p) => p.nodeId)).toEqual([shared1.id, branch2.id, branch3.id]);
    expect(main2.evaluation).toBeUndefined();
    expect(branch2.evaluation).toBeDefined();
    expect(branch3.evaluation).toBeDefined();

    useAnalysisStore.getState().clearReview();
  });

  it('cancels batch review cleanly via AbortSignal', async () => {
    const tree = new MoveTree(INITIAL_FEN);
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'h2e2')!);
    tree.addMove(parseIccsMove(tree.getCurrentBoard(), 'h9g7')!);

    const controller = new AbortController();
    controller.abort();

    const report = await runGameReview({
      tree,
      engineId: 'wukong-js',
      speed: 'fast',
      signal: controller.signal,
    });
    expect(report).toBeNull();
  });

  it('binds live analysis lines to their FEN and clears them synchronously on stop', async () => {
    useGameStore.getState().newGame();
    useAnalysisStore.getState().setEnabled(true);
    useAnalysisStore.getState().setAnalysisSpeed('fast');
    useAnalysisStore.getState().setEngineId('wukong-js');

    const startFen = serializeFen(useGameStore.getState().board);
    await useAnalysisStore.getState().runLiveAnalysis(startFen);

    expect(useAnalysisStore.getState().lines.length).toBeGreaterThan(0);
    expect(useAnalysisStore.getState().linesFen).toBe(startFen);

    // Stopping live analysis clears lines and linesFen synchronously before awaiting stop
    const stopPromise = useAnalysisStore.getState().stopLiveAnalysis();
    expect(useAnalysisStore.getState().analyzing).toBe(false);
    expect(useAnalysisStore.getState().lines).toEqual([]);
    expect(useAnalysisStore.getState().linesFen).toBeNull();
    await stopPromise;

    // Running analysis for a stale FEN after board has moved must not populate lines
    useGameStore.getState().makeMove(fromIccsSquare('h2')!, fromIccsSquare('e2')!);
    await useAnalysisStore.getState().runLiveAnalysis(startFen);
    expect(useAnalysisStore.getState().lines).toEqual([]);
    expect(useAnalysisStore.getState().linesFen).toBeNull();

    useAnalysisStore.getState().setEnabled(false);
    expect(useAnalysisStore.getState().currentRedScore).toBeNull();
  });

  it('records normalized gameplay evaluation in engineStore during machine moves and clears on mode change', async () => {
    useGameStore.getState().newGame();
    const engineStore = useEngineStore.getState();
    engineStore.setGameMode('mvm');
    engineStore.setSideEngine('red', 'wukong-js');
    engineStore.setSideDifficulty('red', 'beginner');
    expect(useEngineStore.getState().lastEval).toBeNull();

    const moved = await useEngineStore.getState().requestMachineMove();
    expect(moved).toBe(true);
    const evalAfterMove = useEngineStore.getState().lastEval;
    expect(evalAfterMove).not.toBeNull();
    expect(evalAfterMove!.redScore.type).toMatch(/^(cp|mate)$/);

    useEngineStore.getState().setGameMode('hvh');
    expect(useEngineStore.getState().lastEval).toBeNull();
  });

  it('persists and validates live analysis & review preferences in localStorage', () => {
    const storeMap = new Map<string, string>();
    const fakeLocalStorage = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v);
      },
      removeItem: (k: string) => {
        storeMap.delete(k);
      },
    };
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: fakeLocalStorage },
      configurable: true,
    });

    try {
      const store = useAnalysisStore.getState();
      store.setEngineId('pikafish-wasm');
      store.setAnalysisSpeed('deep');
      store.setMultiPV(4);
      store.setReviewSpeed('standard');
      const prevShowArrows = useAnalysisStore.getState().showArrows;
      store.toggleShowArrows();
      const prevShowBest = useAnalysisStore.getState().showBestMoveArrow;
      store.toggleShowBestMoveArrow();

      const loaded = loadAnalysisPrefs();
      expect(loaded).toEqual({
        engineId: 'pikafish-wasm',
        analysisSpeed: 'deep',
        multiPV: 4,
        showArrows: !prevShowArrows,
        reviewSpeed: 'standard',
        showBestMoveArrow: !prevShowBest,
      });

      // Invalid / unregistered / out-of-range values fall back safely
      fakeLocalStorage.setItem(
        ANALYSIS_PREFS_KEY,
        JSON.stringify({
          engineId: 'nonexistent-engine',
          analysisSpeed: 'bogus',
          multiPV: 99,
          showArrows: 'yes',
          reviewSpeed: 'infinite',
          showBestMoveArrow: null,
        }),
      );
      expect(loadAnalysisPrefs()).toEqual({
        engineId: 'wukong-js',
        analysisSpeed: 'standard',
        multiPV: 5,
        showArrows: true,
        reviewSpeed: 'fast',
        showBestMoveArrow: true,
      });

      // Reset store to defaults
      store.setEngineId('wukong-js');
      store.setAnalysisSpeed('standard');
      store.setMultiPV(3);
      store.setReviewSpeed('fast');
      if (!useAnalysisStore.getState().showArrows) store.toggleShowArrows();
      if (!useAnalysisStore.getState().showBestMoveArrow) store.toggleShowBestMoveArrow();
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
      });
    }
  });
});
