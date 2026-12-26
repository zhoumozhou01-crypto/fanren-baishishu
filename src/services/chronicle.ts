import type { CharacterState, EraChronicle, SaveSlot } from '../types/game';

/** 第 1 世默认玄历纪年 */
export const DEFAULT_WORLD_YEAR = 301;

/** 解析存档当前玄历纪年（旧存档按 301 + (lifeNumber - 1) * 45 兜底） */
export function resolveWorldYear(save: Pick<SaveSlot, 'worldYear' | 'state'>): number {
  if (typeof save.worldYear === 'number' && Number.isFinite(save.worldYear) && save.worldYear > 0) {
    return Math.round(save.worldYear);
  }
  const life = Math.max(1, Math.round(save.state.lifeNumber || 1));
  return DEFAULT_WORLD_YEAR + (life - 1) * 45;
}

/** 格式化九州纪年 */
export function formatWorldYear(year: number): string {
  return `玄历${Math.round(year)}年`;
}

/** 轮回转世跳跃 30~80 年（含两端） */
export function computeYearJumpForNewLife(singleLifeOptions?: string[]): number {
  const opts = Array.isArray(singleLifeOptions) ? singleLifeOptions : [];
  if (opts.includes('time_jump_short')) return 3 + Math.floor(Math.random() * 8);
  if (opts.includes('time_jump_long')) return 150 + Math.floor(Math.random() * 151);
  return 30 + Math.floor(Math.random() * 51);
}

const GENERAL_ERA_TEMPLATES: ((span: number, year: number) => string)[] = [
  (span) =>
    `距上世已过 ${span} 载，青州数家二流仙族因争夺灵脉彼此倾轧，昔年坊市旧主早已易人，散修摊位上的聚气丹价格涨了三成。`,
  (span) =>
    `光阴流转 ${span} 年，北疆镇妖关数次兽潮渐歇，边城却多了不少贩卖残破古宝与异域灵药的行商，江湖暗流愈发湍急。`,
  (span) =>
    `弹指 ${span} 载，中州几大宗门新开山门大选，灵根清白的凡俗少年趋之若鹜；反倒偏远县城连年灾荒，流民与武馆并兴。`,
  (span, year) =>
    `玄历${year}年前后，东海秘境传出灵潮异动，数名通灵高修陨落其间，遗留的残卷功法偶有流落地下黑市。`,
  (span) =>
    `这 ${span} 年间，南荒瘴气偶有北扩，药草行当水涨船高；丹师与符师身价水涨船高，各家小族皆愿重金延揽百艺修士。`,
  (span) =>
    `岁月更迭 ${span} 载，昔日名动一州的先天大宗师多半化作黄土，江湖新秀迭出，却鲜有人知前尘旧事与无字黑书之秘。`,
  (span) =>
    `凡 ${span} 年，九州灵气潮汐微有起伏，数处尘封百年的荒山古洞显露痕迹，引得各路散修与魔道探子暗中云集。`,
  (span) =>
    `一别 ${span} 载，旧朝更替、州府易帜，凡俗官府对武林帮派的管控愈发严苛；暗巷茶楼里，关于仙家洞府的传闻却越传越真。`,
];

const HIGH_REALM_ECHO_TEMPLATES: ((span: number, region: string, realm: string) => string)[] = [
  (span, region, realm) =>
    `距你前世陨落已过 ${span} 年，${region}一带至今仍流传着一位「${realm}」修士的残缺传说，昔日遗留的几处线索已被岁月掩去大半。`,
  (span, region) =>
    `这 ${span} 载沧海桑田，${region}曾因一场斗法余波沉寂多年，近来地气渐复，又有年轻散修试探着踏入那片旧地。`,
];

/** 生成跨世「九州大势快报」（1~2 句） */
export function generateEraChronicleText(params: {
  prevYear: number;
  nextYear: number;
  prevLife: number;
  nextLife: number;
  prevState?: CharacterState;
}): string {
  const span = Math.max(1, Math.round(params.nextYear - params.prevYear));
  const prev = params.prevState;
  const isNotableRealm =
    prev && /(通灵|灵台|金丹|金身|法相|羽化|仙人)/.test(prev.realm);

  if (isNotableRealm && prev?.identity.region && (params.nextLife + span) % 2 === 0) {
    const idx = Math.abs(params.nextYear + params.nextLife) % HIGH_REALM_ECHO_TEMPLATES.length;
    const region = prev.identity.region.split('·')[0] || prev.identity.region;
    return HIGH_REALM_ECHO_TEMPLATES[idx](span, region, prev.realm);
  }

  const idx =
    Math.abs(params.nextYear + params.prevYear * 3 + params.nextLife * 7) %
    GENERAL_ERA_TEMPLATES.length;
  return GENERAL_ERA_TEMPLATES[idx](span, Math.round(params.nextYear));
}

/** 供动态上下文注入的九州纪年文本（不改动静态世界书前缀） */
export function buildWorldYearContext(
  worldYear: number,
  chronicles?: EraChronicle[],
  currentLifeNumber?: number
): string {
  const yearLine = `【九州纪年】当前为 ${formatWorldYear(worldYear)}。请保持岁月流逝、物价与人物寿元与之自洽。`;
  if (!Array.isArray(chronicles) || chronicles.length === 0) return yearLine;
  const latest =
    (currentLifeNumber
      ? [...chronicles].reverse().find((c) => c.lifeNumber === currentLifeNumber)
      : undefined) ?? chronicles[chronicles.length - 1];
  if (!latest) return yearLine;
  return `${yearLine}\n【近世大势】${formatWorldYear(latest.year)}：${latest.text}`;
}
