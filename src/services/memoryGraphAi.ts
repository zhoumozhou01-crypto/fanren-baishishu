import type { ApiConfig, MemoryEdge, MemoryItem } from '../types/game';
import { requestAuxJsonCompletion } from './llmClient';
import { deleteRelationsByIds, getMemoriesBySaveId, getRelationsBySaveId, putMemoriesBulk, putRelationsBulk } from './memoryDb';
import { isPastLifeArchiveMemory, makeEdge } from './memoryGraph';

export const SEMANTIC_EDGE_TEMPERATURE = 0.2;
export const SEMANTIC_EDGE_MAX_TOKENS = 400;
export const SEMANTIC_EDGE_TIMEOUT_MS = 8000;
export const CONSOLIDATE_TEMPERATURE = 0.2;
export const CONSOLIDATE_MAX_TOKENS = 700;
export const CONSOLIDATE_TIMEOUT_MS = 12000;
export const CONSOLIDATE_NEW_MEMORY_THRESHOLD = 15;

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

function consolidateKey(saveId: string, lifeNumber: number): string {
  return `fanren_baishishu_mem_consolidate_v1:${saveId}:${lifeNumber}`;
}

function readConsolidateMark(saveId: string, lifeNumber: number): number {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(consolidateKey(saveId, lifeNumber)) : null;
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeConsolidateMark(saveId: string, lifeNumber: number, count: number): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(consolidateKey(saveId, lifeNumber), String(Math.max(0, count)));
  } catch {
    // ignore
  }
}

/** 转生时清掉本世的整理计数 */
export function clearConsolidateMark(saveId: string, lifeNumber: number): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(consolidateKey(saveId, lifeNumber));
  } catch {
    // ignore
  }
}

export function isActiveMemory(m: MemoryItem, lifeNumber: number): boolean {
  return m.lifeNumber === lifeNumber && m.status === 'active' && !m.supersededBy;
}

function countActive(memories: MemoryItem[], lifeNumber: number): number {
  return memories.filter((m) => isActiveMemory(m, lifeNumber)).length;
}

/** 活跃记忆自上次整理后是否新增满 15 条 */
export async function shouldAutoConsolidate(saveId: string, lifeNumber: number): Promise<boolean> {
  try {
    const all = await getMemoriesBySaveId(saveId);
    const active = countActive(all, lifeNumber);
    const mark = readConsolidateMark(saveId, lifeNumber);
    if (active < mark) {
      // 撤回等原因导致活跃数回落：把基准下调，避免永远达不到阈值
      writeConsolidateMark(saveId, lifeNumber, active);
      return false;
    }
    return active - mark >= CONSOLIDATE_NEW_MEMORY_THRESHOLD;
  } catch {
    return false;
  }
}

interface Triple {
  from: string;
  relation: string;
  to: string;
}

function parseTriples(raw: unknown): Triple[] {
  let arr: unknown = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    arr = o.edges ?? o.relations ?? o.triples ?? o.items ?? [];
  }
  if (!Array.isArray(arr)) return [];
  const out: Triple[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const from = clip(o.from ?? o.fromEntity, 16);
    const to = clip(o.to ?? o.toEntity, 16);
    const relation = clip(o.relation ?? o.rel, 12);
    if (!from || !to || from === to) continue;
    out.push({ from, relation: relation || '关联', to });
    if (out.length >= 12) break;
  }
  return out;
}

async function writeTriples(
  saveId: string,
  lifeNumber: number,
  triples: Triple[],
  sourceTurnId: string | undefined,
  stillValid?: () => boolean
): Promise<MemoryEdge[]> {
  if (triples.length === 0) return [];
  const existing = await getRelationsBySaveId(saveId);
  const ids = new Set(existing.map((e) => e.id));
  const fresh: MemoryEdge[] = [];
  for (const t of triples) {
    const edge = makeEdge({
      saveId,
      from: t.from,
      relation: t.relation,
      to: t.to,
      lifeNumber,
      weight: 1.5,
      sourceTurnId,
    });
    if (!edge || ids.has(edge.id)) continue;
    ids.add(edge.id);
    fresh.push(edge);
  }
  if (fresh.length === 0) return [];
  if (stillValid && !stillValid()) return [];
  await putRelationsBulk(fresh);
  // 写入期间回合被撤回：删掉刚写入的边，避免残留
  if (stillValid && !stillValid()) {
    await deleteRelationsByIds(fresh.map((e) => e.id));
    return [];
  }
  return fresh;
}

const EDGE_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的记忆关系抽取器。请从给定的新增记忆中抽取精准的因果关系三元组。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。格式：{"edges":[{"from":"实体A","relation":"关系","to":"实体B"}]}。' +
  '例如 {"from":"掌柜","relation":"暗中出卖","to":"主角"}。关系用 2~6 个字的动词短语，只写记忆里明确写出的因果，不要臆测；没有明确关系就返回 {"edges":[]}。最多 8 条。';

/**
 * 语义关系抽取：在本地建边之后后台异步调用。
 * 新边挂上 sourceTurnId，撤回该回合时由既有 rollbackMemoriesByTurnId 一并删除。
 */
