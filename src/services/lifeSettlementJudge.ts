import type {
  ApiConfig,
  MemoryItem,
  RatingGrade,
  SaveSlot,
  SettlementData,
  SettlementPointBreakdownItem,
} from '../types/game';
import { ALL_REALMS } from '../data/worldRules';
import { compressOldMessages } from './stateEngine';
import { requestAuxJsonCompletionDetailed, resolveAuxModelConfig } from './llmClient';
import { buildCalamityJudgeReference } from './worldCalamity';

export const SETTLEMENT_JUDGE_TEMPERATURE = 0.35;
export const SETTLEMENT_JUDGE_MAX_TOKENS = 1600;
export const SETTLEMENT_JUDGE_TIMEOUT_MS = 25000;
export const SETTLEMENT_MAX_POINTS = 2000;
export const SHORT_LIFE_MAX_POINTS = 10;

const VALID_RATINGS: RatingGrade[] = ['凡庸', '坚韧', '惊鸿', '逆命', '传世', '绝巅'];

/** 六维单项上限（略宽于基准区间，防止模型给出离谱数字） */
const DIMENSION_CAPS: { key: string; match: RegExp; cap: number }[] = [
  { key: '存活与历练', match: /存活|历练|寿/, cap: 600 },
  { key: '境界突破', match: /境界|突破|修为/, cap: 1000 },
  { key: '修仙百艺', match: /百艺|技艺|丹|器|阵|符/, cap: 400 },
  { key: '后手与因果', match: /后手|因果|羁绊|传承|产业|宗门|家族/, cap: 50 },
  { key: '秘境与奇遇', match: /秘境|奇遇|机缘|异宝|古墓/, cap: 80 },
  { key: '壮举与道心', match: /壮举|道心|功德|义/, cap: 150 },
];

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

/** 后台辅助模型是否已配置（未配置则不发起核算，也不记为已尝试） */
export function isSettlementJudgeAvailable(apiConfig: ApiConfig): boolean {
  try {
    return Boolean(resolveAuxModelConfig(apiConfig));
  } catch {
    return false;
  }
}

/** 境界高低序号；无法识别返回 -1 */
export function realmRank(realm: string | undefined): number {
  const r = (realm || '').trim();
  if (!r) return -1;
  const exact = ALL_REALMS.indexOf(r);
  if (exact >= 0) return exact;
  const keys: [RegExp, string][] = [
    [/仙人/, '仙人境'],
    [/羽化十重|飞升/, '羽化十重·飞升境'],
    [/羽化九重/, '羽化九重'],
    [/羽化八重/, '羽化八重'],
    [/羽化七重/, '羽化七重'],
    [/羽化六重|心魔/, '羽化六重·心魔大劫'],
    [/羽化五重|精神世界/, '羽化五重·精神世界'],
    [/羽化四重|精神领域/, '羽化四重·精神领域'],
    [/羽化三重|无漏/, '羽化三重·无漏金身'],
    [/羽化二重/, '羽化二重·神力'],
    [/羽化/, '羽化一重·无疆'],
    [/改命/, '通灵十重·改命'],
    [/信命/, '通灵十重·信命'],
    [/知命|十重/, '通灵十重·知命'],
    [/法相|九重/, '通灵九重·法相'],
    [/金身|八重/, '通灵八重·金身'],
    [/金丹|七重/, '通灵七重·金丹'],
    [/灵台|六重/, '通灵六重·灵台'],
    [/神通|五重/, '通灵五重·神通'],
    [/神识|四重/, '通灵四重·神识'],
    [/凝神|三重/, '通灵三重·凝神'],
    [/初窥|二重/, '通灵二重·初窥'],
    [/通灵/, '通灵一重·入门'],
    [/大妖胚|大先天/, '武者·大先天'],
    [/半妖/, '武者·小先天'],
    [/凝脉小妖/, '武者·大后天'],
    [/淬骨小妖/, '武者·小后天'],
    [/小妖.*高阶|高阶.*小妖/, '武者·一流'],
    [/小妖.*中阶|中阶.*小妖/, '武者·二流'],
    [/小妖/, '武者·三流'],
    [/大先天/, '武者·大先天'],
    [/先天/, '武者·小先天'],
    [/大后天/, '武者·大后天'],
    [/后天/, '武者·小后天'],
    [/一流/, '武者·一流'],
    [/二流/, '武者·二流'],
    [/三流|武者/, '武者·三流'],
  ];
  for (const [re, name] of keys) {
    if (re.test(r)) return ALL_REALMS.indexOf(name);
  }
  if (/凡人|凡兽|平民|农夫|孩童/.test(r)) return 0;
  return -1;
}

