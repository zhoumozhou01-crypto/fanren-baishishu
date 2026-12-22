import { DEFAULT_EMBEDDING_CONFIG } from './memoryRag';
import { DEFAULT_IMAGE_GEN_CONFIG, migrateStylePrompt } from './imageGenClient';
import { DEFAULT_AUDIO_CONFIG } from './audioEngine';
import { resolveWorldYear } from './chronicle';
import { stripPortraitsForExport } from './npcBook';
import { sanitizeMemoryItem } from './memoryDb';
import type { ApiConfig, EraChronicle, MemoryItem, SaveSlot, ThemeMode } from '../types/game';

const SAVES_KEY = 'fanren_baishishu_saves_v1';
const API_KEY = 'fanren_baishishu_api_v1';
const THEME_KEY = 'fanren_baishishu_theme_v1';

export const DEFAULT_API_CONFIG: ApiConfig = {
  presetId: 'grok',
  protocol: 'openai',
  baseUrl: 'https://api.x.ai/v1',
  apiKey: '',
  model: 'grok-3-mini',
  temperature: 0.7,
  narrativePerson: 'second',
  writingStyle: 'plain',
  embedding: { ...DEFAULT_EMBEDDING_CONFIG },
  imageGen: { ...DEFAULT_IMAGE_GEN_CONFIG },
  audio: { ...DEFAULT_AUDIO_CONFIG },
};

function sanitizeEraChronicles(raw: unknown): EraChronicle[] {
  if (!Array.isArray(raw)) return [];
  const out: EraChronicle[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<EraChronicle>;
    if (
      typeof obj.year === 'number' &&
      Number.isFinite(obj.year) &&
      typeof obj.lifeNumber === 'number' &&
      Number.isFinite(obj.lifeNumber) &&
      typeof obj.text === 'string' &&
      obj.text.trim()
    ) {
      out.push({
        year: Math.round(obj.year),
        lifeNumber: Math.max(1, Math.round(obj.lifeNumber)),
        text: obj.text.trim(),
      });
    }
  }
  return out;
}

export function loadTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_KEY);
    return val === 'paper' ? 'paper' : 'ink';
  } catch {
    return 'ink';
  }
}

export function saveTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export function loadApiConfig(): ApiConfig {
  try {
    const raw = localStorage.getItem(API_KEY);
    if (!raw) return structuredClone(DEFAULT_API_CONFIG);
    const parsed = JSON.parse(raw);
    const rawAudio = parsed?.audio ?? {};
    const ambient =
      rawAudio.ambient === 'rain' || rawAudio.ambient === 'wind' || rawAudio.ambient === 'furnace'
        ? rawAudio.ambient
        : 'off';
    return {
      ...DEFAULT_API_CONFIG,
      ...parsed,
      narrativePerson:
        parsed?.narrativePerson === 'third' || parsed?.narrativePerson === 'first'
          ? parsed.narrativePerson
          : 'second',
      writingStyle: parsed?.writingStyle === 'classical' ? 'classical' : 'plain',
      embedding: {
        ...DEFAULT_EMBEDDING_CONFIG,
        ...(parsed?.embedding ?? {}),
      },
      imageGen: {
        ...DEFAULT_IMAGE_GEN_CONFIG,
        ...(parsed?.imageGen ?? {}),
        stylePrompt: migrateStylePrompt(parsed?.imageGen?.stylePrompt ?? DEFAULT_IMAGE_GEN_CONFIG.stylePrompt),
      },
      audio: {
        sfxEnabled: Boolean(rawAudio.sfxEnabled),
        ambient,
        volume:
          typeof rawAudio.volume === 'number' && Number.isFinite(rawAudio.volume)
            ? Math.max(0, Math.min(100, Math.round(rawAudio.volume)))
            : DEFAULT_AUDIO_CONFIG.volume,
      },
    };
  } catch {
    return structuredClone(DEFAULT_API_CONFIG);
  }
}

