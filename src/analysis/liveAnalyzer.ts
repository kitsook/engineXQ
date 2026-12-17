import { parseFen, parseIccsMove, type Square } from '@/core/xiangqi';
import {
  engineRegistry,
  type EngineInfo,
  type EngineInitProgress,
  type XiangqiEngine,
} from '@/engines';
import { normalizeScoreToRed, type NormalizedScore } from './evalUtils';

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
  private generation = 0;

  private async ensureEngine(
    engineId: string,
    onProgress?: (p: EngineInitProgress) => void,
  ): Promise<XiangqiEngine> {
    if (this.engine && this.engineId === engineId) {
      return this.engine;
    }
    if (this.engine) {
      const old = this.engine;
      this.engine = null;
      this.engineId = null;
      await old.dispose().catch(() => undefined);
    }
    const instance = engineRegistry.create(engineId);
    await instance.init(onProgress);
    this.engine = instance;
    this.engineId = engineId;
    return instance;
  }

  async stop(): Promise<void> {
    this.generation += 1;
    if (this.engine) {
      await this.engine.stop().catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    this.generation += 1;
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
      engineId: string;
      multiPV: number;
      depth?: number;
      movetimeMs?: number;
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
    const result = await engine.search(
      {
        fen: params.fen,
        multiPV: params.multiPV,
        depth: params.depth ?? (isWukong ? 5 : 14),
        movetimeMs: params.movetimeMs ?? (isWukong ? 2200 : 3500),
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

  async computeHint(fen: string, engineId: string): Promise<HintResult | null> {
    const lines = await this.analyze(
      {
        fen,
        engineId,
        multiPV: 1,
        depth: engineId === 'wukong-js' ? 4 : 10,
        movetimeMs: 1100,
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