export async function extractSemanticEdgesInBackground(params: {
  apiConfig: ApiConfig;
  saveId: string;
  lifeNumber: number;
  turnId: string;
  memories: MemoryItem[];
  /** 写入前检查：回合已被撤回或已转生时返回 false，放弃写入 */
  stillValid?: () => boolean;
}): Promise<MemoryEdge[]> {
  try {
    const mems = (params.memories ?? []).filter((m) => m && (m.title || m.content)).slice(0, 8);
    if (mems.length === 0) return [];
    const userPrompt =
      '【新增记忆】\n' +
      mems.map((m) => `- ${clip(m.title, 30)}：${clip(m.content, 140)}${m.entities?.length ? '（实体：' + m.entities.slice(0, 6).join('、') + '）' : ''}`).join('\n') +
      '\n\n请只输出 JSON。';
    const raw = await requestAuxJsonCompletion<unknown>({
      apiConfig: params.apiConfig,
      systemPrompt: EDGE_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: SEMANTIC_EDGE_MAX_TOKENS,
      temperature: SEMANTIC_EDGE_TEMPERATURE,
      timeoutMs: SEMANTIC_EDGE_TIMEOUT_MS,
    });
    if (raw === null) return [];
    if (params.stillValid && !params.stillValid()) return [];
    return await writeTriples(params.saveId, params.lifeNumber, parseTriples(raw), params.turnId, params.stillValid);
  } catch {
    return [];
  }
}

const CONSOLIDATE_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的记忆整理员。下面是按时间排列的活跃记忆。请找出语义重复的旧记忆，或已被后续进展推翻、过时的旧记忆。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。格式：{"supersede":[{"oldId":"被替代的旧记忆ID","byId":"保留的新记忆ID"}],"edges":[{"from":"实体A","relation":"关系","to":"实体B"}]}。' +
  '只在确实重复或确实过时时才标记，宁缺毋滥；置顶记忆不要标记。edges 补充记忆之间明确的因果关系，可为空。没有可整理的就返回 {"supersede":[],"edges":[]}。';

export interface ConsolidateResult {
  ok: boolean;
  superseded: number;
  edgesAdded: number;
}

/**
 * 记忆定期整理：把重复或过时的旧记忆标记 supersededBy（绝不物理删除，可恢复）。
 * sourceTurnId 为触发整理的回合；撤回该回合时这些标记会被既有回滚逻辑还原。手动整理不传。
 */
export async function consolidateMemoriesInBackground(params: {
  apiConfig: ApiConfig;
  saveId: string;
  lifeNumber: number;
  sourceTurnId?: string;
  stillValid?: () => boolean;
}): Promise<ConsolidateResult> {
  const fail: ConsolidateResult = { ok: false, superseded: 0, edgesAdded: 0 };
  try {
    const all = await getMemoriesBySaveId(params.saveId);
    const active = all
      .filter((m) => isActiveMemory(m, params.lifeNumber) && !isPastLifeArchiveMemory(m))
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(-60);
    if (active.length < 2) {
      writeConsolidateMark(params.saveId, params.lifeNumber, countActive(all, params.lifeNumber));
      return { ok: true, superseded: 0, edgesAdded: 0 };
    }
    const userPrompt =
      '【活跃记忆（旧→新）】\n' +
      active
        .map((m) => `- [ID:${m.id}]${m.pinned ? '（置顶）' : ''} ${clip(m.title, 30)}：${clip(m.content, 110)}`)
        .join('\n') +
      '\n\n请只输出 JSON。';
    const raw = await requestAuxJsonCompletion<unknown>({
      apiConfig: params.apiConfig,
      systemPrompt: CONSOLIDATE_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: CONSOLIDATE_MAX_TOKENS,
      temperature: CONSOLIDATE_TEMPERATURE,
      timeoutMs: CONSOLIDATE_TIMEOUT_MS,
    });
    if (raw === null || typeof raw !== 'object') return fail;
    if (params.stillValid && !params.stillValid()) return fail;
    const o = raw as Record<string, unknown>;
    const list = Array.isArray(o.supersede) ? o.supersede : Array.isArray(o.superseded) ? o.superseded : [];
    // 重新读取，避免覆盖整理期间发生的撤回
    const latest = await getMemoriesBySaveId(params.saveId);
    const byId = new Map(latest.map((m) => [m.id, m]));
    const activeIds = new Set(active.map((m) => m.id));
    const changes: MemoryItem[] = [];
    const changedIds = new Set<string>();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const oldId = typeof r.oldId === 'string' ? r.oldId.trim() : typeof r.old_id === 'string' ? r.old_id.trim() : '';
      const byIdRaw = typeof r.byId === 'string' ? r.byId.trim() : typeof r.by_id === 'string' ? r.by_id.trim() : '';
      if (!oldId || !byIdRaw || oldId === byIdRaw) continue;
      if (!activeIds.has(oldId) || !activeIds.has(byIdRaw)) continue;
      const old = byId.get(oldId);
      const newer = byId.get(byIdRaw);
      if (!old || !newer) continue;
      if (old.supersededBy || old.pinned || isPastLifeArchiveMemory(old)) continue;
      if (newer.supersededBy || changedIds.has(byIdRaw)) continue;
      if (old.lifeNumber !== params.lifeNumber || newer.lifeNumber !== params.lifeNumber) continue;
      if (changedIds.has(oldId)) continue;
      const next: MemoryItem = {
        ...old,
        supersededBy: newer.id,
        ...(params.sourceTurnId ? { supersededByTurnId: params.sourceTurnId } : {}),
      };
      if (!params.sourceTurnId) delete next.supersededByTurnId;
      changes.push(next);
      changedIds.add(oldId);
    }
    if (params.stillValid && !params.stillValid()) return fail;
    if (changes.length > 0) await putMemoriesBulk(changes);
    const edges = await writeTriples(
      params.saveId,
      params.lifeNumber,
      parseTriples({ edges: Array.isArray(o.edges) ? o.edges : [] }),
      params.sourceTurnId,
      params.stillValid
    );
    const after = await getMemoriesBySaveId(params.saveId);
    writeConsolidateMark(params.saveId, params.lifeNumber, countActive(after, params.lifeNumber));
    return { ok: true, superseded: changes.length, edgesAdded: edges.length };
  } catch {
    return fail;
  }
}
