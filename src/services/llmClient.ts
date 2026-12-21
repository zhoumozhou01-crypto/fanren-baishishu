/** 主对话单次输出上限：避免长剧情把末尾 <game_state> 截断 */
export const MAIN_CHAT_MAX_OUTPUT_TOKENS = 4096;

import { clampCardLifespan } from '../data/worldRules';
import type { ApiConfig, ApiProtocol, BackgroundCard } from '../types/game';
import type { ChatMessage } from '../data/systemPrompt';

export interface ApiPreset {
  id: string;
  name: string;
  protocol: ApiProtocol;
  baseUrl: string;
  models: string[];
  note: string;
}

export const API_PRESETS: ApiPreset[] = [
  {
    id: 'grok',
    name: 'xAI Grok',
    protocol: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    models: ['grok-3-mini', 'grok-3', 'grok-2-latest'],
    note: 'OpenAI 兼容协议，文风凌厉适合暗黑仙侠推演',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    note: '性价比极高，中文古典叙事功底扎实',
  },
  {
    id: 'gemini',
    name: 'Google Gemini 原生',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    note: 'Google 原生 SSE 流式协议，超长上下文',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: ['deepseek/deepseek-chat-v3-0324', 'google/gemini-2.5-flash', 'x-ai/grok-3-mini-beta'],
    note: '聚合多厂商大模型，支持跨域直连',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini'],
    note: '官方 OpenAI 协议接口',
  },
  {
    id: 'custom',
    name: '自定义中转站',
    protocol: 'openai',
    baseUrl: 'https://your-relay.example.com/v1',
    models: ['gpt-4o-mini', 'deepseek-chat', 'claude-3-7-sonnet'],
    note: '任意 OpenAI 兼容聚合站或自建反代地址',
  },
];


const HTTP_STATUS_HINTS: Record<number, string> = {
  400: '请求参数或模型名无效，请检查模型 ID 与接口地址是否匹配',
  401: 'API Key 无效或已过期，请核对后重新填写',
  402: '账户余额不足或未开通计费',
  403: '无权限访问该模型，或账号 / 地区受限',
  404: '接口地址或模型 ID 不存在，请检查 Base URL 与模型名',
  405: '请求方式不被接口支持，请检查 Base URL 是否缺少 /v1 等路径',
  408: '请求超时，请稍后重试',
  413: '请求内容过大，超出接口限制',
  422: '请求参数无法处理，请检查模型名与参数',
  429: '请求频率超限或余额 / 额度不足，请稍后再试或检查账户余额',
};

function extractApiErrorMessage(text: string): string {
  const raw = (text || '').trim();
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    const candidates: string[] = [];
    const push = (v: unknown) => {
      if (typeof v === 'string' && v.trim()) candidates.push(v.trim());
    };
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item === 'object') {
          const o = item as Record<string, unknown>;
          push((o.error as Record<string, unknown> | undefined)?.message);
          push(o.message);
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      const o = parsed as Record<string, unknown>;
      const err = o.error;
      if (typeof err === 'string') push(err);
      else if (err && typeof err === 'object') {
        const e = err as Record<string, unknown>;
        push(e.message);
        push(e.status);
        push(e.code);
      }
      push(o.message);
      push(o.detail);
      if (o.detail && typeof o.detail === 'object') push((o.detail as Record<string, unknown>).message);
      push(o.msg);
      push(o.error_description);
    }
    return candidates.length > 0 ? candidates[0].slice(0, 180) : '';
  } catch {
    if (/^\s*</.test(raw)) return '服务器返回了非 JSON 的网页内容，请检查 Base URL 是否正确';
    return raw.replace(/\s+/g, ' ').slice(0, 120);
  }
}

export function formatHttpError(status: number, text: string, statusText = ''): string {
  const hint =
    HTTP_STATUS_HINTS[status] ??
    (status >= 500
      ? '服务端暂时异常，请稍后重试或更换接口'
      : status >= 400
        ? '请求被接口拒绝'
        : statusText || '请求失败');
  const detail = extractApiErrorMessage(text);
  return 'HTTP ' + status + ' · ' + hint + (detail ? '。接口说明：' + detail : '');
}

function trimSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export async function streamCompletion(
  config: ApiConfig,
  systemPrompt: string,
  messages: ChatMessage[],
  onChunk: (fullTextSoFar: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!config.apiKey.trim()) {
    throw new Error('尚未填写 API Key');
  }

  if (config.protocol === 'gemini') {
    return streamGemini(config, systemPrompt, messages, onChunk, signal);
  }
  return streamOpenAI(config, systemPrompt, messages, onChunk, signal);
}

async function streamOpenAI(
  config: ApiConfig,
  systemPrompt: string,
  messages: ChatMessage[],
  onChunk: (fullTextSoFar: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const endpoint = `${trimSlash(config.baseUrl)}/chat/completions`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: config.model.trim(),
      temperature: config.temperature,
      max_tokens: MAIN_CHAT_MAX_OUTPUT_TOKENS,
      stream: true,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
    signal,
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`接口请求失败：${formatHttpError(resp.status, errText, resp.statusText)}`);
  }

  const reader = resp.body?.getReader();
  if (!reader) {
    throw new Error('当前浏览器不支持流式读取响应体');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (dataStr === '[DONE]') continue;
      try {
        const json = JSON.parse(dataStr);
        const delta =
          json?.choices?.[0]?.delta?.content ??
          json?.choices?.[0]?.message?.content ??
          '';
        if (typeof delta === 'string' && delta.length > 0) {
          fullText += delta;
          onChunk(fullText);
        }
      } catch {
        // ignore partial SSE chunks
      }
    }
  }

  return fullText;
}

async function streamGemini(
  config: ApiConfig,
  systemPrompt: string,
  messages: ChatMessage[],
  onChunk: (fullTextSoFar: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const base = trimSlash(config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta');
  const modelId = config.model.trim().replace(/^models\//, '');
  const endpoint = `${base}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(config.apiKey.trim())}`;

  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: config.temperature,
        maxOutputTokens: MAIN_CHAT_MAX_OUTPUT_TOKENS,
      },
    }),
    signal,
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Gemini 接口请求失败：${formatHttpError(resp.status, errText, resp.statusText)}`);
  }

  const reader = resp.body?.getReader();
  if (!reader) {
    throw new Error('当前浏览器不支持流式读取响应体');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const json = JSON.parse(dataStr);
        const parts = json?.candidates?.[0]?.content?.parts;
        if (Array.isArray(parts)) {
          for (const p of parts) {
            if (typeof p?.text === 'string' && p.text.length > 0) {
              fullText += p.text;
              onChunk(fullText);
            }
          }
        }
      } catch {
        // ignore partial SSE chunks
      }
    }
  }

  return fullText;
}

export async function testApiConnection(
  config: ApiConfig
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = performance.now();
  if (!config.apiKey.trim()) {
    return { ok: false, latencyMs: 0, message: '请先输入 API Key。' };
  }
  if (!config.model.trim()) {
    return { ok: false, latencyMs: 0, message: '请填写模型名称。' };
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 18000);
    try {
      if (config.protocol === 'gemini') {
        const base = trimSlash(config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta');
        const modelId = config.model.trim().replace(/^models\//, '');
        const url = `${base}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: '回复两个字：连通' }] }],
            generationConfig: { maxOutputTokens: 16 },
          }),
          signal: controller.signal,
        });
        const latencyMs = Math.round(performance.now() - start);
        if (!resp.ok) {
          const text = await resp.text().catch(() => '');
          return { ok: false, latencyMs, message: formatHttpError(resp.status, text, resp.statusText) };
        }
        return { ok: true, latencyMs, message: `Gemini 原生接口连通成功（${latencyMs} ms）` };
      } else {
        const url = `${trimSlash(config.baseUrl)}/chat/completions`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey.trim()}`,
          },
          body: JSON.stringify({
            model: config.model.trim(),
            max_tokens: 16,
            messages: [{ role: 'user', content: '回复两个字：连通' }],
          }),
          signal: controller.signal,
        });
        const latencyMs = Math.round(performance.now() - start);
        if (!resp.ok) {
          const text = await resp.text().catch(() => '');
          return { ok: false, latencyMs, message: formatHttpError(resp.status, text, resp.statusText) };
        }
        return { ok: true, latencyMs, message: `接口连通成功（${latencyMs} ms）` };
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs,
      message: msg.includes('abort')
        ? '连接超时（18秒），请检查网络或中转站地址。'
        : `请求失败：${msg}（若为 CORS 跨域错误，请改用支持浏览器直连的中转站或 Gemini 原生接口）`,
    };
  }
}

export async function generateBackgroundsWithAI(config: ApiConfig): Promise<BackgroundCard[] | null> {
  if (!config.apiKey.trim()) return null;

  const sys = `你是东方暗黑仙侠文游《凡人百世书》的创角背景生成器。请生成 6 张风格迥异的第一世背景卡，严格返回 JSON 数组，不要输出任何额外解释。
