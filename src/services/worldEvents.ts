import type {
  EventUpdateAddInput,
  EventUpdatesInput,
  WorldEvent,
  WorldEventCategory,
  WorldEventRisk,
} from '../types/game';

export const WORLD_EVENT_CATEGORY_META: Record<WorldEventCategory, { label: string; cls: string }> = {
  opportunity: { label: '机缘', cls: 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold-border)] text-[var(--accent-gold)]' },
  danger: { label: '险情', cls: 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)]/40 text-[var(--accent-seal)]' },
  rumor: { label: '传闻', cls: 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]' },
  commission: { label: '委托', cls: 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/40 text-[var(--accent-jade)]' },
  realm: { label: '大势', cls: 'bg-[var(--bg-surface-2)] border-[var(--accent-gold-border)] text-[var(--text-primary)]' },
};

export const WORLD_EVENT_RISK_CLS: Record<WorldEventRisk, string> = {
  低险: 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/40 text-[var(--accent-jade)]',
  中险: 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold-border)] text-[var(--accent-gold)]',
  高险: 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)]/40 text-[var(--accent-seal)]',
};

export function normalizeEventCategory(v: unknown): WorldEventCategory {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return 'rumor';
  if (['opportunity', 'danger', 'rumor', 'commission', 'realm'].includes(s)) return s as WorldEventCategory;
  if (/机缘|奇遇|机遇|宝|好处|opportunity/.test(s)) return 'opportunity';
  if (/险|危|杀|仇|danger/.test(s)) return 'danger';
  if (/委托|任务|悬赏|差事|commission|quest/.test(s)) return 'commission';
  if (/大势|天下|局势|宗门大|realm|world/.test(s)) return 'realm';
  return 'rumor';
}

/** 标题中的明显威胁词：命中即强制归为险情（danger），且不可随手放弃 */
export const DANGER_TITLE_KEYWORDS = ['追杀', '悬赏', '通缉', '追缉', '围杀', '毒发', '仇家', '刺杀', '暗杀', '索命', '追捕', '堵截', '截杀', '灭口', '寻仇', '报复'];

export function titleHasDangerKeyword(title: unknown): boolean {
  const t = String(title ?? '');
  return DANGER_TITLE_KEYWORDS.some((k) => t.includes(k));
}

/** 是否按险情处理：分类为 danger，或（兼容历史存档）标题含威胁词 */
export function isDangerWorldEvent(ev: { category?: unknown; title?: unknown }): boolean {
  return ev.category === 'danger' || titleHasDangerKeyword(ev.title);
}

export function normalizeEventRisk(v: unknown): WorldEventRisk {
  const s = String(v ?? '').trim().toLowerCase();
  if (/高|high|大/.test(s)) return '高险';
  if (/低|low|小/.test(s)) return '低险';
  return '中险';
}

/** 活跃事件总数硬上限（宁缺毋滥） */
export const MAX_ACTIVE_WORLD_EVENTS = 3;

const normTitle = (t: string) => t.replace(/[\s【】\[\]「」]/g, '').toLowerCase();

export interface ApplyEventsResult {
  events: WorldEvent[];
  added: WorldEvent[];
  resolved: WorldEvent[];
}

