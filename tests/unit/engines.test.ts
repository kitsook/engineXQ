import { beforeEach, describe, expect, it } from 'vitest';
import {
  INITIAL_FEN,
  applyMove,
  fromIccsSquare,
  getGameStatus,
  parseFen,
  parseIccsMove,
} from '@/core/xiangqi';
import {
  EngineAssetsMissingError,
  NATIVE_HASH_STEPS_MB,
  PIKAFISH_WASM_MAX_HASH_MB,
  PIKAFISH_WASM_MAX_THREADS,
  PikafishAssetsMissingError,
  WASM_HASH_STEPS_MB,
  WukongEngineAdapter,
  clampHashForEngine,
  createDefaultCustomDifficulty,
  detectDefaultHashMb,
  detectDefaultThreads,
  engineRegistry,
  findNearestHashIndex,
  findNearestThinkTimeIndex,
  formatEngineOptionLabel,
  formatGoCommand,
  formatHashLabel,
  formatPositionCommand,
  formatSetOptionCommand,
  formatThinkTimeLabel,
  getCustomThinkTimeSteps,
  getEngineStrengthMeta,
  getHashStepsForEngine,
  getMaxCustomThinkTimeMs,
  iccs0To1,
  iccs1To0,
  parseBestMoveLine,
  parseInfoLine,
  resolveDifficulty,
} from '@/engines';
import { WukongSearchEngine } from '@/engines/wukong/searchEngine';
import {
  DEFAULT_MVM_DELAY_MS,
  MVM_DELAY_OPTIONS,
  disposeAllEngines,
  isSideAi,
  normalizeMvmDelayMs,
  shouldAutoTriggerAi,
  useEngineStore,
} from '@/store/engineStore';
import { useGameStore } from '@/store/gameStore';

