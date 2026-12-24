import { applyMove } from './board';
import { parseFen, serializeFen } from './fen';
import { type ChineseScript, moveToChinese, moveToIccs } from './notation';
import { type BoardState, INITIAL_FEN, type Move, type PieceType, type Side } from './types';

export interface MoveEvaluation {
  /** Centipawns from Red's perspective (positive = Red advantage) */
  cp?: number;
  /** Mate in N moves from Red's perspective (+N = Red mates, -N = Black mates) */
  mate?: number;
  depth?: number;
  bestMoveIccs?: string;
  classification?: 'best' | 'great' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
}

export interface MoveNode {
  id: string;
  parentId: string | null;
  /** Null only for the root node */
  move: Move | null;
  /** Resulting position FEN */
  fen: string;
  /** Zobrist hash of this node's position */
  hash: bigint;
  /** Ply index (0 at root) */
  ply: number;
  iccs: string;
  chineseTrad: string;
  chineseSimp: string;
  comment?: string;
  evaluation?: MoveEvaluation;
  /** Child node IDs; index 0 is the main line continuation */
  children: string[];
}

export interface SerializedMoveNode {
  id: string;
  parentId: string | null;
  move: Move | null;
  fen: string;
  ply: number;
  iccs: string;
  chineseTrad: string;
  chineseSimp: string;
  comment?: string;
  evaluation?: MoveEvaluation;
  children: string[];
}

export interface SerializedMoveTree {
  rootId: string;
  currentId: string;
  nodes: Record<string, SerializedMoveNode>;
}

/**
 * Branching move tree for game history, scrubbing, undo, variations, and PGN export.
 */
export class MoveTree {
  readonly rootId = 'root';
  private nodes = new Map<string, MoveNode>();
  private currentId = 'root';
  private nextIdCounter = 1;

  constructor(initialFen: string = INITIAL_FEN) {
    const initialBoard = parseFen(initialFen);
    const canonicalFen = serializeFen(initialBoard);
    this.nodes.set(this.rootId, {
      id: this.rootId,
      parentId: null,
      move: null,
      fen: canonicalFen,
      hash: initialBoard.hash,
      ply: 0,
      iccs: '',
      chineseTrad: '',
      chineseSimp: '',
      children: [],
    });
  }

  getRoot(): MoveNode {
    return this.nodes.get(this.rootId)!;
  }

  getNode(id: string): MoveNode | undefined {
    return this.nodes.get(id);
  }

  getCurrentNode(): MoveNode {
    return this.nodes.get(this.currentId)!;
  }

  getCurrentId(): string {
    return this.currentId;
  }

  getCurrentBoard(): BoardState {
    return parseFen(this.getCurrentNode().fen);
  }

  /**
   * Adds a move from the current node (or selects an existing matching child) and advances cursor.
   */
  addMove(move: Move, comment?: string): MoveNode {
    const parent = this.getCurrentNode();
    const iccs = moveToIccs(move);

    // If this exact move already exists as a child variation, navigate to it instead of duplicating
    for (const childId of parent.children) {
      const child = this.nodes.get(childId)!;
      if (child.iccs === iccs) {
        if (comment !== undefined) {
          child.comment = comment;
        }
        this.currentId = child.id;
        return child;
      }
    }

    const parentBoard = parseFen(parent.fen);
    const chineseTrad = moveToChinese(parentBoard, move, 'traditional');
    const chineseSimp = moveToChinese(parentBoard, move, 'simplified');
    const nextBoard = applyMove(parentBoard, move);

    const id = `n${this.nextIdCounter++}`;
    const node: MoveNode = {
      id,
      parentId: parent.id,
      move,
      fen: serializeFen(nextBoard),
      hash: nextBoard.hash,
      ply: parent.ply + 1,
      iccs,
      chineseTrad,
      chineseSimp,
      comment,
      children: [],
    };

    this.nodes.set(id, node);
    parent.children.push(id);
    this.currentId = id;
    return node;
  }

  goTo(nodeId: string): MoveNode {
    const target = this.nodes.get(nodeId);
    if (!target) {
      throw new Error(`MoveNode "${nodeId}" not found`);
    }
    this.currentId = nodeId;
    return target;
  }

  goToStart(): MoveNode {
    return this.goTo(this.rootId);
  }

  goBack(): MoveNode | null {
    const curr = this.getCurrentNode();
    if (!curr.parentId) return null;
    return this.goTo(curr.parentId);
  }

