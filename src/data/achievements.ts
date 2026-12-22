export type AchievementCategory = 'cultivation' | 'reincarnation' | 'world' | 'hidden';

export interface AchievementDef {
  id: string;
  title: string;
  desc: string;
  category: AchievementCategory;
  hidden?: boolean;
  rewardPoints: number;
  icon: string;
}

export const ACHIEVEMENT_CATEGORY_META: Record<
  AchievementCategory,
  { label: string; shortLabel: string }
> = {
  cultivation: { label: '修为里程碑', shortLabel: '修为' },
  reincarnation: { label: '百世轮回', shortLabel: '轮回' },
  world: { label: '百艺江湖', shortLabel: '江湖' },
  hidden: { label: '隐藏奇闻', shortLabel: '隐藏' },
};

/** 《凡人百世书》内置 24 项修仙成就 */
export const ACHIEVEMENTS: AchievementDef[] = [
  // 一、修为里程碑（6）
  {
    id: 'realm_martial',
    title: '气血初成',
    desc: '锤炼体魄，初入武者之境（武者·三流及以上）。',
    category: 'cultivation',
    rewardPoints: 10,
    icon: '劲',
  },
  {
    id: 'realm_innate',
    title: '先天宗师',
    desc: '内气生玄，臻至小先天或大先天之境。',
    category: 'cultivation',
    rewardPoints: 15,
    icon: '宗',
  },
  {
    id: 'realm_tongling',
    title: '初入仙途',
    desc: '叩开仙凡天堑，正式晋入通灵境。',
    category: 'cultivation',
    rewardPoints: 20,
    icon: '仙',
  },
  {
    id: 'realm_spirit_platform',
    title: '筑就灵台',
    desc: '道基稳固，修至通灵六重·灵台及以上。',
    category: 'cultivation',
    rewardPoints: 25,
    icon: '台',
  },
  {
    id: 'realm_jindan',
    title: '结丹死关',
    desc: '渡尽劫数，凝就金丹（通灵七重·金丹及以上）。',
    category: 'cultivation',
    rewardPoints: 30,
    icon: '丹',
  },
  {
    id: 'realm_feather',
    title: '羽化飞升',
    desc: '踏破万丈红尘，晋入羽化境或飞升成仙。',
    category: 'cultivation',
    hidden: true,
    rewardPoints: 30,
    icon: '羽',
  },

  // 二、百世轮回（6）
  {
    id: 'life_mortal_end',
    title: '凡胎终老',
    desc: '以凡人或武者之身走完一世，寿终正寝或归入黑书。',
    category: 'reincarnation',
    rewardPoints: 10,
    icon: '尘',
  },
  {
    id: 'life_second',
    title: '二世为人',
    desc: '翻开黑书第二页，开启第 2 世轮回。',
    category: 'reincarnation',
    rewardPoints: 10,
    icon: '贰',
  },
  {
    id: 'life_fifth',
    title: '五世风霜',
    desc: '历尽五度生死，踏入第 5 世。',
    category: 'reincarnation',
    rewardPoints: 15,
    icon: '伍',
  },
  {
    id: 'life_tenth',
    title: '十世沧桑',
    desc: '百世之路行过十分之一，开启第 10 世。',
    category: 'reincarnation',
    rewardPoints: 25,
    icon: '拾',
  },
  {
    id: 'life_trait_collector',
    title: '命格初铭',
    desc: '于轮回底蕴中同时激活至少 2 条永久命格词条。',
    category: 'reincarnation',
    rewardPoints: 15,
    icon: '命',
  },
  {
    id: 'life_long_lived',
    title: '百载寿星',
    desc: '单世岁数达到 100 岁及以上，笑看凡俗代际更迭。',
    category: 'reincarnation',
    rewardPoints: 20,
    icon: '寿',
  },

  // 三、百艺江湖（6）
  {
    id: 'craft_alchemy',
    title: '丹火初成',
    desc: '习得炼丹术或丹道传承，迈入丹师门径。',
    category: 'world',
    rewardPoints: 15,
    icon: '炉',
  },
  {
    id: 'craft_talisman',
    title: '百艺傍身',
    desc: '掌握制符、阵法、炼器、采药等任一修仙百艺。',
    category: 'world',
    rewardPoints: 15,
    icon: '艺',
  },
  {
    id: 'wealth_hundred_stones',
    title: '腰缠百石',
    desc: '囊中灵石折合达到 100 枚下品灵石及以上。',
    category: 'world',
    rewardPoints: 20,
    icon: '石',
  },
  {
    id: 'npc_friends',
    title: '广结善缘',
    desc: '人物志中至少有 2 位 NPC 达到「生死之交」（好感 ≥ 60）。',
    category: 'world',
    rewardPoints: 15,
    icon: '谊',
  },
  {
    id: 'karma_resolved',
    title: '化解大患',
    desc: '亲手了结至少 1 条跨世因果或恩怨伏笔。',
    category: 'world',
    rewardPoints: 15,
    icon: '解',
  },
  {
    id: 'npc_portrait',
    title: '画影留真',
    desc: '为主角或任意人物志 NPC 绘制并保存古风立绘。',
    category: 'world',
    rewardPoints: 10,
    icon: '画',
  },

  // 四、趣味与隐藏（6）
  {
    id: 'hidden_nemesis',
    title: '不死不休',
    desc: '与某位人物结下血海深仇（好感 ≤ -60）。',
    category: 'hidden',
    hidden: true,
    rewardPoints: 15,
    icon: '仇',
  },
  {
    id: 'hidden_one_slap',
    title: '一巴掌拍死',
    desc: '刚入尘世便遭横祸，或被强敌一击毙命（年少夭折或死因含拍死/秒杀/瞬杀）。',
    category: 'hidden',
    hidden: true,
    rewardPoints: 20,
    icon: '劫',
  },
  {
    id: 'hidden_toxicity',
    title: '丹毒攻心',
    desc: '贪服灵丹过甚，体内丹毒累积达到 60 以上。',
    category: 'hidden',
    hidden: true,
    rewardPoints: 15,
    icon: '毒',
  },
  {
    id: 'hidden_hoarder',
    title: '百宝行囊',
    desc: '功法、百艺与随身物合计达到 10 项以上。',
    category: 'hidden',
    hidden: true,
    rewardPoints: 15,
    icon: '囊',
  },
  {
    id: 'hidden_high_rating',
    title: '惊鸿照影',
    desc: '某一世轮回结算评定达到「惊鸿」及以上。',
    category: 'hidden',
    hidden: true,
    rewardPoints: 25,
    icon: '鸿',
  },
  {
    id: 'hidden_century_shift',
    title: '沧海桑田',
    desc: '跨越多代光阴，九州纪年行至玄历 501 年以后。',
    category: 'hidden',
    hidden: true,
    rewardPoints: 20,
    icon: '沧',
  },
];
