import type {
  ApiConfig,
  CharacterState,
  FateOutcome,
  FateRollResult,
  WorldEvent,
} from '../types/game';
import { isAiFateJudgeEnabled, requestAuxJsonCompletion } from './llmClient';

/**
 * AI 天道裁判 + 本地真暗骰。
 * 第一步：后台辅助模型结合剧情局势、敌我实力与玩家谋划，判断是否需要掷骰并定出难度 dc 与成败方向提示。
 * 第二步：本地真随机生成 1~100 掷点，与 dc 比较得出五档结果。
 * 裁判关闭、未配置、超时（>4.5s）、失败或判定无需掷骰时返回 null，直接进入主剧情，绝不阻塞、绝不报错。
 */

export const FATE_JUDGE_TIMEOUT_MS = 4500;
export const FATE_JUDGE_TEMPERATURE = 0.2;
export const FATE_JUDGE_MAX_TOKENS = 420;

export interface FateJudgeVerdict {
  needRoll: boolean;
  dc: number;
  reason: string;
  onSuccessHint: string;
  onFailHint: string;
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

export function clampDc(dc: unknown): number {
  const n = typeof dc === 'number' ? dc : typeof dc === 'string' ? Number(dc) : NaN;
  // 缺省难度落在常规风险区间 25~50 的中段；上限收到 80，60~80 只留给同阶死斗、越阶强攻、突破大瓶颈或潜入重地
  if (!Number.isFinite(n)) return 40;
  return Math.max(15, Math.min(80, Math.round(n)));
}

/**
 * 五档判定（条件有重叠，按列出的先后顺序判定，先匹配先生效）：
 * 1. rawRoll <= 4 → 大失败（只看掷点本身，约 4% 的极端意外；不再因难度高而放大）
 * 2. rawRoll < dc → 失手
 * 3. rawRoll >= dc 且 rawRoll < dc + 12 → 险胜
 * 4. rawRoll >= 96 或 rawRoll >= dc + 35 → 大成功
 * 5. 其余 rawRoll >= dc → 顺遂
 */
export function outcomeForJudgeRoll(rawRoll: number, dc: number): FateOutcome {
  if (rawRoll <= 4) return '大失败';
  if (rawRoll < dc) return '失手';
  if (rawRoll >= dc && rawRoll < dc + 12) return '险胜';
  if (rawRoll >= 96 || rawRoll >= dc + 35) return '大成功';
  return '顺遂';
}

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

function parseBool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === 'yes' || s === '是') return true;
    if (s === 'false' || s === 'no' || s === '否') return false;
  }
  return null;
}

/** 规范化裁判 JSON；needRoll 无法识别或为 false 时返回 needRoll=false */
export function normalizeJudgeVerdict(raw: unknown): FateJudgeVerdict | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const need = parseBool(o.needRoll ?? o.need_roll);
  if (need !== true) return { needRoll: false, dc: 40, reason: '', onSuccessHint: '', onFailHint: '' };
  return {
    needRoll: true,
    dc: clampDc(o.dc ?? o.DC ?? o.difficulty),
    reason: clip(o.reason, 200),
    onSuccessHint: clip(o.onSuccessHint ?? o.on_success_hint, 140),
    onFailHint: clip(o.onFailHint ?? o.on_fail_hint, 140),
  };
}

export const FATE_JUDGE_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的天道裁判。请根据主角状态、当前局势、最近剧情与玩家本回合行动，判断这件事是否存在真实风险或不确定性，并给出难度。' +
  '若玩家只是日常闲聊、买菜、睡觉、休息、纯赶路、吃饭喝茶等没有风险的动作，必须返回 {"needRoll": false}。' +
  '常规打工谋生、稳妥攒钱、买药交易、日常养伤闭关，以及主角境界高出对手 2 个或更多小境界的碾压局，一律返回 {"needRoll": false}，不触发暗骰，按实力与常理稳稳推进。' +
  '仅在真正高风险博弈、同阶或越阶斗法、炼制越阶高品丹器、潜入偷盗、突破大瓶颈或主动涉险时，才返回 {"needRoll": true}。' +
  '需要掷骰时返回严格 JSON：{"needRoll": true, "dc": 15~80 的整数（越大越难；常规风险集中在 25~50，只有同阶死斗、越阶强攻、突破大瓶颈或潜入重地才给 60~80）, "reason": "两到三句局势分析，用古风叙事的口吻写清敌我实力、眼前处境与玩家谋划的利弊，约 80~160 字", "onSuccessHint": "若此事得手，局势会如何展开，写成一到两句像剧情旁白的话，约 40~100 字", "onFailHint": "若此事失手，会遭遇什么阻碍、付出什么代价，写成一到两句像剧情旁白的话，约 40~100 字"}。' +
  'reason 与两个走向提示都不要出现数字点数、难度、骰子、判定之类的说法，只写局势与人物。' +
  '只输出 JSON，不要解释，不要 Markdown 代码块。';