  goForward(variationIndex = 0): MoveNode | null {
    const curr = this.getCurrentNode();
    const nextId = curr.children[variationIndex];
    if (!nextId) return null;
    return this.goTo(nextId);
  }

  goToMainLineEnd(): MoveNode {
    let curr = this.getCurrentNode();
    while (curr.children.length > 0) {
      curr = this.nodes.get(curr.children[0]!)!;
    }
    this.currentId = curr.id;
    return curr;
  }

  /**
   * Truncates all descendants after `nodeId` (useful when overwriting history in play mode).
   */
  truncateAfter(nodeId: string): void {
    const node = this.nodes.get(nodeId);
    if (!node) return;
    const toDelete = [...node.children];
    node.children = [];

    while (toDelete.length > 0) {
      const id = toDelete.pop()!;
      const target = this.nodes.get(id);
      if (target) {
        toDelete.push(...target.children);
        this.nodes.delete(id);
        if (this.currentId === id) {
          this.currentId = nodeId;
        }
      }
    }
  }

  /**
   * Promotes a child variation to be the main line (index 0) of its parent.
   */
  promoteVariation(nodeId: string): void {
    const node = this.nodes.get(nodeId);
    if (!node || !node.parentId) return;
    const parent = this.nodes.get(node.parentId);
    if (!parent) return;
    const idx = parent.children.indexOf(nodeId);
    if (idx > 0) {
      parent.children.splice(idx, 1);
      parent.children.unshift(nodeId);
    }
  }

  setComment(nodeId: string, comment: string | undefined): void {
    const node = this.nodes.get(nodeId);
    if (node) {
      node.comment = comment;
    }
  }

  setEvaluation(nodeId: string, evaluation: MoveEvaluation): void {
    const node = this.nodes.get(nodeId);
    if (node) {
      node.evaluation = evaluation;
    }
  }

  /**
   * Returns the path of nodes from root to `nodeId` (inclusive).
   */
  getPathTo(nodeId: string = this.currentId): MoveNode[] {
    const path: MoveNode[] = [];
    let curr: MoveNode | undefined = this.nodes.get(nodeId);
    while (curr) {
      path.push(curr);
      curr = curr.parentId ? this.nodes.get(curr.parentId) : undefined;
    }
    path.reverse();
    return path;
  }

  /**
   * Returns all nodes along the main line starting from root (inclusive).
   */
  getMainLine(): MoveNode[] {
    const line: MoveNode[] = [];
    let curr: MoveNode | undefined = this.getRoot();
    while (curr) {
      line.push(curr);
      const nextId: string | undefined = curr.children[0];
      curr = nextId ? this.nodes.get(nextId) : undefined;
    }
    return line;
  }

  /**
   * Returns the full line passing through `nodeId`: root -> `nodeId` followed by
   * its primary continuation (`children[0]`) down to a leaf.
   */
  getActiveLine(nodeId: string = this.currentId): MoveNode[] {
    const line = this.getPathTo(nodeId);
    let curr = line[line.length - 1];
    while (curr && curr.children.length > 0) {
      const nextId: string = curr.children[0]!;
      curr = this.nodes.get(nextId);
      if (curr) {
        line.push(curr);
      }
    }
    return line;
  }

  /**
   * Returns all position hashes from root to current node (for repetition checks).
   */
  getCurrentPositionHashes(): bigint[] {
    return this.getPathTo(this.currentId).map((n) => n.hash);
  }

  /**
   * Returns opponent pieces captured by each side along the path from root to `nodeId`.
   */
  getCapturedPieces(nodeId: string = this.currentId): CapturedPiecesBySide {
    return getCapturedPiecesFromPath(this.getPathTo(nodeId));
  }

  getMoveLabel(node: MoveNode, format: 'iccs' | ChineseScript): string {
    if (format === 'iccs') return node.iccs;
    return format === 'traditional' ? node.chineseTrad : node.chineseSimp;
  }

  /**
   * Returns standard full-move number prefix for `node` (e.g. `"1."` for Red, `"1..."` for Black),
   * derived from its parent position's FEN so custom starting move numbers and Black-to-move setups match.
   */
  getMoveNumberPrefix(node: MoveNode): string {
    if (!node.parentId) return '';
    const parent = this.nodes.get(node.parentId);
    if (!parent) return '';
    const parentBoard = parseFen(parent.fen);
    return parentBoard.turn === 'red'
      ? `${parentBoard.fullMoveNumber}.`
      : `${parentBoard.fullMoveNumber}...`;
  }

