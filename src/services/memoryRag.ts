import { formatHttpError } from './llmClient';
import { fetchWithNativeFallback } from './nativeFetch';
import { getRelationsBySaveId, putMemory } from './memoryDb';
import {
  buildRelationLines,
  collectKnownEntities,
  entitiesOf,
  expandOneHop,
  isBroadEntity,
  matchEntitiesInText,
  type GraphContext,
  type GraphExpansion,
  extractEntitiesForMemory,
} from './memoryGraph';
import type { MemoryEdge } from '../types/game';
import type {
  ApiConfig,
  CharacterState,
  EmbeddingConfig,
  EmbeddingProtocol,
  MemoryCategory,
  MemoryItem,
  MemoryRecallSnapshot,
  RecalledTurnExcerpt,
  SettlementData,
} from '../types/game';
import { getTurnVectorsBySaveId, type TurnVectorRecord } from './turnVectorDb';

export interface EmbeddingPreset {
  id: string;
  name: string;
  protocol: EmbeddingProtocol;
  baseUrl: string;
  models: string[];
  note: string;
}

export const EMBEDDING_PRESETS: EmbeddingPreset[] = [
  {
    id: 'siliconflow',
    name: 'SiliconFlow (BGE-M3)',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    models: ['BAAI/bge-m3', 'BAAI/bge-large-zh-v1.5'],
    note: '中文语义检索极强，OpenAI 兼容 /embeddings 协议',
  },
  {
    id: 'openai',
    name: 'OpenAI Embeddings',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    models: ['text-embedding-3-small', 'text-embedding-3-large'],
    note: 'OpenAI 官方向量模型，支持多语言语义检索',
  },
  {
    id: 'gemini',
    name: 'Google Gemini 原生',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: ['text-embedding-004', 'gemini-embedding-001'],
    note: 'Google 原生 embedContent 协议',
  },
  {
    id: 'custom',
    name: '自定义中转站',
    protocol: 'openai',
    baseUrl: 'https://your-relay.example.com/v1',
    models: ['BAAI/bge-m3', 'text-embedding-3-small'],
    note: '任意支持 /embeddings 的中转站或自建服务',
  },
];

export const MEMORY_CATEGORY_META: Record<
  MemoryCategory,
  { label: string; shortLabel: string }
> = {
  character: { label: '人物羁绊', shortLabel: '人物' },
  location: { label: '地点秘境', shortLabel: '地点' },
  karma: { label: '跨世因果', shortLabel: '因果' },
  technique: { label: '功法机缘', shortLabel: '功法' },
  event: { label: '世间大事', shortLabel: '大事' },
  vow: { label: '个人执念', shortLabel: '执念' },
};

export const MEMORY_CATEGORIES_LIST: MemoryCategory[] = [
  'character',
  'location',
  'karma',
  'technique',
  'event',
  'vow',
];

export const DEFAULT_EMBEDDING_CONFIG: EmbeddingConfig = {
  enabled: false,
  presetId: 'siliconflow',
  protocol: 'openai',
  reuseMainCredentials: true,
  baseUrl: 'https://api.siliconflow.cn/v1',
  apiKey: '',
  model: 'BAAI/bge-m3',
  topK: 5,
  recentTurns: 6,
};

function trimSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function resolveEmbeddingCredentials(apiConfig: ApiConfig): {
  protocol: EmbeddingProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
} {
  const emb = apiConfig.embedding ?? DEFAULT_EMBEDDING_CONFIG;
  if (emb.reuseMainCredentials) {
    return {
      protocol: emb.protocol,
      baseUrl:
        emb.protocol === 'gemini' && apiConfig.protocol !== 'gemini'
          ? emb.baseUrl || 'https://generativelanguage.googleapis.com/v1beta'
          : apiConfig.baseUrl || emb.baseUrl,
      apiKey: apiConfig.apiKey || emb.apiKey,
      model: emb.model,
    };
  }
  return {
    protocol: emb.protocol,
    baseUrl: emb.baseUrl,
    apiKey: emb.apiKey,
    model: emb.model,
  };
}

