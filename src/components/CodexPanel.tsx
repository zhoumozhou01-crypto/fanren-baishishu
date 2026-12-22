import React, { useMemo, useState } from 'react';
import { BookOpen, Flame, MapPin, ScrollText, Sparkles } from 'lucide-react';
import { JIUZHOU_LANDMARKS } from '../data/jiuzhouMap';
import {
  CODEX_CATEGORY_META,
  type CodexCategory,
  type CodexStore,
} from '../services/codex';

interface Props {
  store: CodexStore;
}

const CATEGORIES: Array<'all' | CodexCategory> = [
  'all',
  'technique',
  'alchemy',
  'artifact',
  'landmark',
];

const CAT_ICON: Record<CodexCategory, React.ReactNode> = {
  technique: <ScrollText className="w-3.5 h-3.5" />,
  alchemy: <Flame className="w-3.5 h-3.5" />,
  artifact: <Sparkles className="w-3.5 h-3.5" />,
  landmark: <MapPin className="w-3.5 h-3.5" />,
};

export const CodexPanel: React.FC<Props> = ({ store }) => {
  const [filter, setFilter] = useState<'all' | CodexCategory>('all');

  const allEntries = useMemo(() => {
    return Object.values(store.entries).sort((a, b) => b.unlockedAt - a.unlockedAt);
  }, [store.entries]);

  const counts = useMemo(() => {
    const c: Record<CodexCategory, number> = {
      technique: 0,
      alchemy: 0,
      artifact: 0,
      landmark: 0,
    };
    for (const e of allEntries) {
      if (e.category in c) c[e.category] += 1;
    }
    return c;
  }, [allEntries]);

  const visibleList = useMemo(() => {
    if (filter === 'all') return allEntries;
    return allEntries.filter((e) => e.category === filter);
  }, [allEntries, filter]);

  const coreLandmarkUnlocked = useMemo(() => {
    const ids = new Set<string>();
    for (const e of allEntries) {
      if (e.category === 'landmark' && e.landmarkId) ids.add(e.landmarkId);
    }
    return ids.size;
  }, [allEntries]);

  return (
    <div className="space-y-3 font-sans-ui text-xs" data-testid="codex-panel">
      {/* Progress Overview Card */}
      <div className="gold-frame rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[var(--accent-gold)] font-bold">
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>万物图鉴 · 百世见闻</span>
          </div>
          <span className="text-[11px] font-bold text-[var(--accent-gold)] tabular-nums">
            已收录 {allEntries.length} 项
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1.5 text-center">
          {(['technique', 'alchemy', 'artifact', 'landmark'] as CodexCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`rounded-xl py-1.5 px-1 border transition ${
                filter === cat
                  ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/80 text-[var(--text-secondary)]'
              }`}
            >
              <div className="text-[10px] truncate">{CODEX_CATEGORY_META[cat].shortLabel}</div>
              <div className="text-xs font-bold tabular-nums mt-0.5 text-[var(--text-primary)]">
                {cat === 'landmark' ? `${coreLandmarkUnlocked}/${JIUZHOU_LANDMARKS.length}` : counts[cat]}
              </div>
            </button>
          ))}
        </div>

        <p className="text-[10px] text-[var(--text-muted)] leading-snug">
          跨存档永久保存；开局、获宝、习得功法或踏足九州新地域时自动按基础名去重收录，不额外消耗模型额度。
        </p>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {CATEGORIES.map((cat) => {
          const active = filter === cat;
          const label =
            cat === 'all'
              ? `全部 (${allEntries.length})`
              : `${CODEX_CATEGORY_META[cat].shortLabel} (${counts[cat]})`;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-medium border ${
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

      {/* Entries List */}
      {visibleList.length === 0 ? (
        <div className="scroll-card rounded-2xl p-6 text-center space-y-1">
          <p className="text-xs font-semibold text-[var(--text-secondary)]">此卷暂为空白</p>
          <p className="text-[11px] text-[var(--text-muted)]">
            踏入仙途获得新功法、丹药、随身物或游历九州地标后，将自动点亮于此。
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visibleList.map((entry, idx) => (
            <div
              key={entry.key}
              data-testid={`codex-item-${entry.category}`}
              style={{ '--stagger-idx': Math.min(idx, 12) } as React.CSSProperties}
              className="stagger-item rounded-[18px] px-3 py-2.5 border border-[var(--accent-gold-border)]/75 bg-[var(--bg-surface-2)]/75 flex items-start gap-2.5"
            >
              <div className="shrink-0 w-8 h-8 rounded-[6px] border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] flex items-center justify-center font-serif text-sm font-bold">
                {CODEX_CATEGORY_META[entry.category]?.glyph ?? '录'}
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--text-primary)] truncate">
                    {entry.name}
                  </span>
                  <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent-gold)] whitespace-nowrap">
                    {entry.rank}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-0.5 shrink-0">
                    {CAT_ICON[entry.category]}
                    {CODEX_CATEGORY_META[entry.category].label}
                  </span>
                  <span>·</span>
                  <span className="shrink-0">第 {entry.firstLife} 世首录</span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-snug pt-0.5">
                  出处：{entry.source}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
