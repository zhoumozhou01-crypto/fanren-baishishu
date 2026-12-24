import type { MemoryEdge, MemoryItem, MemoryRelationInput } from '../types/game';

/**
 * 轻量 Graph-RAG 本地工具：实体提取、关系边构建、演进替代判定、1 跳图谱扩散。
 * 全部为纯本地计算，不发起任何网络 / 模型 / 向量请求。
 */

/** 过于宽泛、不能单独作为「同一件事」依据的词（大区名、泛称、分类名等） */
const BROAD_TERMS = new Set([
  '青州', '北疆', '中州', '隐脉', '海外', '九州', '极西', '荒漠', '凡俗', '天下', '世间', '江湖',
  '凡人', '修士', '修仙', '主角', '自己', '对方', '众人', '仇敌', '友人', '记忆', '前世', '今生',
  '本世', '当世', '轮回', '百世书', '故事', '事件', '机缘', '危险', '传闻', '委托', '因果', '人物',
  '地点', '大事', '执念', '功法', '秘境', '坊市', '宗门', '城镇', '村庄', '山村', '灵石', '丹药',
  '你', '我', '他', '她', '他们', '我们', '无门无派', '未知', '散修', '武者', '通灵', '金丹',
  '羽化', '仙人', '境界', '寿元', '气血', '身份', '势力', '地域', '交易', '拍卖', '关联',
]);

const REGION_SPLIT = /[·・\-—\/、,，\s]+/;

