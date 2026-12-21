import type { GameStatePayload } from '../types/game';

/**
 * Matches opening tags <game_state>, [game_state], 【game_state】 (and full-width ［game_state］)
 * with any case / inner whitespace, e.g. [GAME_STATE], 【 game_state 】.
 */
const OPEN_TAG_RE = /(?:<\s*game_state\s*>|\[\s*game_state\s*\]|［\s*game_state\s*］|【\s*game_state\s*】)/gi;
/** Matches closing tags </game_state>, [/game_state], 【/game_state】 (any bracket style, mixed closings allowed). */
const CLOSE_TAG_RE = /(?:<\s*\/\s*game_state\s*>|\[\s*\/\s*game_state\s*\]|［\s*\/\s*game_state\s*］|【\s*\/\s*game_state\s*】)/gi;
/** Opening bracket characters and their expected full opening tags (lower-case, no spaces). */
const OPEN_TAG_FORMS: Array<{ start: string; full: string }> = [
  { start: '<', full: '<game_state>' },
  { start: '[', full: '[game_state]' },
  { start: '［', full: '［game_state］' },
  { start: '【', full: '【game_state】' },
];

/**
 * If the text ends with an incomplete opening tag prefix such as "<game_st", "[g", "[game_",
 * "【g", "【 game_" (streaming not finished yet), return the index where it starts; otherwise -1.
 * Only prefixes of the game_state tag match, so normal text like "【青云宗】" is untouched.
 */
function findPartialOpenTail(raw: string): number {
  let best = -1;
  for (const { start, full } of OPEN_TAG_FORMS) {
    const i = raw.lastIndexOf(start);
    if (i === -1) continue;
    const tail = raw.slice(i);
    if (tail.length > full.length + 8) continue;
    const norm = tail.toLowerCase().replace(/\s+/g, '');
    if (norm.length >= 1 && full.startsWith(norm) && norm !== full) {
      if (best === -1 || i < best) best = i;
    }
  }
  return best;
}

interface TagHit {
  index: number;
  length: number;
}

function findAll(re: RegExp, text: string): TagHit[] {
  const hits: TagHit[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    hits.push({ index: m.index, length: m[0].length });
    if (m[0].length === 0) re.lastIndex++;
  }
  return hits;
}

/** Remove markdown code fences (json or otherwise) around a JSON candidate. */
function stripCodeFences(text: string): string {
  let t = text.trim();
  t = t.replace(/^`{3,}[a-zA-Z0-9_-]*[ \t]*\r?\n?/, '');
  t = t.replace(/\r?\n?[ \t]*`{3,}[ \t]*$/, '');
  // stray fences in the middle (e.g. fence closed before </game_state> already handled; handle leftovers)
  t = t.replace(/`{3,}[a-zA-Z0-9_-]*/g, '');
  return t.trim();
}

/** Strip trailing fence / whitespace after narrative. */
function cleanNarrativeTail(text: string): string {
  return text.replace(/\s*`{3,}[a-zA-Z0-9_-]*\s*$/, '').trimEnd();
}

const STRUCT_MAP: Record<string, string> = {
  '：': ':',
  '，': ',',
  '｛': '{',
  '｝': '}',
  '［': '[',
  '］': ']',
};

/**
 * Normalize structural full-width punctuation and curly quotes OUTSIDE of JSON strings.
 * Curly quotes inside legitimate string values are preserved.
 */
function normalizeStructural(src: string): string {
  let out = '';
  let inStr = false;
  let quoteKind: '"' | '“' = '"';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (ch === '\\') {
        out += ch + (src[i + 1] ?? '');
        i++;
        continue;
      }
      if (quoteKind === '"' && ch === '"') {
        inStr = false;
        out += '"';
        continue;
      }
      if (quoteKind === '“' && ch === '”') {
        inStr = false;
        out += '"';
        continue;
      }
      out += ch;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      quoteKind = '"';
      out += '"';
      continue;
    }
    if (ch === '“') {
      // structural opening quote only if previous non-space char is structural
      const prev = out.replace(/\s+$/, '').slice(-1);
      if (prev === '' || '{[,:'.includes(prev)) {
        inStr = true;
        quoteKind = '“';
        out += '"';
        continue;
      }
      out += ch;
      continue;
    }
    out += STRUCT_MAP[ch] ?? ch;
  }
  return out;
}

