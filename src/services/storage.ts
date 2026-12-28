import { Capacitor } from '@capacitor/core';
import { DEFAULT_EMBEDDING_CONFIG } from './memoryRag';
import {
  migrateChatProfiles,
  migrateEmbeddingProfiles,
  migrateImageGenProfiles,
} from './presetProfiles';
import { DEFAULT_IMAGE_GEN_CONFIG, migrateStylePrompt } from './imageGenClient';
import { DEFAULT_AUDIO_CONFIG } from './audioEngine';
import { resolveWorldYear } from './chronicle';
import { stripPortraitsForExport } from './npcBook';
import { readSavesFromDb, writeSavesToDb } from './savesDb';
import { putPortrait, type PortraitRecord } from './portraitDb';
import { sanitizeMemoryEdge, sanitizeMemoryItem } from './memoryDb';
import {
  collapseDuplicateSkills,
} from './stateEngine';
import { getRealmBaseMaxHp } from '../data/worldRules';
import type { ApiConfig, EraChronicle, MemoryEdge, MemoryItem, SaveSlot, SkillEntry, ThemeMode } from '../types/game';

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
  disableStreaming: false,
  thinkingMode: 'default',
  narrativePerson: 'second',
  writingStyle: 'plain',
  storyLength: 'medium',
  bodyFont: 'serif',
  storyFontSize: 'md',
  worldbookMode: 'compact',
  crossLifeAiEvolution: true,
  fateDiceEnabled: true,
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
      const entry: EraChronicle = {
        year: Math.round(obj.year),
        lifeNumber: Math.max(1, Math.round(obj.lifeNumber)),
        text: obj.text.trim(),
      };
      // 跨世演化附加信息（可选字段，旧存档没有也不影响）
      if (Array.isArray(obj.evolutionNpcNotes)) {
        entry.evolutionNpcNotes = obj.evolutionNpcNotes
          .filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
          .map((x) => x.trim().slice(0, 60))
          .slice(0, 6);
      }
      if (obj.evolutionSource === 'ai' || obj.evolutionSource === 'local_fallback') {
        entry.evolutionSource = obj.evolutionSource;
      }
      if (typeof obj.yearJump === 'number' && Number.isFinite(obj.yearJump)) {
        entry.yearJump = Math.round(obj.yearJump);
      }
      out.push(entry);
    }
  }
  return out;
}

/**
 * 老存档自动体检清理（幂等、无损）：
 * 1. 自动矫正错标为功法/百艺的丹药、符箓、令牌、法器为随身物；
 * 2. 自动清除已耗尽（×0 / 剩0 / 已耗尽等）的残留条目；
 * 3. 按基础名合并历史重复条目（优先保留「剩X」最新余量或完整版）。
 */