export function normalizeEntityName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let s = raw.trim().replace(/^[「『“"'\[\]【（(]+|[」』”"'\[\]】）)]+$/g, '').trim();
  if (s === '主角' || s === '玩家' || s === '自己') s = '你';
  if (s.length < 1 || s.length > 16) return '';
  if (/^[\d\s.]+$/.test(s)) return '';
  return s;
}

export function isBroadEntity(name: string): boolean {
  const n = name.trim();
  if (!n || n.length < 2) return true;
  return BROAD_TERMS.has(n);
}

export function isPastLifeArchiveMemory(m: Pick<MemoryItem, 'id' | 'title'>): boolean {
  return /^mem-life-/.test(m.id) || /^第\s*\d+\s*世生平纪要$/.test((m.title || '').trim());
}

function uniq(list: string[], max = 12): string[] {
  const out: string[] = [];
  for (const x of list) {
    if (x && !out.includes(x)) out.push(x);
    if (out.length >= max) break;
  }
  return out;
}

export interface GraphContext {
  /** 当前地域，如「青州·百草镇」 */
  region?: string;
  faction?: string;
  /** 当前存档人物志 NPC 名单 */
  npcNames?: string[];
  /** 当前因果标题 */
  karmaTitles?: string[];
}

function regionParts(region: string | undefined): string[] {
  if (!region) return [];
  return region
    .split(REGION_SPLIT)
    .map((x) => normalizeEntityName(x))
    .filter(Boolean);
}

const QUOTED = /[「『“"【]([^」』”"】]{2,12})[」』”"】]/g;

/**
 * 从一条记忆中纯本地提取核心实体：
 * 模型给出的 entities / 已存 entities > 标签 > 标题正文中出现的 NPC 名、因果名、地域片段 > 引号括起的专名。
 */
export function extractEntitiesForMemory(
  m: Pick<MemoryItem, 'title' | 'content' | 'tags'> & { entities?: string[] },
  ctx: GraphContext = {},
  modelEntities?: unknown
): string[] {
  const found: string[] = [];
  if (Array.isArray(modelEntities)) {
    for (const e of modelEntities) found.push(normalizeEntityName(e));
  }
  if (Array.isArray(m.entities)) {
    for (const e of m.entities) found.push(normalizeEntityName(e));
  }
  for (const t of m.tags ?? []) found.push(normalizeEntityName(t));

  const text = `${m.title || ''} ${m.content || ''} ${(m.tags ?? []).join(' ')}`;
  for (const n of ctx.npcNames ?? []) {
    const name = normalizeEntityName(n);
    if (name.length >= 2 && text.includes(name)) found.push(name);
  }
  for (const k of ctx.karmaTitles ?? []) {
    const name = normalizeEntityName(k);
    if (name.length >= 2 && name.length <= 12 && text.includes(name)) found.push(name);
  }
  for (const part of [...regionParts(ctx.region), normalizeEntityName(ctx.faction)]) {
    if (part && part !== '无门无派' && text.includes(part)) found.push(part);
  }
  for (const src of [m.title || '', m.content || '']) {
    for (const mm of src.matchAll(QUOTED)) found.push(normalizeEntityName(mm[1]));
  }
  return uniq(found.filter(Boolean));
}

/** 记忆上挂载的实体（已存 entities 优先，否则即时本地提取） */
export function entitiesOf(m: MemoryItem, ctx: GraphContext = {}): string[] {
  if (Array.isArray(m.entities) && m.entities.length > 0) return m.entities;
  return extractEntitiesForMemory(m, ctx);
}

export function specificEntitiesOf(m: MemoryItem, ctx: GraphContext = {}): string[] {
  return entitiesOf(m, ctx).filter((e) => !isBroadEntity(e) && e !== '你');
}

export function edgeId(saveId: string, from: string, relation: string, to: string, lifeNumber: number): string {
  return `rel:${saveId}:${from}\u0001${relation}\u0001${to}\u0001${lifeNumber}`;
}

export function makeEdge(params: {
  saveId: string;
  from: string;
  relation: string;
  to: string;
  lifeNumber: number;
  weight?: number;
  sourceTurnId?: string;
  sourceMemoryId?: string;
}): MemoryEdge | null {
  const from = normalizeEntityName(params.from);
  const to = normalizeEntityName(params.to);
  const relation = (params.relation || '关联').trim().slice(0, 12) || '关联';
  if (!from || !to || from === to) return null;
  const life = Math.max(1, Math.round(params.lifeNumber || 1));
  return {
    id: edgeId(params.saveId, from, relation, to, life),
    saveId: params.saveId,
    fromEntity: from,
    relation,
    toEntity: to,
    lifeNumber: life,
    weight: params.weight ?? 1,
    status: 'active',
    ...(params.sourceTurnId ? { sourceTurnId: params.sourceTurnId } : {}),
    ...(params.sourceMemoryId ? { sourceMemoryIds: [params.sourceMemoryId] } : {}),
    updatedAt: Date.now(),
  };
}

/** 为一条记忆生成关系边：模型显式 relations + 本地实体共现「关联」边 + 具体地点「位于」大区 */
export function buildEdgesForMemory(
  m: MemoryItem,
  entities: string[],
  modelRelations: unknown,
  ctx: GraphContext,
  turnId?: string
): MemoryEdge[] {
  const edges: MemoryEdge[] = [];
  const push = (e: MemoryEdge | null) => {
    if (e && !edges.some((x) => x.id === e.id)) edges.push(e);
  };
  if (Array.isArray(modelRelations)) {
    for (const r of modelRelations as Partial<MemoryRelationInput>[]) {
      if (!r || typeof r !== 'object') continue;
      push(
        makeEdge({
          saveId: m.saveId,
          from: String(r.from ?? ''),
          relation: String(r.rel ?? (r as { relation?: string }).relation ?? '关联'),
          to: String(r.to ?? ''),
          lifeNumber: m.lifeNumber,
          weight: 2,
          sourceTurnId: turnId,
          sourceMemoryId: m.id,
        })
      );
    }
  }
  const specific = entities.filter((e) => !isBroadEntity(e)).slice(0, 6);
  for (let i = 0; i < specific.length; i++) {
    for (let j = i + 1; j < specific.length; j++) {
      push(
        makeEdge({
          saveId: m.saveId,
          from: specific[i],
          relation: '关联',
          to: specific[j],
          lifeNumber: m.lifeNumber,
          sourceTurnId: turnId,
          sourceMemoryId: m.id,
        })
      );
    }
  }
  const parts = regionParts(ctx.region);
  if (parts.length >= 2) {
    const text = `${m.title} ${m.content} ${m.tags.join(' ')} ${entities.join(' ')}`;
    if (parts.some((p) => text.includes(p))) {
      push(
        makeEdge({
          saveId: m.saveId,
          from: parts[parts.length - 1],
          relation: '位于',
          to: parts[0],
          lifeNumber: m.lifeNumber,
          sourceTurnId: turnId,
          sourceMemoryId: m.id,
        })
      );
    }
  }
  return edges;
}

function titleBigrams(s: string): Set<string> {
  const t = (s || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  if (t.length === 1) out.add(t);
  return out;
}

export function titleSimilarity(a: string, b: string): number {
  const na = (a || '').replace(/[\s\p{P}\p{S}]/gu, '');
  const nb = (b || '').replace(/[\s\p{P}\p{S}]/gu, '');
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const short = na.length <= nb.length ? na : nb;
  const long = na.length <= nb.length ? nb : na;
  if (short.length >= 4 && long.includes(short)) return 0.8;
  const A = titleBigrams(na);
  const B = titleBigrams(nb);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  const union = A.size + B.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * 自动演进替代判定（保守规则）：
 * - 同一存档、同一世（不同世 / 前世生平纪要不互相替代）
 * - 同一分类
 * - 旧记忆未被替代、未置顶；新记忆本身不是前世生平纪要
 * - 旧记忆的创建时间不晚于新记忆
 * - 共享「具体实体」（排除大区名、泛称、分类词、「你」）满足其一：
 *   a) 共享 ≥ 2 个具体实体；
 *   b) 共享 1 个具体实体，且两条标题相似度 ≥ 0.5（视为同一件事的新进展）。
 * 仅共享地域或宽泛标签不会触发替代。
 */
export function shouldAutoSupersede(older: MemoryItem, newer: MemoryItem, ctx: GraphContext = {}): boolean {
  if (older.id === newer.id || older.saveId !== newer.saveId) return false;
  if (older.supersededBy) return false;
  if (older.pinned) return false;
  if (older.lifeNumber !== newer.lifeNumber) return false;
  if (older.category !== newer.category) return false;
  if (isPastLifeArchiveMemory(older) || isPastLifeArchiveMemory(newer)) return false;
  if (older.createdAt > newer.createdAt) return false;
  const a = new Set(specificEntitiesOf(older, ctx));
  const b = specificEntitiesOf(newer, ctx);
  const shared = b.filter((e) => a.has(e));
  if (shared.length >= 2) return true;
  if (shared.length === 1 && titleSimilarity(older.title, newer.title) >= 0.5) return true;
  return false;
}

export function normalizeTitleKey(s: unknown): string {
  return typeof s === 'string' ? s.trim().toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '') : '';
}

