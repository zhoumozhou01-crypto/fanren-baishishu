import { API_PRESETS } from './llmClient';
import { DEFAULT_EMBEDDING_CONFIG, EMBEDDING_PRESETS } from './memoryRag';
import { DEFAULT_IMAGE_GEN_CONFIG } from './imageGenClient';
import type {
  ApiConfig,
  ApiPresetProfile,
  EmbeddingConfig,
  EmbeddingPresetProfile,
  ImageGenConfig,
  ImageGenKeySource,
  ImageGenProfile,
  ImageGenProtocol,
  ThinkingMode,
} from '../types/game';

/**
 * 「模型与 API 配置中心」各渠道预设的独立档案。
 * 切换预设前先把当前填写内容存进旧预设的档案，切入新预设时若已有档案则原样恢复，
 * 从未配置过的预设才使用它的初始默认值（apiKey 置空）。
 */

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function normalizeThinking(v: unknown): ThinkingMode {
  return v === 'off' || v === 'low' || v === 'high' ? v : 'default';
}

// ---------------------------------------------------------------- 对话模型

export function snapshotChatProfile(cfg: ApiConfig): ApiPresetProfile {
  return {
    protocol: cfg.protocol === 'gemini' ? 'gemini' : 'openai',
    baseUrl: str(cfg.baseUrl),
    apiKey: str(cfg.apiKey),
    model: str(cfg.model),
    temperature: typeof cfg.temperature === 'number' && Number.isFinite(cfg.temperature) ? cfg.temperature : 0.7,
    ...(cfg.presetProfiles?.[cfg.presetId]?.temperatureCustomized ? { temperatureCustomized: true } : {}),
    disableStreaming: Boolean(cfg.disableStreaming),
    thinkingMode: normalizeThinking(cfg.thinkingMode),
  };
}

function sanitizeChatProfiles(raw: unknown): Record<string, ApiPresetProfile> {
  const out: Record<string, ApiPresetProfile> = {};
  if (!isRecord(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!id || !isRecord(v)) continue;
    out[id] = {
      protocol: v.protocol === 'gemini' ? 'gemini' : 'openai',
      baseUrl: str(v.baseUrl),
      apiKey: str(v.apiKey),
      model: str(v.model),
      temperature: typeof v.temperature === 'number' && Number.isFinite(v.temperature) ? v.temperature : 0.7,
      ...(v.temperatureCustomized === true ? { temperatureCustomized: true } : {}),
      disableStreaming: Boolean(v.disableStreaming),
      thinkingMode: normalizeThinking(v.thinkingMode),
    };
  }
  return out;
}

/**
 * 加载 / 保存时：整理已有档案，并把当前正在使用的配置同步写入 presetProfiles[当前 presetId]，
 * 保证老用户升级后当前填好的 Key、网址和模型名不丢失。当前配置是生效配置，以它为准。
 */
export function migrateChatProfiles(cfg: ApiConfig): ApiConfig {
  const profiles = sanitizeChatProfiles(cfg.presetProfiles);
  const id = str(cfg.presetId) || 'grok';
  profiles[id] = snapshotChatProfile(cfg);
  return { ...cfg, presetProfiles: profiles };
}

export function switchChatPreset(cfg: ApiConfig, targetId: string): ApiConfig {
  if (!targetId || targetId === cfg.presetId) return cfg;
  const target = API_PRESETS.find((p) => p.id === targetId);
  if (!target) return cfg;
  const profiles = { ...(cfg.presetProfiles ?? {}) };
  profiles[cfg.presetId] = snapshotChatProfile(cfg);
  const saved = profiles[targetId];
  if (saved) {
    const savedTemp = saved.temperature ?? cfg.temperature;
    const deepseekTarget = targetId === 'deepseek' || /deepseek/i.test(saved.model || '');
    const useDeepSeekDefault =
      deepseekTarget && saved.temperatureCustomized !== true && savedTemp === 0.7;
    return {
      ...cfg,
      presetId: targetId,
      protocol: saved.protocol,
      baseUrl: saved.baseUrl,
      apiKey: saved.apiKey,
      model: saved.model,
      temperature: useDeepSeekDefault ? 1.3 : savedTemp,
      disableStreaming: Boolean(saved.disableStreaming),
      thinkingMode: normalizeThinking(saved.thinkingMode),
      presetProfiles: profiles,
    };
  }
  const freshModel = target.models[0] || cfg.model;
  const freshDeepSeek = target.id === 'deepseek' || /deepseek/i.test(freshModel);
  return {
    ...cfg,
    presetId: targetId,
    protocol: target.protocol,
    baseUrl: target.baseUrl,
    apiKey: '',
    model: freshModel,
    ...(freshDeepSeek ? { temperature: 1.3 } : {}),
    presetProfiles: profiles,
  };
}

/** 用户亲手改过当前预设的温度后做标记，之后切换回来不再改成 DeepSeek 默认温度。 */
export function markChatTemperatureCustomized(cfg: ApiConfig, temperature: number): ApiConfig {
  const profiles = { ...(cfg.presetProfiles ?? {}) };
  const id = cfg.presetId || 'grok';
  const base = profiles[id] ?? snapshotChatProfile(cfg);
  profiles[id] = { ...base, temperature, temperatureCustomized: true };
  return { ...cfg, temperature, presetProfiles: profiles };
}

