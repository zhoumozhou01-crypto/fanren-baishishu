/** 判定是否为 Tag 风格生图模型（NovelAI / FLUX 等） */
export function isTagStyleImageModel(model: string | undefined | null): boolean {
  return /nai|novelai|flux/i.test(model || '');
}

const DEFAULT_STYLE_PROMPT_FOR_TAGS = '东方古典仙侠水墨厚涂立绘，精致古风服饰，清冷仙侠光影，五官清晰，柔和轮廓光，无文字水印';
const LEGACY_STYLE_PROMPT_FOR_TAGS = '东方古典暗黑仙侠水墨厚涂立绘，精致古风服饰，氛围光影，无文字水印';

import type {
  CharacterState,
  NpcChangePill,
  NpcProfile,
  NpcSnapshot,
  NpcStatus,
  NpcUpdateInput,
  SaveSlot,
} from '../types/game';

export interface AffinityTierMeta {
  label: string;
  tone: 'positive' | 'negative' | 'gold' | 'neutral';
  badgeCls: string;
  barCls: string;
}

export function clampAffinity(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(-100, Math.min(100, Math.round(val)));
}

/** 好感度六阶关系映射（-100 ~ +100） */
export function getAffinityTier(affinity: number): AffinityTierMeta {
  const a = clampAffinity(affinity);
  if (a <= -60) {
    return {
      label: '不死不休',
      tone: 'negative',
      badgeCls: 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)] text-[var(--accent-seal)]',
      barCls: 'bg-[#b6241d]',
    };
  }
  if (a <= -20) {
    return {
      label: '敌视戒备',
      tone: 'negative',
      badgeCls: 'bg-[var(--accent-seal-soft)]/70 border-[var(--accent-seal)]/55 text-[var(--accent-seal)]',
      barCls: 'bg-[#993e36]',
    };
  }
  if (a <= 19) {
    return {
      label: '萍水相逢',
      tone: 'neutral',
      badgeCls: 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]',
      barCls: 'bg-[var(--text-muted)]',
    };
  }
  if (a <= 59) {
    return {
      label: '颇有好感',
      tone: 'positive',
      badgeCls: 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/55 text-[var(--accent-jade)]',
      barCls: 'bg-[var(--accent-jade)]',
    };
  }
  if (a <= 89) {
    return {
      label: '生死之交',
      tone: 'gold',
      badgeCls: 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--accent-gold)]',
      barCls: 'bg-[var(--accent-gold)]',
    };
  }
  return {
    label: '倾心托命',
    tone: 'gold',
    badgeCls: 'bg-gradient-to-r from-[var(--accent-seal-soft)] to-[var(--accent-gold-soft)] border-[var(--accent-gold)] text-[var(--accent-gold)]',
    barCls: 'bg-gradient-to-r from-[var(--accent-seal)] to-[var(--accent-gold)]',
  };
}

const ESCAPE_STATUS_RE =
  /逃跑|逃走|逃脱|逃生|逃亡|流亡|遁走|遁逃|逃遁|逃离|逃掉|逃出|逃入|逃进|逃往|逃窜|逃过|死里逃生|杀出重围|脱身|跑掉|撤走|撤离|远遁|遁去|遁离/;

/** 明确表示本人已经死亡的说法。单个「死、亡、故、杀、陨」字不算。 */
const CLEAR_DEATH_RE =
  /死亡|身故|身亡|已故|故去|故亡|亡故|已死|死去|死了|病死|老死|惨死|横死|战死|猝死|暴毙|毙命|丧命|殒命|陨落|陨灭|坐化|身陨|仙逝|逝世|去世|过世|离世|阵亡|殉难|殉命|气绝|断气|咽气|命丧|遇害|被杀|被.{0,4}(?:杀死|斩杀|击杀|诛杀|杀害|所杀)|尸骨无存|魂飞魄散|香消玉殒|生死道消|dead|deceased/;

const NEGATED_DEATH_RE =
  /(?:未|没|没有|并未|不曾|尚未|未曾|不是|并非|不会|不至于|免于|免遭)(?:有|曾|会|被|遭)?(?:死亡|身故|身亡|死去|死|陨落|丧命|遇害|被杀)/;

const ALIVE_STATUS_RE = /^(?:alive|living)$|在世|活着|存活|生还|尚在|健在|还活着/;

const UNKNOWN_STATUS_RE = /^(?:unknown|missing)$|失联|失踪|未知|下落不明/;

/**
 * 判断模型写下的人物状态。
 * 只有明确死亡才返回 dead；逃跑、逃生、逃亡等仍算在世。
 * 返回 null 表示原文看不出生死。
 */
export function classifyNpcStatus(v: unknown): NpcStatus | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'dead') return 'dead';
  const escaped = ESCAPE_STATUS_RE.test(s);
  const negated = NEGATED_DEATH_RE.test(s);
  if (!escaped && !negated && CLEAR_DEATH_RE.test(s)) return 'dead';
  // 「死里逃生」带「活」以外的情况：先认逃跑，再认失联，避免「逃亡」被当成死亡
  if (escaped || negated) return 'alive';
  if (UNKNOWN_STATUS_RE.test(s)) return 'unknown';
  if (ALIVE_STATUS_RE.test(s)) return 'alive';
  return null;
}

export function normalizeNpcStatus(v: unknown): NpcStatus {
  return classifyNpcStatus(v) ?? 'alive';
}

const NARRATIVE_ESCAPE_RE =
  /逃跑|逃走|逃脱|逃生|逃亡|遁走|遁逃|逃遁|逃离|逃掉|逃出|逃入|逃进|逃往|逃去|逃开|逃窜|逃过一劫|逃过了一劫|逃过此劫|逃过了这一劫|逃过一难|逃过了这一难|逃出生天|死里逃生|杀出重围|得以脱身|脱身而去|跑掉|撤走|撤离|遁入|遁出|遁离/;

const NARRATIVE_ESCAPE_NEG_RE =
  /(?:没能|未能|没有|无法|不曾|来不及|难以|不能|不得)(?:再|及时)?(?:逃跑|逃走|逃脱|逃生|逃离|逃出|逃掉|脱身|遁走)|逃不掉|逃不了|无路可逃|无处可逃|插翅难逃|在劫难逃/;

const NARRATIVE_DEATH_STATE_RE =
  /死亡|身故|身亡|已故|故去|亡故|已死|死去|死了|惨死|横死|战死|暴毙|毙命|丧命|殒命|陨落|坐化|身陨|气绝|断气|咽气|命丧|魂飞魄散|尸骨无存|香消玉殒|没了气息|没有了气息|停止了呼吸|生机断绝|生机全无/;

const NARRATIVE_KILL_RE =
  /杀死|斩杀|击杀|诛杀|杀害|杀掉|砍死|刺死|打死|灭杀|格杀|轰杀|镇杀|所杀/;

const NARRATIVE_DEATH_NEG_RE =
  /(?:未|没|没有|并未|不曾|尚未|未曾|不是|并非)(?:有|曾|被|遭)?(?:死亡|身故|身亡|死去|死|陨落|丧命)/;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function namesInOrder(clause: string, names: string[]): string[] {
  return names
    .filter((x) => x.length >= 2 && clause.includes(x))
    .sort((a, b) => clause.indexOf(a) - clause.indexOf(b));
}

/** 判断一个点名分句里，这个人是逃走了还是死了。 */
function judgeNamedClause(clause: string, name: string, names: string[]): { escaped: boolean; died: boolean } {
  const out = { escaped: false, died: false };
  const escapedHere = NARRATIVE_ESCAPE_RE.test(clause) && !NARRATIVE_ESCAPE_NEG_RE.test(clause);
  const negatedDeath = NARRATIVE_DEATH_NEG_RE.test(clause);
  const stateDeath = NARRATIVE_DEATH_STATE_RE.test(clause) && !negatedDeath;
  const kill = NARRATIVE_KILL_RE.test(clause) && !negatedDeath;
  if (!stateDeath && !kill) {
    out.escaped = escapedHere;
    return out;
  }

  const n = escapeRegExp(name);
  const killVerb = '(?:杀死|斩杀|击杀|诛杀|杀害|杀掉|砍死|刺死|打死|灭杀|格杀|轰杀|镇杀)';
  // 本人是动手的一方：渊主斩杀了追兵 / 追兵被渊主斩杀
  const isKiller =
    new RegExp(n + '[^，。]{0,4}' + killVerb).test(clause) ||
    new RegExp('被' + n + '[^，。]{0,4}' + killVerb).test(clause);
  // 本人是被害的一方：斩杀了渊主 / 渊主被斩杀
  const isVictim =
    new RegExp(killVerb + '了?' + n).test(clause) ||
    new RegExp(n + '[^，。]{0,8}被[^，。]{0,12}' + killVerb).test(clause) ||
    new RegExp(n + '[^，。]{0,6}被[^，。]{0,8}所杀').test(clause);

  if (isVictim) out.died = true;
  else if (stateDeath && !isKiller) {
    const others = names.filter((o) => o !== name && o.length >= 2 && clause.includes(o));
    if (others.length === 0) out.died = true;
    else {
      const deathIdx = clause.search(NARRATIVE_DEATH_STATE_RE);
      const dist = (who: string) => {
        let best = Infinity;
        let from = 0;
        while (true) {
          const i = clause.indexOf(who, from);
          if (i < 0) break;
          best = Math.min(best, Math.abs(i - deathIdx));
          from = i + who.length;
        }
        return best;
      };
      out.died = dist(name) <= Math.min(...others.map(dist));
    }
  } else if (kill && !isKiller) {
    // 有杀戮说法但分不清谁死：不认定这个人逃掉了
    out.died = true;
  }
  if (escapedHere && !out.died) out.escaped = true;
  return out;
}