export function sanitizeSaveSlot(save: SaveSlot): SaveSlot {
  const rawSkills = Array.isArray(save?.state?.skills) ? save.state.skills : [];
  const cleanSkills = collapseDuplicateSkills(rawSkills as SkillEntry[]);

  let nextState = save.state
    ? {
        ...save.state,
        skills: cleanSkills,
        karma: Array.isArray(save.state.karma) ? save.state.karma : [],
      }
    : save.state;

  if (
    nextState &&
    typeof nextState.realm === 'string' &&
    typeof nextState.maxHp === 'number' &&
    Number.isFinite(nextState.maxHp)
  ) {
    const realmMaxHp = getRealmBaseMaxHp(nextState.realm);
    if (nextState.maxHp < realmMaxHp) {
      const oldMaxHp = nextState.maxHp;
      const wasFull = typeof nextState.hp === 'number' && nextState.hp >= oldMaxHp;
      nextState = {
        ...nextState,
        maxHp: realmMaxHp,
        hp: wasFull ? realmMaxHp : nextState.hp,
      };
    }
  }

  return {
    ...save,
    state: nextState,
    worldEvents: Array.isArray(save?.worldEvents) ? save.worldEvents : [],
    npcs: Array.isArray(save?.npcs) ? save.npcs : [],
    worldYear: resolveWorldYear({ worldYear: save?.worldYear, state: nextState ?? { lifeNumber: 1 } }),
    eraChronicles: sanitizeEraChronicles(save?.eraChronicles),
    claimedAchievementIds: Array.isArray(save?.claimedAchievementIds)
      ? save.claimedAchievementIds.filter((x: unknown): x is string => typeof x === 'string')
      : [],
  };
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
    const merged: ApiConfig = {
      ...DEFAULT_API_CONFIG,
      ...parsed,
      disableStreaming: Boolean(parsed?.disableStreaming),
      thinkingMode:
        parsed?.thinkingMode === 'off' || parsed?.thinkingMode === 'low' || parsed?.thinkingMode === 'high'
          ? parsed.thinkingMode
          : 'default',
      narrativePerson:
        parsed?.narrativePerson === 'third' || parsed?.narrativePerson === 'first'
          ? parsed.narrativePerson
          : 'second',
      writingStyle:
        parsed?.writingStyle === 'free' || parsed?.writingStyle === 'classical'
          ? parsed.writingStyle
          : 'plain',
      storyLength:
        parsed?.storyLength === 'brief' || parsed?.storyLength === 'short' || parsed?.storyLength === 'long'
          ? parsed.storyLength
          : 'medium',
      bodyFont: parsed?.bodyFont === 'sans' ? 'sans' : 'serif',
      storyFontSize:
        parsed?.storyFontSize === 'sm' || parsed?.storyFontSize === 'lg' || parsed?.storyFontSize === 'xl'
          ? parsed.storyFontSize
          : 'md',
      worldbookMode:
        parsed?.worldbookMode === 'full' || parsed?.worldbookMode === 'modular'
          ? parsed.worldbookMode
          : 'compact',
      crossLifeAiEvolution: parsed?.crossLifeAiEvolution !== false,
      fateDiceEnabled: parsed?.fateDiceEnabled !== false,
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
        hapticsEnabled: rawAudio.hapticsEnabled !== false,
        ambient,
        volume:
          typeof rawAudio.volume === 'number' && Number.isFinite(rawAudio.volume)
            ? Math.max(0, Math.min(100, Math.round(rawAudio.volume)))
            : DEFAULT_AUDIO_CONFIG.volume,
      },
    };
    // 老配置无损迁移：把当前正在使用的对话 / 向量 / 生图配置写入各自当前预设的独立档案
    const migrated = migrateChatProfiles(merged);
    return {
      ...migrated,
      embedding: migrateEmbeddingProfiles(migrated.embedding),
      imageGen: migrateImageGenProfiles(migrated.imageGen ?? { ...DEFAULT_IMAGE_GEN_CONFIG }),
    };
  } catch {
    return structuredClone(DEFAULT_API_CONFIG);
  }
}

