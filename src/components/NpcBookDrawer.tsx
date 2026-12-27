import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  MessageSquare,
  Palette,
  RefreshCw,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  buildNpcPortraitPrompt,
  buildNpcTagSourceText,
  buildProtagonistPortraitPrompt,
  buildProtagonistTagSourceText,
  clampAffinity,
  extractNpcAppearanceFromMessages,
  getAffinityTier,
} from '../services/npcBook';
import { resolveImageGenConfig } from '../services/imageGenClient';
import { npcPortraitKey, portraitLightboxSrc, protagonistPortraitKey, type PortraitRecord } from '../services/portraitDb';
import type { ApiConfig, CharacterState, NpcProfile, NpcStatus, StoryMessage } from '../types/game';
import { AncientCorners } from './AncientDecor';
import { AncientSilhouette, PortraitLightbox, PortraitPromptModal } from './PortraitPromptModal';
import { registerBackHandler } from '../services/nativeBridge';

type FilterMode = 'all' | 'friendly' | 'hostile' | 'dead';

interface Props {
  open: boolean;
  initialTab?: 'protagonist' | 'npcs';
  saveId: string;
  state: CharacterState;
  npcs: NpcProfile[];
  /** 当前存档的历史正文，用来本地捞取 NPC 的相貌原句（可选，老调用不传也不影响） */
  messages?: StoryMessage[];
  portraits: Record<string, PortraitRecord>;
  apiConfig: ApiConfig;
  busy?: boolean;
  onClose: () => void;
  onVisitNpc: (npc: NpcProfile) => void;
  onUpdateNpc: (next: NpcProfile) => void;
  onSavePortrait: (imageKey: string, data: Omit<PortraitRecord, 'imageKey' | 'saveId'>, npcId?: string) => Promise<void>;
  onOpenImageGenSettings: () => void;
}