/**
 * 本回合正文是否明确写了这个已有人物逃走，并且没有写这个人死亡。
 * 按人名就近判断；「你」或主角的死亡不算到同伴身上。
 */
export function narrativeShowsEscapedAlive(
  narrative: string | undefined | null,
  name: string,
  knownNames: string[],
  protagonistName?: string
): boolean {
  const story = typeof narrative === 'string' ? narrative : '';
  const who = (name || '').trim();
  if (!story || who.length < 2 || !story.includes(who)) return false;
  const hero = (protagonistName || '').trim();
  const names = Array.from(
    new Set([who, ...knownNames.map((x) => (x || '').trim()), hero].filter((x) => x.length >= 2))
  );
  let escaped = false;
  let died = false;
  const sentences = story.split(/(?<=[。！？!?\n])/);
  for (const sentence of sentences) {
    if (!sentence.includes(who)) continue;
    const clauses = sentence.split(/[，,；;、：:]/).map((c) => c.trim()).filter(Boolean);
    let lastNamed: string[] = [];
    for (const clause of clauses) {
      const named = namesInOrder(clause, names);
      if (named.length > 0) {
        const jointEscape =
          !named.includes(who) &&
          lastNamed.includes(who) &&
          /一同|一起|一道|二人|两人|两人|双双|结伴|同行/.test(clause) &&
          NARRATIVE_ESCAPE_RE.test(clause) &&
          !NARRATIVE_ESCAPE_NEG_RE.test(clause);
        if (jointEscape) escaped = true;
        lastNamed = named.includes(who) || jointEscape ? Array.from(new Set([...lastNamed, ...named])) : named;
        if (!named.includes(who)) continue;
        const v = judgeNamedClause(clause, who, names);
        if (v.died) died = true;
        if (v.escaped) escaped = true;
        continue;
      }
      if (!lastNamed.includes(who)) continue;
      const aboutHero = /你|主角/.test(clause) || (hero.length >= 2 && clause.includes(hero));
      if (aboutHero) continue;
      const deathHere =
        (NARRATIVE_DEATH_STATE_RE.test(clause) ||
          /被[^，。]{0,10}(?:杀死|斩杀|击杀|诛杀|杀害|所杀)/.test(clause)) &&
        !NARRATIVE_DEATH_NEG_RE.test(clause);
      const escapeHere = NARRATIVE_ESCAPE_RE.test(clause) && !NARRATIVE_ESCAPE_NEG_RE.test(clause);
      if (deathHere) {
        const reflexive = /自己|自身/.test(clause);
        if (reflexive && lastNamed.length > 1) {
          if (lastNamed[0] === who) died = true;
        } else {
          died = true;
        }
      } else if (escapeHere) {
        escaped = true;
      }
    }
  }
  return escaped && !died;
}

const normName = (n: string) => n.replace(/[\s【】\[\]「」《》]/g, '').toLowerCase();

export interface ApplyNpcUpdatesResult {
  npcs: NpcProfile[];
  changes: NpcChangePill[];
}

function extractNpcUpdateList(updates: unknown): NpcUpdateInput[] {
  if (!updates) return [];
  if (Array.isArray(updates)) return updates as NpcUpdateInput[];
  if (typeof updates === 'object') {
    const u = updates as Record<string, unknown>;
    const list: NpcUpdateInput[] = [];
    for (const key of ['upsert', 'add', 'update', 'items', 'list']) {
      const v = u[key];
      if (Array.isArray(v)) list.push(...(v as NpcUpdateInput[]));
      else if (v && typeof v === 'object') list.push(v as NpcUpdateInput);
    }
    if (list.length === 0 && typeof u.name === 'string') {
      list.push(u as NpcUpdateInput);
    }
    return list;
  }
  return [];
}


function clipNpcText(v: unknown, max: number): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

const CN_AGE_DIGIT: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 贰: 2, 两: 2, 俩: 2, 三: 3, 叁: 3, 四: 4, 肆: 4,
  五: 5, 伍: 5, 六: 6, 陆: 6, 七: 7, 柒: 7, 八: 8, 捌: 8, 九: 9, 玖: 9,
};

function cnAgeDigit(ch: string): number | undefined {
  if (ch >= '0' && ch <= '9') return Number(ch);
  return CN_AGE_DIGIT[ch];
}

/** 把一段中文数字（可夹阿拉伯数字）读成整数。二十七八这类相邻个位取前一个。 */
function parseChineseNumeral(raw: string): number | undefined {
  const s = raw.replace(/廿/g, '二十').replace(/卅/g, '三十');
  if (!s) return undefined;
  let total = 0;
  let section = 0;
  let number = 0;
  let saw = false;
  let prevDigit = false;
  for (const ch of s) {
    const d = cnAgeDigit(ch);
    if (d !== undefined) {
      if (prevDigit) continue;
      number = d;
      saw = true;
      prevDigit = true;
      continue;
    }
    prevDigit = false;
    if (ch === '十' || ch === '拾') {
      section += (number || 1) * 10;
      number = 0;
      saw = true;
    } else if (ch === '百' || ch === '佰') {
      section += (number || 1) * 100;
      number = 0;
      saw = true;
    } else if (ch === '千' || ch === '仟') {
      section += (number || 1) * 1000;
      number = 0;
      saw = true;
    } else if (ch === '万') {
      total += (section + (number || 1)) * 10000;
      section = 0;
      number = 0;
      saw = true;
    }
  }
  if (!saw) return undefined;
  return total + section + number;
}

function clampStoredAge(n: number): number | undefined {
  if (!Number.isFinite(n)) return undefined;
  const r = Math.round(n);
  return r >= 1 && r <= 9999 ? r : undefined;
}

function toHalfWidthDigits(text: string): string {
  return text.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30));
}

/**
 * 从一段年龄写法里读出整数岁数。
 * 支持 40、"40岁"、四十岁、四十上下、三十出头、五十来岁、二十七八、百余岁、两百多岁。
 */
function parseAgePhrase(input: string): number | undefined {
  const text = toHalfWidthDigits(input).replace(/\s+/g, '');
  if (!text) return undefined;
  const arabic = text.match(/(\d+(?:\.\d+)?)/);
  if (arabic) {
    let n = Number(arabic[1]);
    if (/出头/.test(text) && Number.isFinite(n)) n += 2;
    return clampStoredAge(n);
  }
  const cn = text.match(/[零〇一二两三四五六七八九十百千万廿卅壹贰叁肆伍陆柒捌玖拾佰仟俩]+/);
  if (!cn) return undefined;
  let n = parseChineseNumeral(cn[0]);
  if (n === undefined) return undefined;
  if (/出头/.test(text)) n += 2;
  return clampStoredAge(n);
}

/** 读取 NPC 年龄：接受 1~9999 的正整数，以及常见中文数字和约数写法 */
export function normalizeNpcAge(v: unknown): number | undefined {
  if (typeof v === 'number') return clampStoredAge(v);
  if (typeof v !== 'string' || !v.trim()) return undefined;
  const trimmed = toHalfWidthDigits(v.trim());
  const direct = Number(trimmed.replace(/岁$/, ''));
  if (Number.isFinite(direct)) return clampStoredAge(direct);
  return parseAgePhrase(trimmed);
}

const AGE_NUM = '[0-9０-９零〇一二两三四五六七八九十百千万廿卅壹贰叁肆伍陆柒捌玖拾佰仟俩]+';

/** 从外貌或简介里找出明确写出的岁数。没有岁数标记的数字（如三阶、三十两）不算。 */
function extractAgeMention(text: string): number | undefined {
  const src = toHalfWidthDigits(text || '');
  if (!src.trim()) return undefined;
  const patterns = [
    new RegExp('(' + AGE_NUM + ')\\s*(?:多|余|来)?\\s*[岁歲]'),
    new RegExp('(' + AGE_NUM + ')\\s*(?:上下|左右|出头)'),
    new RegExp('(?:年方|芳龄|年约|约莫|年纪|年岁)\\s*(' + AGE_NUM + ')'),
    /([一二两三四五六七八九])十([一二三四五六七八九])([一二三四五六七八九])/,
  ];
  for (const re of patterns) {
    const m = src.match(re);
    if (!m) continue;
    const phrase = m[0];
    const age = parseAgePhrase(phrase);
    if (age !== undefined) return age;
  }
  return undefined;
}

function realmAgeBonus(realm: string): number {
  const r = realm || '';
  if (/渡劫|大乘/.test(r)) return 800;
  if (/合体/.test(r)) return 600;
  if (/炼虚/.test(r)) return 400;
  if (/化神/.test(r)) return 250;
  if (/元婴|法相/.test(r)) return 120;
  if (/金丹|结丹|玄丹|金身/.test(r)) return 50;
  if (/筑基|灵台/.test(r)) return 15;
  return 0;
}

/**
 * 新增 NPC 漏填年龄时的兜底：先从外貌、简介里提取岁数；
 * 没有具体数字时，按少年/青年/中年/老者等明显年龄词给一个整数，高阶修士再适当抬高。
 */
