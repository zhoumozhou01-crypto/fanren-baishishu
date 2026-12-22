import type { CharacterState, PastLifeRecord } from '../types/game';

export type JiuzhouRegionId =
  | 'qingzhou'
  | 'beijiang'
  | 'zhongzhou'
  | 'yinmai'
  | 'haiwai';

export type JiuzhouRiskLevel = '低险' | '中险' | '高险' | '绝地';

export interface JiuzhouRegion {
  id: JiuzhouRegionId;
  name: string;
  shortName: string;
  risk: JiuzhouRiskLevel;
  summary: string;
  factions: string[];
  riskNote: string;
  labelX: number;
  labelY: number;
  matchKeywords: string[];
  /** 水墨疆域轮廓（SVG path d） */
  path: string;
}

export interface JiuzhouLandmark {
  id: string;
  name: string;
  regionId: JiuzhouRegionId;
  x: number;
  y: number;
  labelDx?: number;
  labelDy?: number;
  textAnchor?: 'start' | 'middle' | 'end';
  kind: 'town' | 'sect' | 'ruin' | 'market' | 'fortress' | 'wild';
  risk: JiuzhouRiskLevel;
  summary: string;
  factions: string[];
  riskNote: string;
  matchKeywords: string[];
}

export const JIUZHOU_REGIONS: JiuzhouRegion[] = [
  {
    id: 'beijiang',
    name: '北疆与镇妖关',
    shortName: '北疆',
    risk: '高险',
    summary: '黄沙朔风呼啸，人妖两族以镇妖关雄城死死对峙。铁血苍凉，边荒散修与军伍修士在此以命换取灵石战功。',
    factions: ['镇妖关守军', '边荒猎妖团', '北疆妖族部落'],
    riskNote: '毒瘴弥漫，偶有兽潮叩关与妖将巡猎，切忌孤身深入关外百里。',
    labelX: 294,
    labelY: 36,
    matchKeywords: ['北疆', '边荒', '镇妖关', '妖域', '关外', '黑风妖渊', '妖渊'],
    path: 'M164,54 C198,28 268,20 338,34 C384,44 416,74 412,110 C392,130 342,138 286,132 C226,126 176,108 158,82 Z',
  },
  {
    id: 'zhongzhou',
    name: '中州圣域',
    shortName: '中州',
    risk: '中险',
    summary: '九州灵脉汇聚之腹心，正道巨擘与顶尖商会林立。佛光禅音与凛冽剑意并存，宗门规矩森严，暗流涌动。',
    factions: ['佛圣明王宗', '天剑宗', '丹鼎阁', '四海商会'],
    riskNote: '宗门内外阶序分明，无根基散修易沦为杂役炮灰；古墓秘境开启时更见血雨腥风。',
    labelX: 312,
    labelY: 150,
    matchKeywords: ['中州', '圣域', '佛圣', '明王宗', '丹鼎阁', '天剑宗', '四海商会', '刀祖古墓', '刀祖'],
    path: 'M210,162 C258,136 336,134 388,162 C412,196 406,258 378,298 C332,324 252,324 214,292 C192,254 190,198 210,162 Z',
  },
  {
    id: 'qingzhou',
    name: '青州与凡俗州府',
    shortName: '青州',
    risk: '低险',
    summary: '烟雨秀丽，凡俗王朝与低阶修仙坊市交织。是无数寒门武徒与散修初窥仙门、炼丹画符积攒本钱的第一站。',
    factions: ['紫衣门', '青云集散修盟', '百草镇药行', '地方世家'],
    riskNote: '表象安稳，然部分江湖大派暗藏修仙者搜刮凡俗资粮，财不露白方为保命之道。',
    labelX: 462,
    labelY: 152,
    matchKeywords: ['青州', '凡俗', '州府', '青云集', '百草镇', '紫衣门', '乡野', '坊市'],
    path: 'M394,160 C432,146 488,160 508,202 C518,248 498,308 456,352 C418,378 364,376 340,342 C346,306 372,276 392,236 C400,204 398,178 394,160 Z',
  },
  {
    id: 'yinmai',
    name: '隐脉与暗网',
    shortName: '隐脉',
    risk: '高险',
    summary: '藏于荒山迷阵、地下暗河与时间断层中的法外之地。夜雾鬼市只认灵石不问来历，上古残阵中则沉眠失传秘卷。',
    factions: ['无尽鬼市', '神衍门遗阵', '黑道散修', '暗拍行'],
    riskNote: '出了鬼市黑吃黑屡见不鲜；上古禁阵杀机未绝，贸然闯入十死无生。',
    labelX: 148,
    labelY: 256,
    matchKeywords: ['隐脉', '暗网', '无尽鬼市', '鬼市', '幽冥黑坊', '暗拍', '神衍遗址', '神衍'],
    path: 'M108,168 C144,148 184,160 194,200 C196,246 206,294 198,344 C178,370 138,368 116,336 C100,292 98,216 108,168 Z',
  },
  {
    id: 'haiwai',
    name: '海外仙岛与极西荒漠',
    shortName: '四极荒海',
    risk: '绝地',
    summary: '九州边缘四极绝域：极西空间裂隙、极北万载冰原、南疆地心炎脉与东海吞灵漩涡，机缘与天灾并存。',
    factions: ['海外散仙', '海妖一族', '荒漠遗族', '地火炼器师'],
    riskNote: '寒毒、地火、虚空裂缝与海妖王环伺，非高阶修士携重宝底牌绝难深入。',
    labelX: 98,
    labelY: 392,
    matchKeywords: ['海外', '极西', '荒漠', '葬仙海眼', '海眼', '太虚古墟', '古墟', '寒渊灵窟', '寒渊', '极北', '冰原', '焚天炎脉', '焚天', '南疆', '火山'],
    path: 'M24,62 C68,38 128,46 144,88 C134,124 88,136 52,118 C24,104 16,80 24,62 Z',
  },
];

