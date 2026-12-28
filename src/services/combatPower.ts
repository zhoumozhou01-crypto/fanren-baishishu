import type { CharacterState, NpcProfile, SkillEntry, WorldEvent } from '../types/game';
import { locateRealmOnLadder } from '../data/worldRules';
import { resolveSkillGrade } from './stateEngine';
import { hasActiveHighRiskEvent, matchMentionedLivingNpcs } from './fateDice';

/**
 * 境界差战力规则（纯本地，零 Token）。
 * 不另造要展示的综合战力数字：只在现有 31 阶 REALM_LADDER 上算双方差几阶，
 * 功法、法宝、血脉、妖族本体只折成很小的补正（合计最多约 1 阶，且不能跨过大境界）。
 */

export type CombatBand = 'crush' | 'advantage' | 'even' | 'unknown';

/** 装备等补正合计上限（阶） */
export const GEAR_BONUS_CAP = 1;

export interface GearBonusDetail {
  skill: number;
  treasure: number;
  bloodline: number;
  race: number;
  total: number;
}

const SKILL_TIER_BONUS = [0, 0, 0.06, 0.12, 0.2, 0.3, 0.4];
const TREASURE_TIER_BONUS = [0, 0.03, 0.06, 0.1, 0.16, 0.24, 0.32];
const BLOODLINE_BONUS = [0, 0.03, 0.06, 0.1, 0.14, 0.2, 0.26];

const TREASURE_WORD_RE = /剑|刀|枪|戟|斧|印|鼎|钟|塔|伞|扇|镜|旗|珠|甲|环|鞭|弓|琴|轮|幡|法宝|灵宝|法器|古宝|仙器|神兵|本命/;
const MISC_WORD_RE = /丹|散|丸|符|液|髓|药|图|令|牌|残卷|残篇|残页|手札|玉简|书|矿|石|钱|银|渣|草|木|果|布|纸|粮|酒|茶/;
const TREASURE_GRADE_RE = /法器|法宝|灵宝|古宝|仙器|神兵|神器/;
const DAMAGED_RE = /残片|残件|破损|残缺|残破|废/;
const TOP_YAO_RE = /龙|白虎|鲲鹏|凤凰|朱雀|麒麟|玄武|金翅大鹏|毕方|饕餮/;

