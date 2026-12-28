import type {
  ApiConfig,
  CharacterState,
  FateOutcome,
  FateRollResult,
  NpcProfile,
  WorldCalamity,
  WorldEvent,
} from '../types/game';
import { protagonistRegionId } from './worldCalamity';
import { locateRealmOnLadder } from '../data/worldRules';
import { isAiFateJudgeEnabled, requestAuxJsonCompletion } from './llmClient';
import {
  assessCombat,
  assessPressure,
  looksLikeCombatAction,
  lowerDcForAdvantage,
  parseJudgeCombat,
  type PressureAssessment,
} from './combatPower';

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
  '需要掷骰时返回严格 JSON：{"needRoll": true, "dc": 15~80 的整数（越大越难；常规风险集中在 25~50，只有真正的 1v1 同阶孤身死斗、越阶强攻、突破大瓶颈或潜入重地才给 60~80）, "reason": "两到三句局势分析，用古风叙事的口吻写清敌我实力、眼前处境与玩家谋划的利弊，约 80~160 字", "onSuccessHint": "若此事得手，局势会如何展开，写成一到两句像剧情旁白的话，约 40~100 字", "onFailHint": "若此事失手，会遭遇什么阻碍、付出什么代价，写成一到两句像剧情旁白的话，约 40~100 字"}。' +
  '优势降难度与补刀免骰：60~80 的高难度只留给真正的 1v1 同阶孤身死斗、越阶强攻、突破大瓶颈或潜入重地。' +
  '若满足以下任一优势条件：① 己方人数占优（有同阶或低一阶的强力帮手结阵/合围）；② 对手已重伤、被法宝/阵法困住或露出致命破绽；③ 主角手持高阶法宝/灵宝（尤其是本命灵宝）形成明显装备压制——裁判必须大幅下调 dc 至 20~35，绝不可机械按「同阶死斗」给 60~80。' +
  '若对手已重伤受困、破绽大开且己方多人合围补刀收割，直接返回 {"needRoll": false} 免骰顺势斩杀或拿下，不要硬塞暗骰拖回合。' +
  'reason 与两个走向提示都不要出现数字点数、难度、骰子、判定之类的说法，只写局势与人物。' +
  '若本回合是斗法、截杀、围攻、偷袭或正面冲突，无论是否需要掷骰，都在 JSON 里附带可选对象 "combat":{"enemyRealm":"对手中最高的境界","enemyCount":对手人数,"allyCount":主角一方除主角外的帮手人数,"enemyNames":["对手姓名"]}；不是战斗就不要写 combat。' +
  '只输出 JSON，不要解释，不要 Markdown 代码块。';

/** 只送入：主角境界/气血/寿元/关键功法、当前高险事件摘要、最近 2 轮剧情末尾（600 字内）、玩家本回合输入 */
/**
 * 从文本里找出提到的在世人物（已故者不计）。
 * 姓名至少两个字才参与匹配；短名若只是某个更长命中姓名的一部分（如「李青」之于「李青云」），不算单独命中。
 */
export function matchMentionedLivingNpcs(text: string, npcs: NpcProfile[] | null | undefined): NpcProfile[] {
  const hay = typeof text === 'string' ? text : '';
  if (!hay || !Array.isArray(npcs)) return [];
  const hits: { npc: NpcProfile; spans: [number, number][] }[] = [];
  const seen = new Set<string>();
  for (const npc of npcs) {
    if (!npc || typeof npc !== 'object') continue;
    if (npc.status === 'dead') continue;
    const name = typeof npc.name === 'string' ? npc.name.trim() : '';
    if (name.length < 2 || seen.has(name)) continue;
    const spans: [number, number][] = [];
    let from = 0;
    while (from <= hay.length - name.length) {
      const at = hay.indexOf(name, from);
      if (at < 0) break;
      spans.push([at, at + name.length]);
      from = at + 1;
    }
    if (!spans.length) continue;
    seen.add(name);
    hits.push({ npc, spans });
  }
  return hits
    .filter((h) => {
      const name = h.npc.name.trim();
      return h.spans.some(([a, b]) =>
        !hits.some((other) => {
          const otherName = other.npc.name.trim();
          if (other === h || otherName.length <= name.length || !otherName.includes(name)) return false;
          return other.spans.some(([c, d]) => c <= a && b <= d);
        })
      );
    })
    .map((h) => h.npc);
}

