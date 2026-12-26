import type { ApiConfig, ImageGenConfig } from '../types/game';
import { fetchWithNativeFallback } from './nativeFetch';

export const DEFAULT_IMAGE_GEN_CONFIG: ImageGenConfig = {
  protocol: 'openai-images',
  keySource: 'custom',
  baseUrl: 'https://api.siliconflow.cn/v1',
  apiKey: '',
  model: 'Kwai-Kolors/Kolors',
  size: '768x1024',
  stylePrompt: '东方古典仙侠水墨厚涂立绘，精致古风服饰，清冷仙侠光影，五官清晰，柔和轮廓光，无文字水印',
};

/** 旧版默认画风前缀（含「暗黑」，易导致 NAI 欠曝发黑），加载时自动迁移为新默认 */
export const LEGACY_DEFAULT_STYLE_PROMPT = '东方古典暗黑仙侠水墨厚涂立绘，精致古风服饰，氛围光影，无文字水印';

/** 英文 Tag 生图模型（NovelAI / FLUX）的默认英文画风 Tag */
export const DEFAULT_TAG_STYLE_PROMPT =
  'anime style, official art, 2d, anime coloring, cel shading, clean lineart, vibrant colors, detailed anime eyes, soft lighting, masterpiece, best quality, very aesthetic, absurdres, no text, no watermark';

/** 上一版英文日系动漫默认画风 Tag，英文 Tag 模型加载时自动换成更强的二次元默认 */
export const PREVIOUS_ANIME_TAG_STYLE_PROMPT =
  'anime style, anime coloring, cel shading, clean lineart, detailed anime eyes, soft lighting, vibrant colors, masterpiece, best quality, very aesthetic, absurdres, no text, no watermark';

/** 旧版英文水墨默认画风 Tag，英文 Tag 模型加载时自动换成纯日系动漫默认 */
export const LEGACY_TAG_STYLE_PROMPT =
  'ink wash illustration style, soft rim lighting, cinematic lighting, misty mountain background, masterpiece, best quality, very aesthetic, no text, no watermark';

/**
 * 生图模型切到 nai / novelai / flux 时：若画风前缀仍是旧的默认中文前缀（或为空），换成英文默认画风 Tag。
 * 用户自己写的内容不动。
 */
export function stylePromptForImageModel(model: string | undefined | null, stylePrompt: string | undefined | null): string {
  const s = typeof stylePrompt === 'string' ? stylePrompt : '';
  if (!isTagStyleImageModel(model)) return s;
  const t = s.trim();
  if (!t || t === DEFAULT_IMAGE_GEN_CONFIG.stylePrompt || t === LEGACY_DEFAULT_STYLE_PROMPT || t === LEGACY_TAG_STYLE_PROMPT || t === PREVIOUS_ANIME_TAG_STYLE_PROMPT) return DEFAULT_TAG_STYLE_PROMPT;
  return s;
}

export function migrateStylePrompt(stylePrompt: string | undefined | null): string {
  if (typeof stylePrompt !== 'string' || !stylePrompt.trim()) return DEFAULT_IMAGE_GEN_CONFIG.stylePrompt;
  if (stylePrompt.trim() === LEGACY_DEFAULT_STYLE_PROMPT) return DEFAULT_IMAGE_GEN_CONFIG.stylePrompt;
  return stylePrompt;
}

/** 判定是否为 Tag 风格生图模型（NovelAI / FLUX 等），此类模型优先使用英文 Tag 提示词 */
export function isTagStyleImageModel(model: string | undefined | null): boolean {
  return /nai|novelai|flux/i.test(model || '');
}

export const IMAGE_GEN_MODEL_PRESETS = [
  'Kwai-Kolors/Kolors',
  'black-forest-labs/FLUX.1-schnell',
  'gpt-image-1',
];

export interface ResolvedImageGenConfig extends ImageGenConfig {
  hasKey: boolean;
}