export const JIUZHOU_LANDMARKS: JiuzhouLandmark[] = [
  // 青州与凡俗州府
  {
    id: 'qingyunji',
    name: '青云集',
    regionId: 'qingzhou',
    x: 454,
    y: 196,
    labelDx: 0,
    labelDy: -14,
    textAnchor: 'middle',
    kind: 'market',
    risk: '低险',
    summary: '藏于深山迷雾中的小型修仙坊市，散修云集，以灵石交易基础丹药、符箓与残缺功法。',
    factions: ['散修集市执事', '百宝小摊', '青云丹铺'],
    riskNote: '坊内禁私斗，但出集数里便是劫修常出没的林道。',
    matchKeywords: ['青云集', '青云坊'],
  },
  {
    id: 'baicaozhen',
    name: '百草镇',
    regionId: 'qingzhou',
    x: 458,
    y: 282,
    labelDx: 0,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'town',
    risk: '低险',
    summary: '背靠苍翠药山，凡俗药农与低阶灵植夫混居，盛产止血草、黄精与各类入药灵材。',
    factions: ['百草药行', '山脚药农', '游方郎中'],
    riskNote: '进山采药偶遇山瘴毒虫，低阶武徒亦需提防同行抢药。',
    matchKeywords: ['百草镇', '百草'],
  },
  {
    id: 'ziyimen',
    name: '紫衣门',
    regionId: 'qingzhou',
    x: 392,
    y: 350,
    labelDx: 0,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'sect',
    risk: '中险',
    summary: '表面广收武徒的江湖大派，实则暗藏先天与低阶通灵老怪，替上位修仙者搜刮凡俗珍宝。',
    factions: ['紫衣门外院', '内堂执事', '背后修仙主家'],
    riskNote: '门规苛严、草菅人命，无利用价值的弟子极易被当成药引或弃子。',
    matchKeywords: ['紫衣门', '紫衣'],
  },

  // 北疆与镇妖关
  {
    id: 'zhenyaoguan',
    name: '镇妖关',
    regionId: 'beijiang',
    x: 334,
    y: 102,
    labelDx: 10,
    labelDy: 4,
    textAnchor: 'start',
    kind: 'fortress',
    risk: '高险',
    summary: '北疆第一雄关，城墙镌刻万年镇妖大阵。人族军修与铁血散修汇集，抵御蛮荒妖潮。',
    factions: ['镇妖关守军', '军需处', '散修猎妖营'],
    riskNote: '大战将至时强制征调低阶修士填防，然军功也可兑得稀缺筑基灵药。',
    matchKeywords: ['镇妖关', '边关', '北疆雄关'],
  },
  {
    id: 'heifengyaoyuan',
    name: '黑风妖渊',
    regionId: 'beijiang',
    x: 224,
    y: 72,
    labelDx: 0,
    labelDy: -13,
    textAnchor: 'middle',
    kind: 'wild',
    risk: '高险',
    summary: '镇妖关外百里的毒瘴峡谷，妖域前沿。盛产妖兽内丹、血灵芝与万年黑铁木。',
    factions: ['黑风妖将', '妖族斥候', '亡命猎妖人'],
    riskNote: '地形错综、瘴气侵神，随时可能撞上妖将巡猎或狂暴兽潮。',
    matchKeywords: ['黑风妖渊', '妖渊'],
  },

  // 中州圣域
  {
    id: 'foshengmingwang',
    name: '佛圣明王宗',
    regionId: 'zhongzhou',
    x: 264,
    y: 206,
    labelDx: 0,
    labelDy: -13,
    textAnchor: 'middle',
    kind: 'sect',
    risk: '中险',
    summary: '传承万载的正道巨擘，禅武双修、金刚明王法相威震天下，宗内体系森严至极。',
    factions: ['佛圣明王宗', '护法罗汉堂', '各脉佛子一系'],
    riskNote: '外人眼中庄严慈悲，内里各大脉系争夺佛子与秘境名额暗流汹涌。',
    matchKeywords: ['佛圣明王宗', '明王宗', '佛圣'],
  },
  {
    id: 'tianjianzong',
    name: '天剑宗',
    regionId: 'zhongzhou',
    x: 356,
    y: 178,
    labelDx: 0,
    labelDy: -13,
    textAnchor: 'middle',
    kind: 'sect',
    risk: '中险',
    summary: '执掌中州剑道传承之宗门，孤峰林立、剑意冲霄，向来只重剑心与骨龄资质。',
    factions: ['天剑宗', '藏剑阁', '试剑外峰'],
    riskNote: '剑修性情冷冽，比斗死伤不论，寻常体修难敌其锋芒。',
    matchKeywords: ['天剑宗', '藏剑阁'],
  },
  {
    id: 'dandingge',
    name: '丹鼎阁',
    regionId: 'zhongzhou',
    x: 256,
    y: 280,
    labelDx: 0,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'sect',
    risk: '低险',
    summary: '把持中州丹药定价与传承的顶尖大阁，地火丹房日夜不熄，广招懂药理的技艺天才。',
    factions: ['丹鼎阁', '四海商会', '客卿丹师'],
    riskNote: '阁内禁杀斗，但若欠下灵石债或败露丹方来历，便难脱掌控。',
    matchKeywords: ['丹鼎阁', '丹鼎'],
  },
  {
    id: 'daozugumu',
    name: '刀祖古墓',
    regionId: 'zhongzhou',
    x: 356,
    y: 266,
    labelDx: 0,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'ruin',
    risk: '高险',
    summary: '位于青州与中州交界，上古刀道大能坐化之地。每三十年灵潮开启一次，仅金丹以下可入。',
    factions: ['刀意碑林', '枯骨战傀', '各派争锋弟子'],
    riskNote: '内有残刀与传承石室，但每次开启皆遭宗门弟子与散修联手血洗。',
    matchKeywords: ['刀祖古墓', '刀祖'],
  },

  // 隐脉与暗网
  {
    id: 'wujinguishi',
    name: '无尽鬼市',
    regionId: 'yinmai',
    x: 150,
    y: 196,
    labelDx: 0,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'market',
    risk: '高险',
    summary: '隐于荒山迷阵与子夜雾气中的幽冥黑坊，入内须戴遮神面具，朔月午夜开启暗拍场。',
    factions: ['鬼市掌夜人', '暗拍行', '黑吃黑劫修'],
    riskNote: '不问来历只认灵石，流通赃物与魔道禁卷，离市之后最易遭尾随伏杀。',
    matchKeywords: ['无尽鬼市', '鬼市', '幽冥黑坊', '暗拍场'],
  },
  {
    id: 'shenyanyizhi',
    name: '神衍遗址',
    regionId: 'yinmai',
    x: 158,
    y: 326,
    labelDx: 0,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'ruin',
    risk: '绝地',
    summary: '隐于迷阵与时间断层中的昔日神衍门残破山门，内藏逆天改命禁阵与海量上古玉简。',
    factions: ['残破机关', '上古禁阵', '寻秘阵师'],
    riskNote: '需集齐残缺阵图或具极高阵法造诣方可寻门，机关杀阵万载未绝。',
    matchKeywords: ['神衍遗址', '神衍门', '神衍'],
  },

  // 海外仙岛与极西荒漠
  {
    id: 'hanyuanlingku',
    name: '寒渊灵窟',
    regionId: 'haiwai',
    x: 92,
    y: 88,
    labelDx: 0,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'wild',
    risk: '高险',
    summary: '极北冰原深处的万载玄冰地窟，盛产玄冰魄、雪莲王与寒系妖兽材料。',
    factions: ['冰原妖兽', '寒修散仙'],
    riskNote: '寒气蚀骨侵脉，无火系灵宝或强悍肉身极易冻毙于冰渊深处。',
    matchKeywords: ['寒渊灵窟', '寒渊'],
  },
  {
    id: 'taixuguxu',
    name: '太虚古墟',
    regionId: 'haiwai',
    x: 56,
    y: 256,
    labelDx: 6,
    labelDy: 20,
    textAnchor: 'start',
    kind: 'ruin',
    risk: '绝地',
    summary: '极西荒漠空间裂隙随机显现的残破小世界，散落上古宗门秘库、绝迹灵药与灵脉残晶。',
    factions: ['虚空战魂', '高阶寻宝大能'],
    riskNote: '遍布空间裂缝与迷神雾霭，建议灵台/金丹及以上携保命底牌方可探入。',
    matchKeywords: ['太虚古墟', '太虚'],
  },
  {
    id: 'fentianyanmai',
    name: '焚天炎脉',
    regionId: 'haiwai',
    x: 248,
    y: 416,
    labelDx: 0,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'wild',
    risk: '绝地',
    summary: '南疆火山地底的地心真火绝地，炼器师与火修圣地，偶有火灵精粹与异火火种孕育。',
    factions: ['火修散修', '炼器宗师', '地火炎兽'],
    riskNote: '地火喷发毫无征兆，金丹修士稍有大意亦会化作飞灰。',
    matchKeywords: ['焚天炎脉', '焚天'],
  },
  {
    id: 'zangxianhaiyan',
    name: '葬仙海眼',
    regionId: 'haiwai',
    x: 518,
    y: 344,
    labelDx: -6,
    labelDy: 20,
    textAnchor: 'middle',
    kind: 'ruin',
    risk: '绝地',
    summary: '东海外极深处吞吐天地灵气的巨大海底漩涡，传闻底部沉睡着羽化大能遗蜕与仙器残片。',
    factions: ['海妖王', '海外绝巅散仙'],
    riskNote: '周边盘踞恐怖海妖王，非金身/法相及以上修士绝难靠近漩涡边缘。',
    matchKeywords: ['葬仙海眼', '海眼'],
  },
];

