import { parseFen, parseIccsMove, type Square } from '@/core/xiangqi';
import {
  clampHashForEngine,
  engineRegistry,
  type EngineDescriptor,
  type EngineInfo,
  type EngineInitProgress,
  type EngineOptions,
  type XiangqiEngine,
} from '@/engines';
import { normalizeScoreToRed, type NormalizedScore } from './evalUtils';

export type AnalysisSpeed = 'fast' | 'standard' | 'deep' | 'infinite';

export const LIVE_ANALYSIS_PARAMS: Record<
  Exclude<AnalysisSpeed, 'infinite'>,
  { wukongDepth: number; wukongMs: number; uciDepth: number; uciMs: number }
> = {
  fast: { wukongDepth: 3, wukongMs: 800, uciDepth: 10, uciMs: 1000 },
  standard: { wukongDepth: 5, wukongMs: 2200, uciDepth: 14, uciMs: 3000 },
  deep: { wukongDepth: 7, wukongMs: 3500, uciDepth: 22, uciMs: 6000 },
};

export const HINT_PARAMS: Record<
  Exclude<AnalysisSpeed, 'infinite'>,
  { wukongDepth: number; wukongMs: number; uciDepth: number; uciMs: number }
> = {
  fast: { wukongDepth: 3, wukongMs: 500, uciDepth: 8, uciMs: 500 },
  standard: { wukongDepth: 4, wukongMs: 1100, uciDepth: 12, uciMs: 1200 },
  deep: { wukongDepth: 6, wukongMs: 2200, uciDepth: 20, uciMs: 3000 },
};

export interface AnalysisLine {
  multipv: number;
  depth: number;
  redScore: NormalizedScore;
  nodes?: number;
  nps?: number;
  pv: string[];
}

export interface HintResult {
  fen: string;
  iccs: string;
  from: Square;
  to: Square;
  redScore: NormalizedScore;
}

/**
 * Dedicated engine runner for Live Analysis and Hints so analysis never interferes
 * with the HvM / MvM gameplay worker pool.
 */
export class LiveAnalyzer {
  private engine: XiangqiEngine | null = null;
  private engineId: string | null = null;
  private initPromise: Promise<XiangqiEngine> | null = null;
  private initializingEngineId: string | null = null;
  private initializingDescriptor: EngineDescriptor | null = null;
  private generation = 0;

  private isEngineCurrent(engine: XiangqiEngine | null, engineId: string): boolean {
    if (!engine || this.engineId !== engineId) return false;
    const currentDesc = engineRegistry.getDescriptor(engineId);
    return currentDesc !== undefined && engine.descriptor === currentDesc;
  }

  evictStaleEngine(): void {
    if (this.engine && this.engineId && !this.isEngineCurrent(this.engine, this.engineId)) {
      const old = this.engine;
      this.engine = null;
      this.engineId = null;
      void old.dispose().catch(() => undefined);
    }
  }

  private async ensureEngine(
    engineId: string,
    onProgress?: (p: EngineInitProgress) => void,
  ): Promise<XiangqiEngine> {
    const currentDesc = engineRegistry.getDescriptor(engineId);
    if (this.isEngineCurrent(this.engine, engineId)) {
      return this.engine!;
    }
    if (
      this.initPromise &&
      this.initializingEngineId === engineId &&
      currentDesc !== undefined &&
      this.initializingDescriptor === currentDesc
    ) {
      return this.initPromise;
    }
    if (this.initPromise) {
      await this.initPromise.catch(() => undefined);
      if (this.isEngineCurrent(this.engine, engineId)) {
        return this.engine!;
      }
    }
    if (this.engine) {
      const old = this.engine;
      this.engine = null;
      this.engineId = null;
      await old.dispose().catch(() => undefined);
    }
    const instance = engineRegistry.create(engineId);
    this.initializingEngineId = engineId;
    this.initializingDescriptor = instance.descriptor;
    const promise = instance
      .init(onProgress)
      .then(() => {
        if (engineRegistry.getDescriptor(engineId) === instance.descriptor) {
          this.engine = instance;
          this.engineId = engineId;
        }
        return instance;
      })
      .finally(() => {
        if (this.initPromise === promise) {
          this.initPromise = null;
          this.initializingEngineId = null;
          this.initializingDescriptor = null;
        }
      });
    this.initPromise = promise;
    return promise;
  }

