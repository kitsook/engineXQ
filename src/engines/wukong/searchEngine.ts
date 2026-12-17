import {
  BOARD_SIZE,
  type BoardState,
  type Move,
  type PieceType,
  applyMove,
  fileOf,
  generateLegalMoves,
  isInCheck,
  makeMoveInPlace,
  moveToIccs,
  parseFen,
  parseIccsMove,
  rankOf,
  unmakeMoveInPlace,
} from '@/core/xiangqi';
import type { EngineInfo, SearchRequest, SearchResult } from '../types';

const MATE_SCORE = 30000;
const INF = 32000;

const PIECE_VALUES: Record<PieceType, number> = {
  k: 10000,
  r: 900,
  c: 450,
  n: 400,
  a: 200,
  b: 200,
  p: 100,
};

// Piece-square tables oriented for Red (rank 0 = Red back rank .. rank 9 = Black back rank).
// Each table has 10 rows (rank 9 down to rank 0 for readability) x 9 files (a..i).
function flattenPst(rowsTopToBottom: readonly (readonly number[])[]): Int16Array {
  const out = new Int16Array(BOARD_SIZE);
  for (let i = 0; i < 10; i++) {
    const rank = 9 - i;
    const row = rowsTopToBottom[i]!;
    for (let file = 0; file < 9; file++) {
      out[rank * 9 + file] = row[file]!;
    }
  }
  return out;
}

const PST: Record<PieceType, Int16Array> = {
  // Soldier: big bonus after crossing river (rank >= 5) and approaching enemy palace
  p: flattenPst([
    [9, 9, 9, 11, 13, 11, 9, 9, 9],
    [19, 24, 34, 42, 44, 42, 34, 24, 19],
    [19, 24, 32, 37, 37, 37, 32, 24, 19],
    [19, 23, 27, 29, 30, 29, 27, 23, 19],
    [14, 18, 20, 27, 29, 27, 20, 18, 14],
    [7, 0, 13, 0, 16, 0, 13, 0, 7],
    [7, 0, 7, 0, 15, 0, 7, 0, 7],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
  ]),
  // Cannon: strong central & river control
  c: flattenPst([
    [10, 10, 9, 12, 14, 12, 9, 10, 10],
    [10, 12, 10, 14, 16, 14, 10, 12, 10],
    [9, 10, 10, 14, 18, 14, 10, 10, 9],
    [8, 9, 10, 12, 14, 12, 10, 9, 8],
    [8, 10, 12, 14, 16, 14, 12, 10, 8],
    [6, 8, 10, 12, 14, 12, 10, 8, 6],
    [5, 8, 8, 10, 12, 10, 8, 8, 5],
    [6, 12, 10, 14, 22, 14, 10, 12, 6],
    [4, 6, 8, 10, 12, 10, 8, 6, 4],
    [4, 6, 8, 8, 10, 8, 8, 6, 4],
  ]),
  // Chariot: active ranks, central files, avoiding passive corners
  r: flattenPst([
    [14, 14, 12, 18, 16, 18, 12, 14, 14],
    [16, 20, 18, 24, 26, 24, 18, 20, 16],
    [12, 12, 12, 18, 18, 18, 12, 12, 12],
    [12, 18, 16, 22, 22, 22, 16, 18, 12],
    [12, 14, 12, 18, 18, 18, 12, 14, 12],
    [12, 16, 14, 20, 20, 20, 14, 16, 12],
    [6, 10, 8, 14, 14, 14, 8, 10, 6],
    [4, 8, 6, 14, 12, 14, 6, 8, 4],
    [8, 4, 8, 16, 8, 16, 8, 4, 8],
    [-2, 10, 6, 14, 12, 14, 6, 10, -2],
  ]),
  // Horse: strong centralized outposts, penalize rim/back rank
  n: flattenPst([
    [4, 8, 16, 12, 4, 12, 16, 8, 4],
    [4, 10, 28, 16, 8, 16, 28, 10, 4],
    [12, 14, 16, 20, 18, 20, 16, 14, 12],
    [8, 24, 18, 24, 20, 24, 18, 24, 8],
    [6, 16, 14, 18, 16, 18, 14, 16, 6],
    [4, 12, 16, 14, 12, 14, 16, 12, 4],
    [2, 6, 8, 6, 10, 6, 8, 6, 2],
    [4, 2, 12, 8, 4, 8, 12, 2, 4],
    [0, 2, 4, 4, -2, 4, 4, 2, 0],
    [0, -4, 0, 0, 0, 0, 0, -4, 0],
  ]),
  // Advisor: prefer center palace (e1)
  a: flattenPst([
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 6, 0, 6, 0, 0, 0],
    [0, 0, 0, 0, 14, 0, 0, 0, 0],
    [0, 0, 0, 8, 0, 8, 0, 0, 0],
  ]),
  // Elephant: prefer connected center e2
  b: flattenPst([
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 4, 0, 0, 0, 4, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [2, 0, 0, 0, 14, 0, 0, 0, 2],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 8, 0, 0, 0, 8, 0, 0],
  ]),
  // General: safe on back rank center e0
  k: flattenPst([
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, -4, -6, -4, 0, 0, 0],
    [0, 0, 0, 0, 2, 0, 0, 0, 0],
    [0, 0, 0, 6, 12, 6, 0, 0, 0],
  ]),
};