export const NpcBookDrawer: React.FC<Props> = ({
  open,
  initialTab = 'npcs',
  saveId,
  state,
  npcs,
  messages,
  portraits,
  apiConfig,
  busy = false,
  onClose,
  onVisitNpc,
  onUpdateNpc,
  onSavePortrait,
  onOpenImageGenSettings,
}) => {
  const [tab, setTab] = useState<'protagonist' | 'npcs'>(initialTab);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    affinity: number;
    status: NpcStatus;
    appearance: string;
    summary: string;
  }>({ affinity: 0, status: 'alive', appearance: '', summary: '' });

  const [promptTarget, setPromptTarget] = useState<{
    title: string;
    initialPrompt: string;
    tagSourceText?: string;
    imageKey: string;
    npcId?: string;
  } | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);

  useEffect(() => {
    if (!lightbox && !promptTarget) return;
    return registerBackHandler(() => {
      if (lightbox) {
        setLightbox(null);
        return true;
      }
      if (promptTarget) {
        setPromptTarget(null);
        return true;
      }
      return false;
    });
  }, [lightbox, promptTarget]);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const filteredNpcs = useMemo(() => {
    const sorted = [...npcs].sort((a, b) => {
      if (a.status === 'dead' && b.status !== 'dead') return 1;
      if (a.status !== 'dead' && b.status === 'dead') return -1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
    if (filter === 'friendly') return sorted.filter((n) => n.status !== 'dead' && n.affinity >= 20);
    if (filter === 'hostile') return sorted.filter((n) => n.status !== 'dead' && n.affinity <= -20);
    if (filter === 'dead') return sorted.filter((n) => n.status === 'dead');
    return sorted;
  }, [npcs, filter]);

  if (!open) return null;

  const resolvedImg = resolveImageGenConfig(apiConfig);
  const heroKey = protagonistPortraitKey(saveId, state.lifeNumber);
  const heroPortrait = portraits[heroKey];

  const openHeroPrompt = () => {
    setPromptTarget({
      title: `绘制第 ${state.lifeNumber} 世主角形象`,
      initialPrompt: buildProtagonistPortraitPrompt(state, resolvedImg.stylePrompt, { model: resolvedImg.model }),
      tagSourceText: buildProtagonistTagSourceText(state),
      imageKey: heroKey,
    });
  };

  const openNpcPrompt = (npc: NpcProfile) => {
    const key = npc.imageKey || npcPortraitKey(saveId, npc.id);
    // 人物志可能漏填相貌：把剧情正文里写过的长相原句一并交给「AI 转英文 Tag」，避免瞎猜
    const storyLook = extractNpcAppearanceFromMessages(messages, npc.name);
    const baseSource = buildNpcTagSourceText(npc);
    const tagSourceText = storyLook
      ? [baseSource, `剧情正文中关于「${npc.name}」的原句（以此为准还原长相、衣着、伤残与随身兵器）：${storyLook}`]
          .filter(Boolean)
          .join('\n')
      : baseSource;
    setPromptTarget({
      title: `绘制「${npc.name}」角色立绘`,
      initialPrompt: buildNpcPortraitPrompt(npc, resolvedImg.stylePrompt, { model: resolvedImg.model }),
      tagSourceText,
      imageKey: key,
      npcId: npc.id,
    });
  };

  const startEdit = (npc: NpcProfile) => {
    setEditingId(npc.id);
    setEditDraft({
      affinity: npc.affinity,
      status: npc.status,
      appearance: npc.appearance,
      summary: npc.summary,
    });
  };

  const saveEdit = (npc: NpcProfile) => {
    onUpdateNpc({
      ...npc,
      affinity: clampAffinity(editDraft.affinity),
      status: editDraft.status,
      appearance: editDraft.appearance.trim().slice(0, 140),
      summary: editDraft.summary.trim().slice(0, 220) || npc.summary,
      updatedAt: Date.now(),
    });
    setEditingId(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 modal-backdrop-blur"
      role="dialog"
      aria-modal="true"
      aria-label="人物志"
      data-testid="npc-book-drawer"
      onClick={onClose}
    >
      <div
        className="glass-drawer drawer-slide-in w-full max-w-md h-full flex flex-col border-l-0 sm:border-l border-[var(--glass-border)] rounded-none sm:rounded-l-3xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="safe-top glass-bar px-4 pt-2 pb-3 border-b border-[var(--glass-border)] flex flex-col gap-2">
          <div className="ios-drag-handle" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
              <h2 className="text-base font-bold text-[var(--text-primary)] truncate">人物志</h2>
              <span className="text-[10px] text-[var(--text-muted)] font-sans-ui truncate">
                红尘羁绊 · 丹青画卷
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
              aria-label="关闭人物志"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Tabs: 主角形象 / 当世与故人 */}
        <div className="px-4 pt-3 pb-2 border-b border-[var(--border-subtle)] grid grid-cols-2 gap-2 font-sans-ui">
          <button
            type="button"
            data-testid="npc-tab-protagonist"
            onClick={() => setTab('protagonist')}
            className={
              'py-1.5 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ' +
              (tab === 'protagonist'
                ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]')
            }
          >
            <User className="w-3.5 h-3.5" />
            主角形象
          </button>
          <button
            type="button"
            data-testid="npc-tab-npcs"
            onClick={() => setTab('npcs')}
            className={
              'py-1.5 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ' +
              (tab === 'npcs'
                ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]')
            }
          >
            <Users className="w-3.5 h-3.5" />
            当世与故人 ({npcs.length})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3">
          {tab === 'protagonist' ? (
            <div className="scroll-card ancient-card rounded-2xl p-4 space-y-3.5 overflow-hidden">
              <AncientCorners />
              <div className="relative z-10 flex flex-col items-center">
                {heroPortrait ? (
                  <button
                    type="button"
                    data-testid="protagonist-portrait-img-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightbox({
                        src: portraitLightboxSrc(heroPortrait) ?? heroPortrait.dataUrl,
                        title: `第 ${state.lifeNumber} 世 · ${state.identity.name}`,
                      });
                    }}
                    className="group relative w-48 aspect-[3/4] rounded-2xl overflow-hidden border border-[var(--accent-gold-border)] shadow-lg"
                  >
                    <img
                      src={heroPortrait.dataUrl}
                      alt={state.identity.name}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-2 inset-x-0 mx-auto w-fit px-2 py-0.5 rounded-full bg-black/60 text-white/90 text-[10px] font-sans-ui">
                      点击查看大图
                    </span>
                  </button>
                ) : (
                  <AncientSilhouette
                    gender={state.identity.gender}
                    className="w-48 aspect-[3/4] rounded-2xl border border-[var(--border-subtle)]"
                  />
                )}

                <div className="mt-3 text-center space-y-1">
                  <div className="flex items-center justify-center gap-2">
                    <span className="seal-stamp px-1.5 py-0.5 rounded text-[10px] font-bold">
                      第 {state.lifeNumber} 世
                    </span>
                    <h3 className="text-base font-bold text-[var(--text-primary)]">
                      {state.identity.name}
                    </h3>
                  </div>
                  <div className="text-xs font-sans-ui text-[var(--accent-gold)] font-semibold">
                    {state.realm} · {state.identity.gender} · {state.age}岁
                  </div>
                  <p className="text-[11px] font-sans-ui text-[var(--text-secondary)]">
                    {state.identity.origin} · {state.identity.faction} · {state.identity.region}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="draw-protagonist-btn"
                  onClick={openHeroPrompt}
                  className="mt-4 w-full py-2.5 px-4 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-sans-ui font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition"
                >
                  {heroPortrait ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" />
                      重新绘制当前世形象
                    </>
                  ) : (
                    <>
                      <Palette className="w-3.5 h-3.5" />
                      绘制当前世形象
                    </>
                  )}
                </button>
                <p className="mt-2 text-[10px] font-sans-ui text-[var(--text-muted)] text-center">
                  按需手动绘制，立绘经本地压缩后保存于浏览器 IndexedDB，刷新不丢失。
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Filter Pills */}
              <div className="flex items-center gap-1.5 flex-wrap font-sans-ui">
                {(
                  [
                    { id: 'all', label: `全部 (${npcs.length})` },
                    {
                      id: 'friendly',
                      label: `友善 (${npcs.filter((n) => n.status !== 'dead' && n.affinity >= 20).length})`,
                    },
                    {
                      id: 'hostile',
                      label: `敌对 (${npcs.filter((n) => n.status !== 'dead' && n.affinity <= -20).length})`,
                    },
                    {
                      id: 'dead',
                      label: `已故 (${npcs.filter((n) => n.status === 'dead').length})`,
                    },
                  ] as { id: FilterMode; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`npc-filter-${item.id}`}
                    onClick={() => setFilter(item.id)}
                    className={
                      'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ' +
                      (filter === item.id
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]')
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {filteredNpcs.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-6 text-center text-xs text-[var(--text-muted)] font-sans-ui leading-relaxed">
                  {npcs.length === 0
                    ? '尚无已结识的重要人物。随着剧情推进，结交或结仇的关键角色会自动录入人物志。'
                    : '当前筛选分类下暂无人物记录。'}
                </div>
              ) : (
                filteredNpcs.map((npc) => {
                  const tier = getAffinityTier(npc.affinity);
                  const pct = Math.round(((clampAffinity(npc.affinity) + 100) / 200) * 100);
                  const imgKey = npc.imageKey || npcPortraitKey(saveId, npc.id);
                  const portrait = portraits[imgKey];
                  const isEditing = editingId === npc.id;
                  const statusLabel =
                    npc.status === 'dead' ? '已故' : npc.status === 'unknown' ? '失联' : '在世';

                  return (
                    <article
                      key={npc.id}
                      data-testid="npc-card"
                      data-npc-name={npc.name}
                      className="rounded-2xl border border-[var(--ancient-border-outer)] bg-[var(--bg-surface-2)]/85 p-3.5 space-y-2.5"
                    >
                      <div className="flex gap-3 items-start">
                        {portrait ? (
                          <button
                            type="button"
                            data-testid="npc-portrait-img-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightbox({ src: portraitLightboxSrc(portrait) ?? portrait.dataUrl, title: `${npc.name} · ${npc.title}` });
                            }}
                            className="shrink-0 w-[68px] h-[90px] rounded-xl overflow-hidden border border-[var(--accent-gold-border)] shadow-xs"
                          >
                            <img
                              src={portrait.dataUrl}
                              alt={npc.name}
                              className={`w-full h-full object-cover ${npc.status === 'dead' ? 'grayscale opacity-80' : ''}`}
                            />
                          </button>
                        ) : (
                          <AncientSilhouette
                            gender={npc.gender}
                            className="shrink-0 w-[68px] h-[90px] rounded-xl border border-[var(--border-subtle)]"
                          />
                        )}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
                                {npc.name}
                              </h3>
                              <span
                                className={
                                  'px-1.5 py-0.5 rounded text-[9px] font-sans-ui border shrink-0 ' +
                                  (npc.status === 'dead'
                                    ? 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                                    : npc.status === 'unknown'
                                      ? 'border-[var(--accent-gold-border)] text-[var(--accent-gold)]'
                                      : 'border-[var(--accent-jade)]/40 text-[var(--accent-jade)]')
                                }
                              >
                                {statusLabel}
                              </span>
                            </div>
                            <span
                              data-testid="npc-relation-badge"
                              className={`px-1.5 py-0.5 rounded text-[10px] font-sans-ui font-bold border shrink-0 ${tier.badgeCls}`}
                            >
                              {tier.label}
                            </span>
                          </div>

                          <div className="text-[11px] font-sans-ui text-[var(--text-secondary)] truncate">
                            {npc.title} · <span className="text-[var(--accent-gold)]">{npc.realm}</span>
                            {typeof npc.age === 'number' && Number.isFinite(npc.age) ? ` · ${npc.age}岁` : ''}
                          </div>

                          <div className="text-[10px] font-sans-ui text-[var(--text-muted)]">
                            第 {npc.metLife} 世初遇
                            {npc.personality ? ` · ${npc.personality}` : ''}
                          </div>

                          {/* Affinity bar */}
                          <div className="pt-1 font-sans-ui">
                            <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)] mb-0.5">
                              <span>好感度</span>
                              <span data-testid="npc-affinity-val" className="tabular-nums font-bold">
                                {npc.affinity > 0 ? `+${npc.affinity}` : npc.affinity}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bar-track overflow-hidden">
                              <div
                                className={`h-full rounded-full bar-fill-elastic ${tier.barCls}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>

                      {(npc.condition?.trim() || npc.location?.trim() || npc.currentGoal?.trim()) && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-sans-ui text-[var(--text-secondary)]">
                          {npc.condition?.trim() && (
                            <span
                              className={
                                'px-1.5 py-0.5 rounded border shrink-0 ' +
                                (/重伤|闭关|残|失踪|衰老|轻伤/.test(npc.condition)
                                  ? 'border-[var(--accent-seal)]/60 bg-[var(--accent-seal-soft)] text-[var(--accent-seal)] font-bold'
                                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)]')
                              }
                            >
                              {npc.condition.trim()}
                            </span>
                          )}
                          {npc.location?.trim() && <span className="break-words">去向：{npc.location.trim()}</span>}
                          {npc.currentGoal?.trim() && (
                            <span className="break-words">近况/所图：{npc.currentGoal.trim()}</span>
                          )}
                        </div>
                      )}

                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed break-words">
                        {npc.summary}
                      </p>

                      {typeof npc.pastLifeAffinity === 'number' && Number.isFinite(npc.pastLifeAffinity) && (
                        <p
                          data-testid="npc-past-life-affinity"
                          className="text-[10px] font-sans-ui text-[var(--text-muted)] leading-snug break-words"
                        >
                          前世旧缘：{getAffinityTier(npc.pastLifeAffinity).label}（
                          {npc.pastLifeAffinity > 0 ? `+${npc.pastLifeAffinity}` : npc.pastLifeAffinity}）
                        </p>
                      )}

                      {npc.appearance && !isEditing && (
                        <p className="text-[11px] font-sans-ui text-[var(--text-muted)] leading-snug">
                          相貌衣着：{npc.appearance}
                        </p>
                      )}

                      {isEditing ? (
                        <div className="rounded-xl p-3 bg-[var(--bg-surface)] border border-[var(--accent-gold-border)] space-y-2.5 font-sans-ui text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] text-[var(--text-secondary)]">
                              好感度 ({editDraft.affinity > 0 ? '+' : ''}{editDraft.affinity})
                            </label>
                            <input
                              type="number"
                              min={-100}
                              max={100}
                              data-testid="edit-npc-affinity-input"
                              value={editDraft.affinity}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, affinity: clampAffinity(Number(e.target.value)) }))
                              }
                              className="w-20 px-2 py-1 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                            />
                          </div>
                          <input
                            type="range"
                            min={-100}
                            max={100}
                            value={editDraft.affinity}
                            onChange={(e) =>
                              setEditDraft((d) => ({ ...d, affinity: Number(e.target.value) }))
                            }
                            className="w-full accent-[var(--accent-gold)]"
                          />
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'alive', label: '在世' },
                                { id: 'unknown', label: '失联' },
                                { id: 'dead', label: '已故' },
                              ] as { id: NpcStatus; label: string }[]
                            ).map((st) => (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => setEditDraft((d) => ({ ...d, status: st.id }))}
                                className={
                                  'py-1 rounded-lg text-[11px] border ' +
                                  (editDraft.status === st.id
                                    ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-bold'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]')
                                }
                              >
                                {st.label}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            value={editDraft.appearance}
                            onChange={(e) => setEditDraft((d) => ({ ...d, appearance: e.target.value }))}
                            placeholder="外貌衣着特征（供绘制立绘参考）"
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                          />
                          <textarea
                            rows={2}
                            value={editDraft.summary}
                            onChange={(e) => setEditDraft((d) => ({ ...d, summary: e.target.value }))}
                            placeholder="恩怨往来简述"
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="flex-1 py-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              data-testid="save-npc-edit-btn"
                              onClick={() => saveEdit(npc)}
                              className="flex-1 py-1.5 rounded-lg bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold text-xs flex items-center justify-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" />
                              保存微调
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 pt-0.5 font-sans-ui">
                          <button
                            type="button"
                            data-testid="draw-npc-btn"
                            onClick={() => openNpcPrompt(npc)}
                            className="px-2.5 py-1.5 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[11px] font-semibold flex items-center gap-1 active:scale-[0.98] transition"
                          >
                            <Palette className="w-3 h-3" />
                            {portrait ? '重绘' : '绘制形象'}
                          </button>
                          <button
                            type="button"
                            data-testid="visit-npc-btn"
                            disabled={busy || npc.status === 'dead'}
                            onClick={() => onVisitNpc(npc)}
                            className="flex-1 py-1.5 px-2.5 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-40 active:scale-[0.98] transition"
                          >
                            <MessageSquare className="w-3 h-3" />
                            主动寻访 / 互动
                          </button>
                          <button
                            type="button"
                            data-testid="edit-npc-btn"
                            onClick={() => startEdit(npc)}
                            className="p-1.5 rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            aria-label="微调人物信息"
                            title="手动微调好感/状态/外貌"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </>
          )}
        </div>
      </div>

      {/* Prompt tweak & unconfigured guide modal */}
      <PortraitPromptModal
        open={Boolean(promptTarget)}
        title={promptTarget?.title || '绘制角色立绘'}
        initialPrompt={promptTarget?.initialPrompt || ''}
        tagSourceText={promptTarget?.tagSourceText || ''}
        apiConfig={apiConfig}
        onClose={() => setPromptTarget(null)}
        onOpenSettings={() => {
          setPromptTarget(null);
          onClose();
          onOpenImageGenSettings();
        }}
        onGenerated={async (res) => {
          if (!promptTarget) return;
          await onSavePortrait(
            promptTarget.imageKey,
            {
              dataUrl: res.dataUrl,
              mimeType: res.mimeType,
              bytes: res.bytes,
              isExternalUrl: res.isExternalUrl,
              updatedAt: Date.now(),
              ...(res.originalDataUrl ? { originalDataUrl: res.originalDataUrl } : {}),
            },
            promptTarget.npcId
          );
        }}
      />

      <PortraitLightbox
        src={lightbox?.src ?? null}
        title={lightbox?.title ?? ''}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
};
