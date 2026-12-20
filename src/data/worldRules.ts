import type { RatingGrade } from '../types/game';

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
}

export const SINGLE_LIFE_OPTIONS: SingleLifeOption[] = [
  { id: 'imprint_art', name: '功法/技艺深度刻印', cost: 50, desc: '令前世一门核心功法或百艺记忆无比清晰，重修一日千里。' },
  { id: 'region_bias', name: '转生定向微调', cost: 30, desc: '微调来世降生地域倾向（青州/北疆镇妖关/中州/坊市等）。' },
  { id: 'spirit_guard', name: '随书渡灵护持器灵', cost: 50, desc: '以百世书护持器灵或残魂随你跨世苏醒，不致失散。' },
  { id: 'heaven_veil', name: '天机遮蔽防卜算', cost: 40, desc: '遮掩来世因果气机，防备前世强敌或大能隔空推演寻仇。' },
];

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
