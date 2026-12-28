import type {
  ApiConfig,
  CalamityArchiveEntry,
  CalamitySnapshot,
  DynamicMapLandmark,
  MapRegionOverride,
  SaveSlot,
  StoryMessage,
  WorldCalamity,
  WorldCalamityStage,
  CalamityProtagonistRole,
} from '../types/game';
import type { JiuzhouRegionId, JiuzhouRiskLevel } from '../data/jiuzhouMap';
import { REGION_BY_ID, resolveLocationMatch } from '../data/jiuzhouMap';
import { DEFAULT_WORLD_YEAR, resolveWorldYear } from './chronicle';
import { effectiveRegionRisk, placeDynamicLandmark } from './dynamicMap';
import { requestAuxJsonCompletion } from './llmClient';
import { JIUZHOU_LANDMARKS } from '../data/jiuzhouMap';

export const CALAMITY_STAGE_LABEL: Record<WorldCalamityStage, string> = {
  omen: '山雨欲来',
  outbreak: '大劫降临',
  aftermath: '劫尽余波',
};

const REGION_IDS: JiuzhouRegionId[] = ['qingzhou', 'beijiang', 'zhongzhou', 'yinmai', 'haiwai'];
const STAGES: WorldCalamityStage[] = ['omen', 'outbreak', 'aftermath'];
const PROTAGONIST_ROLES: CalamityProtagonistRole[] = ['bystander', 'savior', 'harbinger'];

/** 大劫降临至少经历这么多回合，才允许因岁月流逝进入劫尽余波 */
export const OUTBREAK_MIN_TURNS = 6;
/** 大劫降临满这么多回合后，即使岁月未满也会进入劫尽余波 */
export const OUTBREAK_MAX_TURNS = 8;

function normalizeProtagonistRole(raw: unknown): CalamityProtagonistRole | undefined {
  return PROTAGONIST_ROLES.includes(raw as CalamityProtagonistRole) ? (raw as CalamityProtagonistRole) : undefined;
}
const RISK_LADDER: JiuzhouRiskLevel[] = ['低险', '中险', '高险', '绝地'];

/** 距上次大劫结束至少这么多年，才会酝酿下一次 */
export const CALAMITY_GAP_YEARS = 12;
/** 距上次大劫平息（或本世开始）已推进满这么多正文回合，也允许酝酿下一次 */
export const CALAMITY_GAP_TURNS = 12;
/** 从未发生过大劫的存档，至少历经这么多年（或本世满 10 回合）才可能迎来第一次 */
export const FIRST_CALAMITY_YEARS = 12;
export const FIRST_CALAMITY_TURNS = 10;

export function isWorldCalamityEnabled(apiConfig: Pick<ApiConfig, 'enableWorldCalamity'> | null | undefined): boolean {
  return apiConfig?.enableWorldCalamity !== false;
}

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function finiteInt(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n) : undefined;
}

export function calamityRegionName(regionId: JiuzhouRegionId | 'all' | undefined): string {
  if (!regionId || regionId === 'all') return '九州';
  return REGION_BY_ID[regionId]?.name ?? '九州';
}

export function calamityStageLabel(stage: WorldCalamityStage | undefined): string {
  return (stage && CALAMITY_STAGE_LABEL[stage]) || '山雨欲来';
}

/** 把模型或旧数据里的地域写法归一成大州 ID 或 'all' */
export function normalizeCalamityRegion(raw: unknown): JiuzhouRegionId | 'all' | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim();
  if (!v) return undefined;
  if (v === 'all' || /九州|天下|全境|各地/.test(v)) return 'all';
  if ((REGION_IDS as string[]).includes(v)) return v as JiuzhouRegionId;
  const hit = resolveLocationMatch(v);
  return hit.region?.id ?? hit.landmark?.regionId ?? undefined;
}

export function protagonistRegionId(save: Pick<SaveSlot, 'state'>): JiuzhouRegionId | undefined {
  const text = save.state?.identity?.region ?? '';
  const hit = resolveLocationMatch(text);
  return hit.region?.id ?? hit.landmark?.regionId ?? undefined;
}

export function sanitizeWorldCalamity(raw: unknown): WorldCalamity | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = clip(r.title, 30);
  if (!title) return null;
  const stage = STAGES.includes(r.stage as WorldCalamityStage) ? (r.stage as WorldCalamityStage) : 'omen';
  const startedYear = finiteInt(r.startedYear) ?? DEFAULT_WORLD_YEAR;
  const out: WorldCalamity = {
    id: typeof r.id === 'string' && r.id ? r.id : 'cal-' + hashString(title + startedYear).toString(36),
    title,
    regionId: normalizeCalamityRegion(r.regionId) ?? 'all',
    stage,
    summary: clip(r.summary, 120),
    impactNote: clip(r.impactNote, 120),
    startedYear,
    stageChangedYear: finiteInt(r.stageChangedYear) ?? startedYear,
    stageTurns: Math.max(0, finiteInt(r.stageTurns) ?? 0),
  };
  if (typeof r.startedTurnId === 'string' && r.startedTurnId) out.startedTurnId = r.startedTurnId;
  if (typeof r.stageTurnId === 'string' && r.stageTurnId) out.stageTurnId = r.stageTurnId;
  if (Array.isArray(r.raisedRegions)) {
    const raised = r.raisedRegions.filter((x): x is JiuzhouRegionId => (REGION_IDS as unknown[]).includes(x));
    if (raised.length) out.raisedRegions = raised;
  }
  const role = normalizeProtagonistRole(r.protagonistRole);
  if (role) out.protagonistRole = role;
  return out;
}

