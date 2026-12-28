import type { CrossLifeEvolutionResult } from './crossLifeEvolution';
import { applyMapChanges, leavePastLifeRelic } from './dynamicMap';
import { applyCrossLifeCalamity } from './worldCalamity';
import { summarizeNpcFates } from './crossLifeEvolution';
import { archivePastLifeAffinityForNewLife } from './npcBook';
import { BLOODLINE_TIERS, getRealmBaseMaxAge, getRealmBaseMaxHp,
  getSingleLifeOptionMeta,
  computeInheritedRealm,
  isRealmInheritOption,
  locateRealmOnLadder,
  HIGH_BIRTH_OPTION_IDS,
  getYaoSpeciesPreset,
} from '../data/worldRules';
import { protagonistPortraitKey } from './portraitDb';
import {
  computeYearJumpForNewLife,
  formatWorldYear,
  generateEraChronicleText,
  resolveWorldYear,
} from './chronicle';
import type {
  CharacterRace,
  CharacterState,
  EraChronicle,
  GameStatePayload,
  KarmaEntry,
  WorldEvent,
  PastLifeRecord,
  RatingGrade,
  SaveSlot,
  SettlementData,
  SkillEntry,
  StateDeltaPill,
} from '../types/game';

const VALID_RATINGS: RatingGrade[] = ['凡庸', '坚韧', '惊鸿', '逆命', '传世', '绝巅'];

const DEPLETED_SKILL_RE =
  /(?:[×xX＊*]\s*0(?![0-9])|剩(?:余)?\s*0(?![0-9])|已耗尽|已用完|已消耗|已损毁|已交付|已上交|已遗失)/;

const UNIT_PATTERN = '[张枚颗粒瓶道把柄件株朵份套块根滴只盒匣坛副支发页卷]';

const STATUS_PAREN_CONTENT_RE = new RegExp(
  `^(?:(?:剩(?:余)?|仅剩|尚余|余|共|存)?\\s*[0-9零一二两三四五六七八九十百千]+\\s*${UNIT_PATTERN}?|[×xX＊*]\\s*\\d+|半[瓶张颗枚份]|残)$`
);

const STATUS_PAREN_KEYWORD_RE =
  /(?:已耗尽|已用完|已消耗|已损毁|已交付|已上交|已遗失|已售出|已赠出|已服完|用尽|耗尽|残篇|残卷|残本|残页|残缺|不全|破损|受损|待重修|前世记忆|粗通|入门|初窥|初成|小成|大成|精通|熟练|圆满|巅峰|大圆满|通大半|初步参悟|火候通明|下品|中品|上品|极品|[一二三四五六七八九十\d]+[阶品重层])/;

const PURE_CURRENCY_BASES = new Set([
  '下品灵石',
  '中品灵石',
  '上品灵石',
  '极品灵石',
  '灵石',
  '白银',
  '纹银',
  '碎银',
  '银两',
  '铜钱',
  '银子',
]);

/** 纯货币只应记在财物栏，不应作为随身物留在行囊里。 */
export function isPureCurrencySkill(name: string): boolean {
  const base = extractSkillBaseName(name) || String(name || '').trim();
  return PURE_CURRENCY_BASES.has(base);
}

const TRAILING_PAREN_RE = /[（(]([^（）()]+)[）)]\s*$/;
const TRAILING_MULTIPLY_RE = new RegExp(`\\s*[×xX＊*]\\s*\\d+\\s*${UNIT_PATTERN}?\\s*$`);
const TRAILING_REMAIN_RE = new RegExp(
  `\\s*剩(?:余)?\\s*[0-9零一二两三四五六七八九十百千]+\\s*${UNIT_PATTERN}?\\s*$`
);
const TRAILING_SPACED_QTY_RE = new RegExp(`\\s+\\d+\\s*${UNIT_PATTERN}\\s*$`);
const WRAPPING_BRACKET_RE = /^[《「『【\[〈<]+|[》」』】\]〉>]+$/g;

const EXPLICIT_QTY_RE = new RegExp(
  `(?:[×xX＊*]\\s*\\d+|[（(]\\s*(?:剩(?:余)?|仅剩|尚余|余|共)?\\s*[0-9零一二两三四五六七八九十]+\\s*${UNIT_PATTERN}?\\s*[）)])`
);

const ALWAYS_ITEM_RE =
  /(?:丹药|灵丹|药丸|散剂|药散|符箓|灵符|神符|令牌|木牌|铁牌|玉牌|腰牌|身份牌|玉简|法器|灵器|法宝|符宝|储物袋|储物戒|丹炉|药炉|符笔|阵盘|阵旗|残图|地图|藏宝图|地契|账本|信物|钥匙|手札|密信|书信|银两|铜钱|灵石)/;

const ITEM_NOUN_SUFFIX_RE =
  /(?:丹|丸|散|膏|药|符|牌|简|器|宝|剑|刀|枪|戟|斧|锤|盾|甲|袍|衣|靴|镜|铃|钟|鼎|炉|瓶|壶|罐|坛|盒|匣|袋|囊|戒|镯|佩|珠|印|伞|扇|笔|针|镖|箭|弓|绳|索|鞭|草|花|果|根|叶|液|血|骨|皮|角|鳞|核|石|玉|矿|香|烛|粮|水|契)$/;

const CRAFT_OR_METHOD_RE =
  /(?:术|诀|功|法|经|典|录|谱|方|篇|解|要|论|心得|技艺|百艺|炼丹|制符|画符|炼器|布阵|御兽|鉴宝|采药|种田|医术|毒术|吐纳|身法|步法|剑法|刀法|拳法|掌法|指法|腿法|秘法|神通|阵图)/;

export function extractSkillBaseName(raw: string): string {
  let s = String(raw || '').trim();
  if (!s) return '';

  for (let i = 0; i < 6; i++) {
    const prev = s;
    s = s.replace(WRAPPING_BRACKET_RE, '').trim();
    s = s.replace(TRAILING_MULTIPLY_RE, '').trim();
    s = s.replace(TRAILING_REMAIN_RE, '').trim();
    s = s.replace(TRAILING_SPACED_QTY_RE, '').trim();
    const parenMatch = s.match(TRAILING_PAREN_RE);
    if (parenMatch) {
      const inner = parenMatch[1].trim();
      if (STATUS_PAREN_CONTENT_RE.test(inner) || STATUS_PAREN_KEYWORD_RE.test(inner)) {
        s = s.slice(0, parenMatch.index).trim();
      }
    }
    if (s === prev) break;
  }

  return s.replace(WRAPPING_BRACKET_RE, '').trim();
}

export function extractSkillQuantityInfo(raw: string): { qty: number; style: 'mult' | 'remain'; unit?: string } | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  const multMatch = s.match(/[×xX＊*]\s*(\d+)/);
  if (multMatch) {
    return { qty: Number(multMatch[1]), style: 'mult' };
  }

  const remainParenMatch = s.match(
    new RegExp(`[（(]\\s*(?:剩(?:余)?|仅剩|尚余|余|共|存)?\\s*(\\d+)\\s*(${UNIT_PATTERN})?\\s*[）)]`)
  );
  if (remainParenMatch) {
    return {
      qty: Number(remainParenMatch[1]),
      style: 'remain',
      unit: remainParenMatch[2] || undefined,
    };
  }

  const remainBareMatch = s.match(new RegExp(`剩(?:余)?\\s*(\\d+)\\s*(${UNIT_PATTERN})?`));
  if (remainBareMatch) {
    return {
      qty: Number(remainBareMatch[1]),
      style: 'remain',
      unit: remainBareMatch[2] || undefined,
    };
  }

  const spacedMatch = s.match(new RegExp(`\\s+(\\d+)\\s*(${UNIT_PATTERN})\\s*$`));
  if (spacedMatch) {
    return { qty: Number(spacedMatch[1]), style: 'mult', unit: spacedMatch[2] };
  }

  return null;
}

function formatSkillWithQuantity(
  existingName: string,
  newQty: number,
  info: { style: 'mult' | 'remain'; unit?: string }
): string {
  const base = extractSkillBaseName(existingName) || existingName.trim();
  if (info.style === 'remain') {
    return `${base}（剩${newQty}${info.unit ?? ''}）`;
  }
  return `${base}×${newQty}`;
}

export function isDepletedSkill(sk: SkillEntry): boolean {
  const combined = [sk.name, sk.rank ?? '', sk.note ?? ''].join(' ');
  return DEPLETED_SKILL_RE.test(combined);
}

export function isClearlyCarryItem(name: string): boolean {
  const raw = String(name || '').trim();
  if (!raw) return false;
  if (EXPLICIT_QTY_RE.test(raw)) return true;
  const base = extractSkillBaseName(raw);
  if (ALWAYS_ITEM_RE.test(base)) return true;
  if (ITEM_NOUN_SUFFIX_RE.test(base) && !CRAFT_OR_METHOD_RE.test(base)) return true;
  return false;
}

