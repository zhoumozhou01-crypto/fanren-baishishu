import type { MemorySnapshot } from '../types/game';
import type {
  MemoryCategory,
  MemoryItem,
  MemoryStatus,
  MemoryUpdateInput,
} from '../types/game';

const DB_NAME = 'fanren_baishishu_memory_db';
const DB_VERSION = 1;
const STORE_NAME = 'memories';

const VALID_CATEGORIES: MemoryCategory[] = [
  'character',
  'location',
  'karma',
  'technique',
  'event',
  'vow',
];

// Graceful in-memory fallback when IndexedDB is unavailable (e.g. restricted private mode)
const fallbackStore = new Map<string, MemoryItem>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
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

export function normalizeCategory(raw: unknown): MemoryCategory {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (VALID_CATEGORIES.includes(lower as MemoryCategory)) {
      return lower as MemoryCategory;
    }
    if (lower.includes('人') || lower.includes('友') || lower.includes('敌') || lower.includes('羁绊')) {
      return 'character';
    }
    if (lower.includes('地') || lower.includes('秘境') || lower.includes('城') || lower.includes('坊')) {
      return 'location';
    }
    if (lower.includes('因果') || lower.includes('伏笔') || lower.includes('仇') || lower.includes('世')) {
      return 'karma';
    }
    if (lower.includes('功') || lower.includes('技') || lower.includes('法') || lower.includes('丹') || lower.includes('艺')) {
      return 'technique';
    }
    if (lower.includes('执念') || lower.includes('誓') || lower.includes('志')) {
      return 'vow';
    }
  }
  return 'event';
}

export function normalizeImportance(raw: unknown): 1 | 2 | 3 | 4 | 5 {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return 3;
  if (n <= 1) return 1;
  if (n >= 5) return 5;
  return n as 1 | 2 | 3 | 4 | 5;
}

export function normalizeStatus(raw: unknown): MemoryStatus {
  return raw === 'resolved' ? 'resolved' : 'active';
}

export function sanitizeMemoryItem(raw: Partial<MemoryItem>, saveIdOverride?: string): MemoryItem | null {
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const content = typeof raw.content === 'string' ? raw.content.trim() : '';
  if (!title && !content) return null;

  const now = Date.now();
  const tags = Array.isArray(raw.tags)
    ? Array.from(new Set(raw.tags.map((t) => String(t).trim()).filter(Boolean))).slice(0, 12)
    : [];

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `mem-${now}-${Math.random().toString(36).slice(2, 7)}`,
    saveId: saveIdOverride ?? (typeof raw.saveId === 'string' ? raw.saveId : ''),
    lifeNumber: typeof raw.lifeNumber === 'number' && Number.isFinite(raw.lifeNumber) ? Math.max(1, Math.round(raw.lifeNumber)) : 1,
    category: normalizeCategory(raw.category),
    title: (title || content.slice(0, 18)).slice(0, 48),
    content: (content || title).slice(0, 400),
    tags,
    importance: normalizeImportance(raw.importance),
    pinned: Boolean(raw.pinned),
    status: normalizeStatus(raw.status),
    embedding: Array.isArray(raw.embedding) && raw.embedding.every((x) => typeof x === 'number') ? raw.embedding : null,
    embeddingModel: typeof raw.embeddingModel === 'string' ? raw.embeddingModel : null,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
    ...(typeof raw.sourceTurnId === 'string' && raw.sourceTurnId ? { sourceTurnId: raw.sourceTurnId } : {}),
    ...(typeof raw.resolvedByTurnId === 'string' && raw.resolvedByTurnId ? { resolvedByTurnId: raw.resolvedByTurnId } : {}),
    ...(Array.isArray(raw.previousSnapshots)
      ? {
          previousSnapshots: (raw.previousSnapshots as MemorySnapshot[])
            .filter((sn) => sn && typeof sn === 'object' && typeof sn.turnId === 'string')
            .slice(-MAX_MEMORY_SNAPSHOTS),
        }
      : {}),
  };
}