export function sanitizeCalamityHistory(raw: unknown): CalamityArchiveEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: CalamityArchiveEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const title = clip(r.title, 30);
    if (!title) continue;
    const entry: CalamityArchiveEntry = {
      title,
      regionId: normalizeCalamityRegion(r.regionId) ?? 'all',
      startYear: finiteInt(r.startYear) ?? DEFAULT_WORLD_YEAR,
      endYear: finiteInt(r.endYear) ?? finiteInt(r.startYear) ?? DEFAULT_WORLD_YEAR,
      outcome: clip(r.outcome, 80),
    };
    const role = normalizeProtagonistRole(r.protagonistRole);
    if (role) entry.protagonistRole = role;
    out.push(entry);
  }
  return out.slice(-30);
}

export function captureCalamitySnapshot(save: SaveSlot): CalamitySnapshot {
  const snap: CalamitySnapshot = {
    activeCalamity: save.activeCalamity ? { ...save.activeCalamity } : null,
    calamityHistory: Array.isArray(save.calamityHistory) ? save.calamityHistory.map((e) => ({ ...e })) : [],
  };
  if (typeof save.lastCalamityEndYear === 'number') snap.lastCalamityEndYear = save.lastCalamityEndYear;
  if (Array.isArray(save.mapRegionOverrides)) snap.mapRegionOverrides = save.mapRegionOverrides.map((o) => ({ ...o }));
  return snap;
}

function lifeTurns(save: Pick<SaveSlot, 'messages'>): number {
  return (save.messages ?? []).filter((m) => m && m.role === 'assistant').length;
}

function lifeStartYear(save: SaveSlot): number {
  const years = (save.messages ?? [])
    .map((m) => m?.worldYearBefore)
    .filter((y): y is number => typeof y === 'number' && Number.isFinite(y));
  return years.length ? Math.min(...years) : resolveWorldYear(save);
}

/**
 * 距离上次大劫平息已推进的本世正文回合数。
 * 本世消息从本世开始记录（转生时清空），所以：
 * - 上次大劫在本世内平息：数平息那一回合之后的正文回合；
 * - 上次大劫在前世平息、或本世消息里看不出平息点（旧消息没有大劫快照）：从本世开始数。
 * 平息点由各回合开始前的大劫快照推断：某回合开始时仍有大劫，而下一回合开始时（或当前存档）已没有。
 */
function turnsSinceLastCalamityEnd(save: SaveSlot): number {
  const msgs = (save.messages ?? []).filter((m) => m && m.role === 'assistant');
  let endIdx = -1;
  for (let i = 0; i < msgs.length; i++) {
    const before = msgs[i].calamitySnapshotBefore;
    if (!before) continue;
    const afterActive =
      i + 1 < msgs.length
        ? msgs[i + 1].calamitySnapshotBefore
          ? Boolean(msgs[i + 1].calamitySnapshotBefore?.activeCalamity)
          : undefined
        : Boolean(save.activeCalamity);
    if (afterActive === undefined) continue;
    if (before.activeCalamity && !afterActive) endIdx = i;
  }
  if (endIdx < 0) return msgs.length;
  return msgs.length - 1 - endIdx;
}

function neverHadCalamity(save: SaveSlot): boolean {
  return (
    typeof save.lastCalamityEndYear !== 'number' &&
    (!Array.isArray(save.calamityHistory) || save.calamityHistory.length === 0)
  );
}

/** 是否到了该酝酿下一次大劫的时候（只看岁月与回合，不调用模型） */
export function shouldBrewCalamity(save: SaveSlot, apiConfig: Pick<ApiConfig, 'enableWorldCalamity'>): boolean {
  if (!isWorldCalamityEnabled(apiConfig)) return false;
  if (save.activeCalamity) return false;
  if (save.pendingSettlement || save.isEnded) return false;
  const year = resolveWorldYear(save);
  if (!neverHadCalamity(save)) {
    const last =
      typeof save.lastCalamityEndYear === 'number'
        ? save.lastCalamityEndYear
        : Math.max(...(save.calamityHistory ?? []).map((e) => e.endYear));
    return year - last >= CALAMITY_GAP_YEARS || turnsSinceLastCalamityEnd(save) >= CALAMITY_GAP_TURNS;
  }
  const sinceOrigin = year - DEFAULT_WORLD_YEAR;
  const inLife = year - lifeStartYear(save);
  return sinceOrigin >= FIRST_CALAMITY_YEARS || inLife >= FIRST_CALAMITY_YEARS || lifeTurns(save) >= FIRST_CALAMITY_TURNS;
}

interface CalamityTemplate {
  title: string;
  regionId: JiuzhouRegionId | 'all';
  summary: string;
  impactNote: string;
}

