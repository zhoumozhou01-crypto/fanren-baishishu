import type { ApiConfig, HiddenThread, NpcProfile, SaveSlot } from '../types/game';
import { requestAuxJsonCompletion } from './llmClient';

export const HIDDEN_DIRECTOR_TEMPERATURE = 0.7;
export const HIDDEN_DIRECTOR_MAX_TOKENS = 450;
export const HIDDEN_DIRECTOR_TIMEOUT_MS = 8000;
export const MAX_ACTIVE_HIDDEN_THREADS = 3;
export const HIDDEN_DIRECTOR_INTERVAL = 3;

/** 后台增强总开关（江湖暗线 / 记忆整理 / 前情精炼）：默认开启 */
export function isBackgroundEnhanceEnabled(apiConfig: Partial<ApiConfig> | null | undefined): boolean {
  if (!apiConfig) return true;
  return apiConfig.enableHiddenDirector !== false;
}

/** 露财、黑市、交易、结仇、破境、涉险等语境 */
export const RISK_CONTEXT_RE =
  /露财|露了财|怀璧|黑市|鬼市|坊市|交易|买卖|灵石|重宝|宝物|夜路|山林|妖兽|邪修|押镖|仇家|结仇|结怨|仇怨|追查|追踪|突破|破境|冲关|受伤|重伤|涉险|险地|秘境|追杀|埋伏|盯梢|尾随|被盯/;

export function isHiddenThreadActive(t: HiddenThread, lifeNumber: number): boolean {
  return Boolean(t) && !t.resolved && t.createdLife === lifeNumber;
}

export function countActiveHiddenThreads(threads: HiddenThread[] | undefined, lifeNumber: number): number {
  return (Array.isArray(threads) ? threads : []).filter((t) => isHiddenThreadActive(t, lifeNumber)).length;
}

export function countLifeTurns(save: Pick<SaveSlot, 'messages'>): number {
  return (save.messages ?? []).filter((m) => m.role === 'assistant').length;
}

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

export interface HiddenDirectorResult {
  newThread?: { title: string; detail: string; actor?: string };
  advanceIds?: string[];
  resolvedIds?: string[];
}

export function shouldRunHiddenDirector(params: {
  save: SaveSlot;
  apiConfig: ApiConfig;
  actionText: string;
  narrative: string;
}): boolean {
  const { save, apiConfig } = params;
  if (!isBackgroundEnhanceEnabled(apiConfig)) return false;
  if (save.isEnded || save.pendingSettlement) return false;
  if (save.state.hp <= 0 || save.state.age >= save.state.maxAge) return false;
  const life = save.state.lifeNumber;
  if (countActiveHiddenThreads(save.hiddenThreads, life) >= MAX_ACTIVE_HIDDEN_THREADS) return false;
  const turns = countLifeTurns(save);
  const last = typeof save.lastDirectorTurnCount === 'number' ? save.lastDirectorTurnCount : 0;
  if (turns - last >= HIDDEN_DIRECTOR_INTERVAL) return true;
  const text = [params.actionText, params.narrative].join('\n');
  return RISK_CONTEXT_RE.test(text);
}

const DIRECTOR_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的幕后导演。请站在幕后势力、反派、觊觎者或路人的视角推演：主角最近的真实举动，在暗处惊动了谁？也可结合当前地域、势力与人物志，推演符合修仙界运转的暗流。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。格式：{"newThread":{"title":"简短标题","detail":"暗处正在酝酿什么，40~80字","actor":"幕后人物或势力"},"advanceIds":["已有暗线ID"],"resolvedIds":["已有暗线ID"]}。' +
  '核心约束：绝不平白无故瞎编。主角最近确实露财、怀璧、出入黑市或险地、与人结仇、当众破境，或旧怨未消时，可以新增暗线；' +
  '此外，若当前地域、势力或人物志里确有来由，也可推演旁人抢夺机缘、宗门或坊市利益洗牌、故人陷入麻烦或另有所图、有人看中主角手段想拉拢或借刀杀人等暗流。' +
  '只有在主角安稳闭关且近期既无旧怨人脉牵连、也无外界局势变动时，才必须返回空对象 {}，不要强行制造危机。' +
  'advanceIds 填因事态发展而逼近的已有暗线；resolvedIds 填剧情中已经了结或不再成立的暗线。没有就省略该字段。防同质化约束：推演新暗线时，严禁围绕同一个刚被揭穿的旧反派、旧信物或“抓内鬼”桥段反复生成雷同暗线；若近期已在处理内奸/暗桩线，应转向全新维度（如外界秘境异动、邻部强敌挑衅、族内试炼大比、稀缺灵材现世等），保持江湖变化多样。';