export const LANDMARK_BY_ID: Record<string, JiuzhouLandmark> = Object.fromEntries(
  JIUZHOU_LANDMARKS.map((lm) => [lm.id, lm])
);

export const REGION_BY_ID: Record<JiuzhouRegionId, JiuzhouRegion> = Object.fromEntries(
  JIUZHOU_REGIONS.map((r) => [r.id, r])
) as Record<JiuzhouRegionId, JiuzhouRegion>;

/** 从一段文本中匹配出提及的所有地标 */
export function matchLandmarksInText(text: string): JiuzhouLandmark[] {
  const s = String(text || '').trim();
  if (!s) return [];
  const hits: JiuzhouLandmark[] = [];
  for (const lm of JIUZHOU_LANDMARKS) {
    if (lm.matchKeywords.some((kw) => s.includes(kw))) {
      hits.push(lm);
    }
  }
  return hits;
}

/** 识别文本所属的九州地标与大板块 */
export function resolveLocationMatch(text: string): {
  landmark: JiuzhouLandmark | null;
  region: JiuzhouRegion | null;
} {
  const s = String(text || '').trim();
  if (!s) return { landmark: null, region: null };

  const lmHits = matchLandmarksInText(s);
  if (lmHits.length > 0) {
    const landmark = lmHits[0];
    return { landmark, region: REGION_BY_ID[landmark.regionId] };
  }

  for (const r of JIUZHOU_REGIONS) {
    if (r.matchKeywords.some((kw) => s.includes(kw))) {
      return { landmark: null, region: r };
    }
  }
  return { landmark: null, region: null };
}

