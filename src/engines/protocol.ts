import type { EngineInfo, EngineProtocol, EngineScore, SearchRequest } from './types';

export function formatPositionCommand(fen: string, moves?: string[]): string {
  const base = `position fen ${fen}`;
  if (moves && moves.length > 0) {
    return `${base} moves ${moves.join(' ')}`;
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
export function parseInfoLine(line: string): EngineInfo | null {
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
        const pvMoves = tokens.slice(i + 1).filter((m) => /^[a-i][0-9][a-i][0-9]$/.test(m));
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
export function parseBestMoveLine(line: string): ParsedBestMove | null {
  const trimmed = line.trim();
  if (trimmed === 'nobestmove') {
    return { bestMove: '' };
  }
  if (!trimmed.startsWith('bestmove ')) return null;
  const parts = trimmed.split(/\s+/);
  const bestMove = parts[1] ?? '';
  if (!bestMove || bestMove === '(none)') {
    return { bestMove: '' };
  }
  const ponderIdx = parts.indexOf('ponder');
  const ponder = ponderIdx !== -1 ? parts[ponderIdx + 1] : undefined;
  return ponder ? { bestMove, ponder } : { bestMove };
}