function normalizeKarmaTitle(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

function karmaTitleMatches(existingTitle: string, queryTitle: string): boolean {
  const a = normalizeKarmaTitle(existingTitle);
  const b = normalizeKarmaTitle(queryTitle);
  if (!a || !b) return false;
  if (a === b) return true;
  if (Math.min(a.length, b.length) >= 3 && (a.includes(b) || b.includes(a))) {
    return true;
  }
  return false;
}

const PLACEHOLDER_RANK_LABELS = new Set(['未研读', '待读', '待验', '未标阶']);

/** 高阶修士财物里剥离开头残留的开局铜钱。 */
function stripLegacyCopperCoins(wealth: string, realm: string): string {
  const realmIdx = locateRealmOnLadder(realm);
  const tonglingIdx = locateRealmOnLadder('通灵一重·入门');
  if (realmIdx < 0 || tonglingIdx < 0 || realmIdx < tonglingIdx) return wealth;
  if (!/中品灵石|上品灵石|极品灵石/.test(wealth)) return wealth;
  const stripped = wealth.replace(/^\s*铜钱数十文\s*[、，]\s*/, '');
  return stripped.trim() ? stripped : wealth;
}

export function normalizeSkill(item: SkillEntry | string): SkillEntry {
  if (typeof item === 'string') {
    return { name: item.trim(), category: '随身物' };
  }
  const name = String(item.name || '无名秘法').trim();
  let cat: SkillEntry['category'] =
    item.category === '功法' ||
    item.category === '秘术' ||
    item.category === '百艺' ||
    item.category === '随身物'
      ? item.category
      : '功法';
  if ((cat === '功法' || cat === '百艺') && isClearlyCarryItem(name)) {
    cat = '随身物';
  }
  let rank: string | undefined = item.rank ? String(item.rank) : undefined;
  if (rank !== undefined && PLACEHOLDER_RANK_LABELS.has(rank.replace(/\s+/g, ''))) {
    // 「未研读」等哑谜标签违反所得即明：随身物改为「持有」，其余清空
    rank = cat === '随身物' ? '持有' : '';
  }
  return {
    name,
    category: cat,
    rank,
    ...(typeof item.grade === 'string' && item.grade.trim() ? { grade: item.grade.trim() } : {}),
    isPastLifeMemory: Boolean(item.isPastLifeMemory),
    note: item.note ? String(item.note) : undefined,
    ...(item.isPrimary === true ? { isPrimary: true } : {}),
    ...(item.archived === true ? { archived: true } : {}),
  };
}

function normalizeKarma(item: Partial<KarmaEntry> | string, lifeNumber: number): KarmaEntry {
  if (typeof item === 'string') {
    return {
      id: 'karma-' + Math.random().toString(36).slice(2, 9),
      title: item.slice(0, 16),
      detail: item,
      lifeCreated: lifeNumber,
      resolved: false,
    };
  }
  return {
    id: item.id || 'karma-' + Math.random().toString(36).slice(2, 9),
    title: String(item.title || '因果伏笔').trim(),
    detail: String(item.detail || item.title || '').trim(),
    lifeCreated: item.lifeCreated ?? lifeNumber,
    resolved: Boolean(item.resolved),
  };
}

/** 因果自动了结（零 Token 纯本地规则）：只把 resolved 置为 true，绝不删除记录。 */
const KARMA_PLACEHOLDER_TITLES = new Set(['因果伏笔', '未了因果', '因果', '伏笔']);
const KARMA_MILESTONE_RE = /突破|结丹|修成金身|修成法相|领月例|获赏|人赃并获|入关投军|分工产丹|开铺|武馆/;
const KARMA_SUSPENSE_RE = /暗窖|遗藏|宝藏|遗落|秘境|丹方|古宝|法宝|血仇|死仇|宿敌|灭门|追杀|通缉|潜逃|失踪|暗线|托孤|器灵|封印|隐患/;
const KARMA_CROSS_LIFE_RE = /暗窖|遗藏|宝藏|遗落|秘境|丹方|古宝|法宝|血仇|死仇|宿敌|灭门|追杀|通缉|托孤|器灵|誓约|约定|封印/;

function karmaCombinedText(k: Pick<KarmaEntry, 'title' | 'detail'>): string {
  return String(k.title || '') + ' ' + String(k.detail || '');
}

/** 规则 A：标题为泛指占位且没有实际内容。 */
function isKarmaRuleA(k: KarmaEntry): boolean {
  const title = String(k.title || '').trim();
  const detail = String(k.detail || '').trim();
  if (!KARMA_PLACEHOLDER_TITLES.has(title)) return false;
  // 归一化时缺 detail 会回填为标题本身，同样视为空壳。
  return detail === '' || detail === title;
}

/** 规则 B：一次性已完成的突破 / 领赏 / 入职 / 经营记录，且不含悬念或跨世后手词。 */
function isKarmaRuleB(k: KarmaEntry): boolean {
  const text = karmaCombinedText(k);
  return KARMA_MILESTONE_RE.test(text) && !KARMA_SUSPENSE_RE.test(text);
}

/** 规则 A 或 B（本回合新增因果时使用，不套用跨世规则 C）。 */
export function isCompletedMilestoneKarma(k: KarmaEntry): boolean {
  return isKarmaRuleA(k) || isKarmaRuleB(k);
}

export function shouldAutoResolveKarma(k: KarmaEntry, currentLifeNumber: number): boolean {
  if (!k || k.resolved === true) return false;
  if (isKarmaRuleA(k)) return true;
  if (isKarmaRuleB(k)) return true;
  // 规则 C：前世因果只保留真正可跨世延续的条目。
  if (typeof k.lifeCreated === 'number' && k.lifeCreated < currentLifeNumber) {
    return !KARMA_CROSS_LIFE_RE.test(karmaCombinedText(k));
  }
  return false;
}

export function autoResolveStaleKarma(
  karma: KarmaEntry[],
  currentLifeNumber: number
): { karma: KarmaEntry[]; resolvedCount: number } {
  let resolvedCount = 0;
  const next = (Array.isArray(karma) ? karma : []).map((k) => {
    if (shouldAutoResolveKarma(k, currentLifeNumber)) {
      resolvedCount += 1;
      return { ...k, resolved: true };
    }
    return k;
  });
  return { karma: next, resolvedCount };
}

/** 取出本回合 event_updates.resolve 中的事件标题（ID 会借助事件板换成标题）。 */
function collectResolvedEventTitles(payload: GameStatePayload, worldEvents?: WorldEvent[]): string[] {
  const updates = (payload.event_updates ?? payload.eventUpdates) as unknown;
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) return [];
  const u = updates as Record<string, unknown>;
  const raw = u.resolve ?? u.resolved ?? u.complete ?? u.remove;
  const list: unknown[] = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const titles: string[] = [];
  for (const r of list) {
    let key = '';
    let title = '';
    if (typeof r === 'string') key = r.trim();
    else if (r && typeof r === 'object') {
      const o = r as { id?: unknown; title?: unknown };
      title = typeof o.title === 'string' ? o.title.trim() : '';
      key = title || (typeof o.id === 'string' ? o.id.trim() : '');
    }
    if (!key) continue;
    if (title) titles.push(title);
    const ev = Array.isArray(worldEvents)
      ? worldEvents.find((e) => e && (e.id === key || normalizeKarmaTitle(e.title) === normalizeKarmaTitle(key)))
      : undefined;
    if (ev?.title) titles.push(String(ev.title));
    if (!title && !ev) titles.push(key);
  }
  return titles.filter(Boolean);
}

export function buildFallbackSettlement(state: CharacterState, cause?: string): SettlementData {
  let basePoints = 22;
  let rating: RatingGrade = '坚韧';
  if (state.realm.includes('羽化') || state.realm.includes('仙人')) {
    basePoints = 150;
    rating = '绝巅';
  } else if (
    state.realm.includes('金丹') ||
    state.realm.includes('法相') ||
    state.realm.includes('金身') ||
    state.realm.includes('十重')
  ) {
    basePoints = 110;
    rating = '传世';
  } else if (
    state.realm.includes('灵台') ||
    state.realm.includes('神通') ||
    state.realm.includes('神识')
  ) {
    basePoints = 80;
    rating = '逆命';
  } else if (state.realm.includes('通灵')) {
    basePoints = 55;
    rating = '惊鸿';
  } else if (state.realm.includes('先天') || state.realm.includes('后天')) {
    basePoints = 35;
    rating = '坚韧';
  } else if (state.realm.includes('武者')) {
    basePoints = 28;
    rating = '坚韧';
  }

  if (state.age <= 17 && state.realm === '凡人') {
    basePoints = 15;
    rating = '凡庸';
  }

  const deathReason =
    cause ||
    (state.age >= state.maxAge ? '寿元耗尽，大限已至' : '气血枯竭，道消身陨');

  return {
    summary: `第 ${state.lifeNumber} 世「${state.identity.name}」止步于${state.realm}，享年 ${state.age} 岁。${deathReason}。尘埃落定之际，《凡人百世书》金页翻涌，将此生因果收入卷中。`,
    rating,
    pointsEarned: basePoints,
    causeOfDeath: deathReason,
    highlightEvents: [`终局境界：${state.realm}`, `终老之地：${state.identity.region}`],
  };
}