function active(sk: SkillEntry | null | undefined): sk is SkillEntry {
  return Boolean(sk && typeof sk.name === 'string' && sk.name.trim() && sk.archived !== true && !sk.isPastLifeMemory);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** 随身物是否算作战斗法宝：丹药、令牌、残卷等杂物不算 */
export function isCombatTreasure(sk: SkillEntry): boolean {
  if (!active(sk) || sk.category !== '随身物') return false;
  const name = sk.name;
  const grade = typeof sk.grade === 'string' ? sk.grade : '';
  if (MISC_WORD_RE.test(name) && !TREASURE_WORD_RE.test(name)) return false;
  return TREASURE_GRADE_RE.test(grade) || TREASURE_WORD_RE.test(name) || name.includes('本命');
}

function skillBonus(skills: SkillEntry[]): number {
  const arts = skills.filter((sk) => active(sk) && sk.category === '功法');
  if (!arts.length) return 0;
  const primaries = arts.filter((sk) => sk.isPrimary === true);
  const pool = primaries.length ? primaries : arts;
  let best = 0;
  for (const sk of pool) {
    const g = resolveSkillGrade(sk);
    const tier = g.marked ? g.tier : 1;
    best = Math.max(best, SKILL_TIER_BONUS[tier] ?? 0);
  }
  return best;
}

function treasureBonus(skills: SkillEntry[]): { best: number; notable: boolean } {
  let best = 0;
  let notable = false;
  for (const sk of skills) {
    if (!isCombatTreasure(sk)) continue;
    const g = resolveSkillGrade(sk);
    const tier = g.marked ? g.tier : 1;
    let bonus = TREASURE_TIER_BONUS[tier] ?? 0;
    const text = sk.name + ' ' + (sk.grade ?? '') + ' ' + (sk.note ?? '');
    const damaged = DAMAGED_RE.test(text);
    if (damaged) bonus /= 2;
    if (bonus > best) best = bonus;
    // 「法宝明显占优」：完整的法宝级（上品法器以上，tier >= 4）才算
    if (!damaged && tier >= 4) notable = true;
  }
  return { best, notable };
}

/** 主角装备、血脉、妖族本体折成的阶数补正，合计不超过 GEAR_BONUS_CAP */
export function computeGearBonus(state: CharacterState): GearBonusDetail {
  const skills = Array.isArray(state?.skills) ? state.skills : [];
  const skill = skillBonus(skills);
  const treasure = treasureBonus(skills).best;
  const rawBlood = Number(state?.heritage?.bloodlineIndex ?? 0);
  const bloodIdx = Number.isFinite(rawBlood) ? Math.max(0, Math.min(6, Math.trunc(rawBlood))) : 0;
  const bloodline = BLOODLINE_BONUS[bloodIdx] ?? 0;
  let race = 0;
  if (state?.identity?.race === 'yao') {
    race = TOP_YAO_RE.test(state.identity.yaoSpecies || '') ? 0.14 : 0.08;
  }
  const total = Math.min(GEAR_BONUS_CAP, skill + treasure + bloodline + race);
  return { skill: round2(skill), treasure: round2(treasure), bloodline, race, total: round2(total) };
}

/** 各大境界在阶梯上的最后一阶：凡人 0，武者 7，通灵 19，羽化 29，仙人 30 */
function majorRealmTop(idx: number): number {
  if (idx <= 0) return 0;
  if (idx <= 7) return 7;
  if (idx <= 19) return 19;
  if (idx <= 29) return 29;
  return 30;
}

/** 补正后的主角位置：最多补 GEAR_BONUS_CAP 阶，且不能越过本大境界的顶端 */
export function effectiveHeroIndex(heroIdx: number, bonus: number): number {
  const b = Math.max(0, Math.min(GEAR_BONUS_CAP, bonus));
  const top = majorRealmTop(heroIdx);
  const ceiling = heroIdx >= top ? heroIdx : top + 0.99;
  return Math.min(heroIdx + b, ceiling);
}

export interface JudgeCombatInfo {
  enemyRealm?: string;
  enemyCount?: number;
  allyCount?: number;
  enemyNames?: string[];
}

function toCount(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(99, Math.round(n));
}

/** 读取裁判 JSON 里可选的 combat 对象；没有或格式不对时返回 null（视为非战斗） */
export function parseJudgeCombat(raw: unknown): JudgeCombatInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = (raw as Record<string, unknown>).combat;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  const o = c as Record<string, unknown>;
  const info: JudgeCombatInfo = {};
  const realm = o.enemyRealm ?? o.enemy_realm;
  if (typeof realm === 'string' && realm.trim()) info.enemyRealm = realm.trim().slice(0, 30);
  const ec = toCount(o.enemyCount ?? o.enemy_count);
  if (ec !== undefined) info.enemyCount = ec;
  const ac = toCount(o.allyCount ?? o.ally_count);
  if (ac !== undefined) info.allyCount = ac;
  const names = o.enemyNames ?? o.enemy_names;
  if (Array.isArray(names)) {
    const list = names.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).map((n) => n.trim().slice(0, 20));
    if (list.length) info.enemyNames = list.slice(0, 8);
  }
  return info;
}

const COMBAT_ACTION_RE =
  /出手|动手|攻击|攻向|进攻|袭杀|击杀|斩杀|斩向|斩出|杀掉|杀死|搏杀|斗法|交手|迎战|迎敌|对敌|围攻|围杀|围剿|截杀|追杀|偷袭|反击|还击|应战|开战|厮杀|拼杀|镇压|轰杀|一剑|一刀|出剑|拔剑|法术轰|神通轰|杀了|干掉|拿下|制服|制住|擒/;

export function looksLikeCombatAction(actionText: string): boolean {
  return COMBAT_ACTION_RE.test(typeof actionText === 'string' ? actionText : '');
}

function npcRealmIndex(npc: NpcProfile): number {
  return locateRealmOnLadder(typeof npc.realm === 'string' ? npc.realm : '');
}