describe('UCI & UCCI Protocol Formatting and Parsing', () => {
  it('formats position, go, and setoption commands for UCI and UCCI', () => {
    expect(formatPositionCommand(INITIAL_FEN)).toBe(`position fen ${INITIAL_FEN}`);
    expect(formatPositionCommand(INITIAL_FEN, ['h2e2', 'h9g7'])).toBe(
      `position fen ${INITIAL_FEN} moves h2e2 h9g7`,
    );

    expect(
      formatGoCommand({ fen: INITIAL_FEN, depth: 8, nodes: 50000, movetimeMs: 1200 }, 'uci'),
    ).toBe('go depth 8 nodes 50000 movetime 1200');
    expect(formatGoCommand({ fen: INITIAL_FEN, nodes: 50000, movetimeMs: 800 }, 'ucci')).toBe(
      'go time 800',
    );
    expect(formatGoCommand({ fen: INITIAL_FEN, infinite: true }, 'uci')).toBe('go infinite');

    expect(formatSetOptionCommand('Threads', 4, 'uci')).toBe('setoption name Threads value 4');
    expect(formatSetOptionCommand('usemillisec', true, 'ucci')).toBe('setoption usemillisec true');
  });

  it('parses UCI/UCCI info lines including MultiPV, cp, mate, and PV moves', () => {
    const uciLine =
      'info depth 14 seldepth 22 multipv 2 score cp 48 lowerbound nodes 125000 nps 450000 time 277 pv h2e2 h9g7 h0g2';
    const info = parseInfoLine(uciLine);
    expect(info).toMatchObject({
      depth: 14,
      seldepth: 22,
      multipv: 2,
      score: { type: 'cp', value: 48, bound: 'lowerbound' },
      nodes: 125000,
      nps: 450000,
      timeMs: 277,
      pv: ['h2e2', 'h9g7', 'h0g2'],
    });

    const mateInfo = parseInfoLine('info depth 10 score mate -3 pv a9a8');
    expect(mateInfo?.score).toEqual({ type: 'mate', value: -3 });

    // UCCI bare numeric score
    const ucciInfo = parseInfoLine('info depth 6 score 135 pv b2e2 b9c7');
    expect(ucciInfo?.score).toEqual({ type: 'cp', value: 135 });
  });

  it('parses bestmove and nobestmove lines', () => {
    expect(parseBestMoveLine('bestmove h2e2 ponder h9g7')).toEqual({
      bestMove: 'h2e2',
      ponder: 'h9g7',
    });
    expect(parseBestMoveLine('bestmove (none)')).toEqual({ bestMove: '' });
    expect(parseBestMoveLine('nobestmove')).toEqual({ bestMove: '' });
    expect(parseBestMoveLine('readyok')).toBeNull();
  });

  it('translates 0-based ICCS (a0..i9) to/from 1-based Xiangqi UCI ranks (a1..i10)', () => {
    expect(iccs0To1('a0i9')).toBe('a1i10');
    expect(iccs0To1('h2e2')).toBe('h3e3');
    expect(iccs0To1('h9g7')).toBe('h10g8');
    expect(iccs0To1('h0g2')).toBe('h1g3');
    expect(iccs0To1('(none)')).toBe('(none)');

    expect(iccs1To0('a1i10')).toBe('a0i9');
    expect(iccs1To0('h3e3')).toBe('h2e2');
    expect(iccs1To0('h10g8')).toBe('h9g7');
    expect(iccs1To0('h1g3')).toBe('h0g2');
    expect(iccs1To0('(none)')).toBe('(none)');

    expect(
      formatPositionCommand(INITIAL_FEN, ['h2e2', 'h9g7', 'h0g2'], { oneBasedRanks: true }),
    ).toBe(`position fen ${INITIAL_FEN} moves h3e3 h10g8 h1g3`);

    const fsfInfo = parseInfoLine(
      'info depth 6 seldepth 8 multipv 1 score cp -17 nodes 10370 nps 414800 time 25 pv g10e8 e3e7 f10e9 i1i2',
      { oneBasedRanks: true },
    );
    expect(fsfInfo).toMatchObject({
      depth: 6,
      multipv: 1,
      score: { type: 'cp', value: -17 },
      pv: ['g9e7', 'e2e6', 'f9e8', 'i0i1'],
    });

    expect(parseBestMoveLine('bestmove h10g8 ponder h1g3', { oneBasedRanks: true })).toEqual({
      bestMove: 'h9g7',
      ponder: 'h0g2',
    });
    expect(parseBestMoveLine('bestmove (none)', { oneBasedRanks: true })).toEqual({
      bestMove: '',
    });
  });

  it('supports shared EngineAssetsMissingError hierarchy', () => {
    const genericErr = new EngineAssetsMissingError('Missing WASM', 'fairy-stockfish-wasm');
    expect(genericErr).toBeInstanceOf(Error);
    expect(genericErr).toBeInstanceOf(EngineAssetsMissingError);
    expect(genericErr.code).toBe('ASSETS_MISSING');
    expect(genericErr.engineId).toBe('fairy-stockfish-wasm');

    const pikaErr = new PikafishAssetsMissingError('Missing Pikafish');
    expect(pikaErr).toBeInstanceOf(EngineAssetsMissingError);
    expect(pikaErr).toBeInstanceOf(PikafishAssetsMissingError);
    expect(pikaErr.code).toBe('ASSETS_MISSING');
    expect(pikaErr.engineId).toBe('pikafish-wasm');
  });
});