const TEMPLATES: CalamityTemplate[] = [
  {
    title: '北疆妖潮破关',
    regionId: 'beijiang',
    summary: '镇妖关外群山妖气冲霄，兽群连夜南迁，关隘烽火连月不熄',
    impactNote: '北疆商路断绝，边军与宗门急募修士守关，辟谷丹与疗伤药价飞涨',
  },
  {
    title: '魔宗血祭之乱',
    regionId: 'yinmai',
    summary: '隐脉深处魔宗暗中血祭，数座凡俗村镇一夜人去屋空，正道开始追查',
    impactNote: '暗市人心惶惶，散修结伴而行，各派互相猜忌，悬赏缉魔的告示贴满坊市',
  },
  {
    title: '灵脉寒潮',
    regionId: 'zhongzhou',
    summary: '地底灵脉忽生寒潮，数处灵田灵气骤减，宗门灵石产出连年下滑',
    impactNote: '灵石紧缺，宗门削减外门供奉，散修为争夺残存灵地屡起争斗',
  },
  {
    title: '古墓失控',
    regionId: 'qingzhou',
    summary: '青州荒山古墓封印松动，墓中阴物夜出伤人，附近州县人心惶惶',
    impactNote: '官府与仙族联手封山，也有胆大散修趁乱潜入古墓寻宝',
  },
  {
    title: '正魔血战',
    regionId: 'zhongzhou',
    summary: '正道诸宗与魔道联盟积怨爆发，中州边境连番大战，双方折损惨重',
    impactNote: '战火波及坊市，丹药法器供不应求，各方都在拉拢散修站队',
  },
  {
    title: '大旱妖乱',
    regionId: 'qingzhou',
    summary: '连年大旱，河渠干涸，饥民流离，饥荒中妖物趁乱袭扰村镇',
    impactNote: '粮价暴涨，流民成群，地方豪族与帮派趁机兼并，乡野盗匪四起',
  },
  {
    title: '海外秘境异变',
    regionId: 'haiwai',
    summary: '海外仙岛秘境灵潮逆乱，岛上禁制崩裂，异兽与上古傀儡四散而出',
    impactNote: '渡海航路受阻，海外灵材断供，也有传闻说秘境深处现出了无主传承',
  },
  {
    title: '心魔疫潮',
    regionId: 'qingzhou',
    summary: '青州坊间怪病蔓延，染病者夜不能寐、心魔丛生，医者束手，流言说是有人散播疫蛊',
    impactNote: '城门盘查染病者，安神丹与清心符一符难求，病患亲眷被邻里驱赶，人心互相猜忌',
  },
  {
    title: '上古仙府坠世',
    regionId: 'zhongzhou',
    summary: '一座上古仙府自云端坠向中州荒原，禁制半开，各大宗门与散修闻风云集争抢',
    impactNote: '通往荒原的道路挤满修士，争夺仙府的血斗日夜不休，周边村镇被强征为营地',
  },
  {
    title: '血月百鬼夜行',
    regionId: 'yinmai',
    summary: '入夜后一轮血月悬空，阴脉鬼物成群出没街巷，白日里也有人无故失踪',
    impactNote: '入夜后坊市闭门，镇鬼符与阳属性法器价格暴涨，夜行商队屡屡失踪',
  },
  {
    title: '仙朝裂土征兵',
    regionId: 'all',
    summary: '仙朝诸王夺嫡，裂土自立，各路兵马四处征召修士与凡俗青壮入伍',
    impactNote: '关卡盘查森严，粮草与兵刃被征购，逃兵与流民沿路乞讨，不愿应征者四处躲藏',
  },
  {
    title: '灵气染煞',
    regionId: 'all',
    summary: '天地灵气中渗入一股阴煞，吐纳者稍有不慎便气血逆乱，多处灵田灵植枯萎',
    impactNote: '闭关修行风险大增，净煞丹药紧缺，靠灵田为生的宗门与散修生计受损',
  },
  {
    title: '荒古凶兽苏醒',
    regionId: 'haiwai',
    summary: '海外深渊中一头荒古凶兽苏醒，掀起滔天巨浪，沿岸岛屿接连遭袭',
    impactNote: '渡海航路断绝，沿海渔村迁徙，凶兽出没之地留下大量兽骨与残宝引来冒险者',
  },
  {
    title: '九州灵脉枯竭',
    regionId: 'all',
    summary: '九州灵气潮汐逐年衰减，多地灵脉枯竭，修士修行愈发艰难',
    impactNote: '灵石与丹药愈发珍贵，宗门收缩山门，散修生计艰难，争夺灵地之风日盛',
  },
];

