import type { BackgroundQuality, CharacterRace, IdentityInfo, RatingGrade } from '../types/game';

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

export const MAX_DESTINY_TRAITS = 6;

export const DESTINY_TRAITS: DestinyTrait[] = [
  { id: 'cangfeng', name: '藏锋敛息', cost: 60, desc: '隐匿修为与杀机，高一两重修士亦难看穿底细。' },
  { id: 'baidu', name: '百毒微侵', cost: 80, desc: '对奇毒瘴气抗性大增，服丹残留丹毒显著减轻。' },
  { id: 'caomu', name: '草木灵眸', cost: 90, desc: '一眼辨识灵药年份与药性，采药炼丹成功率倍增。' },
  { id: 'qiling', name: '器灵亲和', cost: 120, desc: '易得古宝器灵认可，跨世羁绊器灵更易苏醒追随。' },
  { id: 'baiyi', name: '百艺神工', cost: 150, desc: '丹器阵符等修仙百艺精进极快，易成宗师手笔。' },
  { id: 'daoxin', name: '道心如磐', cost: 180, desc: '心志坚如磐石，结丹死关与心魔大劫抗性极强。' },
  { id: 'niming', name: '逆命一搏', cost: 220, desc: '绝境死战时可燃烧潜能爆发，一线生机化险为夷。' },
  { id: 'wuxing', name: '先天五行亲和', cost: 300, desc: '金木水火土五行灵气无碍运转，兼修诸法无冲突。' },
  { id: 'jueshi', name: '绝世容颜', cost: 90, desc: '容貌气质出众，初见路人与宗门修士更易心生好感，但也容易招致觊觎与是非。' },
  { id: 'jucai', name: '商贾奇才', cost: 110, desc: '眼光毒辣擅辨真伪与行情，坊市捡漏、交易议价与经营产业收益显著提升。' },
  { id: 'fuyuan', name: '福缘深厚', cost: 240, desc: '冥冥中常遇隐秘线索与漏网机缘，探险逢凶化吉的概率提升。' },
  { id: 'zhanhun', name: '天生战骨', cost: 260, desc: '斗法直觉敏锐、越战越勇，临阵破绽捕捉与同阶搏杀占尽先机。' },
];

export interface SingleLifeOption {
  id: string;
  name: string;
  cost: number;
  desc: string;
  groupId?: 'region_bias' | 'imprint_art' | 'realm_inherit' | 'time_jump';
  tierLabel?: string;
}

