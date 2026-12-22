import { JIUZHOU_LANDMARKS, matchLandmarksInText, resolveLocationMatch } from '../data/jiuzhouMap';
import type { SaveSlot, SkillEntry } from '../types/game';
import { extractSkillBaseName } from './stateEngine';

const CODEX_STORAGE_KEY = 'fanren_baishishu_codex_v1';

export type CodexCategory = 'technique' | 'alchemy' | 'artifact' | 'landmark';

export interface CodexEntry {
  key: string;
  name: string;
  category: CodexCategory;
  rank: string;
  firstLife: number;
  source: string;
  unlockedAt: number;
  /** 若为九州标准地标，保存地标 ID，便于与地图足迹互通 */
  landmarkId?: string;
}

export interface CodexStore {
  entries: Record<string, CodexEntry>;
}

export const CODEX_CATEGORY_META: Record<
  CodexCategory,
  { label: string; shortLabel: string; glyph: string }
> = {
  technique: { label: '功法秘术', shortLabel: '功法秘术', glyph: '法' },
  alchemy: { label: '丹药百艺', shortLabel: '丹药百艺', glyph: '丹' },
  artifact: { label: '法宝随身物', shortLabel: '法宝随身', glyph: '器' },
  landmark: { label: '九州地标', shortLabel: '九州地标', glyph: '舆' },
};

const ALCHEMY_ITEM_RE =
  /(?:丹|丸|散|膏|药|灵液|灵乳|灵泉|灵草|灵芝|血灵芝|雪莲|灵果|黄精|药材|丹方|丹经|药方)/;

export function loadCodexStore(): CodexStore {
  try {
    const raw = localStorage.getItem(CODEX_STORAGE_KEY);
    if (!raw) return { entries: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.entries || typeof parsed.entries !== 'object') {
      return { entries: {} };
    }
    return { entries: parsed.entries as Record<string, CodexEntry> };
  } catch {
    return { entries: {} };
  }
}