/** 本地精选大劫池兜底：按地域与纪年确定性挑选，主角所在大州的大劫略优先 */
export function buildLocalCalamity(save: SaveSlot, turnId: string): WorldCalamity {
  const year = resolveWorldYear(save);
  const here = protagonistRegionId(save);
  const seed = hashString(`${save.id}|${year}|${save.state.lifeNumber}|${(save.calamityHistory ?? []).length}`);
  const seen = (save.calamityHistory ?? []).map((e) => (e && typeof e.title === 'string' ? e.title.trim() : '')).filter(Boolean);
  const unused = TEMPLATES.filter((t) => !seen.some((title) => title === t.title || title.includes(t.title) || t.title.includes(title)));
  // 全部用过时退回完整池，避免空池崩溃
  let pool = unused.length ? unused : TEMPLATES;
  if (here && seed % 2 === 0) {
    const local = pool.filter((t) => t.regionId === here || t.regionId === 'all');
    if (local.length) pool = local;
  }
  const t = pool[seed % pool.length];
  return {
    id: 'cal-' + hashString(`${t.title}|${year}|${turnId}`).toString(36),
    title: t.title,
    regionId: t.regionId,
    stage: 'omen',
    summary: t.summary,
    impactNote: t.impactNote,
    startedYear: year,
    stageChangedYear: year,
    stageTurns: 0,
    startedTurnId: turnId,
  };
}

const CALAMITY_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的世局推演者。请为九州推演一场时代级大劫的前兆，要合乎凡人流暗黑修仙世界观，不要出现现代事物。' +
  '严禁局限在妖潮、魔道血祭、灵脉枯竭等固定模板，严禁与「往昔大劫」雷同：名称、起因、形态与受灾方式都要换新。' +
  '请结合当前纪年、地域、前世史迹与主角近况，自由推演千变万化的暗黑修仙纪元变局。形式完全自由，例如：天象/法则异变（血月降临、灵气染煞、九幽裂隙、天雷失控）、疫病与诡异（心魔瘟疫、噬灵蛊潮、百鬼夜行、荒古凶兽苏醒）、人性与格局崩坏（仙朝裂土夺嫡、灵石矿崩引发物价风暴、大宗暗中收割散修、毒丹假药席卷黑市）、机缘与浩劫共生（上古仙府坠世引发血腥争抢、真龙/神兽陨落血雨倾盆）。这些只是举例，不要照抄，也不要每次都回到妖潮、魔宗或灵脉枯竭。' +
  '若主角近期主动实施了掀翻一方格局的大动作（破封、屠宗、引动妖潮/魔乱、自称劫子等），允许直接推演出以主角为核心源头的纪元大劫，标题与摘要围绕主角事迹展开，并在 JSON 中加入 "protagonistRole":"harbinger"。否则不要把主角写成劫源，也不要填写 harbinger。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown：{"title":"大劫名称，12字内","regionId":"qingzhou|beijiang|zhongzhou|yinmai|haiwai|all","summary":"现状，50字内","impactNote":"对世局的现实影响，50字内","protagonistRole":"可选，仅当主角是此劫源头时填 harbinger"}。' +
  '地域代号：qingzhou 青州与凡俗州府，beijiang 北疆与镇妖关，zhongzhou 中州圣域，yinmai 隐脉与暗网，haiwai 海外仙岛与极西荒漠，all 波及九州。';

function recentActionLines(save: SaveSlot): string {
  const users = (save.messages ?? []).filter((m) => m && m.role === 'user');
  const lines = users.slice(-3).map((m, i) => {
    const text = clip(m.rawAction || m.content, 80);
    return `${i + 1}. ${text || '（无）'}`;
  });
  return lines.length ? lines.join('\n') : '（无）';
}

function unresolvedHighRiskKarma(save: SaveSlot): string {
  const life = save.state?.lifeNumber ?? 1;
  const karma = (save.state?.karma ?? [])
    .filter((k) => k && !k.resolved)
    .slice(-6)
    .map((k) => `- ${clip(k.title, 24)}：${clip(k.detail, 50)}`);
  const events = (save.worldEvents ?? [])
    .filter((e) => e && e.status === 'active' && (e.lifeNumber ?? life) === life && e.risk === '高险')
    .slice(0, 4)
    .map((e) => `- 高危事件「${clip(e.title, 24)}」：${clip(e.summary, 50)}`);
  const lines = [...karma, ...events];
  return lines.length ? lines.join('\n') : '（无）';
}

function historyHasTitle(save: SaveSlot, title: string): boolean {
  const t = title.trim();
  if (!t) return false;
  return (save.calamityHistory ?? []).some((e) => {
    const old = e && typeof e.title === 'string' ? e.title.trim() : '';
    return Boolean(old) && (old === t || old.includes(t) || t.includes(old));
  });
}

