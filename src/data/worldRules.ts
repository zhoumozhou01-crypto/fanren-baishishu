import type { BackgroundQuality, RatingGrade } from '../types/game';

export interface ShopTier {
  name: string;
  cost: number;
  desc: string;
  baseMaxAge?: number;
}

export const APTITUDE_TIERS: ShopTier[] = [
  { name: '凡品下', cost: 0, desc: '驳杂伪灵根，引气极缓，步履维艰。' },
  { name: '凡品中', cost: 20, desc: '寻常凡俗根骨，勤修苦练尚可窥门径。' },
  { name: '凡品上', cost: 40, desc: '凡胎中之佼佼者，习武炼气皆胜常人。' },
  { name: '灵品下', cost: 80, desc: '初具灵根气象，宗门外门可纳之资。' },
  { name: '灵品中', cost: 120, desc: '灵气亲和稳健，结丹之途渐有盼头。' },
  { name: '灵品上', cost: 180, desc: '上佳灵根，寻常仙宗内门争相延揽。' },
  { name: '玄品', cost: 280, desc: '玄妙真灵之资，吐纳灵气如长鲸吸水。' },
  { name: '地品', cost: 450, desc: '地灵根骨，一州百年难遇之翘楚。' },
  { name: '天品', cost: 700, desc: '天灵根气象，破境如破竹，直指羽化。' },
  { name: '仙品', cost: 1200, desc: '万古罕见仙姿，天地灵机自发朝拜。' },
];

export const COMPREHENSION_TIERS: ShopTier[] = [
  { name: '平庸', cost: 0, desc: '参悟功法滞涩，须以水磨工夫硬熬。' },
  { name: '尚可', cost: 20, desc: '中人之资，得名师指点可融会贯通。' },
  { name: '聪慧', cost: 50, desc: '触类旁通，修习百艺与秘术事半功倍。' },
  { name: '卓绝', cost: 100, desc: '目光如炬，残卷古碑亦能推演补全。' },
  { name: '妖孽', cost: 200, desc: '一念顿悟，斗法临阵皆可自创杀招。' },
  { name: '通玄', cost: 400, desc: '洞悉大道纹理，万法一理尽入彀中。' },
  { name: '悟道圣心', cost: 800, desc: '天生近道之心，心魔难侵，羽化可期。' },
];

export const BLOODLINE_TIERS: ShopTier[] = [
  { name: '凡胎', cost: 0, baseMaxAge: 80, desc: '肉体凡胎，基础寿元 80 载。' },
  { name: '精壮武骨', cost: 25, baseMaxAge: 95, desc: '气血充盈筋骨韧，基础寿元 95 载。' },
  { name: '先天灵体雏形', cost: 70, baseMaxAge: 115, desc: '经脉初生灵韵，基础寿元 115 载。' },
  { name: '纯粹灵体', cost: 160, baseMaxAge: 140, desc: '百脉通透少生沉疴，基础寿元 140 载。' },
  { name: '荒古宝体', cost: 320, baseMaxAge: 180, desc: '体魄堪比灵宝，基础寿元 180 载。' },
  { name: '准仙血脉', cost: 650, baseMaxAge: 250, desc: '血含仙韵延年益寿，基础寿元 250 载。' },
  { name: '不朽仙躯', cost: 1200, baseMaxAge: 400, desc: '万劫难磨之躯，凡境亦有 400 载寿元。' },
];

export interface DestinyTrait {
  id: string;
  name: string;
  cost: number;
  desc: string;
}

export const MAX_DESTINY_TRAITS = 5;

export const DESTINY_TRAITS: DestinyTrait[] = [
  { id: 'cangfeng', name: '藏锋敛息', cost: 60, desc: '隐匿修为与杀机，高一两重修士亦难看穿底细。' },
  { id: 'baidu', name: '百毒微侵', cost: 80, desc: '对奇毒瘴气抗性大增，服丹残留丹毒显著减轻。' },
  { id: 'caomu', name: '草木灵眸', cost: 90, desc: '一眼辨识灵药年份与药性，采药炼丹成功率倍增。' },
  { id: 'qiling', name: '器灵亲和', cost: 120, desc: '易得古宝器灵认可，跨世羁绊器灵更易苏醒追随。' },
  { id: 'baiyi', name: '百艺神工', cost: 150, desc: '丹器阵符等修仙百艺精进极快，易成宗师手笔。' },
  { id: 'daoxin', name: '道心如磐', cost: 180, desc: '心志坚如磐石，结丹死关与心魔大劫抗性极强。' },
  { id: 'niming', name: '逆命一搏', cost: 220, desc: '绝境死战时可燃烧潜能爆发，一线生机化险为夷。' },
  { id: 'wuxing', name: '先天五行亲和', cost: 300, desc: '金木水火土五行灵气无碍运转，兼修诸法无冲突。' },
];

