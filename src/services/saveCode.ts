import type { MemoryEdge, MemoryItem, SaveSlot } from '../types/game';
import { stripPortraitsForExport } from './npcBook';
import { fetchWithNativeFallback } from './nativeFetch';
import type { SaveBundleEntry } from './storage';

const UPLOAD_TIMEOUT_MS = 9000;
const CODE_PREFIXES = ['B1', 'D1', 'P1', 'S1'] as const;
type CodePrefix = (typeof CODE_PREFIXES)[number];

const DROP_KEYS = new Set([
  'apiConfig',
  'apiKey',
  'api_key',
  'embedding',
  'embeddingModel',
  'portraits',
]);

export interface SaveCodeUploadResult {
  code: string;
  provider: string;
  bytes: number;
}

function scrubForSaveCode(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .map((item) => scrubForSaveCode(item))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) return undefined;
    return value;
  }
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (DROP_KEYS.has(key)) continue;
    const next = scrubForSaveCode(child);
    if (next === undefined) continue;
    out[key] = next;
  }
  return out;
}

function portableMemories(memories: MemoryItem[]): unknown[] {
  return memories.map((item) => scrubForSaveCode(item));
}

/** 单条存档的短码载荷：沿用 fanren-baishishu-save-v1，去掉密钥、向量和立绘，紧凑 JSON。 */
export function buildSaveCodePayload(
  slot: SaveSlot,
  memories: MemoryItem[] = [],
  relations: MemoryEdge[] = []
): string {
  const payload = scrubForSaveCode({
    schema: 'fanren-baishishu-save-v1',
    exportedAt: new Date().toISOString(),
    save: stripPortraitsForExport(slot),
    memories: portableMemories(memories),
    relations: relations.map((edge) => ({ ...edge })),
  });
  return JSON.stringify(payload);
}

/** 全部存档的短码载荷：沿用 fanren-baishishu-saves-bundle-v1，不含 apiConfig、向量和立绘。 */
export function buildAllSavesCodePayload(entries: SaveBundleEntry[]): string {
  const payload = scrubForSaveCode({
    schema: 'fanren-baishishu-saves-bundle-v1',
    exportedAt: new Date().toISOString(),
    saves: entries.map((entry) => ({
      save: stripPortraitsForExport(entry.save),
      memories: portableMemories(entry.memories || []),
      relations: (entry.relations || []).map((edge) => ({ ...edge })),
    })),
  });
  return JSON.stringify(payload);
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = UPLOAD_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchWithNativeFallback(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** dpaste 限制大约每秒 1 次，碰到 429 时稍等再试，避免刚上传就取不回。 */
async function fetchWithRetry(url: string, init: RequestInit, timeoutMs = UPLOAD_TIMEOUT_MS): Promise<Response> {
  let last: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await fetchWithTimeout(url, init, timeoutMs);
    if (res.status !== 429 && res.status !== 503) return res;
    last = res;
    await sleep(1200);
  }
  return last as Response;
}

function assertKey(key: string): string {
  const cleaned = key.trim();
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(cleaned)) {
    throw new Error('存档码格式有误');
  }
  return cleaned;
}

async function uploadBytebin(json: string): Promise<string> {
  const res = await fetchWithRetry('https://bytebin.lucko.me/post', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'fanren-baishishu-save-code',
    },
    body: json,
  });
  if (!res.ok) throw new Error('bytebin upload failed');
  const data = (await res.json()) as { key?: unknown };
  if (!data || typeof data.key !== 'string') throw new Error('bytebin key missing');
  return 'B1-' + assertKey(data.key);
}

async function uploadDpaste(json: string): Promise<string> {
  const body = new URLSearchParams();
  body.set('content', json);
  body.set('expiry_days', '30');
  body.set('syntax', 'json');
  const res = await fetchWithRetry('https://dpaste.com/api/v2/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'fanren-baishishu-save-code',
    },
    body: body.toString(),
  });
  if (!res.ok) throw new Error('dpaste upload failed');
  const text = (await res.text()).trim();
  const location = res.headers.get('location') || text;
  const match = location.match(/dpaste\.com\/([A-Za-z0-9]+)/i) || text.match(/dpaste\.com\/([A-Za-z0-9]+)/i);
  const id = match?.[1] || (/^[A-Za-z0-9]+$/.test(text) ? text : '');
  if (!id) throw new Error('dpaste id missing');
  return 'D1-' + assertKey(id);
}