/** 后台推演一场新大劫：辅助模型失败、超时或返回不合格时，回退本地大劫池。不抛错。 */
export async function generateCalamityInBackground(params: {
  save: SaveSlot;
  apiConfig: ApiConfig;
  turnId: string;
}): Promise<WorldCalamity> {
  const { save, apiConfig, turnId } = params;
  const fallback = () => buildLocalCalamity(save, turnId);
  try {
    const year = resolveWorldYear(save);
    const here = protagonistRegionId(save);
    const regions = REGION_IDS.map((id) => `${id}=${REGION_BY_ID[id].name}（${REGION_BY_ID[id].risk}）`).join('；');
    const past = (save.pastLives ?? [])
      .slice(-4)
      .map((p) => `第${p.lifeNumber}世${p.finalWorldYear ? '·玄历' + p.finalWorldYear + '年' : ''}：${clip(p.summary, 60)}`)
      .join('\n');
    const era = (save.eraChronicles ?? []).slice(-3).map((c) => `玄历${c.year}年：${clip(c.text, 70)}`).join('\n');
    const history = (save.calamityHistory ?? [])
      .slice(-4)
      .map((e) => `${e.title}（${calamityRegionName(e.regionId)}，玄历${e.startYear}~${e.endYear}年）`)
      .join('；');
    const userPrompt = [
      `当前纪年：玄历${year}年，第${save.state.lifeNumber}世。`,
      `主角所在：${clip(save.state.identity?.region, 30) || '未知'}${here ? '（' + here + '）' : ''}。主角境界：${clip(save.state.realm, 16)}。`,
      `九州版图：${regions}`,
      `近世大势：\n${era || '（无）'}`,
      `前世史迹：\n${past || '（无）'}`,
      `往昔大劫：${history || '（无）'}`,
      `主角近期行动（最近 3 轮）：
${recentActionLines(save)}`,
      `未了因果与高危事件：
${unresolvedHighRiskKarma(save)}`,
      '请推演下一场即将酝酿的时代级大劫，并只输出 JSON。不要与往昔大劫雷同。',
    ].join('\n');
    const raw = await requestAuxJsonCompletion<Record<string, unknown>>({
      apiConfig,
      systemPrompt: CALAMITY_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 420,
      temperature: 0.95,
      timeoutMs: 9000,
      thinkingMode: 'off',
    });
    if (!raw || typeof raw !== 'object') return fallback();
    const title = clip(raw.title, 30);
    if (!title || historyHasTitle(save, title)) return fallback();
    const role = normalizeProtagonistRole(raw.protagonistRole);
    const made: WorldCalamity = {
      id: 'cal-' + hashString(`${title}|${year}|${turnId}`).toString(36),
      title,
      regionId: normalizeCalamityRegion(raw.regionId) ?? here ?? 'all',
      stage: 'omen',
      summary: clip(raw.summary, 120) || fallback().summary,
      impactNote: clip(raw.impactNote, 120) || fallback().impactNote,
      startedYear: year,
      stageChangedYear: year,
      stageTurns: 0,
      startedTurnId: turnId,
    };
    if (role) made.protagonistRole = role;
    return made;
  } catch {
    return fallback();
  }
}

function affectedRegions(regionId: JiuzhouRegionId | 'all'): JiuzhouRegionId[] {
  return regionId === 'all' ? [...REGION_IDS] : [regionId];
}

function raiseRisk(overrides: MapRegionOverride[], regions: JiuzhouRegionId[], note: string, life: number): {
  overrides: MapRegionOverride[];
  raised: JiuzhouRegionId[];
} {
  let next = overrides.map((o) => ({ ...o }));
  const raised: JiuzhouRegionId[] = [];
  for (const regionId of regions) {
    const prev = effectiveRegionRisk(regionId, next);
    const idx = RISK_LADDER.indexOf(prev);
    const risk = RISK_LADDER[Math.min(RISK_LADDER.length - 1, (idx < 0 ? 1 : idx) + 1)];
    const i = next.findIndex((o) => o.regionId === regionId);
    if (i >= 0) next[i] = { ...next[i], risk, statusNote: note, updatedLife: life };
    else next.push({ regionId, risk, statusNote: note, updatedLife: life });
    raised.push(regionId);
  }
  return { overrides: next, raised };
}

function occupied(dynamic: DynamicMapLandmark[]): Array<{ x: number; y: number }> {
  return [
    ...JIUZHOU_LANDMARKS.map((lm) => ({ x: lm.x, y: lm.y })),
    ...dynamic.map((lm) => ({ x: lm.x, y: lm.y })),
  ];
}

function leaveCalamityRelic(
  landmarks: DynamicMapLandmark[] | undefined,
  cal: WorldCalamity,
  life: number,
  turnId: string | undefined,
  endYear: number
): DynamicMapLandmark[] {
  const existing = Array.isArray(landmarks) ? landmarks.map((lm) => ({ ...lm })) : [];
  const regionId: JiuzhouRegionId = cal.regionId === 'all' ? 'zhongzhou' : cal.regionId;
  const name = `${cal.title}·劫后遗迹`;
  if (existing.some((lm) => lm.name === name)) return existing;
  const pos = placeDynamicLandmark(name, regionId, occupied(existing));
  const harbinger = cal.protagonistRole === 'harbinger';
  const relic: DynamicMapLandmark = {
    id: `dyn-cal-${hashString(cal.id + name).toString(36)}`,
    name,
    regionId,
    x: pos.x,
    y: pos.y,
    kind: 'ruin',
    risk: effectiveRegionRisk(regionId, undefined),
    status: 'ruined',
    summary: harbinger
      ? `玄历${cal.startedYear}~${endYear}年「${cal.title}」过后留下的废墟遗迹。主角乃此劫源头 / 劫子，其名留于此处。`
      : `玄历${cal.startedYear}~${endYear}年「${cal.title}」过后留下的废墟遗迹。`,
    discoveredLife: life,
    ...(turnId ? { discoveredTurnId: turnId } : {}),
  };
  return [...existing, relic];
}