  serialize(): SerializedMoveTree {
    const nodesObj: Record<string, SerializedMoveNode> = {};
    for (const [id, node] of this.nodes.entries()) {
      nodesObj[id] = {
        id: node.id,
        parentId: node.parentId,
        move: node.move,
        fen: node.fen,
        ply: node.ply,
        iccs: node.iccs,
        chineseTrad: node.chineseTrad,
        chineseSimp: node.chineseSimp,
        comment: node.comment,
        evaluation: node.evaluation,
        children: [...node.children],
      };
    }
    return {
      rootId: this.rootId,
      currentId: this.currentId,
      nodes: nodesObj,
    };
  }

  static deserialize(data: SerializedMoveTree): MoveTree {
    const rootData = data.nodes[data.rootId];
    if (!rootData) {
      throw new Error('Invalid SerializedMoveTree: missing root node');
    }
    const tree = new MoveTree(rootData.fen);
    tree.nodes.clear();

    let maxNumericId = 0;
    for (const [id, raw] of Object.entries(data.nodes)) {
      const board = parseFen(raw.fen);
      tree.nodes.set(id, {
        ...raw,
        hash: board.hash,
        children: [...raw.children],
      });
      if (id.startsWith('n')) {
        const num = Number.parseInt(id.slice(1), 10);
        if (Number.isFinite(num) && num > maxNumericId) {
          maxNumericId = num;
        }
      }
    }

    tree.nextIdCounter = maxNumericId + 1;
    tree.currentId = tree.nodes.has(data.currentId) ? data.currentId : tree.rootId;
    return tree;
  }
}

export const CAPTURED_PIECE_ORDER: readonly PieceType[] = ['r', 'c', 'n', 'b', 'a', 'p'];

export interface CapturedPieceGroup {
  type: PieceType;
  count: number;
}

export interface CapturedPiecesBySide {
  /** Black pieces captured by Red */
  red: CapturedPieceGroup[];
  /** Red pieces captured by Black */
  black: CapturedPieceGroup[];
}

/**
 * Aggregates opponent pieces captured along a path from root to a target node,
 * grouped by piece type in descending material value order (`r, c, n, b, a, p`).
 */
export function getCapturedPiecesFromPath(path: readonly MoveNode[]): CapturedPiecesBySide {
  const counts: Record<Side, Record<PieceType, number>> = {
    red: { k: 0, a: 0, b: 0, n: 0, r: 0, c: 0, p: 0 },
    black: { k: 0, a: 0, b: 0, n: 0, r: 0, c: 0, p: 0 },
  };

  for (const node of path) {
    const move = node.move;
    if (move?.captured) {
      counts[move.piece.side][move.captured.type] += 1;
    }
  }

  const toGroups = (side: Side): CapturedPieceGroup[] => {
    const groups: CapturedPieceGroup[] = [];
    for (const type of CAPTURED_PIECE_ORDER) {
      const count = counts[side][type];
      if (count > 0) {
        groups.push({ type, count });
      }
    }
    return groups;
  };

  return {
    red: toGroups('red'),
    black: toGroups('black'),
  };
}

export interface MoveRow {
  moveNumber: number;
  red?: MoveNode;
  black?: MoveNode;
}

/**
 * Pairs a move sequence (starting at a base position node at index 0 — either root or
 * a branch's parent node) into Red/Black rows, preserving the base FEN's starting move
 * number and handling Black-to-move starts (e.g. `1. ... | Black`).
 */
export function buildMoveRows(line: readonly MoveNode[]): MoveRow[] {
  if (line.length <= 1) return [];
  const baseBoard = parseFen(line[0]!.fen);
  const startMoveNumber = baseBoard.fullMoveNumber;
  const startsWithBlack = baseBoard.turn === 'black';

  const rows: MoveRow[] = [];
  for (let i = 1; i < line.length; i++) {
    const node = line[i]!;
    const side = node.move?.piece.side;
    const moveNumber =
      startMoveNumber + (startsWithBlack ? Math.floor(i / 2) : Math.floor((i - 1) / 2));

    if (side === 'red') {
      rows.push({ moveNumber, red: node });
    } else {
      const last = rows[rows.length - 1];
      if (last && !last.black && last.moveNumber === moveNumber) {
        last.black = node;
      } else {
        rows.push({ moveNumber, black: node });
      }
    }
  }
  return rows;
}
