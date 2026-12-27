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
const RISK_LADDER: JiuzhouRiskLevel[] = ['低险', '中险', '高险', '绝地'];

/** 距上次大劫结束至少这么多年，才会酝酿下一次 */
export const CALAMITY_GAP_YEARS = 20;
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
    out.push({
      title,
      regionId: normalizeCalamityRegion(r.regionId) ?? 'all',
      startYear: finiteInt(r.startYear) ?? DEFAULT_WORLD_YEAR,
      endYear: finiteInt(r.endYear) ?? finiteInt(r.startYear) ?? DEFAULT_WORLD_YEAR,
      outcome: clip(r.outcome, 80),
    });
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
    return year - last >= CALAMITY_GAP_YEARS;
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
  let pool = TEMPLATES;
  if (here && seed % 2 === 0) {
    const local = TEMPLATES.filter((t) => t.regionId === here || t.regionId === 'all');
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
  '你是文字修仙游戏《凡人百世书》的世局推演者。请为九州推演一场时代级大劫的前兆，要合乎凡人流修仙世界观：势力倾轧、妖潮、魔道、灵脉兴衰、秘境异变等，不要出现现代事物。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown：{"title":"大劫名称，12字内","regionId":"qingzhou|beijiang|zhongzhou|yinmai|haiwai|all","summary":"现状，50字内","impactNote":"对世局的现实影响，50字内"}。' +
  '地域代号：qingzhou 青州与凡俗州府，beijiang 北疆与镇妖关，zhongzhou 中州圣域，yinmai 隐脉与暗网，haiwai 海外仙岛与极西荒漠，all 波及九州。';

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
      '请推演下一场即将酝酿的时代级大劫，并只输出 JSON。',
    ].join('\n');
    const raw = await requestAuxJsonCompletion<Record<string, unknown>>({
      apiConfig,
      systemPrompt: CALAMITY_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 420,
      temperature: 0.8,
      timeoutMs: 9000,
      thinkingMode: 'off',
    });
    if (!raw || typeof raw !== 'object') return fallback();
    const title = clip(raw.title, 30);
    if (!title) return fallback();
    return {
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
  const relic: DynamicMapLandmark = {
    id: `dyn-cal-${hashString(cal.id + name).toString(36)}`,
    name,
    regionId,
    x: pos.x,
    y: pos.y,
    kind: 'ruin',
    risk: effectiveRegionRisk(regionId, undefined),
    status: 'ruined',
    summary: `玄历${cal.startedYear}~${endYear}年「${cal.title}」过后留下的废墟遗迹。`,
    discoveredLife: life,
    ...(turnId ? { discoveredTurnId: turnId } : {}),
  };
  return [...existing, relic];
}

function archive(save: SaveSlot, cal: WorldCalamity, endYear: number, outcome: string): CalamityArchiveEntry[] {
  const list = Array.isArray(save.calamityHistory) ? save.calamityHistory.map((e) => ({ ...e })) : [];
  list.push({ title: cal.title, regionId: cal.regionId, startYear: cal.startedYear, endYear, outcome });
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
    if (cal.stage === 'outbreak' && (years >= 6 || cal.stageTurns >= 8)) {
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

/** 注入正文动态上下文的大劫背景（3 行左右） */
export function buildCalamityContext(save: Pick<SaveSlot, 'activeCalamity'>): string {
  const cal = save.activeCalamity ? sanitizeWorldCalamity(save.activeCalamity) : null;
  if (!cal) return '';
  return (
    `\n\n【当前九州纪元大劫 · ${calamityStageLabel(cal.stage)}】${cal.title}（波及：${calamityRegionName(cal.regionId)}｜始于玄历${cal.startedYear}年）：${cal.summary}。世局影响：${cal.impactNote}。` +
    '\n大劫是整个修仙界的时代背景，绝不强绑主角；主角可选择避祸远遁、囤货发战争财、投靠大宗自保或挺身护民力挽狂澜。'
  );
}

/** 天道结算官参考：本世经历过的大劫 */
export function buildCalamityJudgeReference(save: SaveSlot): string {
  const start = lifeStartYear(save);
  const lines: string[] = [];
  const active = save.activeCalamity ? sanitizeWorldCalamity(save.activeCalamity) : null;
  if (active) {
    lines.push(
      `- 进行中：「${active.title}」（${calamityRegionName(active.regionId)}，${calamityStageLabel(active.stage)}，始于玄历${active.startedYear}年）`
    );
  }
  for (const e of save.calamityHistory ?? []) {
    if (!e || typeof e.endYear !== 'number' || e.endYear < start) continue;
    lines.push(`- 已平息：「${e.title}」（${calamityRegionName(e.regionId)}，玄历${e.startYear}~${e.endYear}年）${e.outcome ? '：' + clip(e.outcome, 40) : ''}`);
  }
  if (!lines.length) return '';
  return (
    '【本世经历的九州纪元大劫】\n' +
    lines.slice(-4).join('\n') +
    '\n若生平材料显示主角在大劫中救民护城、斩杀劫首或扭转一州局势，请在「壮举与道心」项给予丰厚轮回点数奖励（可接近该项上限）；若主角只是避祸旁观，不因此加分也不扣分。'
  );
}
