import { describe, expect, it } from 'vitest';
import {
  INITIAL_FEN,
  createInitialBoard,
  parseFen,
  serializeFen,
  validateFen,
} from '@/core/xiangqi';

describe('Xiangqi FEN Parsing, Serialization & Validation', () => {
  it('round-trips the initial position FEN', () => {
    const board = createInitialBoard();
    expect(serializeFen(board)).toBe(INITIAL_FEN);
    expect(validateFen(INITIAL_FEN).valid).toBe(true);
  });

  it('accepts alternate legacy piece characters (e/E, h/H) and turn character "r"', () => {
    const legacyFen = 'rhea1aehr/4k4/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RHEAKAEHR r - - 0 1';
    const board = parseFen(legacyFen);
    expect(board.turn).toBe('red');
    expect(serializeFen(board)).toBe(
      'rnba1abnr/4k4/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
    );
  });

  it('rejects malformed FEN syntax and wrong file/rank counts', () => {
    expect(validateFen('invalid-fen').valid).toBe(false);
    expect(validateFen('9/9/9 w - - 0 1').valid).toBe(false);
    expect(validateFen('8/9/9/9/9/9/9/9/9/9 w - - 0 1').valid).toBe(false);
  });

  it('flags missing kings, facing generals, and opponent already in check', () => {
    const missingRed = validateFen('4k4/9/9/9/9/9/9/9/9/9 w - - 0 1');
    expect(missingRed.valid).toBe(false);
    expect(missingRed.errors.some((e) => e.code === 'MISSING_RED_KING')).toBe(true);

    const facing = validateFen('4k4/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
    expect(facing.valid).toBe(false);
    expect(facing.errors.some((e) => e.code === 'FLYING_GENERALS')).toBe(true);

    // Red to move, but Black King is already in check from Red Rook
    const oppCheck = validateFen('3Rk4/9/9/9/9/9/9/9/9/4K4 w - - 0 1');
    expect(oppCheck.valid).toBe(false);
    expect(oppCheck.errors.some((e) => e.code === 'OPPONENT_IN_CHECK')).toBe(true);
  });

  it('flags illegal piece placements for kings, advisors, elephants, and pawns', () => {
    // Red King outside palace (a0)
    const kingOut = validateFen('4k4/9/9/9/9/9/9/9/9/K8 w - - 0 1');
    expect(kingOut.errors.some((e) => e.code === 'KING_OUT_OF_PALACE')).toBe(true);

    // Red Advisor on d1 (not one of the 5 diagonal palace intersections)
    const advisorBad = validateFen('4k4/9/9/9/9/9/9/9/3A5/3K5 w - - 0 1');
    expect(advisorBad.errors.some((e) => e.code === 'ADVISOR_OUT_OF_PALACE')).toBe(true);

    // Red Elephant across the river (c6)
    const elephantCrossed = validateFen('4k4/9/9/2B6/9/9/9/9/9/3K5 w - - 0 1');
    expect(elephantCrossed.errors.some((e) => e.code === 'ELEPHANT_INVALID_SQUARE')).toBe(true);

    // Red Pawn behind starting rank (a2) and on even file before crossing river (b3)
    const pawnBack = validateFen('4k4/9/9/9/9/9/9/P8/9/3K5 w - - 0 1');
    expect(pawnBack.errors.some((e) => e.code === 'PAWN_INVALID_RANK')).toBe(true);

    const pawnOffFile = validateFen('4k4/9/9/9/9/9/1P7/9/9/3K5 w - - 0 1');
    expect(pawnOffFile.errors.some((e) => e.code === 'PAWN_INVALID_RANK')).toBe(true);

    // Too many Red rooks (3)
    const tooManyRooks = validateFen('4k4/9/9/9/9/9/9/9/9/RRR1K4 w - - 0 1');
    expect(tooManyRooks.errors.some((e) => e.code === 'TOO_MANY_PIECES')).toBe(true);
  });
});