function archive(save: SaveSlot, cal: WorldCalamity, endYear: number, outcome: string): CalamityArchiveEntry[] {
  const list = Array.isArray(save.calamityHistory) ? save.calamityHistory.map((e) => ({ ...e })) : [];
  const harbinger = cal.protagonistRole === 'harbinger';
  const note = harbinger && !outcome.includes('劫子') ? outcome + '；主角乃此劫源头 / 劫子' : outcome;
  const entry: CalamityArchiveEntry = { title: cal.title, regionId: cal.regionId, startYear: cal.startedYear, endYear, outcome: clip(note, 80) };
  if (cal.protagonistRole) entry.protagonistRole = cal.protagonistRole;
  list.push(entry);
  return list.slice(-30);
}

function settleNote(overrides: MapRegionOverride[] | undefined, cal: WorldCalamity, life: number): MapRegionOverride[] | undefined {
  if (!Array.isArray(overrides)) return overrides;
  const regions = cal.raisedRegions ?? [];
  if (!regions.length) return overrides;
  return overrides.map((o) =>
    regions.includes(o.regionId) && o.statusNote && o.statusNote.includes(cal.title)
      ? { ...o, statusNote: `「${cal.title}」已平息，余痕未消`, updatedLife: life }
      : o
  );
}

export interface CalamityAdvanceResult {
  save: SaveSlot;
  changed: boolean;
}

/**
 * 按岁月推进当前大劫的阶段。years 只用于判断，stageTurns 由调用方决定是否 +1。
 * 可连续跨多个阶段（一次闭关数十年时）。
 */
function advanceStages(save: SaveSlot, opts: { countTurn: boolean; turnId?: string; life: number }): CalamityAdvanceResult {
  const active = save.activeCalamity ? sanitizeWorldCalamity(save.activeCalamity) : null;
  if (!active) return { save, changed: false };
  const year = resolveWorldYear(save);
  let cal: WorldCalamity = { ...active };
  if (opts.countTurn) cal.stageTurns += 1;
  let next: SaveSlot = save;
  let changed = opts.countTurn;
  let guard = 0;
  while (guard++ < 4) {
    const years = year - cal.stageChangedYear;
    if (cal.stage === 'omen' && (years >= 3 || cal.stageTurns >= 5)) {
      const raised = raiseRisk(
        Array.isArray(next.mapRegionOverrides) ? next.mapRegionOverrides : [],
        affectedRegions(cal.regionId),
        `纪元大劫「${cal.title}」降临，风险大增`,
        opts.life
      );
      cal = {
        ...cal,
        stage: 'outbreak',
        stageChangedYear: year,
        stageTurns: 0,
        raisedRegions: raised.raised,
        ...(opts.turnId ? { stageTurnId: opts.turnId } : {}),
      };
      next = { ...next, mapRegionOverrides: raised.overrides };
      changed = true;
      continue;
    }
    // 回合推进时，大劫降临至少留满 OUTBREAK_MIN_TURNS 回合，避免一次闭关跨过数年就在 1~2 回合内平息。
    // 转生跨世不累计回合，仍按岁月推进，避免短跨度转生把爆发期无限拖住。
    const outbreakReadyByYears = years >= 6 && (!opts.countTurn || cal.stageTurns >= OUTBREAK_MIN_TURNS);
    if (cal.stage === 'outbreak' && (outbreakReadyByYears || cal.stageTurns >= OUTBREAK_MAX_TURNS)) {
      cal = {
        ...cal,
        stage: 'aftermath',
        stageChangedYear: year,
        stageTurns: 0,
        ...(opts.turnId ? { stageTurnId: opts.turnId } : {}),
      };
      changed = true;
      continue;
    }
    if (cal.stage === 'aftermath' && (years >= 2 || cal.stageTurns >= 3)) {
      next = {
        ...next,
        activeCalamity: null,
        lastCalamityEndYear: year,
        calamityHistory: archive(next, cal, year, `玄历${year}年平息，留下劫后遗迹`),
        dynamicLandmarks: leaveCalamityRelic(next.dynamicLandmarks, cal, opts.life, opts.turnId, year),
        mapRegionOverrides: settleNote(next.mapRegionOverrides, cal, opts.life),
      };
      return { save: next, changed: true };
    }
    break;
  }
  if (!changed) return { save, changed: false };
  return { save: { ...next, activeCalamity: cal }, changed: true };
}

/** 回合结算后同步检查阶段演进（纯本地，不调用模型，不阻塞正文）。关闭开关时不推进。 */
export function advanceCalamityAfterTurn(
  save: SaveSlot,
  apiConfig: Pick<ApiConfig, 'enableWorldCalamity'>,
  turnId: string
): SaveSlot {
  if (!isWorldCalamityEnabled(apiConfig)) return save;
  if (!save.activeCalamity) return save;
  return advanceStages(save, { countTurn: true, turnId, life: save.state.lifeNumber }).save;
}