export function saveApiConfig(config: ApiConfig): void {
  try {
    localStorage.setItem(API_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function loadSaveSlots(): SaveSlot[] {
  try {
    const raw = localStorage.getItem(SAVES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((slot) => ({
        ...slot,
        worldEvents: Array.isArray(slot?.worldEvents) ? slot.worldEvents : [],
        npcs: Array.isArray(slot?.npcs) ? slot.npcs : [],
        worldYear: resolveWorldYear({ worldYear: slot?.worldYear, state: slot?.state ?? { lifeNumber: 1 } }),
        eraChronicles: sanitizeEraChronicles(slot?.eraChronicles),
        claimedAchievementIds: Array.isArray(slot?.claimedAchievementIds)
          ? slot.claimedAchievementIds.filter((x: unknown): x is string => typeof x === 'string')
          : [],
      }))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export function saveSaveSlots(slots: SaveSlot[]): void {
  try {
    localStorage.setItem(SAVES_KEY, JSON.stringify(slots));
  } catch {
    // ignore storage quota errors
  }
}

export function exportSaveToJson(slot: SaveSlot, memories: MemoryItem[] = []): void {
  // Strip floating-point embeddings to keep JSON export compact & portable
  const portableMemories = memories.map((m) => ({
    ...m,
    embedding: null,
    embeddingModel: null,
  }));

  const payload = {
    schema: 'fanren-baishishu-save-v1',
    exportedAt: new Date().toISOString(),
    save: stripPortraitsForExport(slot),
    memories: portableMemories,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `凡人百世书_${slot.state.identity.name}_第${slot.state.lifeNumber}世.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseImportedSaveJson(
  text: string
):
  | { ok: true; save: SaveSlot; memories: MemoryItem[] }
  | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(text);
    const candidate: SaveSlot | undefined =
      parsed?.schema === 'fanren-baishishu-save-v1' && parsed.save
        ? parsed.save
        : parsed?.state && parsed?.messages
          ? parsed
          : undefined;

    if (!candidate || !candidate.state || !candidate.state.identity || !candidate.state.heritage) {
      return { ok: false, error: '文件格式不匹配，缺少《凡人百世书》核心角色数据。' };
    }
    const st = candidate.state as Partial<SaveSlot['state']>;
    const numericOk = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    if (
      !numericOk(st.lifeNumber) ||
      !numericOk(st.age) ||
      !numericOk(st.maxAge) ||
      !numericOk(st.hp) ||
      !numericOk(st.maxHp) ||
      typeof st.realm !== 'string' ||
      typeof st.identity?.name !== 'string'
    ) {
      return { ok: false, error: '存档数据不完整或已损坏（缺少世数、寿元、气血、境界等关键字段）。' };
    }
    const heritage = { ...(st.heritage as SaveSlot['state']['heritage']) };
    heritage.traits = Array.isArray(heritage.traits) ? heritage.traits : [];
    heritage.activeSingleLifeOptions = Array.isArray(heritage.activeSingleLifeOptions)
      ? heritage.activeSingleLifeOptions
      : [];
    heritage.points = numericOk(heritage.points) ? heritage.points : 0;
    heritage.aptitudeIndex = numericOk(heritage.aptitudeIndex) ? heritage.aptitudeIndex : 0;
    heritage.comprehensionIndex = numericOk(heritage.comprehensionIndex) ? heritage.comprehensionIndex : 0;
    heritage.bloodlineIndex = numericOk(heritage.bloodlineIndex) ? heritage.bloodlineIndex : 0;

    const newSaveId = 'save-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const sanitized: SaveSlot = {
      ...candidate,
      title: typeof candidate.title === 'string' && candidate.title.trim() ? candidate.title : '导入的旧卷',
      state: {
        ...candidate.state,
        heritage,
        skills: Array.isArray(candidate.state.skills) ? candidate.state.skills : [],
        karma: Array.isArray(candidate.state.karma) ? candidate.state.karma : [],
        wealth: typeof candidate.state.wealth === 'string' ? candidate.state.wealth : '不名一文',
        pillToxicity: numericOk(candidate.state.pillToxicity) ? candidate.state.pillToxicity : 0,
        openingBackground: typeof candidate.state.openingBackground === 'string' ? candidate.state.openingBackground : '',
      },
      id: newSaveId,
      updatedAt: Date.now(),
      createdAt: candidate.createdAt || Date.now(),
      messages: Array.isArray(candidate.messages) ? candidate.messages : [],
      pastLives: Array.isArray(candidate.pastLives) ? candidate.pastLives : [],
      compressedMemory: typeof candidate.compressedMemory === 'string' ? candidate.compressedMemory : '',
      pendingSettlement: candidate.pendingSettlement ?? null,
      worldEvents: Array.isArray(candidate.worldEvents) ? candidate.worldEvents : [],
      npcs: Array.isArray(candidate.npcs) ? candidate.npcs : [],
      worldYear: resolveWorldYear({
        worldYear: candidate.worldYear,
        state: candidate.state,
      }),
      eraChronicles: sanitizeEraChronicles(candidate.eraChronicles),
      claimedAchievementIds: Array.isArray(candidate.claimedAchievementIds)
        ? candidate.claimedAchievementIds.filter((x): x is string => typeof x === 'string')
        : [],
      isEnded: Boolean(candidate.isEnded),
    };

    const rawMemories = Array.isArray(parsed?.memories) ? parsed.memories : [];
    const restoredMemories: MemoryItem[] = [];
    for (const rawM of rawMemories) {
      const m = sanitizeMemoryItem(
        {
          ...rawM,
          id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          embedding: null,
          embeddingModel: null,
        },
        newSaveId
      );
      if (m) restoredMemories.push(m);
    }

    return { ok: true, save: sanitized, memories: restoredMemories };
  } catch {
    return { ok: false, error: '无法解析 JSON 文件，请确认选择的是有效的存档文件。' };
  }
}
