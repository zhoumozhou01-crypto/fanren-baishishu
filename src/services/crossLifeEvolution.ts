import type {
  ApiConfig,
  MemoryCategory,
  MemoryItem,
  NpcProfile,
  NpcStatus,
  SaveSlot,
} from '../types/game';
import { fetchWithNativeFallback } from './nativeFetch';
import { effectiveVisibility } from './memoryDb';
import { generateEraChronicleText, resolveWorldYear } from './chronicle';

export interface CrossLifeNpcFate {
  name: string;
  status: NpcStatus;
  newTitleOrRealm?: string;
  fateNote: string;
}

export interface CrossLifeWorldSeed {
  title: string;
  content: string;
  category: MemoryCategory;
  entities?: string[];
}

export interface CrossLifeEvolutionResult {
  /** 120~220 字古风沧海桑田总叙 */
  eraSummary: string;
  npcFates: CrossLifeNpcFate[];
  /** 2~4 条跨世流传下来的世界变局或伏笔 */
  worldSeeds: CrossLifeWorldSeed[];
  source: 'ai' | 'local_fallback';
  yearJump: number;
  /** 回退原因（仅本地保底时，便于诊断） */
  fallbackReason?: string;
}

export const CROSS_LIFE_EVOLUTION_TIMEOUT_MS = 12000;
export const CROSS_LIFE_EVOLUTION_TEMPERATURE = 0.7;
export const CROSS_LIFE_EVOLUTION_MAX_TOKENS = 1000;

const VALID_CATEGORIES: MemoryCategory[] = ['character', 'location', 'karma', 'technique', 'event', 'vow'];

function trimSlash(url: string): string {
  return (url || '').replace(/\/+$/, '');
}

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

