import type { ApiConfig, MidTermRecapEntry, SaveSlot, StoryMessage } from '../types/game';
import { requestAuxJsonCompletion } from './llmClient';
import { stripGameStateForDisplay } from './streamParser';

/** 旧版前情脉络使用的固定短期窗口，仅用于兼容旧字段 aiStoryRecap 的撤回判断 */
export const RECAP_SHORT_WINDOW_TURNS = 10;
export const RECAP_NEW_ROLLED_OUT_TURNS = 8;
export const RECAP_TEMPERATURE = 0.3;
export const RECAP_MAX_TOKENS = 450;
export const RECAP_TIMEOUT_MS = 10000;

/** 新滚出短期窗口、尚未总结的旧回合达到这么多轮时，后台压成一条中期摘要 */
export const MID_TERM_TRIGGER_TURNS = 4;
/** 本世中期摘要达到这么多条时，把最早的一批归档进长期前情 */
export const MID_TERM_ARCHIVE_AT = 15;
export const MID_TERM_ARCHIVE_COUNT = 10;
export const MID_TERM_TIMEOUT_MS = 20000;
export const LONG_TERM_TIMEOUT_MS = 25000;

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

/** 与记忆检索一致：短期原文窗口轮数 = apiConfig.embedding.recentTurns，缺省 6 */
export function shortWindowTurns(apiConfig?: Pick<ApiConfig, 'embedding'> | null): number {
  const n = apiConfig?.embedding?.recentTurns;
  if (typeof n === 'number' && Number.isFinite(n) && n >= 0) return Math.floor(n);
  return 6;
}

export interface LifeTurnPair {
  turnId: string;
  /** 本世第几回合，开篇为第 1 回合 */
  turnIndex: number;
  action: string;
  narrative: string;
}

/** 当前一世的回合（转生会清空 messages，因此 messages 里的正文都属于当前世） */
export function lifeTurnPairs(messages: StoryMessage[] | undefined): LifeTurnPair[] {
  const list = messages ?? [];
  const out: LifeTurnPair[] = [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (m.role !== 'assistant') continue;
    const prev = list[i - 1];
    out.push({
      turnId: m.id,
      turnIndex: out.length + 1,
      action: m.rawAction || (prev && prev.role === 'user' ? prev.content : ''),
      narrative: stripGameStateForDisplay(m.content || ''),
    });
  }
  return out;
}

export function currentLifeRecaps(save: Pick<SaveSlot, 'midTermRecaps' | 'state'>): MidTermRecapEntry[] {
  const life = save.state?.lifeNumber;
  return (Array.isArray(save.midTermRecaps) ? save.midTermRecaps : [])
    .filter((e) => e && typeof e.summary === 'string' && (typeof e.lifeNumber !== 'number' || e.lifeNumber === life))
    .slice()
    .sort((a, b) => a.fromTurn - b.fromTurn || a.toTurn - b.toTurn);
}

/** 旧版 aiStoryRecap 覆盖的是最早的若干个已滚出回合，即本世第 1 ~ aiRecapUpToTurnCount 回合 */
function legacyCoveredUpTo(save: Pick<SaveSlot, 'aiStoryRecap' | 'aiRecapUpToTurnCount'>): number {
  if (typeof save.aiStoryRecap !== 'string' || !save.aiStoryRecap.trim()) return 0;
  return typeof save.aiRecapUpToTurnCount === 'number' && save.aiRecapUpToTurnCount > 0
    ? Math.floor(save.aiRecapUpToTurnCount)
    : 0;
}

function isCovered(save: SaveSlot, turn: LifeTurnPair): boolean {
  if (turn.turnIndex <= legacyCoveredUpTo(save)) return true;
  if (
    typeof save.longTermRecap === 'string' &&
    save.longTermRecap.trim() &&
    typeof save.longTermRecapToTurn === 'number' &&
    turn.turnIndex <= save.longTermRecapToTurn
  ) {
    return true;
  }
  for (const e of currentLifeRecaps(save)) {
    if (Array.isArray(e.turnIds) && e.turnIds.length > 0) {
      if (e.turnIds.includes(turn.turnId)) return true;
    } else if (turn.turnIndex >= e.fromTurn && turn.turnIndex <= e.toTurn) {
      return true;
    }
  }
  return false;
}

