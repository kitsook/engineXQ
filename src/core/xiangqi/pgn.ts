import { parseFen } from './fen';
import { MoveTree, type MoveNode } from './moveTree';
import { type ChineseScript, parseMove } from './notation';
import { INITIAL_FEN } from './types';

export interface PgnHeaders {
  Game?: string;
  Event?: string;
  Site?: string;
  Date?: string;
  Round?: string;
  Red?: string;
  Black?: string;
  Result?: string;
  FEN?: string;
  Format?: string;
  [key: string]: string | undefined;
}

export interface PgnGame {
  headers: PgnHeaders;
  tree: MoveTree;
}

export interface ExportPgnOptions {
  format?: 'iccs' | ChineseScript;
  headers?: PgnHeaders;
  includeVariations?: boolean;
  includeComments?: boolean;
}

const RESULT_TOKENS = new Set(['1-0', '0-1', '1/2-1/2', '*']);

/**
 * Exports a MoveTree to standard Xiangqi PGN format (with optional variations and comments).
 */
export function exportPgn(tree: MoveTree, options: ExportPgnOptions = {}): string {
  const format = options.format ?? 'traditional';
  const includeVariations = options.includeVariations ?? true;
  const includeComments = options.includeComments ?? true;

  const root = tree.getRoot();
  const rootBoard = parseFen(root.fen);
  const isCustomFen = root.fen !== INITIAL_FEN;

  const headers: PgnHeaders = {
    Game: 'Chinese Chess',
    Event: 'EngineXQ Game',
    Date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
    Red: 'Red',
    Black: 'Black',
    Result: '*',
    Format: format === 'iccs' ? 'ICCS' : 'Chinese',
    ...(isCustomFen ? { FEN: root.fen } : {}),
    ...options.headers,
  };

  const headerLines = Object.entries(headers)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `[${k} "${String(v).replace(/"/g, '\\"')}"]`);

  const tokens: string[] = [];
  if (includeComments && root.comment) {
    tokens.push(`{${root.comment}}`);
  }

  function emitLine(node: MoveNode, needMoveNumber: boolean): void {
    if (node.children.length === 0) return;

    const mainChild = tree.getNode(node.children[0]!)!;
    const boardBefore = parseFen(node.fen);
    const isRedMove = boardBefore.turn === 'red';
    const moveNum = boardBefore.fullMoveNumber;

    if (isRedMove) {
      tokens.push(`${moveNum}.`);
    } else if (needMoveNumber) {
      tokens.push(`${moveNum}...`);
    }

    tokens.push(tree.getMoveLabel(mainChild, format));

    if (includeComments && mainChild.comment) {
      tokens.push(`{${mainChild.comment}}`);
    }

    let emittedVariation = false;
    if (includeVariations && node.children.length > 1) {
      for (let i = 1; i < node.children.length; i++) {
        const varChild = tree.getNode(node.children[i]!)!;
        const varTokens: string[] = [];
        emitVariation(varChild, boardBefore.turn === 'red', moveNum, varTokens);
        tokens.push(`(${varTokens.join(' ')})`);
        emittedVariation = true;
      }
    }

    emitLine(mainChild, emittedVariation || (includeComments && Boolean(mainChild.comment)));
  }

  function emitVariation(
    firstNode: MoveNode,
    isRedMove: boolean,
    moveNum: number,
    out: string[],
  ): void {
    out.push(isRedMove ? `${moveNum}.` : `${moveNum}...`);
    out.push(tree.getMoveLabel(firstNode, format));
    if (includeComments && firstNode.comment) {
      out.push(`{${firstNode.comment}}`);
    }

    let curr = firstNode;
    let needNum = includeComments && Boolean(firstNode.comment);

    while (curr.children.length > 0) {
      const next = tree.getNode(curr.children[0]!)!;
      const boardBefore = parseFen(curr.fen);
      const redTurn = boardBefore.turn === 'red';
      const num = boardBefore.fullMoveNumber;

      if (redTurn) {
        out.push(`${num}.`);
      } else if (needNum) {
        out.push(`${num}...`);
      }

      out.push(tree.getMoveLabel(next, format));
      if (includeComments && next.comment) {
        out.push(`{${next.comment}}`);
      }

      let hasSubVar = false;
      if (includeVariations && curr.children.length > 1) {
        for (let i = 1; i < curr.children.length; i++) {
          const sub = tree.getNode(curr.children[i]!)!;
          const subOut: string[] = [];
          emitVariation(sub, redTurn, num, subOut);
          out.push(`(${subOut.join(' ')})`);
          hasSubVar = true;
        }
      }

      curr = next;
      needNum = hasSubVar || (includeComments && Boolean(next.comment));
    }
  }

  // Handle root-level variations if any
  emitLine(root, rootBoard.turn === 'black');

  const result = headers.Result ?? '*';
  tokens.push(result);

  return `${headerLines.join('\n')}\n\n${tokens.join(' ')}\n`;
}

