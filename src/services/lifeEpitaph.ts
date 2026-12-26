import type { ApiConfig, MemoryItem, PastLifeRecord } from '../types/game';
import { requestAuxJsonCompletion } from './llmClient';

export const EPITAPH_TEMPERATURE = 0.85;
export const EPITAPH_MAX_TOKENS = 350;
export const EPITAPH_TIMEOUT_MS = 10000;

export interface LifeEpitaphResult {
  epitaphPoem: string;
  folkLegend: string;
}

export interface LifeEpitaphInput {
  lifeNumber: number;
  name: string;
  finalRealm: string;
  finalAge: number;
  causeOfDeath?: string;
  rating?: string;
  summary?: string;
  memories?: Pick<MemoryItem, 'title' | 'content' | 'importance' | 'lifeNumber' | 'supersededBy'>[];
}

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

export function pickEpitaphMemories(
  memories: LifeEpitaphInput['memories'],
  lifeNumber: number
): { title: string; content: string }[] {
  return (memories ?? [])
    .filter((m) => m && m.lifeNumber === lifeNumber && !m.supersededBy)
    .sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0))
    .slice(0, 6)
    .map((m) => ({ title: m.title, content: m.content }));
}

const EPITAPH_SYSTEM_PROMPT =
  '你是文字修仙游戏《凡人百世书》的百世史官。请为刚刚落幕的一世写两样东西：' +
  '一、4 句专属古风挽诗或判词，每句一行；二、一段 60~100 字的百年后江湖野史评价，可以带有后人半真半假的误传或神化。' +
  '只输出一个合法 JSON 对象，不要解释，不要 Markdown 代码块。格式：{"epitaphPoem":"第一句\n第二句\n第三句\n第四句","folkLegend":"60~100字野史"}。';

function splitPoemLines(text: string): string[] {
  return text
    .split(/[\n。！？；;]+/)
    .map((l) => l.replace(/[，,、\s]+$/g, '').trim())
    .filter(Boolean);
}

/** 生成一世判词与野史；失败、超时或格式不合格返回 null，调用方沿用原有本地文案。 */
export async function generateLifeEpitaphWithAI(
  input: LifeEpitaphInput,
  apiConfig: ApiConfig
): Promise<LifeEpitaphResult | null> {
  try {
    const mems = pickEpitaphMemories(input.memories, input.lifeNumber);
    const userPrompt = [
      `【本世】第${input.lifeNumber}世「${input.name}」，终局境界：${input.finalRealm}，享年${input.finalAge}岁。${
        input.causeOfDeath ? '死因：' + clip(input.causeOfDeath, 60) + '。' : ''
      }${input.rating ? '评定：' + input.rating + '。' : ''}`,
      `【生平纪要】${clip(input.summary, 240) || '（无）'}`,
      `【重要记忆】\n${mems.length ? mems.map((m) => `- ${clip(m.title, 24)}：${clip(m.content, 80)}`).join('\n') : '（无）'}`,
      '请只输出 JSON。',
    ].join('\n\n');
    const raw = await requestAuxJsonCompletion<Record<string, unknown>>({
      apiConfig,
      systemPrompt: EPITAPH_SYSTEM_PROMPT,
      userPrompt,
      maxTokens: EPITAPH_MAX_TOKENS,
      temperature: EPITAPH_TEMPERATURE,
      timeoutMs: EPITAPH_TIMEOUT_MS,
    });
    if (!raw || typeof raw !== 'object') return null;
    const poemRaw = typeof raw.epitaphPoem === 'string' ? raw.epitaphPoem : Array.isArray(raw.epitaphPoem) ? raw.epitaphPoem.join('\n') : '';
    const legendRaw = typeof raw.folkLegend === 'string' ? raw.folkLegend : '';
    const lines = splitPoemLines(poemRaw).slice(0, 4);
    const folkLegend = clip(legendRaw, 140);
    if (lines.length < 4 || folkLegend.length < 10) return null;
    return { epitaphPoem: lines.join('\n'), folkLegend };
  } catch {
    return null;
  }
}

export function epitaphFromRecord(record: Pick<PastLifeRecord, 'epitaphPoem' | 'folkLegend'> | undefined | null): LifeEpitaphResult | null {
  if (!record || !record.epitaphPoem) return null;
  return { epitaphPoem: record.epitaphPoem, folkLegend: record.folkLegend ?? '' };
}