export function resolveImageGenConfig(apiConfig: ApiConfig): ResolvedImageGenConfig {
  const cfg: ImageGenConfig = {
    ...DEFAULT_IMAGE_GEN_CONFIG,
    ...(apiConfig.imageGen ?? {}),
  };
  cfg.stylePrompt = migrateStylePrompt(cfg.stylePrompt);
  let baseUrl = cfg.baseUrl;
  let apiKey = cfg.apiKey;
  if (cfg.keySource === 'chat') {
    baseUrl = apiConfig.baseUrl;
    apiKey = apiConfig.apiKey;
  } else if (cfg.keySource === 'embedding') {
    if (apiConfig.embedding?.reuseMainCredentials) {
      baseUrl = apiConfig.baseUrl;
      apiKey = apiConfig.apiKey;
    } else {
      baseUrl = apiConfig.embedding?.baseUrl || '';
      apiKey = apiConfig.embedding?.apiKey || '';
    }
  }
  return {
    ...cfg,
    baseUrl: (baseUrl || '').trim(),
    apiKey: (apiKey || '').trim(),
    hasKey: Boolean((apiKey || '').trim()),
  };
}

function buildImagesEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (/\/images\/generations$/i.test(clean)) return clean;
  return `${clean}/images/generations`;
}

function buildChatImageEndpoint(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(clean)) return clean;
  return `${clean}/chat/completions`;
}

function dataUrlByteSize(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return dataUrl.length;
  const b64 = dataUrl.slice(idx + 1);
  return Math.round((b64.length * 3) / 4);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

async function compressDataUrlOrBlob(
  blobOrDataUrl: Blob | string,
  maxWidth = 512
): Promise<{ dataUrl: string; mimeType: string; bytes: number }> {
  let objectUrl: string | null = null;
  try {
    const src =
      typeof blobOrDataUrl === 'string'
        ? blobOrDataUrl
        : (objectUrl = URL.createObjectURL(blobOrDataUrl));
    const img = await loadImageElement(src);
    const w = img.naturalWidth || img.width || maxWidth;
    const h = img.naturalHeight || img.height || maxWidth;
    const scale = w > maxWidth ? maxWidth / w : 1;
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      if (typeof blobOrDataUrl === 'string') {
        return { dataUrl: blobOrDataUrl, mimeType: 'image/png', bytes: dataUrlByteSize(blobOrDataUrl) };
      }
      throw new Error('无法初始化画布');
    }
    ctx.drawImage(img, 0, 0, tw, th);

    let out = canvas.toDataURL('image/webp', 0.8);
    let mime = 'image/webp';
    if (!out.startsWith('data:image/webp')) {
      out = canvas.toDataURL('image/jpeg', 0.8);
      mime = 'image/jpeg';
    }
    if (dataUrlByteSize(out) > 100 * 1024) {
      out = canvas.toDataURL(mime, 0.6);
    }
    return { dataUrl: out, mimeType: mime, bytes: dataUrlByteSize(out) };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取原图失败'));
    reader.readAsDataURL(blob);
  });
}

/** 原图与压缩图完全相同时不必重复保存 */
function pickOriginal(original: string | undefined, compressed: string): string | undefined {
  if (!original || !original.startsWith('data:image/')) return undefined;
  return original === compressed ? undefined : original;
}