export interface SingleLifeTierGroup {
  id: 'region_bias' | 'imprint_art' | 'realm_inherit' | 'time_jump';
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
    name: '转生身世与地域定向',
    desc: '指定下一世的投生地域与出身档次（六档单选，可再次点击取消；仅决定起点环境，家族内斗等自然波折仍按现实逻辑发生）。',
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
      {
        id: 'region_bias_cultivator_clan',
        groupId: 'region_bias',
        tierLabel: '灵台修仙世家嫡子 / 中等宗门内门子弟',
        name: '转生身世定制·灵台修仙世家嫡子/中等宗门内门子弟',
        cost: 110,
        desc: '生于修仙世家核心脉络或中等宗门内门，幼年即享丹药功法，但也卷入嫡庶之争与家族联姻。',
      },
      {
        id: 'region_bias_major_elder',
        groupId: 'region_bias',
        tierLabel: '一州大族少主 / 名门仙宗金丹长老之子或亲传',
        name: '转生身世定制·一州大族少主/名门仙宗金丹长老之子或亲传',
        cost: 200,
        desc: '起点直抵一州上层，坐拥丰厚灵石与护道人脉，同时面临宗门派系倾轧与强敌觊觎。',
      },
      {
        id: 'region_bias_supreme_heir',
        groupId: 'region_bias',
        tierLabel: '顶级仙宗圣子候补 / 皇室核心嫡脉 / 法相老祖血亲',
        name: '转生身世定制·顶级仙宗圣子候补/皇室核心嫡脉/法相老祖血亲',
        cost: 360,
        desc: '天下顶尖出身，生而立于云端，执掌大势与重宝，一举一动牵动九州格局。',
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
  {
    id: 'realm_inherit',
    name: '前世修为继承（百世书反哺）',
    desc: '以轮回点数请百世书暗中反哺，承接前世部分或全部修为底蕴，新一世起步便高于凡人（四档单选，可再次点击取消；起步境界按前世终局境界折算，绝不超过前世）。',
    tiers: [
      {
        id: 'realm_inherit_30',
        groupId: 'realm_inherit',
        tierLabel: '三成 · 保留约三成修为',
        name: '前世修为继承·保留约三成修为',
        cost: 45,
        desc: '承接前世部分筋骨底子或低阶修为，省去最苦的凡俗起步（如通灵五重→通灵一重·入门，金丹→通灵二重·初窥）。',
      },
      {
        id: 'realm_inherit_50',
        groupId: 'realm_inherit',
        tierLabel: '五成 · 保留约五成修为',
        name: '前世修为继承·保留约五成修为',
        cost: 100,
        desc: '承接前世半数修为底蕴（如通灵三重→通灵一重·入门，通灵五重→通灵二重·初窥，灵台→通灵三重·凝神，金丹→通灵三重·凝神）。',
      },
      {
        id: 'realm_inherit_70',
        groupId: 'realm_inherit',
        tierLabel: '七成 · 保留约七成修为',
        name: '前世修为继承·保留约七成修为',
        cost: 220,
        desc: '神魂深度反哺，保留大部分修为境界（如通灵三重→通灵二重·初窥，通灵五重→通灵四重·神识，灵台→通灵五重·神通，金丹→通灵五重·神通）。',
      },
      {
        id: 'realm_inherit_100',
        groupId: 'realm_inherit',
        tierLabel: '完整 · 完整继承前世修为',
        name: '前世修为继承·完整继承前世修为',
        cost: 450,
        desc: '耗费巨额轮回点数，新一世直接完整承接上一世终局修为境界（对应寿元与气血上限同步提升）。',
      },
    ],
  },
  {
    id: 'time_jump',
    name: '转生时间锚定',
    desc: '指定前世陨落与新一世降生之间相隔的岁月（两档单选，可再次点击取消；不选则照常随机跨越 30~80 年）。',
    tiers: [
      {
        id: 'time_jump_short',
        groupId: 'time_jump',
        tierLabel: '紧随其后 · 3~10 年后',
        name: '转生时间锚定·紧随其后（3~10 年后）',
        cost: 30,
        desc: '趁凡人故人犹在、仇家未远或前世遗产尚温，立即再入轮回。',
      },
      {
        id: 'time_jump_long',
        groupId: 'time_jump',
        tierLabel: '避世沧桑 · 150~300 年后',
        name: '转生时间锚定·避世沧桑（150~300 年后）',
        cost: 30,
        desc: '蛰伏漫长岁月，避开金丹/灵台大敌锋芒，坐看沧海桑田与灵药成珍。',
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

/** 高阶身世定制（110 / 200 / 360 点）的选项 ID */
export const HIGH_BIRTH_OPTION_IDS = [
  'region_bias_cultivator_clan',
  'region_bias_major_elder',
  'region_bias_supreme_heir',
] as const;

export function isRealmInheritOption(id: string): boolean {
  return /^realm_inherit_(30|50|70|100)$/.test(id);
}

/**
 * 修为阶梯（与本游戏实际使用的境界名一致，取自 REALM_GROUPS）：
 * 0 凡人 → 1~7 武者七阶 → 8~19 通灵一重至十重（知命/信命/改命）→ 20~29 羽化一重至十重 → 30 仙人境
 */
export const REALM_LADDER: string[] = [...ALL_REALMS];

/** 各阶梯对应的气血上限（凡人起步 100，随境界递增） */
const REALM_LADDER_MAX_HP: number[] = [
  100,
  110, 120, 135,
  150, 165,
  185, 210,
  250, 300, 360, 430, 510,
  620,
  760,
  920,
  1100,
  1280, 1420, 1580,
  1900, 2100, 2300, 2500, 2750, 3000, 3300, 3600, 3900, 4300,
  5000,
];

const CN_NUM: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

function parseCnNumber(token: string): number | null {
  if (/^\d+$/.test(token)) return Number(token);
  if (token === '十') return 10;
  if (token.length === 1) return CN_NUM[token] ?? null;
  const m = /^(十)?([一二三四五六七八九])?$/.exec(token);
  if (token.startsWith('十') && token.length === 2) return 10 + (CN_NUM[token[1]] ?? 0);
  if (token.endsWith('十') && token.length === 2) return (CN_NUM[token[0]] ?? 0) * 10;
  return m ? null : null;
}

/**
 * 妖族通灵前境界展示名（仅用于显示与提示词，不改写存档里的境界文字）。
 * 底层仍使用 REALM_LADDER 的人类武者称谓，保证老存档与数值逻辑不变。
 */
const YAO_REALM_SEPARATOR = "(?:\\s|·|・|•|\\.|．|-|—)*";
const YAO_PRE_TONGLING_DISPLAY: Array<[RegExp, string]> = [
  [new RegExp('(?:武者' + YAO_REALM_SEPARATOR + ')?大先天(?:境)?'), '大妖胚·大先天'],
  [new RegExp('(?:武者' + YAO_REALM_SEPARATOR + ')?小先天(?:境)?'), '半妖·小先天'],
  [new RegExp('(?:武者' + YAO_REALM_SEPARATOR + ')?大后天(?:境)?'), '凝脉小妖'],
  [new RegExp('(?:武者' + YAO_REALM_SEPARATOR + ')?小后天(?:境)?'), '淬骨小妖'],
  [new RegExp('(?:武者' + YAO_REALM_SEPARATOR + ')?一流(?:武者)?'), '小妖·高阶'],
  [new RegExp('(?:武者' + YAO_REALM_SEPARATOR + ')?二流(?:武者)?'), '小妖·中阶'],
  [new RegExp('(?:武者' + YAO_REALM_SEPARATOR + ')?三流(?:武者)?'), '小妖·初阶'],
  [/凡人|凡俗|平民|布衣/, '凡兽'],
  [/^武者$/, '小妖·初阶'],
];

/**
 * 按种族格式化境界展示文字。
 * 非妖族（含老存档缺少 race）原样返回；妖族把通灵境之前的凡俗/武者称谓换成妖族称谓，
 * 通灵 / 羽化 / 仙人及已经是妖族称谓的文字保持不变。只替换称谓本身，保留前后附加文字。
 */
export function formatRealmForRace(realm: string, race?: CharacterRace): string {
  if (race !== 'yao' || typeof realm !== 'string' || !realm) return realm;
  const compact = realm.replace(/\s+/g, '');
  if (/通灵|羽化|仙人|炼气|筑基|金丹/.test(compact)) return realm;
  if (/凡兽|小妖|淬骨|凝脉|半妖|大妖胚/.test(compact)) return realm;
  for (const [re, label] of YAO_PRE_TONGLING_DISPLAY) {
    if (re.test(compact)) return compact.replace(re, label);
  }
  return realm;
}

/**
 * 把存档里的境界文字定位到阶梯下标；无法识别时返回 -1。
 * 兼容「三流武者」「金丹境」「通灵七重」「灵台」等常见写法。
 */
export function locateRealmOnLadder(realm: string): number {
  const r = (realm || '').replace(/\s+/g, '');
  if (!r) return -1;
  const exact = REALM_LADDER.indexOf(r);
  if (exact >= 0) return exact;
  const idx = (name: string) => REALM_LADDER.indexOf(name);

  if (r.includes('仙人')) return idx('仙人境');
  if (r.includes('羽化')) {
    const m = /羽化([一二三四五六七八九十\d]+)重/.exec(r) ?? /([一二三四五六七八九十\d]+)重/.exec(r);
    let n = m ? parseCnNumber(m[1]) : null;
    if (!n) {
      if (r.includes('飞升')) n = 10;
      else if (r.includes('心魔')) n = 6;
      else if (r.includes('精神世界')) n = 5;
      else if (r.includes('精神领域')) n = 4;
      else if (r.includes('无漏')) n = 3;
      else if (r.includes('神力')) n = 2;
      else n = 1;
    }
    n = Math.min(10, Math.max(1, n));
    return idx('羽化一重·无疆') + (n - 1);
  }
  if (r.includes('改命')) return idx('通灵十重·改命');
  if (r.includes('信命')) return idx('通灵十重·信命');
  if (r.includes('知命') || r.includes('逆天') || r.includes('十重')) return idx('通灵十重·知命');
  if (r.includes('法相') || r.includes('九重')) return idx('通灵九重·法相');
  if (r.includes('金身') || r.includes('八重')) return idx('通灵八重·金身');
  if (r.includes('金丹') || r.includes('结丹') || r.includes('七重')) return idx('通灵七重·金丹');
  if (r.includes('灵台') || r.includes('六重')) return idx('通灵六重·灵台');
  if (r.includes('神通') || r.includes('五重')) return idx('通灵五重·神通');
  if (r.includes('神识') || r.includes('四重')) return idx('通灵四重·神识');
  if (r.includes('凝神') || r.includes('三重')) return idx('通灵三重·凝神');
  if (r.includes('初窥') || r.includes('二重')) return idx('通灵二重·初窥');
  if (r.includes('通灵') || r.includes('炼气') || r.includes('引气') || r.includes('一重') || r.includes('入门')) {
    return idx('通灵一重·入门');
  }
  if (r.includes('筑基')) return idx('通灵六重·灵台');
  // 妖族通灵前称谓（AI 可能直接写出），对应阶梯 0~7
  if (r.includes('大妖胚')) return idx('武者·大先天');
  if (r.includes('半妖')) return idx('武者·小先天');
  if (r.includes('凝脉小妖')) return idx('武者·大后天');
  if (r.includes('淬骨小妖')) return idx('武者·小后天');
  if (r.includes('小妖') && r.includes('高阶')) return idx('武者·一流');
  if (r.includes('小妖') && r.includes('中阶')) return idx('武者·二流');
  if (r.includes('小妖')) return idx('武者·三流');
  if (r.includes('凡兽')) return 0;
  if (r.includes('大先天')) return idx('武者·大先天');
  if (r.includes('小先天') || r.includes('先天')) return idx('武者·小先天');
  if (r.includes('大后天')) return idx('武者·大后天');
  if (r.includes('小后天') || r.includes('后天')) return idx('武者·小后天');
  if (r.includes('一流')) return idx('武者·一流');
  if (r.includes('二流')) return idx('武者·二流');
  if (r.includes('三流') || r.includes('武者') || r.includes('武徒') || r.includes('习武')) return idx('武者·三流');
  if (r.includes('凡人') || r.includes('凡俗') || r.includes('平民') || r.includes('布衣')) return 0;
  return -1;
}

/** 血脉 0~6 对气血上限的倍率；越界按下限或上限取值。 */
const BLOODLINE_MAX_HP_MULTIPLIERS = [1.0, 1.1, 1.2, 1.35, 1.55, 1.8, 2.2];

/** 该境界对应的气血上限基准；无法识别时返回凡人起步值 100。血脉按倍率叠加，默认血脉 0 保持旧结果。 */
export function getRealmBaseMaxHp(realm: string, bloodlineIndex = 0): number {
  const idx = locateRealmOnLadder(realm);
  const baseHp = idx < 0 ? 100 : (REALM_LADDER_MAX_HP[idx] ?? 100);
  const raw = Number.isFinite(bloodlineIndex) ? Math.trunc(bloodlineIndex) : 0;
  const clamped = Math.min(BLOODLINE_MAX_HP_MULTIPLIERS.length - 1, Math.max(0, raw));
  return Math.round(baseHp * BLOODLINE_MAX_HP_MULTIPLIERS[clamped]);
}

const INHERIT_RATIO: Record<string, number> = {
  realm_inherit_30: 3,
  realm_inherit_50: 5,
  realm_inherit_70: 7,
  realm_inherit_100: 10,
};

/**
 * 前世修为继承：分段折算，得到新一世起步境界。
 * - 前世为凡人、为空或无法识别为任何修为：返回 null（无可继承）。
 * - 完整继承（100%）：原样返回前世境界文字。
 * - 前世为凡俗武者（阶梯 1~7）：在武者阶梯内按 30% / 50% / 70% 向下取整，至少「武者·三流」，不超过前世。
 * - 前世为修仙境（阶梯 >= 8，c = prevIdx - 8）：只在修仙阶梯上折算，避免被武者七个小阶拉低：
 *   七成：c=0 → 武者·大先天(7)；c=1 → 通灵一重(8)；c>=2 → min(prevIdx-1, 8 + round(c*0.72))
 *   五成：c=0 → 武者·小后天(4)；c=1 → 武者·大先天(7)；c>=2 → min(prevIdx-1, 8 + floor((c-1)*0.55))
 *   三成：c=0/1/2 → 武者·一流(3) / 武者·小后天(4) / 武者·大后天(5)；c>=3 → 8 + floor((c-3)*0.45)
 * - 结果绝不超过前世境界。
 */
function computeInheritedRealmIndex(prevIdx: number, ratio: number): number {
  let target: number;
  if (ratio === 10) {
    target = prevIdx;
  } else if (prevIdx <= 7) {
    target = Math.floor((prevIdx * ratio) / 10);
  } else {
    const c = prevIdx - 8;
    if (ratio === 7) {
      target = c === 0 ? 7 : c === 1 ? 8 : Math.min(prevIdx - 1, 8 + Math.round(c * 0.72));
    } else if (ratio === 5) {
      target = c === 0 ? 4 : c === 1 ? 7 : Math.min(prevIdx - 1, 8 + Math.floor((c - 1) * 0.55));
    } else {
      target = c <= 2 ? 3 + c : 8 + Math.floor((c - 3) * 0.45);
    }
  }
  if (target < 1) target = 1;
  if (target > prevIdx) target = prevIdx;
  return target;
}

export function computeInheritedRealm(
  prevRealm: string,
  optionId: string
): { realm: string; maxAge: number; maxHp: number } | null {
  const ratio = INHERIT_RATIO[optionId];
  if (!ratio) return null;
  const prevIdx = locateRealmOnLadder(prevRealm);
  if (prevIdx <= 0) return null;
  const target = computeInheritedRealmIndex(prevIdx, ratio);
  const realm = ratio === 10 ? (prevRealm || '').trim() : REALM_LADDER[target];
  return {
    realm,
    maxAge: getRealmBaseMaxAge(REALM_LADDER[target], 0),
    maxHp: REALM_LADDER_MAX_HP[target] ?? 100,
  };
}

/** 前世是否有可继承的修为 */
export function hasInheritableRealm(prevRealm: string): boolean {
  return locateRealmOnLadder(prevRealm) > 0;
}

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

/**
 * 各阶梯基准寿元，对齐世界书第三章。
 * 0 凡人 80；1~3 武者三流~一流 85；4~5 后天 92；6~7 先天 100；
 * 8~12 通灵一至五重 150/180/220/270/340；13 灵台 450；14 金丹 650；15 金身 850；16 法相 1050；
 * 17~19 知命/信命/改命 1200；20~29 羽化 3000；30 仙人 99999。
 */
const REALM_LADDER_BASE_MAX_AGE: number[] = [
  80,
  85, 85, 85,
  92, 92,
  100, 100,
  150, 180, 220, 270, 340,
  450,
  650,
  850,
  1050,
  1200, 1200, 1200,
  3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000, 3000,
  99999,
];

export function getRealmBaseMaxAge(realm: string, bloodlineIndex: number): number {
  const bloodBase = BLOODLINE_TIERS[bloodlineIndex]?.baseMaxAge ?? 80;
  const bloodBonus = Math.max(0, bloodBase - 80);
  const text = realm || '';
  if (text.includes('仙人')) return 99999;
  const idx = locateRealmOnLadder(text);
  const realmBase = idx < 0 ? 80 : (REALM_LADDER_BASE_MAX_AGE[idx] ?? 80);
  if (realmBase >= 99999) return 99999;
  return realmBase + bloodBonus;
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

export interface YaoSpeciesPreset {
  id: string;
  name: string;
  /** 4~5 字短标签 */
  tag: string;
  /** 天赋 / 弱点短评 */
  trait: string;
  defaultRegion: string;
}

export const YAO_SPECIES_PRESETS: YaoSpeciesPreset[] = [
  { id: 'guihu', name: '鬼狐', tag: '幻术·夜行', trait: '青丘/幽冥狐脉，擅幻术魅惑、窃运遁影，惧雷火', defaultRegion: '青丘·幽冥狐林' },
  { id: 'baihu', name: '白虎', tag: '煞气·扑杀', trait: '北疆蛮荒虎妖，天生杀伐煞气，肉身刚猛、爪牙破甲', defaultRegion: '北疆蛮荒·妖雾林' },
  { id: 'xuanshe', name: '玄蛇', tag: '寒毒·化蛟', trait: '寒潭黑蛇遗脉，阴冷隐忍、擅毒雾蜕皮，有化蛟之望', defaultRegion: '南疆·寒潭沼泽' },
  { id: 'canglang', name: '苍狼', tag: '群猎·月狂', trait: '北荒狼妖，嗅觉千里、善长途追袭与月夜狂化', defaultRegion: '北荒·狼嚎原' },
  { id: 'shihou', name: '灵明石猴', tag: '石胎·神力', trait: '山崖石胎灵猿，天生神力、通灵善悟，筋骨极韧', defaultRegion: '青州·十万大山' },
  { id: 'xuangui', name: '玄龟', tag: '苟道·长寿', trait: '深渊老龟，寿元悠长、龟甲防御极强，擅龟息蛰伏', defaultRegion: '东海·深渊寒潭' },
  { id: 'jindiao', name: '金雕', tag: '极速·破空', trait: '绝壁猛禽，遁速极快、鹰眼千里，善高空袭杀', defaultRegion: '西岭·绝壁云崖' },
  { id: 'heixiong', name: '黑熊', tag: '巨力·炼体', trait: '深山老熊，皮糙肉厚、力大无穷，擅正面硬撼', defaultRegion: '青州·十万大山' },
  { id: 'chiya', name: '赤鸦', tag: '御火·桀骜', trait: '火鸦杂血，吐纳妖火迅捷、喜吞灵炭，性烈难驯', defaultRegion: '南疆·赤焰谷' },
  { id: 'shilingzhu', name: '噬灵蛛', tag: '织网·剧毒', trait: '幽洞毒蛛，善布暗网陷阱、吐丝缠敌与剧毒暗算', defaultRegion: '幽州·万蛛洞' },
  { id: 'qinghuai', name: '青槐树妖', tag: '生机·藤缚', trait: '百年老槐成精，扎根地脉、擅木系疗伤与藤蔓控场，畏雷火斧斤', defaultRegion: '青州·古槐岭' },
  { id: 'yutu', name: '玉兔', tag: '身法·辨药', trait: '月华灵兔，身法诡谲灵巧、善掘洞藏身与嗅辨灵草', defaultRegion: '月华·灵兔谷' },
];

export function getYaoSpeciesPreset(nameOrId?: string): YaoSpeciesPreset | undefined {
  const key = (nameOrId || '').trim();
  if (!key) return undefined;
  return YAO_SPECIES_PRESETS.find((p) => p.id === key || p.name === key);
}

export function formatRaceLabel(identity?: Pick<IdentityInfo, 'race' | 'yaoSpecies'>): string {
  if (identity?.race === 'yao') {
    const species = (identity.yaoSpecies || '').trim() || '山野小妖';
    return '妖族 · ' + species;
  }
  return '人族';
}