export function hasUsableEmbeddingConfig(apiConfig: ApiConfig): boolean {
  const emb = apiConfig.embedding ?? DEFAULT_EMBEDDING_CONFIG;
  if (!emb.enabled) return false;
  const creds = resolveEmbeddingCredentials(apiConfig);
  return Boolean(creds.apiKey.trim() && creds.baseUrl.trim() && creds.model.trim());
}

export function buildMemoryTextForEmbedding(item: Pick<MemoryItem, 'title' | 'content' | 'tags' | 'category' | 'lifeNumber'>): string {
  const catLabel = MEMORY_CATEGORY_META[item.category]?.label ?? '记事';
  const tagsPart = item.tags.length > 0 ? ` 关键词：${item.tags.join('、')}` : '';
  return `第${item.lifeNumber}世 ${catLabel} ${item.title}：${item.content}${tagsPart}`;
}

export async function fetchEmbeddingVector(
  apiConfig: ApiConfig,
  text: string,
  timeoutMs = 7500,
  externalSignal?: AbortSignal
): Promise<number[]> {
  const creds = resolveEmbeddingCredentials(apiConfig);
  if (!creds.apiKey.trim()) {
    throw new Error('尚未填写向量接口 API Key。');
  }
  if (!creds.model.trim()) {
    throw new Error('请填写向量模型名称。');
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (creds.protocol === 'gemini') {
      const base = trimSlash(creds.baseUrl || 'https://generativelanguage.googleapis.com/v1beta');
      const modelId = creds.model.trim().replace(/^models\//, '');
      const url = `${base}/models/${encodeURIComponent(modelId)}:embedContent?key=${encodeURIComponent(creds.apiKey.trim())}`;
      const resp = await fetchWithNativeFallback(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: `models/${modelId}`,
            content: { parts: [{ text }] },
          }),
          signal: controller.signal,
        },
        { connectTimeout: Math.min(timeoutMs, 10000), readTimeout: timeoutMs }
      );
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(formatHttpError(resp.status, errText, resp.statusText));
      }
      const json = await resp.json();
      const values = json?.embedding?.values;
      if (!Array.isArray(values) || values.length === 0) {
        throw new Error('Gemini 向量接口返回数据中未包含有效的 embedding.values 数组。');
      }
      return values.map(Number);
    } else {
      const url = `${trimSlash(creds.baseUrl)}/embeddings`;
      const resp = await fetchWithNativeFallback(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${creds.apiKey.trim()}`,
          },
          body: JSON.stringify({
            model: creds.model.trim(),
            input: text,
          }),
          signal: controller.signal,
        },
        { connectTimeout: Math.min(timeoutMs, 10000), readTimeout: timeoutMs }
      );
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        throw new Error(formatHttpError(resp.status, errText, resp.statusText));
      }
      const json = await resp.json();
      const vec = json?.data?.[0]?.embedding;
      if (!Array.isArray(vec) || vec.length === 0) {
        throw new Error('向量接口返回数据中未包含有效的 data[0].embedding 数组。');
      }
      return vec.map(Number);
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('向量接口请求超时或已中止。');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function testEmbeddingConnection(
  apiConfig: ApiConfig
): Promise<{ ok: boolean; latencyMs: number; dimensions?: number; message: string }> {
  const start = performance.now();
  try {
    const vec = await fetchEmbeddingVector(apiConfig, '凡人百世书：青云集坊市与百世因果测试', 15000);
    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: true,
      latencyMs,
      dimensions: vec.length,
      message: `连通成功 · 向量维度 ${vec.length} · ${latencyMs} ms`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs,
      message: msg.startsWith('HTTP ')
        ? msg
        : `向量接口测试失败：${msg}`,
    };
  }
}

/**
 * Chinese 2-gram + alphanumeric word tokenizer for lexical similarity fallback & hybrid boost.
 */
export function extractTokens(text: string): Set<string> {
  const cleaned = (text || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim();
  const tokens = new Set<string>();
  if (!cleaned) return tokens;

  // Latin/number words
  const words = cleaned.match(/[a-z0-9]{2,}/g);
  if (words) {
    for (const w of words) tokens.add(w);
  }

  // CJK segments -> 2-grams (plus single char if segment length === 1)
  const cjkSegments = cleaned.match(/[\u4e00-\u9fff]+/g);
  if (cjkSegments) {
    for (const seg of cjkSegments) {
      if (seg.length === 1) {
        tokens.add(seg);
      } else {
        for (let i = 0; i < seg.length - 1; i++) {
          tokens.add(seg.slice(i, i + 2));
        }
        if (seg.length <= 4) tokens.add(seg);
      }
    }
  }
  return tokens;
}

export function computeKeywordOverlap(query: string, item: MemoryItem): number {
  const qTokens = extractTokens(query);
  if (qTokens.size === 0) return 0;

  const docText = `${item.title} ${item.content} ${item.tags.join(' ')}`;
  const dTokens = extractTokens(docText);
  if (dTokens.size === 0) return 0;

  let hitCount = 0;
  for (const t of qTokens) {
    if (dTokens.has(t)) hitCount++;
  }

  // Extra boost for exact tag or title substring hit
  const qLower = query.toLowerCase();
  let exactBonus = 0;
  if (item.title.trim() && qLower.includes(item.title.trim().toLowerCase())) {
    exactBonus += 0.35;
  }
  for (const tag of item.tags) {
    const t = tag.trim().toLowerCase();
    if (t.length >= 2 && qLower.includes(t)) {
      exactBonus += 0.22;
    }
  }

  const baseOverlap = hitCount / Math.max(1, Math.min(qTokens.size, 18));
  return Math.min(1, baseOverlap + exactBonus);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  const raw = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  // Clamp to [0, 1] for intuitive scoring
  return Math.max(0, Math.min(1, raw));
}

function computeRecencyOrCrossLifeBonus(item: MemoryItem, currentLifeNumber: number, now: number): number {
  const ageHours = Math.max(0, (now - item.updatedAt) / (1000 * 60 * 60));
  const recency = Math.exp(-ageHours / 72); // decays gently over ~3 days
  // Cross-life echo bonus for high-importance karma/character memories from past lives
  const crossLifeBonus =
    item.lifeNumber < currentLifeNumber && item.importance >= 4 && (item.category === 'karma' || item.category === 'character' || item.category === 'location')
      ? 0.85
      : 0;
  return Math.max(recency, crossLifeBonus);
}

export interface ScoredMemoryItem {
  item: MemoryItem;
  score: number;
  /** 不含图谱加分的原始相关度（0~1），用于界面显示 */
  baseScore?: number;
}

export interface MemoryRetrievalResult {
  engine: 'vector' | 'lexical';
  fallbackReason?: string;
  pinned: MemoryItem[];
  recalled: ScoredMemoryItem[];
  snapshot: MemoryRecallSnapshot;
  /** 与本回合相关的精简图谱关系链（最多 6 条），注入提示词 */
  relationLines: string[];
  /** 双路召回：捞回的往昔剧情原文片段（最多 2 段） */
  excerpts?: RecalledTurnExcerpt[];
  /** 本回合记忆检索实际得到的查询向量；未请求或失败时为 null */
  queryVector: number[] | null;
}

export interface GraphRetrievalInfo {
  relations?: MemoryEdge[];
  saveId?: string;
  graphContext?: GraphContext;
  /** 当前地域 */
  region?: string;
}

/**
 * 阶段 1：纯本地实体命中 + 1 跳图谱扩散（不发任何请求）。
 */
export function computeGraphExpansion(
  memories: MemoryItem[],
  edges: MemoryEdge[],
  queryText: string,
  ctx: GraphContext = {}
): GraphExpansion {
  const known = collectKnownEntities(memories, edges, ctx);
  const direct = matchEntitiesInText(queryText, known);
  return expandOneHop(direct, edges);
}

function graphBoostFor(item: MemoryItem, expansion: GraphExpansion, ctx: GraphContext): number {
  if (expansion.direct.size === 0 && expansion.neighbors.size === 0) return 0;
  const ents = entitiesOf(item, ctx);
  let best = 0;
  for (const e of ents) {
    if (expansion.direct.has(e)) best = Math.max(best, isBroadEntity(e) ? 0.35 : 1);
    else if (expansion.neighbors.has(e)) best = Math.max(best, 0.6);
  }
  if (best === 0) {
    // 旧记忆尚未写入 entities 时，退回标题/正文包含判断
    const text = `${item.title} ${item.content} ${item.tags.join(' ')}`;
    for (const e of expansion.direct) {
      if (e.length >= 2 && text.includes(e)) best = Math.max(best, isBroadEntity(e) ? 0.35 : 0.9);
    }
    for (const e of expansion.neighbors) {
      if (e.length >= 2 && text.includes(e)) best = Math.max(best, 0.5);
    }
  }
  return best;
}


export const TURN_EXCERPT_MIN_SCORE = 0.35;
export const TURN_EXCERPT_TOP_N = 2;

export interface TurnRecallScope {
  saveId: string;
  lifeNumber: number;
  /** 短期原文窗口轮数 */
  recentTurns: number;
  /** 当前世仍存在的回合消息 ID，按先后顺序；用于排除最近 recentTurns 轮，并跳过已撤回的记录 */
  currentLifeTurnIds: string[];
}

function excerptLexicalScore(query: string, rec: TurnVectorRecord): number {
  const qTokens = extractTokens(query);
  if (qTokens.size === 0) return 0;
  const dTokens = extractTokens((rec.action || '') + ' ' + (rec.excerpt || ''));
  if (dTokens.size === 0) return 0;
  let hit = 0;
  for (const t of qTokens) if (dTokens.has(t)) hit++;
  return Math.min(1, hit / Math.max(1, Math.min(qTokens.size, 18)));
}

/** 用已有 queryVector 检索已滚出短期窗口的历史回合原文。失败时返回空数组。 */
export async function recallTurnExcerpts(
  scope: TurnRecallScope,
  queryText: string,
  queryVector: number[] | null
): Promise<RecalledTurnExcerpt[]> {
  try {
    const rows = await getTurnVectorsBySaveId(scope.saveId);
    if (rows.length === 0) return [];
    const ids = scope.currentLifeTurnIds ?? [];
    const indexById = new Map<string, number>();
    ids.forEach((id, i) => indexById.set(id, i + 1));
    const windowStart = ids.length - Math.max(0, scope.recentTurns); // 0-based：下标 >= windowStart 的属于短期窗口
    const scored: { rec: TurnVectorRecord; score: number; turnIndex: number }[] = [];
    for (const rec of rows) {
      if (!rec || typeof rec.excerpt !== 'string' || !rec.excerpt.trim()) continue;
      let turnIndex = rec.turnIndex;
      if (rec.lifeNumber === scope.lifeNumber) {
        const idx = indexById.get(rec.turnId);
        if (idx === undefined) continue; // 已撤回或不属于当前存档正文
        if (idx - 1 >= windowStart) continue; // 仍在短期原文窗口内
        turnIndex = idx;
      } else if (rec.lifeNumber > scope.lifeNumber) {
        continue;
      }
      let score: number;
      if (
        queryVector &&
        Array.isArray(rec.embedding) &&
        rec.embedding.length === queryVector.length &&
        rec.embedding.length > 0
      ) {
        score = cosineSimilarity(queryVector, rec.embedding);
      } else {
        score = excerptLexicalScore(queryText, rec);
      }
      if (score < TURN_EXCERPT_MIN_SCORE) continue;
      scored.push({ rec, score, turnIndex });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, TURN_EXCERPT_TOP_N).map(({ rec, score, turnIndex }) => ({
      lifeNumber: rec.lifeNumber,
      turnIndex,
      excerpt: rec.excerpt.replace(/\s+/g, ' ').trim().slice(0, 160),
      score: Number(score.toFixed(3)),
    }));
  } catch {
    return [];
  }
}


/** 历史原文库里是否有已滚出短期窗口、且带有效向量的旧回合。用于决定小池时是否仍要请求查询向量。 */
async function hasRolledOutTurnEmbedding(scope: TurnRecallScope): Promise<boolean> {
  try {
    const rows = await getTurnVectorsBySaveId(scope.saveId);
    if (rows.length === 0) return false;
    const ids = scope.currentLifeTurnIds ?? [];
    const indexById = new Map<string, number>();
    ids.forEach((id, i) => indexById.set(id, i + 1));
    const windowStart = ids.length - Math.max(0, scope.recentTurns);
    for (const rec of rows) {
      if (!rec || typeof rec.excerpt !== 'string' || !rec.excerpt.trim()) continue;
      if (!Array.isArray(rec.embedding) || rec.embedding.length === 0) continue;
      if (rec.lifeNumber === scope.lifeNumber) {
        const idx = indexById.get(rec.turnId);
        if (idx === undefined) continue;
        if (idx - 1 >= windowStart) continue;
      } else if (rec.lifeNumber > scope.lifeNumber) {
        continue;
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function fetchQueryVectorForTurnRecall(
  turnRecall: TurnRecallScope | undefined,
  apiConfig: ApiConfig,
  queryText: string
): Promise<number[] | null> {
  if (!turnRecall) return null;
  if (!apiConfig.embedding?.enabled || !hasUsableEmbeddingConfig(apiConfig)) return null;
  if (!(await hasRolledOutTurnEmbedding(turnRecall))) return null;
  try {
    return await fetchEmbeddingVector(apiConfig, queryText, 2500);
  } catch {
    return null;
  }
}

async function retrieveMemoriesCore(params: {
  memories: MemoryItem[];
  queryText: string;
  currentLifeNumber: number;
  apiConfig: ApiConfig;
  topK?: number;
  includePinnedInSearch?: boolean;
  /** 传入时，用本回合同一条 queryVector 顺带检索历史回合原文（不再额外请求向量接口） */
  turnRecall?: TurnRecallScope;
} & GraphRetrievalInfo): Promise<MemoryRetrievalResult> {
  const { queryText, currentLifeNumber, apiConfig, includePinnedInSearch = false } = params;
  // 已被新进展替代的旧记忆不参与召回，避免新旧事实冲突
  const memories = params.memories.filter((m) => !m.supersededBy);
  const graphCtx: GraphContext = {
    ...(params.graphContext ?? {}),
    ...(params.region ? { region: params.region } : {}),
  };
  let edges: MemoryEdge[] = params.relations ?? [];
  if (!params.relations) {
    const sid = params.saveId ?? params.memories[0]?.saveId;
    if (sid) {
      try {
        edges = await getRelationsBySaveId(sid);
      } catch {
        edges = [];
      }
    }
  }
  const expansion = computeGraphExpansion(memories, edges, queryText, graphCtx);

  const topK = params.topK ?? apiConfig.embedding?.topK ?? 5;
  const now = Date.now();

  const pinned = memories
    .filter((m) => m.pinned)
    .sort((a, b) => b.importance - a.importance || b.updatedAt - a.updatedAt);

  const candidates = includePinnedInSearch
    ? memories
    : memories.filter((m) => !m.pinned);

  if (candidates.length === 0) {
    // 记忆阁为空时，历史原文向量召回仍可能需要查询向量
    const queryVector = await fetchQueryVectorForTurnRecall(params.turnRecall, apiConfig, queryText);
    return {
      engine: hasUsableEmbeddingConfig(apiConfig) ? 'vector' : 'lexical',
      pinned,
      recalled: [],
      snapshot: {
        engine: hasUsableEmbeddingConfig(apiConfig) ? 'vector' : 'lexical',
        pinnedCount: pinned.length,
        recalledCount: 0,
        items: pinned.map((m) => ({
          id: m.id,
          title: m.title,
          lifeNumber: m.lifeNumber,
          category: m.category,
          score: 1,
          pinned: true,
          status: m.status,
        })),
      },
      queryVector,
      relationLines: buildRelationLines(edges, expansion, pinned),
    };
  }

  let engine: 'vector' | 'lexical' = 'lexical';
  let fallbackReason: string | undefined;
  let queryVector: number[] | null = null;

  const effectiveTopK = Math.max(1, topK);
  const skipRemoteBecauseSmallPool = candidates.length <= effectiveTopK;
  const vectorEligible = candidates.some((c) => Array.isArray(c.embedding) && c.embedding.length > 0);
  // 小池时记忆阁不必请求向量；若历史原文召回需要，仍请求一次查询向量，但不改记忆阁的打分方式
  if (apiConfig.embedding?.enabled && !skipRemoteBecauseSmallPool) {
    if (!hasUsableEmbeddingConfig(apiConfig)) {
      fallbackReason = '未配置向量接口 Key，已自动降级为本地词法记忆检索';
    } else if (!vectorEligible) {
      fallbackReason = '当前存档尚无已向量化记忆，暂用本地词法检索（可在记忆阁一键重建）';
    } else {
      try {
        queryVector = await fetchEmbeddingVector(apiConfig, queryText, 2500);
        engine = 'vector';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        fallbackReason = `向量检索失败，已降级为本地词法检索（${msg.slice(0, 60)}）`;
        engine = 'lexical';
      }
    }
  }

  if (!queryVector && (skipRemoteBecauseSmallPool || !vectorEligible)) {
    const turnVector = await fetchQueryVectorForTurnRecall(params.turnRecall, apiConfig, queryText);
    if (turnVector) queryVector = turnVector;
  }

  const scored: ScoredMemoryItem[] = candidates.map((item) => {
    const keywordOverlap = computeKeywordOverlap(queryText, item);
    const impNorm = item.importance / 5;
    const bonus = computeRecencyOrCrossLifeBonus(item, currentLifeNumber, now);

    let score: number;
    if (engine === 'vector' && queryVector && item.embedding && item.embedding.length === queryVector.length) {
      const cos = cosineSimilarity(queryVector, item.embedding);
      score = 0.65 * cos + 0.15 * keywordOverlap + 0.12 * impNorm + 0.08 * bonus;
    } else {
      score = 0.55 * keywordOverlap + 0.30 * impNorm + 0.15 * bonus;
    }

    if (item.status === 'resolved') {
      score *= 0.6;
    }
    // 图谱关联分：直接命中实体的记忆优先，其次是 1 跳关联实体上的记忆
    score += 0.3 * graphBoostFor(item, expansion, graphCtx);

    return { item, score: Math.max(0, Math.min(1.3, score)), baseScore: Math.max(0, Math.min(1, score - 0.3 * graphBoostFor(item, expansion, graphCtx))) };
  });

  scored.sort((a, b) => b.score - a.score);
  const recalled = scored.slice(0, Math.max(1, topK));

  const snapshotItems = [
    ...pinned.map((m) => ({
      id: m.id,
      title: m.title,
      lifeNumber: m.lifeNumber,
      category: m.category,
      score: 1,
      pinned: true,
      status: m.status,
    })),
    ...recalled.map((r) => ({
      id: r.item.id,
      title: r.item.title,
      lifeNumber: r.item.lifeNumber,
      category: r.item.category,
      score: Number(r.score.toFixed(3)),
      pinned: false,
      status: r.item.status,
    })),
  ];

  return {
    engine,
    fallbackReason,
    pinned,
    recalled,
    snapshot: {
      engine,
      fallbackReason,
      pinnedCount: pinned.length,
      recalledCount: recalled.length,
      items: snapshotItems,
    },
    queryVector,
    relationLines: buildRelationLines(
      edges,
      expansion,
      [...pinned, ...recalled.map((r) => r.item)]
    ),
  };
}


export async function retrieveMemoriesForTurn(
  params: Parameters<typeof retrieveMemoriesCore>[0]
): Promise<MemoryRetrievalResult> {
  const base = await retrieveMemoriesCore(params);
  let excerpts: RecalledTurnExcerpt[] = [];
  if (params.turnRecall) {
    // 复用记忆检索已经拿到的 queryVector；没有向量时走本地词法，不额外请求向量接口
    excerpts = await recallTurnExcerpts(params.turnRecall, params.queryText, base.queryVector);
  }
  if (excerpts.length === 0) return { ...base, excerpts };
  return {
    ...base,
    excerpts,
    snapshot: {
      ...base.snapshot,
      excerptCount: excerpts.length,
      excerpts,
    },
  };
}

/**
 * Non-blocking background embedding for one or more memory items.
 * Never throws; silently skips on error so gameplay is never interrupted.
 */
export async function embedMemoryItemsInBackground(
  apiConfig: ApiConfig,
  items: MemoryItem[],
  onProgress?: (done: number, total: number, updatedItem?: MemoryItem) => void,
  signal?: AbortSignal
): Promise<{ succeeded: number; failed: number; aborted: boolean }> {
  if (!hasUsableEmbeddingConfig(apiConfig) || items.length === 0) {
    return { succeeded: 0, failed: 0, aborted: false };
  }

  const creds = resolveEmbeddingCredentials(apiConfig);
  let succeeded = 0;
  let failed = 0;

  const CONCURRENCY = Math.min(4, items.length);
  let nextIndex = 0;
  let completed = 0;

  const worker = async () => {
    while (!signal?.aborted) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      const item = items[idx];
      try {
        const vec = await fetchEmbeddingVector(
          apiConfig,
          buildMemoryTextForEmbedding(item),
          10000,
          signal
        );
        if (signal?.aborted) break;
        const updated: MemoryItem = {
          ...item,
          embedding: vec,
          embeddingModel: creds.model.trim(),
          updatedAt: Date.now(),
        };
        await putMemory(updated);
        succeeded++;
        completed++;
        onProgress?.(completed, items.length, updated);
      } catch {
        if (signal?.aborted) break;
        failed++;
        completed++;
        onProgress?.(completed, items.length);
      }
    }
  };

  if (CONCURRENCY > 0 && !signal?.aborted) {
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  }

  return { succeeded, failed, aborted: Boolean(signal?.aborted) };
}

export function createPastLifeArchiveMemory(
  saveId: string,
  state: CharacterState,
  settlement: SettlementData
): MemoryItem {
  const now = Date.now();
  const unfinishedKarma = state.karma
    .filter((k) => !k.resolved)
    .map((k) => k.title)
    .slice(0, 4);
  const karmaNote =
    unfinishedKarma.length > 0 ? ` 未了因果：${unfinishedKarma.join('、')}。` : '';
  const causePart = settlement.causeOfDeath ? ` 死因：${settlement.causeOfDeath}。` : '';

  const content = `第${state.lifeNumber}世「${state.identity.name}」终年${state.age}岁，止步${state.realm}，评定【${settlement.rating}】（+${settlement.pointsEarned}点）。${settlement.summary}${causePart}${karmaNote}`.slice(
    0,
    380
  );

  const tags = Array.from(
    new Set(
      [
        state.identity.name,
        state.realm,
        state.identity.region,
        state.identity.faction,
        ...unfinishedKarma,
      ].filter((x) => x && x !== '无门无派')
    )
  ).slice(0, 10);

  return {
    id: `mem-life-${state.lifeNumber}-${now}`,
    saveId,
    lifeNumber: state.lifeNumber,
    category: 'karma',
    title: `第 ${state.lifeNumber} 世生平纪要`,
    content,
    tags,
    importance: 5,
    pinned: false,
    status: 'active',
    embedding: null,
    embeddingModel: null,
    createdAt: now,
    updatedAt: now,
    entities: extractEntitiesForMemory({ title: `第 ${state.lifeNumber} 世生平纪要`, content, tags }),
  };
}