/** Escape unescaped double quotes that appear inside string values. */
function escapeInnerQuotes(src: string): string {
  let out = '';
  let inStr = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (!inStr) {
      if (ch === '"') inStr = true;
      out += ch;
      continue;
    }
    if (ch === '\\') {
      out += ch + (src[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch === '"') {
      // closing quote if next non-space char is a structural delimiter or end
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j])) j++;
      const next = src[j];
      if (next === undefined || ',:}]'.includes(next)) {
        inStr = false;
        out += '"';
      } else {
        out += '\\"';
      }
      continue;
    }
    if (ch === '\n') {
      out += '\\n';
      continue;
    }
    out += ch;
  }
  return out;
}

/** Remove trailing commas before } or ] outside strings. */
function removeTrailingCommas(src: string): string {
  let out = '';
  let inStr = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      out += ch;
      if (ch === '\\') {
        out += src[i + 1] ?? '';
        i++;
      } else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] === '}' || src[j] === ']') continue;
    }
    out += ch;
  }
  return out;
}

/** Try to close a truncated JSON document. */
function closeTruncated(src: string): string {
  const stack: string[] = [];
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') stack.pop();
  }
  let t = src;
  if (inStr) {
    if (escaped) t = t.slice(0, -1);
    t += '"';
  }
  t = t.replace(/\s+$/, '');
  // dangling colon -> drop key
  if (/:\s*$/.test(t)) {
    t = t.replace(/,?\s*"(?:[^"\\]|\\.)*"\s*:\s*$/, '');
  }
  // dangling comma
  t = t.replace(/,\s*$/, '');
  // dangling incomplete literal (tru, fal, nu) at end
  t = t.replace(/:\s*(t|tr|tru|f|fa|fal|fals|n|nu|nul)$/, ': null');
  // dangling minus / unfinished number like "12." -> keep number by trimming dot
  t = t.replace(/(\d)\.$/, '$1');
  while (stack.length) t += stack.pop();
  return t;
}

function tryJson(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Extract balanced (or truncated) JSON object starting at first '{'. */
function sliceObject(text: string): string {
  const start = text.indexOf('{');
  if (start === -1) return text;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return text.slice(start);
}

export interface JsonRepairResult {
  value: Record<string, unknown> | null;
  repaired: boolean;
  partial: boolean;
}

/** Parse JSON text with progressive tolerant repairs. */
export function parseJsonTolerant(candidate: string): JsonRepairResult {
  const base = stripCodeFences(candidate);
  const obj = sliceObject(base);

  let v = tryJson(obj);
  if (v) return { value: v, repaired: false, partial: false };

  const normalized = normalizeStructural(obj);
  const noTrailing = removeTrailingCommas(normalized);
  v = tryJson(noTrailing);
  if (v) return { value: v, repaired: true, partial: false };

  const escaped = removeTrailingCommas(escapeInnerQuotes(normalized));
  v = tryJson(escaped);
  if (v) return { value: v, repaired: true, partial: false };

  // truncated: try closing, progressively trimming trailing garbage
  for (const src of [escaped, noTrailing]) {
    let attempt = src;
    for (let k = 0; k < 6 && attempt.length > 1; k++) {
      v = tryJson(removeTrailingCommas(closeTruncated(attempt)));
      if (v) return { value: v, repaired: true, partial: true };
      // trim back to previous comma / bracket boundary (drop half-written field)
      const cut = Math.max(attempt.lastIndexOf(','), attempt.lastIndexOf('{'), attempt.lastIndexOf('['));
      if (cut <= 0) break;
      const atBoundaryChar = attempt[cut] !== ',';
      attempt = atBoundaryChar ? attempt.slice(0, cut + 1) : attempt.slice(0, cut);
    }
  }

  const degraded = degradeExtract(escaped);
  if (degraded) return { value: degraded, repaired: true, partial: true };
  return { value: null, repaired: false, partial: false };
}

const KNOWN_KEYS = [
  'ageDelta', 'age', 'maxAgeDelta', 'maxAge', 'lifespan', 'hp', 'hpDelta', 'maxHp',
  'realm', 'cultivation', 'identity', 'region', 'location', 'faction', 'wealth',
  'pillToxicityDelta', 'pillToxicity', 'addSkills', 'removeSkills', 'skills',
  'addKarma', 'resolveKarma', 'karma', 'memory_updates', 'memoryUpdates',
  'highlightEvent', 'choices', 'triggerReincarnation', 'trigger_reincarnation', 'is_dead', 'isDead',
  'ascended', 'settlement', 'notes', 'stats', 'attributes', 'event_updates', 'eventUpdates', 'npc_updates', 'npcUpdates',
];

/** Last-resort: scan top-level known fields individually. */
function degradeExtract(src: string): Record<string, unknown> | null {
  const result: Record<string, unknown> = {};
  let found = 0;
  for (const key of KNOWN_KEYS) {
    const re = new RegExp('"' + key + '"\\s*:\\s*', 'g');
    const m = re.exec(src);
    if (!m) continue;
    const start = m.index + m[0].length;
    const valueText = readValueText(src, start);
    if (valueText === null) continue;
    const wrapped = tryJson('{"v":' + valueText + '}') ?? tryJson('{"v":' + closeTruncated(valueText) + '}');
    if (wrapped && 'v' in wrapped) {
      result[key] = wrapped.v;
      found++;
    }
  }
  return found > 0 ? result : null;
}

function readValueText(src: string, start: number): string | null {
  if (start >= src.length) return null;
  const first = src[start];
  if (first === '{' || first === '[') {
    const open = first;
    const close = first === '{' ? '}' : ']';
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = start; i < src.length; i++) {
      const ch = src[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) return src.slice(start, i + 1);
      }
    }
    return src.slice(start);
  }
  if (first === '"') {
    let escaped = false;
    for (let i = start + 1; i < src.length; i++) {
      const ch = src[i];
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') return src.slice(start, i + 1);
    }
    return src.slice(start);
  }
  const m = src.slice(start).match(/^(-?\d+(?:\.\d+)?|true|false|null)/);
  return m ? m[0] : null;
}