export function inferNpcAgeFromText(
  appearance?: string,
  summary?: string,
  title?: string,
  realm?: string
): number {
  const look = [appearance, summary].map((x) => String(x ?? '')).join(' ');
  const mentioned = extractAgeMention(look) ?? extractAgeMention(String(title ?? ''));
  if (mentioned !== undefined) return mentioned;

  const words = [appearance, summary, title].map((x) => String(x ?? '')).join(' ');
  let base = 24;
  if (/幼童|孩童|稚子|小儿|女童|男童|稚龄/.test(words)) base = 10;
  else if (/少年|少女/.test(words)) base = 16;
  else if (/老者|老汉|长老|老翁|老妪|老妇|老婆婆|老头|老太|苍老|鹤发|老朽/.test(words)) base = 65;
  else if (/中年/.test(words)) base = 42;
  else if (/少妇|嫂子/.test(words)) base = 30;
  else if (/青年|姑娘/.test(words)) base = 22;

  return clampStoredAge(base + realmAgeBonus(String(realm ?? ''))) ?? base;
}

function readNpcAge(raw: NpcUpdateInput): number | undefined {
  const rec = raw as unknown as Record<string, unknown>;
  for (const key of ['age', '年龄']) {
    const age = normalizeNpcAge(rec[key]);
    if (age !== undefined) return age;
  }
  return undefined;
}

function readNpcOptional(raw: NpcUpdateInput, keys: string[], max: number): string | undefined {
  const rec = raw as unknown as Record<string, unknown>;
  for (const key of keys) {
    if (rec[key] === undefined || rec[key] === null) continue;
    const text = clipNpcText(rec[key], max);
    if (text) return text;
  }
  return undefined;
}

/** 应用 AI 的 npc_updates：建档或就地更新，记录回合快照以支持撤回/重生成精准回滚。 */
export function applyNpcUpdates(
  current: NpcProfile[] | undefined,
  updates: unknown,
  ctx: { turnId: string; lifeNumber: number; skip?: boolean; narrative?: string; protagonistName?: string }
): ApplyNpcUpdatesResult {
  const npcs: NpcProfile[] = Array.isArray(current)
    ? current.map((n) => ({
        ...n,
        historySnapshots: Array.isArray(n.historySnapshots) ? [...n.historySnapshots] : undefined,
      }))
    : [];
  const changes: NpcChangePill[] = [];
  if (ctx.skip) return { npcs, changes };

  const items = extractNpcUpdateList(updates);
  if (items.length === 0) return { npcs, changes };

  const now = Date.now();
  let seq = 0;

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name ?? '').trim().slice(0, 24);
    if (!name) continue;
    const nn = normName(name);
    const existing = npcs.find((x) => (raw.id && x.id === raw.id) || normName(x.name) === nn);

    const rawDelta =
      typeof raw.affinityDelta === 'number'
        ? raw.affinityDelta
        : typeof raw.affinity_delta === 'number'
          ? raw.affinity_delta
          : undefined;
    const rawAbs = typeof raw.affinity === 'number' ? raw.affinity : undefined;

    if (existing) {
      const snap: NpcSnapshot = {
        turnId: ctx.turnId,
        title: existing.title,
        gender: existing.gender,
        realm: existing.realm,
        appearance: existing.appearance,
        personality: existing.personality,
        affinity: existing.affinity,
        status: existing.status,
        summary: existing.summary,
        updatedAt: existing.updatedAt,
        ...(existing.currentGoal ? { currentGoal: existing.currentGoal } : {}),
        ...(existing.location ? { location: existing.location } : {}),
        ...(existing.condition ? { condition: existing.condition } : {}),
      ...(typeof existing.age === 'number' ? { age: existing.age } : {}),
        ...copyPastLifeAffinityFields(existing),
      };
      const prevSnaps = existing.historySnapshots ?? [];
      // 同一回合若已留过修改前快照（例如正文更新之后又做了时间流逝演化），保留最早那份，撤回才能回到本回合开始前。
      if (!prevSnaps.some((s) => s.turnId === ctx.turnId)) {
        existing.historySnapshots = [...prevSnaps, snap].slice(-5);
      }

      const prevAff = existing.affinity;
      const prevStatus = existing.status;

      if (raw.title && String(raw.title).trim()) existing.title = String(raw.title).trim().slice(0, 32);
      if (raw.gender && String(raw.gender).trim()) existing.gender = String(raw.gender).trim().slice(0, 8);
      if (raw.realm && String(raw.realm).trim()) existing.realm = String(raw.realm).trim().slice(0, 24);
      if (raw.appearance && String(raw.appearance).trim()) {
        existing.appearance = String(raw.appearance).trim().slice(0, 140);
      }
      if (raw.personality && String(raw.personality).trim()) {
        existing.personality = String(raw.personality).trim().slice(0, 60);
      }
      if (raw.status !== undefined && String(raw.status).trim()) {
        const judged = classifyNpcStatus(raw.status);
        if (judged === 'dead') {
          const escapedAlive =
            prevStatus !== 'dead' &&
            narrativeShowsEscapedAlive(
              ctx.narrative,
              existing.name,
              npcs.map((n) => n.name),
              ctx.protagonistName
            );
          // 正文写明此人逃走且没写此人死亡时，不把活人改成身故
          if (!escapedAlive) existing.status = 'dead';
        } else if (judged === 'unknown') {
          if (prevStatus !== 'dead') existing.status = 'unknown';
        } else if (judged === 'alive') {
          const rawText = String(raw.status).trim().toLowerCase();
          const explicitAlive = ALIVE_STATUS_RE.test(rawText);
          // 逃跑类说法不能让已经身故的人复活；明确写在世才恢复
          if (prevStatus !== 'dead' || explicitAlive) existing.status = 'alive';
        }
        // 原文看不出生死时，保留原来的状态
      }
      if (raw.summary && String(raw.summary).trim()) {
        existing.summary = String(raw.summary).trim().slice(0, 220);
      }
      const nextGoal = readNpcOptional(raw, ['currentGoal', 'current_goal'], 36);
      if (nextGoal) existing.currentGoal = nextGoal;
      const nextLocation = readNpcOptional(raw, ['location'], 20);
      if (nextLocation) existing.location = nextLocation;
      const nextCondition = readNpcOptional(raw, ['condition'], 20);
      if (nextCondition) existing.condition = nextCondition;
      const nextAge = readNpcAge(raw);
      if (nextAge !== undefined) existing.age = nextAge;

      if (rawDelta !== undefined && Number.isFinite(rawDelta)) {
        existing.affinity = clampAffinity(prevAff + rawDelta);
      } else if (rawAbs !== undefined && Number.isFinite(rawAbs)) {
        existing.affinity = clampAffinity(rawAbs);
      }
      existing.updatedAt = now;

      const diff = existing.affinity - prevAff;
      const tier = getAffinityTier(existing.affinity);
      if (prevStatus !== 'dead' && existing.status === 'dead') {
        changes.push({
          id: existing.id,
          name: existing.name,
          kind: 'dead',
          delta: diff !== 0 ? diff : undefined,
          affinity: existing.affinity,
          relationLabel: '已故',
          tone: 'negative',
        });
      } else if (diff > 0) {
        changes.push({
          id: existing.id,
          name: existing.name,
          kind: 'up',
          delta: diff,
          affinity: existing.affinity,
          relationLabel: tier.label,
          tone: tier.tone === 'neutral' ? 'positive' : tier.tone,
        });
      } else if (diff < 0) {
        changes.push({
          id: existing.id,
          name: existing.name,
          kind: 'down',
          delta: diff,
          affinity: existing.affinity,
          relationLabel: tier.label,
          tone: 'negative',
        });
      }
    } else {
      const initAff =
        rawAbs !== undefined && Number.isFinite(rawAbs)
          ? clampAffinity(rawAbs)
          : rawDelta !== undefined && Number.isFinite(rawDelta)
            ? clampAffinity(rawDelta)
            : 0;
      const status = raw.status !== undefined ? normalizeNpcStatus(raw.status) : 'alive';
      const npc: NpcProfile = {
        id: 'npc-' + now + '-' + seq++ + '-' + Math.random().toString(36).slice(2, 6),
        name,
        title: String(raw.title ?? '').trim().slice(0, 32) || '江湖人士',
        gender: String(raw.gender ?? '').trim().slice(0, 8) || '未知',
        realm: String(raw.realm ?? '').trim().slice(0, 24) || '凡人',
        appearance: String(raw.appearance ?? '').trim().slice(0, 140),
        personality: String(raw.personality ?? '').trim().slice(0, 60),
        affinity: initAff,
        status,
        metLife: ctx.lifeNumber,
        summary: String(raw.summary ?? '').trim().slice(0, 220) || '初遇于微末江湖，尚待进一步往来。',
        sourceTurnId: ctx.turnId,
        updatedAt: now,
      };
      const initGoal = readNpcOptional(raw, ['currentGoal', 'current_goal'], 36);
      if (initGoal) npc.currentGoal = initGoal;
      const initLocation = readNpcOptional(raw, ['location'], 20);
      if (initLocation) npc.location = initLocation;
      const initCondition = readNpcOptional(raw, ['condition'], 20);
      if (initCondition) npc.condition = initCondition;
      const initAge = readNpcAge(raw);
      if (initAge !== undefined) npc.age = initAge;
      else npc.age = inferNpcAgeFromText(npc.appearance, npc.summary, npc.title, npc.realm);
      npcs.push(npc);
      const tier = getAffinityTier(npc.affinity);
      changes.push({
        id: npc.id,
        name: npc.name,
        kind: status === 'dead' ? 'dead' : initAff < -19 ? 'down' : initAff > 19 ? 'up' : 'new',
        delta: initAff !== 0 ? initAff : undefined,
        affinity: npc.affinity,
        relationLabel: status === 'dead' ? '已故' : tier.label,
        tone: status === 'dead' ? 'negative' : tier.tone,
      });
    }
  }

  return { npcs, changes };
}