export interface SingleLifeOption {
  id: string;
  name: string;
  cost: number;
  desc: string;
  groupId?: 'region_bias' | 'imprint_art';
  tierLabel?: string;
}

export interface SingleLifeTierGroup {
  id: 'region_bias' | 'imprint_art';
  name: string;
  desc: string;
  tiers: SingleLifeOption[];
}

export const SINGLE_LIFE_TOGGLES: SingleLifeOption[] = [
  {
    id: 'relic_sense',
    name: '残物感应',
    cost: 25,
    desc: '对前世遗落在某处的随身核心法宝或藏宝洞府保留模糊的方位牵引。',
  },
  {
    id: 'heaven_veil',
    name: '天机遮蔽',
    cost: 40,
    desc: '令新一世命格蒙尘，极大降低高阶大能或宿敌通过因果卜算追查到主角转世身的概率。',
  },
  {
    id: 'spirit_guard',
    name: '随书渡灵',
    cost: 50,
    desc: '动用百世书伟力护持一名已深度认主的器灵或微弱残魂随己转生，免其流落外界。',
  },
];

export const SINGLE_LIFE_TIER_GROUPS: SingleLifeTierGroup[] = [
  {
    id: 'region_bias',
    name: '转生定向微调',
    desc: '指定下一世的大致投生方向（三档单选，可再次点击取消；仅决定起点环境，家族内斗等自然波折仍按现实逻辑发生）。',
    tiers: [
      {
        id: 'region_bias_prefecture',
        groupId: 'region_bias',
        tierLabel: '特定州府地域',
        name: '转生定向微调·特定州府地域',
        cost: 20,
        desc: '投生于指定州府地域（如青州、北疆、中州边陲或坊市附近）。',
      },
      {
        id: 'region_bias_family',
        groupId: 'region_bias',
        tierLabel: '书香/商贾/武林世家',
        name: '转生定向微调·书香/商贾/武林世家',
        cost: 35,
        desc: '降生于凡俗书香门第、富商大贾或地方武林世家。',
      },
      {
        id: 'region_bias_sect',
        groupId: 'region_bias',
        tierLabel: '修仙小族/边关将门/大宗山脚',
        name: '转生定向微调·修仙小族/边关将门/大宗山脚',
        cost: 60,
        desc: '起点直抵修仙小族、北疆边关将门或中州大宗山脚。',
      },
    ],
  },
  {
    id: 'imprint_art',
    name: '功法/技艺深度刻印',
    desc: '将前世精研的一门核心功法或百艺感悟深度烙印神魂，新一世重修速度倍增（按品阶四档单选，可取消）。',
    tiers: [
      {
        id: 'imprint_art_mortal',
        groupId: 'imprint_art',
        tierLabel: '凡阶 / 一至三品',
        name: '功法/技艺深度刻印·凡阶/一至三品',
        cost: 30,
        desc: '刻印凡阶武学或一至三品修仙百艺感悟。',
      },
      {
        id: 'imprint_art_xuan',
        groupId: 'imprint_art',
        tierLabel: '黄玄阶 / 四至六品',
        name: '功法/技艺深度刻印·黄玄阶/四至六品',
        cost: 50,
        desc: '刻印黄阶、玄阶功法或四至六品修仙百艺感悟。',
      },
      {
        id: 'imprint_art_earth',
        groupId: 'imprint_art',
        tierLabel: '地阶 / 七品',
        name: '功法/技艺深度刻印·地阶/七品',
        cost: 80,
        desc: '刻印地阶功法或七品宗师百艺感悟。',
      },
      {
        id: 'imprint_art_heaven',
        groupId: 'imprint_art',
        tierLabel: '天阶及以上',
        name: '功法/技艺深度刻印·天阶及以上',
        cost: 100,
        desc: '刻印天阶及以上无上功法或绝世百艺真意。',
      },
    ],
  },
];