/** 只送入：主角境界/气血/寿元/关键功法、当前高险事件摘要、最近 2 轮剧情末尾（600 字内）、玩家本回合输入 */
export function buildFateJudgeUserPrompt(params: {
  actionText: string;
  recentContext: string;
  state: CharacterState;
  activeEvents: WorldEvent[];
}): string {
  const st = params.state;
  const skills = (Array.isArray(st?.skills) ? st.skills : [])
    .filter((sk) => sk && sk.name && sk.category !== '随身物')
    .slice(0, 6)
    .map((sk) => sk.name + (sk.rank ? '（' + sk.rank + '）' : ''));
  const life = st?.lifeNumber ?? 1;
  const events = (Array.isArray(params.activeEvents) ? params.activeEvents : [])
    .filter((e) => e && e.status === 'active' && (e.lifeNumber ?? life) === life)
    .filter((e) => e.risk === '高险')
    .slice(0, 3)
    .map((e) => '- ' + clip(e.title, 24) + '（' + e.risk + '）：' + clip(e.summary, 60));
  let recent = (params.recentContext || '').trim();
  if (recent.length > 600) recent = recent.slice(recent.length - 600);
  return [
    '【主角】境界：' + clip(st?.realm, 20) + '；气血：' + (st?.hp ?? '?') + '/' + (st?.maxHp ?? '?') + '；寿元：' + (st?.age ?? '?') + '/' + (st?.maxAge ?? '?') + ' 岁；关键功法：' + (skills.length ? skills.join('、') : '无'),
    '【当前事件】\n' + (events.length ? events.join('\n') : '（无）'),
    '【最近剧情末尾】\n' + (recent || '（无）'),
    '【玩家本回合行动】' + clip(params.actionText, 300),
  ].join('\n\n');
}

export async function evaluateTurnFateDice(params: {
  actionText: string;
  recentContext: string;
  state: CharacterState;
  activeEvents: WorldEvent[];
  apiConfig: ApiConfig;
  /** 可选：玩家点「停止」时的中止信号 */
  signal?: AbortSignal;
  /** 可注入固定掷点（仅测试用） */
  forcedRoll?: number;
}): Promise<FateRollResult | null> {
  try {
    if (!isAiFateJudgeEnabled(params.apiConfig)) return null;
    const actionText = (params.actionText || '').trim();
    if (!actionText) return null;
    const raw = await requestAuxJsonCompletion<unknown>({
      apiConfig: params.apiConfig,
      systemPrompt: FATE_JUDGE_SYSTEM_PROMPT,
      userPrompt: buildFateJudgeUserPrompt(params),
      maxTokens: FATE_JUDGE_MAX_TOKENS,
      temperature: FATE_JUDGE_TEMPERATURE,
      timeoutMs: FATE_JUDGE_TIMEOUT_MS,
      signal: params.signal,
    });
    const verdict = normalizeJudgeVerdict(raw);
    if (!verdict || !verdict.needRoll) return null;
    const dc = clampDc(verdict.dc);
    const rawRoll =
      typeof params.forcedRoll === 'number' && Number.isFinite(params.forcedRoll)
        ? Math.min(100, Math.max(1, Math.round(params.forcedRoll)))
        : rollD100();
    return {
      rawRoll,
      modifier: 0,
      finalRoll: rawRoll,
      outcome: outcomeForJudgeRoll(rawRoll, dc),
      modifiers: [],
      trigger: verdict.reason,
      kind: 'ai_judge',
      dc,
      reason: verdict.reason,
      onSuccessHint: verdict.onSuccessHint,
      onFailHint: verdict.onFailHint,
    };
  } catch {
    return null;
  }
}

const OUTCOME_GUIDE: Record<string, string> = {
  大失败: '此事彻底失败且代价惨重：弄巧成拙、暴露行踪、遭受重创或引来强敌，须写出真实代价。',
  失手: '此事失手：遭遇阻碍或付出额外代价，但仍有周旋余地，不可轻易圆满。',
  小挫折: '此事有波折：主角遭遇阻碍或付出额外代价，但仍有周旋余地，不可轻易圆满。',
  险胜: '此事勉强得手：过程惊险、险象环生，最终险之又险地达成目的，可带一点小代价。',
  平顺: '此事按常规逻辑发展，不强行制造意外，也不额外偏袒主角。',
  顺遂: '此事顺利得手：主角占得先机，达成目的并取得一定优势。',
  大成功: '此事大获成功：主角有神来之笔，或撞见意外机缘，但仍须合乎情理。',
};