function findNpcByName(name: string, npcs: NpcProfile[]): NpcProfile | undefined {
  const n = name.trim();
  if (!n) return undefined;
  return (
    npcs.find((p) => p && p.status !== 'dead' && typeof p.name === 'string' && p.name.trim() === n) ??
    npcs.find((p) => p && p.status !== 'dead' && typeof p.name === 'string' && (p.name.includes(n) || n.includes(p.name.trim())) && p.name.trim().length >= 2)
  );
}

export interface CombatAssessment {
  band: CombatBand;
  heroIdx: number;
  enemyIdx: number;
  /** 对手境界来源：人物志优先，其次裁判 */
  enemySource: 'npc' | 'judge' | 'none';
  bonus: number;
  rawGap: number;
  effectiveGap: number;
  numbersAdvantage: boolean;
  treasureAdvantage: boolean;
  combat: boolean;
}

/**
 * 判定本回合战斗的境界差档位。
 * - 不是战斗：unknown（不改动）
 * - 对手境界：裁判点名的对手 → 人物志；否则本回合行动点到的人物志人物；人物志认不出才用裁判填的境界
 * - 双方都认不出：unknown（维持原暗骰）
 */
export function assessCombat(params: {
  actionText: string;
  recentContext?: string;
  state: CharacterState;
  npcs?: NpcProfile[] | null;
  activeEvents?: WorldEvent[] | null;
  judgeCombat?: JudgeCombatInfo | null;
}): CombatAssessment {
  const state = params.state;
  const npcs = Array.isArray(params.npcs) ? params.npcs : [];
  const jc = params.judgeCombat ?? null;
  const actionText = params.actionText || '';
  const combat = Boolean(jc) || looksLikeCombatAction(actionText);
  const heroIdx = locateRealmOnLadder(state?.realm || '');
  const bonusDetail = computeGearBonus(state);
  const base: CombatAssessment = {
    band: 'unknown',
    heroIdx,
    enemyIdx: -1,
    enemySource: 'none',
    bonus: bonusDetail.total,
    rawGap: 0,
    effectiveGap: 0,
    numbersAdvantage: false,
    treasureAdvantage: false,
    combat,
  };
  if (!combat || heroIdx < 0) return base;

  // 候选对手
  let candidates: NpcProfile[] = [];
  if (jc?.enemyNames?.length) {
    candidates = jc.enemyNames.map((n) => findNpcByName(n, npcs)).filter((p): p is NpcProfile => Boolean(p));
  }
  if (!candidates.length) candidates = matchMentionedLivingNpcs(actionText, npcs);
  if (!candidates.length && jc) candidates = matchMentionedLivingNpcs(params.recentContext || '', npcs);

  let enemyIdx = -1;
  let enemySource: CombatAssessment['enemySource'] = 'none';
  if (candidates.length) {
    const idxs = candidates.map(npcRealmIndex);
    // 所有候选对手的境界都要能在人物志里认出，才以人物志为准；取其中最高者
    if (idxs.every((i) => i >= 0)) {
      enemyIdx = Math.max(...idxs);
      enemySource = 'npc';
    }
  }
  if (enemyIdx < 0 && jc?.enemyRealm) {
    const idx = locateRealmOnLadder(jc.enemyRealm);
    if (idx >= 0) {
      enemyIdx = idx;
      enemySource = 'judge';
    }
  }
  if (enemyIdx < 0) return base;

  const rawGap = heroIdx - enemyIdx;
  const effectiveGap = round2(effectiveHeroIndex(heroIdx, bonusDetail.total) - enemyIdx);
  const allyCount = jc?.allyCount ?? 0;
  const enemyCount = jc?.enemyCount && jc.enemyCount > 0 ? jc.enemyCount : 1;
  const numbersAdvantage = allyCount >= 1 && 1 + allyCount > enemyCount;
  const treasureAdvantage = treasureBonus(Array.isArray(state?.skills) ? state.skills : []).notable;

  let band: CombatBand = 'even';
  const highRisk = hasActiveHighRiskEvent(params.activeEvents ?? [], state?.lifeNumber ?? 1);
  if (rawGap >= 2 && !highRisk) {
    band = 'crush';
  } else if (rawGap >= 1 || (rawGap === 0 && (numbersAdvantage || treasureAdvantage))) {
    band = 'advantage';
  } else if (rawGap === 0 && effectiveGap >= 0.6) {
    // 同阶时功法、血脉、妖躯合计补正明显，也只算占优
    band = 'advantage';
  }
  return { ...base, band, enemyIdx, enemySource, rawGap, effectiveGap, numbersAdvantage, treasureAdvantage };
}