export function saveApiConfig(config: ApiConfig): void {
  try {
    // 保存时把当前表单内容同步进当前预设的独立档案，其余预设的档案原样保留
    const synced = migrateChatProfiles(config);
    const toStore: ApiConfig = {
      ...synced,
      embedding: migrateEmbeddingProfiles(synced.embedding ?? { ...DEFAULT_EMBEDDING_CONFIG }),
      imageGen: migrateImageGenProfiles(synced.imageGen ?? { ...DEFAULT_IMAGE_GEN_CONFIG }),
    };
    localStorage.setItem(API_KEY, JSON.stringify(toStore));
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
      .filter((slot) => slot && typeof slot === 'object')
      .map((slot) => sanitizeSaveSlot(slot as SaveSlot))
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

function sanitizeSlotList(raw: unknown): SaveSlot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((slot) => slot && typeof slot === 'object')
    .map((slot) => sanitizeSaveSlot(slot as SaveSlot))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/**
 * 启动时读取存档：
 * - IndexedDB 已有记录（包括玩家删光后的空数组）时，以 IndexedDB 为准；
 * - IndexedDB 从未写入、而 localStorage 有旧存档时，把旧存档复制进 IndexedDB（不删除、不清空 localStorage）；
 * - IndexedDB 不可用时，退回 localStorage。
 * 幂等：重复执行不会重复迁移，也不会覆盖已写入 IndexedDB 的存档。
 */
export async function hydrateSaveSlots(): Promise<{ slots: SaveSlot[]; source: 'indexeddb' | 'localstorage' | 'migrated'; idbAvailable: boolean }> {
  const read = await readSavesFromDb();
  if (read.ok && read.found) {
    return { slots: sanitizeSlotList(read.slots), source: 'indexeddb', idbAvailable: true };
  }
  const legacy = loadSaveSlots();
  if (!read.ok) {
    return { slots: legacy, source: 'localstorage', idbAvailable: false };
  }
  if (legacy.length > 0) {
    const written = await writeSavesToDb(legacy);
    return { slots: legacy, source: written ? 'migrated' : 'localstorage', idbAvailable: written };
  }
  // 两边都没有存档：写入空记录，标记主存储已初始化
  const written = await writeSavesToDb([]);
  return { slots: [], source: 'indexeddb', idbAvailable: written };
}

export interface PersistSavesResult {
  idbOk: boolean;
  localOk: boolean;
}

/** 主存储写 IndexedDB；localStorage 只作镜像，写满（QuotaExceededError）不影响主存储。 */
export async function persistSaveSlots(slots: SaveSlot[]): Promise<PersistSavesResult> {
  const idbOk = await writeSavesToDb(slots);
  let localOk = true;
  try {
    localStorage.setItem(SAVES_KEY, JSON.stringify(slots));
  } catch {
    localOk = false;
  }
  return { idbOk, localOk };
}

/** 导出文件里的立绘缩略图（不含点开大图用的原图，控制文件体积） */
export interface ExportedPortrait {
  imageKey: string;
  saveId: string;
  dataUrl: string;
  mimeType: string;
  isExternalUrl?: boolean;
  updatedAt?: number;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const EXPORT_TOAST_ID = 'fanren-export-toast';
const EXPORT_DIALOG_ID = 'fanren-export-dialog';

function showExportToast(message: string): void {
  if (typeof document === 'undefined') return;
  document.getElementById(EXPORT_TOAST_ID)?.remove();
  const el = document.createElement('div');
  el.id = EXPORT_TOAST_ID;
  el.setAttribute('role', 'status');
  el.setAttribute('data-testid', 'export-toast');
  el.textContent = message;
  el.style.cssText = [
    'position:fixed',
    'left:50%',
    'bottom:calc(24px + env(safe-area-inset-bottom, 0px))',
    'transform:translateX(-50%)',
    'z-index:120',
    'width:calc(100% - 32px)',
    'max-width:22rem',
    'box-sizing:border-box',
    'padding:10px 14px',
    'border-radius:14px',
    'border:1px solid var(--accent-gold-border, rgba(207,168,95,.34))',
    'background:var(--bg-elevated, #26201c)',
    'color:var(--text-primary, #ece2d0)',
    'font-size:13px',
    'line-height:1.45',
    'text-align:center',
    'box-shadow:var(--shadow-card, 0 8px 24px rgba(0,0,0,.4))',
    'pointer-events:none',
  ].join(';');
  document.body.appendChild(el);
  window.setTimeout(() => {
    if (el.isConnected) el.remove();
  }, 3400);
}

function isShareCanceled(err: unknown): boolean {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
  const message = err instanceof Error ? err.message : String(err ?? '');
  return name === 'AbortError' || /cancel/i.test(message);
}

function safeExportFilename(filename: string): string {
  const cleaned = filename.replace(/[\\/:*?"<>|]/g, '_').trim();
  return cleaned || 'fanren-baishishu-save.json';
}

const LARGE_EXPORT_BYTES = 120 * 1024;
const SEGMENT_BYTES = 100 * 1024;
const SLIM_RECENT_ROUNDS = 10;

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  return (bytes / 1024).toFixed(1) + ' KB';
}

/** 按 UTF-8 体积切片。不拆开代理对，各段按顺序拼接后与原文完全一致。 */
function splitByUtf8Bytes(text: string, maxBytes: number): string[] {
  if (!text) return [''];
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let start = 0;
  let index = 0;
  let bytes = 0;
  while (index < text.length) {
    const codePoint = text.codePointAt(index) ?? 0;
    const char = String.fromCodePoint(codePoint);
    const size = encoder.encode(char).length;
    if (bytes > 0 && bytes + size > maxBytes) {
      parts.push(text.slice(start, index));
      start = index;
      bytes = 0;
      continue;
    }
    bytes += size;
    index += char.length;
  }
  parts.push(text.slice(start));
  return parts;
}

function keepRecentRounds(messages: unknown, rounds: number): unknown {
  if (!Array.isArray(messages)) return messages;
  let assistantSeen = 0;
  let start = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const item = messages[i] as { role?: unknown } | null;
    if (item && item.role === 'assistant') {
      assistantSeen += 1;
      if (assistantSeen === rounds) {
        start = i;
        break;
      }
    }
  }
  if (start < 0) return messages;
  if (start > 0) {
    const prev = messages[start - 1] as { role?: unknown } | null;
    if (prev && prev.role === 'user') start -= 1;
  }
  return messages.slice(start);
}

function stripPortraitPayload(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  const obj = value as Record<string, unknown>;
  delete obj.portraits;
}

function slimSaveMessages(save: unknown): void {
  if (!save || typeof save !== 'object') return;
  const obj = save as Record<string, unknown>;
  if (Array.isArray(obj.messages)) {
    obj.messages = keepRecentRounds(obj.messages, SLIM_RECENT_ROUNDS);
  }
}

/**
 * 精简导出：保留 schema，去掉立绘，剧情正文只留最近 10 轮。
 * 进度、属性、记忆、人物志仍在，导入仍按原 schema 识别。
 */
function buildSlimExportJson(json: string): string {
  const parsed = JSON.parse(json) as Record<string, unknown>;
  if (parsed && parsed.schema === 'fanren-baishishu-saves-bundle-v1' && Array.isArray(parsed.saves)) {
    for (const entry of parsed.saves) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      stripPortraitPayload(item);
      slimSaveMessages(item.save);
    }
  } else if (parsed && typeof parsed === 'object') {
    stripPortraitPayload(parsed);
    if (parsed.save) slimSaveMessages(parsed.save);
    else slimSaveMessages(parsed);
  }
  return JSON.stringify(parsed, null, 2);
}

async function readClipboardText(): Promise<string | null> {
  try {
    if (!navigator.clipboard?.readText) return null;
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

/** true 一致，false 读到了但不一致，null 无法回读核对。 */
async function clipboardMatches(expected: string): Promise<boolean | null> {
  const got = await readClipboardText();
  if (got === null) return null;
  return got === expected;
}

export async function copyText(text: string): Promise<boolean> {
  let wroteWithClipboardApi = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      wroteWithClipboardApi = true;
      const matched = await clipboardMatches(text);
      if (matched === false) return false;
      if (matched === true) return true;
      // 无法回读时，writeText 成功返回才算写入成功。
      return true;
    }
  } catch {
    wroteWithClipboardApi = false;
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'true');
    area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    if (!ok) return false;
    const matched = await clipboardMatches(text);
    if (matched === true) return true;
    if (matched === false) return false;
    // 安卓 WebView 里 execCommand('copy') 可能返回 true，但剪贴板并没有写入。
    // 无法回读核对时，不把这次结果当成成功。
    if (Capacitor.isNativePlatform()) return false;
    return !wroteWithClipboardApi;
  } catch {
    return false;
  }
}

function copyFailureMessage(large: boolean): string {
  if (large) {
    return '复制失败：内容过长或系统拦截，请取消立绘或使用下方分段复制';
  }
  return '复制失败：内容过长或系统拦截，请长按下方文本全选后复制';
}

function showExportCopyDialog(json: string, filename: string): void {

  document.getElementById(EXPORT_DIALOG_ID)?.remove();
  const overlay = document.createElement('div');
  overlay.id = EXPORT_DIALOG_ID;
  overlay.setAttribute('data-testid', 'export-copy-dialog');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:130',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:12px',
    'box-sizing:border-box',
    'background:rgba(0,0,0,.55)',
  ].join(';');

  const panel = document.createElement('div');
  panel.style.cssText = [
    'width:min(100%, 358px)',
    'max-height:min(88vh, 760px)',
    'display:flex',
    'flex-direction:column',
    'gap:8px',
    'box-sizing:border-box',
    'padding:12px',
    'border-radius:16px',
    'border:1px solid var(--accent-gold-border, rgba(207,168,95,.34))',
    'background:var(--bg-surface, #161311)',
    'color:var(--text-primary, #ece2d0)',
    'box-shadow:var(--shadow-card, 0 8px 24px rgba(0,0,0,.4))',
    'overflow:hidden',
  ].join(';');

  const title = document.createElement('div');
  title.textContent = '导出存档';
  title.style.cssText = 'font-size:16px;font-weight:600;flex:0 0 auto;';

  const hint = document.createElement('div');
  hint.textContent = '系统分享不可用。可复制下面的存档内容，再粘贴到文件或发给自己。';
  hint.style.cssText = 'font-size:13px;line-height:1.45;color:var(--text-secondary, #b5a792);flex:0 0 auto;';

  const name = document.createElement('div');
  name.textContent = filename;
  name.style.cssText = 'font-size:12px;line-height:1.4;word-break:break-all;color:var(--text-muted, #9c8f7d);flex:0 0 auto;';

  const byteLength = utf8ByteLength(json);
  const large = byteLength > LARGE_EXPORT_BYTES;
  const size = document.createElement('div');
  size.textContent = '当前大小：' + formatByteSize(byteLength);
  size.setAttribute('data-testid', 'export-size');
  size.style.cssText = 'font-size:13px;line-height:1.4;flex:0 0 auto;';

  const area = document.createElement('textarea');
  area.value = json;
  area.readOnly = true;
  area.setAttribute('data-testid', 'export-copy-text');
  area.style.cssText = [
    'width:100%',
    'min-height:96px',
    'flex:1 1 auto',
    'box-sizing:border-box',
    'resize:none',
    'border-radius:10px',
    'border:1px solid var(--border-subtle, rgba(236,226,208,.11))',
    'background:var(--bg-page, #0c0a09)',
    'color:var(--text-primary, #ece2d0)',
    'font-size:12px',
    'line-height:1.4',
    'padding:8px',
  ].join(';');

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;flex:0 0 auto;';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = '复制存档内容';
  copyBtn.setAttribute('data-testid', 'export-copy-button');
  copyBtn.style.cssText = [
    'flex:1',
    'min-height:40px',
    'border:0',
    'border-radius:12px',
    'background:var(--accent-gold, #cfa85f)',
    'color:var(--accent-gold-ink, #14100b)',
    'font-size:14px',
    'font-weight:600',
  ].join(';');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '关闭';
  closeBtn.style.cssText = [
    'min-width:72px',
    'min-height:40px',
    'border-radius:12px',
    'border:1px solid var(--border-subtle, rgba(236,226,208,.11))',
    'background:transparent',
    'color:var(--text-primary, #ece2d0)',
    'font-size:14px',
  ].join(';');

  const close = () => overlay.remove();
  closeBtn.addEventListener('click', close);
  overlay.addEventListener('click', (ev) => {
    if (ev.target === overlay) close();
  });
  copyBtn.addEventListener('click', () => {
    void copyText(json).then((ok) => {
      if (ok) {
        showExportToast('已复制存档内容，可粘贴保存或发给自己');
        return;
      }
      area.focus();
      area.select();
      showExportToast(copyFailureMessage(large));
    });
  });

  actions.append(copyBtn, closeBtn);
  panel.append(title, hint, name, size, area, actions);

  if (large) {
    const extras = document.createElement('div');
    extras.setAttribute('data-testid', 'export-large-fallbacks');
    extras.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'gap:8px',
      'flex:0 1 auto',
      'min-height:0',
      'overflow:auto',
      'max-height:42%',
    ].join(';');

    const slimBtn = document.createElement('button');
    slimBtn.type = 'button';
    slimBtn.textContent = '复制精简版（仅保留当前进度/属性/记忆/人物志）';
    slimBtn.setAttribute('data-testid', 'export-slim-copy');
    slimBtn.style.cssText = [
      'width:100%',
      'min-height:40px',
      'padding:8px 10px',
      'border-radius:12px',
      'border:1px solid var(--accent-gold-border, rgba(207,168,95,.34))',
      'background:transparent',
      'color:var(--text-primary, #ece2d0)',
      'font-size:13px',
      'line-height:1.35',
      'text-align:center',
    ].join(';');
    slimBtn.addEventListener('click', () => {
      let slim = '';
      try {
        slim = buildSlimExportJson(json);
      } catch {
        showExportToast('精简版生成失败，请改用下方分段复制');
        return;
      }
      void copyText(slim).then((ok) => {
        if (ok) {
          slimBtn.textContent = '已复制';
          showExportToast('已复制精简版存档，可粘贴保存或发给自己');
          return;
        }
        showExportToast('复制失败：内容过长或系统拦截，请使用下方分段复制');
      });
    });
    extras.appendChild(slimBtn);

    const segmentTitle = document.createElement('div');
    segmentTitle.textContent = '分段复制';
    segmentTitle.setAttribute('data-testid', 'export-segment-title');
    segmentTitle.style.cssText = 'font-size:13px;font-weight:600;';
    extras.appendChild(segmentTitle);

    const segments = splitByUtf8Bytes(json, SEGMENT_BYTES);
    const segmentList = document.createElement('div');
    segmentList.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
    segments.forEach((segment, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const label = '复制第 ' + (index + 1) + '/' + segments.length + ' 段';
      btn.textContent = label;
      btn.setAttribute('data-testid', 'export-segment-' + (index + 1));
      btn.style.cssText = [
        'flex:1 1 46%',
        'min-height:36px',
        'padding:6px 8px',
        'border-radius:10px',
        'border:1px solid var(--border-subtle, rgba(236,226,208,.11))',
        'background:transparent',
        'color:var(--text-primary, #ece2d0)',
        'font-size:13px',
      ].join(';');
      btn.addEventListener('click', () => {
        void copyText(segment).then((ok) => {
          if (ok) {
            btn.textContent = '已复制';
            showExportToast('已复制第 ' + (index + 1) + '/' + segments.length + ' 段');
            return;
          }
          showExportToast('复制失败：内容过长或系统拦截，请再试一次这一段');
        });
      });
      segmentList.appendChild(btn);
    });
    extras.appendChild(segmentList);
    panel.appendChild(extras);
  }

  overlay.appendChild(panel);
  document.body.appendChild(overlay);
}

