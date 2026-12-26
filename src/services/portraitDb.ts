/**
 * 立绘图片持久化（独立 IndexedDB：fanren_baishishu_portraits_v1）
 * 按 imageKey = "${saveId}:protagonist:life-${lifeNumber}" 或 "${saveId}:npc:${npcId}" 存储压缩后的 WebP/JPEG data URL（或 CORS 回退外链）
 */

export interface PortraitRecord {
  imageKey: string;
  saveId: string;
  dataUrl: string;
  mimeType: string;
  bytes: number;
  isExternalUrl?: boolean;
  updatedAt: number;
  /** 可选：生成时的原图，点开大图时优先显示。旧记录没有此字段，大图回退显示 dataUrl */
  originalDataUrl?: string;
}

/** 点开大图时使用的图片：有原图用原图，否则用压缩图（兼容旧立绘与外链回退） */
export function portraitLightboxSrc(
  record: Pick<PortraitRecord, 'dataUrl' | 'originalDataUrl' | 'isExternalUrl'> | null | undefined
): string | null {
  if (!record) return null;
  if (!record.isExternalUrl && typeof record.originalDataUrl === 'string' && record.originalDataUrl.startsWith('data:image/')) {
    return record.originalDataUrl;
  }
  return record.dataUrl || null;
}

const DB_NAME = 'fanren_baishishu_portraits_v1';
const DB_VERSION = 1;
const STORE_NAME = 'portraits';

export function protagonistPortraitKey(saveId: string, lifeNumber: number): string {
  return `${saveId}:protagonist:life-${lifeNumber}`;
}

export function npcPortraitKey(saveId: string, npcId: string): string {
  return `${saveId}:npc:${npcId}`;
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
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'imageKey' });
          store.createIndex('by_saveId', 'saveId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function getPortrait(imageKey: string): Promise<PortraitRecord | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(imageKey);
      req.onsuccess = () => resolve((req.result as PortraitRecord) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getPortraitsBySaveId(saveId: string): Promise<Record<string, PortraitRecord>> {
  const db = await openDb();
  if (!db) return {};
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('by_saveId');
      const req = idx.getAll(saveId);
      req.onsuccess = () => {
        const map: Record<string, PortraitRecord> = {};
        const rows = Array.isArray(req.result) ? (req.result as PortraitRecord[]) : [];
        for (const r of rows) {
          if (r?.imageKey) map[r.imageKey] = r;
        }
        resolve(map);
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

function putRecord(db: IDBDatabase, record: PortraitRecord): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function putPortrait(record: PortraitRecord): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const ok = await putRecord(db, record);
  // 原图较大导致写入失败（如空间不足）时，至少保存压缩图，保证立绘不丢
  if (!ok && record.originalDataUrl) {
    const { originalDataUrl: _omit, ...withoutOriginal } = record;
    await putRecord(db, withoutOriginal);
  }
}

export async function deletePortrait(imageKey: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(imageKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deletePortraitsBySaveId(saveId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('by_saveId');
      const req = idx.getAllKeys(saveId);
      req.onsuccess = () => {
        const keys = Array.isArray(req.result) ? req.result : [];
        for (const k of keys) store.delete(k);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