export interface ApplyStateResult {
  nextState: CharacterState;
  deltas: StateDeltaPill[];
  triggeredReincarnation: boolean;
  ascended: boolean;
  settlement: SettlementData | null;
}

const FRAGMENT_NAME_RE = /(?:残篇|残卷|残本|残页|残缺|不全)/;

const CN_NUM: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

function parseGradeNumber(raw: string): number {
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw === '十') return 10;
  if (raw.startsWith('十')) return 10 + (CN_NUM[raw.slice(1)] ?? 0);
  if (raw.endsWith('十')) return (CN_NUM[raw[0]] ?? 0) * 10;
  if (raw.includes('十')) {
    const [a, b] = raw.split('十');
    return (CN_NUM[a] ?? 0) * 10 + (CN_NUM[b] ?? 0);
  }
  return CN_NUM[raw] ?? 0;
}


export type SkillGradeTier = 1 | 2 | 3 | 4 | 5 | 6;

export interface ResolvedSkillGrade {
  label: string;
  tier: SkillGradeTier;
  /** 是否真的识别到了品阶；未标阶时为 false，徽章显示「未标阶」 */
  marked: boolean;
}

const GRADE_QUALITY = '(?:下品|中品|上品|极品)?';
const NUM_TOKEN = '([一二三四五六七八九十百\\d]+)';

function gradeNumberToTier(n: number): SkillGradeTier {
  if (n >= 8) return 6;
  if (n >= 6) return 5;
  if (n >= 4) return 4;
  if (n === 3) return 3;
  if (n === 2) return 2;
  return 1;
}

/** 从一段文字里识别品阶。识别不到返回 null。 */
export function detectGradeInText(text: string): { label: string; tier: SkillGradeTier } | null {
  const t = String(text || '');
  if (!t.trim()) return null;

  const named: Array<[RegExp, SkillGradeTier]> = [
    [new RegExp(`神器`), 6],
    [new RegExp(`灵宝(?:残片|残件)?`), 6],
    [new RegExp(`仙阶${GRADE_QUALITY}`), 6],
    [new RegExp(`古宝(?:残片|残件)?`), 5],
    [new RegExp(`天阶${GRADE_QUALITY}`), 5],
    [/极品法器/, 5],
    [new RegExp(`地阶${GRADE_QUALITY}`), 4],
    [/上品法器/, 4],
    [new RegExp(`玄阶${GRADE_QUALITY}`), 3],
    [/中品法器/, 3],
    [new RegExp(`黄阶${GRADE_QUALITY}`), 2],
    [/下品法器/, 2],
    [new RegExp(`凡阶${GRADE_QUALITY}`), 1],
    [/凡品/, 1],
  ];
  for (const [re, tier] of named) {
    const m = t.match(re);
    if (m) return { label: m[0], tier };
  }

  const numeric = t.match(new RegExp(`${NUM_TOKEN}[阶品]${GRADE_QUALITY}`));
  if (numeric) {
    const n = parseGradeNumber(numeric[1]);
    if (n > 0) return { label: numeric[0], tier: gradeNumberToTier(n) };
  }

  // 只写了「上品」「中品」这类品质词时，按法器品质的档位归类
  const bare = t.match(/(极品|上品|中品|下品)/);
  if (bare) {
    const tier: SkillGradeTier = bare[1] === '极品' ? 5 : bare[1] === '上品' ? 4 : bare[1] === '中品' ? 3 : 2;
    return { label: bare[1], tier };
  }
  return null;
}

/**
 * 纯本地推断一条功法/物品的品阶与稀有度档位。
 * 优先用 grade 字段；老存档没有 grade 时，依次从名称、rank、备注里找品阶词。
 */
export function resolveSkillGrade(sk: SkillEntry): ResolvedSkillGrade {
  const explicit = typeof sk.grade === 'string' ? sk.grade.trim() : '';
  if (explicit) {
    const hit = detectGradeInText(explicit);
    return { label: explicit, tier: hit ? hit.tier : 1, marked: true };
  }
  for (const source of [sk.name, sk.rank ?? '', sk.note ?? '']) {
    const hit = detectGradeInText(source || '');
    if (hit) return { label: hit.label, tier: hit.tier, marked: true };
  }
  return { label: '未标阶', tier: 1, marked: false };
}

const GRADE_PAREN_RE = /[（(]([^（）()]+)[）)]/g;

/** 品阶已用徽章展示时，去掉名称里重复的品阶括号，保留数量等其它括号。 */
export function stripGradeFromSkillName(name: string, gradeLabel: string): string {
  const raw = String(name || '');
  if (!gradeLabel || gradeLabel === '未标阶') return raw;
  const next = raw.replace(GRADE_PAREN_RE, (full, inner: string) => {
    const text = String(inner).trim();
    const hit = detectGradeInText(text);
    if (!hit) return full;
    // 括号里若还带着熟练度，就保留原样，避免误删
    if (/粗通|入门|初窥|初成|小成|大成|精通|熟练|圆满|巅峰|大圆满/.test(text)) return full;
    const compact = text.replace(/\s+/g, '');
    if (compact === gradeLabel || compact.includes(hit.label) || hit.label.includes(compact)) return '';
    return full;
  });
  return next.replace(/\s{2,}/g, ' ').trim() || raw;
}

/** 从名称、品阶与备注里估计熟练度/品阶高低，用于同名合并时保留更高的一条。 */
export function skillGradeScore(sk: SkillEntry): number {
  const text = [sk.name, sk.rank ?? '', sk.note ?? ''].join(' ');
  let score = 0;
  const tier = text.match(/([一二三四五六七八九十\d]+)阶/);
  if (tier) score += parseGradeNumber(tier[1]) * 20;
  const layer = text.match(/([一二三四五六七八九十\d]+)[重层]/);
  if (layer) score += parseGradeNumber(layer[1]) * 4;
  if (/极品/.test(text)) score += 16;
  else if (/上品/.test(text)) score += 12;
  else if (/中品/.test(text)) score += 8;
  else if (/下品/.test(text)) score += 4;
  if (/大圆满/.test(text)) score += 18;
  else if (/圆满|巅峰/.test(text)) score += 15;
  else if (/大成/.test(text)) score += 12;
  else if (/精通|熟练|火候通明/.test(text)) score += 9;
  else if (/小成|通大半/.test(text)) score += 7;
  else if (/初成/.test(text)) score += 5;
  else if (/粗通|入门|初窥|初步参悟/.test(text)) score += 2;
  return score;
}

/** 比较同基础名的两条记录，选出更应当保留的那条（幂等、无损合并辅助信息） */
export function mergeDuplicateSkills(existing: SkillEntry, incoming: SkillEntry): SkillEntry {
  const existingQty = extractSkillQuantityInfo(existing.name);
  const incomingQty = extractSkillQuantityInfo(incoming.name);
  const existingIsFragment = FRAGMENT_NAME_RE.test(existing.name);
  const incomingIsFragment = FRAGMENT_NAME_RE.test(incoming.name);

  let pickIncoming = true;
  if (existingQty?.style === 'remain' && incomingQty?.style !== 'remain') {
    // 带「剩X」的条目优先代表消耗后的最新数量
    pickIncoming = false;
  } else if (incomingQty?.style === 'remain' && existingQty?.style !== 'remain') {
    pickIncoming = true;
  } else if (!existingIsFragment && incomingIsFragment) {
    // 完整版优先于残篇
    pickIncoming = false;
  } else if (existingIsFragment && !incomingIsFragment) {
    pickIncoming = true;
  } else if (existingQty && !incomingQty) {
    // 带明确数量的随身物优先于无数量重复条目
    pickIncoming = false;
  } else if (!existingQty && incomingQty) {
    pickIncoming = true;
  } else if (!existingQty && !incomingQty) {
    const existingScore = skillGradeScore(existing);
    const incomingScore = skillGradeScore(incoming);
    if (existingScore !== incomingScore && (existingScore > 0 || incomingScore > 0)) {
      // 无数量的功法/百艺：熟练度或品阶不同时，保留更高的一条
      pickIncoming = incomingScore > existingScore;
    } else {
      pickIncoming = true;
    }
  } else {
    // 双方都带数量时，保留后者（通常为较新的剩余数量）
    pickIncoming = true;
  }

  const primary = pickIncoming ? incoming : existing;
  const secondary = pickIncoming ? existing : incoming;

  let category = primary.category;
  if (
    (category === '功法' || category === '百艺') &&
    (isClearlyCarryItem(primary.name) || secondary.category === '随身物')
  ) {
    category = '随身物';
  }

  const inheritedRank =
    !FRAGMENT_NAME_RE.test(primary.name) &&
    FRAGMENT_NAME_RE.test(secondary.name) &&
    secondary.rank &&
    /残/.test(secondary.rank)
      ? undefined
      : secondary.rank;

  return {
    ...primary,
    category,
    rank: primary.rank || inheritedRank,
    ...((primary.grade || secondary.grade) ? { grade: primary.grade || secondary.grade } : {}),
    note: primary.note || secondary.note,
    isPastLifeMemory: primary.isPastLifeMemory && secondary.isPastLifeMemory,
    ...(primary.isPrimary === true || secondary.isPrimary === true ? { isPrimary: true } : {}),
    ...(primary.archived === true && secondary.archived === true ? { archived: true } : {}),
  };
}