function isFailureOutcome(o: FateOutcome): boolean {
  return o === '大失败' || o === '失手' || o === '小挫折';
}

/** 拼成隐蔽导演指令，注入本回合动态上下文尾部（新版 3 行） */
export function formatFateDicePromptBlock(roll: FateRollResult): string {
  const guide = OUTCOME_GUIDE[roll.outcome] || OUTCOME_GUIDE['顺遂'];
  if (roll.kind === 'ai_judge' || typeof roll.dc === 'number') {
    const hint = isFailureOutcome(roll.outcome) ? roll.onFailHint : roll.onSuccessHint;
    const analysis = clip(roll.reason || roll.trigger, 80);
    return [
      '【暗定天机 · 本回合走向】' + roll.outcome + '：' + guide,
      '局势分析：' + (analysis || '依当前敌我实力与局势而定') + (hint ? '；走向参考：' + clip(hint, 60) : ''),
      '强制要求：无论玩家如何描述，都必须严格按此成败走向演出，把过程与缘由自然写进正文；严禁在正文中出现「骰子」「点数」「难度」「DC」「判定」「掷」「大成功」「大失败」「天命」等出戏词汇，也不要解释原因。',
      '战力底线：严禁为了圆「大失败」或「失手」而违背境界压制逻辑。例如通灵五重绝不能被通灵二重打伤、逼退，或莫名震伤自己。若高境界修士在低阶场合意外触发不利判定，代价应体现在外部变故上，例如动静过大惊动更高阶的执法者或对方后台，或目标趁乱毁掉线索、逃掉；绝不强行降智或削弱主角战力。',
    ].join('\n');
  }
  return [
    '【暗定天机 · 本回合走向】' + guide + '无论玩家如何描述，都必须让剧情符合这一走向，不得顺着玩家意愿强行圆场。',
    '严禁在正文中出现「骰子」「点数」「判定」「掷」「大成功」「大失败」「天命」等出戏词汇，也不要解释原因，只把结果自然写进剧情。',
    '战力底线：严禁为了圆「大失败」或「失手」而违背境界压制逻辑。例如通灵五重绝不能被通灵二重打伤、逼退，或莫名震伤自己。若高境界修士在低阶场合意外触发不利判定，代价应体现在外部变故上，例如动静过大惊动更高阶的执法者或对方后台，或目标趁乱毁掉线索、逃掉；绝不强行降智或削弱主角战力。',
  ].join('\n');
}

export const FATE_SEAL_LABEL: Partial<Record<FateOutcome, string>> = {
  大失败: '天命·大凶',
  失手: '天命·险阻',
  小挫折: '天命·险阻',
  险胜: '天命·险胜',
  平顺: '天命·平顺',
  顺遂: '天命·吉兆',
  大成功: '天命·天佑',
};

/**
 * 印章文字：实际触发了判定就显示对应印章。
 * 旧版纯本地点数中「平顺」原本不显示印章，旧存档保持原样。
 */
export function fateSealLabel(roll: FateRollResult | null | undefined): string | null {
  if (!roll || typeof roll !== 'object') return null;
  const isNew = roll.kind === 'ai_judge' || typeof roll.dc === 'number';
  if (!isNew && roll.outcome === '平顺') return null;
  return FATE_SEAL_LABEL[roll.outcome] ?? null;
}

/** 各档结果对应的一段旁白，用来把展开内容写成一小段像剧情的说明 */
const OUTCOME_NARRATION: Record<string, string> = {
  大失败: '然而天意在此急转直下。这一步非但没能如愿，反而弄巧成拙，代价来得又急又重，连退路都显得逼仄起来。',
  失手: '然而天意并未站在这一边。事情行到半途便生出阻碍，不得不多付出一份代价，原本的打算没能圆满，好在仍留着一线周旋的余地。',
  小挫折: '然而天意并未全然顺遂。事情行到半途便生出阻碍，不得不多付出一份代价，原本的打算没能圆满，好在仍留着一线周旋的余地。',
  险胜: '天意在毫厘之间偏向了这一边。过程惊险，几次几乎功亏一篑，最终仍是险之又险地达成了目的，只是身上也留下了一点不大不小的代价。',
  平顺: '天意不偏不倚，事情顺着原本的情势往下走。既没有意外的眷顾，也没有突如其来的横祸，成败全看各人的本事与当下的处境。',
  顺遂: '天意在此悄然相助。先机落在了这一边，事情顺着谋划一步步走了下去，还因此多得了一分优势。',
  大成功: '天意在此格外眷顾。事情不但成了，还似有神来之笔，或在不经意间撞上了一线意外的机缘，只是这一切仍落在情理之中。',
};

