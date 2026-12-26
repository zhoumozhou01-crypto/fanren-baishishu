import type { MemorySnapshot } from '../types/game';
import type {
  MemoryCategory,
  MemoryEdge,
  MemoryItem,
  MemoryStatus,
  MemoryUpdateInput,
  MemoryVisibility,
} from '../types/game';
import {
  buildEdgesForMemory,
  extractEntitiesForMemory,
  isPastLifeArchiveMemory,
  normalizeTitleKey,
  shouldAutoSupersede,
  type GraphContext,
} from './memoryGraph';

const DB_NAME = 'fanren_baishishu_memory_db';
/** v2：新增 relations（实体关系图谱）表；memories 表原样保留 */
const DB_VERSION = 2;
const STORE_NAME = 'memories';
const REL_STORE_NAME = 'relations';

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
const fallbackRelations = new Map<string, MemoryEdge>();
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
        if (!db.objectStoreNames.contains(REL_STORE_NAME)) {
          const rel = db.createObjectStore(REL_STORE_NAME, { keyPath: 'id' });
          rel.createIndex('by_saveId', 'saveId', { unique: false });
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


// ───────────────────────── 信息差可见性（秘密 / 知情者 / 公开） ─────────────────────────

/** 归一化可见性；无法识别时返回 undefined（调用方按缺省 public 处理） */
export function normalizeVisibility(raw: unknown): MemoryVisibility | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!v) return undefined;
  if (v === 'secret' || v === 'private' || v.includes('独知') || v.includes('秘密') || v.includes('隐秘')) return 'secret';
  if (v === 'known_by' || v === 'knownby' || v === 'known' || v.includes('知情')) return 'known_by';
  if (v === 'public' || v.includes('公开') || v.includes('周知')) return 'public';
  return undefined;
}

/** 读取记忆的有效可见性（旧记忆缺省 public） */
export function effectiveVisibility(m: { visibility?: unknown } | null | undefined): MemoryVisibility {
  return normalizeVisibility(m?.visibility) ?? 'public';
}

/** 归一化知情者名单：去空白、去重、最多 8 人 */
export function normalizeKnownBy(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[、,，;；\s]+/) : [];
  return Array.from(
    new Set(list.map((x) => String(x ?? '').trim().slice(0, 16)).filter(Boolean))
  ).slice(0, 8);
}

const VISIBILITY_RANK: Record<MemoryVisibility, number> = { secret: 0, known_by: 1, public: 2 };

/**
 * 合并可见性：只允许「升级」（secret → known_by → public），不允许把已公开/已被他人知晓的记忆重新变回秘密，
 * 避免模型偶发输出把旧状态倒退。知情者名单取并集（最多 8 人）。
 */
export function mergeVisibility(
  prev: { visibility?: unknown; knownBy?: unknown },
  incomingVisibility: unknown,
  incomingKnownBy: unknown
): { visibility?: MemoryVisibility; knownBy?: string[] } {
  const prevVis = effectiveVisibility(prev);
  const prevKnown = normalizeKnownBy(prev.knownBy);
  let inVis = normalizeVisibility(incomingVisibility);
  const inKnown = normalizeKnownBy(incomingKnownBy);
  if (!inVis && inKnown.length > 0) inVis = 'known_by';
  let nextVis = prevVis;
  if (inVis && VISIBILITY_RANK[inVis] > VISIBILITY_RANK[prevVis]) nextVis = inVis;
  if (nextVis === 'known_by') {
    const merged = Array.from(new Set([...prevKnown, ...inKnown])).slice(0, 8);
    return merged.length > 0 ? { visibility: 'known_by', knownBy: merged } : { visibility: 'known_by' };
  }
  if (nextVis === 'secret') return { visibility: 'secret' };
  return {};
}

function applyVisibilityFields(target: MemoryItem, v: { visibility?: MemoryVisibility; knownBy?: string[] }): void {
  if (v.visibility && v.visibility !== 'public') target.visibility = v.visibility;
  else delete target.visibility;
  if (v.visibility === 'known_by' && v.knownBy && v.knownBy.length > 0) target.knownBy = [...v.knownBy];
  else delete target.knownBy;
}