/** 按基础名合并重复功法/物品，并去掉纯货币随身物。 */
export function collapseDuplicateSkills(skills: SkillEntry[]): SkillEntry[] {
  const mergedMap = new Map<string, number>();
  const cleanSkills: SkillEntry[] = [];
  for (const raw of skills) {
    if (!raw || (typeof raw !== 'string' && typeof raw !== 'object')) continue;
    const sk = normalizeSkill(raw as SkillEntry | string);
    if (!sk.name || isDepletedSkill(sk)) continue;
    if (isPureCurrencySkill(sk.name)) continue;
    const baseKey = extractSkillBaseName(sk.name) || sk.name;
    const existingIdx = mergedMap.get(baseKey);
    if (existingIdx !== undefined) {
      cleanSkills[existingIdx] = mergeDuplicateSkills(cleanSkills[existingIdx], sk);
    } else {
      mergedMap.set(baseKey, cleanSkills.length);
      cleanSkills.push(sk);
    }
  }
  return cleanSkills;
}

/**
 * 主角明显更弱、却被写成代价很小的脱身或得手时，补上与境界差相称的气血代价。
 * 已经掉到 0（身死）时不动；不会把气血扣到 0 以下，最低留 1，避免凭空判死。
 * 返回补扣的气血数（0 表示没有补扣）。
 */
export function applySuppressedCheapCost(
  prev: CharacterState,
  next: CharacterState,
  deltas: StateDeltaPill[],
  minLossRatio: number
): number {
  if (!prev || !next) return 0;
  if (next.hp <= 0) return 0;
  const maxHp = Math.max(1, next.maxHp || prev.maxHp || 1);
  const lost = Math.max(0, prev.hp - next.hp);
  const want = Math.round(maxHp * Math.max(0, Math.min(0.6, minLossRatio)));
  if (lost >= want || want <= 0) return 0;
  const target = Math.max(1, Math.min(next.hp, prev.hp - want));
  const extra = next.hp - target;
  if (extra <= 0) return 0;
  next.hp = target;
  const existing = deltas.find((d) => typeof d.label === 'string' && /^气血 -\d+$/.test(d.label));
  if (existing) existing.label = `气血 -${lost + extra}`;
  else deltas.push({ label: `气血 -${extra}`, tone: 'negative' });
  return extra;
}