function nativePluginInstalled(name: string): boolean {
  // 旧安装包没有新插件时，PluginHeaders 里不会出现它们。
  // 原生桥的 isPluginAvailable 在插件 JS 尚未登记前也可能不准，所以优先看 PluginHeaders。
  const headers = (Capacitor as unknown as { PluginHeaders?: Array<{ name?: string }> }).PluginHeaders;
  if (Array.isArray(headers)) return headers.some((h) => h && h.name === name);
  return Capacitor.isPluginAvailable(name);
}

async function tryNativeFileShare(json: string, filename: string): Promise<'shared' | 'canceled' | 'unavailable'> {
  if (!nativePluginInstalled('Filesystem') || !nativePluginInstalled('Share')) {
    return 'unavailable';
  }
  try {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const path = safeExportFilename(filename);
    await Filesystem.writeFile({
      path,
      data: json,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    const { uri } = await Filesystem.getUri({
      path,
      directory: Directory.Cache,
    });
    await Share.share({
      title: filename,
      url: uri,
      dialogTitle: '保存或分享存档',
    });
    return 'shared';
  } catch (err) {
    if (isShareCanceled(err)) return 'canceled';
    return 'unavailable';
  }
}

async function tryWebShareFile(blob: Blob, filename: string): Promise<'shared' | 'canceled' | 'unavailable'> {
  try {
    if (typeof navigator.share !== 'function' || typeof File === 'undefined') return 'unavailable';
    const file = new File([blob], filename, { type: 'application/json' });
    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
      return 'unavailable';
    }
    await navigator.share({ files: [file], title: filename });
    return 'shared';
  } catch (err) {
    if (isShareCanceled(err)) return 'canceled';
    return 'unavailable';
  }
}

async function exportJsonOnNative(json: string, blob: Blob, filename: string): Promise<void> {
  const nativeShare = await tryNativeFileShare(json, filename);
  if (nativeShare === 'shared') {
    showExportToast('已打开系统分享，可保存到文件或发给好友');
    return;
  }
  if (nativeShare === 'canceled') {
    showExportToast('已关闭分享。若未保存，可再导出并复制内容');
    return;
  }

  const webShare = await tryWebShareFile(blob, filename);
  if (webShare === 'shared') {
    showExportToast('已打开系统分享，可保存到文件或发给好友');
    return;
  }
  if (webShare === 'canceled') {
    showExportToast('已关闭分享。若未保存，可再导出并复制内容');
    return;
  }

  showExportCopyDialog(json, filename);
  showExportToast('请复制存档内容，或长按文本全选');
}

function downloadJson(payload: unknown, filename: string): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], {
    type: 'application/json;charset=utf-8',
  });

  if (Capacitor.isNativePlatform()) {
    void exportJsonOnNative(json, blob, filename).catch(() => {
      showExportCopyDialog(json, filename);
      showExportToast('导出未能直接保存，请复制存档内容');
    });
    return;
  }

  triggerBrowserDownload(blob, filename);
  showExportToast('已开始下载 JSON');
}

