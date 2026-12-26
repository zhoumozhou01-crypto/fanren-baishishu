import type { ApiConfig, SaveSlot, StoryMessage } from '../types/game';
import { requestAuxJsonCompletion } from './llmClient';

export const RECAP_SHORT_WINDOW_TURNS = 10;
export const RECAP_NEW_ROLLED_OUT_TURNS = 8;
export const RECAP_TEMPERATURE = 0.3;
export const RECAP_MAX_TOKENS = 450;
export const RECAP_TIMEOUT_MS = 10000;

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

interface TurnPair {
  turnId: string;
  action: string;
  narrative: string;
}

function lifeTurnPairs(messages: StoryMessage[]): TurnPair[] {
  const out: TurnPair[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'assistant') continue;
    const prev = messages[i - 1];
    out.push({
      turnId: m.id,
      action: m.rawAction || (prev && prev.role === 'user' ? prev.content : ''),
      narrative: m.content,
    });
  }
  return out;
}

/** 已滚出短期窗口的旧回合数 */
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

const RECAP_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的前情整理员。请把已有的前情脉络与新滚出短期窗口的旧回合，融合成一段 150~220 字的高密度《本世前情脉络》。' +
  '重点留住：关键恩怨、未了伏笔、重要宝物线索、人物关系转折。按时间先后，用第三人称客观叙述，不评价、不续写。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。格式：{"recap":"150~220字前情脉络"}。';

/** 后台精炼早年剧情。失败或超时返回 null，调用方继续使用本地摘要。 */
export async function compactOldHistoryWithAI(params: {
  save: SaveSlot;
  apiConfig: ApiConfig;
}): Promise<RecapResult | null> {
  try {
    const pairs = lifeTurnPairs(params.save.messages ?? []);
    const rolled = Math.max(0, pairs.length - RECAP_SHORT_WINDOW_TURNS);
    if (rolled <= 0) return null;
    const done = Math.min(typeof params.save.aiRecapUpToTurnCount === 'number' ? params.save.aiRecapUpToTurnCount : 0, rolled);
    const fresh = pairs.slice(done, rolled);
    if (fresh.length === 0) return null;
    const prev = (params.save.aiStoryRecap || '').trim();
    const userPrompt = [
      `【已有前情脉络】\n${prev || '（无）'}`,
      `【新滚出窗口的旧回合】\n${fresh
        .map((p, i) => `${done + i + 1}. 行动「${clip(p.action, 40) || '（开篇）'}」：${clip(p.narrative, 260)}`)
        .join('\n')}`,
      '请只输出 JSON。',
    ].join('\n\n');
    const raw = await requestAuxJsonCompletion<Record<string, unknown>>({
      apiConfig: params.apiConfig,
      systemPrompt: RECAP_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: RECAP_MAX_TOKENS,
      temperature: RECAP_TEMPERATURE,
      timeoutMs: RECAP_TIMEOUT_MS,
    });
    if (!raw || typeof raw !== 'object') return null;
    const text = typeof raw.recap === 'string' ? raw.recap : typeof raw.summary === 'string' ? raw.summary : '';
    let recap = text.replace(/\s+/g, ' ').trim();
    if (recap.length < 30) return null;
    if (recap.length > 260) recap = recap.slice(0, 259) + '。';
    return { recap, upToTurnCount: rolled };
  } catch {
    return null;
  }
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