export function countLifeAssistantTurns(save: Pick<SaveSlot, 'messages'>): number {
  return (save.messages ?? []).filter((m) => m && m.role === 'assistant').length;
}

const SUICIDE_RE = /自尽|自杀|自刎|自戕|自裁|寻死|自寻短见|自绝|服毒自|了结(自己|性命|此生)|主动赴死|求死|自行了断|自我了断/;

/**
 * 反刷分铁律（本地判定）：本世只有 1~2 回合，且是刻意寻死，或几乎毫无作为。
 * 毫无作为：没有重要记忆（重要度 >= 3），且没有本世新学的功法/百艺。
 */
export function isShortFarmLife(save: SaveSlot, memories: MemoryItem[], baseSettlement: SettlementData): boolean {
  const turns = countLifeAssistantTurns(save);
  if (turns > 2) return false;
  const life = save.state.lifeNumber;
  const tail = (save.messages ?? [])
    .slice(-4)
    .map((m) => (m.rawAction || '') + ' ' + (m.content || ''))
    .join('\n');
  const causeText = [baseSettlement.causeOfDeath, baseSettlement.summary, tail].filter(Boolean).join('\n');
  if (SUICIDE_RE.test(causeText)) return true;
  const important = (memories ?? []).filter(
    (m) => m && m.lifeNumber === life && !m.supersededBy && (m.importance ?? 0) >= 3
  ).length;
  const learned = (save.state.skills ?? []).filter((s) => s && !s.isPastLifeMemory).length;
  return important === 0 && learned === 0;
}

/** 本世是否只是重复了前世已经达到过的低阶境界（通灵以下） */
export function isRepeatedLowRealm(save: SaveSlot): boolean {
  const cur = realmRank(save.state.realm);
  if (cur < 0) return false;
  const tonglingStart = ALL_REALMS.indexOf('通灵一重·入门');
  if (cur >= tonglingStart) return false;
  let pastMax = -1;
  for (const p of save.pastLives ?? []) {
    const r = realmRank(p?.finalRealm);
    if (r > pastMax) pastMax = r;
  }
  return pastMax >= 0 && cur <= pastMax;
}

function dimensionCap(dimension: string): { name: string; cap: number; isRealm: boolean } {
  for (const d of DIMENSION_CAPS) {
    if (d.match.test(dimension)) return { name: d.key, cap: d.cap, isRealm: d.key === '境界突破' };
  }
  return { name: dimension || '其他', cap: 150, isRealm: false };
}

/** 按比例缩小明细，使总和不超过 limit，并保持整数、各项不为负 */
function scaleDown(items: SettlementPointBreakdownItem[], limit: number): SettlementPointBreakdownItem[] {
  const sum = items.reduce((a, b) => a + b.points, 0);
  if (sum <= limit) return items;
  if (sum <= 0) return items;
  const scaled = items.map((it) => ({ ...it, points: Math.floor((it.points * limit) / sum) }));
  let rest = limit - scaled.reduce((a, b) => a + b.points, 0);
  for (let i = 0; i < scaled.length && rest > 0; i++) {
    if (items[i].points > 0) {
      scaled[i].points += 1;
      rest -= 1;
    }
  }
  return scaled;
}

export function sumBreakdown(items: SettlementPointBreakdownItem[] | undefined): number {
  return (items ?? []).reduce((a, b) => a + (Number.isFinite(b.points) ? b.points : 0), 0);
}

function pickTopMemories(memories: MemoryItem[], life: number): MemoryItem[] {
  const list = (memories ?? []).filter((m) => m && m.lifeNumber === life && !m.supersededBy);
  const top = [...list]
    .sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0) || (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, 15);
  return top.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

function recentTurns(save: SaveSlot): string {
  const msgs = save.messages ?? [];
  const out: string[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (!m || m.role !== 'assistant') continue;
    const prev = msgs[i - 1];
    const action = m.rawAction || (prev && prev.role === 'user' ? prev.content : '');
    out.push(`- 行动「${clip(action, 40) || '（开篇）'}」→ ${clip(m.content, 260)}`);
  }
  return out.slice(-3).join('\n') || '（无）';
}