/** 当前这一世是否有仍待处理的高险事件 */
export function hasActiveHighRiskEvent(activeEvents: WorldEvent[] | null | undefined, lifeNumber: number): boolean {
  const life = lifeNumber ?? 1;
  return (Array.isArray(activeEvents) ? activeEvents : []).some(
    (e) => e && e.status === 'active' && (e.lifeNumber ?? life) === life && e.risk === '高险'
  );
}

/**
 * 本地碾压直通：本回合行动明确点到的在世人物，境界都能识别，且主角比其中最高者还高至少 2 阶，
 * 同时当前没有待处理的高险事件时，视为纯实力碾压，跳过裁判与暗骰。
 * 只看行动文字本身；只在最近剧情里出现的人物不算本回合的目标。
 */
export function isOverwhelmingAgainstActionTargets(params: {
  actionText: string;
  state: CharacterState;
  activeEvents: WorldEvent[];
  npcs?: NpcProfile[] | null;
}): boolean {
  const targets = matchMentionedLivingNpcs(params.actionText, params.npcs);
  if (!targets.length) return false;
  const heroIdx = locateRealmOnLadder(params.state?.realm || '');
  if (heroIdx < 0) return false;
  let highest = -1;
  for (const t of targets) {
    const idx = locateRealmOnLadder(typeof t.realm === 'string' ? t.realm : '');
    if (idx < 0) return false;
    if (idx > highest) highest = idx;
  }
  if (heroIdx - highest < 2) return false;
  if (hasActiveHighRiskEvent(params.activeEvents, params.state?.lifeNumber ?? 1)) return false;
  return true;
}

function describeInvolvedNpcs(list: NpcProfile[]): string {
  if (!list.length) return '（未点名人物志中的人物）';
  return list
    .slice(0, 6)
    .map((n) => {
      const realm = clip(n.realm, 20) || '境界不明';
      const title = clip(n.title, 20);
      return clip(n.name, 16) + '（境界：' + realm + (title ? '；身份：' + title : '') + '）';
    })
    .join('；');
}

