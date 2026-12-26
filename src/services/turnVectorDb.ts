/**
 * 历史回合原文切片与向量。独立 IndexedDB 库，不改动旧记忆库的版本与表结构。
 */

export interface TurnVectorRecord {
  id: string;
  saveId: string;
  turnId: string;
  lifeNumber: number;
  turnIndex: number;
  action: string;
  excerpt: string;
  embedding?: number[] | null;
  embeddingModel?: string | null;
  createdAt: number;
}

const DB_NAME = 'fanren_baishishu_turn_vector_db';
const DB_VERSION = 1;
const STORE_NAME = 'turn_vectors';

const fallbackStore = new Map<string, TurnVectorRecord>();
/** 已撤回 / 已删除的回合，防止迟到的后台写入把它们重新写回来 */
const deletedTurnKeys = new Set<string>();
const deletedSaveIds = new Set<string>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function keyOf(saveId: string, turnId: string): string {
  return saveId + '::' + turnId;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('by_saveId', 'saveId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function isBlocked(saveId: string, turnId: string): boolean {
  return deletedSaveIds.has(saveId) || deletedTurnKeys.has(keyOf(saveId, turnId));
}

export async function getTurnVectorsBySaveId(saveId: string): Promise<TurnVectorRecord[]> {
  try {
    const db = await openDb();
    if (!db) {
      return [...fallbackStore.values()].filter((r) => r.saveId === saveId);
    }
    const tx = db.transaction(STORE_NAME, 'readonly');
    const idx = tx.objectStore(STORE_NAME).index('by_saveId');
    const rows = (await requestToPromise(idx.getAll(saveId))) as TurnVectorRecord[];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export async function getTurnVector(saveId: string, turnId: string): Promise<TurnVectorRecord | null> {
  try {
    const db = await openDb();
    const id = keyOf(saveId, turnId);
    if (!db) return fallbackStore.get(id) ?? null;
    const tx = db.transaction(STORE_NAME, 'readonly');
    const row = (await requestToPromise(tx.objectStore(STORE_NAME).get(id))) as TurnVectorRecord | undefined;
    return row ?? null;
  } catch {
    return null;
  }
}

/** 写入或覆盖一条回合原文。若该回合已被撤回或存档已删除，则不写入并返回 false。 */
export async function putTurnVector(record: TurnVectorRecord): Promise<boolean> {
  if (isBlocked(record.saveId, record.turnId)) return false;
  try {
    const db = await openDb();
    if (!db) {
      fallbackStore.set(record.id, record);
      return true;
    }
    const tx = db.transaction(STORE_NAME, 'readwrite');
    await requestToPromise(tx.objectStore(STORE_NAME).put(record));
    // 写入期间若刚好被撤回，补删一次
    if (isBlocked(record.saveId, record.turnId)) {
      await deleteTurnVectorRecord(record.saveId, record.turnId);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 只更新已存在记录的向量；记录已被删除时不重建。
 */
export async function updateTurnVectorEmbedding(
  saveId: string,
  turnId: string,
  embedding: number[] | null,
  embeddingModel: string | null
): Promise<boolean> {
  if (isBlocked(saveId, turnId)) return false;
  const existing = await getTurnVector(saveId, turnId);
  if (!existing) return false;
  return putTurnVector({ ...existing, embedding, embeddingModel });
}

async function deleteTurnVectorRecord(saveId: string, turnId: string): Promise<void> {
  const id = keyOf(saveId, turnId);
  try {
    const db = await openDb();
    if (!db) {
      fallbackStore.delete(id);
      return;
    }
    const tx = db.transaction(STORE_NAME, 'readwrite');
    await requestToPromise(tx.objectStore(STORE_NAME).delete(id));
  } catch {
    // 删除失败不影响撤回
  }
}

export async function deleteTurnVector(saveId: string, turnId: string): Promise<void> {
  deletedTurnKeys.add(keyOf(saveId, turnId));
  await deleteTurnVectorRecord(saveId, turnId);
}

export async function deleteTurnVectorsBySaveId(saveId: string): Promise<void> {
  deletedSaveIds.add(saveId);
  try {
    const rows = await getTurnVectorsBySaveId(saveId);
    const db = await openDb();
    if (!db) {
      for (const r of rows) fallbackStore.delete(r.id);
      return;
    }
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    await Promise.all(rows.map((r) => requestToPromise(store.delete(r.id))));
  } catch {
    // 忽略
  }
}

export function makeTurnVectorId(saveId: string, turnId: string): string {
  return keyOf(saveId, turnId);
}