const JUDGE_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的「天道结算官」。一世落幕时，你根据本世完整生平与记忆，逐条核算轮回点数。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。breakdown 精简控制在 4~8 条以内，输出紧凑单行合法 JSON，不要换行缩进和多余解释，确保在额度内完整闭合。格式：' +
  '{"rating":"凡庸|坚韧|惊鸿|逆命|传世|绝巅","summary":"百字左右盖棺定论","causeOfDeath":"死因简述","breakdown":[{"dimension":"维度名","deed":"具体事迹，30字内","points":整数}],"highlightEvents":["生平高光"]}。' +
  'breakdown 按以下六个维度逐条列出真实发生过的事迹，没有的维度不要硬凑，同一事迹不要重复计分：' +
  '1. 存活与历练：凡俗终老 10~20；历经风波逾古稀 20~30；通灵以上每百年 +15~25。' +
  '2. 境界突破：一流至大先天 +15~30；通灵一至三重 +40~60；灵台/金丹 +80~150；金身/法相/逆天 +200~400；羽化及以上 +500~1000。若本世只是重复前世已达到过的低阶境界，境界项减半。' +
  '3. 修仙百艺：一至三品 +15~40；四至六品 +60~150；七品及以上 +200~400。' +
  '4. 后手与因果：建产业/家族/宗门、藏下跨世宝物、留下深远羁绊 +10~50。' +
  '5. 秘境与奇遇：探险地古墓、破解上古秘辛、收得异宝 +20~80。' +
  '6. 壮举与道心：救下众人、守城护民、越级斩魔、逆天改命、改变一方格局或坚守道心至死不悔 +30~150，按实际影响大小客观给分。' +
  '反刷分铁律：若本世极短（仅 1~2 回合便刻意寻死自杀、毫无作为），总评必须给「凡庸」，全部点数合计严格限制在 0~10 点。' +
  '严格按六维基准大方核定，刷新历史最高境界至金身/法相/逆天三境时境界项须落在 200~400 点，严禁克扣压低应得点数。' +
  '只依据给出的生平材料，不得编造材料中没有的事迹。';

/** 本世终局境界对应的境界突破全额保底（对照世界书六维基准的下限） */
function realmBaseFloor(rank: number): number {
  if (rank >= 30) return 1000; // 仙人境
  if (rank >= 25) return 750; // 羽化六至十重
  if (rank >= 20) return 500; // 羽化一至五重
  if (rank >= 17) return 320; // 通灵十重·逆天三境（知命/信命/改命）
  if (rank === 16) return 260; // 通灵九重·法相
  if (rank === 15) return 200; // 通灵八重·金身
  if (rank === 14) return 140; // 通灵七重·金丹
  if (rank === 13) return 90; // 通灵六重·灵台
  if (rank >= 11) return 65; // 通灵四至五重
  if (rank >= 8) return 40; // 通灵一至三重
  if (rank >= 3) return 15; // 一流至大先天
  return 0; // 凡人/三流/二流或无法识别
}

/**
 * 境界突破保底下限：按本世终局境界给基准下限；
 * 若有前世且本世没有刷新历世最高境界，则折半，避免重复旧境界刷分。
 */
export function computeRealmPointsFloor(save: SaveSlot): number {
  const rank = realmRank(save.state?.realm);
  const baseFloor = realmBaseFloor(rank);
  if (baseFloor <= 0) return 0;
  let pastMaxRank = -1;
  for (const p of save.pastLives ?? []) {
    const r = realmRank(p?.finalRealm);
    if (r > pastMaxRank) pastMaxRank = r;
  }
  if (pastMaxRank >= 0 && rank <= pastMaxRank) return Math.floor(baseFloor * 0.5);
  return baseFloor;
}

export const FEAT_HARBINGER_FLOOR = 80;

function dimensionIndex(items: SettlementPointBreakdownItem[], name: string): number {
  return items.findIndex((it) => it && dimensionCap(it.dimension || '').name === name);
}

function dimensionSum(items: SettlementPointBreakdownItem[], name: string): number {
  return items.reduce(
    (a, it) => (it && dimensionCap(it.dimension || '').name === name ? a + (Number.isFinite(it.points) ? it.points : 0) : a),
    0
  );
}

/** 把某一维度抬到 floor：已有该项则补足差额，没有则补一条 */
function raiseDimension(
  items: SettlementPointBreakdownItem[],
  name: string,
  floor: number,
  deed: string
): SettlementPointBreakdownItem[] {
  if (floor <= 0) return items;
  const idx = dimensionIndex(items, name);
  if (idx < 0) return [...items, { dimension: name, deed: clip(deed, 60), points: floor }];
  const sum = dimensionSum(items, name);
  if (sum >= floor) return items;
  const next = items.map((it) => ({ ...it }));
  next[idx].points += floor - sum;
  return next;
}

const HARBINGER_TEXT_RE = /劫子|羽化/;

