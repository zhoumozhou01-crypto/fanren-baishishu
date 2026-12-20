import type { ApiConfig, SaveSlot, ThemeMode } from '../types/game';

const SAVES_KEY = 'fanren_baishishu_saves_v1';
const API_KEY = 'fanren_baishishu_api_v1';
const THEME_KEY = 'fanren_baishishu_theme_v1';

export const DEFAULT_API_CONFIG: ApiConfig = {
  presetId: 'grok',
  protocol: 'openai',
  baseUrl: 'https://api.x.ai/v1',
  apiKey: '',
  model: 'grok-3-mini',
  temperature: 0.85,
};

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
    if (!raw) return DEFAULT_API_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_API_CONFIG,
      ...parsed,
    };
  } catch {
    return DEFAULT_API_CONFIG;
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
    return parsed.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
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

export function exportSaveToJson(slot: SaveSlot): void {
  const payload = {
    schema: 'fanren-baishishu-save-v1',
    exportedAt: new Date().toISOString(),
    save: slot,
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
): { ok: true; save: SaveSlot } | { ok: false; error: string } {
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

    const sanitized: SaveSlot = {
      ...candidate,
      id: 'save-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      updatedAt: Date.now(),
      createdAt: candidate.createdAt || Date.now(),
      messages: Array.isArray(candidate.messages) ? candidate.messages : [],
      pastLives: Array.isArray(candidate.pastLives) ? candidate.pastLives : [],
      compressedMemory: typeof candidate.compressedMemory === 'string' ? candidate.compressedMemory : '',
      pendingSettlement: candidate.pendingSettlement ?? null,
      isEnded: Boolean(candidate.isEnded),
    };
    return { ok: true, save: sanitized };
  } catch {
    return { ok: false, error: '无法解析 JSON 文件，请确认选择的是有效的存档文件。' };
  }
}
