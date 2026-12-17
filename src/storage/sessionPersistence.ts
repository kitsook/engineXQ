import {
  type ActiveSessionSnapshot,
  type SavedGameRecord,
  getDb,
} from './db';

const FALLBACK_SESSION_KEY = 'enginexq.activeSession.fallback';
const FALLBACK_GAMES_KEY = 'enginexq.savedGames.fallback';

function readLocalJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export async function saveActiveSession(snapshot: ActiveSessionSnapshot): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.put('activeSession', snapshot);
    return;
  }
  writeLocalJson(FALLBACK_SESSION_KEY, snapshot);
}

export async function loadActiveSession(): Promise<ActiveSessionSnapshot | null> {
  const db = await getDb();
  if (db) {
    const record = await db.get('activeSession', 'current');
    return record ?? null;
  }
  return readLocalJson<ActiveSessionSnapshot>(FALLBACK_SESSION_KEY);
}

export async function clearActiveSession(): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.delete('activeSession', 'current');
    return;
  }
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(FALLBACK_SESSION_KEY);
  }
}

export async function listSavedGames(): Promise<SavedGameRecord[]> {
  const db = await getDb();
  if (db) {
    const all = await db.getAllFromIndex('savedGames', 'by-updatedAt');
    return all.reverse();
  }
  const fallback = readLocalJson<SavedGameRecord[]>(FALLBACK_GAMES_KEY) ?? [];
  return [...fallback].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveGameRecord(record: SavedGameRecord): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.put('savedGames', record);
    return;
  }
  const existing = readLocalJson<SavedGameRecord[]>(FALLBACK_GAMES_KEY) ?? [];
  const filtered = existing.filter((g) => g.id !== record.id);
  filtered.push(record);
  writeLocalJson(FALLBACK_GAMES_KEY, filtered);
}

export async function getSavedGame(id: string): Promise<SavedGameRecord | null> {
  const db = await getDb();
  if (db) {
    const record = await db.get('savedGames', id);
    return record ?? null;
  }
  const existing = readLocalJson<SavedGameRecord[]>(FALLBACK_GAMES_KEY) ?? [];
  return existing.find((g) => g.id === id) ?? null;
}

export async function deleteSavedGame(id: string): Promise<void> {
  const db = await getDb();
  if (db) {
    await db.delete('savedGames', id);
    return;
  }
  const existing = readLocalJson<SavedGameRecord[]>(FALLBACK_GAMES_KEY) ?? [];
  writeLocalJson(
    FALLBACK_GAMES_KEY,
    existing.filter((g) => g.id !== id),
  );
}