describe('Engine Registry & Difficulty Mapping', () => {
  it('registers Wukong JS, Pikafish WASM, and Fairy-Stockfish WASM by default and allows dynamic pluggable engines', () => {
    const ids = engineRegistry.listDescriptors().map((d) => d.id);
    expect(ids).toContain('wukong-js');
    expect(ids).toContain('pikafish-wasm');
    expect(ids).toContain('fairy-stockfish-wasm');

    const fsfDesc = engineRegistry.getDescriptor('fairy-stockfish-wasm');
    expect(fsfDesc).toMatchObject({
      id: 'fairy-stockfish-wasm',
      transport: 'worker-wasm',
      protocol: 'uci',
      capabilities: {
        multiPV: true,
        skillLevel: true,
        eloLimit: false,
        threads: true,
        hash: true,
        nodesLimit: true,
        noiseCp: false,
        maxDepth: 30,
      },
    });

    engineRegistry.register(
      {
        id: 'mock-custom',
        name: 'Mock Custom',
        author: 'Test',
        license: 'MIT',
        transport: 'websocket',
        protocol: 'ucci',
        descriptionKey: 'engines.wukongDesc',
        capabilities: {
          multiPV: false,
          skillLevel: false,
          eloLimit: false,
          threads: false,
          hash: false,
        },
      },
      () => new WukongEngineAdapter(),
    );

    expect(engineRegistry.has('mock-custom')).toBe(true);
    engineRegistry.unregister('mock-custom');
    expect(engineRegistry.has('mock-custom')).toBe(false);
  });

  it('orders built-in engines by strength (Pikafish > Fairy-Stockfish > Wukong) and formats strength indicators', () => {
    const builtInIds = engineRegistry.listDescriptors().map((d) => d.id);
    expect(builtInIds.slice(0, 3)).toEqual([
      'pikafish-wasm',
      'fairy-stockfish-wasm',
      'wukong-js',
    ]);

    const pikafish = engineRegistry.getDescriptor('pikafish-wasm')!;
    const fairy = engineRegistry.getDescriptor('fairy-stockfish-wasm')!;
    const wukong = engineRegistry.getDescriptor('wukong-js')!;

    expect(pikafish.strengthTier).toBe(3);
    expect(fairy.strengthTier).toBe(2);
    expect(wukong.strengthTier).toBe(1);
    expect(pikafish.strengthTier!).toBeGreaterThan(fairy.strengthTier!);
    expect(fairy.strengthTier!).toBeGreaterThan(wukong.strengthTier!);

    expect(getEngineStrengthMeta(pikafish)?.emoji).toBe('🥇');
    expect(getEngineStrengthMeta(fairy)?.emoji).toBe('🥈');
    expect(getEngineStrengthMeta(wukong)?.emoji).toBe('🥉');

    expect(formatEngineOptionLabel(pikafish)).toBe('🥇 Pikafish (WASM)');
    expect(formatEngineOptionLabel(fairy)).toBe('🥈 Fairy-Stockfish (WASM)');
    expect(formatEngineOptionLabel(wukong)).toBe('🥉 Wukong JS');
    expect(
      formatEngineOptionLabel({
        name: 'Native Pikafish',
        transport: 'websocket',
      }),
    ).toBe('🖥️ Native Pikafish');
  });

  it('maps Fairy-Stockfish WASM presets and custom Skill Level, threads, and WASM-clamped hash', () => {
    const fsfDesc = engineRegistry.getDescriptor('fairy-stockfish-wasm')!;
    const fsfCaps = fsfDesc.capabilities;

    const begFsf = resolveDifficulty(
      'beginner',
      fsfDesc.id,
      fsfCaps,
      {
        depth: 6,
        movetimeMs: 1000,
        skillLevel: 12,
        noiseCp: 0,
        nodesLimit: 0,
        threads: 4,
        hashMb: 128,
      },
      fsfDesc.transport,
    );
    expect(begFsf.options).toEqual({ skillLevel: 0, threads: 4, hash: 128 });
    expect(begFsf.searchParams.skillLevel).toBe(0);

    const maxFsf = resolveDifficulty(
      'max',
      fsfDesc.id,
      fsfCaps,
      {
        depth: 6,
        movetimeMs: 1000,
        skillLevel: 5,
        noiseCp: 0,
        nodesLimit: 0,
        threads: 2,
        hashMb: 2048,
      },
      fsfDesc.transport,
    );
    expect(maxFsf.options).toEqual({
      skillLevel: 20,
      threads: 2,
      hash: PIKAFISH_WASM_MAX_HASH_MB,
    });
    expect(maxFsf.searchParams.skillLevel).toBe(20);

    const customFsf = resolveDifficulty(
      'custom',
      fsfDesc.id,
      fsfCaps,
      {
        depth: 18,
        movetimeMs: 3000,
        skillLevel: 7,
        noiseCp: 100,
        nodesLimit: 50_000,
        threads: 4,
        hashMb: 256,
      },
      fsfDesc.transport,
    );
    expect(customFsf.options).toEqual({ skillLevel: 7, threads: 4, hash: 256 });
    expect(customFsf.searchParams).toEqual({
      depth: 18,
      movetimeMs: 3000,
      nodes: 50_000,
      skillLevel: 7,
      noiseCp: 0,
    });
  });

  it('maps beginner, max, and engine-specific custom difficulty options cleanly', () => {
    const pikaCaps = engineRegistry.getDescriptor('pikafish-wasm')!.capabilities;
    const wukongCaps = engineRegistry.getDescriptor('wukong-js')!.capabilities;

    const begWukong = resolveDifficulty('beginner', 'wukong-js', wukongCaps);
    const maxPika = resolveDifficulty('max', 'pikafish-wasm', pikaCaps, {
      depth: 6,
      movetimeMs: 1000,
      skillLevel: 12,
      noiseCp: 0,
      nodesLimit: 0,
      threads: 4,
      hashMb: 128,
    });

    // Pikafish custom: allows depth up to 30, passes nodes/threads/hash, omits skillLevel & noiseCp
    const customPika = resolveDifficulty('custom', 'pikafish-wasm', pikaCaps, {
      depth: 22,
      movetimeMs: 1500,
      skillLevel: 15,
      noiseCp: 100,
      nodesLimit: 100_000,
      threads: 4,
      hashMb: 128,
    });

    // Wukong custom: clamps depth to maxDepth (10), passes noiseCp, omits threads/hash/nodes
    const customWukong = resolveDifficulty('custom', 'wukong-js', wukongCaps, {
      depth: 22,
      movetimeMs: 1500,
      skillLevel: 15,
      noiseCp: 80,
      nodesLimit: 100_000,
      threads: 4,
      hashMb: 128,
    });

    expect(begWukong.searchParams.noiseCp).toBeGreaterThan(0);
    expect(begWukong.options).toEqual({});
    expect(maxPika.searchParams.noiseCp).toBe(0);
    // Non-custom presets (e.g. Grandmaster) must still apply configured Threads & Hash
    expect(maxPika.options).toEqual({ threads: 4, hash: 128 });
    expect(customPika.options).toEqual({ threads: 4, hash: 128 });
    expect(customPika.searchParams.depth).toBe(22);
    expect(customPika.searchParams.nodes).toBe(100_000);
    expect(customPika.searchParams.noiseCp).toBe(0);

    expect(customWukong.options).toEqual({});
    expect(customWukong.searchParams.depth).toBe(10);
    expect(customWukong.searchParams.nodes).toBeUndefined();
    expect(customWukong.searchParams.noiseCp).toBe(80);
  });

  it('provides stepped custom think times (10s Wukong, 60s Pikafish/Native) and clamps movetimeMs per engine', () => {
    const pikaCaps = engineRegistry.getDescriptor('pikafish-wasm')!.capabilities;
    const wukongCaps = engineRegistry.getDescriptor('wukong-js')!.capabilities;

    const wukongSteps = getCustomThinkTimeSteps('wukong-js');
    const pikaSteps = getCustomThinkTimeSteps('pikafish-wasm');
    expect(wukongSteps[0]).toBe(200);
    expect(getMaxCustomThinkTimeMs('wukong-js')).toBe(10_000);
    expect(pikaSteps[0]).toBe(200);
    expect(getMaxCustomThinkTimeMs('pikafish-wasm')).toBe(60_000);

    expect(findNearestThinkTimeIndex(pikaSteps, 1000)).toBe(pikaSteps.indexOf(1000));
    expect(findNearestThinkTimeIndex(pikaSteps, 28_000)).toBe(pikaSteps.indexOf(30_000));
    expect(formatThinkTimeLabel(1500)).toBe('1.5s');
    expect(formatThinkTimeLabel(30_000)).toBe('30s');

    const longPika = resolveDifficulty('custom', 'pikafish-wasm', pikaCaps, {
      depth: 26,
      movetimeMs: 60_000,
      skillLevel: 20,
      noiseCp: 0,
      nodesLimit: 0,
      threads: 2,
      hashMb: 64,
    });
    const clampedWukong = resolveDifficulty('custom', 'wukong-js', wukongCaps, {
      depth: 10,
      movetimeMs: 60_000,
      skillLevel: 20,
      noiseCp: 0,
      nodesLimit: 0,
      threads: 1,
      hashMb: 32,
    });

    expect(longPika.searchParams.movetimeMs).toBe(60_000);
    expect(clampedWukong.searchParams.movetimeMs).toBe(10_000);
  });

  it('caps Pikafish WASM hash at 512 MB while allowing up to 4 GB for native engines and picks device-aware defaults', () => {
    const pikaCaps = engineRegistry.getDescriptor('pikafish-wasm')!.capabilities;
    const nativeCaps = {
      multiPV: true,
      skillLevel: false,
      eloLimit: false,
      threads: true,
      hash: true,
      nodesLimit: true,
      maxDepth: 30,
    };

    expect(getHashStepsForEngine('pikafish-wasm', 'worker-wasm')).toEqual(WASM_HASH_STEPS_MB);
    expect(getHashStepsForEngine('native-pikafish', 'websocket')).toEqual(NATIVE_HASH_STEPS_MB);
    expect(clampHashForEngine(2048, 'pikafish-wasm', 'worker-wasm')).toBe(
      PIKAFISH_WASM_MAX_HASH_MB,
    );
    expect(clampHashForEngine(2048, 'native-pikafish', 'websocket')).toBe(2048);
    expect(clampHashForEngine(8192, 'native-pikafish', 'websocket')).toBe(4096);
    expect(clampHashForEngine(4, 'pikafish-wasm', 'worker-wasm')).toBe(16);

    expect(findNearestHashIndex(WASM_HASH_STEPS_MB, 48)).toBe(WASM_HASH_STEPS_MB.indexOf(32));
    expect(findNearestHashIndex(WASM_HASH_STEPS_MB, 2048)).toBe(WASM_HASH_STEPS_MB.indexOf(512));
    expect(findNearestHashIndex(NATIVE_HASH_STEPS_MB, 2048)).toBe(
      NATIVE_HASH_STEPS_MB.indexOf(2048),
    );
    expect(formatHashLabel(128)).toBe('128 MB');
    expect(formatHashLabel(128, true)).toBe('128M');
    expect(formatHashLabel(2048)).toBe('2 GB');
    expect(formatHashLabel(2048, true)).toBe('2G');

    const highHashCfg = {
      depth: 24,
      movetimeMs: 10_000,
      skillLevel: 20,
      noiseCp: 0,
      nodesLimit: 0,
      threads: 4,
      hashMb: 2048,
    };
    const wasmResolved = resolveDifficulty(
      'custom',
      'pikafish-wasm',
      pikaCaps,
      highHashCfg,
      'worker-wasm',
    );
    const nativeResolved = resolveDifficulty(
      'custom',
      'native-pikafish',
      nativeCaps,
      highHashCfg,
      'websocket',
    );
    const wasmPresetResolved = resolveDifficulty(
      'max',
      'pikafish-wasm',
      pikaCaps,
      highHashCfg,
      'worker-wasm',
    );
    expect(wasmResolved.options.hash).toBe(512);
    expect(wasmPresetResolved.options.hash).toBe(512);
    expect(nativeResolved.options.hash).toBe(2048);

    // Device-aware default Hash sizing
    expect(detectDefaultHashMb({ deviceMemory: 2, userAgent: 'Mozilla/5.0' })).toBe(16);
    expect(
      detectDefaultHashMb({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
        coarsePointer: true,
      }),
    ).toBe(32);
    expect(detectDefaultHashMb({ deviceMemory: 4, userAgent: 'Mozilla/5.0 (Windows NT 10.0)' })).toBe(
      32,
    );
    expect(
      detectDefaultHashMb({
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
        maxTouchPoints: 0,
        coarsePointer: false,
        viewportWidth: 1440,
      }),
    ).toBe(128);

    // Device-aware default CPU threads (0.5 of logical cores, clamped to 1..8)
    expect(detectDefaultThreads({ hardwareConcurrency: undefined })).toBe(1);
    expect(detectDefaultThreads({ hardwareConcurrency: 0 })).toBe(1);
    expect(detectDefaultThreads({ hardwareConcurrency: Number.NaN })).toBe(1);
    expect(detectDefaultThreads({ hardwareConcurrency: 1 })).toBe(1);
    expect(detectDefaultThreads({ hardwareConcurrency: 2 })).toBe(1);
    expect(detectDefaultThreads({ hardwareConcurrency: 3 })).toBe(1);
    expect(detectDefaultThreads({ hardwareConcurrency: 4 })).toBe(2);
    expect(detectDefaultThreads({ hardwareConcurrency: 8 })).toBe(4);
    expect(detectDefaultThreads({ hardwareConcurrency: 10 })).toBe(5);
    expect(detectDefaultThreads({ hardwareConcurrency: 12 })).toBe(6);
    expect(detectDefaultThreads({ hardwareConcurrency: 14 })).toBe(7);
    expect(detectDefaultThreads({ hardwareConcurrency: 16 })).toBe(PIKAFISH_WASM_MAX_THREADS);
    expect(detectDefaultThreads({ hardwareConcurrency: 32 })).toBe(PIKAFISH_WASM_MAX_THREADS);

    expect(
      createDefaultCustomDifficulty({
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
        maxTouchPoints: 0,
        coarsePointer: false,
        viewportWidth: 1440,
        hardwareConcurrency: 12,
      }),
    ).toMatchObject({
      threads: 6,
      hashMb: 128,
    });
  });
});