  async stop(): Promise<void> {
    this.generation += 1;
    if (this.engine) {
      await this.engine.stop().catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    this.generation += 1;
    this.initPromise = null;
    this.initializingEngineId = null;
    if (this.engine) {
      const old = this.engine;
      this.engine = null;
      this.engineId = null;
      await old.dispose().catch(() => undefined);
    }
  }

  async analyze(
    params: {
      fen: string;
      /** Optional root FEN + ICCS moves for repetition-aware search (uses `fen` alone if omitted). */
      rootFen?: string;
      moves?: string[];
      engineId: string;
      multiPV: number;
      speed?: AnalysisSpeed;
      depth?: number;
      movetimeMs?: number;
      options?: EngineOptions;
    },
    callbacks: {
      onLines: (lines: AnalysisLine[]) => void;
      onProgress?: (p: EngineInitProgress) => void;
    },
  ): Promise<AnalysisLine[]> {
    await this.stop();
    const myGen = this.generation;
    const engine = await this.ensureEngine(params.engineId, callbacks.onProgress);
    if (this.generation !== myGen) return [];

    if (params.options) {
      const caps = engine.descriptor.capabilities;
      const filtered: EngineOptions = {};
      if (caps.threads && params.options.threads !== undefined) {
        filtered.threads = params.options.threads;
      }
      if (caps.hash && params.options.hash !== undefined) {
        filtered.hash = clampHashForEngine(
          params.options.hash,
          engine.descriptor.id,
          engine.descriptor.transport,
        );
      }
      if (Object.keys(filtered).length > 0) {
        await engine.setOptions(filtered);
        if (this.generation !== myGen) return [];
      }
    }

    const board = parseFen(params.fen);
    const sideToMove = board.turn;
    const lineMap = new Map<number, AnalysisLine>();

    const handleInfo = (info: EngineInfo) => {
      if (this.generation !== myGen) return;
      if (!info.score || !info.pv || info.pv.length === 0) return;
      const pvIdx = info.multipv ?? 1;
      lineMap.set(pvIdx, {
        multipv: pvIdx,
        depth: info.depth ?? 1,
        redScore: normalizeScoreToRed(info.score, sideToMove),
        nodes: info.nodes,
        nps: info.nps,
        pv: info.pv,
      });
      const ordered = Array.from(lineMap.values()).sort((a, b) => a.multipv - b.multipv);
      callbacks.onLines(ordered);
    };

    const isWukong = params.engineId === 'wukong-js';
    const isInfinite = params.speed === 'infinite' && params.depth === undefined && params.movetimeMs === undefined;
    const tier = LIVE_ANALYSIS_PARAMS[params.speed === 'infinite' ? 'deep' : (params.speed ?? 'standard')];
    const result = await engine.search(
      {
        fen: params.rootFen ?? params.fen,
        moves: params.rootFen && params.moves && params.moves.length > 0 ? params.moves : undefined,
        multiPV: params.multiPV,
        infinite: isInfinite || undefined,
        depth: isInfinite ? undefined : (params.depth ?? (isWukong ? tier.wukongDepth : tier.uciDepth)),
        movetimeMs: isInfinite ? undefined : (params.movetimeMs ?? (isWukong ? tier.wukongMs : tier.uciMs)),
      },
      handleInfo,
    );

    if (this.generation !== myGen) return [];

    if (result.lines && result.lines.length > 0 && lineMap.size === 0) {
      for (const info of result.lines) {
        handleInfo(info);
      }
    }

    return Array.from(lineMap.values()).sort((a, b) => a.multipv - b.multipv);
  }

  async computeHint(
    fen: string,
    engineId: string,
    options?: EngineOptions,
    speed: AnalysisSpeed = 'standard',
    history?: { rootFen: string; moves?: string[] },
  ): Promise<HintResult | null> {
    const isWukong = engineId === 'wukong-js';
    const tier = HINT_PARAMS[speed === 'infinite' ? 'deep' : speed];
    const lines = await this.analyze(
      {
        fen,
        rootFen: history?.rootFen,
        moves: history?.moves,
        engineId,
        multiPV: 1,
        depth: isWukong ? tier.wukongDepth : tier.uciDepth,
        movetimeMs: isWukong ? tier.wukongMs : tier.uciMs,
        options,
      },
      { onLines: () => undefined },
    );

    const top = lines[0];
    if (!top || top.pv.length === 0) return null;
    const board = parseFen(fen);
    const move = parseIccsMove(board, top.pv[0]!);
    if (!move) return null;

    return {
      fen,
      iccs: top.pv[0]!,
      from: move.from,
      to: move.to,
      redScore: top.redScore,
    };
  }
}

export const liveAnalyzer = new LiveAnalyzer();