export function buildFateJudgeUserPrompt(params: {
  actionText: string;
  recentContext: string;
  state: CharacterState;
  activeEvents: WorldEvent[];
  /** 可选：人物志，用来告诉裁判涉及人物的真实境界 */
  npcs?: NpcProfile[] | null;
  /** 可选：当前纪元大劫。缺省时裁判提示词不变 */
  activeCalamity?: WorldCalamity | null;
}): string {
  const st = params.state;
  const allSkills = Array.isArray(st?.skills) ? st.skills : [];
  const gradeText = (sk: { grade?: string }) => (typeof sk.grade === 'string' ? sk.grade.trim() : '');
  const describeSkill = (sk: { name: string; grade?: string; rank?: string }) => {
    const grade = gradeText(sk);
    return sk.name + (grade ? '【' + grade + '】' : '') + (sk.rank ? '（' + sk.rank + '）' : '');
  };
  const skills = allSkills
    .filter((sk) => sk && sk.name && sk.category !== '随身物' && sk.archived !== true)
    .map((sk, idx) => ({ sk, idx }))
    .sort((a, b) => {
      const ap = a.sk.isPrimary === true ? 0 : 1;
      const bp = b.sk.isPrimary === true ? 0 : 1;
      return ap - bp || a.idx - b.idx;
    })
    .slice(0, 6)
    .map(({ sk }) => describeSkill(sk));
  // 核心法宝：本命优先，其后按 仙器 / 古宝 / 灵宝 / 法宝 / 法器，神兵排在最后；同级保持原顺序
  const treasurePriority = (sk: { name: string; grade?: string }) => {
    const text = sk.name + ' ' + gradeText(sk);
    const order = ['本命', '仙器', '古宝', '灵宝', '法宝', '法器', '神兵'];
    const hit = order.findIndex((word) => text.includes(word));
    return hit < 0 ? order.length : hit;
  };
  const treasures = allSkills
    .filter(
      (sk) =>
        sk &&
        sk.name &&
        sk.category === '随身物' &&
        sk.archived !== true &&
        (/灵宝|古宝|仙器|神兵|法宝|法器/.test(gradeText(sk)) || sk.name.includes('本命'))
    )
    .map((sk, idx) => ({ sk, idx }))
    .sort((a, b) => treasurePriority(a.sk) - treasurePriority(b.sk) || a.idx - b.idx)
    .slice(0, 2)
    .map(({ sk }) => describeSkill(sk));
  const treasureText = treasures.length ? '；核心法宝：' + treasures.join('、') : '';
  const life = st?.lifeNumber ?? 1;
  const events = (Array.isArray(params.activeEvents) ? params.activeEvents : [])
    .filter((e) => e && e.status === 'active' && (e.lifeNumber ?? life) === life)
    .filter((e) => e.risk === '高险')
    .slice(0, 3)
    .map((e) => '- ' + clip(e.title, 24) + '（' + e.risk + '）：' + clip(e.summary, 60));
  let recent = (params.recentContext || '').trim();
  if (recent.length > 600) recent = recent.slice(recent.length - 600);
  const involved = matchMentionedLivingNpcs((params.actionText || '') + '\n' + (params.recentContext || ''), params.npcs);
  const lines = [
    '【主角】' + (st?.identity?.race === 'yao' ? '种族：妖族（' + (clip(st.identity.yaoSpecies, 12) || '小妖') + '）；' : '') + '境界：' + clip(st?.realm, 20) + '；气血：' + (st?.hp ?? '?') + '/' + (st?.maxHp ?? '?') + '；寿元：' + (st?.age ?? '?') + '/' + (st?.maxAge ?? '?') + ' 岁；关键功法：' + (skills.length ? skills.join('、') : '无') + treasureText,
    '【涉及人物】' + describeInvolvedNpcs(involved),
    '【当前事件】\n' + (events.length ? events.join('\n') : '（无）'),
    '【最近剧情末尾】\n' + (recent || '（无）'),
    '【玩家本回合行动】' + clip(params.actionText, 300),
  ];
  const calamityLine = calamityEnvironmentLine(params.activeCalamity, st);
  if (calamityLine) lines.push(calamityLine);
  return lines.join('\n\n');
}

function calamityEnvironmentLine(cal: WorldCalamity | null | undefined, state: CharacterState): string {
  if (!cal || cal.stage !== 'outbreak') return '';
  const title = clip(cal.title, 30);
  if (!title) return '';
  const here = protagonistRegionId({ state });
  const inside = cal.regionId === 'all' || (here !== undefined && cal.regionId === here);
  if (!inside) return '';
  const impact = clip(cal.impactNote, 120) || clip(cal.summary, 120);
  return `【大劫环境】当前身处「${title}」（大劫降临）：${impact}`;
}