describe('WukongJS Built-in Search Engine', () => {
  it('finds a forced checkmate in 1 move', () => {
    // Red Rook on a9 pins rank 9; Red Rook on a1 -> a8 delivers immediate checkmate!
    const mateFen = 'R3k4/9/9/9/9/9/9/9/R8/3K5 w - - 0 1';
    const engine = new WukongSearchEngine();
    const res = engine.search({ fen: mateFen, depth: 2, movetimeMs: 1000 });

    const board = parseFen(mateFen);
    const move = parseIccsMove(board, res.bestMove)!;
    expect(move).not.toBeNull();
    const next = applyMove(board, move);
    expect(getGameStatus(next)).toEqual({ state: 'checkmate', winner: 'red' });
  });

  it('returns Multi-PV candidate lines from the initial position', async () => {
    const adapter = new WukongEngineAdapter();
    await adapter.init();
    const res = await adapter.search({
      fen: INITIAL_FEN,
      depth: 2,
      movetimeMs: 800,
      multiPV: 3,
    });

    expect(res.bestMove).toMatch(/^[a-i][0-9][a-i][0-9]$/);
    expect(res.lines?.length).toBe(3);
    expect(new Set(res.lines?.map((l) => l.pv?.[0])).size).toBe(3);
    await adapter.dispose();
  });

  it('avoids repeating a previously visited position when winning', () => {
    const engine = new WukongSearchEngine();
    // Red has a Chariot vs lone Black King (overwhelmingly winning).
    // History already visited the position after a1a2; Red should break the loop instead of repeating a1a2.
    const fen = '3k5/9/9/9/9/9/9/9/R8/4K4 w - - 0 1';
    const res = engine.search({
      fen,
      moves: ['a1a2', 'd9e9', 'a2a1', 'e9d9'],
      depth: 3,
      movetimeMs: 1000,
    });
    expect(res.bestMove).not.toBe('a1a2');
    expect(res.bestMove).toMatch(/^[a-i][0-9][a-i][0-9]$/);
  });
});