function recentTurnSummaries(save: SaveSlot): string {
  const msgs = save.messages ?? [];
  const pairs: string[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.role !== 'assistant') continue;
    const prev = msgs[i - 1];
    const action = m.rawAction || (prev && prev.role === 'user' ? prev.content : '');
    const tail = clip(m.content, 220);
    pairs.push(`- 行动「${clip(action, 40) || '（开篇）'}」→ ${tail}`);
  }
  return pairs.slice(-3).join('\n') || '（无）';
}

function importantNpcs(npcs: NpcProfile[] | undefined, life: number): string {
  const list = (Array.isArray(npcs) ? npcs : [])
    .filter((n) => n && n.status !== 'dead')
    .sort((a, b) => Math.abs(b.affinity ?? 0) - Math.abs(a.affinity ?? 0))
    .slice(0, 6);
  void life;
  return (
    list
      .map((n) => `- ${n.name}（${clip(n.realm, 12)}｜好感${n.affinity ?? 0}）：${clip(n.summary, 40)}`)
      .join('\n') || '（无）'
  );
}

export function buildHiddenDirectorUserPrompt(save: SaveSlot): string {
  const s = save.state;
  const life = s.lifeNumber;
  const active = (save.hiddenThreads ?? []).filter((t) => isHiddenThreadActive(t, life));
  const karma = (s.karma ?? []).filter((k) => !k.resolved).slice(0, 4);
  return [
    `【主角】第${life}世「${s.identity.name}」，境界：${s.realm}，所在：${s.identity.region}，势力：${s.identity.faction}，财物：${s.wealth}，气血：${s.hp}/${s.maxHp}`,
    `【未了因果】${karma.length ? karma.map((k) => `${clip(k.title, 20)}：${clip(k.detail, 40)}`).join('；') : '无'}`,
    `【最近 3 轮行动与结果】\n${recentTurnSummaries(save)}`,
    `【当前活跃暗线】\n${
      active.length
        ? active.map((t) => `- [ID:${t.id}] ${t.title}（${t.stage}${t.actor ? '｜' + t.actor : ''}）：${clip(t.detail, 80)}`).join('\n')
        : '（无）'
    }`,
    `【重要人物】\n${importantNpcs(save.npcs, life)}`,
    '请只输出 JSON。',
  ].join('\n\n');
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim()) : [];
}

export function normalizeHiddenDirectorResult(raw: unknown): HiddenDirectorResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out: HiddenDirectorResult = {};
  const nt = (o.newThread ?? o.new_thread) as Record<string, unknown> | undefined;
  if (nt && typeof nt === 'object') {
    const title = clip(nt.title, 24);
    const detail = clip(nt.detail, 120);
    if (title || detail) {
      out.newThread = { title: title || detail.slice(0, 16), detail: detail || title };
      const actor = clip(nt.actor, 20);
      if (actor) out.newThread.actor = actor;
    }
  }
  const adv = strList(o.advanceIds ?? o.advance_ids);
  const res = strList(o.resolvedIds ?? o.resolved_ids);
  if (adv.length) out.advanceIds = adv;
  if (res.length) out.resolvedIds = res;
  return out;
}

/** 后台推演一次。失败、超时或未配置时返回 null。 */
export async function runHiddenDirectorInBackground(params: {
  save: SaveSlot;
  apiConfig: ApiConfig;
}): Promise<HiddenDirectorResult | null> {
  try {
    const raw = await requestAuxJsonCompletion<unknown>({
      apiConfig: params.apiConfig,
      systemPrompt: DIRECTOR_SYSTEM_PROMPT,
      userPrompt: buildHiddenDirectorUserPrompt(params.save),
      maxTokens: HIDDEN_DIRECTOR_MAX_TOKENS,
      temperature: HIDDEN_DIRECTOR_TEMPERATURE,
      timeoutMs: HIDDEN_DIRECTOR_TIMEOUT_MS,
    });
    if (raw === null) return null;
    return normalizeHiddenDirectorResult(raw);
  } catch {
    return null;
  }
}

const NEXT_STAGE: Record<HiddenThread['stage'], HiddenThread['stage']> = {
  brewing: 'approaching',
  approaching: 'triggered',
  triggered: 'triggered',
};

function matchesRef(t: HiddenThread, ref: string): boolean {
  return t.id === ref || t.title === ref;
}

