import { create } from 'zustand';
import { soundManager } from '@/core/audio/soundEffects';
import {
  INITIAL_FEN,
  MoveTree,
  type BoardState,
  type GameStatus,
  type Move,
  type MoveNode,
  type Side,
  type Square,
  generateLegalMoves,
  getGameStatus,
  isInCheck,
} from '@/core/xiangqi';
import type { ActiveSessionSnapshot, GameMetadata } from '@/storage/db';
import { useUiStore } from './uiStore';

export type VariationMode = 'branch' | 'overwrite';
export type GameActionKind = 'init' | 'move' | 'navigate' | 'reset' | 'idle';

export const DEFAULT_GAME_METADATA: GameMetadata = {
  title: '',
  event: 'EngineXQ',
  red: 'Red',
  black: 'Black',
};

export interface GameStoreState {
  tree: MoveTree;
  /** Incremented whenever tree structure or cursor changes so subscribers update cleanly */
  version: number;
  /** Origin of the latest position change so controllers can distinguish active play from history scrubbing */
  lastAction: GameActionKind;
  board: BoardState;
  currentNodeId: string;
  status: GameStatus;
  inCheckSide: Side | null;
  lastMove: Move | null;
  selectedSquare: Square | null;
  legalMovesForSelected: Move[];
  variationMode: VariationMode;
  metadata: GameMetadata;
  hydrated: boolean;

  selectSquare: (sq: Square) => void;
  clearSelection: () => void;
  makeMove: (from: Square, to: Square) => boolean;
  undo: (steps?: number) => boolean;
  redo: () => boolean;
  goToNode: (nodeId: string) => void;
  goToStart: () => void;
  goBack: () => void;
  goForward: (variationIndex?: number) => void;
  goToEnd: () => void;
  promoteVariation: (nodeId: string) => void;
  setVariationMode: (mode: VariationMode) => void;
  setMetadata: (partial: Partial<GameMetadata>) => void;
  newGame: (initialFen?: string, metadata?: Partial<GameMetadata>) => void;
  loadTree: (tree: MoveTree, metadata?: Partial<GameMetadata>) => void;
  hydrateFromSession: (snapshot: ActiveSessionSnapshot | null) => void;
  markIdle: () => void;
  toSessionSnapshot: () => ActiveSessionSnapshot;
  getMainLine: () => MoveNode[];
  getCurrentNode: () => MoveNode;
}

function computeDerived(tree: MoveTree) {
  const node = tree.getCurrentNode();
  const board = tree.getCurrentBoard();
  const hashes = tree.getCurrentPositionHashes();
  const status = getGameStatus(board, hashes);
  const inCheckSide: Side | null = isInCheck(board, board.turn) ? board.turn : null;
  return {
    board,
    currentNodeId: node.id,
    status,
    inCheckSide,
    lastMove: node.move,
  };
}

function playPositionSound(derived: ReturnType<typeof computeDerived>): void {
  const soundEnabled = useUiStore.getState().soundEnabled;
  if (derived.status.state !== 'ongoing') {
    soundManager.play('gameOver', soundEnabled);
  } else if (derived.inCheckSide !== null) {
    soundManager.play('check', soundEnabled);
  } else if (derived.lastMove?.captured) {
    soundManager.play('capture', soundEnabled);
  } else {
    soundManager.play('move', soundEnabled);
  }
}