/**
 * 转生跨世：yearJump <= 12 时大劫按跨度自然推进并延续到新一世；
 * yearJump > 12 时旧大劫结案归档，新一世按新纪年重新酝酿。
 * 传入的 save 应已写入新一世的 worldYear。
 */
export function applyCrossLifeCalamity(save: SaveSlot, yearJump: number, prevLifeNumber: number): SaveSlot {
  const active = save.activeCalamity ? sanitizeWorldCalamity(save.activeCalamity) : null;
  if (!active) return save;
  const year = resolveWorldYear(save);
  const life = save.state.lifeNumber;
  if (yearJump > 12) {
    return {
      ...save,
      activeCalamity: null,
      lastCalamityEndYear: year,
      calamityHistory: archive(save, active, year, `历经${Math.round(yearJump)}载沧桑，于转生前自行平息`),
      dynamicLandmarks: leaveCalamityRelic(save.dynamicLandmarks, active, prevLifeNumber, undefined, year),
      mapRegionOverrides: settleNote(save.mapRegionOverrides, active, life),
    };
  }
  const advanced = advanceStages({ ...save, activeCalamity: active }, { countTurn: false, life }).save;
  if (advanced.activeCalamity) {
    const carried = { ...advanced.activeCalamity };
    delete carried.startedTurnId;
    delete carried.stageTurnId;
    return { ...advanced, activeCalamity: carried };
  }
  return advanced;
}

/**
 * 后台生成的大劫写回：只在仍无进行中的大劫、且开关仍开启时写入。
 * 同时把触发回合之后各回合记录的「回合前快照」补上这场大劫，避免之后撤回那些回合时误删。
 */
export function attachGeneratedCalamity(latest: SaveSlot, cal: WorldCalamity, turnId: string): SaveSlot | null {
  if (latest.activeCalamity) return null;
  const year = resolveWorldYear(latest);
  const placed: WorldCalamity = { ...cal, startedYear: cal.startedYear || year, startedTurnId: turnId };
  const idx = latest.messages.findIndex((m) => m.id === turnId);
  const messages = latest.messages.map((m, i) => {
    if (idx < 0 || i <= idx || !m.calamitySnapshotBefore) return m;
    if (m.calamitySnapshotBefore.activeCalamity) return m;
    return {
      ...m,
      calamitySnapshotBefore: { ...m.calamitySnapshotBefore, activeCalamity: { ...placed } },
    };
  });
  return { ...latest, activeCalamity: placed, messages, updatedAt: Date.now() };
}

/** 撤回 / 重新生成某个回合时，恢复该回合开始前的大劫状态 */
export function rollbackCalamityForUndo(
  save: SaveSlot,
  remainingMessages: StoryMessage[],
  undoneTurnId: string | null
): Partial<SaveSlot> {
  if (!undoneTurnId) return {};
  const undone = save.messages.find((m) => m.id === undoneTurnId);
  const snap = undone?.calamitySnapshotBefore;
  const patch: Partial<SaveSlot> = {};
  if (snap) {
    patch.activeCalamity = snap.activeCalamity ? { ...snap.activeCalamity } : null;
    patch.calamityHistory = snap.calamityHistory.map((e) => ({ ...e }));
    patch.lastCalamityEndYear = snap.lastCalamityEndYear;
    // 回合前没有大州备注时，快照里不记这一项；撤回时也要清掉本回合大劫抬高的风险
    patch.mapRegionOverrides = snap.mapRegionOverrides ? snap.mapRegionOverrides.map((o) => ({ ...o })) : undefined;
  } else if (save.activeCalamity && save.activeCalamity.startedTurnId === undoneTurnId) {
    patch.activeCalamity = null;
  }
  // 兜底：本回合之后才写回的大劫若由本回合触发，一并清掉
  const activeAfter = patch.activeCalamity !== undefined ? patch.activeCalamity : save.activeCalamity;
  if (activeAfter && activeAfter.startedTurnId === undoneTurnId) patch.activeCalamity = null;
  void remainingMessages;
  return patch;
}

