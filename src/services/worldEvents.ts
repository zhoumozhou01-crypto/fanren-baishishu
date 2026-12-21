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

export function normalizeEventRisk(v: unknown): WorldEventRisk {
  const s = String(v ?? '').trim().toLowerCase();
  if (/高|high|大/.test(s)) return '高险';
  if (/低|low|小/.test(s)) return '低险';
  return '中险';
}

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
  ctx: { turnId: string; lifeNumber: number; location: string }
): ApplyEventsResult {
  const events: WorldEvent[] = Array.isArray(current) ? current.map((e) => ({ ...e })) : [];
  const added: WorldEvent[] = [];
  const resolved: WorldEvent[] = [];
  if (!updates || typeof updates !== 'object') return { events, added, resolved };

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

  let i = 0;
  for (const raw of addList) {
    const item: EventUpdateAddInput = typeof raw === 'string' ? { title: raw } : raw || {};
    const title = String(item.title ?? '').trim().slice(0, 40);
    if (!title) continue;
    const dup = events.some((e) => e.status === 'active' && normTitle(e.title) === normTitle(title));
    if (dup) continue;
    const ev: WorldEvent = {
      id: 'evt-' + now + '-' + (i++) + '-' + Math.random().toString(36).slice(2, 6),
      title,
      summary: String(item.summary ?? item.description ?? '').trim().slice(0, 200) || '详情还不清楚，去现场看看才知道。',
      location: String(item.location ?? '').trim().slice(0, 40) || ctx.location || '未知地点',
      category: normalizeEventCategory(item.category),
      risk: normalizeEventRisk(item.risk),
      status: 'active',
      lifeNumber: ctx.lifeNumber,
      createdTurnId: ctx.turnId,
      createdAt: now,
    };
    events.push(ev);
    added.push(ev);
  }
  return { events, added, resolved };
}

/** 撤回 / 重新生成：删除该回合新增事件，恢复被该回合了结的事件。 */
export function rollbackWorldEventsByTurnId(events: WorldEvent[] | undefined, turnId: string | null): WorldEvent[] {
  const list = Array.isArray(events) ? events : [];
  if (!turnId) return list;
  return list
    .filter((e) => e.createdTurnId !== turnId)
    .map((e) => {
      if (e.resolvedTurnId === turnId) {
        const next = { ...e, status: 'active' as const };
        delete next.resolvedTurnId;
        return next;
      }
      return e;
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

/** 动态上下文中的活跃事件清单 */
export function buildActiveEventsContext(events: WorldEvent[] | undefined, lifeNumber: number): string {
  const active = (Array.isArray(events) ? events : []).filter((e) => e.status === 'active' && e.lifeNumber === lifeNumber);
  const list =
    active.length > 0
      ? active
          .map(
            (e) =>
              '- [ID:' + e.id + '] 【' + WORLD_EVENT_CATEGORY_META[e.category]?.label + '·' + e.risk + '】' + e.title + '（' + e.location + '）：' + e.summary
          )
          .join('\n')
      : '（当前没有待处理事件）';
  return (
    '\n\n【随机事件板 · 当前待处理事件（共 ' + active.length + ' 个）】\n' + list +
    '\n事件规则：开局请刷出 1~2 个契合当前地域与境界的随机事件；之后大约每 1~2 回合，或切换地点、破境、出现新线索时，结合剧情自然刷出新事件，保持待处理事件在 1~6 个之间，避免刷屏。' +
    '未处理的待处理事件会一直存在，绝不自动消失；只有当玩家在剧情中真正处理完（或彻底错过、了结）某件事时，才在 <game_state> 的 event_updates.resolve 里填入该事件的标题或 ID。新增事件写入 event_updates.add，标题和说明都用通俗大白话。'
  );
}