type PgnToken =
  | { kind: 'comment'; text: string }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'word'; text: string };

function tokenizeMoveText(text: string): PgnToken[] {
  const tokens: PgnToken[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '{') {
      const end = text.indexOf('}', i + 1);
      if (end === -1) {
        tokens.push({ kind: 'comment', text: text.slice(i + 1).trim() });
        break;
      }
      tokens.push({ kind: 'comment', text: text.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (ch === ';') {
      const end = text.indexOf('\n', i + 1);
      if (end === -1) {
        tokens.push({ kind: 'comment', text: text.slice(i + 1).trim() });
        break;
      }
      tokens.push({ kind: 'comment', text: text.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }

    let j = i;
    while (j < text.length && !/[\s{}();]/.test(text[j]!)) {
      j += 1;
    }
    tokens.push({ kind: 'word', text: text.slice(i, j) });
    i = j;
  }

  return tokens;
}

/**
 * Parses a Xiangqi PGN string (supporting both ICCS and Traditional/Simplified Chinese notation,
 * custom FEN headers, comments, and nested variations).
 */
export function parsePgn(pgn: string): PgnGame {
  const headers: PgnHeaders = {};
  const lines = pgn.replace(/\r\n/g, '\n').split('\n');
  const moveLines: string[] = [];

  // Tolerate unescaped ASCII quotes inside header values (common in Big5/legacy PGNs)
  const headerRegex = /^\s*\[([A-Za-z0-9_]+)\s+"(.*)"\]\s*$/;
  for (const line of lines) {
    const match = headerRegex.exec(line);
    if (match) {
      headers[match[1]!] = match[2]!.replace(/\\"/g, '"');
    } else {
      moveLines.push(line);
    }
  }

  const startFen = headers.FEN?.trim() || INITIAL_FEN;
  const tree = new MoveTree(startFen);

  const tokens = tokenizeMoveText(moveLines.join('\n'));
  // Stack saves the node BEFORE the move that started the variation, and the node to return to
  const branchStack: string[] = [];
  let lastParentId: string | null = null;

  for (const token of tokens) {
    if (token.kind === 'comment') {
      const curr = tree.getCurrentNode();
      curr.comment = curr.comment ? `${curr.comment}\n${token.text}` : token.text;
      continue;
    }

    if (token.kind === 'lparen') {
      // A variation branches from the parent of the most recent move
      const currId = tree.getCurrentId();
      branchStack.push(currId);
      if (lastParentId !== null) {
        tree.goTo(lastParentId);
      }
      continue;
    }

    if (token.kind === 'rparen') {
      const resumeId = branchStack.pop();
      if (resumeId !== undefined) {
        tree.goTo(resumeId);
        lastParentId = tree.getCurrentNode().parentId;
      }
      continue;
    }

    const word = token.text;
    // Skip move numbers like "1.", "12...", "1.炮二平五" -> strip leading move-number prefix
    if (/^\d+\.+$/.test(word)) {
      continue;
    }
    if (RESULT_TOKENS.has(word)) {
      if (!headers.Result) {
        headers.Result = word;
      }
      continue;
    }
    // Skip NAG annotations ($1, $2, ...)
    if (/^\$\d+$/.test(word)) {
      continue;
    }

    // Handle glued move number + move like "1.炮二平五" or "1...h2e2"
    const cleaned = word.replace(/^\d+\.+/, '');
    if (!cleaned) continue;

    const currentBoard = tree.getCurrentBoard();
    const move = parseMove(currentBoard, cleaned);
    if (!move) {
      throw new Error(`Illegal or unrecognized PGN move "${word}" at ply ${tree.getCurrentNode().ply}`);
    }

    lastParentId = tree.getCurrentId();
    tree.addMove(move);
  }

  tree.goToMainLineEnd();
  return { headers, tree };
}