async function normalizeAndCompressResult(raw: {
  b64?: string;
  url?: string;
}): Promise<{ dataUrl: string; mimeType: string; bytes: number; isExternalUrl: boolean; originalDataUrl?: string }> {
  if (raw.b64) {
    const src = raw.b64.startsWith('data:image/') ? raw.b64 : `data:image/png;base64,${raw.b64}`;
    try {
      const c = await compressDataUrlOrBlob(src, 512);
      return { ...c, isExternalUrl: false, originalDataUrl: pickOriginal(src, c.dataUrl) };
    } catch {
      return { dataUrl: src, mimeType: 'image/png', bytes: dataUrlByteSize(src), isExternalUrl: false };
    }
  }
  if (raw.url) {
    try {
      const res = await fetchWithNativeFallback(raw.url, undefined, { binary: true });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      const c = await compressDataUrlOrBlob(blob, 512);
      // 原图只用于点开大图；读取失败不影响压缩图与生成流程
      let original: string | undefined;
      try {
        original = pickOriginal(await blobToDataUrl(blob), c.dataUrl);
      } catch {
        original = undefined;
      }
      return { ...c, isExternalUrl: false, originalDataUrl: original };
    } catch {
      // CORS 无法抓取时优雅回退直存 URL，不报错崩溃
      return { dataUrl: raw.url, mimeType: 'url', bytes: raw.url.length, isExternalUrl: true };
    }
  }
  throw new Error('生图接口未返回有效图片数据（缺少 b64_json 或 url）');
}

function extractImageFromChatResponse(json: unknown): { b64?: string; url?: string } {
  const j = json as Record<string, unknown>;
  const choices = Array.isArray(j?.choices) ? (j.choices as Record<string, unknown>[]) : [];
  const msg = (choices[0]?.message ?? {}) as Record<string, unknown>;

  // Some proxies attach images array directly on message
  if (Array.isArray(msg.images) && msg.images.length > 0) {
    const first = msg.images[0] as Record<string, unknown>;
    const imgUrl = (first?.image_url as Record<string, unknown>)?.url ?? first?.url;
    if (typeof imgUrl === 'string' && imgUrl) {
      return imgUrl.startsWith('data:image/') ? { b64: imgUrl } : { url: imgUrl };
    }
    if (typeof first?.b64_json === 'string') return { b64: first.b64_json };
  }

  const content = msg.content;
  if (Array.isArray(content)) {
    for (const part of content as Record<string, unknown>[]) {
      const u = (part?.image_url as Record<string, unknown>)?.url ?? part?.url;
      if (typeof u === 'string' && u) {
        return u.startsWith('data:image/') ? { b64: u } : { url: u };
      }
      if (typeof part?.b64_json === 'string') return { b64: part.b64_json };
    }
  }

  const text = typeof content === 'string' ? content : '';
  const dataUriMatch = text.match(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/);
  if (dataUriMatch) return { b64: dataUriMatch[0] };
  const mdMatch = text.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/);
  if (mdMatch) return { url: mdMatch[1] };
  const urlMatch = text.match(/https?:\/\/[^\s"')\]]+\.(?:png|jpe?g|webp|gif)(?:\?[^\s"')\]]*)?/i)
    ?? text.match(/https?:\/\/[^\s"')\]]+/i);
  if (urlMatch) return { url: urlMatch[0] };

  return {};
}

export interface GeneratedPortraitResult {
  dataUrl: string;
  mimeType: string;
  bytes: number;
  isExternalUrl: boolean;
  durationMs: number;
  /** 生图接口返回的原图（未缩小、未降质），仅用于点开大图；旧记录或外链回退时没有 */
  originalDataUrl?: string;
}

export async function generatePortraitImage(
  apiConfig: ApiConfig,
  prompt: string,
  signal?: AbortSignal
): Promise<GeneratedPortraitResult> {
  const resolved = resolveImageGenConfig(apiConfig);
  if (!resolved.hasKey) {
    throw new Error('尚未配置生图 API Key，请先在「模型设置 → 立绘生图 API 配置」中填写或选择复用密钥。');
  }
  if (!resolved.baseUrl) {
    throw new Error('尚未填写生图接口 Base URL。');
  }
  if (!resolved.model.trim()) {
    throw new Error('尚未填写生图模型 ID。');
  }

  const startedAt = performance.now();
  let res: Response;
  try {
    if (resolved.protocol === 'chat-image') {
      const endpoint = buildChatImageEndpoint(resolved.baseUrl);
      res = await fetchWithNativeFallback(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resolved.apiKey}`,
        },
        body: JSON.stringify({
          model: resolved.model.trim(),
          messages: [
            {
              role: 'user',
              content: isTagStyleImageModel(resolved.model)
              ? `Generate one ancient Chinese fantasy character portrait (suggested size ${resolved.size}): ${prompt}`
              : `请根据以下描述生成一张古风人物立绘（尺寸建议 ${resolved.size}）：${prompt}`,
            },
          ],
        }),
        signal,
      });
    } else {
      const endpoint = buildImagesEndpoint(resolved.baseUrl);
      res = await fetchWithNativeFallback(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resolved.apiKey}`,
        },
        body: JSON.stringify({
          model: resolved.model.trim(),
          prompt,
          size: resolved.size,
          n: 1,
        }),
        signal,
      });
    }
  } catch (err) {
    const msg = (err as Error)?.message || '';
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new Error(`生图请求失败（可能遇到浏览器 CORS 跨域限制或网络异常：${msg || 'Failed to fetch'}）。建议检查 Base URL 是否支持浏览器跨域，或换用支持 CORS 的中转地址。`);
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const brief = errText.slice(0, 180);
    if (res.status === 401 || res.status === 403) {
      throw new Error(`生图接口鉴权失败（HTTP ${res.status}），请检查生图 API Key 是否有效或余额是否充足。${brief}`);
    }
    if (res.status === 404) {
      throw new Error(`生图接口路径不存在（HTTP 404），请确认 Base URL 与协议选择（/images/generations 或对话生图）是否正确。`);
    }
    throw new Error(`生图接口返回异常（HTTP ${res.status}）：${brief || res.statusText}`);
  }

  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!json) {
    throw new Error('生图接口返回的不是合法 JSON。');
  }

  let extracted: { b64?: string; url?: string } = {};
  if (resolved.protocol === 'chat-image') {
    extracted = extractImageFromChatResponse(json);
  } else {
    const arr = Array.isArray(json.data)
      ? (json.data as Record<string, unknown>[])
      : Array.isArray(json.images)
        ? (json.images as Record<string, unknown>[])
        : [];
    const first = arr[0] ?? {};
    if (typeof first.b64_json === 'string' && first.b64_json) {
      extracted = { b64: first.b64_json };
    } else if (typeof first.url === 'string' && first.url) {
      extracted = { url: first.url };
    }
  }

  const compressed = await normalizeAndCompressResult(extracted);
  return {
    ...compressed,
    durationMs: Math.max(1, Math.round(performance.now() - startedAt)),
  };
}