export const SINGLE_LIFE_OPTIONS: SingleLifeOption[] = [
  ...SINGLE_LIFE_TOGGLES,
  ...SINGLE_LIFE_TIER_GROUPS.flatMap((g) => g.tiers),
];

const LEGACY_SINGLE_LIFE_LABELS: Record<string, SingleLifeOption> = {
  imprint_art: {
    id: 'imprint_art',
    name: '功法/技艺深度刻印（旧档）',
    cost: 50,
    desc: '令前世一门核心功法或百艺记忆无比清晰，重修一日千里。',
  },
  region_bias: {
    id: 'region_bias',
    name: '转生定向微调（旧档）',
    cost: 30,
    desc: '微调来世降生地域倾向。',
  },
};

export function getSingleLifeOptionMeta(id: string): SingleLifeOption | undefined {
  return SINGLE_LIFE_OPTIONS.find((o) => o.id === id) ?? LEGACY_SINGLE_LIFE_LABELS[id];
}

export interface RealmGroup {
  stage: string;
  lifespanNote: string;
  realms: string[];
}

export const REALM_GROUPS: RealmGroup[] = [
  {
    stage: '凡俗与武者境',
    lifespanNote: '寿 80~100',
    realms: [
      '凡人',
      '武者·三流',
      '武者·二流',
      '武者·一流',
      '武者·小后天',
      '武者·大后天',
      '武者·小先天',
      '武者·大先天',
    ],
  },
  {
    stage: '通灵境（十重）',
    lifespanNote: '寿 150~1200+',
    realms: [
      '通灵一重·入门',
      '通灵二重·初窥',
      '通灵三重·凝神',
      '通灵四重·神识',
      '通灵五重·神通',
      '通灵六重·灵台',
      '通灵七重·金丹',
      '通灵八重·金身',
      '通灵九重·法相',
      '通灵十重·知命',
      '通灵十重·信命',
      '通灵十重·改命',
    ],
  },
  {
    stage: '羽化境（十重）',
    lifespanNote: '寿 3000~10000+',
    realms: [
      '羽化一重·无疆',
      '羽化二重·神力',
      '羽化三重·无漏金身',
      '羽化四重·精神领域',
      '羽化五重·精神世界',
      '羽化六重·心魔大劫',
      '羽化七重',
      '羽化八重',
      '羽化九重',
      '羽化十重·飞升境',
    ],
  },
  {
    stage: '仙人境',
    lifespanNote: '超脱大道',
    realms: ['仙人境'],
  },
];

export const ALL_REALMS: string[] = REALM_GROUPS.flatMap((g) => g.realms);

export const RATING_META: Record<
  RatingGrade,
  { subtitle: string; color: string }
> = {
  凡庸: { subtitle: '草木一秋，尘归尘土', color: '#8f8373' },
  坚韧: { subtitle: '百折不挠，砥砺前行', color: '#6b9d82' },
  惊鸿: { subtitle: '寒芒乍现，名动一方', color: '#5d8fb8' },
  逆命: { subtitle: '以凡撼天，破局改命', color: '#cfa85f' },
  传世: { subtitle: '功绩煌煌，载入史册', color: '#d46a3a' },
  绝巅: { subtitle: '横压当世，万古留名', color: '#c4362c' },
};

export function getRealmBaseMaxAge(realm: string, bloodlineIndex: number): number {
  const bloodBase = BLOODLINE_TIERS[bloodlineIndex]?.baseMaxAge ?? 80;
  if (realm.includes('仙人')) return 99999;
  if (realm.includes('羽化')) return Math.max(bloodBase, 3000);
  if (realm.includes('十重') || realm.includes('改命') || realm.includes('信命') || realm.includes('知命')) return Math.max(bloodBase, 1200);
  if (realm.includes('九重') || realm.includes('法相')) return Math.max(bloodBase, 1050);
  if (realm.includes('八重') || realm.includes('金身')) return Math.max(bloodBase, 850);
  if (realm.includes('七重') || realm.includes('金丹')) return Math.max(bloodBase, 650);
  if (realm.includes('六重') || realm.includes('灵台')) return Math.max(bloodBase, 450);
  if (realm.includes('五重') || realm.includes('四重')) return Math.max(bloodBase, 260);
  if (realm.includes('通灵')) return Math.max(bloodBase, 150);
  if (realm.includes('先天')) return Math.max(bloodBase, 100);
  if (realm.includes('后天')) return Math.max(bloodBase, 92);
  if (realm.includes('武者')) return Math.max(bloodBase, 85);
  return bloodBase;
}