export function saveCodexStore(store: CodexStore): void {
  try {
    localStorage.setItem(CODEX_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}

export function countCodexEntries(store: CodexStore): number {
  return Object.keys(store.entries).length;
}

export function getCodexLandmarkIds(store: CodexStore): string[] {
  const out: string[] = [];
  for (const entry of Object.values(store.entries)) {
    if (entry.category === 'landmark' && entry.landmarkId) {
      out.push(entry.landmarkId);
    }
  }
  return out;
}

function classifySkillToCodex(sk: SkillEntry): CodexCategory {
  const base = extractSkillBaseName(sk.name) || sk.name.trim();
  if (sk.category === '功法' || sk.category === '秘术') return 'technique';
  if (sk.category === '百艺') return 'alchemy';
  if (ALCHEMY_ITEM_RE.test(base)) return 'alchemy';
  return 'artifact';
}

function inferSkillRank(sk: SkillEntry): string {
  if (sk.rank && sk.rank.trim()) return sk.rank.trim();
  const raw = sk.name;
  if (/残篇|残卷|残本|残页/.test(raw)) return '残篇';
  if (/上古|失传|禁卷|仙器/.test(raw)) return '传世';
  if (/极品|高阶|地阶|灵宝/.test(raw)) return '高阶';
  if (/上品|中阶|灵器/.test(raw)) return '中阶';
  if (/下品|初阶|凡品/.test(raw)) return '凡阶';
  return sk.category;
}

function buildSkillSource(sk: SkillEntry, save: SaveSlot): string {
  const region = save.state.identity.region || '九州尘世';
  if (sk.isPastLifeMemory) return `前世宿慧遗存 · ${region}`;
  if (sk.note && sk.note.trim()) {
    const clean = sk.note.trim().replace(/\s+/g, ' ');
    return clean.length > 26 ? `${clean.slice(0, 26)}…` : clean;
  }
  return `第 ${save.state.lifeNumber} 世 · ${region}`;
}

export interface ScanCodexResult {
  nextStore: CodexStore;
  newlyAdded: CodexEntry[];
}

/**
 * 扫描单个存档并将功法、丹药百艺、法宝随身物、九州地标静默补录进图鉴（按基础名去重，幂等且不耗 API）。
 */
export function scanAndRecordCodexFromSave(
  save: SaveSlot,
  currentStore: CodexStore
): ScanCodexResult {
  const nextEntries: Record<string, CodexEntry> = { ...currentStore.entries };
  const newlyAdded: CodexEntry[] = [];
  const lifeNum = Math.max(1, save.state.lifeNumber || 1);
  const now = Date.now();

  const addIfMissing = (entry: CodexEntry) => {
    const existing = nextEntries[entry.key];
    if (existing) {
      // 保留更早的首次世数，若旧条目缺少品阶或备注可无损补全
      let changed = false;
      const merged = { ...existing };
      if (entry.firstLife < merged.firstLife) {
        merged.firstLife = entry.firstLife;
        changed = true;
      }
      if (!merged.landmarkId && entry.landmarkId) {
        merged.landmarkId = entry.landmarkId;
        changed = true;
      }
      if ((!merged.rank || merged.rank === '未品') && entry.rank) {
        merged.rank = entry.rank;
        changed = true;
      }
      if (changed) nextEntries[entry.key] = merged;
      return;
    }
    nextEntries[entry.key] = entry;
    newlyAdded.push(entry);
  };

  // 1. 功法 / 丹药百艺 / 法宝随身物
  for (const sk of save.state.skills ?? []) {
    const base = extractSkillBaseName(sk.name);
    if (!base) continue;
    const category = classifySkillToCodex(sk);
    const key = `${category}:${base}`;
    addIfMissing({
      key,
      name: base,
      category,
      rank: inferSkillRank(sk),
      firstLife: lifeNum,
      source: buildSkillSource(sk, save),
      unlockedAt: now,
    });
  }

  // 2. 当前所在地域与地标
  const recordLandmarkByText = (text: string, sourceLife: number, sourceNote: string) => {
    const hits = matchLandmarksInText(text);
    for (const lm of hits) {
      addIfMissing({
        key: `landmark:${lm.id}`,
        name: lm.name,
        category: 'landmark',
        rank: lm.risk,
        firstLife: sourceLife,
        source: sourceNote,
        unlockedAt: now,
        landmarkId: lm.id,
      });
    }
  };

  const regionText = (save.state.identity?.region ?? '').trim();
  if (regionText) {
    const matched = resolveLocationMatch(regionText);
    if (matched.landmark) {
      addIfMissing({
        key: `landmark:${matched.landmark.id}`,
        name: matched.landmark.name,
        category: 'landmark',
        rank: matched.landmark.risk,
        firstLife: lifeNum,
        source: `第 ${lifeNum} 世亲历`,
        unlockedAt: now,
        landmarkId: matched.landmark.id,
      });
    } else if (
      !/未知/.test(regionText) &&
      regionText.length >= 2 &&
      regionText.length <= 16
    ) {
      // 非十五大核心地标的自定义地域也收录为地方足迹
      const cleanName = regionText.replace(/[·•].*$/, '').trim() || regionText;
      if (cleanName.length >= 2 && !/未知/.test(cleanName)) {
        addIfMissing({
          key: `landmark-custom:${cleanName}`,
          name: cleanName,
          category: 'landmark',
          rank: matched.region?.risk ?? '地方',
          firstLife: lifeNum,
          source: `第 ${lifeNum} 世行脚`,
          unlockedAt: now,
        });
      }
    }
  }

  // 3. 扫描前世纪要与跨世因果里的地标（用于旧存档补录）
  for (const p of save.pastLives ?? []) {
    recordLandmarkByText(p.summary ?? '', p.lifeNumber || 1, `第 ${p.lifeNumber || 1} 世行迹`);
  }
  for (const k of save.state.karma ?? []) {
    recordLandmarkByText(
      `${k.title} ${k.detail}`,
      k.lifeCreated || lifeNum,
      `第 ${k.lifeCreated || lifeNum} 世因果牵连`
    );
  }

  return {
    nextStore: { entries: nextEntries },
    newlyAdded,
  };
}

/** 启动时一次性扫描全部旧存档补录万物图鉴 */
export function scanAndRecordCodexFromAllSaves(
  saves: SaveSlot[],
  currentStore: CodexStore
): ScanCodexResult {
  let store = currentStore;
  const newlyAdded: CodexEntry[] = [];
  for (const save of saves) {
    const res = scanAndRecordCodexFromSave(save, store);
    store = res.nextStore;
    if (res.newlyAdded.length > 0) {
      newlyAdded.push(...res.newlyAdded);
    }
  }
  return { nextStore: store, newlyAdded };
}

export const TOTAL_CORE_LANDMARKS = JIUZHOU_LANDMARKS.length;