/** 应用 AI 的 event_updates：新增（按标题去重）与了结（按 ID 或标题匹配活跃事件）。 */
export function applyEventUpdates(
  current: WorldEvent[] | undefined,
  updates: unknown,
  ctx: { turnId: string; lifeNumber: number; location: string; isOpening?: boolean; skipAging?: boolean }
): ApplyEventsResult {
  const events: WorldEvent[] = Array.isArray(current) ? current.map((e) => ({ ...e })) : [];
  const added: WorldEvent[] = [];
  const resolved: WorldEvent[] = [];
  const isActive = (e: WorldEvent) => e.status === 'active' && e.lifeNumber === ctx.lifeNumber;
  // 本回合之前就已活跃的事件（用于拖延计数）
  const preActiveIds = new Set(events.filter(isActive).map((e) => e.id));
  const ageExisting = () => {
    if (ctx.isOpening || ctx.skipAging) return;
    for (const e of events) {
      if (preActiveIds.has(e.id) && isActive(e)) {
        e.turnsElapsed = (typeof e.turnsElapsed === 'number' ? e.turnsElapsed : 0) + 1;
        e.agedTurnIds = [...(e.agedTurnIds ?? []), ctx.turnId].slice(-30);
      }
    }
  };
  if (!updates || typeof updates !== 'object') {
    ageExisting();
    return { events, added, resolved };
  }

  let addList: Array<EventUpdateAddInput | string> = [];
  let resolveList: EventUpdatesInput['resolve'] = [];
  if (Array.isArray(updates)) {
    addList = updates as Array<EventUpdateAddInput | string>;
  } else {
    const u = updates as Record<string, unknown>;
    const add = u.add ?? u.new ?? u.added;
    const res = u.resolve ?? u.resolved ?? u.complete ?? u.remove;
    if (Array.isArray(add)) addList = add as Array<EventUpdateAddInput | string>;
    else if (add && typeof add === 'object') addList = [add as EventUpdateAddInput];
    if (Array.isArray(res)) resolveList = res as EventUpdatesInput['resolve'];
    else if (typeof res === 'string') resolveList = [res];
  }

  const now = Date.now();
  // resolve first so an event resolved and re-added in same turn still works sensibly
  for (const r of resolveList ?? []) {
    const key = typeof r === 'string' ? r : r?.id || r?.title || '';
    if (!key) continue;
    const nk = normTitle(key);
    const target = events.find(
      (e) => e.status === 'active' && (e.id === key || normTitle(e.title) === nk)
    ) ?? events.find((e) => e.status === 'active' && nk.length >= 2 && (normTitle(e.title).includes(nk) || nk.includes(normTitle(e.title))));
    if (target) {
      target.status = 'resolved';
      target.resolvedTurnId = ctx.turnId;
      resolved.push(target);
    }
  }

  ageExisting();

  let i = 0;
  for (const raw of addList) {
    const item: EventUpdateAddInput = typeof raw === 'string' ? { title: raw } : raw || {};
    const title = String(item.title ?? '').trim().slice(0, 40);
    if (!title) continue;
    const dup = events.some((e) => e.status === 'active' && normTitle(e.title) === normTitle(title));
    if (dup) continue;
    // 硬上限：活跃事件最多 MAX_ACTIVE_WORLD_EVENTS 条，名额已满则忽略新增
    if (events.filter(isActive).length >= MAX_ACTIVE_WORLD_EVENTS) continue;
    const ev: WorldEvent = {
      id: 'evt-' + now + '-' + (i++) + '-' + Math.random().toString(36).slice(2, 6),
      title,
      summary: String(item.summary ?? item.description ?? '').trim().slice(0, 200) || '详情还不清楚，去现场看看才知道。',
      location: String(item.location ?? '').trim().slice(0, 40) || ctx.location || '未知地点',
      category: titleHasDangerKeyword(title) ? 'danger' : normalizeEventCategory(item.category),
      risk: normalizeEventRisk(item.risk),
      status: 'active',
      lifeNumber: ctx.lifeNumber,
      createdTurnId: ctx.turnId,
      createdAt: now,
      turnsElapsed: 0,
    };
    events.push(ev);
    added.push(ev);
  }
  return { events, added, resolved };
}

/** 撤回 / 重新生成：删除该回合新增事件，恢复被该回合了结的事件，并把该回合自增的拖延回合数 -1。 */
export function rollbackWorldEventsByTurnId(events: WorldEvent[] | undefined, turnId: string | null): WorldEvent[] {
  const list = Array.isArray(events) ? events : [];
  if (!turnId) return list;
  return list
    .filter((e) => e.createdTurnId !== turnId && e.sourceTurnId !== turnId)
    .map((e) => {
      let next: WorldEvent = { ...e };
      if (next.resolvedTurnId === turnId) {
        next = { ...next, status: 'active' as const };
        delete next.resolvedTurnId;
      }
      const aged = Array.isArray(next.agedTurnIds) ? next.agedTurnIds : [];
      const hits = aged.filter((t) => t === turnId).length;
      if (hits > 0) {
        next.turnsElapsed = Math.max(0, (typeof next.turnsElapsed === 'number' ? next.turnsElapsed : 0) - hits);
        const kept = aged.filter((t) => t !== turnId);
        if (kept.length > 0) next.agedTurnIds = kept;
        else delete next.agedTurnIds;
      }
      return next;
    });
}

/** 轮回新一世：上一世残留的 active 事件归档为 dismissed。 */
export function archiveEventsForNewLife(events: WorldEvent[] | undefined): WorldEvent[] {
  return (Array.isArray(events) ? events : []).map((e) =>
    e.status === 'active' ? { ...e, status: 'dismissed' as const } : e
  );
}

export function countActiveEvents(events: WorldEvent[] | undefined, lifeNumber?: number): number {
  return (Array.isArray(events) ? events : []).filter(
    (e) => e.status === 'active' && (lifeNumber === undefined || e.lifeNumber === lifeNumber)
  ).length;
}