export async function testImageGenConnection(apiConfig: ApiConfig): Promise<{
  ok: boolean;
  message: string;
  previewUrl?: string;
  durationMs?: number;
  bytes?: number;
  isExternalUrl?: boolean;
}> {
  try {
    const resolved = resolveImageGenConfig(apiConfig);
    const prompt = isTagStyleImageModel(resolved.model)
      ? `1boy, male focus, solo, ${DEFAULT_TAG_STYLE_PROMPT}, young man, upper body portrait, clear face, detailed eyes, eastern fantasy outfit, wide sleeves, ribbon, holding sword`
      : `${migrateStylePrompt(resolved.stylePrompt)}，青年剑客半身像，青衫负剑，五官清晰`;
    const result = await generatePortraitImage(apiConfig, prompt);
    const sec = (result.durationMs / 1000).toFixed(1);
    const sizeTip = result.isExternalUrl
      ? '外链直存（受 CORS 限制未压缩）'
      : `已压缩约 ${Math.max(1, Math.round(result.bytes / 1024))} KB`;
    return {
      ok: true,
      message: `生图接口连通正常（耗时 ${sec}s · ${sizeTip}）`,
      previewUrl: result.dataUrl,
      durationMs: result.durationMs,
      bytes: result.bytes,
      isExternalUrl: result.isExternalUrl,
    };
  } catch (err) {
    return {
      ok: false,
      message: (err as Error)?.message || '生图接口测试失败，请检查配置。',
    };
  }
}