function portableMemoriesOf(memories: MemoryItem[]): MemoryItem[] {
  return memories.map((m) => ({
    ...m,
    embedding: null,
    embeddingModel: null,
  }));
}

export function exportSaveToJson(
  slot: SaveSlot,
  memories: MemoryItem[] = [],
  relations: MemoryEdge[] = [],
  portraits?: ExportedPortrait[]
): void {
  // Strip floating-point embeddings to keep JSON export compact & portable
  const portableMemories = portableMemoriesOf(memories);

  const payload: Record<string, unknown> = {
    schema: 'fanren-baishishu-save-v1',
    exportedAt: new Date().toISOString(),
    save: stripPortraitsForExport(slot),
    memories: portableMemories,
    relations: relations.map((e) => ({ ...e })),
  };
  if (portraits && portraits.length > 0) payload.portraits = portraits;
  downloadJson(payload, `凡人百世书_${slot.state.identity.name}_第${slot.state.lifeNumber}世.json`);
}

export interface SaveBundleEntry {
  save: SaveSlot;
  memories: MemoryItem[];
  relations: MemoryEdge[];
  portraits?: ExportedPortrait[];
}

/** 一键导出全部存档：每个存档连同它的记忆、关系网（以及可选的立绘缩略图） */
export function exportAllSavesToJson(entries: SaveBundleEntry[]): void {
  const payload = {
    schema: 'fanren-baishishu-saves-bundle-v1',
    exportedAt: new Date().toISOString(),
    saves: entries.map((e) => {
      const item: Record<string, unknown> = {
        save: stripPortraitsForExport(e.save),
        memories: portableMemoriesOf(e.memories),
        relations: e.relations.map((r) => ({ ...r })),
      };
      if (e.portraits && e.portraits.length > 0) item.portraits = e.portraits;
      return item;
    }),
  };
  const stamp = new Date().toISOString().slice(0, 10);
  downloadJson(payload, `凡人百世书_全部存档_${stamp}.json`);
}