/** 动态上下文中的高优先级活跃事件指令块 */
export function buildActiveEventsContext(events: WorldEvent[] | undefined, lifeNumber: number): string {
  const active = (Array.isArray(events) ? events : []).filter((e) => e.status === 'active' && e.lifeNumber === lifeNumber);
  const rules =
    "\n事件板规则（宁缺毋滥）：活跃事件硬上限 3 条，平时 1~2 条；满 3 条严禁新增，须先解决旧事件。鸡毛蒜皮（如「门口血迹」）不进事件板，只有改变命运的大麻烦或重磅机缘才入列，勿每回合刷事件。阶段性结案铁律：本回合已查明线索、击败/击退对手、谈妥交易、拿到目标或脱身，必须立刻在 <game_state> 的 event_updates.resolve 填入该事件 ID 或标题结案（追杀、搜捕类事件若追兵境界明显高出主角，主角只是暂时脱身时不要结案），严禁旧事件滞留；后续恩怨另开新线，严禁以‘幕后未清’拖延。只要剧情出现追杀、通缉、悬赏、中毒等大麻烦，必须写入 event_updates.add（归为 danger）。新增事件须填 1 句大白话 summary 交代何事、何地、利害；标题含追杀、悬赏、通缉、追缉、围杀、毒发、仇家等威胁词的，category 填 danger。rumor（传闻）可半真半假；新增事件须符合当前地域与身份。不硬凑麻烦；露财、结怨、涉险引发的真实威胁须写入 event_updates.add（danger）。";
  if (active.length === 0) {
    return '\n\n【随机事件板 · 当前待处理事件（0/' + MAX_ACTIVE_WORLD_EVENTS + '）】\n（当前没有待处理事件）' + rules + THREE_EXITS_RULE + REALISM_RULES;
  }
  const list = active
    .map(
      (e) =>
        '- [ID:' + e.id + '] 【' + (WORLD_EVENT_CATEGORY_META[e.category]?.label ?? '传闻') + '·' + e.risk + '】' + e.title + '（' + e.location + '）：' + e.summary +
        '｜已拖延 ' + (typeof e.turnsElapsed === 'number' ? e.turnsElapsed : 0) + ' 回合'
    )
    .join('\n');
  const stalled = active.filter((e) => typeof e.turnsElapsed === 'number' && e.turnsElapsed >= 3);
  const stallNote =
    stalled.length === 0
      ? ''
      : '\n【防拖延收口铁律】事件' +
        stalled.map((e) => '「' + e.title + '」').join('、') +
        '已持续多回合，严禁继续拉扯或套娃生出新障碍！只要玩家本回合正面应对、推进或选择脱身，必须在本回合给出干脆利落的最终结局，并立刻将其写入 event_updates.resolve 结案。';
  return (
    '\n\n【高优先级 · 未解决事件清单（当前待处理 ' + active.length + '/' + MAX_ACTIVE_WORLD_EVENTS + ' 条）】\n' + list +
    stallNote +
    "\n纠缠铁律：未解决的麻烦不能毫无存在感；玩家拖着不处理时，后续每 1~2 回合都要让它自然冒出步步紧逼，直到真正解决并 resolve。" +
    rules +
    THREE_EXITS_RULE +
    REALISM_RULES
  );
}


/** 高危事件「三出口铁律」 */
export const THREE_EXITS_RULE =
  "\n高危事件「三出口铁律」（杜绝死不掉也跑不掉的拉扯）：①允许真跑掉：追兵并不明显强于主角时，玩家合理脱身并付出代价后，1~2 回合内须真正甩掉追兵并在 event_updates.resolve 标记，严禁敌人无限堵脸；若玩家已付出代价远遁、换装或换地躲藏，且追兵并不明显强于主角，必须让其真正甩脱追兵，严禁在偏僻异地强行刷出追兵或熟人认出。若追兵境界明显高出主角，付出一点代价也不等于甩掉，脱身只能是暂时的，追杀仍在，不要在同一回合 resolve 这条追杀或搜捕事件。②允许真摆平（反杀/借刀/讲和）：用计、借势或反杀领头者后干脆结案并 resolve，不反复刷新小兵。③允许痛快真死：低境硬刚高阶强者或中致命杀招时，不要只象征性扣血拖延；该死就干脆写陨落，在 <game_state> 将 hp 归零并设 triggerReincarnation: true。身死寿尽时正文只写临终画面，严禁在正文中自行写出「总评：XX」或「获得 XX 轮回点数」，评定与点数交轮回结算阁展示。";