/** 占优时的难度上限：只往低压，不把裁判已经给得更低的难度抬高 */
export const ADVANTAGE_DC_CAP = 35;

export function lowerDcForAdvantage(dc: number): number {
  return Math.min(dc, ADVANTAGE_DC_CAP);
}

const HP_EXCEPTION_RE =
  /毒|偷袭|暗算|暗袭|埋伏|伏击|暗箭|蛊|反噬|走火|自损|燃烧精血|燃血|精血|撤退|退走|退避|逃走|遁走|遁逃|撤离|脱身|被困|困住|困阵|困在|阵法|陷阱|禁制反|天劫|雷劫|心魔|寿元|大限|献祭|同归于尽|自爆/;
const FRONTAL_HURT_RE =
  /受伤|负伤|打伤|击伤|震伤|震退|震飞|击退|逼退|打退|重伤|吐血|喷血|伤口|创口|挂彩|气血翻涌|被[^。！？]{0,12}(击中|打中|命中|轰中|砍中|刺中|扫中)/;

/**
 * 碾压回合是否拦截扣血（保守）：
 * 只有正文明确写了被对手正面打伤/逼退，且没有出现毒、偷袭、被困、主动撤退、反噬等其他缘由时，才拦截。
 * 分不清缘由时不拦截。
 */
export function shouldBlockCrushHpLoss(params: { actionText?: string; narrative?: string; notes?: unknown }): boolean {
  const notes = Array.isArray(params.notes) ? params.notes.filter((n) => typeof n === 'string').join(' ') : '';
  const text = (params.actionText || '') + '\n' + (params.narrative || '') + '\n' + notes;
  if (HP_EXCEPTION_RE.test(text)) return false;
  return FRONTAL_HURT_RE.test(params.narrative || '');
}

// ---------------------------------------------------------------------------
// 主角明显更弱（被压制）的判定：与上面「主角更强」的碾压/占优互为另一面。
// 对手境界依次取：本回合点名的人物志人物 → 进行中的危险事件 → 最近剧情里与眼前威胁连在一起的境界词。
// 保守处理：传闻、往事、阵法禁制、主角自己要突破的目标，都不算眼前的对手。
// ---------------------------------------------------------------------------

export type RealmGapBand = CombatBand | 'suppressed';

/** 本回合行动里的逃跑、遁走、脱身意图 */
export const ESCAPE_INTENT_RE =
  /逃|跑路|跑掉|溜走|开溜|撤退|退走|退避|遁走|遁逃|遁离|远遁|遁去|甩开|甩脱|脱身|逃离|逃脱|逃走|逃遁|走为上|离开此地/;

/** 本回合行动里主动冲着强敌或险地去的意图（夺宝、硬闯、强攻、突破等） */
const CONFRONT_INTENT_RE =
  /夺|抢|偷|盗|闯|潜入|潜伏|强取|强攻|硬拼|硬闯|硬抗|吞噬|搅乱|破坏|毁掉|袭|杀|战|斗|挑战|迎|截|伏击|阻止|阻拦|突破|冲击|出手|动手/;

export function looksLikeEscapeAction(actionText: string): boolean {
  return ESCAPE_INTENT_RE.test(typeof actionText === 'string' ? actionText : '');
}

/** 需要比较双方强弱的局面：交锋、逃跑，或主动冲着对方去 */
export function looksLikeContestedAction(actionText: string): boolean {
  const t = typeof actionText === 'string' ? actionText : '';
  return looksLikeCombatAction(t) || ESCAPE_INTENT_RE.test(t) || CONFRONT_INTENT_RE.test(t);
}

function majorRealmOf(idx: number): number {
  if (idx <= 0) return 0;
  if (idx <= 7) return 1;
  if (idx <= 19) return 2;
  if (idx <= 29) return 3;
  return 4;
}

/** 对手是否明显强于主角：高出至少 2 阶，或跨到更高的大境界 */
export function isClearlyStronger(heroIdx: number, enemyIdx: number): boolean {
  if (heroIdx < 0 || enemyIdx < 0) return false;
  if (enemyIdx - heroIdx >= 2) return true;
  return enemyIdx > heroIdx && majorRealmOf(enemyIdx) > majorRealmOf(heroIdx);
}