function createInitialState(fen: string = INITIAL_FEN, lastAction: GameActionKind = 'init') {
  const tree = new MoveTree(fen);
  return {
    tree,
    version: 0,
    lastAction,
    ...computeDerived(tree),
    selectedSquare: null as Square | null,
    legalMovesForSelected: [] as Move[],
  };
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  ...createInitialState(INITIAL_FEN),
  variationMode: 'branch',
  metadata: { ...DEFAULT_GAME_METADATA },
  hydrated: false,

  clearSelection: () => set({ selectedSquare: null, legalMovesForSelected: [] }),

  selectSquare: (sq) => {
    const { board, status, selectedSquare, legalMovesForSelected, makeMove } = get();
    if (status.state !== 'ongoing') {
      set({ selectedSquare: null, legalMovesForSelected: [] });
      return;
    }

    if (selectedSquare !== null) {
      if (selectedSquare === sq) {
        set({ selectedSquare: null, legalMovesForSelected: [] });
        return;
      }
      const targetMove = legalMovesForSelected.find((m) => m.to === sq);
      if (targetMove) {
        makeMove(selectedSquare, sq);
        return;
      }
    }

    const piece = board.squares[sq];
    if (piece && piece.side === board.turn) {
      const legal = generateLegalMoves(board).filter((m) => m.from === sq);
      if (legal.length > 0) {
        soundManager.warmUp(useUiStore.getState().soundEnabled);
      }
      set({ selectedSquare: sq, legalMovesForSelected: legal });
    } else {
      set({ selectedSquare: null, legalMovesForSelected: [] });
    }
  },

  makeMove: (from, to) => {
    const { tree, board, status, variationMode, version } = get();
    if (status.state !== 'ongoing') return false;

    const legal = generateLegalMoves(board).find((m) => m.from === from && m.to === to);
    if (!legal) return false;

    if (variationMode === 'overwrite') {
      tree.truncateAfter(tree.getCurrentId());
    }

    tree.addMove(legal);
    const derived = computeDerived(tree);

    set({
      version: version + 1,
      lastAction: 'move',
      ...derived,
      selectedSquare: null,
      legalMovesForSelected: [],
    });

    playPositionSound(derived);

    return true;
  },

  undo: (steps = 1) => {
    const { tree, version } = get();
    let moved = false;
    for (let i = 0; i < steps; i++) {
      if (!tree.goBack()) break;
      moved = true;
    }
    if (!moved) return false;
    set({
      version: version + 1,
      lastAction: 'navigate',
      ...computeDerived(tree),
      selectedSquare: null,
      legalMovesForSelected: [],
    });
    soundManager.play('move', useUiStore.getState().soundEnabled);
    return true;
  },

  redo: () => {
    const { tree, version } = get();
    const next = tree.goForward(0);
    if (!next) return false;
    const derived = computeDerived(tree);
    set({
      version: version + 1,
      lastAction: 'navigate',
      ...derived,
      selectedSquare: null,
      legalMovesForSelected: [],
    });
    playPositionSound(derived);
    return true;
  },

  goToNode: (nodeId) => {
    const { tree, version } = get();
    const target = tree.getNode(nodeId);
    if (!target) return;
    const prevNode = tree.getCurrentNode();
    if (target.id === prevNode.id) return;
    tree.goTo(nodeId);
    const derived = computeDerived(tree);
    set({
      version: version + 1,
      lastAction: 'navigate',
      ...derived,
      selectedSquare: null,
      legalMovesForSelected: [],
    });
    if (target.ply < prevNode.ply || !derived.lastMove) {
      soundManager.play('move', useUiStore.getState().soundEnabled);
    } else {
      playPositionSound(derived);
    }
  },

  goToStart: () => {
    const { tree, version } = get();
    const prevId = tree.getCurrentId();
    const rootNode = tree.goToStart();
    if (rootNode.id === prevId) return;
    set({
      version: version + 1,
      lastAction: 'navigate',
      ...computeDerived(tree),
      selectedSquare: null,
      legalMovesForSelected: [],
    });
    soundManager.play('move', useUiStore.getState().soundEnabled);
  },

  goBack: () => {
    get().undo();
  },

  goForward: (variationIndex = 0) => {
    const { tree, version } = get();
    const next = tree.goForward(variationIndex);
    if (!next) return;
    const derived = computeDerived(tree);
    set({
      version: version + 1,
      lastAction: 'navigate',
      ...derived,
      selectedSquare: null,
      legalMovesForSelected: [],
    });
    playPositionSound(derived);
  },

  goToEnd: () => {
    const { tree, version } = get();
    const prevId = tree.getCurrentId();
    const endNode = tree.goToMainLineEnd();
    if (endNode.id === prevId) return;
    const derived = computeDerived(tree);
    set({
      version: version + 1,
      lastAction: 'navigate',
      ...derived,
      selectedSquare: null,
      legalMovesForSelected: [],
    });
    playPositionSound(derived);
  },

  promoteVariation: (nodeId) => {
    const { tree, version } = get();
    tree.promoteVariation(nodeId);
    set({ version: version + 1 });
  },

  setVariationMode: (variationMode) => set((s) => ({ variationMode, version: s.version + 1 })),

  setMetadata: (partial) =>
    set((s) => ({
      metadata: { ...s.metadata, ...partial },
      version: s.version + 1,
    })),

  newGame: (initialFen = INITIAL_FEN, metadata) => {
    const fresh = createInitialState(initialFen, 'reset');
    set((s) => ({
      ...fresh,
      metadata: { ...DEFAULT_GAME_METADATA, ...metadata },
      version: s.version + 1,
    }));
  },

  loadTree: (tree, metadata) => {
    set((s) => ({
      tree,
      lastAction: 'reset',
      ...computeDerived(tree),
      selectedSquare: null,
      legalMovesForSelected: [],
      metadata: metadata ? { ...DEFAULT_GAME_METADATA, ...metadata } : s.metadata,
      version: s.version + 1,
    }));
  },

  hydrateFromSession: (snapshot) => {
    if (!snapshot) {
      set({ hydrated: true });
      return;
    }
    try {
      const restored = MoveTree.deserialize(snapshot.tree);
      set((s) => ({
        tree: restored,
        lastAction: 'init',
        ...computeDerived(restored),
        selectedSquare: null,
        legalMovesForSelected: [],
        variationMode: snapshot.variationMode ?? 'branch',
        metadata: { ...DEFAULT_GAME_METADATA, ...snapshot.metadata },
        hydrated: true,
        version: s.version + 1,
      }));
    } catch {
      set({ hydrated: true });
    }
  },

  markIdle: () => set({ lastAction: 'idle' }),

  toSessionSnapshot: () => {
    const s = get();
    return {
      id: 'current',
      tree: s.tree.serialize(),
      variationMode: s.variationMode,
      metadata: { ...s.metadata },
      updatedAt: Date.now(),
    };
  },

  getMainLine: () => get().tree.getMainLine(),
  getCurrentNode: () => get().tree.getCurrentNode(),
}));