/** 写实因果逻辑：救援、分阶伤害、战利品身家（动态提示词） */
export const REALISM_RULES =
  "\n写实因果逻辑（救援、伤害与战利品）：①救援讲真实距离与牵制：严禁为了保命凭空刷出「长老/高手千钧一发天降救场」；场上原有友善强者须按真实距离与战局判断：对方被强敌缠身或距离过远就赶不及；在近处且未被牵制才可能出手，且未必能毫发无伤保住主角。②伤害按实力差距与伤势累积真实结算：同阶或小阶差距不是挨一下就必死，可先受重伤断骨，连续受创才气血耗尽；悬殊大境差距直接重创垂死或当场陨落。气血归零或必死无救即触发死亡轮回，绝不强行锁血拖延。③战利品严守真实身家：凡人武者多为几两至几十两银子；底层通灵一二重散修通常仅携 5~40 块下品灵石或普通法器，严禁普通摸尸爆出数百灵石。古墓秘境已明确获得的高阶所得按已定品阶兑现；宗门重宝须按宗门规矩上交换取功劳。";

/** 高危回合末尾叮嘱中的写实补充（轻巧一句） */
export const REALISM_TAIL_REMINDER =
  '另守写实因果：救援按真实距离与牵制判断，勿凭空天降救场；伤害按实力差距与伤势累积结算，同阶小阶先重伤累积、悬殊大境可直接重创或陨落，气血归零不锁血；战利品按真实身家，凡人多为银两，通灵一二重仅 5~40 块下品灵石，宗门重宝按规上交换功劳。';

/** 末尾轻提醒用的精炼叮嘱 */
export const THREE_EXITS_TAIL_REMINDER =
  '遇追杀围堵须守三出口：合理断尾求生 1~2 回合真脱身并 resolve、计谋摆平干脆 resolve、低境硬刚绝境该死就痛快 hp 归零设 triggerReincarnation: true 进轮回，严禁无限堵脸或象征性磨血；若玩家已付出代价远遁、换装或换地躲藏，且追兵并不明显强于主角，必须让其真正甩脱追兵，严禁在偏僻异地强行刷出追兵或熟人认出；追兵境界明显高出主角时，付出一点代价也不等于甩掉，追杀继续。' +
  REALISM_TAIL_REMINDER;

/** 是否存在活跃的险情或高险事件 */
export function hasActiveDangerEvents(events: WorldEvent[] | undefined, lifeNumber: number): boolean {
  return (Array.isArray(events) ? events : []).some(
    (e) => e.status === 'active' && e.lifeNumber === lifeNumber && (isDangerWorldEvent(e) || e.risk === '高险')
  );
}

/** 三出口叮嘱触发用：因果中的威胁词 */
export const KARMA_DANGER_RE = /追杀|通缉|悬赏|失窃|围杀|仇家/;
/** 前端兜底入事件板用：本回合新因果中的高危威胁词 */
export const KARMA_EVENT_FALLBACK_RE = /追杀|通缉|悬赏|围杀/;
/** 本回合行动中的逃跑/脱身意图 */
export const ESCAPE_ACTION_RE = /逃|跑|溜|撤|遁|甩开|甩脱|脱身|躲|藏|换装|易容|隐姓埋名|离开此地|走为上/;

type KarmaLike = { title?: unknown; detail?: unknown; resolved?: unknown } | string;
const karmaText = (k: KarmaLike) => (typeof k === 'string' ? k : String(k?.title ?? '') + ' ' + String(k?.detail ?? ''));

/** 三出口叮嘱是否触发：①活跃险情/高险事件 ②未了因果含威胁词 ③气血低于 50% 或本回合行动有逃跑/脱身意图 */
export function shouldAppendThreeExitsReminder(input: {
  events?: WorldEvent[];
  lifeNumber: number;
  karma?: KarmaLike[];
  hp?: number;
  maxHp?: number;
  actionText?: string;
}): boolean {
  if (hasActiveDangerEvents(input.events, input.lifeNumber)) return true;
  const karma = Array.isArray(input.karma) ? input.karma : [];
  if (karma.some((k) => !(typeof k !== 'string' && k?.resolved) && KARMA_DANGER_RE.test(karmaText(k)))) return true;
  const hp = input.hp, maxHp = input.maxHp;
  if (typeof hp === 'number' && typeof maxHp === 'number' && maxHp > 0 && hp < maxHp * 0.5) return true;
  if (typeof input.actionText === 'string' && ESCAPE_ACTION_RE.test(input.actionText)) return true;
  return false;
}