/** 从文本中找出命中的已知实体（实体名作为子串出现） */
export function matchEntitiesInText(text: string, known: Iterable<string>): string[] {
  const t = text || '';
  const out: string[] = [];
  if (!t) return out;
  for (const e of known) {
    if (e && t.includes(e) && !out.includes(e)) out.push(e);
  }
  return out;
}

export interface GraphExpansion {
  direct: Set<string>;
  neighbors: Set<string>;
}

/** 1 跳扩散：沿 active 边找相邻实体；宽泛大区只作直接命中，不向外扩散 */
export function expandOneHop(direct: string[], edges: MemoryEdge[]): GraphExpansion {
  const d = new Set(direct);
  const neighbors = new Set<string>();
  for (const e of edges) {
    if (e.status !== 'active') continue;
    const a = e.fromEntity;
    const b = e.toEntity;
    if (d.has(a) && !isBroadEntity(a) && !d.has(b)) neighbors.add(b);
    if (d.has(b) && !isBroadEntity(b) && !d.has(a)) neighbors.add(a);
  }
  return { direct: d, neighbors };
}

export function collectKnownEntities(memories: MemoryItem[], edges: MemoryEdge[], ctx: GraphContext = {}): string[] {
  const out: string[] = [];
  const add = (x: string) => {
    const n = normalizeEntityName(x);
    if (n && !out.includes(n)) out.push(n);
  };
  for (const m of memories) for (const e of entitiesOf(m, ctx)) add(e);
  for (const e of edges) {
    add(e.fromEntity);
    add(e.toEntity);
  }
  for (const n of ctx.npcNames ?? []) add(n);
  return out;
}

/** 生成最多 6 条精简关系链（优先与命中实体/相邻实体相关的边，模型显式关系权重更高） */
export function buildRelationLines(
  edges: MemoryEdge[],
  expansion: GraphExpansion | null,
  recalled: MemoryItem[],
  maxLines = 6
): string[] {
  const active = edges.filter((e) => e.status === 'active');
  if (active.length === 0) return [];
  const recalledEntities = new Set<string>();
  for (const m of recalled) for (const e of m.entities ?? []) recalledEntities.add(e);
  const scored = active.map((e) => {
    let s = e.weight;
    if (expansion) {
      const hit = (x: string) => (expansion.direct.has(x) ? 3 : expansion.neighbors.has(x) ? 1.5 : 0);
      s += hit(e.fromEntity) + hit(e.toEntity);
    }
    if (recalledEntities.has(e.fromEntity)) s += 1;
    if (recalledEntities.has(e.toEntity)) s += 1;
    if (e.relation !== '关联') s += 0.5;
    return { e, s };
  });
  const hasFocus = Boolean(expansion && (expansion.direct.size > 0 || expansion.neighbors.size > 0));
  const filtered = hasFocus
    ? scored.filter(
        ({ e }) =>
          expansion!.direct.has(e.fromEntity) ||
          expansion!.direct.has(e.toEntity) ||
          expansion!.neighbors.has(e.fromEntity) ||
          expansion!.neighbors.has(e.toEntity)
      )
    : scored.filter(({ e }) => recalledEntities.has(e.fromEntity) || recalledEntities.has(e.toEntity));
  filtered.sort((a, b) => b.s - a.s || b.e.updatedAt - a.e.updatedAt);
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const { e } of filtered) {
    const pair = [e.fromEntity, e.toEntity].sort().join('|');
    if (seen.has(pair)) continue;
    seen.add(pair);
    lines.push(`${e.fromEntity}-[${e.relation}]→${e.toEntity}`);
    if (lines.length >= maxLines) break;
  }
  return lines;
}
