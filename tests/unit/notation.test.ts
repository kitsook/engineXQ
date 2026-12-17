import { describe, expect, it } from 'vitest';
import {
  applyMove,
  createInitialBoard,
  generateLegalMoves,
  moveToChinese,
  moveToIccs,
  parseChineseMove,
  parseFen,
  parseIccsMove,
} from '@/core/xiangqi';

describe('Xiangqi ICCS & Chinese Notation', () => {
  it('formats and parses classic opening moves in Traditional and Simplified Chinese', () => {
    let board = createInitialBoard();

    // 1. 炮二平五 (h2e2)
    const m1 = parseIccsMove(board, 'h2e2')!;
    expect(moveToChinese(board, m1, 'traditional')).toBe('炮二平五');
    expect(moveToChinese(board, m1, 'simplified')).toBe('炮二平五');
    expect(parseChineseMove(board, '炮二平五')).toEqual(m1);
    board = applyMove(board, m1);

    // 1... 馬8進7 (h9g7 -> file 7 is Black's file 8; g7 is Black's file 7)
    const m2 = parseIccsMove(board, 'h9g7')!;
    expect(moveToChinese(board, m2, 'traditional')).toBe('馬8進7');
    expect(moveToChinese(board, m2, 'simplified')).toBe('马8进7');
    expect(parseChineseMove(board, '馬8進7')).toEqual(m2);
    expect(parseChineseMove(board, '马8进7')).toEqual(m2);
    expect(parseChineseMove(board, '马８进７')).toEqual(m2); // full-width numerals
    board = applyMove(board, m2);

    // 2. 傌二進三 (h0g2)
    const m3 = parseIccsMove(board, 'h0g2')!;
    expect(moveToChinese(board, m3, 'traditional')).toBe('傌二進三');
    expect(moveToChinese(board, m3, 'simplified')).toBe('马二进三');
    expect(parseChineseMove(board, '傌二進三')).toEqual(m3);
    expect(parseChineseMove(board, '马二进三')).toEqual(m3);
  });

  it('disambiguates two pieces of the same type on the same file (前/後)', () => {
    // Two Red Chariots on file 'a' (file 0 = 九): a6 (front) and a2 (back)
    const board = parseFen('4k4/9/9/R8/9/9/9/R8/9/3K5 w - - 0 1');
    const frontRook = parseIccsMove(board, 'a6a7')!;
    const backRook = parseIccsMove(board, 'a2a3')!;

    expect(moveToChinese(board, frontRook, 'traditional')).toBe('前俥進一');
    expect(moveToChinese(board, frontRook, 'simplified')).toBe('前车进一');
    expect(moveToChinese(board, backRook, 'traditional')).toBe('後俥進一');
    expect(moveToChinese(board, backRook, 'simplified')).toBe('后车进一');

    expect(parseChineseMove(board, '前俥進一')).toEqual(frontRook);
    expect(parseChineseMove(board, '后车进一')).toEqual(backRook);
  });

  it('disambiguates three and four pawns on the same file', () => {
    // 3 Red pawns on file 'e' (file 4 = 五): e7 (front), e6 (middle), e5 (back)
    const threePawns = parseFen('3k5/9/4P4/4P4/4P4/9/9/9/9/4K4 w - - 0 1');
    expect(moveToChinese(threePawns, parseIccsMove(threePawns, 'e7d7')!, 'traditional')).toBe(
      '前兵平六',
    );
    expect(moveToChinese(threePawns, parseIccsMove(threePawns, 'e6d6')!, 'traditional')).toBe(
      '中兵平六',
    );
    expect(moveToChinese(threePawns, parseIccsMove(threePawns, 'e5d5')!, 'traditional')).toBe(
      '後兵平六',
    );
    expect(moveToIccs(parseChineseMove(threePawns, '中兵平六')!)).toBe('e6d6');

    // 4 Red pawns on file 'e': e8, e7, e6, e5
    const fourPawns = parseFen('3k5/4P4/4P4/4P4/4P4/9/9/9/9/4K4 w - - 0 1');
    expect(moveToChinese(fourPawns, parseIccsMove(fourPawns, 'e8d8')!, 'traditional')).toBe(
      '一兵平六',
    );
    expect(moveToChinese(fourPawns, parseIccsMove(fourPawns, 'e7d7')!, 'traditional')).toBe(
      '二兵平六',
    );
    expect(moveToChinese(fourPawns, parseIccsMove(fourPawns, 'e6d6')!, 'traditional')).toBe(
      '三兵平六',
    );
    expect(moveToChinese(fourPawns, parseIccsMove(fourPawns, 'e5d5')!, 'traditional')).toBe(
      '四兵平六',
    );
    expect(moveToIccs(parseChineseMove(fourPawns, '三兵平六')!)).toBe('e6d6');
  });

  it('disambiguates multi-column stacked pawns (前三進一 / 後三平四)', () => {
    // 2 Red pawns on file 'g' (三): g6, g5; AND 2 Red pawns on file 'c' (七): c6, c5
    const multiCol = parseFen('3k5/9/9/2P3P2/2P3P2/9/9/9/9/4K4 w - - 0 1');
    const frontG = parseIccsMove(multiCol, 'g6g7')!;
    const backG = parseIccsMove(multiCol, 'g5f5')!;
    const frontC = parseIccsMove(multiCol, 'c6c7')!;

    expect(moveToChinese(multiCol, frontG, 'traditional')).toBe('前三進一');
    expect(moveToChinese(multiCol, backG, 'traditional')).toBe('後三平四');
    expect(moveToChinese(multiCol, frontC, 'simplified')).toBe('前七进一');

    expect(parseChineseMove(multiCol, '前三進一')).toEqual(frontG);
    expect(parseChineseMove(multiCol, '后三平四')).toEqual(backG);
    expect(parseChineseMove(multiCol, '前七进一')).toEqual(frontC);
  });

  it('round-trips every legal move in complex positions without ambiguity', () => {
    const fens = [
      'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
      'r1bakab1r/9/1cn4c1/p1p1p1p1p/9/2P6/P3P1P1P/1C2C1N2/9/RNBAKAB1R b - - 0 3',
      // Stacked legal Advisors (d2 & d0), stacked legal Elephants (c4 & c0), multi-column stacked Pawns
      '3k5/9/3a5/2P3P2/2P3P2/2B6/9/3A5/9/2BAK4 w - - 0 1',
    ];

    for (const fen of fens) {
      const board = parseFen(fen);
      for (const move of generateLegalMoves(board)) {
        const trad = moveToChinese(board, move, 'traditional');
        const simp = moveToChinese(board, move, 'simplified');
        const parsedTrad = parseChineseMove(board, trad);
        const parsedSimp = parseChineseMove(board, simp);

        expect(parsedTrad, `Failed trad round-trip for ${moveToIccs(move)} (${trad})`).toEqual(move);
        expect(parsedSimp, `Failed simp round-trip for ${moveToIccs(move)} (${simp})`).toEqual(move);
      }
    }
  });
});