describe('Game Modes (HvM / MvM) & Smart Undo', () => {
  beforeEach(async () => {
    await disposeAllEngines();
    useGameStore.getState().newGame();
    useEngineStore.getState().setGameMode('hvh');
    useEngineStore.getState().setHumanSide('red');
    useEngineStore.getState().setSideEngine('red', 'wukong-js');
    useEngineStore.getState().setSideEngine('black', 'wukong-js');
    useEngineStore.getState().setSideDifficulty('red', 'beginner');
    useEngineStore.getState().setSideDifficulty('black', 'beginner');
  });

  it('identifies AI-controlled sides accurately across all 3 modes', () => {
    expect(isSideAi('hvh', 'red', 'red')).toBe(false);
    expect(isSideAi('hvh', 'red', 'black')).toBe(false);
    expect(isSideAi('hvm', 'red', 'red')).toBe(false);
    expect(isSideAi('hvm', 'red', 'black')).toBe(true);
    expect(isSideAi('hvm', 'black', 'red')).toBe(true);
    expect(isSideAi('mvm', 'red', 'red')).toBe(true);
    expect(isSideAi('mvm', 'red', 'black')).toBe(true);
  });

  it('plays an AI reply in HvM and reverts 2 plies on smartUndo', async () => {
    useEngineStore.getState().setGameMode('hvm');
    useEngineStore.getState().setHumanSide('red');

    // Human plays Red: h2e2
    expect(useGameStore.getState().makeMove(fromIccsSquare('h2')!, fromIccsSquare('e2')!)).toBe(
      true,
    );
    expect(useGameStore.getState().board.turn).toBe('black');

    // AI replies for Black
    const moved = await useEngineStore.getState().requestMachineMove();
    expect(moved).toBe(true);
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(2);
    expect(useGameStore.getState().board.turn).toBe('red');

    // Smart undo reverts BOTH AI's reply and Human's last move back to ply 0 (Red's turn)
    await useEngineStore.getState().smartUndo();
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(0);
    expect(useGameStore.getState().board.turn).toBe('red');
  });

  it('steps moves for both sides in Machine vs Machine mode', async () => {
    useEngineStore.getState().setGameMode('mvm');

    expect(await useEngineStore.getState().requestMachineMove()).toBe(true);
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(1);
    expect(useGameStore.getState().board.turn).toBe('black');

    expect(await useEngineStore.getState().requestMachineMove()).toBe(true);
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(2);
    expect(useGameStore.getState().board.turn).toBe('red');
  });

  it('keeps independent custom difficulty settings for Red and Black in MvM', () => {
    useEngineStore.getState().setSideCustomDifficulty('red', { depth: 3, movetimeMs: 400 });
    useEngineStore.getState().setSideCustomDifficulty('black', { depth: 9, movetimeMs: 2500 });

    expect(useEngineStore.getState().redCustomDifficulty.depth).toBe(3);
    expect(useEngineStore.getState().redCustomDifficulty.movetimeMs).toBe(400);
    expect(useEngineStore.getState().blackCustomDifficulty.depth).toBe(9);
    expect(useEngineStore.getState().blackCustomDifficulty.movetimeMs).toBe(2500);
  });

  it('triggers AI reply when human replays a previously played move after undo in branch mode', async () => {
    useEngineStore.getState().setGameMode('hvm');
    useEngineStore.getState().setHumanSide('red');
    useGameStore.getState().setVariationMode('branch');

    // Move 1: Human plays h2e2 -> AI replies
    expect(useGameStore.getState().makeMove(fromIccsSquare('h2')!, fromIccsSquare('e2')!)).toBe(
      true,
    );
    expect(await useEngineStore.getState().requestMachineMove()).toBe(true);
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(2);

    // Roll back 2 plies via smartUndo (tree retains n1 -> n2)
    await useEngineStore.getState().smartUndo();
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(0);
    expect(useGameStore.getState().lastAction).toBe('navigate');

    // Step forward via redo onto AI's turn (history browsing) -> must NOT auto-trigger AI
    expect(useGameStore.getState().redo()).toBe(true);
    expect(useGameStore.getState().board.turn).toBe('black');
    expect(useGameStore.getState().tree.getCurrentNode().children.length).toBeGreaterThan(0);
    expect(
      shouldAutoTriggerAi({
        hydrated: true,
        statusState: useGameStore.getState().status.state,
        engineError: null,
        gameMode: 'hvm',
        humanSide: 'red',
        boardTurn: useGameStore.getState().board.turn,
        mvmPlaying: false,
        lastAction: useGameStore.getState().lastAction,
      }),
    ).toBe(false);

    // Go back to root and actively replay the SAME move h2e2 -> MUST trigger AI reply!
    useGameStore.getState().goToStart();
    expect(useGameStore.getState().makeMove(fromIccsSquare('h2')!, fromIccsSquare('e2')!)).toBe(
      true,
    );
    expect(useGameStore.getState().lastAction).toBe('move');
    expect(useGameStore.getState().tree.getCurrentNode().children.length).toBeGreaterThan(0);
    expect(
      shouldAutoTriggerAi({
        hydrated: true,
        statusState: useGameStore.getState().status.state,
        engineError: null,
        gameMode: 'hvm',
        humanSide: 'red',
        boardTurn: useGameStore.getState().board.turn,
        mvmPlaying: false,
        lastAction: useGameStore.getState().lastAction,
      }),
    ).toBe(true);

    // AI executes its reply and returns turn to Red
    expect(await useEngineStore.getState().requestMachineMove()).toBe(true);
    expect(useGameStore.getState().board.turn).toBe('red');
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(2);
  });

  it('does not auto-trigger HvM AI on load, reset, init, or mode/side switches', () => {
    for (const lastAction of ['reset', 'init', 'navigate', 'idle'] as const) {
      expect(
        shouldAutoTriggerAi({
          hydrated: true,
          statusState: 'ongoing',
          engineError: null,
          gameMode: 'hvm',
          humanSide: 'red',
          boardTurn: 'black',
          mvmPlaying: false,
          lastAction,
        }),
      ).toBe(false);
    }

    // Playing a Red move in HvH and then switching to HvM (AI = Black) marks idle and waits
    useEngineStore.getState().setGameMode('hvh');
    expect(useGameStore.getState().makeMove(fromIccsSquare('h2')!, fromIccsSquare('e2')!)).toBe(
      true,
    );
    expect(useGameStore.getState().lastAction).toBe('move');

    useEngineStore.getState().setGameMode('hvm');
    expect(useGameStore.getState().lastAction).toBe('idle');
    expect(
      shouldAutoTriggerAi({
        hydrated: true,
        statusState: 'ongoing',
        engineError: null,
        gameMode: 'hvm',
        humanSide: 'red',
        boardTurn: 'black',
        mvmPlaying: false,
        lastAction: useGameStore.getState().lastAction,
      }),
    ).toBe(false);

    // Switching human side also marks idle so AI waits until triggered
    useGameStore.getState().newGame();
    expect(useGameStore.getState().makeMove(fromIccsSquare('h2')!, fromIccsSquare('e2')!)).toBe(
      true,
    );
    useEngineStore.getState().setHumanSide('black');
    expect(useGameStore.getState().lastAction).toBe('idle');
  });

  it('allows MvM playback to start from navigated/interior nodes whenever mvmPlaying is true', () => {
    expect(
      shouldAutoTriggerAi({
        hydrated: true,
        statusState: 'ongoing',
        engineError: null,
        gameMode: 'mvm',
        humanSide: 'red',
        boardTurn: 'red',
        mvmPlaying: false,
        lastAction: 'navigate',
      }),
    ).toBe(false);

    for (const lastAction of ['navigate', 'reset', 'init', 'idle', 'move'] as const) {
      expect(
        shouldAutoTriggerAi({
          hydrated: true,
          statusState: 'ongoing',
          engineError: null,
          gameMode: 'mvm',
          humanSide: 'red',
          boardTurn: 'black',
          mvmPlaying: true,
          lastAction,
        }),
      ).toBe(true);
    }
  });

  it('synchronously clears thinking state on cancelSearch', async () => {
    useEngineStore.setState({
      isThinking: true,
      thinkingSide: 'black',
      initProgress: { stage: 'initializing' },
    });

    const promise = useEngineStore.getState().cancelSearch();
    // Synchronously cleared before stop promise resolves
    expect(useEngineStore.getState().isThinking).toBe(false);
    expect(useEngineStore.getState().thinkingSide).toBeNull();
    expect(useEngineStore.getState().initProgress).toBeNull();
    await promise;
  });

  it('defaults MvM move delay to 1s and normalizes legacy/out-of-range delays to preset options', () => {
    expect(MVM_DELAY_OPTIONS).toEqual([500, 1000, 2000, 3000]);
    expect(DEFAULT_MVM_DELAY_MS).toBe(1000);
    expect(useEngineStore.getState().mvmDelayMs).toBe(1000);
    expect(normalizeMvmDelayMs(undefined)).toBe(1000);
    expect(normalizeMvmDelayMs(300)).toBe(500);
    expect(normalizeMvmDelayMs(650)).toBe(500);
    expect(normalizeMvmDelayMs(1200)).toBe(1000);
    expect(normalizeMvmDelayMs(2200)).toBe(2000);
    expect(normalizeMvmDelayMs(5000)).toBe(3000);
  });
});
