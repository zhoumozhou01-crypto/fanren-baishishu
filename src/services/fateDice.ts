import type { CharacterState, FateOutcome, FateRollModifier, FateRollResult, WorldEvent } from '../types/game';

/**
 * 暗骰天命判定（纯本地真随机，零额外 API 调用）。
 * 仅在玩家行动包含高风险意图，或当前存在高险事件且行动涉及应对时触发；日常行动返回 null。
 */

/** 高风险 / 对抗 / 博弈类意图关键词 */
export const FATE_RISK_KEYWORDS: string[] = [
  '搏杀', '厮杀', '拼杀', '杀', '攻击', '出手', '偷袭', '暗杀', '刺杀', '伏击', '迎战', '迎敌', '应战', '挑战', '比试',
  '斗法', '决斗', '动手', '反击', '拼命', '死战', '硬闯', '强闯', '闯',
  '逃跑', '逃走', '逃命', '逃脱', '逃离', '脱身', '突围', '逃',
  '偷', '盗', '窃', '摸走', '顺走',
  '潜行', '潜入', '潜进', '悄悄', '摸进', '溜进', '藏身', '躲藏', '跟踪', '尾随', '窥探', '偷听',
  '寻宝', '探宝', '夺宝', '抢', '夺取', '劫',
  '突破', '冲关', '冲击瓶颈', '闭死关',
  '炼丹', '开炉', '炼器',
  '说服', '游说', '劝说', '威逼', '威胁', '恐吓', '谈判', '讨价还价', '撒谎', '欺骗', '骗',
  '赌', '博弈', '下注', '下毒', '设局', '布局', '试探',
];

/** 日常低风险行动：若只包含这些而不含高风险意图，则不触发 */
export const FATE_CALM_KEYWORDS: string[] = [
  '赶路', '闲聊', '聊天', '寒暄', '买菜', '睡觉', '休息', '吃饭', '散步', '喝茶', '闲逛', '回家', '打听消息',
];

/** 面对高险事件时的应对动词 */
const RESPONSE_KEYWORDS: string[] = [
  '应对', '处理', '解决', '查看', '调查', '前往', '去', '迎', '抵抗', '防守', '出手', '救', '阻止', '化解', '探查', '迎击', '面对', '阻拦', '动手',
];

function includesAny(text: string, words: string[]): string | null {
  for (const w of words) {
    if (text.includes(w)) return w;
  }
  return null;
}

/** 真随机 1~100 */
export function rollD100(): number {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      // 拒绝采样，避免取模偏差
      const limit = Math.floor(0x100000000 / 100) * 100;
      for (let i = 0; i < 16; i++) {
        crypto.getRandomValues(buf);
        if (buf[0] < limit) return (buf[0] % 100) + 1;
      }
      return (buf[0] % 100) + 1;
    }
  } catch {
    // fall through
  }
  return Math.floor(Math.random() * 100) + 1;
}

const REALM_BONUS: Array<[RegExp, number]> = [
  [/羽化|仙人|渡劫/, 6],
  [/金丹|金身|法相|元婴|化神/, 5],
  [/通灵|灵台|筑基|练气|炼气/, 3],
  [/武者|后天|先天|宗师/, 1],
];

function realmBonus(realm: string): number {
  for (const [re, v] of REALM_BONUS) if (re.test(realm || '')) return v;
  return 0;
}

const TECHNIQUE_HINTS: Array<[RegExp, RegExp]> = [
  [/偷|盗|窃|潜|摸|溜|藏|躲|跟踪|尾随|窥|逃|突围|脱身/, /遁|隐|匿|影|潜|轻身|敛息|迷踪/],
  [/杀|攻击|出手|偷袭|暗杀|刺杀|伏击|迎战|迎敌|应战|挑战|比试|斗法|决斗|动手|反击|拼命|死战|闯/, /剑|刀|拳|掌|枪|指|腿|斗|杀|雷|火|诀/],
  [/炼丹|开炉/, /丹/],
  [/炼器/, /器/],
  [/说服|游说|劝说|谈判|骗|撒谎|欺骗/, /言|辩|魅|音|心/],
  [/突破|冲关|瓶颈/, /心法|功|经|诀/],
];

function techniqueBonus(actionText: string, state: CharacterState): boolean {
  const skills = Array.isArray(state.skills) ? state.skills : [];
  if (skills.length === 0) return false;
  for (const [actionRe, skillRe] of TECHNIQUE_HINTS) {
    if (!actionRe.test(actionText)) continue;
    if (skills.some((sk) => skillRe.test(`${sk.name || ''}${sk.category || ''}`))) return true;
  }
  return false;
}

export function outcomeForRoll(finalRoll: number): FateOutcome {
  if (finalRoll <= 8) return '大失败';
  if (finalRoll <= 30) return '小挫折';
  if (finalRoll <= 72) return '平顺';
  if (finalRoll <= 92) return '顺遂';
  return '大成功';
}