export function applyGameStatePayload(
  prev: CharacterState,
  payload: GameStatePayload | null,
  options?: { worldEvents?: WorldEvent[]; blockCrushFrontalHpLoss?: boolean }
): ApplyStateResult {
  if (!payload) {
    return {
      nextState: prev,
      deltas: [],
      triggeredReincarnation: false,
      ascended: false,
      settlement: null,
    };
  }

  const next: CharacterState = structuredClone(prev);
  const deltas: StateDeltaPill[] = [];

  if (typeof payload.age === 'number' && Number.isFinite(payload.age)) {
    const diff = Math.round(payload.age) - prev.age;
    next.age = Math.max(prev.age, Math.round(payload.age));
    if (diff > 0) deltas.push({ label: `岁月 +${diff}载`, tone: 'neutral' });
  } else if (typeof payload.ageDelta === 'number' && Number.isFinite(payload.ageDelta) && payload.ageDelta !== 0) {
    if (payload.ageDelta > 0) {
      // 允许小数年数（数月 0.25、半年 0.5）：不足 1 岁的部分累计在 ageRemainder，满 1 进位
      const prevRemainder =
        typeof prev.ageRemainder === 'number' && Number.isFinite(prev.ageRemainder) && prev.ageRemainder > 0
          ? prev.ageRemainder
          : 0;
      const totalHundredths = Math.round((prevRemainder + payload.ageDelta) * 100);
      const wholeYears = Math.floor(totalHundredths / 100);
      const restHundredths = totalHundredths - wholeYears * 100;
      next.ageRemainder = restHundredths / 100;
      if (wholeYears > 0) {
        next.age = Math.max(1, prev.age + wholeYears);
        deltas.push({ label: `岁月 +${wholeYears}载`, tone: 'neutral' });
      }
    } else {
      const d = Math.round(payload.ageDelta);
      next.age = Math.max(1, prev.age + d);
    }
  }

  if (typeof payload.maxAge === 'number' && Number.isFinite(payload.maxAge)) {
    const diff = Math.round(payload.maxAge) - prev.maxAge;
    next.maxAge = Math.max(1, Math.round(payload.maxAge));
    if (diff !== 0) {
      deltas.push({
        label: `寿元上限 ${diff > 0 ? '+' : ''}${diff}岁`,
        tone: diff > 0 ? 'positive' : 'negative',
      });
    }
  } else if (typeof payload.maxAgeDelta === 'number' && Number.isFinite(payload.maxAgeDelta) && payload.maxAgeDelta !== 0) {
    const d = Math.round(payload.maxAgeDelta);
    next.maxAge = Math.max(1, prev.maxAge + d);
    deltas.push({
      label: `寿元上限 ${d > 0 ? '+' : ''}${d}岁`,
      tone: d > 0 ? 'positive' : 'negative',
    });
  }

  const incomingRealm =
    typeof payload.realm === 'string' && payload.realm.trim() ? payload.realm.trim() : prev.realm;
  const prevRealmIdx = locateRealmOnLadder(prev.realm);
  const incomingRealmIdx = locateRealmOnLadder(incomingRealm);
  const realmDropped =
    prevRealmIdx >= 0 && incomingRealmIdx >= 0 && incomingRealmIdx < prevRealmIdx;

  if (typeof payload.maxHp === 'number' && Number.isFinite(payload.maxHp) && payload.maxHp > 0) {
    const proposed = Math.round(payload.maxHp);
    // 境界没有实质跌落时，不允许 AI 用更小的数字砍掉已有气血上限。
    const nextMaxHp = realmDropped ? proposed : Math.max(prev.maxHp, proposed);
    const diff = nextMaxHp - prev.maxHp;
    next.maxHp = nextMaxHp;
    if (diff > 0) deltas.push({ label: `气血上限 +${diff}`, tone: 'positive' });
  }

  // 碾压回合：调用方已确认正文写的是被更弱对手正面打伤时，不接受这次扣血
  const blockHpLoss = options?.blockCrushFrontalHpLoss === true;

  if (typeof payload.hp === 'number' && Number.isFinite(payload.hp)) {
    let clamped = Math.max(0, Math.min(next.maxHp, Math.round(payload.hp)));
    if (blockHpLoss && clamped < prev.hp) clamped = prev.hp;
    const diff = clamped - prev.hp;
    next.hp = clamped;
    if (diff !== 0) {
      deltas.push({
        label: `气血 ${diff > 0 ? '+' : ''}${diff}`,
        tone: diff > 0 ? 'positive' : 'negative',
      });
    }
  } else if (typeof payload.hpDelta === 'number' && Number.isFinite(payload.hpDelta) && payload.hpDelta !== 0) {
    let clamped = Math.max(0, Math.min(next.maxHp, Math.round(prev.hp + payload.hpDelta)));
    if (blockHpLoss && clamped < prev.hp) clamped = prev.hp;
    const diff = clamped - prev.hp;
    next.hp = clamped;
    if (diff !== 0) {
      deltas.push({
        label: `气血 ${diff > 0 ? '+' : ''}${diff}`,
        tone: diff > 0 ? 'positive' : 'negative',
      });
    }
  }

  if (typeof payload.realm === 'string' && payload.realm.trim() && payload.realm.trim() !== prev.realm) {
    next.realm = payload.realm.trim();
    const realmMax = getRealmBaseMaxAge(next.realm, next.heritage.bloodlineIndex);
    if (realmMax > next.maxAge) {
      const gained = realmMax - next.maxAge;
      next.maxAge = realmMax;
      deltas.push({ label: `寿元 +${gained}岁`, tone: 'positive' });
    }
    deltas.push({ label: `破境：${next.realm}`, tone: 'gold' });
  }

  if (payload.identity && typeof payload.identity === 'object') {
    if (payload.identity.name) next.identity.name = payload.identity.name;
    if (payload.identity.origin) next.identity.origin = payload.identity.origin;
    if (payload.identity.faction) next.identity.faction = payload.identity.faction;
    if (payload.identity.region) next.identity.region = payload.identity.region;
  }
  if (typeof payload.region === 'string' && payload.region.trim() && payload.region.trim() !== prev.identity.region) {
    next.identity.region = payload.region.trim();
    deltas.push({ label: `行至：${next.identity.region}`, tone: 'neutral' });
  }
  if (typeof payload.faction === 'string' && payload.faction.trim()) {
    next.identity.faction = payload.faction.trim();
  }

  if (typeof payload.wealth === 'string' && payload.wealth.trim() && payload.wealth.trim() !== prev.wealth) {
    next.wealth = payload.wealth.trim();
    deltas.push({ label: `财物：${next.wealth}`, tone: 'gold' });
  }
  // 通灵境及以上且已持有中品及以上灵石时，剥离开局遗留的「铜钱数十文、」（模型原样照抄旧财物时也清理）
  if (typeof next.wealth === 'string') {
    const cleanedWealth = stripLegacyCopperCoins(next.wealth, next.realm);
    if (cleanedWealth !== next.wealth) {
      next.wealth = cleanedWealth;
      const lastDelta = deltas[deltas.length - 1];
      if (lastDelta && lastDelta.label.startsWith('财物：')) lastDelta.label = '财物：' + cleanedWealth;
    }
  }

  if (typeof payload.pillToxicity === 'number' && Number.isFinite(payload.pillToxicity)) {
    const clamped = Math.max(0, Math.min(100, Math.round(payload.pillToxicity)));
    const diff = clamped - prev.pillToxicity;
    next.pillToxicity = clamped;
    if (diff !== 0) {
      deltas.push({
        label: `丹毒 ${diff > 0 ? '+' : ''}${diff}`,
        tone: diff > 0 ? 'negative' : 'positive',
      });
    }
  } else if (typeof payload.pillToxicityDelta === 'number' && Number.isFinite(payload.pillToxicityDelta) && payload.pillToxicityDelta !== 0) {
    const d = Math.round(payload.pillToxicityDelta);
    next.pillToxicity = Math.max(0, Math.min(100, prev.pillToxicity + d));
    deltas.push({
      label: `丹毒 ${d > 0 ? '+' : ''}${d}`,
      tone: d > 0 ? 'negative' : 'positive',
    });
  }

  const nonDepletedAddBases = new Set<string>();
  const normalizedAdds = Array.isArray(payload.addSkills)
    ? payload.addSkills
        .map((rawSkill) => {
          const sk = normalizeSkill(rawSkill);
          const matchKey = extractSkillBaseName(sk.name) || sk.name;
          if (!isDepletedSkill(sk)) {
            nonDepletedAddBases.add(matchKey);
          }
          return { sk, matchKey };
        })
        .filter(({ sk }) => !isPureCurrencySkill(sk.name))
    : [];

  if (Array.isArray(payload.removeSkills)) {
    for (const rawRemove of payload.removeSkills) {
      const remStr = String(rawRemove || '').trim();
      if (!remStr) continue;
      const remBase = extractSkillBaseName(remStr) || remStr;
      // 若本回合非耗尽 addSkills 已包含该基础名，直接以 addSkills 中的最新数量就地更新（保留原有 rank/note）
      if (nonDepletedAddBases.has(remBase)) continue;
      const remQtyInfo = extractSkillQuantityInfo(remStr);

      if (remQtyInfo && remQtyInfo.qty > 0) {
        let remainingToSubtract = remQtyInfo.qty;
        const updatedSkills: SkillEntry[] = [];
        for (const sk of next.skills) {
          const skBase = extractSkillBaseName(sk.name) || sk.name;
          if (remainingToSubtract > 0 && (sk.name === remStr || skBase === remBase)) {
            const existingInfo = extractSkillQuantityInfo(sk.name);
            if (existingInfo !== null) {
              const left = existingInfo.qty - remainingToSubtract;
              remainingToSubtract = Math.max(0, remainingToSubtract - existingInfo.qty);
              if (left > 0) {
                updatedSkills.push({
                  ...sk,
                  name: formatSkillWithQuantity(sk.name, left, existingInfo),
                });
              }
              continue;
            } else {
              remainingToSubtract = Math.max(0, remainingToSubtract - 1);
              continue;
            }
          }
          updatedSkills.push(sk);
        }
        next.skills = updatedSkills;
      } else {
        next.skills = next.skills.filter((s) => {
          const skBase = extractSkillBaseName(s.name) || s.name;
          return s.name !== remStr && skBase !== remBase;
        });
      }
    }
  }

  for (const { sk, matchKey } of normalizedAdds) {
    const existsIdx = next.skills.findIndex((x) => {
      const baseX = extractSkillBaseName(x.name);
      return (baseX || x.name) === matchKey;
    });

    if (isDepletedSkill(sk)) {
      if (existsIdx >= 0) {
        const removed = next.skills[existsIdx];
        next.skills.splice(existsIdx, 1);
        deltas.push({ label: `耗尽：${extractSkillBaseName(removed.name) || removed.name}`, tone: 'neutral' });
      }
      continue;
    }

    if (existsIdx >= 0) {
      const prevSk = next.skills[existsIdx];
      const prevQty = extractSkillQuantityInfo(prevSk.name)?.qty ?? null;
      const newQty = extractSkillQuantityInfo(sk.name)?.qty ?? null;
      next.skills[existsIdx] = {
        ...prevSk,
        ...sk,
        rank: sk.rank ?? prevSk.rank,
        ...((sk.grade || prevSk.grade) ? { grade: sk.grade || prevSk.grade } : {}),
        note: sk.note ?? prevSk.note,
        isPastLifeMemory: false,
      };
      if (prevQty !== null && newQty !== null && newQty < prevQty) {
        deltas.push({ label: `更新：${sk.name}`, tone: 'neutral' });
      } else {
        deltas.push({ label: `获得：${sk.name}`, tone: 'gold' });
      }
    } else {
      next.skills.push(sk);
      deltas.push({ label: `获得：${sk.name}`, tone: 'gold' });
    }
  }

  next.skills = collapseDuplicateSkills(next.skills);

  if (Array.isArray(payload.addKarma)) {
    for (const rawK of payload.addKarma) {
      const k = normalizeKarma(rawK, next.lifeNumber);
      const normNew = normalizeKarmaTitle(k.title);
      const existIdx = normNew
        ? next.karma.findIndex((x) => normalizeKarmaTitle(x.title) === normNew)
        : -1;
      if (existIdx >= 0) {
        const prevK = next.karma[existIdx];
        const nextDetail = k.detail && k.detail.trim() ? k.detail.trim() : prevK.detail;
        const detailChanged = nextDetail !== prevK.detail;
        next.karma[existIdx] = {
          ...prevK,
          detail: nextDetail,
          resolved: k.resolved ? true : prevK.resolved,
        };
        if (detailChanged) {
          deltas.push({ label: `因果推进：${prevK.title}`, tone: 'gold' });
        }
      } else {
        // 新增因果若只是空壳或已完成的一次性里程碑（且无悬念词），直接记入已了结历史。
        if (!k.resolved && isCompletedMilestoneKarma(k)) {
          k.resolved = true;
        }
        next.karma.push(k);
        deltas.push({ label: k.resolved ? `因果（已了结）：${k.title}` : `因果：${k.title}`, tone: 'gold' });
      }
    }
  }
  if (Array.isArray(payload.resolveKarma) && payload.resolveKarma.length > 0) {
    const queries = payload.resolveKarma
      .map((q) => String(q || '').trim())
      .filter(Boolean);
    next.karma = next.karma.map((k) => {
      if (k.resolved) return k;
      const hit = queries.some((q) => karmaTitleMatches(k.title, q));
      if (hit) {
        deltas.push({ label: `因果了结：${k.title}`, tone: 'positive' });
        return { ...k, resolved: true };
      }
      return k;
    });
  }

  // 本回合事件板结案的事件：当世未了因果中标题与之高度重合的条目一并了结（只标记，不删除）。
  const closedEventTitles = collectResolvedEventTitles(payload, options?.worldEvents);
  if (closedEventTitles.length > 0) {
    next.karma = next.karma.map((k) => {
      if (k.resolved || k.lifeCreated !== next.lifeNumber) return k;
      const hit = closedEventTitles.some((t) => karmaTitleMatches(k.title, t));
      if (!hit) return k;
      deltas.push({ label: `因果了结：${k.title}`, tone: 'positive' });
      return { ...k, resolved: true };
    });
  }

  const realmMaxHp = getRealmBaseMaxHp(next.realm, next.heritage?.bloodlineIndex ?? 0);
  if (realmMaxHp > next.maxHp) {
    const gained = realmMaxHp - next.maxHp;
    next.maxHp = realmMaxHp;
    // 气血已为 0 视为身死，不把上限补差加回去，避免误复活。
    if (next.hp > 0) {
      next.hp = Math.min(next.maxHp, next.hp + gained);
    }
    deltas.push({ label: `气血上限 +${gained}`, tone: 'positive' });
  }

  const ascended = Boolean(payload.ascended) || next.realm.includes('仙人');
  const dead = next.hp <= 0 || next.age >= next.maxAge || Boolean(payload.triggerReincarnation);

  let settlement: SettlementData | null = null;
  if (dead && !ascended) {
    const rawS = payload.settlement;
    const fallback = buildFallbackSettlement(next);
    const parsedRating: RatingGrade =
      rawS?.rating && VALID_RATINGS.includes(rawS.rating as RatingGrade)
        ? (rawS.rating as RatingGrade)
        : fallback.rating;
    const parsedPoints =
      typeof rawS?.pointsEarned === 'number' && Number.isFinite(rawS.pointsEarned) && rawS.pointsEarned >= 0
        ? Math.round(rawS.pointsEarned)
        : fallback.pointsEarned;
    settlement = {
      summary: rawS?.summary && rawS.summary.trim() ? rawS.summary.trim() : fallback.summary,
      rating: parsedRating,
      pointsEarned: parsedPoints,
      causeOfDeath: rawS?.causeOfDeath || fallback.causeOfDeath,
      highlightEvents:
        Array.isArray(rawS?.highlightEvents) && rawS.highlightEvents.length > 0
          ? rawS.highlightEvents
          : fallback.highlightEvents,
    };
  }

  return {
    nextState: next,
    deltas,
    triggeredReincarnation: dead && !ascended,
    ascended,
    settlement,
  };
}

