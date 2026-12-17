import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SerializedMoveTree } from '@/core/xiangqi';
import type { VariationMode } from '@/store/gameStore';

export interface GameMetadata {
  title: string;
  event: string;
  red: string;
  black: string;
}

export interface ActiveSessionSnapshot {
  id: 'current';
  tree: SerializedMoveTree;
  variationMode: VariationMode;
  metadata: GameMetadata;
  updatedAt: number;
}

export interface SavedGameRecord {
  id: string;
  title: string;
  event: string;
  red: string;
  black: string;
  result: string;
  initialFen: string;
  pgn: string;
  tree: SerializedMoveTree;
  plyCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface CachedWeightRecord {
  id: string;
  data: ArrayBuffer;
  size: number;
  updatedAt: number;
}

interface EngineXqDB extends DBSchema {
  activeSession: {
    key: string;
    value: ActiveSessionSnapshot;
  };
  savedGames: {
    key: string;
    value: SavedGameRecord;
    indexes: { 'by-updatedAt': number };
  };
  weights: {
    key: string;
    value: CachedWeightRecord;
  };
}

const DB_NAME = 'enginexq-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<EngineXqDB>> | null = null;

export function hasIndexedDB(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
}

export async function getDb(): Promise<IDBPDatabase<EngineXqDB> | null> {
  if (!hasIndexedDB()) return null;
  if (!dbPromise) {
    dbPromise = openDB<EngineXqDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('activeSession')) {
          db.createObjectStore('activeSession', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('savedGames')) {
          const store = db.createObjectStore('savedGames', { keyPath: 'id' });
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('weights')) {
          db.createObjectStore('weights', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Resets cached DB connection handle (used by unit tests between isolated runs).
 */
export async function resetDbConnection(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
}