/** 撤回 / 重新生成：删除该回合新增的 NPC，并将该回合修改过的既有 NPC 还原到修改前快照。 */
export function rollbackNpcsByTurnId(npcs: NpcProfile[] | undefined, turnId: string | null): NpcProfile[] {
  const list = Array.isArray(npcs) ? npcs : [];
  if (!turnId) return list;
  return list
    .filter((n) => n.sourceTurnId !== turnId)
    .map((n) => {
      const snaps = Array.isArray(n.historySnapshots) ? n.historySnapshots : [];
      const match = snaps.find((s) => s.turnId === turnId);
      if (!match) return n;
      const kept = snaps.filter((s) => s.turnId !== turnId);
      const restored: NpcProfile = {
        ...n,
        title: match.title,
        gender: match.gender,
        realm: match.realm,
        appearance: match.appearance,
        personality: match.personality,
        affinity: match.affinity,
        status: match.status,
        summary: match.summary,
        updatedAt: match.updatedAt,
      };
      if (match.currentGoal) restored.currentGoal = match.currentGoal;
      else delete restored.currentGoal;
      if (match.location) restored.location = match.location;
      else delete restored.location;
      if (match.condition) restored.condition = match.condition;
      else delete restored.condition;
      if (typeof match.age === 'number') restored.age = match.age;
      else delete restored.age;
      if (typeof match.pastLifeAffinity === 'number') restored.pastLifeAffinity = match.pastLifeAffinity;
      else delete restored.pastLifeAffinity;
      if (typeof match.pastLifeAffinityLife === 'number') restored.pastLifeAffinityLife = match.pastLifeAffinityLife;
      else delete restored.pastLifeAffinityLife;
      if (kept.length > 0) restored.historySnapshots = kept;
      else delete restored.historySnapshots;
      return restored;
    });
}

const CULTIVATOR_REALM_RE = /通灵|灵台|筑基|金丹|元婴|化神|炼虚|合体|大乘|渡劫|仙|妖王|大妖|真君|道君/;


function copyPastLifeAffinityFields(src: {
  pastLifeAffinity?: number;
  pastLifeAffinityLife?: number;
}): { pastLifeAffinity?: number; pastLifeAffinityLife?: number } {
  return {
    ...(typeof src.pastLifeAffinity === 'number' && Number.isFinite(src.pastLifeAffinity)
      ? { pastLifeAffinity: src.pastLifeAffinity }
      : {}),
    ...(typeof src.pastLifeAffinityLife === 'number' && Number.isFinite(src.pastLifeAffinityLife)
      ? { pastLifeAffinityLife: src.pastLifeAffinityLife }
      : {}),
  };
}

function isPastLifeNpc(n: NpcProfile, nextLifeNumber: number): boolean {
  if (typeof n.metLife === 'number' && Number.isFinite(n.metLife)) return n.metLife < nextLifeNumber;
  return nextLifeNumber > 1;
}

/**
 * 转生进入新一世：前世人物的当世好感归零。
 * 原好感不为 0 时归档到 pastLifeAffinity；已经是 0 时不拿 0 覆盖先前归档。
 * aliveOnly 用于落盘前兜底，只再检查前世在世故人。
 */
export function archivePastLifeAffinityForNewLife(
  npcs: NpcProfile[] | undefined,
  nextLifeNumber: number,
  options?: { aliveOnly?: boolean }
): NpcProfile[] {
  const list = Array.isArray(npcs) ? npcs : [];
  if (!Number.isFinite(nextLifeNumber) || nextLifeNumber <= 1) return list;
  const aliveOnly = options?.aliveOnly === true;
  const endedLife = Math.max(1, Math.round(nextLifeNumber) - 1);
  return list.map((n) => {
    if (!n || !isPastLifeNpc(n, nextLifeNumber)) return n;
    if (aliveOnly && n.status !== 'alive') return n;
    const aff = typeof n.affinity === 'number' && Number.isFinite(n.affinity) ? n.affinity : 0;
    const next: NpcProfile = { ...n, affinity: 0 };
    if (aff !== 0) {
      next.pastLifeAffinity = aff;
      next.pastLifeAffinityLife = endedLife;
    }
    // 上一世留下的回合快照不能在新一世被撤回时把旧好感带回来
    if (Array.isArray(next.historySnapshots) && next.historySnapshots.length > 0) {
      delete next.historySnapshots;
    }
    return next;
  });
}

/** 跨世演进：转世跨越数十年上百年后，凡人/武者 NPC 自然老死标为已故，高阶修士仍可能在世重逢。 */
export function evolveNpcsForNewLife(
  npcs: NpcProfile[] | undefined,
  nextLifeNumber: number,
  yearJump?: number
): NpcProfile[] {
  if (!Array.isArray(npcs) || npcs.length === 0) return [];
  const evolved: NpcProfile[] = npcs.map((n) => {
    if (n.status !== 'alive') return n;
    const isHighCultivator = CULTIVATOR_REALM_RE.test(n.realm || '');
    if (isHighCultivator) return n;
    // 紧随其后（跨越不超过 12 年）：凡人/武者故人不再一刀切寿尽，交给后面按年龄判断
    if (typeof yearJump === 'number' && Number.isFinite(yearJump) && yearJump > 0 && yearJump <= 12) return n;
    const suffix = `（第 ${nextLifeNumber} 世流年已逝，故人寿尽）`;
    const nextSummary = n.summary.includes('故人寿尽') ? n.summary : (n.summary + suffix).slice(0, 220);
    return {
      ...n,
      status: 'dead',
      summary: nextSummary,
      updatedAt: Date.now(),
    };
  });
  // 前世人物进入新一世时，当世好感归零；旧情归档供回看
  return archivePastLifeAffinityForNewLife(evolved, nextLifeNumber);
}

/** 格式化正文底部 NPC 变动胶囊文案 */
export function formatNpcChangePill(c: NpcChangePill): string {
  if (c.kind === 'dead') return `身故：${c.name}`;
  if (c.kind === 'new') {
    const d = typeof c.delta === 'number' && c.delta !== 0 ? ` ${c.delta > 0 ? '+' : ''}${c.delta}` : '';
    return `初遇：${c.name}${d}（${c.relationLabel}）`;
  }
  if (c.kind === 'down' && c.affinity <= -60) {
    return `死仇：${c.name} ${c.delta ?? ''}（${c.relationLabel}）`;
  }
  if (typeof c.delta === 'number' && c.delta !== 0) {
    const sign = c.delta > 0 ? '+' : '';
    return `好感：${c.name} ${sign}${c.delta}（${c.relationLabel}）`;
  }
  return `人物：${c.name}（${c.relationLabel}）`;
}