export type ParsedImportedSave =
  | {
      ok: true;
      save: SaveSlot;
      memories: MemoryItem[];
      relations: MemoryEdge[];
      /** 文件里附带的立绘缩略图（旧导出文件没有） */
      portraits: ExportedPortrait[];
      /** 导出时的原存档 ID，用于把立绘键改到新存档 ID 下 */
      sourceSaveId: string;
    }
  | { ok: false; error: string };

function readExportedPortraits(raw: unknown): ExportedPortrait[] {
  if (!Array.isArray(raw)) return [];
  const out: ExportedPortrait[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<ExportedPortrait>;
    if (typeof r.imageKey !== 'string' || !r.imageKey || typeof r.dataUrl !== 'string' || !r.dataUrl) continue;
    const isExternal = Boolean(r.isExternalUrl) || /^https?:\/\//i.test(r.dataUrl);
    if (!isExternal && !r.dataUrl.startsWith('data:image/')) continue;
    out.push({
      imageKey: r.imageKey,
      saveId: typeof r.saveId === 'string' ? r.saveId : '',
      dataUrl: r.dataUrl,
      mimeType: typeof r.mimeType === 'string' && r.mimeType ? r.mimeType : 'image/webp',
      ...(isExternal ? { isExternalUrl: true } : {}),
      updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
    });
  }
  return out;
}