export async function getMemoriesBySaveId(saveId: string): Promise<MemoryItem[]> {
  if (!saveId) return [];
  const db = await openDb();
  if (!db) {
    return Array.from(fallbackStore.values())
      .filter((m) => m.saveId === saveId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index('by_saveId');
      const req = index.getAll(saveId);
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as MemoryItem[]) : [];
        resolve(list.sort((a, b) => b.updatedAt - a.updatedAt));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function putMemory(item: MemoryItem): Promise<void> {
  const db = await openDb();
  if (!db) {
    fallbackStore.set(item.id, item);
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function putMemoriesBulk(items: MemoryItem[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDb();
  if (!db) {
    for (const item of items) fallbackStore.set(item.id, item);
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of items) store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteMemory(id: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    fallbackStore.delete(id);
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteMemoriesBySaveId(saveId: string): Promise<void> {
  if (!saveId) return;
  const db = await openDb();
  if (!db) {
    for (const [k, v] of fallbackStore.entries()) {
      if (v.saveId === saveId) fallbackStore.delete(k);
    }
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('by_saveId');
      const req = index.getAllKeys(saveId);
      req.onsuccess = () => {
        const keys = Array.isArray(req.result) ? req.result : [];
        for (const key of keys) {
          store.delete(key);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Applies AI-generated memory_updates with deduplication by id or normalized title.
 * Returns the list of newly created or content-modified items for optional background vectorization.
 */
export async function upsertMemoryUpdates(
  saveId: string,
  lifeNumber: number,
  updates: MemoryUpdateInput[],
  turnId?: string
): Promise<MemoryItem[]> {
  if (!saveId || !Array.isArray(updates) || updates.length === 0) return [];

  const existing = await getMemoriesBySaveId(saveId);
  const byId = new Map(existing.map((m) => [m.id, m]));
  const byTitle = new Map(
    existing.map((m) => [m.title.trim().toLowerCase(), m])
  );

  const now = Date.now();
  const toPersist: MemoryItem[] = [];

  for (const raw of updates) {
    if (!raw || typeof raw !== 'object') continue;
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    const content = typeof raw.content === 'string' ? raw.content.trim() : '';
    if (!title && !content) continue;

    const normTitle = (title || content.slice(0, 18)).trim().toLowerCase();
    const matched =
      (raw.id ? byId.get(raw.id) : undefined) ??
      byTitle.get(normTitle);

    const incomingTags = Array.isArray(raw.tags)
      ? raw.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];

    if (matched) {
      const contentChanged = Boolean(content && content !== matched.content);
      const mergedTags = Array.from(new Set([...matched.tags, ...incomingTags])).slice(0, 12);
      const nextStatus = raw.status ? normalizeStatus(raw.status) : matched.status;
      const becameResolved = matched.status !== 'resolved' && nextStatus === 'resolved';
      const updated: MemoryItem = {
        ...matched,
        category: raw.category ? normalizeCategory(raw.category) : matched.category,
        title: title || matched.title,
        content: content || matched.content,
        tags: mergedTags,
        importance:
          raw.importance !== undefined
            ? normalizeImportance(raw.importance)
            : matched.importance,
        status: nextStatus,
        pinned: raw.pinned !== undefined ? Boolean(raw.pinned) : matched.pinned,
        embedding: contentChanged ? null : matched.embedding,
        embeddingModel: contentChanged ? null : matched.embeddingModel,
        updatedAt: now,
      };
      if (becameResolved && turnId) updated.resolvedByTurnId = turnId;
      else if (nextStatus === 'active') delete updated.resolvedByTurnId;
      if (turnId) {
        const changed =
          updated.title !== matched.title ||
          updated.content !== matched.content ||
          updated.category !== matched.category ||
          updated.status !== matched.status ||
          updated.importance !== matched.importance ||
          updated.pinned !== matched.pinned ||
          updated.tags.join('\u0000') !== matched.tags.join('\u0000');
        if (changed) {
          const prevSnaps = Array.isArray(matched.previousSnapshots) ? matched.previousSnapshots : [];
          // 同一回合多次修改同一条记忆时只保留该回合最早的修改前快照
          if (!prevSnaps.some((sn) => sn.turnId === turnId)) {
            const snap: MemorySnapshot = {
              turnId,
              title: matched.title,
              content: matched.content,
              category: matched.category,
              tags: [...matched.tags],
              status: matched.status,
              importance: matched.importance,
              pinned: matched.pinned,
              embedding: matched.embedding,
              embeddingModel: matched.embeddingModel,
              updatedAt: matched.updatedAt,
              ...(matched.resolvedByTurnId ? { resolvedByTurnId: matched.resolvedByTurnId } : {}),
            };
            updated.previousSnapshots = [...prevSnaps, snap].slice(-MAX_MEMORY_SNAPSHOTS);
          }
        }
      }
      byId.set(updated.id, updated);
      byTitle.set(updated.title.trim().toLowerCase(), updated);
      toPersist.push(updated);
    } else {
      const created: MemoryItem = {
        id: `mem-${now}-${Math.random().toString(36).slice(2, 7)}`,
        saveId,
        lifeNumber,
        category: normalizeCategory(raw.category),
        title: (title || content.slice(0, 18)).slice(0, 48),
        content: (content || title).slice(0, 400),
        tags: Array.from(new Set(incomingTags)).slice(0, 12),
        importance: normalizeImportance(raw.importance ?? 3),
        pinned: Boolean(raw.pinned),
        status: normalizeStatus(raw.status),
        embedding: null,
        embeddingModel: null,
        createdAt: now,
        updatedAt: now,
        ...(turnId ? { sourceTurnId: turnId } : {}),
      };
      byId.set(created.id, created);
      byTitle.set(created.title.trim().toLowerCase(), created);
      toPersist.push(created);
    }
  }

  if (toPersist.length > 0) {
    await putMemoriesBulk(toPersist);
  }
  return toPersist;
}

const MAX_MEMORY_SNAPSHOTS = 5;

/** 回滚某回合自动写入的记忆：删除该回合新建的记忆，并把被该回合标记为已了结的既有记忆恢复为 active。 */
export async function rollbackMemoriesByTurnId(
  saveId: string,
  turnId: string
): Promise<{ deleted: number; restored: number }> {
  if (!saveId || !turnId) return { deleted: 0, restored: 0 };
  const all = await getMemoriesBySaveId(saveId);
  let deleted = 0;
  let restored = 0;
  for (const m of all) {
    if (m.sourceTurnId === turnId) {
      await deleteMemory(m.id);
      deleted++;
      continue;
    }
    const snaps = Array.isArray(m.previousSnapshots) ? m.previousSnapshots : [];
    const idx = snaps.findIndex((sn) => sn.turnId === turnId);
    if (idx !== -1) {
      // 还原到该回合修改前的快照；丢弃该快照及其之后的快照
      const sn = snaps[idx];
      const next: MemoryItem = {
        ...m,
        title: sn.title,
        content: sn.content,
        category: sn.category,
        tags: [...sn.tags],
        status: sn.status,
        importance: sn.importance,
        pinned: sn.pinned,
        embedding: sn.embedding ?? null,
        embeddingModel: sn.embeddingModel ?? null,
        updatedAt: Date.now(),
      };
      if (sn.resolvedByTurnId) next.resolvedByTurnId = sn.resolvedByTurnId;
      else delete next.resolvedByTurnId;
      const kept = snaps.slice(0, idx);
      if (kept.length > 0) next.previousSnapshots = kept;
      else delete next.previousSnapshots;
      await putMemory(next);
      restored++;
      continue;
    }
    if (m.resolvedByTurnId === turnId) {
      const next: MemoryItem = { ...m, status: 'active', updatedAt: Date.now() };
      delete next.resolvedByTurnId;
      await putMemory(next);
      restored++;
    }
  }
  return { deleted, restored };
}
