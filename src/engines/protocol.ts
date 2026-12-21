import type { EngineInfo, EngineProtocol, EngineScore, SearchRequest } from './types';

export interface ProtocolCoordinateOptions {
  /**
   * When true, translates between EngineXQ's 0-based ICCS ranks (`a0..i9`) and
   * 1-based Xiangqi UCI ranks (`a1..i10`, used by Fairy-Stockfish `UCI_Variant xiangqi`).
   */
  oneBasedRanks?: boolean;
}

const ICCS_0_MOVE_RE = /^([a-i])([0-9])([a-i])([0-9])$/;
const ICCS_1_MOVE_RE = /^([a-i])(10|[1-9])([a-i])(10|[1-9])$/;

/**
 * Converts a 0-based Xiangqi ICCS move (`a0..i9`, e.g. `h2e2`, `h9g7`) to
 * 1-based UCI coordinates (`a1..i10`, e.g. `h3e3`, `h10g8`).
 */
export function iccs0To1(move: string): string {
  const m = ICCS_0_MOVE_RE.exec(move);
  if (!m) return move;
  return `${m[1]}${Number(m[2]) + 1}${m[3]}${Number(m[4]) + 1}`;
}

/**
 * Converts a 1-based Xiangqi UCI move (`a1..i10`, e.g. `h3e3`, `h10g8`) to
 * EngineXQ's 0-based ICCS coordinates (`a0..i9`, e.g. `h2e2`, `h9g7`).
 */
export function iccs1To0(move: string): string {
  const m = ICCS_1_MOVE_RE.exec(move);
  if (!m) return move;
  return `${m[1]}${Number(m[2]) - 1}${m[3]}${Number(m[4]) - 1}`;
}

export function formatPositionCommand(
  fen: string,
  moves?: string[],
  options?: ProtocolCoordinateOptions,
): string {
  const base = `position fen ${fen}`;
  if (moves && moves.length > 0) {
    const formatted = options?.oneBasedRanks ? moves.map(iccs0To1) : moves;
    return `${base} moves ${formatted.join(' ')}`;
  }
  return base;
}

export function formatSetOptionCommand(
  name: string,
  value: string | number | boolean,
  protocol: EngineProtocol = 'uci',
): string {
  const valStr = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
  if (protocol === 'ucci') {
    return `setoption ${name} ${valStr}`;
  }
  return `setoption name ${name} value ${valStr}`;
}

export function formatGoCommand(
  request: SearchRequest,
  protocol: EngineProtocol = 'uci',
): string {
  if (request.infinite) {
    return 'go infinite';
  }
  const parts = ['go'];
  if (request.depth !== undefined && request.depth > 0) {
    parts.push('depth', String(Math.floor(request.depth)));
  }
  if (request.nodes !== undefined && request.nodes > 0 && protocol === 'uci') {
    parts.push('nodes', String(Math.floor(request.nodes)));
  }
  if (request.movetimeMs !== undefined && request.movetimeMs > 0) {
    parts.push(protocol === 'ucci' ? 'time' : 'movetime', String(Math.floor(request.movetimeMs)));
  }
  if (parts.length === 1) {
    parts.push(protocol === 'ucci' ? 'time' : 'movetime', '1000');
  }
  return parts.join(' ');
}

/**
 * Parses a UCI or UCCI `info ...` output line into a structured EngineInfo object.
 */
export function parseInfoLine(
  line: string,
  options?: ProtocolCoordinateOptions,
): EngineInfo | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('info ')) return null;

  const tokens = trimmed.split(/\s+/);
  const info: EngineInfo = { raw: trimmed };
  let hasData = false;

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i]!;
    switch (tok) {
      case 'depth': {
        const v = Number.parseInt(tokens[i + 1] ?? '', 10);
        if (Number.isFinite(v)) {
          info.depth = v;
          hasData = true;
          i += 1;
        }
        break;
      }
      case 'seldepth': {
        const v = Number.parseInt(tokens[i + 1] ?? '', 10);
        if (Number.isFinite(v)) {
          info.seldepth = v;
          hasData = true;
          i += 1;
        }
        break;
      }
      case 'multipv': {
        const v = Number.parseInt(tokens[i + 1] ?? '', 10);
        if (Number.isFinite(v)) {
          info.multipv = v;
          hasData = true;
          i += 1;
        }
        break;
      }
      case 'nodes': {
        const v = Number.parseInt(tokens[i + 1] ?? '', 10);
        if (Number.isFinite(v)) {
          info.nodes = v;
          hasData = true;
          i += 1;
        }
        break;
      }
      case 'nps': {
        const v = Number.parseInt(tokens[i + 1] ?? '', 10);
        if (Number.isFinite(v)) {
          info.nps = v;
          hasData = true;
          i += 1;
        }
        break;
      }
      case 'time': {
        const v = Number.parseInt(tokens[i + 1] ?? '', 10);
        if (Number.isFinite(v)) {
          info.timeMs = v;
          hasData = true;
          i += 1;
        }
        break;
      }
      case 'score': {
        const next = tokens[i + 1];
        if (next === 'cp' || next === 'mate') {
          const val = Number.parseInt(tokens[i + 2] ?? '', 10);
          if (Number.isFinite(val)) {
            const score: EngineScore = { type: next, value: val };
            const maybeBound = tokens[i + 3];
            if (maybeBound === 'lowerbound' || maybeBound === 'upperbound') {
              score.bound = maybeBound;
              i += 3;
            } else {
              i += 2;
            }
            info.score = score;
            hasData = true;
          }
        } else if (next !== undefined) {
          // UCCI engines sometimes emit `info score 120` without `cp`
          const val = Number.parseInt(next, 10);
          if (Number.isFinite(val)) {
            info.score = { type: 'cp', value: val };
            hasData = true;
            i += 1;
          }
        }
        break;
      }
      case 'pv': {
        const pvMoves = options?.oneBasedRanks
          ? tokens
              .slice(i + 1)
              .filter((m) => ICCS_1_MOVE_RE.test(m))
              .map(iccs1To0)
          : tokens.slice(i + 1).filter((m) => ICCS_0_MOVE_RE.test(m));
        if (pvMoves.length > 0) {
          info.pv = pvMoves;
          hasData = true;
        }
        i = tokens.length;
        break;
      }
    }
  }

  return hasData ? info : null;
}

export interface ParsedBestMove {
  bestMove: string;
  ponder?: string;
}

/**
 * Parses UCI `bestmove h2e2 ponder h9g7` or UCCI `bestmove h2e2` / `nobestmove`.
 */
export function parseBestMoveLine(
  line: string,
  options?: ProtocolCoordinateOptions,
): ParsedBestMove | null {
  const trimmed = line.trim();
  if (trimmed === 'nobestmove') {
    return { bestMove: '' };
  }
  if (!trimmed.startsWith('bestmove ')) return null;
  const parts = trimmed.split(/\s+/);
  const rawBestMove = parts[1] ?? '';
  if (!rawBestMove || rawBestMove === '(none)') {
    return { bestMove: '' };
  }
  const bestMove = options?.oneBasedRanks ? iccs1To0(rawBestMove) : rawBestMove;
  const ponderIdx = parts.indexOf('ponder');
  const rawPonder = ponderIdx !== -1 ? parts[ponderIdx + 1] : undefined;
  const ponder =
    rawPonder && rawPonder !== '(none)'
      ? options?.oneBasedRanks
        ? iccs1To0(rawPonder)
        : rawPonder
      : undefined;
  return ponder ? { bestMove, ponder } : { bestMove };
}