/**
 * 背景卡寿元兜底：按世界书境界寿元体系返回该境界的寿元上限区间 [下限, 上限]。
 * 凡人 80；武者（三流~一流）80~85；后天 92；先天 100；通灵一重 150；二重 180；三重 220；
 * 四重 270；五重 340；灵台 450；金丹 650；金身 850；法相 1050；逆天三境 1200；羽化 3000+。
 */
export function getRealmLifespanBounds(realm: string): { min: number; max: number } {
  const r = realm || '';
  if (r.includes('仙人')) return { min: 3000, max: 99999 };
  if (r.includes('羽化')) return { min: 3000, max: 10000 };
  if (r.includes('十重') || r.includes('逆天') || r.includes('知命') || r.includes('信命') || r.includes('改命')) return { min: 1200, max: 3000 };
  if (r.includes('九重') || r.includes('法相')) return { min: 1050, max: 1200 };
  if (r.includes('八重') || r.includes('金身')) return { min: 850, max: 1050 };
  if (r.includes('七重') || r.includes('金丹')) return { min: 650, max: 850 };
  if (r.includes('六重') || r.includes('灵台')) return { min: 450, max: 650 };
  if (r.includes('五重') || r.includes('神通')) return { min: 340, max: 450 };
  if (r.includes('四重') || r.includes('神识')) return { min: 270, max: 340 };
  if (r.includes('三重') || r.includes('凝神')) return { min: 220, max: 270 };
  if (r.includes('二重') || r.includes('初窥')) return { min: 180, max: 220 };
  if (r.includes('通灵')) return { min: 150, max: 155 };
  if (r.includes('先天')) return { min: 95, max: 100 };
  if (r.includes('后天')) return { min: 88, max: 95 };
  if (r.includes('武者')) return { min: 80, max: 90 };
  return { min: 80, max: 85 };
}

/** 钳制 AI 背景卡的寿元上限与初始年龄，避免越界数值。 */
export function clampCardLifespan(
  realm: string,
  initialAge: number,
  initialMaxAge: number
): { initialAge: number; initialMaxAge: number } {
  const { min, max } = getRealmLifespanBounds(realm);
  let maxAge = Number.isFinite(initialMaxAge) ? Math.round(initialMaxAge) : min;
  maxAge = Math.min(max, Math.max(min, maxAge));
  let age = Number.isFinite(initialAge) ? Math.round(initialAge) : 16;
  age = Math.max(10, age);
  if (age >= maxAge) age = Math.max(10, maxAge - 1);
  return { initialAge: age, initialMaxAge: maxAge };
}

/**
 * 统一「境界 → 背景卡品质」硬映射：
 * - 普通：凡人、武者·三流/三流武者、武者·二流/二流武者
 * - 精良：武者·一流/一流武者、小后天、大后天、小先天、大先天
 * - 稀有：通灵一重·入门（含所有通灵一重开局）
 * - 传世：通灵二重·初窥 及以上更高修仙境界（如通灵二重、通灵三重、灵台等）
 */
export function deriveQualityByRealm(realm: string): BackgroundQuality {
  const r = (realm || '').trim();
  if (
    /仙人|羽化|逆天|知命|信命|改命|法相|金身|金丹|灵台|神通|神识|凝神|初窥|十重|九重|八重|七重|六重|五重|四重|三重|二重/.test(
      r
    )
  ) {
    return '传世';
  }
  if (r.includes('通灵')) {
    return '稀有';
  }
  if (/一流|小后天|大后天|后天|小先天|大先天|先天/.test(r)) {
    return '精良';
  }
  return '普通';
}
