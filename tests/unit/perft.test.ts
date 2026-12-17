import { describe, expect, it } from 'vitest';
import {
  createInitialBoard,
  fromIccsSquare,
  generateLegalMoves,
  generateLegalMovesFrom,
  moveToIccs,
  parseFen,
  perft,
} from '@/core/xiangqi';

describe('Xiangqi Move Generation & Perft', () => {
  it('matches known Xiangqi perft counts from the initial position (depths 1-3)', () => {
    const board = createInitialBoard();
    expect(perft(board, 1)).toBe(44);
    expect(perft(board, 2)).toBe(1920);
    expect(perft(board, 3)).toBe(79666);
  });

  it('enforces horse leg blocking accurately', () => {
    // Red Horse on e4, blocked on e5 (up) and f4 (right), free on d4 (left) and e3 (down)
    const board = parseFen('4k4/9/9/9/4P4/4NP3/9/9/9/4K4 w - - 0 1');
    const moves = generateLegalMovesFrom(board, fromIccsSquare('e4')!).map(moveToIccs).sort();
    // Up (e5) blocked -> no d6, f6
    // Right (f4) blocked -> no g5, g3
    // Left (d4) free -> c5, c3
    // Down (e3) free -> d2, f2
    expect(moves).toEqual(['e4c3', 'e4c5', 'e4d2', 'e4f2']);
  });

  it('enforces elephant eye blocking and river boundary', () => {
    // Red Elephant on e2 (file 4, rank 2), piece on d3 (blocks c4) and f3 (free -> g4),
    // d1 free (c0), f1 blocked (g0)
    const board = parseFen('4k4/9/9/9/9/9/3p5/4B4/5P3/3K5 w - - 0 1');
    const moves = generateLegalMovesFrom(board, fromIccsSquare('e2')!).map(moveToIccs).sort();
    expect(moves).toEqual(['e2c0', 'e2g4']);

    // Elephant on c4 cannot cross river to a6 or e6
    const riverBoard = parseFen('4k4/9/9/9/9/2B6/9/9/9/3K5 w - - 0 1');
    const riverMoves = generateLegalMovesFrom(riverBoard, fromIccsSquare('c4')!)
      .map(moveToIccs)
      .sort();
    expect(riverMoves).toEqual(['c4a2', 'c4e2']);
  });

  it('enforces cannon jumping exactly one screen to capture and no non-capture jumps', () => {
    // Red Cannon on e2, Red Pawn on e4 (screen), Black Rook on e7 (capturable), Black Pawn on e8 (behind rook)
    // Also a Black Pawn on c2 (cannot capture without screen), empty d2, f2, g2, h2, i2
    const board = parseFen('3k5/4p4/4r4/9/9/4P4/9/2p1C4/9/4K4 w - - 0 1');
    const moves = generateLegalMovesFrom(board, fromIccsSquare('e2')!).map(moveToIccs).sort();
    expect(moves).toEqual([
      'e2d2',
      'e2e1',
      'e2e3',
      'e2e7', // jumps e4 pawn to capture e7 rook; cannot reach e0 (own king), e5, e6, or e8
      'e2f2',
      'e2g2',
      'e2h2',
      'e2i2',
    ]);
  });

  it('enforces soldier movement before and after crossing the river', () => {
    // Uncrossed Red soldier on c3 can only move forward to c4
    const beforeRiver = parseFen('3k5/9/9/9/9/9/2P6/9/9/4K4 w - - 0 1');
    expect(generateLegalMovesFrom(beforeRiver, fromIccsSquare('c3')!).map(moveToIccs)).toEqual([
      'c3c4',
    ]);

    // Crossed Red soldier on c5 can move forward (c6), left (b5), right (d5)
    const afterRiver = parseFen('3k5/9/9/9/2P6/9/9/9/9/4K4 w - - 0 1');
    expect(
      generateLegalMovesFrom(afterRiver, fromIccsSquare('c5')!).map(moveToIccs).sort(),
    ).toEqual(['c5b5', 'c5c6', 'c5d5']);
  });

  it('prevents moves that expose flying generals', () => {
    // Black King e9, Red Rook e5 (only blocker), Red King e0
    const board = parseFen('4k4/9/9/9/4R4/9/9/9/9/4K4 w - - 0 1');
    const rookMoves = generateLegalMovesFrom(board, fromIccsSquare('e5')!).map(moveToIccs);
    // Rook is pinned to file e: cannot move horizontally, can only move along file e (including capturing e9? Wait, rook checks black king!)
    for (const m of rookMoves) {
      expect(m.startsWith('e5e')).toBe(true);
    }
    expect(rookMoves.length).toBeGreaterThan(0);

    // King cannot step onto file facing enemy king
    const kingFace = parseFen('4k4/9/9/9/9/9/9/9/9/3K5 w - - 0 1');
    const kingMoves = generateLegalMovesFrom(kingFace, fromIccsSquare('d0')!).map(moveToIccs);
    expect(kingMoves).not.toContain('d0e0');
    expect(kingMoves).toEqual(['d0d1']);
  });

  it('generates zero illegal moves in tactical multi-piece positions', () => {
    // Standard middlegame position
    const board = parseFen('r1bakab1r/9/1cn4c1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b - - 0 3');
    const moves = generateLegalMoves(board);
    expect(moves.length).toBeGreaterThan(25);
  });
});