/** 选中 DeepSeek 模型且当前预设没有自定义温度时，默认 1.30。已自定义的温度不覆盖。 */
export function applyDeepSeekTemperatureDefault(cfg: ApiConfig, model: string): ApiConfig {
  const next = { ...cfg, model };
  if (!/deepseek/i.test(model || '')) return next;
  const profile = cfg.presetProfiles?.[cfg.presetId];
  if (profile?.temperatureCustomized) return next;
  if (cfg.temperature !== 0.7) return next;
  return { ...next, temperature: 1.3 };
}

/** 「清空（切回离线试玩）」：仅清空当前选中预设的 apiKey */
export function clearCurrentChatKey(cfg: ApiConfig): ApiConfig {
  const profiles = { ...(cfg.presetProfiles ?? {}) };
  if (profiles[cfg.presetId]) {
    profiles[cfg.presetId] = { ...profiles[cfg.presetId], apiKey: '' };
  }
  return { ...cfg, apiKey: '', presetProfiles: profiles };
}

// ---------------------------------------------------------------- 向量记忆

function snapshotEmbProfile(emb: EmbeddingConfig): EmbeddingPresetProfile {
  return {
    protocol: emb.protocol === 'gemini' ? 'gemini' : 'openai',
    baseUrl: str(emb.baseUrl),
    apiKey: str(emb.apiKey),
    model: str(emb.model),
  };
}

function sanitizeEmbProfiles(raw: unknown): Record<string, EmbeddingPresetProfile> {
  const out: Record<string, EmbeddingPresetProfile> = {};
  if (!isRecord(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!id || !isRecord(v)) continue;
    out[id] = {
      protocol: v.protocol === 'gemini' ? 'gemini' : 'openai',
      baseUrl: str(v.baseUrl),
      apiKey: str(v.apiKey),
      model: str(v.model),
    };
  }
  return out;
}

export function migrateEmbeddingProfiles(emb: EmbeddingConfig): EmbeddingConfig {
  const profiles = sanitizeEmbProfiles(emb.presetProfiles);
  const id = str(emb.presetId) || DEFAULT_EMBEDDING_CONFIG.presetId;
  profiles[id] = snapshotEmbProfile(emb);
  return { ...emb, presetProfiles: profiles };
}

export function switchEmbeddingPreset(emb: EmbeddingConfig, targetId: string): EmbeddingConfig {
  if (!targetId || targetId === emb.presetId) return emb;
  const target = EMBEDDING_PRESETS.find((p) => p.id === targetId);
  if (!target) return emb;
  const profiles = { ...(emb.presetProfiles ?? {}) };
  profiles[emb.presetId] = snapshotEmbProfile(emb);
  const saved = profiles[targetId];
  if (saved) {
    return { ...emb, presetId: targetId, ...saved, presetProfiles: profiles };
  }
  return {
    ...emb,
    presetId: targetId,
    protocol: target.protocol,
    baseUrl: target.baseUrl,
    apiKey: '',
    model: target.models[0] || emb.model,
    presetProfiles: profiles,
  };
}

// ---------------------------------------------------------------- 立绘生图

export function imageGenProfileKey(protocol: ImageGenProtocol, keySource: ImageGenKeySource): string {
  return protocol + '::' + keySource;
}

function snapshotImageProfile(img: ImageGenConfig): ImageGenProfile {
  return {
    baseUrl: str(img.baseUrl),
    apiKey: str(img.apiKey),
    model: str(img.model),
    stylePrompt: str(img.stylePrompt, DEFAULT_IMAGE_GEN_CONFIG.stylePrompt),
  };
}

function sanitizeImageProfiles(raw: unknown): Record<string, ImageGenProfile> {
  const out: Record<string, ImageGenProfile> = {};
  if (!isRecord(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    if (!id || !isRecord(v)) continue;
    out[id] = {
      baseUrl: str(v.baseUrl),
      apiKey: str(v.apiKey),
      model: str(v.model),
      stylePrompt: str(v.stylePrompt, DEFAULT_IMAGE_GEN_CONFIG.stylePrompt),
    };
  }
  return out;
}

function currentImageKey(img: ImageGenConfig): string {
  return imageGenProfileKey(
    img.protocol === 'chat-image' ? 'chat-image' : 'openai-images',
    img.keySource === 'chat' || img.keySource === 'embedding' ? img.keySource : 'custom'
  );
}

export function migrateImageGenProfiles(img: ImageGenConfig): ImageGenConfig {
  const profiles = sanitizeImageProfiles(img.profiles);
  profiles[currentImageKey(img)] = snapshotImageProfile(img);
  return { ...img, profiles };
}

/**
 * 切换生图协议或密钥来源：先存当前组合的填写内容；目标组合已有档案则恢复，
 * 否则沿用当前填写的地址、Key、模型和画风（不重置、不洗掉）。
 */
export function switchImageGenOption(
  img: ImageGenConfig,
  patch: { protocol?: ImageGenProtocol; keySource?: ImageGenKeySource }
): ImageGenConfig {
  const nextProtocol = patch.protocol ?? img.protocol;
  const nextKeySource = patch.keySource ?? img.keySource;
  if (nextProtocol === img.protocol && nextKeySource === img.keySource) return img;
  const profiles = { ...(img.profiles ?? {}) };
  profiles[currentImageKey(img)] = snapshotImageProfile(img);
  const saved = profiles[imageGenProfileKey(nextProtocol, nextKeySource)];
  return {
    ...img,
    protocol: nextProtocol,
    keySource: nextKeySource,
    ...(saved ?? {}),
    profiles,
  };
}