const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;

interface TTEntry {
  hash: bigint;
  depth: number;
  score: number;
  flag: number;
  bestFrom: number;
  bestTo: number;
}

const TT_SIZE = 65536;
const TT_MASK = BigInt(TT_SIZE - 1);

/**
 * Fast built-in Xiangqi search engine (Wukong-inspired Negamax + PVS + Quiescence +
 * Transposition Table + Multi-PV), running directly on the verified Xiangqi core.
 */
export class WukongSearchEngine {
  private tt: (TTEntry | undefined)[] = new Array(TT_SIZE);
  private killers: number[][] = Array.from({ length: 64 }, () => [-1, -1]);
  private historyHashes: bigint[] = [];
  private stopFlag = false;
  private nodes = 0;
  private deadlineMs = Infinity;
  private startTimeMs = 0;

  clearHash(): void {
    this.tt = new Array(TT_SIZE);
    for (let i = 0; i < this.killers.length; i++) {
      this.killers[i]![0] = -1;
      this.killers[i]![1] = -1;
    }
  }

  /**
   * Checks whether `nextHash` (about to be pushed to `this.historyHashes`)
   * already occurred earlier on the same side-to-move parity.
   */
  private wouldRepeat(nextHash: bigint): boolean {
    for (let i = this.historyHashes.length - 2; i >= 0; i -= 2) {
      if (this.historyHashes[i] === nextHash) return true;
    }
    return false;
  }

  requestStop(): void {
    this.stopFlag = true;
  }

  private isTimeUp(): boolean {
    if (this.stopFlag) return true;
    if ((this.nodes & 1023) === 0 && performance.now() >= this.deadlineMs) {
      this.stopFlag = true;
      return true;
    }
    return false;
  }

  evaluate(state: BoardState): number {
    let redScore = 0;
    let blackScore = 0;
    const squares = state.squares;

    for (let sq = 0; sq < BOARD_SIZE; sq++) {
      const p = squares[sq];
      if (!p) continue;
      const base = PIECE_VALUES[p.type];
      if (p.side === 'red') {
        redScore += base + PST[p.type][sq]!;
      } else {
        const mirroredSq = (9 - rankOf(sq)) * 9 + fileOf(sq);
        blackScore += base + PST[p.type][mirroredSq]!;
      }
    }

    const diff = redScore - blackScore;
    return state.turn === 'red' ? diff : -diff;
  }

  private moveScore(move: Move, ttFrom: number, ttTo: number, ply: number): number {
    if (move.from === ttFrom && move.to === ttTo) return 1_000_000;
    if (move.captured) {
      return 100_000 + PIECE_VALUES[move.captured.type] * 10 - PIECE_VALUES[move.piece.type];
    }
    const key = move.from * 90 + move.to;
    const k = this.killers[ply];
    if (k && (k[0] === key || k[1] === key)) return 50_000;
    // Slight positional bonus for advancing
    const rankDelta =
      move.piece.side === 'red'
        ? rankOf(move.to) - rankOf(move.from)
        : rankOf(move.from) - rankOf(move.to);
    return rankDelta * 4;
  }

  private orderMoves(moves: Move[], ttFrom: number, ttTo: number, ply: number): void {
    moves.sort(
      (a, b) => this.moveScore(b, ttFrom, ttTo, ply) - this.moveScore(a, ttFrom, ttTo, ply),
    );
  }

