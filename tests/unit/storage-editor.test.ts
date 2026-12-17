import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fromIccsSquare, parsePgn } from '@/core/xiangqi';
import { resetDbConnection, type SavedGameRecord } from '@/storage/db';
import {
  clearActiveSession,
  deleteSavedGame,
  getSavedGame,
  listSavedGames,
  loadActiveSession,
  saveActiveSession,
  saveGameRecord,
} from '@/storage/sessionPersistence';
import { useGameStore } from '@/store/gameStore';

describe('IndexedDB Persistence & Mid-Game Resume', () => {
  beforeEach(async () => {
    await clearActiveSession();
    for (const g of await listSavedGames()) {
      await deleteSavedGame(g.id);
    }
    await resetDbConnection();
    useGameStore.getState().newGame();
  });

  it('persists active mid-game session with variations and resumes exact cursor after reload', async () => {
    const h2 = fromIccsSquare('h2')!;
    const e2 = fromIccsSquare('e2')!;
    const h9 = fromIccsSquare('h9')!;
    const g7 = fromIccsSquare('g7')!;
    const h7 = fromIccsSquare('h7')!;
    const e7 = fromIccsSquare('e7')!;

    useGameStore.getState().setMetadata({ title: 'Club Match', red: 'Alice', black: 'Bob' });
    useGameStore.getState().makeMove(h2, e2);
    useGameStore.getState().makeMove(h9, g7);
    useGameStore.getState().goBack();
    useGameStore.getState().makeMove(h7, e7); // variation branch at ply 2

    const snapshot = useGameStore.getState().toSessionSnapshot();
    await saveActiveSession(snapshot);

    // Simulate closing and reopening the browser tab
    await resetDbConnection();
    useGameStore.getState().newGame();
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(0);

    const loaded = await loadActiveSession();
    expect(loaded).not.toBeNull();
    useGameStore.getState().hydrateFromSession(loaded);

    const state = useGameStore.getState();
    expect(state.hydrated).toBe(true);
    expect(state.resumedNoticeVisible).toBe(true);
    expect(state.tree.getCurrentNode().iccs).toBe('h7e7');
    expect(state.tree.getCurrentNode().ply).toBe(2);
    expect(state.tree.getMainLine()[1]?.children).toHaveLength(2);
    expect(state.metadata.red).toBe('Alice');
    expect(state.metadata.black).toBe('Bob');
  });

  it('does not show resume notice when restoring an untouched initial board', async () => {
    const snapshot = useGameStore.getState().toSessionSnapshot();
    await saveActiveSession(snapshot);

    await resetDbConnection();
    const loaded = await loadActiveSession();
    useGameStore.getState().hydrateFromSession(loaded);

    expect(useGameStore.getState().hydrated).toBe(true);
    expect(useGameStore.getState().resumedNoticeVisible).toBe(false);
  });

  it('saves, lists (newest first), loads, and deletes saved game records', async () => {
    const pgn1 = '[Red "R1"]\n[Black "B1"]\n\n1. 炮二平五 馬8進7 *';
    const parsed1 = parsePgn(pgn1);

    const rec1: SavedGameRecord = {
      id: 'g-1',
      title: 'Game One',
      event: 'Test',
      red: 'R1',
      black: 'B1',
      result: '*',
      initialFen: parsed1.tree.getRoot().fen,
      pgn: pgn1,
      tree: parsed1.tree.serialize(),
      plyCount: 2,
      createdAt: 1000,
      updatedAt: 1000,
    };

    const rec2: SavedGameRecord = {
      ...rec1,
      id: 'g-2',
      title: 'Game Two',
      createdAt: 2000,
      updatedAt: 2000,
    };

    await saveGameRecord(rec1);
    await saveGameRecord(rec2);

    const list = await listSavedGames();
    expect(list.map((g) => g.id)).toEqual(['g-2', 'g-1']);

    const fetched = await getSavedGame('g-1');
    expect(fetched?.title).toBe('Game One');

    await deleteSavedGame('g-2');
    const afterDelete = await listSavedGames();
    expect(afterDelete.map((g) => g.id)).toEqual(['g-1']);
  });

  it('resumes custom starting FEN positions created from Board Editor', async () => {
    const customFen = '3k5/9/9/9/9/9/9/9/3R5/5K3 w - - 0 1';
    useGameStore.getState().newGame(customFen);
    await saveActiveSession(useGameStore.getState().toSessionSnapshot());

    await resetDbConnection();
    useGameStore.getState().newGame();
    useGameStore.getState().hydrateFromSession(await loadActiveSession());

    expect(useGameStore.getState().resumedNoticeVisible).toBe(true);
    expect(useGameStore.getState().tree.getRoot().fen).toBe(customFen);
  });
});