/** 前世重要 NPC：高好感或深仇优先，最多 8 人 */
export function pickImportantNpcs(npcs: NpcProfile[] | undefined): NpcProfile[] {
  const list = Array.isArray(npcs) ? npcs.filter((n) => n && typeof n.name === 'string' && n.name.trim()) : [];
  return [...list]
    .sort((a, b) => Math.abs(b.affinity || 0) - Math.abs(a.affinity || 0) || (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 8);
}

/** 前世重要记忆 Top 8：排除主角独知的 secret 与已知情者限定的 known_by，只用公开记忆，避免把秘密写成江湖传闻 */
export function pickEvolutionMemories(memories: MemoryItem[] | undefined, prevLife: number): MemoryItem[] {
  const list = Array.isArray(memories) ? memories : [];
  return list
    .filter((m) => m && !m.supersededBy && effectiveVisibility(m) === 'public')
    .filter((m) => (m.lifeNumber ?? 1) <= prevLife)
    .sort(
      (a, b) =>
        Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
        (b.importance || 0) - (a.importance || 0) ||
        (b.lifeNumber || 0) - (a.lifeNumber || 0) ||
        (b.updatedAt || 0) - (a.updatedAt || 0)
    )
    .slice(0, 8);
}

function pickUnresolvedEvents(save: SaveSlot, prevLife: number) {
  const events = Array.isArray(save.worldEvents) ? save.worldEvents : [];
  return events
    .filter((e) => e && e.status === 'active' && (e.lifeNumber ?? prevLife) === prevLife)
    .sort((a, b) => {
      const rank = (r: string) => (r === '高险' ? 3 : r === '中险' ? 2 : 1);
      return rank(b.risk) - rank(a.risk);
    })
    .slice(0, 4);
}

const CULTIVATOR_RE = /(通灵|灵台|筑基|练气|炼气|金丹|金身|法相|元婴|化神|羽化|真人|仙)/;
const HIGH_RE_RE = /(金丹|金身|法相|元婴|化神|羽化|仙)/;

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function statusLabel(st: NpcStatus): string {
  return st === 'dead' ? '已故' : st === 'unknown' ? '下落不明' : '在世';
}

function ensureSummaryLength(text: string, filler: string): string {
  let t = text.trim();
  const pad = filler || '山河未改，人事已非，旧日恩怨仍在暗处流转，待有缘人再度叩问，江湖新局已悄然铺开，前尘旧事只余残响。';
  let guard = 0;
  while (t.length < 120 && guard < 4) {
    t = `${t}${pad}`;
    guard++;
  }
  if (t.length > 220) t = t.slice(0, 219) + '。';
  return t;
}

/** 纯本地确定性演化保底：按 NPC 境界与跨越年数推算生死或晋升，并结合纪年模板生成总叙 */
export function buildLocalCrossLifeEvolution(params: {
  save: SaveSlot;
  yearJump: number;
  nextWorldYear: number;
  memories: MemoryItem[];
  reason?: string;
}): CrossLifeEvolutionResult {
  const { save, yearJump, nextWorldYear } = params;
  const prev = save.state;
  const prevLife = prev.lifeNumber;
  const nextLife = prevLife + 1;
  const prevYear = resolveWorldYear(save);
  const npcs = pickImportantNpcs(save.npcs);
  const region = (prev.identity.region || '青州').split('·')[0] || '青州';

  const npcFates: CrossLifeNpcFate[] = npcs.map((n) => {
    const seed = hashString(`${n.name}|${nextWorldYear}|${yearJump}`) % 100;
    if (n.status === 'dead') {
      return { name: n.name, status: 'dead', fateNote: `前世已故，身后之事渐被岁月掩埋` };
    }
    const cultivator = CULTIVATOR_RE.test(n.realm || '');
    const high = HIGH_RE_RE.test(n.realm || '');
    if (!cultivator) {
      if (yearJump >= 45 || seed < 70) {
        return {
          name: n.name,
          status: 'dead',
          fateNote: seed % 2 === 0 ? `凡寿有尽，已于这数十载间故去，后人承其旧业` : `已寿尽而终，乡里偶有人提起旧名`,
        };
      }
      return { name: n.name, status: 'alive', fateNote: `年事已高，仍在${region}一带度日` };
    }
    if (!high && yearJump >= 65 && seed < 30) {
      return { name: n.name, status: 'dead', fateNote: `寿元耗尽，坐化于旧居` };
    }
    if (high && seed < 20) {
      return { name: n.name, status: 'unknown', newTitleOrRealm: n.realm, fateNote: `闭关多年，江湖传言其已远遁海外，下落不明` };
    }
    if (seed >= 60) {
      return {
        name: n.name,
        status: 'alive',
        newTitleOrRealm: n.title ? `${n.title}` : undefined,
        fateNote: `这数十载修行精进，已在${region}一带自成一方人物`,
      };
    }
    return { name: n.name, status: 'alive', fateNote: `仍在世间行走，旧日恩怨未全消` };
  });

  const base = generateEraChronicleText({
    prevYear,
    nextYear: nextWorldYear,
    prevLife,
    nextLife,
    prevState: prev,
  });
  const fateBrief = npcFates
    .slice(0, 3)
    .map((f) => `${f.name}${f.fateNote}`)
    .join('；');
  const filler = `山河未改，人事已非。${region}一带的旧坊、旧人多已换了模样，唯有前尘因果仍在暗处流转，待有缘人再度叩问。`;
  const eraSummary = ensureSummaryLength(
    `距前世已历${yearJump}载。${base}${fateBrief ? `故人各有归途：${fateBrief}。` : ''}`,
    filler
  );

  const mems = pickEvolutionMemories(params.memories, prevLife);
  const events = pickUnresolvedEvents(save, prevLife);
  const seeds: CrossLifeWorldSeed[] = [];
  const deadFoe = npcs.find((n) => (n.affinity || 0) <= -40);
  if (deadFoe) {
    seeds.push({
      title: `${deadFoe.name}旧怨余波`,
      content: `前世与${deadFoe.name}结下的恩怨并未随岁月消散，其同门或后人仍在${region}一带活动，江湖偶有旧事重提。`,
      category: 'karma',
      entities: [deadFoe.name, region],
    });
  }
  if (events[0]) {
    seeds.push({
      title: `${events[0].title}余音`,
      content: `前世未了之事「${clip(events[0].title, 20)}」历经${yearJump}载仍有余波：${clip(events[0].summary, 80) || '旧地情形已与当年不同'}。`,
      category: 'event',
      entities: [clip(events[0].title, 12), events[0].location].filter(Boolean) as string[],
    });
  }
  const techMem = mems.find((m) => m.category === 'technique') ?? mems[0];
  if (techMem) {
    seeds.push({
      title: `${clip(techMem.title, 16)}的后世传闻`,
      content: `前世「${clip(techMem.title, 20)}」一事过去${yearJump}载，相关线索或旧物偶有流落坊市与荒山，引得有心人暗中追寻。`,
      category: techMem.category === 'technique' ? 'technique' : 'event',
      entities: (techMem.entities ?? []).slice(0, 3),
    });
  }
  if (seeds.length < 2) {
    seeds.push({
      title: `${region}旧地变迁`,
      content: `${region}历经${yearJump}载，旧日人物与势力多有更替，坊市物价与江湖格局已不同于前世。`,
      category: 'location',
      entities: [region],
    });
  }
  if (seeds.length < 2) {
    seeds.push({
      title: `前世旧事渐成传说`,
      content: `前世之事过去${yearJump}载，已渐渐变成乡野茶楼里真假难辨的传说。`,
      category: 'event',
    });
  }

  return {
    eraSummary,
    npcFates,
    worldSeeds: seeds.slice(0, 4),
    source: 'local_fallback',
    yearJump,
    ...(params.reason ? { fallbackReason: params.reason } : {}),
  };
}

const EVOLUTION_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的跨世演化推演者。主角前世已死，转世时世间已过去数十年。请根据给定的前世终局、重要记忆、故人与未了事件，推演这几十年间江湖的沧海桑田。只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。格式：' +
  '{"eraSummary":"120~220字古风总叙","npcFates":[{"name":"NPC名","status":"alive|dead|unknown","newTitleOrRealm":"可选新称号或境界","fateNote":"一句话命运变迁"}],"worldSeeds":[{"title":"简短标题","content":"40~90字世界变局或伏笔","category":"character|location|karma|technique|event|vow","entities":["相关实体"]}]}。' +
  'worldSeeds 写 2~4 条，只能写江湖公开流传的变化，不得泄露只有主角本人才知道的秘密。';

export function buildCrossLifeEvolutionUserPrompt(params: {
  save: SaveSlot;
  yearJump: number;
  nextWorldYear: number;
  memories: MemoryItem[];
}): string {
  const { save, yearJump, nextWorldYear } = params;
  const st = save.state;
  const settlement = save.pendingSettlement;
  const endSummary = clip(settlement?.summary || '', 220) || '（无）';
  const cause = clip(settlement?.causeOfDeath || '', 60);
  const mems = pickEvolutionMemories(params.memories, st.lifeNumber);
  const npcs = pickImportantNpcs(save.npcs);
  const events = pickUnresolvedEvents(save, st.lifeNumber);
  const karma = (st.karma || []).filter((k) => !k.resolved).slice(0, 4);
  return [
    `【上一世终局】第${st.lifeNumber}世「${st.identity.name}」，止步${st.realm}，终年${st.age}岁，所在${st.identity.region}。${cause ? `死因：${cause}。` : ''}终局摘要：${endSummary}`,
    `【跨越年数】${yearJump} 载，转生后为玄历${nextWorldYear}年，第${st.lifeNumber + 1}世。`,
    `【前世重要记忆】\n${mems.length ? mems.map((m) => `- ${clip(m.title, 24)}：${clip(m.content, 90)}`).join('\n') : '（无）'}`,
    `【前世重要故人】\n${
      npcs.length
        ? npcs
            .map(
              (n) =>
                `- ${n.name}（${clip(n.title, 16)}｜${clip(n.realm, 12)}｜${statusLabel(n.status)}｜好感${n.affinity}）：${clip(n.summary, 50)}`
            )
            .join('\n')
        : '（无）'
    }`,
    `【前世未解决事件与因果】\n${
      [...events.map((e) => `- ${clip(e.title, 24)}（${e.risk}）：${clip(e.summary, 60)}`), ...karma.map((k) => `- 因果：${clip(k.title, 24)}：${clip(k.detail, 60)}`)]
        .slice(0, 4)
        .join('\n') || '（无）'
    }`,
    '请只输出 JSON。',
  ].join('\n\n');
}

function buildEvolutionRequest(
  config: ApiConfig,
  userPrompt: string
): { endpoint: string; headers: Record<string, string>; body: Record<string, unknown> } {
  if (config.protocol === 'gemini') {
    const base = trimSlash(config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta');
    const modelId = config.model.trim().replace(/^models\//, '');
    return {
      endpoint: `${base}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`,
      headers: { 'Content-Type': 'application/json' },
      body: {
        systemInstruction: { parts: [{ text: EVOLUTION_SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: CROSS_LIFE_EVOLUTION_TEMPERATURE,
          maxOutputTokens: CROSS_LIFE_EVOLUTION_MAX_TOKENS,
          responseMimeType: 'application/json',
        },
      },
    };
  }
  return {
    endpoint: `${trimSlash(config.baseUrl)}/chat/completions`,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` },
    body: {
      model: config.model.trim(),
      temperature: CROSS_LIFE_EVOLUTION_TEMPERATURE,
      max_tokens: CROSS_LIFE_EVOLUTION_MAX_TOKENS,
      stream: false,
      messages: [
        { role: 'system', content: EVOLUTION_SYSTEM_PROMPT },
        { role: 'user', content: userPrompt },
      ],
    },
  };
}

function extractContent(text: string, isGemini: boolean): string {
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    const parts: string[] = [];
    for (const line of text.split('\n')) {
      const l = line.trim();
      if (!l.startsWith('data:')) continue;
      const d = l.slice(5).trim();
      if (!d || d === '[DONE]') continue;
      try {
        const j = JSON.parse(d);
        const c = j?.choices?.[0]?.delta?.content ?? j?.choices?.[0]?.message?.content;
        if (typeof c === 'string') parts.push(c);
        const ps = j?.candidates?.[0]?.content?.parts;
        if (Array.isArray(ps)) {
          for (const p of ps) if (p?.thought !== true && typeof p?.text === 'string') parts.push(p.text);
        }
      } catch {
        // ignore
      }
    }
    return parts.join('');
  }
  if (json && typeof json === 'object' && json.error && !json.choices && !json.candidates) {
    throw new Error('演化接口返回错误');
  }
  if (isGemini) {
    const ps = json?.candidates?.[0]?.content?.parts;
    return Array.isArray(ps)
      ? ps.filter((p: any) => p?.thought !== true && typeof p?.text === 'string').map((p: any) => p.text).join('')
      : '';
  }
  const c = json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
  if (c && typeof c === 'object') return JSON.stringify(c);
  // 少数网关直接返回目标 JSON
  if (json && typeof json === 'object' && (json.eraSummary || json.worldSeeds)) return JSON.stringify(json);
  return '';
}

function extractJsonObject(text: string): any {
  const cleaned = (text || '').replace(/```(?:json)?/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // continue
  }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('演化结果不是 JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}

function normalizeNpcStatus(raw: unknown): NpcStatus | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'alive' || v.includes('在世') || v.includes('活')) return 'alive';
  if (v === 'dead' || v.includes('故') || v.includes('死') || v.includes('亡') || v.includes('陨')) return 'dead';
  if (v === 'unknown' || v.includes('不明') || v.includes('失踪') || v.includes('下落')) return 'unknown';
  return null;
}

/** 解析并校验 AI 演化 JSON；不合格时抛错，由调用方回退本地保底 */
export function parseCrossLifeEvolutionJson(
  text: string,
  local: CrossLifeEvolutionResult,
  knownNpcNames: string[]
): CrossLifeEvolutionResult {
  const obj = extractJsonObject(text);
  if (!obj || typeof obj !== 'object') throw new Error('演化结果不是对象');
  const summaryRaw = typeof obj.eraSummary === 'string' ? obj.eraSummary.replace(/\s+/g, ' ').trim() : '';
  if (summaryRaw.length < 40) throw new Error('演化总叙过短或缺失');
  const eraSummary = ensureSummaryLength(summaryRaw, '');

  const known = new Set(knownNpcNames);
  const npcFates: CrossLifeNpcFate[] = [];
  if (Array.isArray(obj.npcFates)) {
    for (const f of obj.npcFates) {
      if (!f || typeof f !== 'object') continue;
      const name = typeof f.name === 'string' ? f.name.trim() : '';
      if (!name || !known.has(name) || npcFates.some((x) => x.name === name)) continue;
      const status = normalizeNpcStatus(f.status) ?? local.npcFates.find((x) => x.name === name)?.status ?? 'alive';
      const fate: CrossLifeNpcFate = { name, status, fateNote: clip(f.fateNote, 80) || '历经沧桑，音讯渐稀' };
      const nt = clip(f.newTitleOrRealm, 24);
      if (nt) fate.newTitleOrRealm = nt;
      npcFates.push(fate);
    }
  }
  // AI 漏掉的故人用本地推算补齐
  for (const lf of local.npcFates) {
    if (!npcFates.some((x) => x.name === lf.name)) npcFates.push(lf);
  }

  const worldSeeds: CrossLifeWorldSeed[] = [];
  if (Array.isArray(obj.worldSeeds)) {
    for (const sd of obj.worldSeeds) {
      if (!sd || typeof sd !== 'object') continue;
      const title = clip(sd.title, 24);
      const content = clip(sd.content, 160);
      if (!title || !content) continue;
      const cat = typeof sd.category === 'string' && VALID_CATEGORIES.includes(sd.category as MemoryCategory)
        ? (sd.category as MemoryCategory)
        : 'event';
      const seed: CrossLifeWorldSeed = { title, content, category: cat };
      if (Array.isArray(sd.entities)) {
        seed.entities = Array.from(new Set(sd.entities.map((x: unknown) => String(x ?? '').trim()).filter(Boolean))).slice(0, 6) as string[];
      }
      worldSeeds.push(seed);
      if (worldSeeds.length >= 4) break;
    }
  }
  for (const ls of local.worldSeeds) {
    if (worldSeeds.length >= 2) break;
    if (!worldSeeds.some((x) => x.title === ls.title)) worldSeeds.push(ls);
  }

  return { eraSummary, npcFates: npcFates.slice(0, 8), worldSeeds, source: 'ai', yearJump: local.yearJump };
}

/**
 * 跨世世界演化：玩家确认转生时最多发起 1 次轻量非流式请求（12 秒超时，不重试）。
 * 未开启、未配置 Key、网络错误、超时或 JSON 解析失败时，立即回退本地保底，绝不抛错、绝不阻塞转生。
 */
export async function runCrossLifeEvolution(params: {
  save: SaveSlot;
  yearJump: number;
  nextWorldYear: number;
  memories: MemoryItem[];
  apiConfig: ApiConfig;
}): Promise<CrossLifeEvolutionResult> {
  const local = (reason: string) =>
    buildLocalCrossLifeEvolution({
      save: params.save,
      yearJump: params.yearJump,
      nextWorldYear: params.nextWorldYear,
      memories: params.memories,
      reason,
    });
  try {
    const cfg = params.apiConfig;
    if (cfg?.crossLifeAiEvolution === false) return local('已关闭 AI 推演');
    if (!cfg || !cfg.apiKey || !cfg.apiKey.trim()) return local('未配置 API Key');
    // 第 100 世之后进入终局，不再转生，不调用
    if ((params.save.state?.lifeNumber ?? 1) >= 100) return local('百世终局');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CROSS_LIFE_EVOLUTION_TIMEOUT_MS);
    try {
      const userPrompt = buildCrossLifeEvolutionUserPrompt(params);
      const req = buildEvolutionRequest(cfg, userPrompt);
      const resp = await fetchWithNativeFallback(req.endpoint, {
        method: 'POST',
        headers: req.headers,
        body: JSON.stringify(req.body),
        signal: controller.signal,
      });
      if (!resp.ok) return local(`接口返回 HTTP ${resp.status}`);
      const text = await resp.text();
      const content = extractContent(text, cfg.protocol === 'gemini');
      const fallbackBase = local('');
      return parseCrossLifeEvolutionJson(
        content,
        fallbackBase,
        pickImportantNpcs(params.save.npcs).map((n) => n.name)
      );
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const aborted = (err as Error)?.name === 'AbortError';
    return local(aborted ? '推演超时' : `推演失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

/** 供提示词与界面使用的精简故人变迁（每条一行） */
export function summarizeNpcFates(fates: CrossLifeNpcFate[], yearJump: number): string[] {
  return fates
    .slice(0, 4)
    .map((f) => `${f.name}：${statusLabel(f.status)}${f.newTitleOrRealm ? `，${f.newTitleOrRealm}` : ''}，${clip(f.fateNote, 36)}`)
    .map((s) => clip(s, 60))
    .filter(Boolean)
    .slice(0, yearJump > 0 ? 4 : 4);
}

/**
 * 按演化结果更新前世故人状态：标记生死、更新称号/境界，并注明「前世故人·历经XX载」。
 * 在既有的跨世 NPC 演化之后调用，演化结果优先。
 */
export function applyCrossLifeNpcFates(
  npcs: NpcProfile[] | undefined,
  fates: CrossLifeNpcFate[] | undefined,
  yearJump: number
): NpcProfile[] {
  const list = Array.isArray(npcs) ? npcs : [];
  if (!Array.isArray(fates) || fates.length === 0) return list;
  const byName = new Map(fates.map((f) => [f.name.trim(), f]));
  return list.map((n) => {
    const f = byName.get((n.name || '').trim());
    if (!f) return n;
    const tag = `前世故人·历经${Math.round(yearJump)}载`;
    let summary = n.summary || '';
    // 去掉既有跨世演化的默认「故人寿尽」尾巴，避免与演化结果矛盾（如演化判定其仍在世）
    summary = summary.replace(/（第 \d+ 世流年已逝，故人寿尽）/g, '');
    const note = `${tag}：${f.fateNote || statusLabel(f.status)}`;
    if (!summary.includes(tag)) summary = `${summary}${summary ? ' ' : ''}（${note}）`;
    const next: NpcProfile = {
      ...n,
      status: f.status,
      summary: summary.slice(0, 220),
      updatedAt: Date.now(),
    };
    if (f.newTitleOrRealm && f.newTitleOrRealm.trim()) {
      const v = f.newTitleOrRealm.trim();
      if (CULTIVATOR_RE.test(v) || /(凡人|武者|后天|先天|宗师)/.test(v)) next.realm = v;
      else next.title = v;
    }
    return next;
  });
}

/** 把 worldSeeds 转成新一世的公开记忆条目 */
export function buildWorldSeedMemories(
  saveId: string,
  nextLifeNumber: number,
  seeds: CrossLifeWorldSeed[] | undefined
): MemoryItem[] {
  if (!saveId || !Array.isArray(seeds)) return [];
  const now = Date.now();
  return seeds.slice(0, 4).map((sd, i) => {
    const item: MemoryItem = {
      id: `mem-evo-${now}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      saveId,
      lifeNumber: nextLifeNumber,
      category: VALID_CATEGORIES.includes(sd.category) ? sd.category : 'event',
      title: clip(sd.title, 48) || `跨世变局${i + 1}`,
      content: clip(sd.content, 400),
      tags: ['跨世演化', '沧海桑田'],
      importance: 4,
      pinned: false,
      status: 'active',
      embedding: null,
      embeddingModel: null,
      createdAt: now + i,
      updatedAt: now + i,
      visibility: 'public',
    };
    if (Array.isArray(sd.entities) && sd.entities.length > 0) {
      item.entities = sd.entities.map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
    }
    return item;
  });
}
