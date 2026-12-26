import { ACHIEVEMENTS, type AchievementDef } from '../data/achievements';
import type { SaveSlot } from '../types/game';
import { resolveWorldYear } from './chronicle';

const ACHIEVEMENTS_STORAGE_KEY = 'fanren_baishishu_achievements_v1';

export interface UnlockedAchievementRecord {
  unlockedAt: number;
  lifeNumber?: number;
  worldYear?: number;
}

export interface AchievementStore {
  unlocked: Record<string, UnlockedAchievementRecord>;
}

export function loadAchievementStore(): AchievementStore {
  try {
    const raw = localStorage.getItem(ACHIEVEMENTS_STORAGE_KEY);
    if (!raw) return { unlocked: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.unlocked || typeof parsed.unlocked !== 'object') {
      return { unlocked: {} };
    }
    return { unlocked: parsed.unlocked as Record<string, UnlockedAchievementRecord> };
  } catch {
    return { unlocked: {} };
  }
}

export function saveAchievementStore(store: AchievementStore): void {
  try {
    localStorage.setItem(ACHIEVEMENTS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

export function countUnlockedAchievements(store?: AchievementStore): number {
  const s = store ?? loadAchievementStore();
  return ACHIEVEMENTS.filter((a) => Boolean(s.unlocked[a.id])).length;
}

/** 将中文数字简单转换为整数（支持 百/十/千/零~九） */
function parseSimpleChineseNumber(str: string): number {
  const trimmed = str.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const map: Record<string, number> = {
    零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
  };
  let total = 0;
  let num = 0;
  for (const ch of trimmed) {
    if (ch in map) {
      num = map[ch];
    } else if (ch === '十') {
      total += (num || 1) * 10;
      num = 0;
    } else if (ch === '百') {
      total += (num || 1) * 100;
      num = 0;
    } else if (ch === '千') {
      total += (num || 1) * 1000;
      num = 0;
    } else if (ch === '万') {
      total = (total + num) * 10000;
      num = 0;
    }
  }
  return total + num;
}

/** 从财物文本中估算折合下品灵石数 */
export function estimateSpiritStones(wealth: string): number {
  const s = String(wealth || '');
  if (!s) return 0;
  let total = 0;

  const parseUnitMatches = (re: RegExp, multiplier: number) => {
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) {
      const n = parseSimpleChineseNumber(m[1] || m[2] || '0');
      if (Number.isFinite(n) && n > 0) {
        total += n * multiplier;
      }
    }
  };

  parseUnitMatches(/([0-9零一二两三四五六七八九十百千万]+)\s*枚?\s*上品灵石|上品灵石\s*[×xX＊*:：]?\s*([0-9零一二两三四五六七八九十百千万]+)/g, 10000);
  parseUnitMatches(/([0-9零一二两三四五六七八九十百千万]+)\s*枚?\s*中品灵石|中品灵石\s*[×xX＊*:：]?\s*([0-9零一二两三四五六七八九十百千万]+)/g, 100);
  parseUnitMatches(/([0-9零一二两三四五六七八九十百千万]+)\s*枚?\s*下品灵石|下品灵石\s*[×xX＊*:：]?\s*([0-9零一二两三四五六七八九十百千万]+)/g, 1);

  if (total === 0) {
    parseUnitMatches(/([0-9零一二两三四五六七八九十百千万]+)\s*(?:块|枚)?\s*灵石|灵石\s*[×xX＊*:：]?\s*([0-9零一二两三四五六七八九十百千万]+)/g, 1);
  }
  return total;
}

function getRealmRank(realm: string): number {
  const r = String(realm || '');
  if (/仙人|飞升/.test(r)) return 100;
  if (/羽化/.test(r)) return 80;
  if (/通灵十重/.test(r)) return 70;
  if (/通灵九重|法相/.test(r)) return 65;
  if (/通灵八重|金身/.test(r)) return 60;
  if (/通灵七重|金丹/.test(r)) return 55;
  if (/通灵六重|灵台/.test(r)) return 50;
  if (/通灵五重|神通/.test(r)) return 45;
  if (/通灵四重|神识/.test(r)) return 40;
  if (/通灵三重|凝神/.test(r)) return 35;
  if (/通灵二重|初窥/.test(r)) return 32;
  if (/通灵/.test(r)) return 30;
  if (/大先天/.test(r)) return 22;
  if (/小先天|先天/.test(r)) return 20;
  if (/后天/.test(r)) return 15;
  if (/武者·一流/.test(r)) return 12;
  if (/武者·二流/.test(r)) return 11;
  if (/武者/.test(r)) return 10;
  return 0;
}

export interface EvaluateAchievementsParams {
  save: SaveSlot;
  portraitCount?: number;
  store?: AchievementStore;
}

export interface EvaluateAchievementsResult {
  newlyUnlocked: AchievementDef[];
  rewardPoints: number;
  nextClaimedIds: string[];
  nextStore: AchievementStore;
}

/** 纯规则检测当前存档满足哪些成就（不消耗任何 API） */
export function evaluateAchievements({
  save,
  portraitCount = 0,
  store,
}: EvaluateAchievementsParams): EvaluateAchievementsResult {
  const currentStore: AchievementStore = store
    ? { unlocked: { ...store.unlocked } }
    : loadAchievementStore();
  const claimedSet = new Set(save.claimedAchievementIds ?? []);
  const s = save.state;
  const worldYear = resolveWorldYear(save);
  const rank = getRealmRank(s.realm);
  const pastLives = save.pastLives ?? [];
  const npcs = save.npcs ?? [];
  const cause = save.pendingSettlement?.causeOfDeath ?? '';
  const hasHighRating = pastLives.some((p) =>
    ['惊鸿', '逆命', '传世', '绝巅'].includes(p.rating)
  ) || (save.pendingSettlement && ['惊鸿', '逆命', '传世', '绝巅'].includes(save.pendingSettlement.rating));
  const mortalEnded =
    pastLives.some((p) => getRealmRank(p.finalRealm) < 30) ||
    (Boolean(save.pendingSettlement) && rank < 30);

  const checks: Record<string, boolean> = {
    realm_martial: rank >= 10,
    realm_innate: rank >= 20,
    realm_tongling: rank >= 30,
    realm_spirit_platform: rank >= 50,
    realm_jindan: rank >= 55,
    realm_feather: rank >= 80 || Boolean(save.endReason === 'ascended'),

    life_mortal_end: mortalEnded,
    life_second: s.lifeNumber >= 2,
    life_fifth: s.lifeNumber >= 5,
    life_tenth: s.lifeNumber >= 10,
    life_trait_collector: s.heritage.traits.length >= 2,
    life_long_lived: s.age >= 100 || pastLives.some((p) => p.finalAge >= 100),

    craft_alchemy: s.skills.some((sk) => /(炼丹|丹术|丹道|丹经|丹方)/.test(sk.name) || (sk.category === '百艺' && /丹/.test(sk.name))),
    craft_talisman: s.skills.some(
      (sk) =>
        sk.category === '百艺' ||
        /(制符|画符|符术|符道|阵法|阵图|炼器|采药|御兽|鉴宝|医术|毒术)/.test(sk.name)
    ),
    wealth_hundred_stones: estimateSpiritStones(s.wealth) >= 100,
    npc_friends: npcs.filter((n) => n.affinity >= 60).length >= 2,
    karma_resolved: s.karma.some((k) => Boolean(k.resolved)),
    npc_portrait: portraitCount > 0 || npcs.some((n) => Boolean(n.imageKey)),

    hidden_nemesis: npcs.some((n) => n.affinity <= -60),
    hidden_one_slap:
      Boolean(save.pendingSettlement) &&
      (s.age <= 18 || /拍死|秒杀|瞬杀|碾死|一击|掌毙|随手/.test(cause)),
    hidden_toxicity: s.pillToxicity >= 60,
    hidden_hoarder: s.skills.length >= 10,
    hidden_high_rating: Boolean(hasHighRating),
    hidden_century_shift: worldYear >= 501,
  };

  const newlyUnlocked: AchievementDef[] = [];
  let rewardPoints = 0;

  for (const def of ACHIEVEMENTS) {
    if (!checks[def.id]) continue;
    if (!currentStore.unlocked[def.id]) {
      currentStore.unlocked[def.id] = {
        unlockedAt: Date.now(),
        lifeNumber: s.lifeNumber,
        worldYear,
      };
      newlyUnlocked.push(def);
      if (!claimedSet.has(def.id)) {
        claimedSet.add(def.id);
        rewardPoints += def.rewardPoints;
      }
    }
  }

  return {
    newlyUnlocked,
    rewardPoints,
    nextClaimedIds: Array.from(claimedSet),
    nextStore: currentStore,
  };
}

/** 当前存档中「已解锁但尚未领取点数」的成就（成就解锁记录是全局的，领取记录按存档保存） */
export function listUnclaimedAchievements(save: Pick<SaveSlot, 'claimedAchievementIds'>, store?: AchievementStore): AchievementDef[] {
  const s = store ?? loadAchievementStore();
  const claimed = new Set(save.claimedAchievementIds ?? []);
  return ACHIEVEMENTS.filter((a) => Boolean(s.unlocked[a.id]) && !claimed.has(a.id));
}

/** 一键补发已解锁但未领取的成就点数；每项在同一存档只发一次 */
export function claimUnlockedAchievementRewards(
  save: SaveSlot,
  store?: AchievementStore
): { save: SaveSlot; points: number; claimedIds: string[] } {
  const pending = listUnclaimedAchievements(save, store);
  if (pending.length === 0) return { save, points: 0, claimedIds: [] };
  const points = pending.reduce((sum, a) => sum + (Number.isFinite(a.rewardPoints) ? a.rewardPoints : 0), 0);
  const claimedIds = pending.map((a) => a.id);
  return {
    save: {
      ...save,
      state: {
        ...save.state,
        heritage: {
          ...save.state.heritage,
          points: save.state.heritage.points + points,
        },
      },
      claimedAchievementIds: [...(save.claimedAchievementIds ?? []), ...claimedIds],
      updatedAt: Date.now(),
    },
    points,
    claimedIds,
  };
}