export function parseImportedSaveJson(text: string): ParsedImportedSave {
  try {
    const parsed = JSON.parse(text);
    return parseImportedSaveObject(parsed);
  } catch {
    return { ok: false, error: '无法解析 JSON 文件，请确认选择的是有效的存档文件。' };
  }
}

/** 导入文件：单个存档（含旧版导出）或「全部存档」打包文件 */
export function parseImportedSaveFile(
  text: string
): { ok: true; saves: Extract<ParsedImportedSave, { ok: true }>[]; failed: number } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: '无法解析 JSON 文件，请确认选择的是有效的存档文件。' };
  }
  const obj = parsed as { schema?: unknown; saves?: unknown } | null;
  if (obj && obj.schema === 'fanren-baishishu-saves-bundle-v1' && Array.isArray(obj.saves)) {
    const saves: Extract<ParsedImportedSave, { ok: true }>[] = [];
    let failed = 0;
    for (const entry of obj.saves) {
      const e = entry as { save?: unknown; memories?: unknown; relations?: unknown; portraits?: unknown } | null;
      const res = parseImportedSaveObject({
        schema: 'fanren-baishishu-save-v1',
        save: e?.save,
        memories: e?.memories,
        relations: e?.relations,
        portraits: e?.portraits,
      });
      if (res.ok) saves.push(res);
      else failed += 1;
    }
    if (saves.length === 0) return { ok: false, error: '这个全部存档文件里没有可导入的存档。' };
    return { ok: true, saves, failed };
  }
  const single = parseImportedSaveObject(parsed);
  if (!single.ok) return single;
  return { ok: true, saves: [single], failed: 0 };
}