/** 本世是否曾为大劫劫子，或死因/总结写到劫子、羽化（如硬撼羽化级强者） */
export function isHarbingerOrFacedAscended(
  save: SaveSlot,
  texts: (string | undefined | null)[] = []
): boolean {
  if (save.activeCalamity && save.activeCalamity.protagonistRole === 'harbinger') return true;
  return texts.some((t) => typeof t === 'string' && HARBINGER_TEXT_RE.test(t));
}

/**
 * 代码保底：境界突破不低于境界保底；劫子/硬撼羽化时壮举与道心不低于 80。
 * 调用方必须先排除反刷分短世（shortFarm），本函数不自行判断。
 */
export function applySettlementFloors(
  items: SettlementPointBreakdownItem[],
  save: SaveSlot,
  texts: (string | undefined | null)[] = []
): SettlementPointBreakdownItem[] {
  let next = items.map((it) => ({ ...it }));
  const realmFloor = computeRealmPointsFloor(save);
  if (realmFloor > 0) {
    next = raiseDimension(next, '境界突破', realmFloor, '本世修至' + (save.state?.realm ?? ''));
  }
  if (isHarbingerOrFacedAscended(save, texts)) {
    next = raiseDimension(next, '壮举与道心', FEAT_HARBINGER_FLOOR, '本世身为大劫劫子或硬撼羽化强者');
  }
  return next;
}

export interface JudgeLifeSettlementParams {
  save: SaveSlot;
  memories: MemoryItem[];
  baseSettlement: SettlementData;
  apiConfig: ApiConfig;
}

export interface JudgeLifeSettlementOutcome {
  settlement: SettlementData | null;
  /** 失败时的简短原因，例如：接口超时 / HTTP XXX / 返回格式异常 / 未配置辅助模型 */
  failureReason?: string;
}

/**
 * 天道结算官：一世终结时核算一次功过明细。
 * 失败、超时、未配置或返回不合格时 settlement 为 null，并附带简短失败原因；调用方沿用原结算。
 * 自动核算仍应忽略失败原因，不打扰玩家。
 */