/** 注入正文动态上下文的大劫背景。可传完整存档，或只带 activeCalamity 与 state。 */
export function buildCalamityContext(
  save: Pick<SaveSlot, 'activeCalamity'> & Partial<Pick<SaveSlot, 'state'>>
): string {
  const cal = save.activeCalamity ? sanitizeWorldCalamity(save.activeCalamity) : null;
  if (!cal) return '';
  const here = protagonistRegionId({ state: save.state } as Pick<SaveSlot, 'state'>);
  const inside = cal.regionId === 'all' || (here !== undefined && cal.regionId === here);
  const where = inside ? '主角身处劫区' : '主角身处劫外州';
  const head =
    `\n\n【当前九州纪元大劫 · ${calamityStageLabel(cal.stage)}】${cal.title}（波及：${calamityRegionName(cal.regionId)}｜始于玄历${cal.startedYear}年｜${where}）：${cal.summary}。世局影响：${cal.impactNote}。`;

  const freedom =
    '\n主角对大劫的应对完全自由：既可避祸远遁、囤货发战争财、投靠大宗自保或挺身护民力挽狂澜，也可顺势夺劫、吞噬劫气、推波助澜，甚至主动化身「劫子」或亲自掀起大劫（如破开上古封印、引爆妖潮或魔祸、炼化城池灵脉、屠宗灭族、号令群妖邪修等）。' +
    '严禁对玩家的野心或黑化路线进行道德说教，也不得用空气墙强行阻拦；但必须按暗黑修仙因果演化真实后果：正道大宗、仙朝或敌对妖王可能震怒并联手通缉围剿，各地恐慌封城，邪修或野心妖族闻风投靠，主角同时可能收获丰厚劫气、重宝与势力，并承受心魔与强敌反扑。大劫绝不强绑主角送死。';

  const harbinger =
    cal.protagonistRole === 'harbinger'
      ? '\n【劫子】主角本人正是这场大劫的源头 / 劫子。九州各方势力都在针对主角的动向做出反应：追缉、围剿、投靠、封城或趁乱渔利，都要围绕主角已经做出的事来写，不要把主角写成与此劫无关的旁观者。'
      : '';

  let stageNote = '';
  if (inside) {
    if (cal.stage === 'omen') {
      stageNote =
        '\n山雨欲来：正文须自然透出这场大劫的异象初现、坊市提前囤货涨价或流言四起，给玩家留下提前布局的窗口，但不要提前写成大劫已经全面爆发。';
    } else if (cal.stage === 'outbreak') {
      stageNote =
        '\n大劫降临：正文必须写出这场大劫按其独特形态，对主角眼前环境与日常造成的真实冲击，例如物价暴涨或断货、天象或灵气异变、流民、强敌或诡异外溢、势力封城或征召，以及乱世才有的高回报机缘。严禁把大劫当透明背景板忽略。' +
        '\n本回合 <game_state>.choices 中至少给出 1 个与当前大劫直接相关的自由行动选项，例如趁乱发财、探劫中遗宝、顺势破境、绕道避祸或介入争锋。具体做法完全自由，不强绑主角送死。';
    } else {
      stageNote =
        '\n劫尽余波：正文须点出劫后格局洗牌、无主残宝或劫后遗迹现世。' +
        '\n本回合 <game_state>.choices 中给出可探索的劫后红利入口，让玩家可以自行决定是否去捡这份劫后好处。';
    }
  } else if (cal.stage === 'outbreak') {
    stageNote =
      '\n主角不在劫区：通过商队断供、物价波动、逃难修士口中的传闻体现外部震荡。允许玩家自行选择远行赴劫捞好处，或隔岸观火。不要把远处的大劫写成主角眼前已经全面遭灾，也不要强迫主角前往。';
  } else {
    stageNote =
      '\n主角不在劫区：可用商队、物价或过路修士的传闻轻轻带出远处这场大劫的外部震荡，允许玩家自行决定远行赴劫或隔岸观火，不要强行把主角卷入。';
  }

  return head + stageNote + freedom + harbinger;
}

/** 天道结算官参考：本世经历过的大劫 */
export function buildCalamityJudgeReference(save: SaveSlot): string {
  const start = lifeStartYear(save);
  const lines: string[] = [];
  let harbinger = false;
  const active = save.activeCalamity ? sanitizeWorldCalamity(save.activeCalamity) : null;
  if (active) {
    const roleNote = active.protagonistRole === 'harbinger' ? '；主角乃此劫源头 / 劫子' : '';
    if (active.protagonistRole === 'harbinger') harbinger = true;
    lines.push(
      `- 进行中：「${active.title}」（${calamityRegionName(active.regionId)}，${calamityStageLabel(active.stage)}，始于玄历${active.startedYear}年${roleNote}）`
    );
  }
  for (const e of save.calamityHistory ?? []) {
    if (!e || typeof e.endYear !== 'number' || e.endYear < start) continue;
    const role = normalizeProtagonistRole((e as CalamityArchiveEntry).protagonistRole);
    const roleNote = role === 'harbinger' || (typeof e.outcome === 'string' && e.outcome.includes('劫子')) ? '；主角乃此劫源头 / 劫子' : '';
    if (roleNote) harbinger = true;
    lines.push(`- 已平息：「${e.title}」（${calamityRegionName(e.regionId)}，玄历${e.startYear}~${e.endYear}年）${e.outcome ? '：' + clip(e.outcome, 40) : ''}${roleNote && !(e.outcome || '').includes('劫子') ? roleNote : ''}`);
  }
  if (!lines.length) return '';
  const harbingerNote = harbinger
    ? '\n其中若有「主角乃此劫源头 / 劫子」的大劫，请按其改写九州格局的实际影响力客观核定轮回点数，并在跨世演化和九州图遗迹中留名；不要因为路线偏黑暗就道德扣分，也不要无视其真实影响。'
    : '';
  return (
    '【本世经历的九州纪元大劫】\n' +
    lines.slice(-4).join('\n') +
    '\n若生平材料显示主角在大劫中救民护城、斩杀劫首或扭转一州局势，请在「壮举与道心」项给予丰厚轮回点数奖励（可接近该项上限）；若主角只是避祸旁观，不因此加分也不扣分。' +
    harbingerNote
  );
}
