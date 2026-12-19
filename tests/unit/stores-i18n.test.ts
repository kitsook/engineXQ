import { beforeEach, describe, expect, it } from 'vitest';
import { pointToSquare, squareToPoint } from '@/components/board/boardGeometry';
import en from '@/core/i18n/locales/en.json';
import zhCN from '@/core/i18n/locales/zh-CN.json';
import zhTW from '@/core/i18n/locales/zh-TW.json';
import { BOARD_SIZE, fromIccsSquare } from '@/core/xiangqi';
import { useGameStore } from '@/store/gameStore';
import { useUiStore } from '@/store/uiStore';
import { PIECE_THEME_LIST } from '@/themes/pieceThemes';

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      expect(typeof v, `Key "${full}" must be a non-empty string`).toBe('string');
      expect((v as string).trim().length, `Key "${full}" must not be empty`).toBeGreaterThan(0);
      keys.push(full);
    }
  }
  return keys.sort();
}

describe('Trilingual i18n Locale Parity', () => {
  it('has identical, non-empty translation keys across en, zh-TW, and zh-CN', () => {
    const enKeys = flattenKeys(en);
    const twKeys = flattenKeys(zhTW);
    const cnKeys = flattenKeys(zhCN);

    expect(twKeys).toEqual(enKeys);
    expect(cnKeys).toEqual(enKeys);
  });
});

describe('Board Geometry', () => {
  it('round-trips all 90 squares in normal and flipped orientations', () => {
    for (const flipped of [false, true]) {
      for (let sq = 0; sq < BOARD_SIZE; sq++) {
        const pt = squareToPoint(sq, flipped);
        expect(pointToSquare(pt.x, pt.y, flipped)).toBe(sq);
      }
    }
  });
});

describe('Zustand Game & UI Stores', () => {
  beforeEach(() => {
    useGameStore.getState().newGame();
    useGameStore.getState().setVariationMode('branch');
    useUiStore.getState().setNotationFormat('traditional');
    useUiStore.getState().setLanguage('en');
  });

  it('handles tap-to-select, tap-to-move, undo, redo, and branching variations', () => {
    const h2 = fromIccsSquare('h2')!;
    const e2 = fromIccsSquare('e2')!;
    const h9 = fromIccsSquare('h9')!;
    const g7 = fromIccsSquare('g7')!;
    const h7 = fromIccsSquare('h7')!;
    const e7 = fromIccsSquare('e7')!;

    // Tap Red cannon on h2 -> selects and populates legal moves
    useGameStore.getState().selectSquare(h2);
    expect(useGameStore.getState().selectedSquare).toBe(h2);
    expect(useGameStore.getState().legalMovesForSelected.length).toBe(12);

    // Tap destination e2 -> executes move 炮二平五
    useGameStore.getState().selectSquare(e2);
    expect(useGameStore.getState().selectedSquare).toBeNull();
    expect(useGameStore.getState().board.turn).toBe('black');
    expect(useGameStore.getState().lastMove?.to).toBe(e2);

    // Black plays h9g7
    expect(useGameStore.getState().makeMove(h9, g7)).toBe(true);
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(2);

    // Undo goes back to ply 1; Redo returns to ply 2
    expect(useGameStore.getState().undo()).toBe(true);
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(1);
    expect(useGameStore.getState().redo()).toBe(true);
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(2);

    // Go back to ply 1 and branch with h7e7
    useGameStore.getState().goBack();
    expect(useGameStore.getState().makeMove(h7, e7)).toBe(true);
    const ply1Node = useGameStore.getState().tree.getMainLine()[1]!;
    expect(ply1Node.children).toHaveLength(2);

    // Promote variation
    const varId = ply1Node.children[1]!;
    useGameStore.getState().promoteVariation(varId);
    expect(useGameStore.getState().tree.getMainLine()[2]?.iccs).toBe('h7e7');
  });

  it('overwrites future moves when variationMode is overwrite', () => {
    const h2 = fromIccsSquare('h2')!;
    const e2 = fromIccsSquare('e2')!;
    const h9 = fromIccsSquare('h9')!;
    const g7 = fromIccsSquare('g7')!;
    const h7 = fromIccsSquare('h7')!;
    const e7 = fromIccsSquare('e7')!;

    useGameStore.getState().makeMove(h2, e2);
    useGameStore.getState().makeMove(h9, g7);
    useGameStore.getState().goBack();

    useGameStore.getState().setVariationMode('overwrite');
    useGameStore.getState().makeMove(h7, e7);

    const ply1Node = useGameStore.getState().tree.getMainLine()[1]!;
    expect(ply1Node.children).toHaveLength(1);
    expect(useGameStore.getState().tree.getMainLine()[2]?.iccs).toBe('h7e7');
  });

  it('lists Antique Stone first and uses it as the default piece theme', () => {
    expect(PIECE_THEME_LIST[0]?.id).toBe('ink-seal');
    expect(useUiStore.getState().pieceThemeId).toBe('ink-seal');
  });

  it('keeps piece theme and notation format independent when switching UI language', () => {
    useUiStore.getState().setPieceTheme('traditional-carved');
    useUiStore.getState().setNotationFormat('traditional');

    useUiStore.getState().setLanguage('zh-CN');
    expect(useUiStore.getState().pieceThemeId).toBe('traditional-carved');
    expect(useUiStore.getState().notationFormat).toBe('traditional');

    useUiStore.getState().setNotationFormat('iccs');
    useUiStore.getState().setLanguage('zh-TW');
    expect(useUiStore.getState().notationFormat).toBe('iccs');
    expect(useUiStore.getState().pieceThemeId).toBe('traditional-carved');
  });
});