/** 去掉旧版本累积下来的完全重复纪要行（保留首次出现顺序），不删除任何独有内容 */
function dedupeCompressedMemoryLines(text: string): string {
  if (!text) return text;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const key = line.trim();
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(line);
  }
  return out.join('\n');
}

/**
 * 旧版本的问题：超过 14 轮后，每回合都把「已有纪要 + 最近 10 条更早片段」再拼一次，
 * 同一批片段被反复重复直到 1400 字上限，既浪费上下文，又把更早的独有片段挤掉。
 * 现在：先去掉已累积的完全重复行，再只追加旧纪要里还没有的新片段，不再重复。
 */
export function compressOldMessages(save: SaveSlot, maxTurns = 14): string {
  const usable = save.messages.filter((m) => m.role === 'user' || m.role === 'assistant');
  const keepCount = maxTurns * 2;
  const previous = dedupeCompressedMemoryLines(save.compressedMemory || '');
  if (usable.length <= keepCount) return previous;

  const older = usable.slice(0, usable.length - keepCount);
  const snippets: string[] = [];
  for (let i = 0; i < older.length; i += 2) {
    const u = older[i];
    const a = older[i + 1];
    if (u && u.role === 'user') {
      const act = u.content.slice(0, 32).replace(/\s+/g, ' ').trim();
      let res = '';
      if (a) {
        // 优先保留该回合记录的关键变动（破境/得宝/受伤/财物/初遇/因果），再附正文末尾的结果句
        const pills = Array.isArray(a.deltas)
          ? a.deltas
              .map((d) => (d && typeof d.label === 'string' ? d.label.replace(/\s+/g, ' ').trim() : ''))
              .filter(Boolean)
          : [];
        const npcPills = Array.isArray(a.npcChanges)
          ? a.npcChanges
              .filter((c) => c && (c.kind === 'new' || c.kind === 'dead'))
              .map((c) => (c.kind === 'dead' ? `${c.name}身故` : `初遇${c.name}`))
          : [];
        const facts = [...pills, ...npcPills].slice(0, 6).join('；');
        const tail = a.content.replace(/\s+/g, ' ').trim().slice(-60);
        res = facts ? `【${facts}】${tail}` : tail;
      }
      snippets.push(`· 行动「${act}」→ ${res}…`);
    }
  }
  const recent = snippets.slice(-10);
  if (!previous.trim()) return recent.join('\n').slice(-1400);

  const lines = previous.split('\n');
  const known = new Set(lines.map((l) => l.trim()).filter(Boolean));
  const appended = recent.filter((x) => !known.has(x.trim()));
  if (appended.length === 0) return previous;
  return [...lines, ...appended].join('\n').slice(-1400);
}

export { computeInheritedRealm } from '../data/worldRules';

/** 高阶身世档对应的当世出身 / 势力文字 */
const HIGH_BIRTH_IDENTITY: Record<string, { origin: string; faction: string; region: string }> = {
  region_bias_cultivator_clan: {
    origin: '轮回转世·灵台修仙世家嫡子 / 中等宗门内门子弟',
    faction: '修仙世家 / 中等宗门内门',
    region: '青州·修仙世家府邸 / 中等宗门内门',
  },
  region_bias_major_elder: {
    origin: '轮回转世·一州大族少主 / 名门仙宗金丹长老之子或亲传',
    faction: '一州大族 / 名门仙宗',
    region: '一州大族府邸 / 名门仙宗山门',
  },
  region_bias_supreme_heir: {
    origin: '轮回转世·顶级仙宗圣子候补 / 皇室核心嫡脉 / 法相老祖血亲',
    faction: '顶级仙宗 / 皇室核心 / 法相老祖一脉',
    region: '顶级仙宗圣地 / 中州皇都',
  },
};

/** 转生身世档由高到低。同组在界面上单选；若旧数据里同时出现多档，按最高档落实。 */
const BIRTH_TIER_IDS_HIGH_TO_LOW = [
  'region_bias_supreme_heir',
  'region_bias_major_elder',
  'region_bias_cultivator_clan',
  'region_bias_sect',
  'region_bias_family',
  'region_bias_prefecture',
] as const;

function pickHighestBirthOption(options: readonly string[] | undefined): string | undefined {
  const opts = options ?? [];
  return BIRTH_TIER_IDS_HIGH_TO_LOW.find((id) => opts.includes(id));
}

/** 转生开局财物：按本世购买的身世档写入，未购身世或仅定向州府时仍为寒门铜钱。 */
function resolveRebirthStartingWealth(options: readonly string[] | undefined, race: CharacterRace): string {
  switch (pickHighestBirthOption(options)) {
    case 'region_bias_supreme_heir':
      return race === 'yao'
        ? '中品灵石五十块、下品灵石五千块（另有妖王宝库与灵泉供奉）'
        : '中品灵石五十块、下品灵石五千块（另有宗门/家族宝库支取额度）';
    case 'region_bias_major_elder':
      return '中品灵石十块、下品灵石一千二百块';
    case 'region_bias_cultivator_clan':
      return '下品灵石三百块、白银五百两';
    case 'region_bias_sect':
      return '下品灵石三十块、白银一百两';
    case 'region_bias_family':
      return '白银二百两、铜钱数贯';
    default:
      return '铜钱数十文';
  }
}

/** 三档高阶出身的开篇财力、月例、功法与护身底牌底线。人族与妖族都要落实。 */
const HIGH_BIRTH_RESOURCE_FLOOR: Record<string, string[]> = {
  region_bias_supreme_heir: [
    '· 顶级出身（360 点：仙宗圣子候补 / 皇室核心嫡脉 / 法相老祖血亲 / 妖王血裔幼主）财力与月例：身家丰厚，每月供奉/月例至少数百下品灵石或数块中品灵石，可动用宗门/家族/妖王宝库；严禁写成每月只发十几块下品灵石的寒酸待遇。',
    '· 顶级出身修炼功法与秘术：开篇即获赐或传承地阶上品至天阶下品的镇宗/镇族核心主修功法（妖族为妖王血脉传承秘典），并至少另有 1 门地阶护身/遁逃秘术。必须在开篇 <game_state>.addSkills 中直接写入，标明明确 grade 品阶与初始熟练度 rank。',
    '· 顶级出身法宝与丹药：开篇即配备下品/中品法宝级（或上品灵器）护身重宝、四至五阶培元/疗伤灵丹若干，以及护道长老/大妖护卫；同时伴随高层次的派系倾轧、圣子之争或强敌觊觎。',
  ],
  region_bias_major_elder: [
    '· 高阶出身（200 点：一州大族少主 / 金丹长老之子或亲传 / 大妖部族少主）财力与月例：每月供奉约 80~150 下品灵石，享有家族/宗门灵脉洞府。',
    '· 高阶出身修炼功法与秘术：开篇即传授玄阶上品至地阶下品完整主修功法，并另有 1 门实用秘术。必须直接写入开篇 <game_state>.addSkills，带明确 grade。',
    '· 高阶出身法宝与丹药：随身配上品法器或下品法宝，以及三阶常备灵丹若干。',
  ],
  region_bias_cultivator_clan: [
    '· 中高阶出身（110 点：灵台修仙世家嫡子 / 中等宗门内门子弟 / 强妖部族精英）财力与月例：每月供奉约 20~40 下品灵石。',
    '· 中高阶出身修炼功法：开篇即得玄阶下品至中品完整主修功法。必须直接写入开篇 <game_state>.addSkills，带明确 grade。',
    '· 中高阶出身法宝与丹药：随身配中品法器，以及二阶常备灵丹若干。',
  ],
};

/**
 * 本世若启用了高阶身世或前世修为继承，生成给 AI 的落实要求。
 * 老存档没有这些选项时返回空串。
 */
