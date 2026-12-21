import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromIccsSquare, parsePgn } from '@/core/xiangqi';
import { formatCacheBytes, getEngineCacheStats } from '@/engines';
import { getDb, resetDbConnection, type SavedGameRecord } from '@/storage/db';
import {
  clearActiveSession,
  deleteSavedGame,
  getSavedGame,
  listSavedGames,
  loadActiveSession,
  saveActiveSession,
  saveGameRecord,
} from '@/storage/sessionPersistence';
import { useAnalysisStore } from '@/store/analysisStore';
import {
  clearEngineCache,
  confirmClearEngineCacheIfOffline,
} from '@/store/engineCacheActions';
import { useEngineStore } from '@/store/engineStore';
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
    expect(state.tree.getCurrentNode().iccs).toBe('h7e7');
    expect(state.tree.getCurrentNode().ply).toBe(2);
    expect(state.tree.getMainLine()[1]?.children).toHaveLength(2);
    expect(state.metadata.red).toBe('Alice');
    expect(state.metadata.black).toBe('Bob');
  });

  it('hydrates cleanly when restoring an untouched initial board', async () => {
    const snapshot = useGameStore.getState().toSessionSnapshot();
    await saveActiveSession(snapshot);

    await resetDbConnection();
    const loaded = await loadActiveSession();
    useGameStore.getState().hydrateFromSession(loaded);

    expect(useGameStore.getState().hydrated).toBe(true);
    expect(useGameStore.getState().tree.getCurrentNode().ply).toBe(0);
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

    expect(useGameStore.getState().hydrated).toBe(true);
    expect(useGameStore.getState().tree.getRoot().fen).toBe(customFen);
  });
});

