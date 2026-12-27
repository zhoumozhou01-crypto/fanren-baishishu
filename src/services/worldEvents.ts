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
    '\n事件板规则（宁缺毋滥）：活跃事件总数硬上限为 ' + MAX_ACTIVE_WORLD_EVENTS + ' 条，平时保持 1~2 条即可；满 ' + MAX_ACTIVE_WORLD_EVENTS + ' 条时严禁新增，必须先解决旧事件。' +
    '严禁把背景科普、日常买菜、随手问价等鸡毛蒜皮写进事件板（如「百世书之说」「门口血迹」「后坡采草」这类琐事一律不进事件板）；只有真正会改变命运的大麻烦或重磅机缘才入列，例如被某势力或仇家追杀通缉、身中隐毒隐患、卷入宗门暗算、某高阶秘境即将开启。' +
    '不要每回合都刷事件，仅在剧情真正惹出大麻烦、结下死仇或撞上大机缘时才新增 1 条；开局可为 0~1 条，不必硬凑。' +
    '阶段性结案铁律：只要玩家在本回合已经查明关键线索、击败/击退当场对手、谈妥交易、拿到目标物件或成功脱身，这件事即告一段落，必须立刻在 <game_state> 的 event_updates.resolve 中填入对应事件的 ID 或标题结案。若背后还有更高层的幕后主使或后续恩怨，留待日后另开新线即可，严禁以‘幕后未清/仍有隐患’为借口让旧事件一直滞留纠缠。只要本回合剧情已经查明线索、制服/击退对手、或事件已告一段落，务必立刻将对应事件的 ID 或标题填入 event_updates.resolve 结案，严禁让已经解决的旧事件继续滞留在待处理清单里。只要剧情出现追杀、通缉、悬赏、中毒等大麻烦，必须写入 event_updates.add（归为 danger）。新增事件写入 event_updates.add：每条新增事件都必须填写 1 句具体大白话 summary，交代清楚发生了什么、在哪、有什么好处或危险，严禁留空、敷衍或写成「详情还不清楚」这类模板句；标题和说明都用通俗大白话。标题含追杀、悬赏、通缉、追缉、围杀、毒发、仇家等威胁词的事件，category 一律填 danger。' +
    '类别为 rumor（传闻）的事件允许半真半假或暗藏误导；新增事件须符合主角当前所在地域与身份圈层能接触到的范围。' +
    '既不无故硬凑麻烦，也绝不刻意回避因果——凡因露财、结怨、涉险、怀璧或暗流发酵引发的真实威胁，须写入 event_updates.add（danger）。';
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
    '\n纠缠铁律：只要列表中存在未解决的麻烦（如追杀、通缉、毒发、债主上门、宗门暗算等），绝不能让它静静躺着毫无存在感。' +
    '只要玩家拖着不处理，后续每 1~2 回合（尤其是已拖延 >= 1 回合的险情或高险事件），无论玩家在逛坊市、闭关还是赶路，都要让该麻烦自然、频繁地冒出来干扰和步步紧逼（例如街口贴出通缉画像、暗探尾随盯梢、客栈遇袭、毒气发作扣血、仇家找上门堵截），直到玩家在剧情里真正彻底解决（反杀、化解、远遁脱身等）并由你在 event_updates.resolve 中标记后，才会停止纠缠。' +
    rules +
    THREE_EXITS_RULE +
    REALISM_RULES
  );
}