硬性要求：
1. 所有背景卡的 summary 与 openingHook 必须统一使用第二人称「你」来叙述主角，不得使用第三人称「他/她」或角色姓名作旁白主语。
2. 角色寿元上限 initialMaxAge 与初始年龄 initialAge 必须严格符合《凡人百世书》境界寿元体系：凡人/武者境寿元上限 80~100 岁（凡人约 80，三流至一流武者约 80~90，后天约 92，先天约 100）；通灵一重·入门 150 岁；二重·初窥 180 岁；三重·凝神 220 岁；更高境界按对应寿元上限。initialAge 必须小于 initialMaxAge，且通常在 14~45 岁之间。
每项字段：
{"title":"标题","quality":"普通"|"精良"|"稀有"|"传世","initialRealm":"凡人或武者境或通灵一二重","initialAge":16到45的整数,"initialMaxAge":80到165的整数,"gender":"男"|"女","suggestedName":"古风姓名","origin":"出身","faction":"势力","region":"地域(青州/北疆镇妖关/中州/坊市等)","wealth":"初始财物","items":["随身物1","随身物2"],"skills":["初始技艺或功法"],"summary":"40字左右背景简介","openingHook":"35字左右开篇画面"}`;

  try {
    let raw = '';
    await streamCompletion(
      config,
      sys,
      [{ role: 'user', content: '请生成 6 张截然不同的东方古典暗黑仙侠第一世背景卡 JSON 数组。' }],
      (t) => {
        raw = t;
      }
    );
    const cleaned = raw.replace(/^```(?:json)?s*/i, '').replace(/s*```$/i, '').trim();
    const s = cleaned.indexOf('[');
    const e = cleaned.lastIndexOf(']');
    if (s === -1 || e <= s) return null;
    const arr = JSON.parse(cleaned.slice(s, e + 1));
    if (!Array.isArray(arr) || arr.length < 3) return null;
    return arr.slice(0, 6).map((item, idx) => {
      const realm = String(item.initialRealm || '凡人');
      const clamped = clampCardLifespan(realm, Number(item.initialAge) || 18, Number(item.initialMaxAge) || 80);
      return {
      id: `ai-bg-${Date.now()}-${idx}`,
      title: String(item.title || '无名游子'),
      quality: (['普通', '精良', '稀有', '传世'].includes(item.quality) ? item.quality : '精良') as BackgroundCard['quality'],
      initialRealm: realm,
      initialAge: clamped.initialAge,
      initialMaxAge: clamped.initialMaxAge,
      gender: item.gender === '女' ? '女' : '男',
      suggestedName: String(item.suggestedName || '沈砚'),
      origin: String(item.origin || '山野散人'),
      faction: String(item.faction || '无门无派'),
      region: String(item.region || '青州·百草镇'),
      wealth: String(item.wealth || '碎银数两'),
      items: Array.isArray(item.items) ? item.items.map(String) : ['粗布行囊'],
      skills: Array.isArray(item.skills) ? item.skills.map(String) : ['粗浅吐纳'],
      summary: String(item.summary || '生于乱世微末，偶得《凡人百世书》。'),
      openingHook: String(item.openingHook || '暮色苍茫，风起青萍之末。'),
      };
    });
  } catch {
    return null;
  }
}