export function rollTurnFateDice(params: {
  actionText: string;
  state: CharacterState;
  activeEvents: WorldEvent[];
  /** 可注入固定掷点（仅测试用） */
  forcedRoll?: number;
}): FateRollResult | null {
  const actionText = (params.actionText || '').trim();
  if (!actionText) return null;
  const state = params.state;
  const lifeNumber = state?.lifeNumber ?? 1;
  const events = (Array.isArray(params.activeEvents) ? params.activeEvents : []).filter(
    (e) => e && e.status === 'active' && (e.lifeNumber ?? lifeNumber) === lifeNumber
  );
  const highRiskEvents = events.filter((e) => e.risk === '高险');

  const riskHit = includesAny(actionText, FATE_RISK_KEYWORDS);
  let trigger = '';
  if (riskHit) {
    trigger = `高风险意图「${riskHit}」`;
  } else if (highRiskEvents.length > 0) {
    const calm = includesAny(actionText, FATE_CALM_KEYWORDS);
    const responds =
      includesAny(actionText, RESPONSE_KEYWORDS) ||
      highRiskEvents.some((e) => e.title && actionText.includes(e.title.slice(0, 4)));
    if (responds && !calm) trigger = `应对高险事件「${highRiskEvents[0].title}」`;
  }
  if (!trigger) return null;

  const rawRoll =
    typeof params.forcedRoll === 'number' && Number.isFinite(params.forcedRoll)
      ? Math.min(100, Math.max(1, Math.round(params.forcedRoll)))
      : rollD100();

  const modifiers: FateRollModifier[] = [];
  const maxHp = Math.max(1, state.maxHp || 1);
  if (state.hp / maxHp < 0.3) modifiers.push({ label: '气血低于三成', value: -8 });
  if (highRiskEvents.length > 0) modifiers.push({ label: '身陷高险事件', value: -5 });
  if (state.maxAge > 0 && state.age >= state.maxAge - 3) modifiers.push({ label: '寿元将尽', value: -5 });
  const rb = realmBonus(state.realm);
  if (rb > 0) modifiers.push({ label: `境界「${state.realm}」`, value: rb });
  if (techniqueBonus(actionText, state)) modifiers.push({ label: '有对应功法傍身', value: 2 });

  const sum = modifiers.reduce((a, m) => a + m.value, 0);
  const modifier = Math.max(-15, Math.min(15, sum));
  const finalRoll = Math.max(1, Math.min(100, rawRoll + modifier));
  return { rawRoll, modifier, finalRoll, outcome: outcomeForRoll(finalRoll), modifiers, trigger };
}

const OUTCOME_GUIDE: Record<FateOutcome, string> = {
  大失败: '此事走向凶险：主角弄巧成拙、暴露行踪、遭受重创或引来强敌，须写出真实代价。',
  小挫折: '此事有波折：主角遭遇阻碍或付出额外代价，但仍有周旋余地，不可轻易圆满。',
  平顺: '此事按常规逻辑发展，不强行制造意外，也不额外偏袒主角。',
  顺遂: '此事占得先机：主角取得一定优势或意外收获一点小便宜。',
  大成功: '此事绝处逢生：主角有神来之笔，或撞见意外机缘，但仍须合乎情理。',
};

/** 拼成 2~3 行隐蔽导演指令，注入本回合动态上下文尾部 */
export function formatFateDicePromptBlock(roll: FateRollResult): string {
  return [
    `【暗定天机 · 本回合走向】${OUTCOME_GUIDE[roll.outcome]}无论玩家如何描述，都必须让剧情符合这一走向，不得顺着玩家意愿强行圆场。`,
    '严禁在正文中出现「骰子」「点数」「判定」「掷」「大成功」「大失败」「天命」等出戏词汇，也不要解释原因，只把结果自然写进剧情。',
  ].join('\n');
}

export const FATE_SEAL_LABEL: Partial<Record<FateOutcome, string>> = {
  大失败: '天命·大凶',
  小挫折: '天命·险阻',
  顺遂: '天命·吉兆',
  大成功: '天命·天佑',
};

/** 点击印章后展开的一行详情：基础掷点 + 状态修正 */
export function formatFateRollDetail(roll: FateRollResult): string {
  const mods =
    roll.modifiers && roll.modifiers.length > 0
      ? roll.modifiers.map((m) => `${m.label} ${m.value > 0 ? '+' : ''}${m.value}`).join('，')
      : '无';
  const sign = roll.modifier > 0 ? '+' : '';
  return `基础掷点 ${roll.rawRoll} + 状态修正 ${sign}${roll.modifier}（${mods}）= ${roll.finalRoll}`;
}