describe('Engine Cache Inspection & Manual Clearing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(async () => {
    await clearActiveSession();
    for (const g of await listSavedGames()) {
      await deleteSavedGame(g.id);
    }
    const db = await getDb();
    await db?.clear('weights');
    await resetDbConnection();
    useGameStore.getState().newGame();
  });

  it('formats cached byte sizes cleanly for UI badges', () => {
    expect(formatCacheBytes(0)).toBe('0 MB');
    expect(formatCacheBytes(512)).toBe('1 KB');
    expect(formatCacheBytes(256 * 1024)).toBe('256 KB');
    expect(formatCacheBytes(48.4 * 1048576)).toBe('48.4 MB');
  });

  it('inspects and clears only engine caches while preserving saved games, active session, and library caches', async () => {
    // 1. Persist an active session and a saved game
    const pgn = '[Red "R"]\n[Black "B"]\n\n1. 炮二平五 馬8進7 *';
    const parsed = parsePgn(pgn);
    useGameStore.getState().makeMove(fromIccsSquare('h2')!, fromIccsSquare('e2')!);
    await saveActiveSession(useGameStore.getState().toSessionSnapshot());
    await saveGameRecord({
      id: 'keep-game',
      title: 'Keep Me',
      event: 'Test',
      red: 'R',
      black: 'B',
      result: '*',
      initialFen: parsed.tree.getRoot().fen,
      pgn,
      tree: parsed.tree.serialize(),
      plyCount: 2,
      createdAt: 1000,
      updatedAt: 1000,
    });

    // 2. Seed IndexedDB weights (including an orphaned/corrupted entry)
    const db = (await getDb())!;
    await db.put('weights', {
      id: 'pikafish-nnue-2026-09-06',
      data: new ArrayBuffer(1024 * 1024),
      size: 1024 * 1024,
      updatedAt: Date.now(),
    });
    await db.put('weights', {
      id: 'fairy-stockfish-xiangqi-nnue-c07e94a5c7cb',
      data: new ArrayBuffer(0),
      size: 0,
      updatedAt: Date.now(),
    });

    // 3. Mock Cache Storage with engine, legacy engine, library, and workbox caches
    const store = new Map<string, Map<string, Response>>([
      [
        'enginexq-engine-assets-v1',
        new Map([
          [
            'https://example.test/engines/pikafish/pikafish.wasm',
            new Response(new Uint8Array(2048), { headers: { 'content-length': '2048' } }),
          ],
          [
            'https://example.test/engines/pikafish/pikafish.js',
            new Response('var Pikafish = {};', { headers: { 'content-length': '512' } }),
          ],
        ]),
      ],
      [
        'enginexq-pikafish-assets-v0',
        new Map([
          [
            'https://example.test/engines/pikafish/old.wasm',
            new Response(new Uint8Array(1024), { headers: { 'content-length': '1024' } }),
          ],
        ]),
      ],
      [
        'enginexq-library-v3',
        new Map([
          ['https://example.test/library/catalog.json', new Response('{}')],
        ]),
      ],
      [
        'workbox-precache-v2-https://example.test/',
        new Map([
          ['https://example.test/index.html', new Response('<html></html>')],
        ]),
      ],
    ]);

    vi.stubGlobal('caches', {
      keys: async () => Array.from(store.keys()),
      open: async (name: string) => {
        const entries = store.get(name) ?? new Map<string, Response>();
        return {
          keys: async () => Array.from(entries.keys()).map((u) => new Request(u)),
          match: async (req: Request | string) => {
            const url = typeof req === 'string' ? req : req.url;
            return entries.get(url);
          },
        };
      },
      delete: async (name: string) => store.delete(name),
    });

    // Stats should count both weights and engine asset caches, ignoring library/workbox caches
    const before = await getEngineCacheStats();
    expect(before).toEqual({
      weightCount: 2,
      weightBytes: 1024 * 1024,
      assetEntryCount: 3,
      assetBytes: 3584,
      totalBytes: 1024 * 1024 + 3584,
      hasCachedData: true,
    });

    // Simulate active error & running engine/analysis state
    useEngineStore.setState({
      mvmPlaying: true,
      engineError: { engineId: 'pikafish-wasm', message: 'Corrupted NNUE' },
    });
    useAnalysisStore.setState({
      enabled: true,
      analysisError: { engineId: 'fairy-stockfish-wasm', message: 'Eval failed', source: 'live' },
    });

    // Execute coordinated clear
    const result = await clearEngineCache();
    expect(result).toEqual({ weightsCleared: 2, assetCachesCleared: 2 });

    // Engine caches should be completely empty
    const after = await getEngineCacheStats();
    expect(after).toEqual({
      weightCount: 0,
      weightBytes: 0,
      assetEntryCount: 0,
      assetBytes: 0,
      totalBytes: 0,
      hasCachedData: false,
    });

    // Non-engine Cache Storage caches remain untouched
    expect(Array.from(store.keys())).toEqual([
      'enginexq-library-v3',
      'workbox-precache-v2-https://example.test/',
    ]);

    // User data in IndexedDB remains untouched
    expect((await loadActiveSession())?.tree.currentId).not.toBe('root');
    expect((await getSavedGame('keep-game'))?.title).toBe('Keep Me');

    // Runtime store states & error banners cleared
    expect(useEngineStore.getState().mvmPlaying).toBe(false);
    expect(useEngineStore.getState().engineError).toBeNull();
    expect(useAnalysisStore.getState().enabled).toBe(false);
    expect(useAnalysisStore.getState().analysisError).toBeNull();
  });

  it('prompts for confirmation before clearing engine cache only when offline', () => {
    const confirmMock = vi.fn().mockReturnValue(false);
    vi.stubGlobal('window', { confirm: confirmMock });
    vi.stubGlobal('navigator', { onLine: true });

    expect(confirmClearEngineCacheIfOffline('Offline warning')).toBe(true);
    expect(confirmMock).not.toHaveBeenCalled();

    vi.stubGlobal('navigator', { onLine: false });
    expect(confirmClearEngineCacheIfOffline('Offline warning')).toBe(false);
    expect(confirmMock).toHaveBeenCalledWith('Offline warning');

    confirmMock.mockReturnValue(true);
    expect(confirmClearEngineCacheIfOffline('Offline warning')).toBe(true);
  });
});