/** 高危事件「三出口铁律」 */
export const THREE_EXITS_RULE =
  '\n高危事件「三出口铁律」（追杀、围堵、绝境斗法等；杜绝「死也死不掉、跑也跑不掉」的拉扯死循环）：' +
  '①允许真跑掉（断尾求生必能脱身）：只要玩家采取了合理脱身手段并付出代价（如丢弃赃物、负伤钻暗道、花灵石买通或易容、连夜逃离当前坊市或城池），必须在 1~2 回合内让玩家真正甩掉追兵，并在 event_updates.resolve 中把该事件标记为已脱身，严禁给敌人开「全图雷达」无限瞬移堵脸；若玩家已付出代价远遁、换装或换地躲藏，必须让其真正甩脱追兵，严禁在偏僻异地强行刷出追兵或熟人认出。' +
  '②允许真摆平（反杀/借刀/讲和）：玩家用计谋、借势、交出筹码或反杀领头者后，干脆利落结案并 resolve，不要没完没了刷新小兵拖节奏。' +
  '③允许痛快真死（绝不凌迟磨血）：若玩家以低境界硬刚高阶强者、中了致命杀招或主动拼命失手，不要每次只象征性扣 10~20 点气血反复拖延；该死就干脆利落描写陨落，直接在 <game_state> 中将 hp 归零并设 triggerReincarnation: true，爽快切入《百世书》轮回结算。若本回合角色身死或寿尽，正文只描写临终画面与宿命感收尾，严禁在正文中自行写出「总评：XX」或「获得 XX 轮回点数」，评定与点数统一通过 <game_state> 交由轮回结算阁展示。';

/** 写实因果逻辑：救援、分阶伤害、战利品身家（动态提示词） */
export const REALISM_RULES =
  '\n写实因果逻辑（救援、伤害与战利品）：' +
  '①救援讲真实距离与牵制：严禁为了保命凭空刷出「长老/高手千钧一发天降救场」；若场上原本就有友善强者或同门在场，须按真实距离与战局判断：对方正被强敌缠身或距离过远，就赶不及救援；就在近处且未被牵制，才可能出手帮挡，且未必能毫发无伤保住主角。能救就救，救不到就是救不到。' +
  '②伤害按实力差距与伤势累积真实结算：同阶或小阶差距（如相差一两重小境界）不是挨一下就必死，按真实攻防过程结算，可能先挨一两招受重伤、断骨、吐血（扣减相应气血并真实影响后续行动与速度），若继续硬拼或遭围攻连续受创，才会气血耗尽身陨；悬殊大境差距（如凡人直面通灵或灵台全力杀招）按真实肉身承受力直接重创垂死或当场陨落，不做虚假留手。只要气血归零或必死重伤无救，依然干脆利落触发死亡与轮回结算，绝不强行锁血拖延。' +
  '③战利品严守世界书真实身家，并区分底层散修常规摸尸与古墓秘境高阶奇遇：击杀或摸尸所得严格按世界书物价，凡人武者身上多为几两至几十两银子；底层通灵一二重散修或邪修通常仅携 5~40 块下品灵石、几张低阶符箓或一两件普通法器。严禁普通摸尸爆出数百灵石，仅针对击杀底层凡人/低阶散修；若系探索古墓、秘境或高危夺宝已明确获得的高阶丹药、完整丹方或古宝，须按已定品阶与价值兑现，绝不事后暗中削弱。宗门混战中护下的重宝须按宗门规矩上交换取功劳，不能随意全归低阶弟子私吞。';

/** 高危回合末尾叮嘱中的写实补充（轻巧一句） */
export const REALISM_TAIL_REMINDER =
  '另守写实因果：救援按真实距离与牵制判断，勿凭空天降救场；伤害按实力差距与伤势累积结算，同阶小阶先重伤累积、悬殊大境可直接重创或陨落，气血归零不锁血；战利品按真实身家，凡人多为银两，通灵一二重仅 5~40 块下品灵石，宗门重宝按规上交换功劳。';

/** 末尾轻提醒用的精炼叮嘱 */
export const THREE_EXITS_TAIL_REMINDER =
  '遇追杀围堵须守三出口：合理断尾求生 1~2 回合真脱身并 resolve、计谋摆平干脆 resolve、低境硬刚绝境该死就痛快 hp 归零设 triggerReincarnation: true 进轮回，严禁无限堵脸或象征性磨血；若玩家已付出代价远遁、换装或换地躲藏，必须让其真正甩脱追兵，严禁在偏僻异地强行刷出追兵或熟人认出。' +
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