export function buildRebirthCustomizationDirective(state: CharacterState): string {
  const opts = state.heritage?.activeSingleLifeOptions ?? [];
  const birthId = pickHighestBirthOption(opts);
  const highBirth =
    birthId && (HIGH_BIRTH_OPTION_IDS as readonly string[]).includes(birthId) ? birthId : undefined;
  const inheritId = opts.find((id) => isRealmInheritOption(id));
  const isYao = state.identity?.race === 'yao';
  if (!highBirth && !inheritId && !isYao) return '';
  const note = (state.heritage?.singleLifeNotes ?? '').trim();
  const lines: string[] = ['【本世转生定制落实铁律】'];
  if (isYao) {
    const species = (state.identity.yaoSpecies || '').trim() || '山野小妖';
    const preset = getYaoSpeciesPreset(species);
    const trait = preset?.trait ? '其天赋与弱点：' + preset.trait + '。' : '';
    lines.push(
      '· 妖族投胎：本世主角投胎为妖族，本体是「' + species + '」。' + trait +
        '开篇必须写成这只妖怪的本体，日常与斗法贴合其本体特征，不可写成普通人族。' +
        (highBirth
          ? '本世同时定制了高阶出身，须落实为蛮荒大妖部族嫡脉、妖王血裔或妖域强族幼主，而不是人族世家、仙宗子弟或皇室嫡脉。'
          : '')
    );
  }
  if (highBirth) {
    const meta = getSingleLifeOptionMeta(highBirth);
    lines.push(
      '· 高阶身世：本世玩家以轮回点数定制了「' + (meta?.tierLabel ?? meta?.name ?? highBirth) + '」。' +
        (note ? '玩家补充的具体身份意向：「' + note + '」。' : '') +
        (isYao
          ? '新一世开篇必须严格落实这一妖族高阶出身：写明所属大妖部族、妖王一脉或妖域强族，以及族中长辈与护道关系、幼年即可动用的丹药功法灵石等初始资源，以及随之而来的血脉之争、部族倾轧或强敌觊觎等压力；不可把主角写成寒门散妖、人族世家子弟或与该身份不符的平民。'
          : '新一世开篇必须严格落实这一豪门 / 宗门嫡系身份：写明所属家族或宗门势力、父母与长辈等亲属关系、幼年即可动用的丹药功法灵石等初始资源，以及随之而来的嫡庶之争、联姻安排、派系倾轧或强敌觊觎等压力；不可把主角写成寒门孤儿或与该身份不符的平民。')
    );
    const floors = HIGH_BIRTH_RESOURCE_FLOOR[highBirth];
    if (floors) lines.push(...floors);
  } else if (note && (inheritId || isYao)) {
    lines.push('· 玩家补充意向：「' + note + '」。');
  }
  if (inheritId) {
    const inherited = Boolean(state.realm) && state.realm !== '凡人';
    lines.push(
      '· 前世修为继承：本世玩家购买了「' + (getSingleLifeOptionMeta(inheritId)?.name ?? inheritId) + '」，' +
        (inherited
          ? '新一世初始修为已由百世书反哺为「' + state.realm + '」（寿元上限 ' + state.maxAge + ' 岁，气血上限 ' + state.maxHp + '）。'
          : '但前世并无修为可继承，本世仍从凡人起步。') +
        '开篇须把这份修为写成百世书暗中反哺、天生早慧或胎中带修的结果，主角自幼便有相应的筋骨、内气或灵力底子；绝不可无视已继承的修为，把主角写回凡人，也不可在 <game_state> 中把境界改回「凡人」。'
    );
  }
  return lines.join('\n');
}

/**
 * 新一世开篇回合：若本世继承了前世修为，而模型仍按轮回重置惯例把境界写回更低境界，
 * 或把气血 / 寿元上限写回凡人默认值，则保留转生时写入的继承数值。
 */
export function preserveInheritedRealmOnOpening(
  before: CharacterState,
  after: CharacterState
): CharacterState {
  const opts = before.heritage?.activeSingleLifeOptions ?? [];
  if (!opts.some((id) => isRealmInheritOption(id))) return after;
  const startIdx = locateRealmOnLadder(before.realm);
  if (startIdx <= 0) return after;
  const next: CharacterState = { ...after };
  const afterIdx = locateRealmOnLadder(after.realm);
  if (afterIdx < startIdx) next.realm = before.realm;
  if (next.maxAge < before.maxAge) next.maxAge = before.maxAge;
  if (next.maxHp < before.maxHp) {
    next.maxHp = before.maxHp;
    if (next.hp < before.hp && next.hp > 0) next.hp = Math.min(before.hp, next.maxHp);
  }
  if (next.hp > next.maxHp) next.hp = next.maxHp;
  return next;
}

export interface ReincarnationPurchasePlan {
  aptitudeIndex: number;
  comprehensionIndex: number;
  bloodlineIndex: number;
  traits: string[];
  singleLifeOptions: string[];
  singleLifeNotes: string;
  remainingPoints: number;
  /** 本世深度刻印的前世功法 / 秘术 / 百艺名称（可选） */
  imprintedSkillName?: string;
  /** 下一世投胎种族（可选，缺省为人族；免费选择） */
  nextRace?: CharacterRace;
  /** 下一世妖族本体（可选，仅妖族时写入） */
  nextYaoSpecies?: string;
}