export async function judgeLifeSettlementWithAI(params: JudgeLifeSettlementParams): Promise<JudgeLifeSettlementOutcome> {
  const { save, memories, baseSettlement, apiConfig } = params;
  try {
    const st = save.state;
    const life = st.lifeNumber;
    const turns = countLifeAssistantTurns(save);
    const pastMax = (save.pastLives ?? [])
      .map((p) => p?.finalRealm)
      .filter(Boolean)
      .reduce<{ name: string; rank: number } | null>((best, name) => {
        const rank = realmRank(name);
        return !best || rank > best.rank ? { name, rank } : best;
      }, null);
    const skills = (st.skills ?? [])
      .map((s) => `${s.name}${s.category ? '（' + s.category + (s.rank ? '·' + s.rank : '') + '）' : ''}${s.isPastLifeMemory ? '［前世记忆］' : ''}`)
      .slice(0, 30);
    const karma = (st.karma ?? [])
      .slice(-12)
      .map((k) => `- ${clip(k.title, 24)}${k.resolved ? '（已了）' : ''}：${clip(k.detail, 60)}`);
    const npcs = (save.npcs ?? [])
      .filter((n) => n && (n.metLife === life || typeof n.metLife !== 'number'))
      .sort((a, b) => Math.abs(b.affinity ?? 0) - Math.abs(a.affinity ?? 0))
      .slice(0, 10)
      .map((n) => `- ${clip(n.name, 16)}${n.title ? '（' + clip(n.title, 16) + '）' : ''} 好感${n.affinity ?? 0}${n.status ? ' ' + n.status : ''}：${clip(n.summary, 50)}`);
    const recap = clip(save.aiStoryRecap, 600) || clip(compressOldMessages(save, 14) || save.compressedMemory, 900);
    const topMem = pickTopMemories(memories, life).map(
      (m) => `- [${m.importance ?? 1}] ${clip(m.title, 24)}：${clip(m.content, 90)}`
    );
    const shortFarm = isShortFarmLife(save, memories, baseSettlement);
    const repeatedLow = isRepeatedLowRealm(save);

    const userPrompt = [
      `【本世】第${life}世「${st.identity?.name ?? ''}」，享年${st.age}岁（寿元上限${st.maxAge}岁），终局境界：${st.realm}，本世经历回合数：${turns}。`,
      `死因：${clip(baseSettlement.causeOfDeath, 80) || '未载'}。原结算评定：${baseSettlement.rating}，原结算点数：${baseSettlement.pointsEarned}。`,
      `【防刷分参考】历世历史最高境界：${pastMax ? pastMax.name : '（无前世）'}。${repeatedLow ? '本世境界属于重复前世已达过的低阶境界，境界项应减半。' : ''}${
        shortFarm ? '本世极短且疑似刻意寻死或毫无作为，若确属如此，按反刷分铁律处理。' : ''
      }`,
      `【已习功法与百艺】${skills.length ? skills.join('、') : '（无）'}`,
      `【本世因果】\n${karma.length ? karma.join('\n') : '（无）'}`,
      `【重要人物】\n${npcs.length ? npcs.join('\n') : '（无）'}`,
      `【本世前情】${recap || clip(baseSettlement.summary, 300) || '（无）'}`,
      `【本世重要记忆】\n${topMem.length ? topMem.join('\n') : '（无）'}`,
      `【最近 3 轮临终剧情】\n${recentTurns(save)}`,
      buildCalamityJudgeReference(save),
      '请只输出 JSON。',
    ].join('\n\n');

    const outcome = await requestAuxJsonCompletionDetailed<Record<string, unknown>>({
      apiConfig,
      systemPrompt: JUDGE_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: SETTLEMENT_JUDGE_MAX_TOKENS,
      temperature: SETTLEMENT_JUDGE_TEMPERATURE,
      timeoutMs: SETTLEMENT_JUDGE_TIMEOUT_MS,
      // 优先关闭深度思考，避免思考过程拖慢核算；接口若因此返回 400 会自动去掉该参数再试
      thinkingMode: 'off',
    });
    const raw = outcome.value;
    if (!raw || typeof raw !== 'object') {
      return { settlement: null, failureReason: outcome.failureReason || '返回格式异常' };
    }
    const listCandidates = [raw.breakdown, raw.pointBreakdown, raw.items, raw.details];
    const rawList = listCandidates.find((v) => Array.isArray(v)) as unknown[] | undefined;
    if (!rawList) return { settlement: null, failureReason: '返回格式异常' };

    let items: SettlementPointBreakdownItem[] = [];
    for (const entry of rawList.slice(0, 16)) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const dimRaw = clip(e.dimension ?? e.category ?? e.name, 16);
      const deed = clip(e.deed ?? e.detail ?? e.reason ?? e.desc, 60);
      let ptsNum = NaN;
      if (typeof e.points === 'number') {
        ptsNum = e.points;
      } else if (typeof e.points === 'string') {
        const m = e.points.match(/-?\d+(?:\.\d+)?/);
        ptsNum = m ? Number(m[0]) : NaN;
      }
      if (!deed || !Number.isFinite(ptsNum)) continue;
      const dim = dimensionCap(dimRaw);
      let points = Math.max(0, Math.min(dim.cap, Math.round(ptsNum)));
      if (dim.isRealm && repeatedLow) points = Math.floor(points / 2);
      items.push({ dimension: dimRaw ? dim.name : '其他', deed, points });
    }
    if (items.length === 0) return { settlement: null, failureReason: '返回格式异常' };

    const aiSummary = clip(raw.summary, 300);
    const aiCause = clip(raw.causeOfDeath, 80);
    // 代码保底：反刷分短世绝不抬升
    if (!shortFarm) {
      items = applySettlementFloors(items, save, [
        baseSettlement.causeOfDeath,
        baseSettlement.summary,
        aiCause,
        aiSummary,
      ]);
    }

    items = scaleDown(items, SETTLEMENT_MAX_POINTS);
    let rating: RatingGrade =
      typeof raw.rating === 'string' && VALID_RATINGS.includes(raw.rating.trim() as RatingGrade)
        ? (raw.rating.trim() as RatingGrade)
        : baseSettlement.rating;
    if (shortFarm) {
      items = scaleDown(items, SHORT_LIFE_MAX_POINTS);
      rating = '凡庸';
    }
    const pointsEarned = Math.max(0, Math.min(SETTLEMENT_MAX_POINTS, sumBreakdown(items)));

    const highlights = Array.isArray(raw.highlightEvents)
      ? raw.highlightEvents.map((h) => clip(h, 40)).filter(Boolean).slice(0, 6)
      : [];
    const summary = aiSummary;
    const cause = aiCause;

    return {
      settlement: {
      ...baseSettlement,
      summary: summary || baseSettlement.summary,
      rating,
      pointsEarned,
      causeOfDeath: baseSettlement.causeOfDeath || cause || undefined,
      highlightEvents: highlights.length > 0 ? highlights : baseSettlement.highlightEvents,
      pointBreakdown: items,
      judgedByAi: true,
      judgeAttempted: true,
      },
    };
  } catch {
    return { settlement: null, failureReason: '返回格式异常' };
  }
}