/** Map common alias keys produced by models onto canonical payload fields. */
function normalizeAliases(obj: Record<string, unknown>): GameStatePayload {
  const p: Record<string, unknown> = { ...obj };
  if (p.realm === undefined && typeof p.cultivation === 'string') p.realm = p.cultivation;
  if (p.addKarma === undefined && Array.isArray(p.karma)) p.addKarma = p.karma;
  if (p.addKarma === undefined && Array.isArray(p.karma_add)) p.addKarma = p.karma_add;
  if (p.region === undefined && typeof p.location === 'string') p.region = p.location;
  if (p.maxAge === undefined && typeof p.lifespan === 'number') p.maxAge = p.lifespan;
  const dead = p.is_dead ?? p.isDead ?? p.trigger_reincarnation;
  if (p.triggerReincarnation === undefined && (dead === true || dead === 'true')) {
    p.triggerReincarnation = true;
  }
  for (const nestKey of ['stats', 'attributes']) {
    const nest = p[nestKey];
    if (nest && typeof nest === 'object' && !Array.isArray(nest)) {
      for (const [k, v] of Object.entries(nest as Record<string, unknown>)) {
        if (p[k] === undefined) p[k] = v;
      }
    }
  }
  return p as GameStatePayload;
}

export function stripGameStateForDisplay(raw: string): string {
  const opens = findAll(OPEN_TAG_RE, raw);
  if (opens.length > 0) {
    return cleanNarrativeTail(raw.slice(0, opens[0].index));
  }

  // Hide a partially streamed opening tag at the very end, e.g. "<game_st", "[g", "[game_", "【g"
  const partial = findPartialOpenTail(raw);
  if (partial !== -1) {
    return cleanNarrativeTail(raw.slice(0, partial));
  }

  // Fenced JSON game state without tags at the end: hide once it starts looking like state JSON
  const fence = raw.search(/`{3,}(?:json)?\s*\{\s*["“]?\s*(?:ageDelta|age|hp|realm|choices|maxHp)/i);
  if (fence !== -1) return raw.slice(0, fence).trimEnd();

  return raw;
}

export interface ParsedGameResponse {
  narrative: string;
  payload: GameStatePayload | null;
  parseWarning: boolean;
  /** Raw tail of model output, only populated when parsing failed (for diagnostics). */
  rawTail?: string;
}

function buildRawTail(raw: string): string {
  const opens = findAll(OPEN_TAG_RE, raw);
  if (opens.length > 0) return raw.slice(opens[opens.length - 1].index).slice(0, 1500);
  return raw.slice(-1000);
}

export function parseGameResponse(raw: string): ParsedGameResponse {
  const opens = findAll(OPEN_TAG_RE, raw);

  if (opens.length > 0) {
    const open = opens[opens.length - 1];
    const narrative = cleanNarrativeTail(raw.slice(0, opens[0].index)).trim() || '（天机晦暗，书页无字。）';
    const afterOpen = raw.slice(open.index + open.length);
    const closes = findAll(CLOSE_TAG_RE, afterOpen);
    const jsonBlock = closes.length > 0 ? afterOpen.slice(0, closes[0].index) : afterOpen;
    const res = parseJsonTolerant(jsonBlock);
    if (res.value) {
      return { narrative, payload: normalizeAliases(res.value), parseWarning: false };
    }
    return { narrative, payload: null, parseWarning: true, rawTail: buildRawTail(raw) };
  }

  // No tags: look for fenced or bare trailing JSON object that looks like game state
  const fenceRe = /`{3,}(?:json)?\s*(\{[\s\S]*?)(?:`{3,}|$)/gi;
  let fm: RegExpExecArray | null;
  let lastFence: RegExpExecArray | null = null;
  while ((fm = fenceRe.exec(raw)) !== null) lastFence = fm;
  if (lastFence && lastFence.index !== undefined) {
    const res = parseJsonTolerant(lastFence[1]);
    if (res.value && looksLikeGameState(res.value)) {
      const narrative = raw.slice(0, lastFence.index).trim() || '（书页微颤，墨痕渐显。）';
      return { narrative, payload: normalizeAliases(res.value), parseWarning: false };
    }
  }

  const lastBrace = raw.lastIndexOf('{');
  if (lastBrace !== -1) {
    // Only consider a bare object if it starts on its own line near the end
    const before = raw.slice(0, lastBrace);
    if (/\n\s*$/.test(before) || before.trim() === '') {
      const res = parseJsonTolerant(raw.slice(lastBrace));
      if (res.value && looksLikeGameState(res.value)) {
        const narrative = before.trim() || '（书页微颤，墨痕渐显。）';
        return { narrative, payload: normalizeAliases(res.value), parseWarning: false };
      }
    }
  }

  return {
    narrative: raw.trim() || '（天机晦暗，未得回应。）',
    payload: null,
    parseWarning: true,
    rawTail: buildRawTail(raw),
  };
}

function looksLikeGameState(v: Record<string, unknown>): boolean {
  return KNOWN_KEYS.some((k) => k in v);
}

/**
 * 解析静默补抽返回的文本：兼容裸 JSON、json 代码块、<game_state>/[game_state] 标签、
 * 前后废话、截断，以及 {"game_state": {...}} / [{...}] 这类外层包裹。
 */
export function parseRepairResponse(raw: string): ParsedGameResponse {
  const first = parseGameResponse(raw);
  if (!first.parseWarning && first.payload) return first;
  const tolerant = parseJsonTolerant(raw);
  const candidates: unknown[] = [];
  if (tolerant.value) {
    const v = tolerant.value as Record<string, unknown>;
    candidates.push(v);
    for (const key of ['game_state', 'gameState', 'state', 'data', 'result', 'status']) {
      if (v[key] && typeof v[key] === 'object') candidates.push(v[key]);
    }
  }
  // 顶层数组 [{...}]
  const arrStart = raw.indexOf('[');
  const objStart = raw.indexOf('{');
  if (arrStart !== -1 && (objStart === -1 || arrStart < objStart)) {
    const inner = raw.slice(arrStart + 1);
    const r = parseJsonTolerant(inner);
    if (r.value) candidates.push(r.value);
  }
  for (const c of candidates) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
    const obj = normalizeAliases(c as Record<string, unknown>);
    if (looksLikeGameState(obj as Record<string, unknown>)) {
      return { narrative: '', payload: obj, parseWarning: false };
    }
  }
  return first;
}