function remapPortraitKey(key: string, oldSaveId: string, newSaveId: string): string {
  if (oldSaveId && key.startsWith(oldSaveId + ':')) return newSaveId + key.slice(oldSaveId.length);
  return key;
}

/**
 * 把导入文件里的立绘缩略图写入立绘库，键改到新存档 ID 下。
 * 只新增，不删除任何已有立绘。返回成功写入的张数。
 */
export async function restoreImportedPortraits(
  save: SaveSlot,
  portraits: ExportedPortrait[],
  sourceSaveId: string
): Promise<{ count: number; save: SaveSlot }> {
  if (!portraits.length) return { count: 0, save };
  const oldId = sourceSaveId || portraits.find((p) => p.saveId)?.saveId || '';
  const keyMap = new Map<string, string>();
  let count = 0;
  for (const p of portraits) {
    const newKey = remapPortraitKey(p.imageKey, oldId || p.saveId, save.id);
    keyMap.set(p.imageKey, newKey);
    const rec: PortraitRecord = {
      imageKey: newKey,
      saveId: save.id,
      dataUrl: p.dataUrl,
      mimeType: p.mimeType,
      bytes: p.dataUrl.length,
      updatedAt: p.updatedAt ?? Date.now(),
      ...(p.isExternalUrl ? { isExternalUrl: true } : {}),
    };
    try {
      await putPortrait(rec);
      count += 1;
    } catch {
      // 单张立绘写入失败不影响存档导入
    }
  }
  const fixKey = (k: string | undefined): string | undefined => {
    if (!k) return k;
    if (keyMap.has(k)) return keyMap.get(k);
    return remapPortraitKey(k, oldId, save.id);
  };
  const next: SaveSlot = {
    ...save,
    npcs: Array.isArray(save.npcs)
      ? save.npcs.map((n) => (n.imageKey ? { ...n, imageKey: fixKey(n.imageKey) } : n))
      : save.npcs,
    pastLives: Array.isArray(save.pastLives)
      ? save.pastLives.map((pl) => (pl.portraitKey ? { ...pl, portraitKey: fixKey(pl.portraitKey) } : pl))
      : save.pastLives,
  };
  return { count, save: next };
}

function parseImportedSaveObject(
  parsed: any
): ParsedImportedSave {
  try {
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
    const idMap = new Map<string, string>();
    let seq = 0;
    for (const rawM of rawMemories) {
      const newId = `mem-${Date.now()}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      if (rawM && typeof rawM.id === 'string' && rawM.id) idMap.set(rawM.id, newId);
      const m = sanitizeMemoryItem(
        {
          ...rawM,
          id: newId,
          embedding: null,
          embeddingModel: null,
        },
        newSaveId
      );
      if (m) restoredMemories.push(m);
    }
    // 重映射「被替代」指针；指向不存在记忆的指针清除，避免旧记忆被永久隐藏
    for (const m of restoredMemories) {
      if (!m.supersededBy) continue;
      const mapped = idMap.get(m.supersededBy);
      if (mapped) m.supersededBy = mapped;
      else {
        delete m.supersededBy;
        delete m.supersededByTurnId;
      }
    }

    const restoredRelations: MemoryEdge[] = [];
    const rawRelations = Array.isArray(parsed?.relations) ? parsed.relations : [];
    for (const rawE of rawRelations) {
      const e = sanitizeMemoryEdge(rawE, newSaveId);
      if (!e) continue;
      if (e.sourceMemoryIds) {
        e.sourceMemoryIds = e.sourceMemoryIds.map((x) => idMap.get(x) ?? x);
      }
      restoredRelations.push(e);
    }

    const cleaned = sanitizeSaveSlot(sanitized);
    const sourceSaveId = typeof candidate.id === 'string' ? candidate.id : '';
    return {
      ok: true,
      save: cleaned,
      memories: restoredMemories,
      relations: restoredRelations,
      portraits: readExportedPortraits(parsed?.portraits),
      sourceSaveId,
    };
  } catch {
    return { ok: false, error: '无法解析 JSON 文件，请确认选择的是有效的存档文件。' };
  }
}