function visibilityKey(m: { visibility?: unknown; knownBy?: unknown }): string {
  const vis = effectiveVisibility(m);
  return vis + '|' + (vis === 'known_by' ? normalizeKnownBy(m.knownBy).join('\u0000') : '');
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
    ...(Array.isArray(raw.entities)
      ? {
          entities: Array.from(
            new Set(raw.entities.map((t) => String(t).trim()).filter((t) => t && t.length <= 16))
          ).slice(0, 12),
        }
      : {}),
    ...(typeof raw.supersededBy === 'string' && raw.supersededBy.trim()
      ? { supersededBy: raw.supersededBy.trim() }
      : {}),
    ...(typeof raw.supersededByTurnId === 'string' && raw.supersededByTurnId
      ? { supersededByTurnId: raw.supersededByTurnId }
      : {}),
    ...(() => {
      const vis = normalizeVisibility(raw.visibility);
      if (vis === 'secret') return { visibility: 'secret' as const };
      if (vis === 'known_by') {
        const kb = normalizeKnownBy(raw.knownBy);
        return kb.length > 0 ? { visibility: 'known_by' as const, knownBy: kb } : { visibility: 'known_by' as const };
      }
      return {};
    })(),
  };
}

export function sanitizeMemoryEdge(raw: Partial<MemoryEdge> | null | undefined, saveIdOverride?: string): MemoryEdge | null {
  if (!raw || typeof raw !== 'object') return null;
  const fromEntity = typeof raw.fromEntity === 'string' ? raw.fromEntity.trim() : '';
  const toEntity = typeof raw.toEntity === 'string' ? raw.toEntity.trim() : '';
  if (!fromEntity || !toEntity) return null;
  const saveId = saveIdOverride ?? (typeof raw.saveId === 'string' ? raw.saveId : '');
  const relation = typeof raw.relation === 'string' && raw.relation.trim() ? raw.relation.trim().slice(0, 12) : '关联';
  const lifeNumber =
    typeof raw.lifeNumber === 'number' && Number.isFinite(raw.lifeNumber) ? Math.max(1, Math.round(raw.lifeNumber)) : 1;
  const weight = typeof raw.weight === 'number' && Number.isFinite(raw.weight) ? raw.weight : 1;
  return {
    id:
      typeof raw.id === 'string' && raw.id.trim() && !saveIdOverride
        ? raw.id.trim()
        : `rel:${saveId}:${fromEntity}\u0001${relation}\u0001${toEntity}\u0001${lifeNumber}`,
    saveId,
    fromEntity,
    relation,
    toEntity,
    lifeNumber,
    weight,
    status: raw.status === 'resolved' ? 'resolved' : 'active',
    ...(typeof raw.sourceTurnId === 'string' && raw.sourceTurnId ? { sourceTurnId: raw.sourceTurnId } : {}),
    ...(Array.isArray(raw.sourceMemoryIds)
      ? { sourceMemoryIds: raw.sourceMemoryIds.filter((x): x is string => typeof x === 'string') }
      : {}),
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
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
  await deleteRelationsBySaveId(saveId);
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(GRAPH_MIGRATION_KEY_PREFIX + saveId);
  } catch {
    // ignore
  }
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
  turnId?: string,
  graphContext?: GraphContext
): Promise<MemoryItem[]> {
  if (!saveId || !Array.isArray(updates) || updates.length === 0) return [];

  const ctx = graphContextFor(graphContext);
  // 老存档先补一次本地建图（幂等），保证旧记忆也带实体，便于演进比对
  try {
    await ensureGraphMigrated(saveId, ctx);
  } catch {
    // 建图失败不影响记忆写入
  }
  const existing = await getMemoriesBySaveId(saveId);
  const byId = new Map(existing.map((m) => [m.id, m]));
  const byTitle = new Map(
    existing.map((m) => [m.title.trim().toLowerCase(), m])
  );
  const newEdges: MemoryEdge[] = [];
  const supersedeChanges = new Map<string, MemoryItem>();
  const supersedeJobs: { item: MemoryItem; explicit: unknown }[] = [];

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
      // 信息差：合并可见性与知情者（只升级不倒退）
      applyVisibilityFields(
        updated,
        mergeVisibility(matched, raw.visibility, raw.knownBy ?? raw.known_by)
      );
      const visibilityChanged = visibilityKey(updated) !== visibilityKey(matched);
      if (turnId) {
        const changed =
          updated.title !== matched.title ||
          updated.content !== matched.content ||
          updated.category !== matched.category ||
          updated.status !== matched.status ||
          updated.importance !== matched.importance ||
          updated.pinned !== matched.pinned ||
          updated.tags.join('\u0000') !== matched.tags.join('\u0000') ||
          visibilityChanged;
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
              ...(Array.isArray(matched.entities) ? { entities: [...matched.entities] } : {}),
              ...(effectiveVisibility(matched) !== 'public' ? { visibility: effectiveVisibility(matched) } : {}),
              ...(effectiveVisibility(matched) === 'known_by' && Array.isArray(matched.knownBy)
                ? { knownBy: [...matched.knownBy] }
                : {}),
            };
            updated.previousSnapshots = [...prevSnaps, snap].slice(-MAX_MEMORY_SNAPSHOTS);
          }
        }
      }
      byId.set(updated.id, updated);
      byTitle.set(updated.title.trim().toLowerCase(), updated);
      const withEnts = attachEntities(updated, ctx, raw.entities);
      byId.set(withEnts.id, withEnts);
      toPersist.push(withEnts);
      newEdges.push(...buildEdgesForMemory(withEnts, withEnts.entities ?? [], raw.relations, ctx, turnId));
      if (contentChanged || raw.supersedes) supersedeJobs.push({ item: withEnts, explicit: raw.supersedes });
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
      {
        // 新建记忆：直接采用模型给出的可见性（缺省 public）
        let vis = normalizeVisibility(raw.visibility);
        const kb = normalizeKnownBy(raw.knownBy ?? raw.known_by);
        if (!vis && kb.length > 0) vis = 'known_by';
        applyVisibilityFields(created, { visibility: vis ?? 'public', knownBy: kb });
      }
      byId.set(created.id, created);
      byTitle.set(created.title.trim().toLowerCase(), created);
      const withEnts = attachEntities(created, ctx, raw.entities);
      byId.set(withEnts.id, withEnts);
      toPersist.push(withEnts);
      newEdges.push(...buildEdgesForMemory(withEnts, withEnts.entities ?? [], raw.relations, ctx, turnId));
      supersedeJobs.push({ item: withEnts, explicit: raw.supersedes });
    }
  }

  for (const job of supersedeJobs) {
    applySupersede(byId, job.item, job.explicit, ctx, turnId, supersedeChanges);
  }
  // 本回合新建/修改的条目以 toPersist 为准
  const persistedIds = new Set(toPersist.map((m) => m.id));
  const extra = Array.from(supersedeChanges.values()).filter((m) => !persistedIds.has(m.id));
  const finalPersist = toPersist.map((m) => {
    const sup = supersedeChanges.get(m.id);
    return sup ? { ...m, supersededBy: sup.supersededBy, ...(sup.supersededByTurnId ? { supersededByTurnId: sup.supersededByTurnId } : {}) } : m;
  });

  if (finalPersist.length + extra.length > 0) {
    await putMemoriesBulk([...finalPersist, ...extra]);
  }
  try {
    await mergeRelations(saveId, newEdges);
  } catch {
    // 图谱写入失败不影响记忆
  }
  return finalPersist;
}