/** 把导演结果应用到暗线列表（纯本地）。所有改动都记下回合，便于撤回回滚。 */
export function applyHiddenDirectorResult(
  threads: HiddenThread[] | undefined,
  result: HiddenDirectorResult,
  ctx: { turnId: string; lifeNumber: number }
): HiddenThread[] {
  const now = Date.now();
  let list = (Array.isArray(threads) ? threads : []).map((t) => ({ ...t }));
  const resolved = result.resolvedIds ?? [];
  const advance = result.advanceIds ?? [];
  list = list.map((t) => {
    if (!isHiddenThreadActive(t, ctx.lifeNumber)) return t;
    if (resolved.some((r) => matchesRef(t, r))) {
      return { ...t, resolved: true, resolvedByTurnId: ctx.turnId, updatedAt: now };
    }
    if (advance.some((r) => matchesRef(t, r)) && t.stage !== 'triggered') {
      return {
        ...t,
        previousStage: t.stage,
        stage: NEXT_STAGE[t.stage],
        advancedByTurnId: ctx.turnId,
        updatedAt: now,
      };
    }
    return t;
  });
  if (result.newThread && countActiveHiddenThreads(list, ctx.lifeNumber) < MAX_ACTIVE_HIDDEN_THREADS) {
    const dup = list.some(
      (t) => isHiddenThreadActive(t, ctx.lifeNumber) && t.title === result.newThread!.title
    );
    if (!dup) {
      const thread: HiddenThread = {
        id: `ht-${now}-${Math.random().toString(36).slice(2, 7)}`,
        title: result.newThread.title,
        detail: result.newThread.detail,
        stage: 'brewing',
        createdLife: ctx.lifeNumber,
        createdTurnId: ctx.turnId,
        updatedAt: now,
      };
      if (result.newThread.actor) thread.actor = result.newThread.actor;
      list.push(thread);
    }
  }
  return list;
}

/** 撤回 / 重新生成某回合：删除该回合新建的暗线，并还原该回合造成的推进与了结。 */
export function rollbackHiddenThreadsByTurnId(
  threads: HiddenThread[] | undefined,
  turnId: string | null
): HiddenThread[] | undefined {
  if (!Array.isArray(threads)) return threads;
  if (!turnId) return threads;
  return threads
    .filter((t) => t.createdTurnId !== turnId)
    .map((t) => {
      let next = t;
      if (next.resolvedByTurnId === turnId) {
        next = { ...next };
        delete next.resolved;
        delete next.resolvedByTurnId;
      }
      if (next.advancedByTurnId === turnId) {
        next = { ...next, stage: next.previousStage ?? next.stage };
        delete next.previousStage;
        delete next.advancedByTurnId;
      }
      return next;
    });
}

/** 注入主模型的极简隐蔽块：最多 2 条、正文约 120 字内。 */
export function buildHiddenThreadsContext(threads: HiddenThread[] | undefined, lifeNumber: number): string {
  const list = (Array.isArray(threads) ? threads : [])
    .filter((t) => isHiddenThreadActive(t, lifeNumber) && t.stage !== 'triggered')
    .sort((a, b) => (a.stage === b.stage ? b.updatedAt - a.updatedAt : a.stage === 'approaching' ? -1 : 1))
    .slice(0, 2);
  if (list.length === 0) return '';
  const lines: string[] = [];
  let used = 0;
  for (const t of list) {
    const stage = t.stage === 'approaching' ? '逼近' : '酝酿';
    let line = `- （${stage}）${clip(t.title, 16)}${t.actor ? '｜' + clip(t.actor, 10) : ''}：${clip(t.detail, 50)}`;
    if (used + line.length > 120) line = line.slice(0, Math.max(0, 120 - used));
    if (!line) break;
    lines.push(line);
    used += line.length;
  }
  if (lines.length === 0) return '';
  const shown = list.slice(0, lines.length);
  const hasBrewing = shown.some((t) => t.stage !== 'approaching');
  const hasApproaching = shown.some((t) => t.stage === 'approaching');
  let guide = '\n严禁直接用旁白剧透这些暗流。';
  if (hasBrewing) guide += '酝酿中的暗线：通过蛛丝马迹、传闻或反常细节自然埋线，不剧透。';
  if (hasApproaching) {
    guide +=
      '逼近中的暗线：近 1~2 回合内通过具体人物出面、盯梢露馅、消息上门或正面交锋落地成戏，不要一直拖着不爆发；一旦在正文显露或爆发，写入 event_updates.add（danger / opportunity / rumor 等合适分类）。';
  }
  return (
    '\n\n【幕后暗流 · 主角暂不知情（仅作伏笔与自然发酵参考）】\n' +
    lines.join('\n') +
    guide
  );
}