/** 动态上下文中的「重要人物与好感度清单」 */
export function buildNpcsContext(
  npcs: NpcProfile[] | undefined,
  lifeNumber: number,
  currentRegion?: string,
  recentContext?: string
): string {
  const list = Array.isArray(npcs) ? npcs : [];
  const rules =
    "\n人物志规则：重要 NPC 登场或好感、境界、生死、目标去向伤病变化时写入 <game_state> 的 npc_updates（字段：name、title、gender、realm、appearance、personality、affinityDelta、status、summary、currentGoal、location、condition、age）。无名龙套（如「疤脸瘦汉」）严禁写入；新人物必填整数 age。【活人自主铁律】NPC 各有立场与 currentGoal，不围着主角转。好感只影响亲疏，不等于随叫随到或利益一致：高好感者若在闭关、重伤、赶路，或遇核心机缘、生死危机、立场冲突，也会拒绝、爽约、隐瞒或翻脸；仇敌遇共同利益也可临时交易。负好感者会记仇使绊、追杀；死者不复活。重要人物可隐藏身份或暗谋，未调查不摊牌。【跨世不相识铁律】前世故人不知主角转世，重逢按当世好感（初始 0 的陌生人）对待；唯有主角亮出前世信物、暗号或独门隐秘，才可能生疑或触发旧情。【千人千面】日常交谈、交易、合作、对峙与绝境中，每个出场人物都要有自己的脾气、说话口吻和底线，彼此区分；已记下性格的按所记性格一贯表现。没写入人物志的当场人物、无名龙套也一样，临场给其独特口吻并前后一致，但不因此把无名龙套写入人物志。严禁全员共用“抱拳沉声 / 冷笑一声 / 跪地求饶”这类模板。";
  if (list.length === 0) {
    return '\n\n【人物志 · 重要人物与好感度（0 人）】\n（尚无已结识的重要人物）' + rules;
  }
  const recent = typeof recentContext === 'string' ? recentContext : '';
  const region = typeof currentRegion === 'string' ? currentRegion.trim() : '';
  const isMentioned = (n: NpcProfile): boolean => {
    const name = typeof n.name === 'string' ? n.name.trim() : '';
    return name.length >= 2 && recent.includes(name);
  };
  const sameRegion = (n: NpcProfile): boolean => {
    const loc = typeof n.location === 'string' ? n.location.trim() : '';
    if (!region || !loc) return false;
    return loc.includes(region) || region.includes(loc);
  };
  // 只影响发给模型的展示顺序与条数，不改动存档里的人物志原数据
  const tierOf = (n: NpcProfile): number => {
    if (isMentioned(n)) return 0;
    const alive = n.status === 'alive';
    if (alive && n.metLife === lifeNumber) return 1;
    if (alive && sameRegion(n)) return 2;
    const aff = typeof n.affinity === 'number' && Number.isFinite(n.affinity) ? n.affinity : 0;
    if (alive && (aff >= 40 || aff <= -40)) return 3;
    return 4;
  };
  const sorted = [...list]
    .sort((a, b) => {
      const ta = tierOf(a);
      const tb = tierOf(b);
      if (ta !== tb) return ta - tb;
      const scoreA = (a.status === 'alive' ? 100 : 0) + Math.abs(a.affinity || 0);
      const scoreB = (b.status === 'alive' ? 100 : 0) + Math.abs(b.affinity || 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    })
    .slice(0, 8);
  const clipSummary = (summary: unknown): string => {
    const text = typeof summary === 'string' ? summary.trim() : '';
    return text.length > 45 ? text.slice(0, 44) + '…' : text;
  };
  // 只把已记下的性格带给模型，每人最多 16 字；没记或只写了「未知」的不补、不编造
  const shortPersonality = (value: unknown): string => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || text === '未知' || text === '不详') return '';
    return text.length > 16 ? text.slice(0, 15) + '…' : text;
  };
  const lines = sorted.map((n) => {
    const tier = getAffinityTier(n.affinity);
    const st = n.status === 'dead' ? '已故' : n.status === 'unknown' ? '失联' : '在世';
    const sign = n.affinity > 0 ? '+' : '';
    const lifeTag = n.metLife === lifeNumber ? '当世' : `第${n.metLife}世故人`;
    const extra =
      (n.condition && n.condition.trim() ? `｜况：${n.condition.trim()}` : '') +
      (n.location && n.location.trim() ? `｜在：${n.location.trim()}` : '') +
      (n.currentGoal && n.currentGoal.trim() ? `｜图谋：${n.currentGoal.trim()}` : '');
    const ageTag = typeof n.age === 'number' && Number.isFinite(n.age) ? `｜${n.age}岁` : '';
    const personalityTag = shortPersonality(n.personality) ? `｜性：${shortPersonality(n.personality)}` : '';
    const pastLifeAlive = n.status === 'alive' && isPastLifeNpc(n, lifeNumber);
    const affinityText = pastLifeAlive
      ? `当世好感 ${n.affinity}【${tier.label}】（前世旧缘 ${typeof n.pastLifeAffinity === 'number' ? n.pastLifeAffinity : 0}）`
      : `好感 ${sign}${n.affinity}【${tier.label}】`;
    return `- ${n.name}（${n.title}｜${n.realm}${ageTag}｜${st}｜${lifeTag}）｜${affinityText}${personalityTag}${extra}：${clipSummary(n.summary)}`;
  });
  // 超出展示上限、但已记下性格的人，只补一行很短的名字与性格，避免这一回合完全看不到
  const hiddenBits = list
    .filter((n) => !sorted.includes(n) && shortPersonality(n.personality))
    .slice(0, 6)
    .map((n) => `${n.name}：${shortPersonality(n.personality)}`);
  const hiddenPersonalityLine = hiddenBits.length ? `\n未展示但已记性格：${hiddenBits.join('；')}` : '';
  return (
    `\n\n【人物志 · 重要人物与好感度（共 ${list.length} 人，展示核心 ${sorted.length} 人）】\n` +
    lines.join('\n') +
    hiddenPersonalityLine +
    rules
  );
}

/** 自动拼接主角古风立绘中文 Prompt */
export interface PortraitPromptOptions {
  /** 当前生图模型 ID：匹配 nai / novelai / flux 时输出英文 Tag 版提示词 */
  model?: string;
}

export function buildProtagonistPortraitPrompt(
  state: CharacterState,
  stylePrompt: string,
  options?: PortraitPromptOptions
): string {
  if (isTagStyleImageModel(options?.model)) {
    return buildProtagonistTagPrompt(state, stylePrompt);
  }
  const gender = state.identity.gender || '男';
  const ageDesc =
    state.age < 22 ? '少年/青年容貌' : state.age < 40 ? '青壮年容貌' : state.age < 60 ? '中年沉稳容貌' : '苍老仙风道骨';
  const items = (state.skills ?? [])
    .filter((k) => k.category === '随身物')
    .slice(0, 2)
    .map((k) => k.name)
    .join('、');
  const parts = [
    stylePrompt.trim() || '东方古典仙侠水墨厚涂立绘，精致古风服饰，清冷仙侠光影，五官清晰，柔和轮廓光，无文字水印',
    `单人半身或全身肖像，${gender}性修仙者，约${state.age}岁（${ageDesc}）`,
    `境界气质：${state.realm}`,
    state.identity.origin ? `出身背景：${state.identity.origin}` : '',
    state.identity.faction && state.identity.faction !== '无门无派' ? `所属势力：${state.identity.faction}` : '散修粗布或玄色道袍',
    items ? `随身器物：${items}` : '',
    state.identity.region ? `背景氛围：${state.identity.region}苍凉仙侠山水` : '',
  ].filter(Boolean);
  return parts.join('，');
}

/** 自动拼接 NPC 古风立绘中文 Prompt */
export function buildNpcPortraitPrompt(
  npc: NpcProfile,
  stylePrompt: string,
  options?: PortraitPromptOptions
): string {
  if (isTagStyleImageModel(options?.model)) {
    return buildNpcTagPrompt(npc, stylePrompt);
  }
  const tier = getAffinityTier(npc.affinity);
  const parts = [
    stylePrompt.trim() || '东方古典仙侠水墨厚涂立绘，精致古风服饰，清冷仙侠光影，五官清晰，柔和轮廓光，无文字水印',
    `单人半身或全身肖像，角色「${npc.name}」`,
    npc.gender && npc.gender !== '未知' ? `${npc.gender}性` : '',
    npc.title ? `身份：${npc.title}` : '',
    npc.realm ? `境界气质：${npc.realm}` : '',
    npc.appearance ? `外貌与衣着：${npc.appearance}` : '',
    npc.personality ? `神态性格：${npc.personality}` : `神态契合「${tier.label}」关系气质`,
  ].filter(Boolean);
  return parts.join('，');
}

/** 导出 JSON 存档时剥离任何立绘二进制/Base64 数据，只保留元数据，避免存档膨胀 */
export function stripPortraitsForExport(slot: SaveSlot): SaveSlot {
  const cleanNpcs = Array.isArray(slot.npcs)
    ? slot.npcs.map((n) => {
        const copy = { ...n } as NpcProfile & Record<string, unknown>;
        for (const [k, v] of Object.entries(copy)) {
          if (typeof v === 'string' && v.startsWith('data:image/')) {
            delete copy[k];
          }
        }
        return copy as NpcProfile;
      })
    : [];
  return {
    ...slot,
    npcs: cleanNpcs,
  };
}

// ── Tag 风格（NovelAI / FLUX）英文提示词拼装 ──
const TAG_QUALITY_SUFFIX =
  'anime style, official art, 2d, anime coloring, cel shading, clean lineart, vibrant colors, detailed anime eyes, soft lighting, masterpiece, best quality, very aesthetic, absurdres, no text, no watermark';

/** 上一版英文日系动漫默认画风 Tag：仍保存在设置里时，按默认处理，不当作自定义画风 */
const PREVIOUS_ANIME_TAG_STYLE_PROMPT =
  'anime style, anime coloring, cel shading, clean lineart, detailed anime eyes, soft lighting, vibrant colors, masterpiece, best quality, very aesthetic, absurdres, no text, no watermark';

/** 旧版英文水墨默认画风 Tag：仍保存在设置里时，按默认处理，不当作自定义画风 */
const LEGACY_TAG_STYLE_PROMPT =
  'ink wash illustration style, soft rim lighting, cinematic lighting, misty mountain background, masterpiece, best quality, very aesthetic, no text, no watermark';

function genderTags(gender: string | undefined): { gender: string; kind: 'm' | 'f' | 'u' } {
  const g = (gender || '').trim();
  if (g.includes('女')) return { gender: '1girl, female focus', kind: 'f' };
  if (g.includes('男')) return { gender: '1boy, male focus', kind: 'm' };
  return { gender: '1person', kind: 'u' };
}

function ageTagByNumber(age: number, kind: 'm' | 'f' | 'u'): string {
  if (age < 16) return kind === 'f' ? 'young girl' : kind === 'm' ? 'teenage boy' : 'teenager';
  if (age < 30) return kind === 'f' ? 'young woman' : kind === 'm' ? 'young man' : 'young adult';
  if (age < 55) return kind === 'f' ? 'mature female' : kind === 'm' ? 'mature male' : 'mature';
  return kind === 'f' ? 'elderly woman' : kind === 'm' ? 'elderly man' : 'elderly';
}