async function uploadPastesDev(json: string): Promise<string> {
  const res = await fetchWithRetry('https://api.pastes.dev/post', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'fanren-baishishu-save-code',
    },
    body: json,
  });
  if (!res.ok) throw new Error('pastes.dev upload failed');
  const data = (await res.json()) as { key?: unknown };
  const location = res.headers.get('location') || '';
  const key = typeof data?.key === 'string' ? data.key : location;
  if (!key) throw new Error('pastes.dev key missing');
  return 'S1-' + assertKey(key);
}

async function uploadPasteRs(json: string): Promise<string> {
  const res = await fetchWithRetry('https://paste.rs/', {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'User-Agent': 'fanren-baishishu-save-code',
    },
    body: json,
  });
  if (!res.ok) throw new Error('paste.rs upload failed');
  const text = (await res.text()).trim();
  const match = text.match(/paste\.rs\/([A-Za-z0-9]+)/i);
  const id = match?.[1] || '';
  if (!id) throw new Error('paste.rs id missing');
  return 'P1-' + assertKey(id);
}

async function uploadJsonAsCode(json: string): Promise<SaveCodeUploadResult> {
  const bytes = utf8Bytes(json);
  const attempts: Array<{ provider: string; run: () => Promise<string> }> = [
    { provider: 'bytebin', run: () => uploadBytebin(json) },
    { provider: 'dpaste', run: () => uploadDpaste(json) },
    { provider: 'pastes.dev', run: () => uploadPastesDev(json) },
    { provider: 'paste.rs', run: () => uploadPasteRs(json) },
  ];
  for (const attempt of attempts) {
    try {
      const code = await attempt.run();
      return { code, provider: attempt.provider, bytes };
    } catch {
      // 当前通道失败或超时，换下一个免费通道
    }
  }
  throw new Error('存档码生成失败：云端暂时连不上，请稍后再试');
}

export async function uploadSaveAsCode(
  slot: SaveSlot,
  memories: MemoryItem[] = [],
  relations: MemoryEdge[] = []
): Promise<SaveCodeUploadResult> {
  return uploadJsonAsCode(buildSaveCodePayload(slot, memories, relations));
}

export async function uploadAllSavesAsCode(entries: SaveBundleEntry[]): Promise<SaveCodeUploadResult> {
  if (!entries.length) throw new Error('没有可生成存档码的存档');
  return uploadJsonAsCode(buildAllSavesCodePayload(entries));
}

function parseCode(raw: string): { prefix: CodePrefix; key: string } {
  const text = String(raw ?? '').trim().replace(/\s+/g, '');
  const match = text.match(/^(B1|D1|P1|S1)-([A-Za-z0-9_-]+)$/i);
  if (!match) throw new Error('存档码格式有误');
  const prefix = match[1].toUpperCase() as CodePrefix;
  return { prefix, key: assertKey(match[2]) };
}

function looksLikeSavePayload(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const obj = value as { schema?: unknown; save?: unknown; saves?: unknown; state?: unknown; messages?: unknown };
  if (obj.schema === 'fanren-baishishu-save-v1' && obj.save && typeof obj.save === 'object') return true;
  if (obj.schema === 'fanren-baishishu-saves-bundle-v1' && Array.isArray(obj.saves)) return true;
  if (obj.state && typeof obj.state === 'object' && Array.isArray(obj.messages)) return true;
  return false;
}

async function downloadText(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetchWithRetry(url, {
      method: 'GET',
      headers: { 'User-Agent': 'fanren-baishishu-save-code' },
    });
  } catch {
    throw new Error('存档码已失效或网络不通');
  }
  if (!res.ok) throw new Error('存档码已失效或网络不通');
  return await res.text();
}

export async function fetchSaveByCode(code: string): Promise<unknown> {
  const parsedCode = parseCode(code);
  let text = '';
  if (parsedCode.prefix === 'B1') {
    text = await downloadText('https://bytebin.lucko.me/' + encodeURIComponent(parsedCode.key));
  } else if (parsedCode.prefix === 'D1') {
    text = await downloadText('https://dpaste.com/' + encodeURIComponent(parsedCode.key) + '.txt');
  } else if (parsedCode.prefix === 'S1') {
    text = await downloadText('https://api.pastes.dev/' + encodeURIComponent(parsedCode.key));
  } else {
    text = await downloadText('https://paste.rs/' + encodeURIComponent(parsedCode.key));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('存档码已失效或网络不通');
  }
  if (!looksLikeSavePayload(parsed)) {
    throw new Error('存档码内容不是有效存档');
  }
  return scrubForSaveCode(parsed);
}