export function executeReincarnation(
  save: SaveSlot,
  plan: ReincarnationPurchasePlan,
  evolution?: CrossLifeEvolutionResult | null,
  yearJumpOverride?: number
): SaveSlot {
  const prev = save.state;
  const settlement = save.pendingSettlement ?? buildFallbackSettlement(prev);

  const prevWorldYear = resolveWorldYear(save);
  const prioritizedSkills = [
    ...prev.skills.filter((s) => s.category === '功法' || s.category === '秘术'),
    ...prev.skills.filter((s) => s.category !== '功法' && s.category !== '秘术'),
  ];
  const topSkills = Array.from(
    new Set(prioritizedSkills.map((s) => s.name.trim()).filter(Boolean))
  ).slice(0, 3);
  const pastRecord: PastLifeRecord = {
    lifeNumber: prev.lifeNumber,
    name: prev.identity.name,
    origin: prev.identity.origin || undefined,
    finalRealm: prev.realm,
    finalAge: prev.age,
    finalWorldYear: prevWorldYear,
    worldYear: prevWorldYear,
    causeOfDeath: settlement.causeOfDeath || undefined,
    portraitKey: protagonistPortraitKey(save.id, prev.lifeNumber),
    topSkills: topSkills.length > 0 ? topSkills : undefined,
    summary: settlement.summary,
    rating: settlement.rating,
    pointsEarned: settlement.pointsEarned,
    ...(Array.isArray(settlement.pointBreakdown) && settlement.pointBreakdown.length > 0
      ? { pointBreakdown: settlement.pointBreakdown.map((b) => ({ ...b })) }
      : {}),
    ...(save.pendingLifeEpitaph &&
    save.pendingLifeEpitaph.lifeNumber === prev.lifeNumber &&
    save.pendingLifeEpitaph.epitaphPoem
      ? {
          epitaphPoem: save.pendingLifeEpitaph.epitaphPoem,
          ...(save.pendingLifeEpitaph.folkLegend ? { folkLegend: save.pendingLifeEpitaph.folkLegend } : {}),
        }
      : {}),
  };

  if (prev.lifeNumber >= 100) {
    return {
      ...save,
      worldYear: prevWorldYear,
      pastLives: [...save.pastLives, pastRecord],
      pendingSettlement: null,
      isEnded: true,
      endReason: 'exhausted_100',
      hiddenThreads: [],
      lastDirectorTurnCount: undefined,
      aiStoryRecap: undefined,
      aiRecapUpToTurnCount: undefined,
      midTermRecaps: undefined,
      longTermRecap: undefined,
      longTermRecapToTurn: undefined,
      pendingLifeEpitaph: undefined,
      updatedAt: Date.now(),
    };
  }

  const nextLifeNumber = prev.lifeNumber + 1;
  const yearJump =
    typeof yearJumpOverride === 'number' && Number.isFinite(yearJumpOverride) && yearJumpOverride > 0
      ? Math.round(yearJumpOverride)
      : evolution && evolution.yearJump > 0
        ? Math.round(evolution.yearJump)
        : computeYearJumpForNewLife(plan.singleLifeOptions);
  const nextWorldYear = prevWorldYear + yearJump;
  const chronicleText = generateEraChronicleText({
    prevYear: prevWorldYear,
    nextYear: nextWorldYear,
    prevLife: prev.lifeNumber,
    nextLife: nextLifeNumber,
    prevState: prev,
  });
  const evoSummary = evolution && typeof evolution.eraSummary === 'string' ? evolution.eraSummary.trim() : '';
  const nextChronicle: EraChronicle = {
    year: nextWorldYear,
    lifeNumber: nextLifeNumber,
    text: evoSummary || chronicleText,
  };
  if (evolution && evoSummary) {
    nextChronicle.evolutionSource = evolution.source;
    nextChronicle.yearJump = yearJump;
    nextChronicle.evolutionNpcNotes = summarizeNpcFates(evolution.npcFates ?? [], yearJump);
  }
  const nextChronicles = [...(save.eraChronicles ?? []), nextChronicle];
  const nextBaseMaxAge = BLOODLINE_TIERS[plan.bloodlineIndex]?.baseMaxAge ?? 80;

  const imprintChosen =
    plan.singleLifeOptions.some((id) => id.startsWith('imprint_art')) &&
    typeof plan.imprintedSkillName === 'string' &&
    plan.imprintedSkillName.trim().length > 0;
  const imprintedName = imprintChosen ? (plan.imprintedSkillName as string).trim() : '';
  const imprintTag = '【百世书深度刻印·重修倍速】';
  const stripCarriedSkillNoteTags = (note: string | undefined): string => {
    if (!note) return '';
    return note
      .replace(/【百世书深度刻印·重修倍速】/g, '')
      .replace(/[（(]前世记忆·待重修[）)]/g, '')
      .replace(/前世记忆·待重修/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };
  let imprintMatched = false;
  const carriedSkills: SkillEntry[] = prev.skills
    .filter((sk) => sk.category !== '随身物')
    .map((sk) => {
      const cleanedNote = stripCarriedSkillNoteTags(sk.note);
      const baseNote = cleanedNote ? `${cleanedNote}（前世记忆·待重修）` : '前世记忆·待重修';
      const isImprinted =
        imprintChosen &&
        !imprintMatched &&
        (sk.name || '').trim() === imprintedName;
      if (isImprinted) imprintMatched = true;
      return {
        ...sk,
        isPastLifeMemory: true,
        note: isImprinted ? `${baseNote}${imprintTag}` : baseNote,
      };
    });
  if (imprintChosen && !imprintMatched) {
    const src = prev.skills.find((sk) => sk.category !== '随身物' && (sk.name || '').trim() === imprintedName);
    if (src) {
      carriedSkills.push({
        ...src,
        isPastLifeMemory: true,
        note: (() => {
          const cleanedNote = stripCarriedSkillNoteTags(src.note);
          const baseNote = cleanedNote ? `${cleanedNote}（前世记忆·待重修）` : '前世记忆·待重修';
          return `${baseNote}${imprintTag}`;
        })(),
      });
      imprintMatched = true;
    }
  }
  const imprintedSkillName = imprintMatched ? imprintedName : undefined;

  const highBirthId = HIGH_BIRTH_OPTION_IDS.find((id) => plan.singleLifeOptions.includes(id));
  const highBirthIdentity = highBirthId ? HIGH_BIRTH_IDENTITY[highBirthId] : undefined;
  const nextRace: CharacterRace = plan.nextRace === 'yao' ? 'yao' : 'human';
  const nextYaoSpecies = nextRace === 'yao' ? ((plan.nextYaoSpecies || '').trim() || '山野小妖') : '';
  const yaoPreset = nextRace === 'yao' ? getYaoSpeciesPreset(nextYaoSpecies) : undefined;

  // 前世修为继承：以前一世终局境界折算，写入新一世初始属性
  const inheritOptId = plan.singleLifeOptions.find((id) => isRealmInheritOption(id));
  const inherited = inheritOptId ? computeInheritedRealm(prev.realm, inheritOptId) : null;
  const inheritedMaxAge = inherited
    ? getRealmBaseMaxAge(inherited.realm, plan.bloodlineIndex)
    : nextBaseMaxAge;
  const startMaxHp = getRealmBaseMaxHp(inherited ? inherited.realm : '凡人', plan.bloodlineIndex);

  const nextState: CharacterState = {
    lifeNumber: nextLifeNumber,
    age: 16,
    ageRemainder: 0,
    maxAge: inheritedMaxAge,
    hp: startMaxHp,
    maxHp: startMaxHp,
    realm: inherited ? inherited.realm : '凡人',
    wealth: resolveRebirthStartingWealth(plan.singleLifeOptions, nextRace),
    pillToxicity: 0,
    heritage: {
      aptitudeIndex: plan.aptitudeIndex,
      comprehensionIndex: plan.comprehensionIndex,
      bloodlineIndex: plan.bloodlineIndex,
      points: plan.remainingPoints,
      traits: [...plan.traits],
      activeSingleLifeOptions: [...plan.singleLifeOptions],
      singleLifeNotes: plan.singleLifeNotes.trim() || undefined,
      ...(imprintedSkillName ? { imprintedSkillName } : {}),
    },
    identity: {
      name: prev.identity.name,
      gender: prev.identity.gender,
      race: nextRace,
      ...(nextRace === 'yao' ? { yaoSpecies: nextYaoSpecies } : {}),
      origin: nextRace === 'yao'
        ? (highBirthId
            ? `妖族·${nextYaoSpecies}·蛮荒大妖部族嫡脉 / 妖王血裔 / 妖域强族幼主`
            : `妖族·${nextYaoSpecies}`)
        : highBirthIdentity
        ? highBirthIdentity.origin
        : plan.singleLifeOptions.includes('region_bias_sect')
        ? '轮回转世·修仙小族/边关将门/大宗山脚出身'
        : plan.singleLifeOptions.includes('region_bias_family')
          ? '轮回转世·书香/商贾/武林世家子弟'
          : plan.singleLifeOptions.includes('region_bias_prefecture')
            ? '轮回转世·定向州府寒门'
            : '轮回转世·新降凡尘',
      faction: nextRace === 'yao'
        ? (highBirthId ? '蛮荒大妖部族 / 妖王血裔' : '妖族散修')
        : highBirthIdentity
        ? highBirthIdentity.faction
        : plan.singleLifeOptions.includes('region_bias_sect')
        ? '宗门山脚/将门外围'
        : plan.singleLifeOptions.includes('region_bias_family')
          ? '地方世家'
          : '无门无派',
      region:
        nextRace === 'yao'
          ? (yaoPreset?.defaultRegion ?? '蛮荒妖域')
          : plan.singleLifeNotes.trim() ||
        (highBirthIdentity
          ? highBirthIdentity.region
          : plan.singleLifeOptions.includes('region_bias_sect')
          ? '中州大宗山脚 / 镇妖关外城'
          : plan.singleLifeOptions.includes('region_bias_family')
            ? '青州府城·世家宅院'
            : '青州·未知乡野'),
    },
    skills: carriedSkills,
    // 转生时按新一世世数归档：刚结束的一世也算前世，只保留真正跨世的后手为未了。
    karma: autoResolveStaleKarma(prev.karma, nextLifeNumber).karma,
    openingBackground: (() => {
      const optNames = plan.singleLifeOptions
        .map((id) => getSingleLifeOptionMeta(id)?.name ?? id)
        .filter(Boolean);
      const optClause =
        optNames.length > 0
          ? `本世已启用单世定制项：【${optNames.join('】、【')}】${plan.singleLifeNotes.trim() ? `（补充意向：${plan.singleLifeNotes.trim()}）` : ''}。`
          : '';
      const birthClause = highBirthId
        ? `本世定制高阶身世：【${getSingleLifeOptionMeta(highBirthId)?.tierLabel ?? highBirthId}】${plan.singleLifeNotes.trim() ? `，玩家指定身份意向：${plan.singleLifeNotes.trim()}` : ''}。`
        : '';
      const inheritClause = inherited
        ? `百世书暗中反哺前世修为，本世起步境界为「${inherited.realm}」，寿元上限 ${inheritedMaxAge} 岁，气血上限 ${startMaxHp}。`
        : '';
      return `第 ${nextLifeNumber} 世转世重生（${formatWorldYear(nextWorldYear)}），距前世已历 ${yearJump} 载沧桑，宿慧于十六岁之年悄然苏醒。${optClause}${birthClause}${inheritClause}`;
    })(),
  };

  const relicLandmarks = leavePastLifeRelic(save.dynamicLandmarks, prev.identity.region, prev.lifeNumber);
  const mapped = applyMapChanges(
    relicLandmarks,
    save.mapRegionOverrides,
    evolution?.mapChanges,
    nextLifeNumber
  );

  const nextSave: SaveSlot = {
    ...save,
    state: nextState,
    messages: [],
    dynamicLandmarks: mapped.dynamicLandmarks,
    mapRegionOverrides: mapped.mapRegionOverrides,
    pastLives: [...save.pastLives, pastRecord],
    compressedMemory: '',
    // 转生开启新一世：清空当世暗线与 AI 前情脉络
    hiddenThreads: [],
    lastDirectorTurnCount: undefined,
    aiStoryRecap: undefined,
    aiRecapUpToTurnCount: undefined,
    midTermRecaps: undefined,
    longTermRecap: undefined,
    longTermRecapToTurn: undefined,
    pendingLifeEpitaph: undefined,
    pendingSettlement: null,
    worldYear: nextWorldYear,
    eraChronicles: nextChronicles,
    // 落盘前兜底：前世在世故人进入新一世时，当世好感一律为 0
    npcs: archivePastLifeAffinityForNewLife(save.npcs, nextLifeNumber, { aliveOnly: true }),
    updatedAt: Date.now(),
  };
  // 纪元大劫跨世衔接：短跨度延续并自然推进，长跨度则旧大劫归档
  return applyCrossLifeCalamity(nextSave, yearJump, prev.lifeNumber);
}