function ageTagByText(text: string, kind: 'm' | 'f' | 'u'): string {
  if (/老|白发|花白|苍苍|鹤发/.test(text)) return ageTagByNumber(70, kind);
  if (/中年/.test(text)) return ageTagByNumber(45, kind);
  if (/孩童|幼|少年|少女|稚/.test(text)) return ageTagByNumber(14, kind);
  return ageTagByNumber(24, kind);
}

function outfitTag(text: string): string {
  const martial = /武者|武夫|镖师|武士|侠客|劲装|护卫|杀手|刺客/.test(text);
  const taoist = /道士|道人|道长|道姑|道袍|观主/.test(text);
  const monk = /僧|和尚|尼姑/.test(text);
  const sect = /宗|门|修士|仙子|仙|修/.test(text);
  const common = /掌柜|商|铁匠|农夫|药童|伙计|村|猎户|樵夫|凡人|郎中|大夫/.test(text);
  if (martial) return 'sleeveless tunic, martial arts outfit, sash';
  if (taoist) return 'wide sleeves, robe';
  if (monk) return 'wide sleeves, robe, sash';
  if (common && !sect) return 'eastern fantasy outfit, wide sleeves, ribbon';
  return 'eastern fantasy outfit, wide sleeves, ribbon';
}

function realmAuraTag(realm: string | undefined): string {
  const r = realm || '';
  if (/仙人|真仙|飞升/.test(r)) return 'radiant aura, faint glowing particles';
  if (/化神|炼虚|合体|大乘|渡劫/.test(r)) return 'radiant aura, confident expression';
  if (/元婴|玄丹|结丹|金丹/.test(r)) return 'confident expression, faint glowing particles';
  if (/灵台|筑基|通灵|聚气|炼气|引气/.test(r)) return 'calm expression';
  return 'calm expression';
}

function heldItemTag(text: string): string {
  if (/剑/.test(text)) return 'holding sword';
  if (/刀/.test(text)) return 'holding blade';
  if (/枪|矛|戟/.test(text)) return 'holding polearm';
  if (/棍|杖|棒/.test(text)) return 'holding staff';
  if (/扇/.test(text)) return 'holding folding fan';
  if (/拂尘/.test(text)) return 'holding horsetail whisk';
  if (/笛|箫|琴|琵琶/.test(text)) return 'holding musical instrument';
  if (/法器|法宝|镜|珠|印|符|铃|幡|葫芦|鼎|玉佩|令牌/.test(text)) return 'spirit artifact';
  return '';
}

/**
 * 常用中文外貌 / 身份 / 随身物 / 神态 → 纯英文 Danbooru Tag。
 * 按关键词长度从长到短匹配，命中后从文本中抹去，避免长词里的短词被重复命中。
 */
const FEATURE_TAG_MAP: Array<[string, string]> = [
  // 发型发色
  ['白发', 'white hair'], ['银发', 'silver hair'], ['灰发', 'grey hair'], ['黑发', 'black hair'],
  ['金发', 'blonde hair'], ['红发', 'red hair'], ['青丝', 'black hair'], ['鹤发', 'white hair'],
  ['花白', 'grey hair'], ['长发', 'long hair'], ['短发', 'short hair'], ['披发', 'hair down'],
  ['散发', 'hair down'], ['束发', 'hair bun'], ['发髻', 'hair bun'], ['高马尾', 'high ponytail'],
  ['马尾', 'ponytail'], ['辫', 'braid'], ['双髻', 'double bun'], ['刘海', 'bangs'],
  ['光头', 'bald'],
  // 胡须
  ['白须', 'white beard'], ['长须', 'long beard'], ['短须', 'short beard'], ['胡须', 'beard'], ['胡茬', 'stubble'], ['络腮', 'beard'],
  ['山羊胡', 'goatee'],
  // 眼睛
  ['丹凤眼', 'tareme'], ['凤眼', 'tareme'], ['细眼', 'narrow eyes'], ['独眼', 'eyepatch'],
  ['眼罩', 'eyepatch'], ['红瞳', 'red eyes'], ['金瞳', 'yellow eyes'], ['蓝瞳', 'blue eyes'],
  ['碧眼', 'green eyes'], ['异色瞳', 'heterochromia'],
  // 面部与身体特征
  ['麻脸', 'pockmarked face'], ['颧骨', 'high cheekbones'], ['伤疤', 'scar'], ['刀疤', 'scar on face'], ['疤痕', 'scar'], ['疤', 'scar'],
  ['胎记', 'mole'], ['痣', 'mole'], ['雀斑', 'freckles'], ['皱纹', 'wrinkles'],
  ['面纱', 'veil'], ['面具', 'mask'], ['蒙面', 'mask'], ['苍白', 'pale skin'],
  ['黝黑', 'dark skin'], ['小麦色', 'dark skin'], ['白皙', 'pale skin'],
  ['彪悍', 'muscular, burly'], ['魁梧', 'muscular, burly'], ['壮硕', 'muscular male'], ['高大', 'tall'], ['偏瘦', 'thin, gaunt'], ['精瘦', 'thin, gaunt'], ['瘦削', 'skinny'],
  ['消瘦', 'skinny'], ['清瘦', 'skinny'], ['肥胖', 'fat'], ['矮小', 'short stature'],
  ['俊美', 'handsome'], ['英俊', 'handsome'], ['俊朗', 'handsome'], ['清秀', 'delicate features'],
  ['美貌', 'beautiful'], ['绝美', 'beautiful'], ['妩媚', 'seductive smile'],
  // 状态
  ['受伤', 'injured'], ['负伤', 'injured'], ['重伤', 'injured, blood'], ['带伤', 'injured'],
  ['血迹', 'blood'], ['染血', 'blood'], ['流血', 'blood'], ['绷带', 'bandages'],
  ['病容', 'sick'], ['憔悴', 'tired'], ['疲惫', 'tired'],
  // 神态性格
  ['冷峻', 'serious, cold expression'], ['冷漠', 'expressionless'], ['冷酷', 'cold expression'],
  ['冰冷', 'cold expression'], ['温和', 'gentle smile'], ['温柔', 'gentle smile'],
  ['和蔼', 'smile'], ['慈祥', 'smile'], ['微笑', 'smile'], ['笑容', 'smile'],
  ['严肃', 'serious'], ['威严', 'serious'], ['蛮横', 'arrogant expression'], ['阴沉', 'gloomy expression'], ['阴鸷', 'glaring'],
  ['凶狠', 'angry'], ['愤怒', 'angry'], ['悲伤', 'sad'], ['哀伤', 'sad'],
  ['忧郁', 'sad'], ['狡黠', 'smirk'], ['邪笑', 'smirk'], ['傲慢', 'smug'], ['慵懒', 'sleepy'],
  ['羞涩', 'blush'], ['惊恐', 'scared'], ['沉稳', 'calm expression'],
  ['平静', 'calm expression'], ['淡然', 'calm expression'],
  // 衣着
  ['白衣', 'white clothes'], ['白袍', 'white robe'], ['黑衣', 'black clothes'], ['黑袍', 'black robe'],
  ['青衣', 'blue clothes'], ['青衫', 'blue robe'], ['红衣', 'red clothes'], ['红裙', 'red dress'],
  ['紫衣', 'purple clothes'], ['灰衣', 'grey clothes'], ['灰褐', 'grey-brown'], ['破旧', 'worn, tattered'], ['敞怀', 'open chest'], ['锦袍', 'embroidered robe'],
  ['锦衣', 'embroidered clothes'], ['粗布', 'simple clothes'], ['布衣', 'simple clothes'],
  ['蓑衣', 'raincoat'], ['斗笠', 'rice hat'], ['披风', 'cloak'], ['斗篷', 'cloak, hood'],
  ['铠甲', 'armor'], ['盔甲', 'armor'], ['甲胄', 'armor'], ['软甲', 'armor'],
  ['长裙', 'long dress'], ['襦裙', 'hanfu, skirt'], ['汉服', 'hanfu'], ['劲装', 'martial arts uniform'],
  ['夜行衣', 'black clothes'], ['袈裟', 'kesa'], ['道袍', 'taoist robe'],
  ['发冠', 'hair ornament'], ['玉冠', 'hair ornament'], ['发簪', 'hair stick'], ['簪', 'hair stick'],
  ['头饰', 'hair ornament'], ['耳环', 'earrings'], ['项链', 'necklace'], ['玉佩', 'jade pendant'],
  // 身份
  ['镖师', 'martial artist, escort guard'], ['书生', 'scholar, holding scroll'], ['书童', 'young scholar'],
  ['道士', 'taoist'], ['道人', 'taoist'], ['道长', 'taoist'], ['道姑', 'taoist'],
  ['僧人', 'monk'], ['和尚', 'monk'], ['高僧', 'monk'], ['尼姑', 'nun'], ['女尼', 'nun'],
  ['剑客', 'swordsman, holding sword'], ['剑修', 'swordsman, holding sword'], ['刀客', 'holding blade'],
  ['侠客', 'martial artist'], ['武者', 'martial artist'], ['武夫', 'martial artist'],
  ['刺客', 'assassin'], ['杀手', 'assassin'], ['护卫', 'guard'], ['侍卫', 'guard'],
  ['将军', 'general, armor'], ['士兵', 'soldier, armor'], ['捕快', 'constable'],
  ['掌柜', 'shopkeeper'], ['商人', 'merchant'], ['铁匠', 'blacksmith'], ['农夫', 'farmer'],
  ['猎户', 'hunter, bow'], ['樵夫', 'woodcutter, axe'], ['郎中', 'doctor'], ['大夫', 'doctor'],
  ['药师', 'herbalist'], ['炼丹师', 'alchemist'], ['琴师', 'musician'],
  ['乞丐', 'beggar, ragged clothes'], ['渔夫', 'fisherman'], ['船夫', 'boatman'],
  ['公主', 'princess'], ['皇子', 'prince'], ['皇帝', 'emperor'], ['官员', 'official'],
  ['仙子', 'fairy'], ['魔修', 'dark cultivator'], ['妖女', 'demon girl'], ['鬼修', 'ghost'],
  ['散修', 'rogue cultivator'], ['长老', 'elder'], ['宗主', 'sect leader'], ['掌门', 'sect leader'],
  ['弟子', 'disciple'],
  // 随身器物
  ['长剑', 'holding sword'], ['宝剑', 'holding sword'], ['佩剑', 'sword at side'], ['剑', 'holding sword'],
  ['大刀', 'holding blade'], ['弯刀', 'holding blade'], ['刀', 'holding blade'],
  ['长枪', 'holding polearm'], ['红缨枪', 'holding polearm'], ['枪', 'holding polearm'], ['矛', 'holding polearm'],
  ['长棍', 'holding staff'], ['棍', 'holding staff'], ['禅杖', 'holding staff'], ['拐杖', 'cane'],
  ['折扇', 'holding folding fan'], ['扇', 'holding folding fan'], ['拂尘', 'holding horsetail whisk'],
  ['笛子', 'holding flute'], ['箫', 'holding flute'], ['古琴', 'holding musical instrument'],
  ['琵琶', 'holding musical instrument'], ['弓', 'holding bow'], ['飞镖', 'throwing darts'],
  ['暗器', 'hidden weapon'], ['葫芦', 'gourd'], ['酒葫芦', 'gourd'],
  ['书卷', 'holding scroll'], ['毛笔', 'holding brush'], ['灯笼', 'lantern'],
  ['伞', 'umbrella'], ['药篓', 'basket'], ['背篓', 'basket'],
  ['符箓', 'ofuda'], ['令牌', 'token'], ['铁尺', 'holding iron ruler'],
];