/**
 * 前端轻量兜底：本回合新写入的因果含「追杀/通缉/悬赏/围杀」，且活跃事件 < 3、本回合 event_updates.add 没有任何新增、
 * 活跃事件中也没有同标题/高度重复的事件时，自动生成一条 danger 险情事件（createdTurnId/sourceTurnId 绑定本回合，便于撤回回滚）。
 */
export function fallbackDangerFromNewKarma(
  events: WorldEvent[],
  addedThisTurn: WorldEvent[],
  prevKarma: KarmaLike[] | undefined,
  nextKarma: KarmaLike[] | undefined,
  ctx: { turnId: string; lifeNumber: number; location: string; skip?: boolean }
): WorldEvent | null {
  if (ctx.skip) return null;
  if (Array.isArray(addedThisTurn) && addedThisTurn.length > 0) return null;
  const isActive = (e: WorldEvent) => e.status === 'active' && e.lifeNumber === ctx.lifeNumber;
  const active = events.filter(isActive);
  if (active.length >= MAX_ACTIVE_WORLD_EVENTS) return null;
  const prevTitles = new Set((Array.isArray(prevKarma) ? prevKarma : []).map((k) => karmaText(k).trim()));
  const fresh = (Array.isArray(nextKarma) ? nextKarma : []).filter(
    (k) => !prevTitles.has(karmaText(k).trim()) && !(typeof k !== 'string' && k?.resolved)
  );
  const hit = fresh.find((k) => KARMA_EVENT_FALLBACK_RE.test(karmaText(k)));
  if (!hit) return null;
  const rawTitle = (typeof hit === 'string' ? hit : String(hit?.title ?? '')).trim() || karmaText(hit).trim();
  const title = rawTitle.slice(0, 24);
  const detail = (typeof hit === 'string' ? hit : String(hit?.detail ?? '')).trim();
  const nt = normTitle(title);
  const dup = active.some((e) => {
    const et = normTitle(e.title);
    return et === nt || (nt.length >= 2 && et.includes(nt)) || (et.length >= 2 && nt.includes(et));
  }) || events.some((e) => e.lifeNumber === ctx.lifeNumber && e.createdTurnId === ctx.turnId && normTitle(e.title) === nt);
  if (dup) return null;
  return {
    id: 'evt-' + Date.now() + '-k-' + Math.random().toString(36).slice(2, 6),
    title,
    summary: (detail && detail !== title ? detail : '你惹上了「' + title + '」，对方不会轻易罢休，拖得越久越危险。').slice(0, 200),
    location: ctx.location || '未知地点',
    category: 'danger',
    risk: '高险',
    status: 'active',
    lifeNumber: ctx.lifeNumber,
    createdTurnId: ctx.turnId,
    sourceTurnId: ctx.turnId,
    createdAt: Date.now(),
    turnsElapsed: 0,
  };
}

const PURSUIT_EVENT_RE = /追杀|搜捕|追捕|追缉|通缉|悬赏|围杀|追兵|封锁|截杀|堵截|索命|寻仇|报复/;

function isPursuitLikeEvent(e: WorldEvent): boolean {
  return isDangerWorldEvent(e) || PURSUIT_EVENT_RE.test((e.title || '') + ' ' + (e.summary || ''));
}

/**
 * 主角明显更弱、却被写成代价很小的脱身或得手时：
 * 本回合之前就在进行的追杀、搜捕或危险事件，如果在本回合被结案，恢复为进行中。
 * 本回合新建的事件不动。返回恢复的事件标题。
 */
export function keepPursuitOpenAfterCheapEscape(
  before: WorldEvent[] | undefined,
  after: WorldEvent[],
  turnId: string,
  lifeNumber: number
): { events: WorldEvent[]; reopened: string[] } {
  const prevActive = new Set(
    (Array.isArray(before) ? before : [])
      .filter((e) => e && e.status === 'active' && (e.lifeNumber ?? lifeNumber) === lifeNumber && isPursuitLikeEvent(e))
      .map((e) => e.id)
  );
  const reopened: string[] = [];
  const events = after.map((e) => {
    if (e && e.status === 'resolved' && e.resolvedTurnId === turnId && prevActive.has(e.id)) {
      const next: WorldEvent = { ...e, status: 'active' as const };
      delete next.resolvedTurnId;
      reopened.push(e.title);
      return next;
    }
    return e;
  });
  return { events, reopened };
}