const REALM_WORD_RE =
  /羽化(?:境|级)?(?:[一二三四五六七八九十]+重)?|仙人境|(?:通灵)?[一二三四五六七八九十]+重(?:（[^）]{1,4}）)?|(?:法相|金丹|金身|灵台|神通|神识|凝神|知命|信命|改命)境/g;

/** 境界词后面紧跟这些字，说明是阵法、禁制之类，不是对手本人 */
const FORMATION_AFTER_RE = /^[的之]?\s*(?:禁制|阵法|大阵|阵纹|光幕|封印|法阵|护阵|结界|阵眼|禁阵|残阵|剑阵|杀阵|困阵|迷阵|符阵)/;
/** 境界词前面是这些说法，说明是传闻、往事或别处的事 */
const RUMOR_OR_PAST_BEFORE_RE =
  /(?:传闻|据说|听说|传说|传言|曾|当年|昔日|从前|早年|古籍|记载|故事|上古|远古)[^。！？；\n]{0,14}$/;
/** 境界词前面是这些说法，说明是主角自己要突破或达到的目标 */
/** 境界词附近是远处、偶尔感应到的气息，不是正在对上的对手 */
const DISTANT_NEAR_RE = /偶尔|远处|远方|遥远|天边|更高处|一闪而逝|隐约|隐晦/;
const GOAL_BEFORE_RE =
  /(?:突破|冲击|叩关|迈入|踏入|跨入|晋升|晋入|进阶|达到|摸到|冲击到|冲上|破入|升到|修到|修至|成就|冲击至|直指|窥探|觊觎)[^。！？；\n]{0,6}$/;
/** 境界词前后出现这些，才算眼前的威胁 */
const THREAT_NEAR_RE =
  /神念|威压|气息|巨头|强者|老怪|高手|大能|追杀|追兵|追捕|搜捕|追缉|追来|追至|封锁|锁定|来袭|袭来|杀来|扑来|压来|降临|出手|敌人|对手|强敌|掌教|老祖|妖皇|横扫|笼罩|逼近|围堵|堵截/;
/** 境界词附近说的是主角自己，不算对手 */
const SELF_NEAR_RE = /你|主角|自身|自己|本座/;

export interface RealmMention {
  text: string;
  idx: number;
  accepted: boolean;
  why: string;
}

/** 从一段文字里找出「眼前威胁」的境界；传闻、往事、阵法、突破目标会被排除 */
export function findThreatRealmMentions(text: string, heroIdx: number): RealmMention[] {
  const src = typeof text === 'string' ? text : '';
  const out: RealmMention[] = [];
  if (!src) return out;
  for (const m of src.matchAll(REALM_WORD_RE)) {
    const word = m[0];
    const at = m.index ?? 0;
    const before = src.slice(Math.max(0, at - 18), at);
    const after = src.slice(at + word.length, at + word.length + 8);
    const near = src.slice(Math.max(0, at - 18), at + word.length + 18);
    const idx = locateRealmOnLadder(word.replace(/级$/, '境'));
    const push = (accepted: boolean, why: string) => out.push({ text: word, idx, accepted, why });
    if (idx < 0) {
      push(false, '认不出境界');
      continue;
    }
    if (FORMATION_AFTER_RE.test(after)) {
      push(false, '阵法禁制');
      continue;
    }
    if (RUMOR_OR_PAST_BEFORE_RE.test(before)) {
      push(false, '传闻或往事');
      continue;
    }
    if (GOAL_BEFORE_RE.test(before)) {
      push(false, '突破目标');
      continue;
    }
    if (idx <= heroIdx) {
      push(false, '不高于主角');
      continue;
    }
    if (SELF_NEAR_RE.test(near) && !THREAT_NEAR_RE.test(near)) {
      push(false, '说的是主角自己');
      continue;
    }
    if (DISTANT_NEAR_RE.test(near) && !/锁定|追杀|搜捕|追捕|追来|封锁整|正在封锁/.test(near)) {
      push(false, '远处或偶尔感应到的气息');
      continue;
    }
    if (!THREAT_NEAR_RE.test(near)) {
      push(false, '没有眼前威胁的说法');
      continue;
    }
    push(true, '眼前威胁');
  }
  return out;
}