const FEATURE_TAG_SORTED = [...FEATURE_TAG_MAP].sort((a, b) => b[0].length - a[0].length);

/** 把一段中文描述里能识别的特征翻成本地英文 Tag；识别不了的汉字直接丢弃，绝不输出中文 */
function featureTagsFromText(text: string): string[] {
  let rest = text || '';
  if (!rest.trim()) return [];
  const out: string[] = [];
  for (const [zh, en] of FEATURE_TAG_SORTED) {
    if (!zh || !rest.includes(zh)) continue;
    rest = rest.split(zh).join(' ');
    if (en) out.push(...en.split(',').map((t) => t.trim()).filter(Boolean));
  }
  return out;
}

const HAN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/;

/** 含任何汉字或中文标点即视为非英文 */
export function containsChinese(text: string | undefined | null): boolean {
  return HAN_RE.test(text || '');
}

function styleTagFromUser(stylePrompt: string): string {
  const s = (stylePrompt || '').trim();
  if (!s || s === DEFAULT_STYLE_PROMPT_FOR_TAGS || s === LEGACY_STYLE_PROMPT_FOR_TAGS) return '';
  if (s === TAG_QUALITY_SUFFIX || s === LEGACY_TAG_STYLE_PROMPT || s === PREVIOUS_ANIME_TAG_STYLE_PROMPT) return '';
  // 英文 Tag 模型：用户手写的中文画风前缀不原样拼接，只使用纯英文的自定义前缀
  if (containsChinese(s)) return '';
  return s;
}

/** 用户填了自定义英文画风时，用它替代默认画风后缀；否则用纯日系动漫默认后缀 */
function tagStyleSuffix(stylePrompt: string): string {
  return styleTagFromUser(stylePrompt) || TAG_QUALITY_SUFFIX;
}

/** 合并 Tag 并去重（忽略大小写），保持先后顺序 */
function joinUniqueTags(parts: Array<string | string[]>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const list = Array.isArray(part) ? part : part.split(',');
    for (const raw of list) {
      const t = raw.trim();
      if (!t) continue;
      const key = t.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t);
    }
  }
  return out.join(', ');
}

/** 兜底：万一仍残留汉字或中文标点，整段剔除，保证输出 100% 纯英文 */
function stripChineseFromTags(prompt: string): string {
  if (!containsChinese(prompt)) return prompt;
  return joinUniqueTags([
    prompt
      .replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g, ' ')
      .replace(/[\u3000-\u303f\uff00-\uffef]/g, ','),
  ]);
}

function buildProtagonistTagPrompt(state: CharacterState, stylePrompt: string): string {
  const { gender, kind } = genderTags(state.identity.gender);
  const items = (state.skills ?? []).filter((k) => k.category === '随身物').slice(0, 2);
  const itemNames = items.map((k) => k.name).filter(Boolean);
  const id = state.identity;
  const contextText = [id.origin, id.faction, state.realm, ...itemNames].filter(Boolean).join(' ');
  const featureTags = featureTagsFromText(
    [id.origin, id.faction && id.faction !== '无门无派' ? id.faction : '', ...itemNames]
      .filter(Boolean)
      .join(' ')
  );
  const tags = joinUniqueTags([
    gender,
    'solo',
    tagStyleSuffix(stylePrompt),
    ageTagByNumber(Number.isFinite(state.age) ? state.age : 20, kind),
    'upper body portrait, clear face, detailed eyes',
    outfitTag(contextText),
    realmAuraTag(state.realm),
    heldItemTag(itemNames.join(' ')),
    featureTags,
  ]);
  return stripChineseFromTags(tags);
}

function buildNpcTagPrompt(npc: NpcProfile, stylePrompt: string): string {
  const { gender, kind } = genderTags(npc.gender);
  const text = [npc.title, npc.realm, npc.appearance, npc.personality].filter(Boolean).join(' ');
  const lookText = [npc.appearance, npc.title].filter(Boolean).join(' ');
  const featureTags = featureTagsFromText(text);
  const tags = joinUniqueTags([
    gender,
    'solo',
    tagStyleSuffix(stylePrompt),
    ageTagByText(lookText, kind),
    'upper body portrait, clear face, detailed eyes',
    outfitTag(text),
    realmAuraTag(npc.realm),
    heldItemTag(lookText),
    featureTags,
  ]);
  return stripChineseFromTags(tags);
}

/** 给「AI 转英文 Tag」用的主角中文资料，只发给辅助模型，不直接进入生图提示词 */
export function buildProtagonistTagSourceText(state: CharacterState): string {
  const id = state.identity;
  const items = (state.skills ?? [])
    .filter((k) => k.category === '随身物')
    .slice(0, 4)
    .map((k) => k.name)
    .filter(Boolean);
  return [
    '主角',
    id.gender ? '性别：' + id.gender : '',
    Number.isFinite(state.age) ? '年龄：' + state.age : '',
    state.realm ? '境界：' + state.realm : '',
    id.origin ? '出身：' + id.origin : '',
    id.faction && id.faction !== '无门无派' ? '势力：' + id.faction : '',
    id.region ? '所在：' + id.region : '',
    items.length ? '随身物：' + items.join('、') : '',
  ]
    .filter(Boolean)
    .join('；');
}

/** 给「AI 转英文 Tag」用的 NPC 中文资料，只发给辅助模型，不直接进入生图提示词 */
export function buildNpcTagSourceText(npc: NpcProfile): string {
  return [
    npc.gender && npc.gender !== '未知' ? '性别：' + npc.gender : '',
    npc.title ? '身份：' + npc.title : '',
    npc.realm ? '境界：' + npc.realm : '',
    npc.appearance ? '外貌与衣着：' + npc.appearance : '',
    npc.personality ? '神态性格：' + npc.personality : '',
  ]
    .filter(Boolean)
    .join('；');
}

function snapshotNpcBefore(n: NpcProfile, turnId: string): NpcProfile {
  const prevSnaps = Array.isArray(n.historySnapshots) ? n.historySnapshots : [];
  if (prevSnaps.some((x) => x.turnId === turnId)) return n;
  const snap: NpcSnapshot = {
    turnId,
    title: n.title,
    gender: n.gender,
    realm: n.realm,
    appearance: n.appearance,
    personality: n.personality,
    affinity: n.affinity,
    status: n.status,
    summary: n.summary,
    updatedAt: n.updatedAt,
    ...(n.currentGoal ? { currentGoal: n.currentGoal } : {}),
    ...(n.location ? { location: n.location } : {}),
    ...(n.condition ? { condition: n.condition } : {}),
    ...(typeof n.age === 'number' ? { age: n.age } : {}),
    ...copyPastLifeAffinityFields(n),
  };
  return { ...n, historySnapshots: [...prevSnaps, snap].slice(-5) };
}

/**
 * 当世内时间流逝：主角长了 years 岁，所有在世且已记录年龄的 NPC 同步长岁（纯本地）。
 * 记录本回合修改前快照，撤回/重新生成时回到增龄前。
 * keepAgeIds：本回合模型刚给出年龄的 NPC，其年龄视为当前年龄，不再叠加。
 */