export interface FootprintsResult {
  currentLandmarkId: string | null;
  currentRegionId: JiuzhouRegionId | null;
  visitedLandmarkIds: Set<string>;
  /** landmarkId -> 前世在此陨落的世数列表 */
  deathLivesByLandmark: Map<string, number[]>;
}

/** 提取角色当前位置、历世足迹与前世陨落古碑 */
export function extractFootprintsFromSave(
  state: CharacterState,
  pastLives: PastLifeRecord[],
  codexLandmarkIds: string[] = []
): FootprintsResult {
  const currentMatch = resolveLocationMatch(state.identity?.region ?? '');
  const visitedLandmarkIds = new Set<string>(codexLandmarkIds);
  const deathLivesByLandmark = new Map<string, number[]>();

  if (currentMatch.landmark) {
    visitedLandmarkIds.add(currentMatch.landmark.id);
  }

  for (const p of pastLives) {
    const hits = matchLandmarksInText(p.summary ?? '');
    if (hits.length > 0) {
      for (const h of hits) visitedLandmarkIds.add(h.id);
      // 尽量从“终老之地/陨落/死于/葬于”片段里提取陨落点，否则取首个命中
      const deathClauseMatch = (p.summary ?? '').match(/(?:终老之地|陨落|身陨|死于|战死|坐化|葬于|止步于)[^。；;]{0,24}/);
      const deathHits = deathClauseMatch ? matchLandmarksInText(deathClauseMatch[0]) : [];
      const deathTarget = deathHits[0] ?? hits[hits.length - 1];
      const list = deathLivesByLandmark.get(deathTarget.id) ?? [];
      if (!list.includes(p.lifeNumber)) list.push(p.lifeNumber);
      deathLivesByLandmark.set(deathTarget.id, list);
    }
  }

  for (const k of state.karma ?? []) {
    const hits = matchLandmarksInText(`${k.title} ${k.detail}`);
    for (const h of hits) {
      visitedLandmarkIds.add(h.id);
    }
  }

  return {
    currentLandmarkId: currentMatch.landmark?.id ?? null,
    currentRegionId: currentMatch.region?.id ?? null,
    visitedLandmarkIds,
    deathLivesByLandmark,
  };
}