/** 已滚出短期原文窗口、且尚未被任何前情摘要覆盖的旧回合 */
export function unsummarizedRolledOutTurns(save: SaveSlot, windowTurns: number): LifeTurnPair[] {
  const pairs = lifeTurnPairs(save.messages);
  const rolledEnd = Math.max(0, pairs.length - Math.max(0, windowTurns));
  return pairs.slice(0, rolledEnd).filter((p) => !isCovered(save, p));
}

export function shouldSummarizeMidTerm(save: SaveSlot, windowTurns: number): boolean {
  return unsummarizedRolledOutTurns(save, windowTurns).length >= MID_TERM_TRIGGER_TURNS;
}

export function shouldArchiveMidTerm(save: Pick<SaveSlot, 'midTermRecaps' | 'state'>): boolean {
  return currentLifeRecaps(save).length >= MID_TERM_ARCHIVE_AT;
}

function newId(prefix: string): string {
  return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

const MID_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的前情整理员。请把给出的若干旧回合剧情压成 1 条 60~90 字的中期前情摘要。' +
  '重点留住：关键事件结果、恩怨、未了伏笔、重要人物与宝物线索。按时间先后，用第三人称客观叙述，不评价、不续写。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。格式：{"summary":"60~90字摘要"}。';

export interface MidTermSummaryResult {
  entry: MidTermRecapEntry;
  /** 本次总结涉及的回合 ID，写回前用于确认这些回合仍在 */
  turnIds: string[];
}

/**
 * 把已滚出短期窗口、尚未总结的旧回合压成一条中期摘要。
 * manual=false：不足 4 轮时不调用；manual=true：只要有 1 轮就总结。
 * 失败或超时返回 null。
 */
export async function summarizeMidTermWithAI(params: {
  save: SaveSlot;
  apiConfig: ApiConfig;
  manual?: boolean;
}): Promise<MidTermSummaryResult | null> {
  try {
    const windowTurns = shortWindowTurns(params.apiConfig);
    const pending = unsummarizedRolledOutTurns(params.save, windowTurns);
    if (pending.length === 0) return null;
    if (!params.manual && pending.length < MID_TERM_TRIGGER_TURNS) return null;
    const userPrompt = [
      '【待总结的旧回合（已滚出最近 ' + windowTurns + ' 轮短期原文）】\n' +
        pending
          .map((p) => '第' + p.turnIndex + '回合 行动「' + (clip(p.action, 40) || '（开篇）') + '」：' + clip(p.narrative, 320))
          .join('\n'),
      '请只输出 JSON。',
    ].join('\n\n');
    const raw = await requestAuxJsonCompletion<Record<string, unknown>>({
      apiConfig: params.apiConfig,
      systemPrompt: MID_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 320,
      temperature: RECAP_TEMPERATURE,
      timeoutMs: MID_TERM_TIMEOUT_MS,
      thinkingMode: 'off',
    });
    if (!raw || typeof raw !== 'object') return null;
    const text = typeof raw.summary === 'string' ? raw.summary : typeof raw.recap === 'string' ? raw.recap : '';
    let summary = text.replace(/\s+/g, ' ').trim();
    if (summary.length < 12) return null;
    if (summary.length > 110) summary = summary.slice(0, 109) + '。';
    const turnIds = pending.map((p) => p.turnId);
    return {
      entry: {
        id: newId('mid'),
        lifeNumber: params.save.state.lifeNumber,
        fromTurn: pending[0].turnIndex,
        toTurn: pending[pending.length - 1].turnIndex,
        summary,
        createdAt: Date.now(),
        turnIds,
      },
      turnIds,
    };
  } catch {
    return null;
  }
}

/** 手动触发：把当前已滚出短期窗口但尚未总结的 1~N 轮旧回合立即压成一条中期摘要 */
export function summarizeRolledOutTurnsManually(params: {
  save: SaveSlot;
  apiConfig: ApiConfig;
}): Promise<MidTermSummaryResult | null> {
  return summarizeMidTermWithAI({ ...params, manual: true });
}

/** 写回前确认：这些回合仍在当前存档、仍属于本世，且仍在短期窗口之外 */
export function midTermResultStillApplicable(
  latest: SaveSlot,
  result: MidTermSummaryResult,
  windowTurns: number
): boolean {
  if (latest.state.lifeNumber !== result.entry.lifeNumber) return false;
  const pairs = lifeTurnPairs(latest.messages);
  const rolledEnd = Math.max(0, pairs.length - Math.max(0, windowTurns));
  const rolledIds = new Set(pairs.slice(0, rolledEnd).map((p) => p.turnId));
  if (!result.turnIds.every((id) => rolledIds.has(id))) return false;
  const existing = new Set(currentLifeRecaps(latest).flatMap((e) => e.turnIds ?? []));
  if (result.turnIds.some((id) => existing.has(id))) return false;
  return true;
}

export function appendMidTermRecap(latest: SaveSlot, entry: MidTermRecapEntry): MidTermRecapEntry[] {
  const prev = Array.isArray(latest.midTermRecaps) ? latest.midTermRecaps : [];
  return [...prev, entry].sort((a, b) =>
    a.lifeNumber !== b.lifeNumber ? a.lifeNumber - b.lifeNumber : a.fromTurn - b.fromTurn
  );
}

const LONG_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的前情整理员。请把已有的长期前情大纲与最早的若干条中期分段摘要，合并浓缩成一段 200~280 字的《长期前情大纲》。' +
  '重点留住：主线走向、关键恩怨、未了伏笔、重要宝物线索、人物关系转折。按时间先后，用第三人称客观叙述，不评价、不续写。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。格式：{"recap":"200~280字长期前情大纲"}。';

export interface LongTermArchiveResult {
  longTermRecap: string;
  longTermRecapToTurn: number;
  archivedIds: string[];
  lifeNumber: number;
}

/** 本世中期摘要 >= 15 条时，把最早 10 条合并进长期前情。失败返回 null，调用方保留中期摘要。 */
export async function archiveMidTermRecapsWithAI(params: {
  save: SaveSlot;
  apiConfig: ApiConfig;
}): Promise<LongTermArchiveResult | null> {
  try {
    const recaps = currentLifeRecaps(params.save);
    if (recaps.length < MID_TERM_ARCHIVE_AT) return null;
    const earliest = recaps.slice(0, MID_TERM_ARCHIVE_COUNT);
    const prevLong = (params.save.longTermRecap || '').trim();
    const legacy =
      !prevLong && legacyCoveredUpTo(params.save) > 0 ? (params.save.aiStoryRecap || '').trim() : '';
    const userPrompt = [
      '【已有长期前情大纲】\n' + (prevLong || legacy || '（无）'),
      '【最早的 ' + earliest.length + ' 条中期分段摘要】\n' +
        earliest.map((e) => '第' + e.fromTurn + '~' + e.toTurn + '回合：' + clip(e.summary, 160)).join('\n'),
      '请只输出 JSON。',
    ].join('\n\n');
    const raw = await requestAuxJsonCompletion<Record<string, unknown>>({
      apiConfig: params.apiConfig,
      systemPrompt: LONG_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: 700,
      temperature: RECAP_TEMPERATURE,
      timeoutMs: LONG_TERM_TIMEOUT_MS,
      thinkingMode: 'off',
    });
    if (!raw || typeof raw !== 'object') return null;
    const text = typeof raw.recap === 'string' ? raw.recap : typeof raw.summary === 'string' ? raw.summary : '';
    let recap = text.replace(/\s+/g, ' ').trim();
    if (recap.length < 40) return null;
    if (recap.length > 320) recap = recap.slice(0, 319) + '。';
    const prevTo = typeof params.save.longTermRecapToTurn === 'number' ? params.save.longTermRecapToTurn : 0;
    const legacyTo = legacy ? legacyCoveredUpTo(params.save) : 0;
    return {
      longTermRecap: recap,
      longTermRecapToTurn: Math.max(prevTo, legacyTo, ...earliest.map((e) => e.toTurn)),
      archivedIds: earliest.map((e) => e.id),
      lifeNumber: params.save.state.lifeNumber,
    };
  } catch {
    return null;
  }
}

/** 归档成功后才移除被合并的中期摘要；若这些摘要已被删除或改动则放弃本次结果 */
export function applyLongTermArchive(latest: SaveSlot, result: LongTermArchiveResult): Partial<SaveSlot> | null {
  if (latest.state.lifeNumber !== result.lifeNumber) return null;
  const ids = new Set((latest.midTermRecaps ?? []).map((e) => e.id));
  if (!result.archivedIds.every((id) => ids.has(id))) return null;
  const archived = new Set(result.archivedIds);
  return {
    longTermRecap: result.longTermRecap,
    longTermRecapToTurn: result.longTermRecapToTurn,
    midTermRecaps: (latest.midTermRecaps ?? []).filter((e) => !archived.has(e.id)),
  };
}

/** 已滚出短期窗口的旧回合数（旧版固定窗口 10，仅供旧字段使用） */
export function rolledOutTurnCount(save: Pick<SaveSlot, 'messages'>): number {
  const turns = lifeTurnPairs(save.messages ?? []).length;
  return Math.max(0, turns - RECAP_SHORT_WINDOW_TURNS);
}

export function shouldCompactOldHistory(save: SaveSlot): boolean {
  const turns = lifeTurnPairs(save.messages ?? []).length;
  if (turns <= RECAP_SHORT_WINDOW_TURNS) return false;
  const rolled = turns - RECAP_SHORT_WINDOW_TURNS;
  const done = typeof save.aiRecapUpToTurnCount === 'number' ? save.aiRecapUpToTurnCount : 0;
  return rolled - done >= RECAP_NEW_ROLLED_OUT_TURNS;
}

export interface RecapResult {
  recap: string;
  upToTurnCount: number;
}

/**
 * 撤回后：若前情摘要覆盖的旧回合数超过当前仍滚出窗口的回合数，说明摘要可能含有已撤回或已回到近期窗口的内容，丢弃摘要。
 */
export function dropStaleRecapAfterUndo<T extends Pick<SaveSlot, 'messages' | 'aiStoryRecap' | 'aiRecapUpToTurnCount'>>(
  save: T
): Pick<T, 'aiStoryRecap' | 'aiRecapUpToTurnCount'> {
  const covered = typeof save.aiRecapUpToTurnCount === 'number' ? save.aiRecapUpToTurnCount : 0;
  if (!save.aiStoryRecap) return { aiStoryRecap: save.aiStoryRecap, aiRecapUpToTurnCount: save.aiRecapUpToTurnCount };
  if (covered > rolledOutTurnCount(save)) {
    return { aiStoryRecap: undefined, aiRecapUpToTurnCount: undefined };
  }
  return { aiStoryRecap: save.aiStoryRecap, aiRecapUpToTurnCount: save.aiRecapUpToTurnCount };
}

/**
 * 撤回 / 重新生成后处理分段前情：
 * - 中期摘要若覆盖了被撤回的回合（按回合 ID，缺失时按回合序号），移除该条；
 * - 长期前情若覆盖到被撤回的回合，则清空长期前情。
 */
export function dropMidTermRecapsAfterUndo(
  save: Pick<SaveSlot, 'messages' | 'state' | 'midTermRecaps' | 'longTermRecap' | 'longTermRecapToTurn'>,
  remainingMessages: StoryMessage[],
  undoneTurnId: string | null
): Pick<SaveSlot, 'midTermRecaps' | 'longTermRecap' | 'longTermRecapToTurn'> {
  const remaining = lifeTurnPairs(remainingMessages);
  const remainingIds = new Set(remaining.map((p) => p.turnId));
  const remainingCount = remaining.length;
  const before = lifeTurnPairs(save.messages);
  const undone = undoneTurnId ? before.find((p) => p.turnId === undoneTurnId) : undefined;
  const undoneIndex = undone ? undone.turnIndex : remainingCount + 1;

  let midTermRecaps = save.midTermRecaps;
  if (Array.isArray(save.midTermRecaps)) {
    midTermRecaps = save.midTermRecaps.filter((e) => {
      if (!e) return false;
      if (e.lifeNumber !== save.state.lifeNumber) return true;
      if (Array.isArray(e.turnIds) && e.turnIds.length > 0) {
        if (undoneTurnId && e.turnIds.includes(undoneTurnId)) return false;
        if (e.turnIds.some((id) => !remainingIds.has(id))) return false;
        return true;
      }
      if (e.toTurn >= undoneIndex) return false;
      if (e.toTurn > remainingCount) return false;
      return true;
    });
  }

  let longTermRecap = save.longTermRecap;
  let longTermRecapToTurn = save.longTermRecapToTurn;
  if (typeof longTermRecap === 'string' && longTermRecap.trim()) {
    const to = typeof longTermRecapToTurn === 'number' ? longTermRecapToTurn : 0;
    if (to > 0 && (to >= undoneIndex || to > remainingCount)) {
      longTermRecap = undefined;
      longTermRecapToTurn = undefined;
    }
  }
  return { midTermRecaps, longTermRecap, longTermRecapToTurn };
}