  private quiesce(state: BoardState, alpha: number, beta: number, qPly: number): number {
    this.nodes += 1;
    if (this.isTimeUp()) return 0;

    const standPat = this.evaluate(state);
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;
    if (qPly >= 5) return alpha;

    const legal = generateLegalMoves(state);
    if (legal.length === 0) {
      // Checkmate or stalemate in Xiangqi is always a loss
      return -MATE_SCORE + 40 + qPly;
    }

    const captures = legal.filter((m) => m.captured !== undefined);
    if (captures.length === 0) return alpha;

    this.orderMoves(captures, -1, -1, 0);

    for (const move of captures) {
      const token = makeMoveInPlace(state, move);
      const score = -this.quiesce(state, -beta, -alpha, qPly + 1);
      unmakeMoveInPlace(state, token);

      if (this.stopFlag) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  private negamax(
    state: BoardState,
    depth: number,
    alpha: number,
    beta: number,
    ply: number,
  ): number {
    this.nodes += 1;
    if (this.isTimeUp()) return 0;

    const origAlpha = alpha;
    const ttIdx = Number(state.hash & TT_MASK);
    const ttEntry = this.tt[ttIdx];
    let ttFrom = -1;
    let ttTo = -1;

    if (ttEntry && ttEntry.hash === state.hash) {
      ttFrom = ttEntry.bestFrom;
      ttTo = ttEntry.bestTo;
      if (ttEntry.depth >= depth && ply > 0) {
        if (ttEntry.flag === TT_EXACT) return ttEntry.score;
        if (ttEntry.flag === TT_LOWER && ttEntry.score > alpha) alpha = ttEntry.score;
        else if (ttEntry.flag === TT_UPPER && ttEntry.score < beta) beta = ttEntry.score;
        if (alpha >= beta) return ttEntry.score;
      }
    }

    if (depth <= 0) {
      return this.quiesce(state, alpha, beta, 0);
    }

    const moves = generateLegalMoves(state);
    if (moves.length === 0) {
      return -MATE_SCORE + ply;
    }

    // Slight check extension at low ply
    const inCheck = isInCheck(state, state.turn);
    const nextDepth = inCheck && ply < 10 ? depth : depth - 1;

    this.orderMoves(moves, ttFrom, ttTo, ply);

    let bestScore = -INF;
    let bestMove = moves[0]!;

    for (let i = 0; i < moves.length; i++) {
      const move = moves[i]!;
      const token = makeMoveInPlace(state, move);
      let score: number;
      if (state.halfMoveClock >= 120 || this.wouldRepeat(state.hash)) {
        score = 0;
      } else {
        this.historyHashes.push(state.hash);
        if (i === 0) {
          score = -this.negamax(state, nextDepth, -beta, -alpha, ply + 1);
        } else {
          // Principal Variation Search (zero-window probe)
          score = -this.negamax(state, nextDepth, -alpha - 1, -alpha, ply + 1);
          if (score > alpha && score < beta && !this.stopFlag) {
            score = -this.negamax(state, nextDepth, -beta, -alpha, ply + 1);
          }
        }
        this.historyHashes.pop();
      }
      unmakeMoveInPlace(state, token);

      if (this.stopFlag) return 0;

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
      if (score > alpha) {
        alpha = score;
      }
      if (alpha >= beta) {
        if (!move.captured && ply < 64) {
          const key = move.from * 90 + move.to;
          if (this.killers[ply]![0] !== key) {
            this.killers[ply]![1] = this.killers[ply]![0]!;
            this.killers[ply]![0] = key;
          }
        }
        break;
      }
    }

    const flag = bestScore <= origAlpha ? TT_UPPER : bestScore >= beta ? TT_LOWER : TT_EXACT;
    this.tt[ttIdx] = {
      hash: state.hash,
      depth,
      score: bestScore,
      flag,
      bestFrom: bestMove.from,
      bestTo: bestMove.to,
    };

    return bestScore;
  }

  private extractPv(state: BoardState, firstMove: Move, maxLen: number): string[] {
    const pv: string[] = [moveToIccs(firstMove)];
    const tokens = [makeMoveInPlace(state, firstMove)];
    const seen = new Set<bigint>([state.hash]);

    for (let i = 1; i < maxLen; i++) {
      const entry = this.tt[Number(state.hash & TT_MASK)];
      if (!entry || entry.hash !== state.hash) break;
      const legal = generateLegalMoves(state);
      const next = legal.find((m) => m.from === entry.bestFrom && m.to === entry.bestTo);
      if (!next) break;
      tokens.push(makeMoveInPlace(state, next));
      if (seen.has(state.hash)) break;
      seen.add(state.hash);
      pv.push(moveToIccs(next));
    }

    for (let i = tokens.length - 1; i >= 0; i--) {
      unmakeMoveInPlace(state, tokens[i]!);
    }
    return pv;
  }

  private scoreToEngineScore(score: number): EngineInfo['score'] {
    if (Math.abs(score) > MATE_SCORE - 100) {
      const plies = MATE_SCORE - Math.abs(score);
      const movesToMate = Math.max(1, Math.ceil(plies / 2));
      return { type: 'mate', value: score > 0 ? movesToMate : -movesToMate };
    }
    return { type: 'cp', value: score };
  }

  search(request: SearchRequest, onInfo?: (info: EngineInfo) => void): SearchResult {
    let board = parseFen(request.fen);
    this.historyHashes = [board.hash];
    if (request.moves) {
      for (const iccs of request.moves) {
        const m = parseIccsMove(board, iccs);
        if (m) {
          board = applyMove(board, m);
          this.historyHashes.push(board.hash);
        }
      }
    }

    const rootMoves = generateLegalMoves(board);
    if (rootMoves.length === 0) {
      return { bestMove: '' };
    }
    if (rootMoves.length === 1) {
      const only = moveToIccs(rootMoves[0]!);
      const info: EngineInfo = {
        depth: 1,
        multipv: 1,
        score: { type: 'cp', value: this.evaluate(board) },
        nodes: 1,
        timeMs: 1,
        pv: [only],
      };
      onInfo?.(info);
      return { bestMove: only, info, lines: [info] };
    }

    this.stopFlag = false;
    this.nodes = 0;
    this.startTimeMs = performance.now();
    const budgetMs = request.infinite ? 60_000 : (request.movetimeMs ?? 1200);
    this.deadlineMs = this.startTimeMs + budgetMs;

    const maxDepth = Math.max(1, Math.min(request.depth ?? 6, 12));
    const multiPV = Math.max(1, Math.min(request.multiPV ?? 1, rootMoves.length, 5));

    let bestMove = rootMoves[0]!;
    let latestLines: EngineInfo[] = [];
    let lastScoredMoves: { move: Move; score: number }[] = rootMoves.map((m) => ({
      move: m,
      score: 0,
    }));

    for (let depth = 1; depth <= maxDepth; depth++) {
      const scored: { move: Move; score: number }[] = [];
      // Order root moves by previous iteration's score
      const orderedRoot = lastScoredMoves.map((item) => item.move);

      let completedDepth = true;

      for (const move of orderedRoot) {
        const token = makeMoveInPlace(board, move);
        let score: number;
        if (board.halfMoveClock >= 120 || this.wouldRepeat(board.hash)) {
          score = 0;
        } else {
          this.historyHashes.push(board.hash);
          score = -this.negamax(board, depth - 1, -INF, INF, 1);
          this.historyHashes.pop();
        }
        unmakeMoveInPlace(board, token);

        if (this.stopFlag) {
          completedDepth = false;
          break;
        }
        scored.push({ move, score });
      }

      if (!completedDepth && scored.length === 0) {
        break;
      }

      if (completedDepth || scored.length === orderedRoot.length) {
        scored.sort((a, b) => b.score - a.score);
        lastScoredMoves = scored;
        bestMove = scored[0]!.move;

        const elapsed = Math.max(1, Math.round(performance.now() - this.startTimeMs));
        const nps = Math.round((this.nodes * 1000) / elapsed);
        const iterLines: EngineInfo[] = [];

        for (let k = 0; k < Math.min(multiPV, scored.length); k++) {
          const item = scored[k]!;
          const info: EngineInfo = {
            depth,
            multipv: k + 1,
            score: this.scoreToEngineScore(item.score),
            nodes: this.nodes,
            nps,
            timeMs: elapsed,
            pv: this.extractPv(board, item.move, Math.min(depth + 2, 8)),
          };
          iterLines.push(info);
          onInfo?.(info);
        }
        latestLines = iterLines;

        // If forced mate found, no need to search deeper
        if (Math.abs(scored[0]!.score) > MATE_SCORE - 100 && multiPV === 1) {
          break;
        }
      }

      if (this.stopFlag || performance.now() >= this.deadlineMs) {
        break;
      }
    }

    // Apply controlled difficulty noise for lower skill levels (only when not analyzing Multi-PV)
    let chosenMove = bestMove;
    const noiseCp = request.noiseCp ?? 0;
    if (noiseCp > 0 && multiPV === 1 && lastScoredMoves.length > 1) {
      const topScore = lastScoredMoves[0]!.score;
      const candidates = lastScoredMoves
        .slice(0, 4)
        .filter((c) => topScore - c.score <= noiseCp * 2);
      if (candidates.length > 1) {
        const weights = candidates.map((c) => Math.exp(-(topScore - c.score) / Math.max(20, noiseCp)));
        const sum = weights.reduce((a, b) => a + b, 0);
        let r = Math.random() * sum;
        for (let i = 0; i < candidates.length; i++) {
          r -= weights[i]!;
          if (r <= 0) {
            chosenMove = candidates[i]!.move;
            break;
          }
        }
      }
    }

    return {
      bestMove: moveToIccs(chosenMove),
      info: latestLines[0],
      lines: latestLines,
    };
  }
}