const OLD_MODIFIER_NARRATION: Record<string, string> = {
  气血低于三成: '当时身上气血已不足三成，出手难免力有不逮',
  身陷高险事件: '当时正身处险局之中，四面都有变数',
  寿元将尽: '当时寿元已近尽头，气力与心神都不如往昔',
  有对应功法傍身: '所幸有对应的功法傍身，手上多了几分把握',
};

function endSentence(text: string): string {
  const t = text.trim();
  if (!t) return '';
  return /[。！？…」』]$/.test(t) ? t : t + '。';
}

/** 去掉裁判文字里可能夹带的点数、难度等出戏说法 */
function stripDiceWords(text: string): string {
  return text
    .replace(/(掷点|点数|难度|DC|dc)\s*[:：]?\s*\d+/g, '')
    .replace(/[（(][^（）()]*(掷点|骰子|难度|DC)[^（）()]*[）)]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** 旧版本地暗骰的触发原因，改写成一句叙事 */
function narrateOldTrigger(trigger: unknown): string {
  const t = typeof trigger === 'string' ? trigger.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  if (!t || t === '旧版') return '此番行事暗藏凶险，冥冥之中，天道在无人看见的地方落下了一笔。';
  const intent = t.match(/^高风险意图「(.+)」$/);
  if (intent) return '此番举动并非寻常，「' + intent[1] + '」之中藏着凶险，稍有不慎便会牵动杀机。';
  const ev = t.match(/^应对高险事件「(.+)」$/);
  if (ev) return '眼前正对着「' + ev[1] + '」这桩凶险之事，局势本就绷得极紧，一步走错便难以回头。';
  return endSentence('此事的由来，是' + t.replace(/[。！？]+$/, ''));
}

function narrateOldModifiers(mods: unknown): string {
  if (!Array.isArray(mods)) return '';
  const parts = mods
    .map((m) => (m && typeof m.label === 'string' ? m.label.trim() : ''))
    .filter(Boolean)
    .slice(0, 3)
    .map((label) => {
      if (OLD_MODIFIER_NARRATION[label]) return OLD_MODIFIER_NARRATION[label];
      const realm = label.match(/^境界「(.+)」$/);
      if (realm) return '一身「' + realm[1] + '」的修为，也在暗中添了几分底气';
      return '当时还带着「' + label.slice(0, 20) + '」的牵绊';
    });
  return parts.length ? endSentence(parts.join('；')) : '';
}

/**
 * 点击印章后展开的内容：一段像剧情旁白的说明。
 * 只用已经存在这条记录里的裁判文字与结果，不再请求模型；不展示掷点、难度等算式。
 * 旧存档里的本地暗骰记录和早先保存的裁判记录都能安全展开。
 */
export function formatFateRollDetail(roll: FateRollResult): string {
  if (!roll || typeof roll !== 'object') return '';
  const outcomeText = OUTCOME_NARRATION[roll.outcome] || OUTCOME_NARRATION['平顺'];
  const isNew = roll.kind === 'ai_judge' || typeof roll.dc === 'number';
  const parts: string[] = [];
  if (isNew) {
    const reason = stripDiceWords(clip(roll.reason || roll.trigger, 200));
    parts.push(reason ? endSentence(reason) : '此番行事暗藏凶险，局势之中处处都有变数。');
    parts.push(outcomeText);
    const failed = isFailureOutcome(roll.outcome);
    const hint = stripDiceWords(clip(failed ? roll.onFailHint : roll.onSuccessHint, 140));
    if (hint) parts.push(endSentence('自此，' + hint.replace(/^(自此|于是|此后)[，,]?/, '')));
  } else {
    parts.push(narrateOldTrigger(roll.trigger));
    const mods = narrateOldModifiers(roll.modifiers);
    if (mods) parts.push(mods);
    parts.push(outcomeText);
  }
  // 每部分单独成段（局势 / 成败 / 后续走向），展开时按剧情正文的分段样式显示
  return parts.filter(Boolean).join('\n');
}