export async function evaluateTurnFateDice(params: {
  actionText: string;
  recentContext: string;
  state: CharacterState;
  activeEvents: WorldEvent[];
  /** 可选：人物志。用于本地碾压直通，并让裁判看到涉及人物的境界 */
  npcs?: NpcProfile[] | null;
  /** 可选：当前纪元大劫。缺省时行为完全不变 */
  activeCalamity?: WorldCalamity | null;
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
    // 本地碾压直通：零延迟，不调用裁判
    if (
      isOverwhelmingAgainstActionTargets({
        actionText,
        state: params.state,
        activeEvents: params.activeEvents,
        npcs: params.npcs,
      })
    ) {
      // 碾压直通仍不摇骰。行动像正面交锋时，把碾压说明交给主模型；
      // 不像交锋（如向低阶人物打听）时仍返回 null，与改前一致，不多塞战斗说明。
      return looksLikeCombatAction(actionText) ? makeRealmCrushResult() : null;
    }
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
    // 裁判 needRoll:false 时也要看 combat：碾压局仍需把说明交给主模型
    const assessment = assessCombat({
      actionText,
      recentContext: params.recentContext,
      state: params.state,
      npcs: params.npcs,
      activeEvents: params.activeEvents,
      judgeCombat: parseJudgeCombat(raw),
    });
    if (assessment.band === 'crush') return makeRealmCrushResult();
    // 主角明显更弱：不管裁判是否认为要掷骰，都必须判定；裁判说不掷或没给出结果时由本地定难度
    const pressure = pressureOf(params);
    if (pressure) {
      if (!verdict || !verdict.needRoll) return makeSuppressedRoll(pressure, params.forcedRoll, null);
      const rolled = makeSuppressedRoll(pressure, params.forcedRoll, verdict);
      return rolled;
    }
    if (!verdict || !verdict.needRoll) return null;
    let dc = clampDc(verdict.dc);
    // 占优：只把偏高的战斗难度往低压，裁判已经更低时不动；非战斗不受影响
    if (assessment.band === 'advantage') dc = lowerDcForAdvantage(dc);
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
    // 裁判超时或失败：主角明显更弱时仍由本地给出保守判定，其余情况照旧跳过
    return localPressureFallback(params);
  }
}

/** 被压制时的难度下限：对手高出越多越难，最高 80 */
export function suppressedDcFloor(heroIdx: number, enemyIdx: number): number {
  const gap = Math.max(0, enemyIdx - heroIdx);
  if (gap >= 4) return 80;
  if (gap === 3) return 75;
  return 70;
}

function pressureOf(params: {
  actionText: string;
  recentContext: string;
  state: CharacterState;
  npcs?: NpcProfile[] | null;
  activeEvents: WorldEvent[];
}): PressureAssessment | null {
  try {
    const p = assessPressure({
      actionText: params.actionText,
      recentContext: params.recentContext,
      state: params.state,
      npcs: params.npcs,
      activeEvents: params.activeEvents,
    });
    return p.suppressed ? p : null;
  } catch {
    return null;
  }
}

function rollOrForced(forced?: number): number {
  return typeof forced === 'number' && Number.isFinite(forced) ? Math.min(100, Math.max(1, Math.round(forced))) : rollD100();
}

/** 主角明显更弱、而裁判没有给出可用判定时，本地按境界差定难度并摇骰 */
function makeSuppressedRoll(p: PressureAssessment, forced?: number, verdict?: FateJudgeVerdict | null): FateRollResult {
  const floor = suppressedDcFloor(p.heroIdx, p.enemyIdx);
  const dc = verdict && verdict.needRoll ? Math.max(floor, clampDc(verdict.dc)) : floor;
  const rawRoll = rollOrForced(forced);
  const rolledOutcome = outcomeForJudgeRoll(rawRoll, dc);
  // 强弱悬殊时，成功也只能算险胜：险之又险地脱身或勉强得手
  const outcome: FateOutcome = rolledOutcome === '顺遂' || rolledOutcome === '大成功' ? '险胜' : rolledOutcome;
  const who = p.enemyLabel ? '眼前的对手或追兵（' + clip(p.enemyLabel, 30) + '）' : '眼前的对手或追兵';
  const reason =
    verdict && verdict.reason
      ? verdict.reason
      : who + '的境界明显高出主角，' + (p.escape ? '想要从对方手里脱身' : '这一步') + '凶险极大，稍有不慎便会被追上或重创。';
  return {
    rawRoll,
    modifier: 0,
    finalRoll: rawRoll,
    outcome,
    modifiers: [{ label: SUPPRESSED_MARK, value: 0 }],
    trigger: '境界被压制',
    kind: 'ai_judge',
    dc,
    reason,
    onSuccessHint: verdict?.onSuccessHint || '',
    onFailHint: verdict?.onFailHint || '',
  };
}

function localPressureFallback(params: {
  actionText: string;
  recentContext: string;
  state: CharacterState;
  npcs?: NpcProfile[] | null;
  activeEvents: WorldEvent[];
  forcedRoll?: number;
}): FateRollResult | null {
  const p = pressureOf({ ...params, actionText: (params.actionText || '').trim() });
  return p ? makeSuppressedRoll(p, params.forcedRoll, null) : null;
}

