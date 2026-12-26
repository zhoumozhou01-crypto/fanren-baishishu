/**
 * 存档主存储（IndexedDB：fanren_baishishu_saves_v1）
 * 完整 SaveSlot[] 存在这里，突破 localStorage 约 5MB 的上限。
 * localStorage 里的旧存档只读不删，作为镜像兜底。
 */
import type { SaveSlot } from '../types/game';

const DB_NAME = 'fanren_baishishu_saves_v1';
const DB_VERSION = 1;
const STORE_NAME = 'saves';
const RECORD_KEY = 'all';

interface SavesRecord {
  key: string;
  slots: SaveSlot[];
  updatedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export type SavesDbRead =
  | { ok: true; found: true; slots: SaveSlot[] }
  | { ok: true; found: false }
  | { ok: false };

/** 读取主存储。found=false 表示从未写入过（区别于写入过空数组）。 */
export async function readSavesFromDb(): Promise<SavesDbRead> {
  const db = await openDb();
  if (!db) return { ok: false };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => {
        const rec = req.result as SavesRecord | undefined;
        if (!rec) {
          resolve({ ok: true, found: false });
          return;
        }
        if (!Array.isArray(rec.slots)) {
          resolve({ ok: false });
          return;
        }
        resolve({ ok: true, found: true, slots: rec.slots });
      };
      req.onerror = () => resolve({ ok: false });
    } catch {
      resolve({ ok: false });
    }
  });
}

export async function writeSavesToDb(slots: SaveSlot[]): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const rec: SavesRecord = { key: RECORD_KEY, slots, updatedAt: Date.now() };
      tx.objectStore(STORE_NAME).put(rec);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