export interface PressureAssessment {
  suppressed: boolean;
  heroIdx: number;
  enemyIdx: number;
  enemySource: 'npc' | 'event' | 'story' | 'none';
  enemyLabel: string;
  contested: boolean;
  escape: boolean;
}

function isActiveDangerForLife(e: WorldEvent | null | undefined, life: number): e is WorldEvent {
  if (!e || e.status !== 'active') return false;
  if ((e.lifeNumber ?? life) !== life) return false;
  return e.category === 'danger' || e.risk === '高险';
}

/**
 * 判断本回合主角是否明显弱于眼前的对手或追兵。
 * 只在交锋、逃跑或主动冲着对方去的回合判断；认不出对手时不算被压制。
 */
export function assessPressure(params: {
  actionText: string;
  recentContext?: string;
  state: CharacterState;
  npcs?: NpcProfile[] | null;
  activeEvents?: WorldEvent[] | null;
}): PressureAssessment {
  const actionText = params.actionText || '';
  const state = params.state;
  const heroIdx = locateRealmOnLadder(state?.realm || '');
  const escape = looksLikeEscapeAction(actionText);
  const contested = looksLikeContestedAction(actionText);
  const none: PressureAssessment = {
    suppressed: false,
    heroIdx,
    enemyIdx: -1,
    enemySource: 'none',
    enemyLabel: '',
    contested,
    escape,
  };
  if (!contested || heroIdx < 0) return none;
  const life = state?.lifeNumber ?? 1;
  const npcs = Array.isArray(params.npcs) ? params.npcs : [];

  // 1. 本回合行动点名的人物志人物：以其中最高者为对手；他们不强于主角时，不再往后找
  // 只在交锋或逃跑时，才把点名的人物当作对手；复命、呈报这类事里点到的长辈不算对手
  const askingOthers = /呈报|复命|禀报|禀告|求助|求援|求见|借.{0,8}之手|请.{0,6}出手|搬救兵/;
  const named =
    (looksLikeCombatAction(actionText) || escape) && !askingOthers.test(actionText)
      ? matchMentionedLivingNpcs(actionText, npcs)
      : [];
  if (named.length) {
    const idxs = named.map(npcRealmIndex);
    if (idxs.every((i) => i >= 0)) {
      let best = 0;
      idxs.forEach((v, i) => {
        if (v > idxs[best]) best = i;
      });
      const enemyIdx = idxs[best];
      return {
        ...none,
        suppressed: isClearlyStronger(heroIdx, enemyIdx),
        enemyIdx,
        enemySource: 'npc',
        enemyLabel: named[best].name + '（' + named[best].realm + '）',
      };
    }
  }

  // 2. 进行中的危险事件
  let eventBest = -1;
  let eventLabel = '';
  for (const e of Array.isArray(params.activeEvents) ? params.activeEvents : []) {
    if (!isActiveDangerForLife(e, life)) continue;
    if (e.category === 'rumor') continue;
    const text = (e.title || '') + '。' + (e.summary || '');
    for (const hit of findThreatRealmMentions(text, heroIdx)) {
      if (hit.accepted && hit.idx > eventBest) {
        eventBest = hit.idx;
        eventLabel = e.title + '：' + hit.text;
      }
    }
  }
  if (eventBest >= 0) {
    return {
      ...none,
      suppressed: isClearlyStronger(heroIdx, eventBest),
      enemyIdx: eventBest,
      enemySource: 'event',
      enemyLabel: eventLabel,
    };
  }

  // 3. 最近剧情里与眼前威胁连在一起的境界词
  let storyBest = -1;
  let storyLabel = '';
  for (const hit of findThreatRealmMentions(params.recentContext || '', heroIdx)) {
    if (hit.accepted && hit.idx > storyBest) {
      storyBest = hit.idx;
      storyLabel = hit.text;
    }
  }
  if (storyBest >= 0) {
    return {
      ...none,
      suppressed: isClearlyStronger(heroIdx, storyBest),
      enemyIdx: storyBest,
      enemySource: 'story',
      enemyLabel: storyLabel,
    };
  }
  return none;
}