const MAX_MEMORY_SNAPSHOTS = 5;

/**
 * 回滚某回合自动写入的记忆：删除该回合新建的记忆，并把被该回合标记为已了结的既有记忆恢复为 active。
 * 同时删除该回合写入的关系边，并还原该回合造成的 supersededBy 标记。
 */
export async function rollbackMemoriesByTurnId(
  saveId: string,
  turnId: string
): Promise<{ deleted: number; restored: number; edgesDeleted: number; supersedeRestored: number }> {
  if (!saveId || !turnId) return { deleted: 0, restored: 0, edgesDeleted: 0, supersedeRestored: 0 };
  const all = await getMemoriesBySaveId(saveId);
  let deleted = 0;
  let restored = 0;
  let supersedeRestored = 0;
  const deletedIds = new Set(all.filter((m) => m.sourceTurnId === turnId).map((m) => m.id));

  // 关系边：删除该回合首次写入的边
  const edges = await getRelationsBySaveId(saveId);
  const edgeIds = edges.filter((e) => e.sourceTurnId === turnId).map((e) => e.id);
  await deleteRelationsBulk(edgeIds);

  const clearSupersede = (m: MemoryItem): MemoryItem => {
    const next = { ...m };
    delete next.supersededBy;
    delete next.supersededByTurnId;
    return next;
  };
  const supersededByThisTurn = (m: MemoryItem) =>
    Boolean(m.supersededBy) &&
    (m.supersededByTurnId === turnId || (m.supersededBy ? deletedIds.has(m.supersededBy) : false));

  for (const m0 of all) {
    if (m0.sourceTurnId === turnId) {
      await deleteMemory(m0.id);
      deleted++;
      continue;
    }
    let m = m0;
    if (supersededByThisTurn(m)) {
      m = clearSupersede(m);
      supersedeRestored++;
      if (!(Array.isArray(m.previousSnapshots) && m.previousSnapshots.some((sn) => sn.turnId === turnId)) && m.resolvedByTurnId !== turnId) {
        await putMemory(m);
        restored++;
        continue;
      }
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
      if (sn.entities) next.entities = [...sn.entities];
      else delete next.entities;
      // 还原该回合修改前的可见性与知情者（旧快照没有该字段时视为 public）
      const snapVis = normalizeVisibility(sn.visibility);
      if (snapVis && snapVis !== 'public') next.visibility = snapVis;
      else delete next.visibility;
      if (snapVis === 'known_by' && Array.isArray(sn.knownBy) && sn.knownBy.length > 0) next.knownBy = [...sn.knownBy];
      else delete next.knownBy;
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
  return { deleted, restored, edgesDeleted: edgeIds.length, supersedeRestored };
}

// ───────────────────────── 实体关系图谱（relations 表） ─────────────────────────

export async function getRelationsBySaveId(saveId: string): Promise<MemoryEdge[]> {
  if (!saveId) return [];
  const db = await openDb();
  if (!db) {
    return Array.from(fallbackRelations.values()).filter((e) => e.saveId === saveId);
  }
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(REL_STORE_NAME)) {
        resolve([]);
        return;
      }
      const tx = db.transaction(REL_STORE_NAME, 'readonly');
      const req = tx.objectStore(REL_STORE_NAME).index('by_saveId').getAll(saveId);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as MemoryEdge[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function putRelationsBulk(edges: MemoryEdge[]): Promise<void> {
  if (edges.length === 0) return;
  const db = await openDb();
  if (!db) {
    for (const e of edges) fallbackRelations.set(e.id, e);
    return;
  }
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(REL_STORE_NAME)) {
        resolve();
        return;
      }
      const tx = db.transaction(REL_STORE_NAME, 'readwrite');
      const store = tx.objectStore(REL_STORE_NAME);
      for (const e of edges) store.put(e);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** 按 ID 删除关系边（后台语义边在回合已被撤回时用于清理） */
export async function deleteRelationsByIds(ids: string[]): Promise<void> {
  await deleteRelationsBulk(ids);
}

async function deleteRelationsBulk(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  if (!db) {
    for (const id of ids) fallbackRelations.delete(id);
    return;
  }
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(REL_STORE_NAME)) {
        resolve();
        return;
      }
      const tx = db.transaction(REL_STORE_NAME, 'readwrite');
      const store = tx.objectStore(REL_STORE_NAME);
      for (const id of ids) store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** 删除某存档的全部关系边（只影响该 saveId） */
export async function deleteRelationsBySaveId(saveId: string): Promise<void> {
  if (!saveId) return;
  const edges = await getRelationsBySaveId(saveId);
  await deleteRelationsBulk(edges.map((e) => e.id));
}

/**
 * 合并写入关系边：已存在的同 ID 边只累加来源记忆、保留原 sourceTurnId（保证撤回时不会误删更早建立的边）。
 */
async function mergeRelations(saveId: string, incoming: MemoryEdge[]): Promise<number> {
  if (incoming.length === 0) return 0;
  const existing = await getRelationsBySaveId(saveId);
  const byId = new Map(existing.map((e) => [e.id, e]));
  const writes = new Map<string, MemoryEdge>();
  let created = 0;
  for (const e of incoming) {
    const prev = writes.get(e.id) ?? byId.get(e.id);
    if (prev) {
      const ids = Array.from(new Set([...(prev.sourceMemoryIds ?? []), ...(e.sourceMemoryIds ?? [])])).slice(-20);
      writes.set(e.id, {
        ...prev,
        weight: Math.max(prev.weight, e.weight),
        status: 'active',
        ...(ids.length > 0 ? { sourceMemoryIds: ids } : {}),
      });
    } else {
      writes.set(e.id, e);
      created++;
    }
  }
  await putRelationsBulk(Array.from(writes.values()));
  return created;
}

function graphContextFor(ctx?: GraphContext): GraphContext {
  return ctx ?? {};
}

/**
 * 为一条记忆补全实体并生成关系边（纯本地）。返回带 entities 的记忆。
 */
function attachEntities(
  m: MemoryItem,
  ctx: GraphContext,
  modelEntities?: unknown
): MemoryItem {
  const ents = extractEntitiesForMemory(m, ctx, modelEntities);
  const merged = Array.from(new Set([...(Array.isArray(modelEntities) ? [] : []), ...ents])).slice(0, 12);
  return { ...m, entities: merged };
}

/**
 * 自动演进去重：把被新记忆替代的旧记忆标记 supersededBy。
 * 显式 supersedes（按旧记忆标题或 ID）优先；否则按保守的实体重叠规则。
 */
function applySupersede(
  pool: Map<string, MemoryItem>,
  newer: MemoryItem,
  explicit: unknown,
  ctx: GraphContext,
  turnId: string | undefined,
  changed: Map<string, MemoryItem>
): void {
  const targets = new Set<string>();
  const explicitList = Array.isArray(explicit) ? explicit : typeof explicit === 'string' ? [explicit] : [];
  for (const t of explicitList) {
    const key = normalizeTitleKey(t);
    if (!key) continue;
    for (const old of pool.values()) {
      if (old.id === newer.id || old.supersededBy) continue;
      if (isPastLifeArchiveMemory(old) || old.pinned) continue;
      // 显式替代也只在同一世内生效，避免抹掉前世记忆
      if (old.lifeNumber !== newer.lifeNumber) continue;
      if (normalizeTitleKey(old.title) === key || old.id === String(t).trim()) targets.add(old.id);
    }
  }
  for (const old of pool.values()) {
    if (targets.has(old.id)) continue;
    if (shouldAutoSupersede(old, newer, ctx)) targets.add(old.id);
  }
  for (const id of targets) {
    const old = pool.get(id);
    if (!old) continue;
    const next: MemoryItem = {
      ...old,
      supersededBy: newer.id,
      ...(turnId ? { supersededByTurnId: turnId } : {}),
    };
    if (!turnId) delete next.supersededByTurnId;
    pool.set(id, next);
    changed.set(id, next);
  }
}

const GRAPH_MIGRATION_KEY_PREFIX = 'fanren_baishishu_graph_migrated_v1:';

function migrationDone(saveId: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(GRAPH_MIGRATION_KEY_PREFIX + saveId) === '1';
  } catch {
    return false;
  }
}

function markMigrationDone(saveId: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(GRAPH_MIGRATION_KEY_PREFIX + saveId, '1');
  } catch {
    // ignore
  }
}

/**
 * 老存档首次加载时的静默建图迁移（幂等、纯本地、零网络请求）：
 * 只给缺少 entities 的记忆补上实体字段，不改动任何记忆的标题、正文、标签等原文；并为这些记忆补建共现关系边。
 * 不执行演进替代，老记忆不会因为迁移而被标记过时。
 */
export async function ensureGraphMigrated(
  saveId: string,
  ctx: GraphContext = {},
  force = false
): Promise<{ migrated: boolean; updatedMemories: number; edges: number }> {
  if (!saveId) return { migrated: false, updatedMemories: 0, edges: 0 };
  if (!force && migrationDone(saveId)) return { migrated: false, updatedMemories: 0, edges: 0 };
  const memories = await getMemoriesBySaveId(saveId);
  const updates: MemoryItem[] = [];
  const edges: MemoryEdge[] = [];
  for (const m of memories) {
    let item = m;
    if (!Array.isArray(m.entities)) {
      item = { ...m, entities: extractEntitiesForMemory(m, ctx) };
      updates.push(item);
    }
    edges.push(...buildEdgesForMemory(item, item.entities ?? [], undefined, ctx, undefined));
  }
  if (updates.length > 0) await putMemoriesBulk(updates);
  const created = await mergeRelations(saveId, edges);
  markMigrationDone(saveId);
  return { migrated: true, updatedMemories: updates.length, edges: created };
}

/**
 * 手动删除一条记忆：同时让被它替代的旧记忆恢复为未替代状态，避免旧记忆永远被隐藏。
 */
export async function deleteMemoryAndRestoreSuperseded(saveId: string, id: string): Promise<void> {
  await deleteMemory(id);
  if (!saveId) return;
  const all = await getMemoriesBySaveId(saveId);
  const restore = all
    .filter((m) => m.supersededBy === id)
    .map((m) => {
      const next = { ...m };
      delete next.supersededBy;
      delete next.supersededByTurnId;
      return next;
    });
  if (restore.length > 0) await putMemoriesBulk(restore);
}
