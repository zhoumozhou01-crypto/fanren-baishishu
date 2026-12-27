import React, { useEffect, useState } from 'react';
import { Compass, MapPin, X } from 'lucide-react';
import type { WorldCalamity, WorldEvent } from '../types/game';
import { calamityRegionName, calamityStageLabel, sanitizeWorldCalamity } from '../services/worldCalamity';
import { WORLD_EVENT_CATEGORY_META, WORLD_EVENT_RISK_CLS, isDangerWorldEvent } from '../services/worldEvents';

interface Props {
  open: boolean;
  events: WorldEvent[];
  currentLifeNumber: number;
  busy: boolean;
  onClose: () => void;
  onGoHandle: (event: WorldEvent) => void;
  onDismiss: (event: WorldEvent) => void;
  onResolve: (event: WorldEvent) => void;
  activeCalamity?: WorldCalamity | null;
  onHandleCalamity?: (calamity: WorldCalamity) => void;
}

export const WorldEventsDrawer: React.FC<Props> = ({
  open,
  events,
  currentLifeNumber,
  busy,
  onClose,
  onGoHandle,
  onDismiss,
  onResolve,
  activeCalamity,
  onHandleCalamity,
}) => {
  const [tab, setTab] = useState<'active' | 'done'>('active');
  const [confirmResolveId, setConfirmResolveId] = useState<string | null>(null);
  useEffect(() => {
    if (!open) setConfirmResolveId(null);
  }, [open]);
  if (!open) return null;
  const list = Array.isArray(events) ? events : [];
  const active = list.filter((e) => e.status === 'active' && e.lifeNumber === currentLifeNumber);
  const done = list
    .filter((e) => e.status !== 'active')
    .sort((a, b) => b.createdAt - a.createdAt);
  const shown = tab === 'active' ? [...active].sort((a, b) => b.createdAt - a.createdAt) : done;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 modal-backdrop-blur"
      role="dialog"
      aria-modal="true"
      aria-label="随机事件板"
      data-testid="world-events-drawer"
      onClick={onClose}
    >
      <div
        className="glass-drawer drawer-slide-in w-full max-w-md h-full flex flex-col border-l-0 sm:border-l border-[var(--glass-border)] rounded-none sm:rounded-l-3xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="safe-top glass-bar px-4 pt-2 pb-3 border-b border-[var(--glass-border)] flex flex-col gap-2">
          <div className="ios-drag-handle" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Compass className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
              <h2 className="text-base font-bold text-[var(--text-primary)] truncate">随机事件板</h2>
              <span className="text-[10px] text-[var(--text-muted)] font-sans-ui truncate">世间奇遇 · 江湖传闻</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
              aria-label="关闭事件板"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-4 pt-3 pb-2 grid grid-cols-2 gap-1.5 font-sans-ui">
          {(
            [
              { id: 'active', label: '待处理 (' + active.length + ')' },
              { id: 'done', label: '已了结 (' + done.length + ')' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={'events-tab-' + t.id}
              onClick={() => setTab(t.id)}
              className={
                'py-1.5 rounded-xl border text-xs font-bold ' +
                (tab === t.id
                  ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                  : 'border-[var(--glass-border)] bg-[var(--bg-surface-2)]/80 text-[var(--text-secondary)]')
              }
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5">
          {(() => {
            const cal = activeCalamity ? sanitizeWorldCalamity(activeCalamity) : null;
            if (!cal) return null;
            const stageCls =
              cal.stage === 'outbreak'
                ? 'border-[var(--accent-seal)]/50 bg-[var(--accent-seal-soft)] text-[var(--accent-seal)]'
                : cal.stage === 'aftermath'
                  ? 'border-[var(--accent-jade)]/40 bg-[var(--accent-jade-soft)] text-[var(--accent-jade)]'
                  : 'border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]';
            return (
              <section
                data-testid="calamity-card"
                className="rounded-[18px] border border-[var(--accent-seal)]/45 bg-[var(--accent-seal-soft)]/35 px-3.5 py-3 space-y-2 shadow-sm"
              >
                <div className="flex items-center gap-1.5 flex-wrap font-sans-ui text-[10px]">
                  <span className="px-1.5 py-0.5 rounded-md border border-[var(--accent-seal)]/50 bg-[var(--accent-seal)] text-white font-bold tracking-wider">纪元大劫</span>
                  <span data-testid="calamity-stage" className={'px-1.5 py-0.5 rounded-md border font-bold ' + stageCls}>{calamityStageLabel(cal.stage)}</span>
                </div>
                <h3 className="text-sm font-bold text-[var(--text-primary)] font-serif break-words">{cal.title}</h3>
                <div className="text-[11px] text-[var(--text-secondary)] font-sans-ui break-words">
                  波及：{calamityRegionName(cal.regionId)} · 始于玄历{cal.startedYear}年
                </div>
                {cal.summary && (
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)] break-words">现状：{cal.summary}</p>
                )}
                {cal.impactNote && (
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)] break-words">世局影响：{cal.impactNote}</p>
                )}
                {onHandleCalamity && (
                  <button
                    type="button"
                    data-testid="calamity-handle-button"
                    disabled={busy}
                    onClick={() => onHandleCalamity(cal)}
                    className="w-full py-2 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold disabled:opacity-40 active:scale-[0.98] transition"
                  >
                    打探 / 应对大劫
                  </button>
                )}
              </section>
            );
          })()}
          {tab === 'active' && (
            <p className="text-[11px] text-[var(--text-muted)] font-sans-ui leading-relaxed">
              没处理的事件会一直留在这里，不会自己消失。点「前往处理」会直接把剧情带进这件事。
            </p>
          )}
          {shown.length === 0 && (
            <div className="py-10 text-center text-xs text-[var(--text-muted)] font-sans-ui">
              {tab === 'active' ? '暂时没有待处理的事件，随着剧情推进会刷出新的奇遇和传闻。' : '还没有已了结的事件。'}
            </div>
          )}
          {shown.map((ev, idx) => {
            const cat = isDangerWorldEvent(ev) ? WORLD_EVENT_CATEGORY_META.danger : (WORLD_EVENT_CATEGORY_META[ev.category] ?? WORLD_EVENT_CATEGORY_META.rumor);
            return (
              <article
                key={ev.id}
                data-testid="world-event-card"
                data-event-title={ev.title}
                style={{ '--stagger-idx': idx } as React.CSSProperties}
                className="stagger-item rounded-[18px] border border-[var(--glass-border)] bg-[var(--bg-surface-2)]/80 px-3.5 py-3 space-y-2 shadow-sm"
              >
                <div className="flex items-center gap-1.5 flex-wrap font-sans-ui text-[10px]">
                  <span className={'px-1.5 py-0.5 rounded-md border font-bold ' + cat.cls}>{cat.label}</span>
                  <span className={'px-1.5 py-0.5 rounded-md border font-bold ' + (WORLD_EVENT_RISK_CLS[ev.risk] ?? '')}>{ev.risk}</span>
                  {ev.lifeNumber !== currentLifeNumber && (
                    <span className="px-1.5 py-0.5 rounded-md border border-[var(--border-subtle)] text-[var(--text-muted)]">
                      第 {ev.lifeNumber} 世
                    </span>
                  )}
                  {ev.status !== 'active' && (
                    <span
                      className={
                        'ml-auto px-1.5 py-0.5 rounded-md border ' +
                        (ev.status === 'resolved'
                          ? 'border-[var(--accent-jade)]/40 text-[var(--accent-jade)]'
                          : 'border-[var(--border-subtle)] text-[var(--text-muted)]')
                      }
                    >
                      {ev.status === 'resolved' ? '已了结' : '已放弃'}
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-bold text-[var(--text-primary)] leading-snug break-words">{ev.title}</h3>
                <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] font-sans-ui">
                  <MapPin className="w-3 h-3 shrink-0" />
                  <span className="truncate">{ev.location}</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed break-words">{ev.summary}</p>
                {ev.status === 'active' && (() => {
                  const elapsed = typeof ev.turnsElapsed === 'number' ? ev.turnsElapsed : 0;
                  const urgent = isDangerWorldEvent(ev) || elapsed >= 2;
                  return (
                    <div
                      data-testid="event-aging-badge"
                      className={
                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-sans-ui font-bold ' +
                        (urgent
                          ? 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)]/50 text-[var(--accent-seal)]'
                          : 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold-border)] text-[var(--accent-gold)]')
                      }
                    >
                      {elapsed === 0 ? '新近浮现 · ' : ''}持续发酵中 · 已拖延 {elapsed} 回合
                    </div>
                  );
                })()}
                {ev.status === 'active' && ev.lifeNumber === currentLifeNumber && (
                  <>
                  <div className="flex flex-wrap gap-2 pt-1 font-sans-ui items-center">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onGoHandle(ev)}
                      className={(isDangerWorldEvent(ev) ? 'w-full' : 'flex-1 min-w-[5.5rem]') + ' py-2 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold disabled:opacity-40 active:scale-[0.98] transition'}
                    >
                      前往处理
                    </button>
                    {!isDangerWorldEvent(ev) && (
                    <button
                      type="button"
                      onClick={() => onDismiss(ev)}
                      className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs hover:text-[var(--text-primary)] transition whitespace-nowrap"
                    >
                      暂不理会 / 放弃
                    </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      data-testid="event-resolve-button"
                      onClick={() => {
                        if (isDangerWorldEvent(ev)) setConfirmResolveId(ev.id);
                        else onResolve(ev);
                      }}
                      className={(isDangerWorldEvent(ev) ? 'w-full ' : '') + 'px-3 py-2 rounded-xl border border-[var(--accent-jade)]/40 text-[var(--accent-jade)] text-xs font-bold disabled:opacity-40 active:scale-[0.98] transition whitespace-nowrap'}
                    >
                      已解决·结案
                    </button>
                  </div>
                  {isDangerWorldEvent(ev) && (
                    <span
                      data-testid="danger-entangled-note"
                      className="block text-[10px] leading-snug font-sans-ui text-[var(--accent-seal)] text-center"
                    >
                      大患已缠身，须在剧情中正面解决
                    </span>
                  )}
                  {isDangerWorldEvent(ev) && confirmResolveId === ev.id && (
                    <div
                      data-testid="event-resolve-confirm"
                      className="rounded-xl border border-[var(--accent-jade)]/40 bg-[var(--accent-jade-soft)] px-2.5 py-2 space-y-2 font-sans-ui"
                    >
                      <p className="text-[11px] leading-relaxed text-[var(--text-primary)] break-words">
                        确认已在剧情中处理完此事件，移入「已了结」？
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          data-testid="event-resolve-confirm-yes"
                          onClick={() => {
                            setConfirmResolveId(null);
                            onResolve(ev);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[var(--accent-jade)] text-white text-[11px] font-bold disabled:opacity-40"
                        >
                          确认结案
                        </button>
                        <button
                          type="button"
                          data-testid="event-resolve-confirm-no"
                          onClick={() => setConfirmResolveId(null)}
                          className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[11px]"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
};
