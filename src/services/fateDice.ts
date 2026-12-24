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
export const FATE_JUDGE_MAX_TOKENS = 260;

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
  if (!Number.isFinite(n)) return 55;
  return Math.max(15, Math.min(92, Math.round(n)));
}

/**
 * 五档判定（条件有重叠，按列出的先后顺序判定，先匹配先生效）：
 * 1. rawRoll <= 8 或 rawRoll <= dc - 35 → 大失败
 * 2. rawRoll < dc → 失手
 * 3. rawRoll >= dc 且 rawRoll < dc + 15 → 险胜
 * 4. rawRoll >= 93 或 rawRoll >= dc + 35 → 大成功
 * 5. 其余 rawRoll >= dc → 顺遂
 */
export function outcomeForJudgeRoll(rawRoll: number, dc: number): FateOutcome {
  if (rawRoll <= 8 || rawRoll <= dc - 35) return '大失败';
  if (rawRoll < dc) return '失手';
  if (rawRoll >= dc && rawRoll < dc + 15) return '险胜';
  if (rawRoll >= 93 || rawRoll >= dc + 35) return '大成功';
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
  if (need !== true) return { needRoll: false, dc: 55, reason: '', onSuccessHint: '', onFailHint: '' };
  return {
    needRoll: true,
    dc: clampDc(o.dc ?? o.DC ?? o.difficulty),
    reason: clip(o.reason, 80),
    onSuccessHint: clip(o.onSuccessHint ?? o.on_success_hint, 60),
    onFailHint: clip(o.onFailHint ?? o.on_fail_hint, 60),
  };
}

export const FATE_JUDGE_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的天道裁判。请根据主角状态、当前局势、最近剧情与玩家本回合行动，判断这件事是否存在真实风险或不确定性，并给出难度。' +
  '若玩家只是日常闲聊、买菜、睡觉、休息、纯赶路、吃饭喝茶等没有风险的动作，必须返回 {"needRoll": false}。' +
  '否则返回严格 JSON：{"needRoll": true, "dc": 15~92 的整数（越大越难，普通对抗约 50~65）, "reason": "一句话局势分析，含敌我实力与玩家谋划的利弊", "onSuccessHint": "成功时的合理走向", "onFailHint": "失败时的合理走向与代价"}。' +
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
    ].join('\n');
  }
  return [
    '【暗定天机 · 本回合走向】' + guide + '无论玩家如何描述，都必须让剧情符合这一走向，不得顺着玩家意愿强行圆场。',
    '严禁在正文中出现「骰子」「点数」「判定」「掷」「大成功」「大失败」「天命」等出戏词汇，也不要解释原因，只把结果自然写进剧情。',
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

/** 点击印章后展开的一行详情 */
export function formatFateRollDetail(roll: FateRollResult): string {
  if (roll.kind === 'ai_judge' || typeof roll.dc === 'number') {
    const reason = clip(roll.reason || roll.trigger, 80);
    return '掷点 ' + roll.rawRoll + ' / 难度 ' + (roll.dc ?? '?') + (reason ? ' · ' + reason : '');
  }
  const mods =
    Array.isArray(roll.modifiers) && roll.modifiers.length > 0
      ? roll.modifiers.map((m) => m.label + ' ' + (m.value > 0 ? '+' : '') + m.value).join('，')
      : '无';
  const sign = roll.modifier > 0 ? '+' : '';
  return '基础掷点 ' + roll.rawRoll + ' + 状态修正 ' + sign + roll.modifier + '（' + mods + '）= ' + roll.finalRoll;
}