/**
 * 裁判关闭或本回合没有经过裁判时，若主角明显更弱，仍由本地给出保守判定；否则返回 null。
 * 供调用方在跳过裁判的情况下补上这一步。
 */
export function evaluateSuppressedWithoutJudge(params: {
  actionText: string;
  recentContext: string;
  state: CharacterState;
  npcs?: NpcProfile[] | null;
  activeEvents: WorldEvent[];
  forcedRoll?: number;
}): FateRollResult | null {
  if (!(params.actionText || '').trim()) return null;
  return localPressureFallback(params);
}

export const SUPPRESSED_MARK = '境界被压制';

export function isSuppressedRoll(roll: FateRollResult | null | undefined): boolean {
  return Boolean(roll && Array.isArray(roll.modifiers) && roll.modifiers.some((m) => m && m.label === SUPPRESSED_MARK));
}

/** 境界碾压直通结果：不摇骰，只用于把碾压说明交给主模型；不显示暗骰印章 */
export function makeRealmCrushResult(): FateRollResult {
  return {
    rawRoll: 0,
    modifier: 0,
    finalRoll: 0,
    outcome: '顺遂',
    modifiers: [],
    trigger: '境界碾压',
    kind: 'realm_crush',
  };
}

export const REALM_CRUSH_PROMPT_BLOCK = [
  '【境界压制 · 本回合】主角境界高出对手至少两阶，若本回合是正面交锋，属于实力碾压，不必靠运气分胜负。',
  '正面交锋时，严禁把主角写成被这些明显更弱的对手打伤、击退或逼退，也不要写成双方苦战僵持。',
  '主角主动撤退、被阵法或地形困住、对方逃跑、主角中毒或遭到偷袭，仍然可以如实写出。',
  '正文中不要出现骰子、判定、碾压判定之类的说法，只把结果自然写进剧情。',
  '敌方落败时的反应须贴合其性格与骨气（可拼死死战、冷笑赴死、自爆/毁宝不留全尸、冷静谈条件或狼狈溃逃，严禁人人千篇一律跪地求饶）。',
].join('\n');

const OUTCOME_GUIDE: Record<string, string> = {
  大失败: '此事彻底失败且代价惨重：弄巧成拙、暴露行踪、遭受重创或引来强敌，须写出真实代价。',
  失手: '此事失手：遭遇阻碍或付出额外代价，但仍有周旋余地，不可轻易圆满。',
  小挫折: '此事有波折：主角遭遇阻碍或付出额外代价，但仍有周旋余地，不可轻易圆满。',
  险胜: '此事勉强得手：过程惊险、险象环生，最终险之又险地达成目的，可带一点小代价。',
  平顺: '此事按常规逻辑发展，不强行制造意外，也不额外偏袒主角。',
  顺遂: '此事顺利得手：主角占得先机，达成目的并取得一定优势。在以多打少或对手已重伤的战斗中掷出「顺遂」，须打出实质胜势（扩大创口、击溃反扑或顺势收割），避免原地拉锯。',
  大成功: '此事大获成功：主角有神来之笔，或撞见意外机缘，但仍须合乎情理。战斗中若敌我同阶或己方占优且掷出「大成功」，必须打出决定性战果（重创要害、断肢、击碎护甲或当场斩杀），严禁给敌人强行锁血拖回合，也不得在「大成功」回合平白倒扣主角气血。',
};

function isFailureOutcome(o: FateOutcome): boolean {
  return o === '大失败' || o === '失手' || o === '小挫折';
}

