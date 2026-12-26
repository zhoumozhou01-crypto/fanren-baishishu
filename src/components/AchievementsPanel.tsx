import React, { useState } from 'react';
import { Award, BookOpen, Lock, X } from 'lucide-react';
import {
  ACHIEVEMENT_CATEGORY_META,
  ACHIEVEMENTS,
  type AchievementCategory,
} from '../data/achievements';
import { formatWorldYear } from '../services/chronicle';
import type { AchievementStore } from '../services/achievements';
import { countCodexEntries, type CodexStore } from '../services/codex';
import { CodexPanel } from './CodexPanel';

interface PanelProps {
  store: AchievementStore;
  codexStore?: CodexStore;
  defaultView?: 'achievements' | 'codex';
  /** 当前存档已领取点数的成就；不传则不显示补领按钮 */
  claimedAchievementIds?: string[];
  /** 一键补发当前存档已解锁但未领取的成就点数 */
  onClaimAchievementRewards?: () => void;
}

const CATEGORIES: Array<'all' | AchievementCategory> = [
  'all',
  'cultivation',
  'reincarnation',
  'world',
  'hidden',
];

export const AchievementsPanel: React.FC<PanelProps> = ({
  store,
  codexStore,
  defaultView = 'achievements',
  claimedAchievementIds,
  onClaimAchievementRewards,
}) => {
  const claimedSet = new Set(claimedAchievementIds ?? []);
  const unclaimed = onClaimAchievementRewards
    ? ACHIEVEMENTS.filter((a) => Boolean(store.unlocked[a.id]) && !claimedSet.has(a.id))
    : [];
  const unclaimedPoints = unclaimed.reduce((sum, a) => sum + a.rewardPoints, 0);
  const [subView, setSubView] = useState<'achievements' | 'codex'>(defaultView);
  const [filter, setFilter] = useState<'all' | AchievementCategory>('all');
  const unlockedCount = ACHIEVEMENTS.filter((a) => Boolean(store.unlocked[a.id])).length;
  const codexCount = codexStore ? countCodexEntries(codexStore) : 0;
  const pct = Math.round((unlockedCount / Math.max(1, ACHIEVEMENTS.length)) * 100);

  const visibleList =
    filter === 'all' ? ACHIEVEMENTS : ACHIEVEMENTS.filter((a) => a.category === filter);

  return (
    <div className="space-y-3 font-sans-ui text-xs" data-testid="achievements-panel">
      {/* Sub-view Switch: 问道成就 / 万物图鉴 */}
      {codexStore && (
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
          <button
            type="button"
            data-testid="subtab-achievements"
            onClick={() => setSubView('achievements')}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap transition ${
              subView === 'achievements'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-gold)] border border-[var(--accent-gold-border)] shadow-xs'
                : 'text-[var(--text-secondary)] border border-transparent'
            }`}
          >
            <Award className="w-3.5 h-3.5 shrink-0" />
            <span>问道成就 ({unlockedCount}/{ACHIEVEMENTS.length})</span>
          </button>
          <button
            type="button"
            data-testid="subtab-codex"
            onClick={() => setSubView('codex')}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap transition ${
              subView === 'codex'
                ? 'bg-[var(--bg-surface)] text-[var(--accent-gold)] border border-[var(--accent-gold-border)] shadow-xs'
                : 'text-[var(--text-secondary)] border border-transparent'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>万物图鉴 ({codexCount})</span>
          </button>
        </div>
      )}

      {subView === 'codex' && codexStore ? (
        <CodexPanel store={codexStore} />
      ) : (
        <>
          {unclaimed.length > 0 && onClaimAchievementRewards && (
            <button
              type="button"
              data-testid="claim-achievement-rewards"
              onClick={() => onClaimAchievementRewards()}
              className="w-full max-w-full px-3 py-2 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[12px] font-bold text-[var(--accent-gold)] leading-snug break-words active:scale-[0.98] transition"
            >
              ✨ 领取已解锁成就点数（+{unclaimedPoints} 点）
            </button>
          )}

          {/* Progress Card */}
          <div className="gold-frame rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[var(--accent-gold)] font-bold">
                <Award className="w-4 h-4 shrink-0" />
                <span>百世问道录 · 成就图鉴</span>
              </div>
              <span className="text-[11px] font-bold text-[var(--accent-gold)] tabular-nums">
                {unlockedCount} / {ACHIEVEMENTS.length}（{pct}%）
              </span>
            </div>
            <div className="h-2 rounded-full bar-track overflow-hidden">
              <div
                className="h-full rounded-full bar-fill-elastic bar-lifespan"
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="text-[10px] text-[var(--text-muted)]">
              成就跨存档永久保存；首次解锁时自动赠予当前存档一次性轮回点数（10~30点，同一存档不重复领取）。
            </p>
          </div>

          {/* Category Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {CATEGORIES.map((cat) => {
              const active = filter === cat;
              const label = cat === 'all' ? '全部' : ACHIEVEMENT_CATEGORY_META[cat].shortLabel;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilter(cat)}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                    active
                      ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-bold'
                      : 'border-[var(--glass-border)] bg-[var(--bg-surface-2)]/80 text-[var(--text-secondary)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Achievement List */}
          <div className="space-y-2">
            {visibleList.map((ach, idx) => {
              const rec = store.unlocked[ach.id];
              const isUnlocked = Boolean(rec);
              const isMasked = Boolean(ach.hidden && !isUnlocked);
              return (
                <div
                  key={ach.id}
                  data-testid={`achievement-item-${ach.id}`}
                  data-unlocked={isUnlocked ? 'true' : 'false'}
                  style={{ '--stagger-idx': idx } as React.CSSProperties}
                  className={`stagger-item rounded-[18px] px-3 py-2.5 border flex items-start gap-2.5 ${
                    isUnlocked
                      ? 'border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)]/60'
                      : 'border-[var(--glass-border)] bg-[var(--bg-surface-2)]/70 opacity-75'
                  }`}
                >
                  <div
                    className={`shrink-0 w-8 h-8 rounded-[6px] border flex items-center justify-center font-serif text-sm font-bold ${
                      isUnlocked
                        ? 'border-[var(--accent-gold)] bg-[var(--bg-surface)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)]'
                    }`}
                  >
                    {isMasked ? <Lock className="w-3.5 h-3.5" /> : ach.icon}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`font-bold truncate ${
                            isUnlocked ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {isMasked ? '？？？' : ach.title}
                        </span>
                        {ach.hidden && (
                          <span className="shrink-0 px-1 py-0.2 rounded text-[9px] bg-[var(--accent-seal-soft)] text-[var(--accent-seal)]">
                            隐藏
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 text-[10px] font-semibold tabular-nums ${
                          isUnlocked ? 'text-[var(--accent-jade)]' : 'text-[var(--accent-gold)]'
                        }`}
                      >
                        {isUnlocked ? '已铭刻' : `+${ach.rewardPoints}点`}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                      {isMasked ? '机缘未至（达成特殊条件后显露真容）' : ach.desc}
                    </p>
                    {isUnlocked && rec && (
                      <div className="text-[10px] text-[var(--text-muted)] pt-0.5">
                        {rec.lifeNumber ? `第 ${rec.lifeNumber} 世` : ''}
                        {rec.lifeNumber && rec.worldYear ? ' · ' : ''}
                        {rec.worldYear ? formatWorldYear(rec.worldYear) : ''}
                        {(rec.lifeNumber || rec.worldYear) ? ' · ' : ''}
                        已领 +{ach.rewardPoints} 点
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

interface ModalProps {
  open: boolean;
  store: AchievementStore;
  codexStore?: CodexStore;
  onClose: () => void;
  claimedAchievementIds?: string[];
  onClaimAchievementRewards?: () => void;
}

export const AchievementsModal: React.FC<ModalProps> = ({ open, store, codexStore, onClose, claimedAchievementIds, onClaimAchievementRewards }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 modal-backdrop-blur"
      role="dialog"
      aria-modal="true"
      aria-label="问道图鉴"
      onClick={onClose}
    >
      <div
        className="glass-drawer drawer-slide-in w-full max-w-md h-full flex flex-col border-l-0 sm:border-l border-[var(--glass-border)] rounded-none sm:rounded-l-3xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="safe-top glass-bar px-4 pt-2 pb-3 border-b border-[var(--glass-border)] flex flex-col gap-2">
          <div className="ios-drag-handle" aria-hidden="true" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[var(--accent-gold)]" />
              <h2 className="text-base font-bold text-[var(--text-primary)]">百世问道录 · 万物图鉴</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="关闭问道图鉴"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <AchievementsPanel store={store} codexStore={codexStore} claimedAchievementIds={claimedAchievementIds} onClaimAchievementRewards={onClaimAchievementRewards} />
        </div>
      </div>
    </div>
  );
};
