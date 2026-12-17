import { describe, expect, it } from 'vitest';
import {
  analyzeRepetition,
  applyMove,
  computeHash,
  createInitialBoard,
  generateLegalMoves,
  getGameStatus,
  isInCheck,
  isInsufficientMaterial,
  makeMoveInPlace,
  parseFen,
  parseIccsMove,
  unmakeMoveInPlace,
} from '@/core/xiangqi';

describe('Xiangqi Rules & Game Termination', () => {
  it('detects checkmate accurately', () => {
    // Black King at e9, Red Rook at a9 (check, covers rank 9), Red Rook at a8 (covers rank 8) -> checkmate!
    const board = parseFen('R3k4/R8/9/9/9/9/9/9/9/3K5 b - - 0 1');
    expect(isInCheck(board, 'black')).toBe(true);
    expect(generateLegalMoves(board)).toHaveLength(0);
    expect(getGameStatus(board)).toEqual({ state: 'checkmate', winner: 'red' });
  });

  it('treats stalemate as a LOSS for the stalemated player (Xiangqi rule)', () => {
    // Black King at d9 (not in check), Red King at e0 (controls file e), Red Rook at a8 (controls rank 8)
    // Black has no legal moves: d8 attacked by rook, e9 blocked by flying general!
    const board = parseFen('3k5/R8/9/9/9/9/9/9/9/4K4 b - - 0 1');
    expect(isInCheck(board, 'black')).toBe(false);
    expect(generateLegalMoves(board)).toHaveLength(0);
    expect(getGameStatus(board)).toEqual({ state: 'stalemate', winner: 'red' });
  });

  it('detects 60-move (120-ply) draw without captures', () => {
    const board = parseFen('4k4/9/9/9/9/9/9/9/9/R3K4 w - - 120 80');
    expect(getGameStatus(board)).toEqual({ state: 'draw', reason: 'sixty-move' });
  });

  it('detects insufficient material when only K/A/B remain', () => {
    const drawBoard = parseFen('2bakab2/9/9/9/9/9/9/9/9/2BAKAB2 w - - 0 1');
    expect(isInsufficientMaterial(drawBoard)).toBe(true);
    expect(getGameStatus(drawBoard)).toEqual({
      state: 'draw',
      reason: 'insufficient-material',
    });

    const winningBoard = parseFen('2bakab2/9/9/9/9/9/4P4/9/9/2BAKAB2 w - - 0 1');
    expect(isInsufficientMaterial(winningBoard)).toBe(false);
    expect(getGameStatus(winningBoard)).toEqual({ state: 'ongoing' });
  });

  it('detects threefold repetition and distinguishes perpetual check', () => {
    // Red Rook on d8 giving perpetual check to Black King on e9/e8 while Red King sits at d0
    let board = parseFen('4k4/3R5/9/9/9/9/9/9/9/3K5 w - - 0 1');
    const hashes: bigint[] = [board.hash];
    const entries: { hash: bigint; movedSide: 'red' | 'black'; gaveCheck: boolean }[] = [
      { hash: board.hash, movedSide: 'black', gaveCheck: false },
    ];

    // Cycle: d8d9+ -> e9e8 -> d9d8+ -> e8e9 (repeated twice to reach 3 occurrences of start)
    const sequence = ['d8d9', 'e9e8', 'd9d8', 'e8e9', 'd8d9', 'e9e8', 'd9d8', 'e8e9'];
    for (const iccs of sequence) {
      const movedSide = board.turn;
      const move = parseIccsMove(board, iccs)!;
      expect(move).not.toBeNull();
      board = applyMove(board, move);
      hashes.push(board.hash);
      entries.push({
        hash: board.hash,
        movedSide,
        gaveCheck: isInCheck(board, board.turn),
      });
    }

    const analysis = analyzeRepetition(entries);
    expect(analysis.occurrences).toBe(3);
    expect(analysis.isThreefold).toBe(true);
    expect(analysis.perpetualCheckBy).toBe('red');
    expect(getGameStatus(board, hashes)).toEqual({
      state: 'draw',
      reason: 'threefold-repetition',
    });
  });

  it('maintains incremental Zobrist hash parity with full recomputation', () => {
    let board = createInitialBoard();
    const moves = ['h2e2', 'h9g7', 'h0g2', 'i9h9', 'i0h0', 'b7b0'];
    for (const iccs of moves) {
      const move = parseIccsMove(board, iccs)!;
      expect(move).not.toBeNull();

      // Check in-place make/unmake
      const hashBefore = board.hash;
      const token = makeMoveInPlace(board, move);
      expect(board.hash).toBe(computeHash(board.squares, board.turn));
      unmakeMoveInPlace(board, token);
      expect(board.hash).toBe(hashBefore);
      expect(board.hash).toBe(computeHash(board.squares, board.turn));

      // Apply immutably
      board = applyMove(board, move);
      expect(board.hash).toBe(computeHash(board.squares, board.turn));
    }
  });
});