/** 拼成隐蔽导演指令，注入本回合动态上下文尾部（新版 3 行） */
export const SUPPRESSED_PROMPT_LINES = [
  '【境界压制 · 本回合】主角的境界明显低于眼前的对手或追兵，强弱悬殊。玩家选择的行动只表示主角想做什么，能不能做到要看双方实力、准备和处境。',
  '若上面的走向是「失手」或「大失败」：主角不能轻松脱身或轻易得手，应写成被追上、被重创、被困住、被擒住，或付出很大代价（重伤、燃烧精血、损失重宝等）才换来一线生机；失败不等于必死，除非伤势致命或主角执意硬拼到底。',
  '若上面的走向是成功：也只能是险之又险的脱身或勉强得手，代价明显，对手或追兵不会就此罢休，威胁仍在，不要写成彻底甩开、安然无事。',
  '正文中不要出现骰子、判定之类的说法，只把结果自然写进剧情。',
];

export function formatFateDicePromptBlock(roll: FateRollResult): string {
  if (roll.kind === 'realm_crush') return REALM_CRUSH_PROMPT_BLOCK;
  if (isSuppressedRoll(roll)) {
    const guide = OUTCOME_GUIDE[roll.outcome] || OUTCOME_GUIDE['顺遂'];
    const analysis = clip(roll.reason || roll.trigger, 120);
    return [
      '【暗定天机 · 本回合走向】' + roll.outcome + '：' + guide,
      '局势分析：' + (analysis || '对手境界明显高出主角'),
      ...SUPPRESSED_PROMPT_LINES,
    ].join('\n');
  }
  const guide = OUTCOME_GUIDE[roll.outcome] || OUTCOME_GUIDE['顺遂'];
  if (roll.kind === 'ai_judge' || typeof roll.dc === 'number') {
    const hint = isFailureOutcome(roll.outcome) ? roll.onFailHint : roll.onSuccessHint;
    const analysis = clip(roll.reason || roll.trigger, 80);
    return [
      '【暗定天机 · 本回合走向】' + roll.outcome + '：' + guide,
      '局势分析：' + (analysis || '依当前敌我实力与局势而定') + (hint ? '；走向参考：' + clip(hint, 60) : ''),
      '强制要求：无论玩家如何描述，都必须严格按此成败走向演出，把过程与缘由自然写进正文；严禁在正文中出现「骰子」「点数」「难度」「DC」「判定」「掷」「大成功」「大失败」「天命」等出戏词汇，也不要解释原因。',
      '战力底线：严禁为了圆「大失败」或「失手」而违背境界压制逻辑。例如通灵五重绝不能被通灵二重打伤、逼退，或莫名震伤自己。若高境界修士在低阶场合意外触发不利判定，代价应体现在外部变故上，例如动静过大惊动更高阶的执法者或对方后台，或目标趁乱毁掉线索、逃掉；绝不强行降智或削弱主角战力。当己方人数明显占优（多人合围同阶）或主角手持高阶灵宝压制时，即使触发「失手」，也不得写成对手凭空爆发一击震飞全员、把主角打成重伤；代价应合乎情理（如对手拼死断尾/燃烧精血挣脱束缚、趁乱逃遁，或主角多耗一张符箓/几分灵力但未受重创）。',
    ].join('\n');
  }
  return [
    '【暗定天机 · 本回合走向】' + guide + '无论玩家如何描述，都必须让剧情符合这一走向，不得顺着玩家意愿强行圆场。',
    '严禁在正文中出现「骰子」「点数」「判定」「掷」「大成功」「大失败」「天命」等出戏词汇，也不要解释原因，只把结果自然写进剧情。',
    '战力底线：严禁为了圆「大失败」或「失手」而违背境界压制逻辑。例如通灵五重绝不能被通灵二重打伤、逼退，或莫名震伤自己。若高境界修士在低阶场合意外触发不利判定，代价应体现在外部变故上，例如动静过大惊动更高阶的执法者或对方后台，或目标趁乱毁掉线索、逃掉；绝不强行降智或削弱主角战力。当己方人数明显占优（多人合围同阶）或主角手持高阶灵宝压制时，即使触发「失手」，也不得写成对手凭空爆发一击震飞全员、把主角打成重伤；代价应合乎情理（如对手拼死断尾/燃烧精血挣脱束缚、趁乱逃遁，或主角多耗一张符箓/几分灵力但未受重创）。',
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
  if (roll.kind === 'realm_crush') return null;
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