export function ageLivingNpcs(
  npcs: NpcProfile[] | undefined,
  years: number,
  turnId: string,
  keepAgeIds?: Set<string>
): NpcProfile[] {
  const list = Array.isArray(npcs) ? npcs : [];
  const add = Math.round(years);
  if (!Number.isFinite(add) || add <= 0) return list;
  return list.map((n) => {
    if (n.status !== 'alive' || typeof n.age !== 'number' || !Number.isFinite(n.age)) return n;
    if (keepAgeIds && keepAgeIds.has(n.id)) return n;
    const base = snapshotNpcBefore(n, turnId);
    return { ...base, age: Math.min(9999, n.age + add) };
  });
}

/**
 * 本回合 npc_updates 里给出了年龄的 NPC id（按 id 或名字匹配）。
 * 新登场但模型漏填、由本地兜底补上年龄的人，也算本回合才有的当前岁数，避免同一回合再叠加流逝年数。
 */
export function collectNpcIdsWithExplicitAge(npcs: NpcProfile[] | undefined, updates: unknown): Set<string> {
  const ids = new Set<string>();
  const list = Array.isArray(npcs) ? npcs : [];
  const items = extractNpcUpdateList(updates);
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name ?? '').trim();
    const hit = list.find((x) => (raw.id && x.id === raw.id) || (name && normName(x.name) === normName(name)));
    if (!hit || typeof hit.age !== 'number' || !Number.isFinite(hit.age)) continue;
    if (readNpcAge(raw) !== undefined || hit.sourceTurnId) ids.add(hit.id);
  }
  return ids;
}

/** 跨世转生跨越 years 年：仍在世且已记录年龄的 NPC 同步长岁（纯本地） */
export function ageNpcsForYearJump(npcs: NpcProfile[] | undefined, years: number): NpcProfile[] {
  const list = Array.isArray(npcs) ? npcs : [];
  const add = Math.round(years);
  if (!Number.isFinite(add) || add <= 0) return list;
  return list.map((n) =>
    n.status === 'alive' && typeof n.age === 'number' && Number.isFinite(n.age)
      ? { ...n, age: Math.min(9999, n.age + add) }
      : n
  );
}

/** 凡人合理寿元：长到这个岁数即视为自然老死 */
export const MORTAL_NATURAL_DEATH_AGE = 85;

function isLowTonglingRealm(realm: string): boolean {
  const r = realm || '';
  if (!/通灵/.test(r)) return false;
  if (/灵台|金丹|金身|法相|十重|知命|信命|改命|羽化|仙/.test(r)) return false;
  if (/[四五六七八九]重/.test(r)) return false;
  return true;
}

function lowTonglingLifespan(realm: string): number {
  const r = realm || '';
  if (/三重|凝神/.test(r)) return 220;
  if (/二重|初窥/.test(r)) return 180;
  return 150;
}

/**
 * 跨世演化结果写回、长岁之后，按本次跨越年数校正前世故人的生死（纯本地）：
 * - 跨越 <= 12 年：前世在世的凡人/武者按 age + yearJump 长岁，未满 85 岁仍在世，可在几年后重逢；满 85 岁自然老死。
 * - 跨越 >= 150 年：前世在世的凡人/武者寿尽；低重通灵（一至三重）按寿元（150/180/220）判断是否坐化。
 * - 其余跨越年数保持原有演化结果。
 * 前世已故者不会被改回在世。
 */
export function reconcileNpcLifespanForYearJump(
  beforeNpcs: NpcProfile[] | undefined,
  npcs: NpcProfile[] | undefined,
  yearJump: number,
  nextLifeNumber: number
): NpcProfile[] {
  const list = Array.isArray(npcs) ? npcs : [];
  const years = Math.round(yearJump);
  if (!Number.isFinite(years) || years <= 0) return list;
  const short = years <= 12;
  const long = years >= 150;
  if (!short && !long) return list;
  const before = new Map((beforeNpcs ?? []).map((n) => [n.id, n]));
  return list.map((n) => {
    const orig = before.get(n.id);
    if (!orig || orig.status !== 'alive') return n;
    const realm = orig.realm || n.realm || '';
    const cultivator = CULTIVATOR_REALM_RE.test(realm);
    const hasAge = typeof orig.age === 'number' && Number.isFinite(orig.age);
    const aged = hasAge ? Math.min(9999, (orig.age as number) + years) : undefined;
    const markDead = (reason: string): NpcProfile => {
      const summary = (n.summary || '').includes(reason) ? n.summary : ((n.summary || '') + '（' + reason + '）').slice(0, 220);
      return { ...n, status: 'dead', summary, ...(aged !== undefined ? { age: aged } : {}), updatedAt: Date.now() };
    };
    const keepAlive = (): NpcProfile => {
      let summary = (n.summary || '').replace(/（第 \d+ 世流年已逝，故人寿尽）/g, '');
      summary = summary.replace(/（前世已故[^）]*）/g, '');
      return { ...n, status: 'alive', summary, ...(aged !== undefined ? { age: aged } : {}), updatedAt: Date.now() };
    };
    if (short && !cultivator) {
      if (aged !== undefined && aged >= MORTAL_NATURAL_DEATH_AGE) {
        return markDead('第 ' + nextLifeNumber + ' 世前夕寿尽而终');
      }
      return keepAlive();
    }
    if (long && !cultivator) {
      return markDead('历经' + years + '载，凡寿有尽');
    }
    if (long && isLowTonglingRealm(realm)) {
      const assumedAge = hasAge ? (orig.age as number) : 30;
      if (assumedAge + years >= lowTonglingLifespan(realm)) {
        return markDead('历经' + years + '载，寿元耗尽坐化');
      }
      return keepAlive();
    }
    return n;
  });
}

/** 外貌 / 衣着 / 神态 / 伤残 / 武器描写的关键词，用来优先挑出剧情里的长相原句 */
const APPEARANCE_HINT_RE =
  /外貌|相貌|容貌|模样|长相|脸|面容|面庞|面色|眉|眼|眸|鼻|唇|嘴|须|胡|鬓|发|疤|麻子|麻脸|痘|皱纹|皮肤|肤色|瘦|胖|魁梧|壮|高大|矮|驼|臂|胳膊|断|独臂|残|缺|瞎|盲|瘸|跛|腿|伤|衣|袍|衫|裙|甲|蓑|斗笠|帽|靴|披|穿|身着|一身|打扮|神情|神态|眼神|目光|笑|狞|阴沉|凶|冷峻|刀|剑|枪|棍|尺|鞭|弓|斧|锤|戟|兵刃|兵器|武器|背着|提着|握着|拄/;

function splitStoryParagraphs(text: string): string[] {
  return text
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitStorySentences(paragraph: string): string[] {
  const parts = paragraph.match(/[^。！？!?；;]+[。！？!?；;”’」』]?/g);
  return (parts ?? [paragraph]).map((s) => s.trim()).filter(Boolean);
}

/**
 * 纯本地：从当前存档的历史正文里捞出提到该 NPC 的段落，
 * 优先挑包含外貌 / 衣着 / 神态 / 伤残 / 武器描写的句子，按剧情先后拼到最多 maxChars 字。
 * 供立绘「AI 转英文 Tag」参考，不发起任何模型请求。
 */
export function extractNpcAppearanceFromMessages(
  messages: ReadonlyArray<{ role?: string; content?: string }> | undefined | null,
  npcName: string,
  maxChars = 420
): string {
  const name = (npcName || '').trim();
  if (!name || !messages || messages.length === 0 || maxChars <= 0) return '';

  type Cand = { text: string; order: number; look: boolean };
  const preferred: Cand[] = [];
  const fallback: Cand[] = [];
  const seen = new Set<string>();
  let order = 0;

  for (const msg of messages) {
    if (!msg || msg.role === 'user' || msg.role === 'system') continue;
    const content = typeof msg.content === 'string' ? msg.content : '';
    if (!content.includes(name)) continue;
    for (const para of splitStoryParagraphs(content)) {
      if (!para.includes(name)) continue;
      const sentences = splitStorySentences(para);
      const named = sentences.map((s) => s.includes(name));
      for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i];
        const mentions = named[i];
        const look = APPEARANCE_HINT_RE.test(sentence);
        // 没点名的句子：本身是外貌描写，且在本段点名之后（接着用「他」描写），或紧挨在点名句之前，才算这个人的
        const afterName = named.slice(0, i).some(Boolean);
        const beforeName = i + 1 < sentences.length && named[i + 1];
        if (!mentions && !(look && (afterName || beforeName))) continue;
        const key = sentence.replace(/\s+/g, '');
        if (seen.has(key)) continue;
        seen.add(key);
        const cand = { text: sentence, order: order++, look };
        if (look) preferred.push(cand);
        else if (mentions) fallback.push(cand);
      }
    }
  }

  // 外貌句优先；外貌句不够时再用点名的普通句补足
  const chosen: Cand[] = [];
  let used = 0;
  for (const list of [preferred, fallback]) {
    for (const c of list) {
      if (used >= maxChars) break;
      if (used + c.text.length > maxChars) {
        if (chosen.length === 0) {
          chosen.push({ ...c, text: c.text.slice(0, maxChars) });
          used = maxChars;
        }
        continue;
      }
      chosen.push(c);
      used += c.text.length;
    }
  }
  chosen.sort((a, b) => a.order - b.order);
  return chosen.map((c) => c.text).join('');
}
