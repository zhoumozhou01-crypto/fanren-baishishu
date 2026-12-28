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
