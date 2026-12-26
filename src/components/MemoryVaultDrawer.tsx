import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Edit3,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteMemoryAndRestoreSuperseded,
  ensureGraphMigrated,
  getMemoriesBySaveId,
  getRelationsBySaveId,
  putMemory,
} from '../services/memoryDb';
import { entitiesOf, extractEntitiesForMemory, isPastLifeArchiveMemory } from '../services/memoryGraph';
import { effectiveVisibility, normalizeKnownBy } from '../services/memoryDb';
import {
  embedMemoryItemsInBackground,
  hasUsableEmbeddingConfig,
  MEMORY_CATEGORIES_LIST,
  MEMORY_CATEGORY_META,
  resolveEmbeddingCredentials,
  retrieveMemoriesForTurn,
} from '../services/memoryRag';
import type { ApiConfig, MemoryCategory, MemoryEdge, MemoryItem, SaveSlot } from '../types/game';
import { MemoryRecapPanel } from './MemoryRecapPanel';
import { consolidateMemoriesInBackground } from '../services/memoryGraphAi';

interface Props {
  open: boolean;
  saveId: string;
  currentLifeNumber: number;
  apiConfig: ApiConfig;
  refreshToken: number;
  onClose: () => void;
  onMemoriesChanged?: () => void;
  save?: SaveSlot;
  onPatchSave?: (saveId: string, patch: Partial<SaveSlot> | ((latest: SaveSlot) => Partial<SaveSlot> | null)) => void;
  getLatestSave?: () => SaveSlot | null;
}

interface EditorForm {
  id?: string;
  category: MemoryCategory;
  title: string;
  content: string;
  tagsText: string;
  importance: 1 | 2 | 3 | 4 | 5;
  pinned: boolean;
}

const EMPTY_FORM: EditorForm = {
  category: 'karma',
  title: '',
  content: '',
  tagsText: '',
  importance: 3,
  pinned: false,
};

export const MemoryVaultDrawer: React.FC<Props> = ({
  open,
  saveId,
  currentLifeNumber,
  apiConfig,
  refreshToken,
  onClose,
  onMemoriesChanged,
  save,
  onPatchSave,
  getLatestSave,
}) => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const loadedSaveIdRef = useRef<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<'all' | MemoryCategory>('all');
  const [secretOnly, setSecretOnly] = useState(false);
  const [knownByOpenId, setKnownByOpenId] = useState<string | null>(null);
  const [lifeFilter, setLifeFilter] = useState<'all' | number>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScores, setSearchScores] = useState<Map<string, number> | null>(null);
  const [searchEngine, setSearchEngine] = useState<'vector' | 'lexical' | null>(null);
  const [searching, setSearching] = useState(false);

  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildProgress, setRebuildProgress] = useState<{ done: number; total: number } | null>(null);
  const [rebuildNotice, setRebuildNotice] = useState<string | null>(null);
  const rebuildAbortRef = useRef<AbortController | null>(null);

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorForm, setEditorForm] = useState<EditorForm>(EMPTY_FORM);

  const [aiOrganizing, setAiOrganizing] = useState(false);
  const [aiOrganizeNotice, setAiOrganizeNotice] = useState<string | null>(null);
  const aiOrganizeTimerRef = useRef<number | null>(null);

  const handleAiOrganize = async () => {
    if (aiOrganizing) return;
    setAiOrganizing(true);
    setAiOrganizeNotice(null);
    try {
      const res = await consolidateMemoriesInBackground({
        apiConfig,
        saveId,
        lifeNumber: currentLifeNumber,
      });
      if (!res.ok) {
        setAiOrganizeNotice('AI 整理没有完成，记忆保持原样');
      } else if (res.superseded === 0 && res.edgesAdded === 0) {
        setAiOrganizeNotice('整理完成，没有发现需要合并的重复记忆');
      } else {
        setAiOrganizeNotice(`整理完成：合并 ${res.superseded} 条重复或过时记忆，补全 ${res.edgesAdded} 条关系`);
      }
      await reload();
      onMemoriesChanged?.();
    } catch {
      setAiOrganizeNotice('AI 整理没有完成，记忆保持原样');
    } finally {
      setAiOrganizing(false);
      if (aiOrganizeTimerRef.current !== null) window.clearTimeout(aiOrganizeTimerRef.current);
      aiOrganizeTimerRef.current = window.setTimeout(() => {
        aiOrganizeTimerRef.current = null;
        setAiOrganizeNotice(null);
      }, 3200);
    }
  };

  const [vaultView, setVaultView] = useState<'cards' | 'graph' | 'recap'>('cards');
  const [relations, setRelations] = useState<MemoryEdge[]>([]);
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);

  const vectorReady = hasUsableEmbeddingConfig(apiConfig);
  const currentEmbModel = resolveEmbeddingCredentials(apiConfig).model.trim();

  const reload = async () => {
    // 首次加载 / 切换存档时清空旧列表并显示加载态，避免闪现「共 0 条 / 暂无符合条件」
    if (loadedSaveIdRef.current !== saveId) {
      setMemories([]);
      setLoading(true);
    }
    try {
      await ensureGraphMigrated(saveId);
    } catch {
      // 本地建图失败不影响记忆展示
    }
    const list = await getMemoriesBySaveId(saveId);
    setMemories(list);
    try {
      setRelations(await getRelationsBySaveId(saveId));
    } catch {
      setRelations([]);
    }
    loadedSaveIdRef.current = saveId;
    setLoading(false);
  };

  useEffect(() => {
    if (!open) return;
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, saveId, refreshToken]);

  useEffect(() => {
    return () => {
      rebuildAbortRef.current?.abort();
    };
  }, []);

  // Reset search & filters whenever switching save or starting a new life
  useEffect(() => {
    setSearchQuery('');
    setCategoryFilter('all');
    setLifeFilter('all');
    setSearchScores(null);
    setSearchEngine(null);
    setSearching(false);
    setDeleteConfirmId(null);
    setSelectedEntity(null);
  }, [saveId, currentLifeNumber]);

  // Live / debounced search recall with immediate subtle loading cue during debounce
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchScores(null);
      setSearchEngine(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const res = await retrieveMemoriesForTurn({
        memories,
        queryText: q,
        currentLifeNumber,
        apiConfig,
        topK: memories.length || 10,
        includePinnedInSearch: true,
      });
      if (!cancelled) {
        const map = new Map<string, number>();
        for (const r of res.recalled) {
          map.set(r.item.id, r.baseScore ?? Math.min(1, r.score));
        }
        setSearchScores(map);
        setSearchEngine(res.engine);
        setSearching(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, memories, currentLifeNumber, apiConfig]);

  const stats = useMemo(() => {
    const total = memories.length;
    const pinnedCount = memories.filter((m) => m.pinned).length;
    const vectorizedCount = memories.filter(
      (m) => Array.isArray(m.embedding) && m.embedding.length > 0
    ).length;
    const outdatedCount =
      vectorReady && currentEmbModel
        ? memories.filter(
            (m) =>
              Array.isArray(m.embedding) &&
              m.embedding.length > 0 &&
              m.embeddingModel &&
              m.embeddingModel !== currentEmbModel
          ).length
        : 0;
    const lifeNumbers = Array.from(new Set(memories.map((m) => m.lifeNumber))).sort((a, b) => a - b);
    return { total, pinnedCount, vectorizedCount, outdatedCount, lifeNumbers };
  }, [memories, vectorReady, currentEmbModel]);

  const displayedMemories = useMemo(() => {
    let list = memories.filter((m) => {
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (lifeFilter !== 'all' && m.lifeNumber !== lifeFilter) return false;
      if (secretOnly && effectiveVisibility(m) === 'public') return false;
      return true;
    });

    if (searchScores) {
      list = [...list].sort((a, b) => (searchScores.get(b.id) ?? 0) - (searchScores.get(a.id) ?? 0));
    } else {
      list = [...list].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
    }
    return list;
  }, [memories, categoryFilter, lifeFilter, searchScores, secretOnly]);

  const graphGroups = useMemo(() => {
    const degree = new Map<string, number>();
    const bump = (e: string) => degree.set(e, (degree.get(e) ?? 0) + 1);
    for (const e of relations) {
      bump(e.fromEntity);
      bump(e.toEntity);
    }
    for (const m of memories) {
      for (const ent of entitiesOf(m)) {
        if (!degree.has(ent)) degree.set(ent, 0);
      }
    }
    const groups = Array.from(degree.entries())
      .map(([entity, deg]) => ({
        entity,
        degree: deg,
        edges: relations.filter((e) => e.fromEntity === entity || e.toEntity === entity),
        memoryCount: memories.filter((m) => entitiesOf(m).includes(entity) || `${m.title} ${m.content}`.includes(entity)).length,
      }))
      .filter((g) => g.memoryCount > 0 || g.edges.length > 0)
      .sort((a, b) => b.degree - a.degree || b.memoryCount - a.memoryCount || a.entity.localeCompare(b.entity, 'zh'));
    return groups.slice(0, 60);
  }, [relations, memories]);

  const entityTimeline = useMemo(() => {
    if (!selectedEntity) return [];
    return memories
      .filter(
        (m) =>
          entitiesOf(m).includes(selectedEntity) ||
          `${m.title} ${m.content} ${m.tags.join(' ')}`.includes(selectedEntity)
      )
      .sort((a, b) => a.lifeNumber - b.lifeNumber || a.createdAt - b.createdAt);
  }, [selectedEntity, memories]);

  const supersededCount = useMemo(() => memories.filter((m) => m.supersededBy).length, [memories]);

  if (!open) return null;

  const handleTogglePin = async (item: MemoryItem) => {
    const updated: MemoryItem = {
      ...item,
      pinned: !item.pinned,
      updatedAt: Date.now(),
    };
    await putMemory(updated);
    setMemories((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    onMemoriesChanged?.();
  };

  const handleToggleStatus = async (item: MemoryItem) => {
    const updated: MemoryItem = {
      ...item,
      status: item.status === 'active' ? 'resolved' : 'active',
      updatedAt: Date.now(),
    };
    await putMemory(updated);
    setMemories((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    onMemoriesChanged?.();
  };

  const handleConfirmDelete = async (id: string) => {
    await deleteMemoryAndRestoreSuperseded(saveId, id);
    const fresh = await getMemoriesBySaveId(saveId);
    setMemories(fresh);
    setDeleteConfirmId(null);
    onMemoriesChanged?.();
  };

  const openCreateEditor = () => {
    setEditorForm({ ...EMPTY_FORM });
    setEditorOpen(true);
  };

  const openEditEditor = (item: MemoryItem) => {
    setEditorForm({
      id: item.id,
      category: item.category,
      title: item.title,
      content: item.content,
      tagsText: item.tags.join('、'),
      importance: item.importance,
      pinned: item.pinned,
    });
    setEditorOpen(true);
  };

  const handleSaveEditor = async () => {
    const title = editorForm.title.trim();
    const content = editorForm.content.trim();
    if (!title || !content) return;

    const tags = editorForm.tagsText
      .split(/[、,，\s]+/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 12);

    const now = Date.now();
    const existing = editorForm.id ? memories.find((m) => m.id === editorForm.id) : undefined;
    const contentChanged = !existing || existing.content !== content || existing.title !== title;

    const item: MemoryItem = existing
      ? {
          ...existing,
          category: editorForm.category,
          title,
          content,
          tags,
          importance: editorForm.importance,
          pinned: editorForm.pinned,
          embedding: contentChanged ? null : existing.embedding,
          embeddingModel: contentChanged ? null : existing.embeddingModel,
          updatedAt: now,
        }
      : {
          id: `mem-${now}-${Math.random().toString(36).slice(2, 7)}`,
          saveId,
          lifeNumber: currentLifeNumber,
          category: editorForm.category,
          title,
          content,
          tags,
          importance: editorForm.importance,
          pinned: editorForm.pinned,
          status: 'active',
          embedding: null,
          embeddingModel: null,
          createdAt: now,
          updatedAt: now,
        };

    const withEntities: MemoryItem = {
      ...item,
      entities: extractEntitiesForMemory({ title, content, tags }),
    };
    await putMemory(withEntities);
    setMemories((prev) =>
      existing ? prev.map((m) => (m.id === item.id ? withEntities : m)) : [withEntities, ...prev]
    );
    setEditorOpen(false);
    onMemoriesChanged?.();

    if (vectorReady && contentChanged) {
      void embedMemoryItemsInBackground(apiConfig, [withEntities], (_d, _t, updated) => {
        if (updated) {
          setMemories((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        }
      });
    }
  };

  const handleRebuildVectors = async () => {
    if (!vectorReady) {
      setRebuildNotice('请先在「模型设置 -> 记忆与向量模型」中开启语义向量增强并填写 API Key。');
      return;
    }
    if (memories.length === 0) {
      setRebuildNotice('当前记忆阁暂无条目可重建向量。');
      return;
    }

    const controller = new AbortController();
    rebuildAbortRef.current = controller;
    setRebuilding(true);
    setRebuildNotice(null);
    setRebuildProgress({ done: 0, total: memories.length });

    const res = await embedMemoryItemsInBackground(
      apiConfig,
      memories,
      (done, total, updatedItem) => {
        setRebuildProgress({ done, total });
        if (updatedItem) {
          setMemories((prev) => prev.map((m) => (m.id === updatedItem.id ? updatedItem : m)));
        }
      },
      controller.signal
    );

    setRebuilding(false);
    rebuildAbortRef.current = null;
    if (res.aborted) {
      setRebuildNotice(`已中止重建（已完成 ${res.succeeded} 条）。`);
    } else if (res.failed > 0) {
      setRebuildNotice(`向量重建结束：成功 ${res.succeeded} 条，失败 ${res.failed} 条。`);
    } else {
      setRebuildNotice(`全部 ${res.succeeded} 条记忆向量已更新（模型：${currentEmbModel}）。`);
    }
    onMemoriesChanged?.();
  };

  const handleAbortRebuild = () => {
    rebuildAbortRef.current?.abort();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 modal-backdrop-blur"
      role="dialog"
      aria-modal="true"
      aria-label="百世记忆阁"
    >
      <div className="glass-drawer drawer-slide-in w-full max-w-md h-full flex flex-col border-l-0 sm:border-l border-[var(--glass-border)] rounded-none sm:rounded-l-3xl overflow-hidden">
        {/* Header */}
        <div className="safe-top glass-bar px-4 pt-2 pb-3 border-b border-[var(--glass-border)] flex flex-col gap-2">
          <div className="ios-drag-handle" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Brain className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
            <h2 className="text-base font-bold text-[var(--text-primary)] truncate">百世记忆阁</h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-sans-ui font-semibold shrink-0 border ${
                vectorReady
                  ? 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/40 text-[var(--accent-jade)]'
                  : 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold-border)] text-[var(--accent-gold)]'
              }`}
            >
              {vectorReady ? '向量语义' : '本地词法'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="关闭记忆阁"
          >
            <X className="w-5 h-5" />
          </button>
          </div>
        </div>

        {/* View switch: 记忆卡片 / 因果关系网 */}
        <div className="px-3.5 pt-2.5 pb-1 bg-[var(--bg-surface)] font-sans-ui">
          <div
            role="tablist"
            aria-label="记忆阁视图切换"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
          >
            {(
              [
                ['cards', '记忆卡片'],
                ['graph', '因果关系网'],
                ['recap', '本世前情'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={vaultView === key}
                data-testid={`memory-view-${key}`}
                onClick={() => setVaultView(key)}
                className={`py-1.5 rounded-lg text-xs font-medium transition ${
                  vaultView === key
                    ? 'bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold shadow-sm'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {vaultView === 'cards' && (
        <>
        {/* Top Overview & Rebuild Bar */}
        <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] font-sans-ui text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
              <span>
                共 <strong className="text-[var(--text-primary)]">{loading ? '—' : stats.total}</strong> 条
              </span>
              <span>
                常驻置顶 <strong className="text-[var(--accent-gold)]">{stats.pinnedCount}</strong>
              </span>
              <span>
                {loading ? '—' : `${stats.vectorizedCount}/${stats.total}`} 已向量化
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5 shrink min-w-0">
            <button
              type="button"
              data-testid="memory-ai-organize"
              disabled={aiOrganizing}
              onClick={() => void handleAiOrganize()}
              className="shrink-0 px-2.5 py-1 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[11px] font-medium disabled:opacity-60"
            >
              {aiOrganizing ? '整理中…' : '✨ AI整理'}
            </button>
            {rebuilding ? (
              <button
                type="button"
                onClick={handleAbortRebuild}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--accent-seal)] text-white text-[11px] font-bold flex items-center gap-1"
              >
                <Square className="w-3 h-3 fill-current" />
                中止
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRebuildVectors}
                className="shrink-0 px-2.5 py-1 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[11px] font-medium flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                一键重建全部向量
              </button>
            )}
            </div>
          </div>

          {aiOrganizeNotice && (
            <div className="text-[11px] text-[var(--accent-gold)] break-words" data-testid="memory-ai-organize-notice">
              {aiOrganizeNotice}
            </div>
          )}

          {rebuilding && rebuildProgress && (
            <div className="space-y-1">
              <div className="flex justify-between text-[10px] text-[var(--accent-gold)]">
                <span>正在后台计算向量…</span>
                <span>
                  已完成 {rebuildProgress.done} / {rebuildProgress.total}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent-gold)] transition-all"
                  style={{
                    width: `${Math.round(
                      (rebuildProgress.done / Math.max(1, rebuildProgress.total)) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {stats.pinnedCount > 8 && (
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--accent-gold)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>当前常驻置顶已超过 8 条，建议仅保留最核心的羁绊与执念以节省上下文。</span>
            </div>
          )}

          {stats.outdatedCount > 0 && (
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--accent-gold)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                检测到 {stats.outdatedCount} 条记忆由旧向量模型生成，建议点击「一键重建全部向量」。
              </span>
            </div>
          )}

          {rebuildNotice && (
            <div className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] text-[11px] text-[var(--text-secondary)]">
              {rebuildNotice}
            </div>
          )}
        </div>

        {/* Search & Filter Bar */}
        <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 font-sans-ui space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="输入自然语言试测召回（如：青云集、刀祖古墓）"
                className="w-full rounded-xl pl-8 pr-7 py-1.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  aria-label="清空搜索"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="按世数筛选"
              value={lifeFilter === 'all' ? 'all' : String(lifeFilter)}
              onChange={(e) =>
                setLifeFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="shrink-0 rounded-xl px-2 py-1.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
            >
              <option value="all">全部世数</option>
              {stats.lifeNumbers.map((n) => (
                <option key={n} value={n}>
                  第 {n} 世
                </option>
              ))}
            </select>
          </div>

          {searchQuery.trim() && (
            <div className="text-[10px] text-[var(--text-muted)] flex items-center justify-between">
              <span data-testid={searching ? 'memory-search-loading' : 'memory-search-ready'}>
                {searching
                  ? '检索中…'
                  : `试测检索引擎：${searchEngine === 'vector' ? '语义向量混合' : '本地中文词法'}`}
              </span>
              <span>{searching ? '匹配前尘记事' : '按相关度降序排列'}</span>
            </div>
          )}

          {/* Category pills (wrapped cleanly, zero page overflow) */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-2 py-0.5 rounded-full text-[11px] border transition ${
                categoryFilter === 'all'
                  ? 'border-[var(--accent-gold)] bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
              }`}
            >
              全部
            </button>
            <button
              type="button"
              data-testid="memory-secret-filter"
              aria-pressed={secretOnly}
              onClick={() => setSecretOnly((v) => !v)}
              className={`px-2 py-0.5 rounded-full text-[11px] border transition ${
                secretOnly
                  ? 'border-[var(--accent-gold)] bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
              }`}
            >
              仅看隐秘
            </button>
            {MEMORY_CATEGORIES_LIST.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2 py-0.5 rounded-full text-[11px] border transition ${
                  categoryFilter === cat
                    ? 'border-[var(--accent-gold)] bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                }`}
              >
                {MEMORY_CATEGORY_META[cat].shortLabel}
              </button>
            ))}
          </div>
        </div>

        </>
        )}

        {vaultView === 'recap' && save && onPatchSave && getLatestSave && (
          <MemoryRecapPanel
            save={save}
            apiConfig={apiConfig}
            refreshToken={refreshToken}
            onPatchSave={onPatchSave}
            getLatestSave={getLatestSave}
          />
        )}

        {vaultView === 'graph' && (
          <div
            data-testid="memory-graph-view"
            className="flex-1 overflow-y-auto overscroll-contain px-3.5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5 font-sans-ui text-xs"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
              <span>
                实体 <strong className="text-[var(--text-primary)]">{graphGroups.length}</strong> 个
              </span>
              <span>
                关系 <strong className="text-[var(--accent-gold)]">{relations.length}</strong> 条
              </span>
              {supersededCount > 0 && (
                <span>
                  已被新进展替代 <strong className="text-[var(--text-primary)]">{supersededCount}</strong> 条
                </span>
              )}
            </div>
            <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
              关系网由剧情记忆在本地自动整理，不额外调用模型。点一个实体，可查看它的全部记忆演进时间线。
            </p>

            {selectedEntity && (
              <div
                data-testid="memory-entity-timeline"
                className="scroll-card rounded-[18px] p-3 space-y-2 border-[var(--accent-gold-border)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[var(--accent-gold)] break-words">「{selectedEntity}」记忆演进</h3>
                  <button
                    type="button"
                    onClick={() => setSelectedEntity(null)}
                    className="shrink-0 px-2 py-0.5 rounded-lg border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]"
                  >
                    返回关系网
                  </button>
                </div>
                {entityTimeline.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-muted)]">暂无挂在该实体上的记忆。</p>
                ) : (
                  <ol className="relative border-l border-[var(--accent-gold-border)] ml-1.5 space-y-2">
                    {entityTimeline.map((m) => (
                      <li key={m.id} className="pl-3 relative">
                        <span className="absolute -left-[5px] top-1.5 w-2 h-2 rounded-full bg-[var(--accent-gold)]" />
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="seal-stamp px-1.5 py-0.5 rounded font-bold">第 {m.lifeNumber} 世</span>
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--accent-gold)]">
                            {MEMORY_CATEGORY_META[m.category]?.label ?? '记事'}
                          </span>
                          {m.status === 'resolved' && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--text-muted)]">已了结</span>
                          )}
                          {m.supersededBy && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--text-muted)]">已被新进展替代</span>
                          )}
                          {isPastLifeArchiveMemory(m) && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--accent-jade-soft)] text-[var(--accent-jade)]">生平纪要</span>
                          )}
                        </div>
                        <div className={`mt-0.5 text-xs font-bold text-[var(--text-primary)] break-words ${m.supersededBy ? 'line-through opacity-70' : ''}`}>
                          {m.title}
                        </div>
                        <p className="text-[11px] leading-relaxed text-[var(--text-secondary)] break-words">{m.content}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            {!selectedEntity && graphGroups.length === 0 && (
              <div className="scroll-card rounded-2xl p-5 text-center space-y-1.5">
                <p className="text-sm text-[var(--text-secondary)]">暂无关系网</p>
                <p className="text-[11px] text-[var(--text-muted)]">继续游玩后，人物、地点与因果之间的关系会自动出现在这里。</p>
              </div>
            )}

            {!selectedEntity &&
              graphGroups.map((g) => (
                <div key={g.entity} data-testid="memory-graph-entity" className="scroll-card rounded-[18px] p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true" className="shrink-0">
                      <circle cx="11" cy="11" r="9" fill="var(--accent-gold-soft)" stroke="var(--accent-gold)" strokeWidth="1.2" />
                      <circle cx="11" cy="11" r="3.2" fill="var(--accent-gold)" />
                    </svg>
                    <button
                      type="button"
                      data-testid="memory-graph-entity-button"
                      onClick={() => setSelectedEntity(g.entity)}
                      className="min-w-0 text-left text-sm font-bold font-serif text-[var(--text-primary)] break-words hover:text-[var(--accent-gold)]"
                    >
                      {g.entity}
                    </button>
                    <span className="ml-auto shrink-0 text-[10px] text-[var(--text-muted)]">{g.memoryCount} 条记忆</span>
                  </div>
                  {g.edges.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {g.edges.slice(0, 12).map((e) => {
                        const other = e.fromEntity === g.entity ? e.toEntity : e.fromEntity;
                        const outgoing = e.fromEntity === g.entity;
                        return (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => setSelectedEntity(other)}
                            className="max-w-full px-2 py-1 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] flex items-center gap-1"
                            title={`第${e.lifeNumber}世`}
                          >
                            <span className="text-[var(--accent-gold)] shrink-0">
                              {outgoing ? `-[${e.relation}]→` : `←[${e.relation}]-`}
                            </span>
                            <span className="truncate text-[var(--text-primary)]">{other}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
          </div>
        )}

        {/* Memory List */}
        {vaultView === 'cards' && (
        <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5 font-sans-ui text-xs">
          {loading ? (
            <div className="text-center py-8 text-[var(--text-muted)]">正在翻阅前尘记忆…</div>
          ) : displayedMemories.length === 0 ? (
            <div className="scroll-card rounded-2xl p-5 text-center space-y-1.5">
              <p className="text-sm text-[var(--text-secondary)]">暂无符合条件的记忆条目</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                游玩过程中重要人物、地点、因果会自动铭刻于此，也可点击下方「+ 手动铭刻记忆」录入。
              </p>
            </div>
          ) : (
            displayedMemories.map((item, idx) => {
              const score = searchScores?.get(item.id);
              const hasVec = Array.isArray(item.embedding) && item.embedding.length > 0;
              const isOutdated =
                hasVec && vectorReady && currentEmbModel && item.embeddingModel !== currentEmbModel;
              const isConfirmingDelete = deleteConfirmId === item.id;

              return (
                <div
                  key={item.id}
                  data-testid="memory-card"
                  style={{ '--stagger-idx': idx } as React.CSSProperties}
                  className={`stagger-item scroll-card rounded-[18px] p-3 space-y-2 ${
                    item.pinned
                      ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)]/40'
                      : ''
                  } ${item.status === 'resolved' ? 'opacity-75' : ''}`}
                >
                  {/* Card Top Meta */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="seal-stamp px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0">
                        第 {item.lifeNumber} 世
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--accent-gold)] text-[10px] font-medium">
                        {MEMORY_CATEGORY_META[item.category]?.label ?? '记事'}
                      </span>
                      {item.pinned && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-[10px] font-bold">
                          常驻置顶
                        </span>
                      )}
                      {item.supersededBy && (
                        <span
                          data-testid="memory-superseded-badge"
                          className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--text-muted)] text-[10px]"
                        >
                          已被新进展替代
                        </span>
                      )}
                      {item.status === 'resolved' && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--text-muted)] text-[10px]">
                          已了结
                        </span>
                      )}
                      <MemoryVisibilityBadge
                        item={item}
                        open={knownByOpenId === item.id}
                        onToggle={() => setKnownByOpenId((cur) => (cur === item.id ? null : item.id))}
                      />
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {score !== undefined && (
                        <span
                          data-testid="memory-score-badge"
                          className="px-1.5 py-0.5 rounded-md bg-[var(--accent-jade-soft)] text-[var(--accent-jade)] text-[10px] font-bold"
                        >
                          相关度 {Math.round(score * 100)}%
                        </span>
                      )}
                      <span
                        title={
                          isOutdated
                            ? '向量模型已切换，建议重建'
                            : hasVec
                              ? `已向量化（${item.embeddingModel || '未知模型'}）`
                              : '待向量化'
                        }
                        className={`w-2 h-2 rounded-full ${
                          isOutdated
                            ? 'bg-amber-400'
                            : hasVec
                              ? 'bg-[var(--accent-jade)]'
                              : 'bg-[var(--text-muted)]/50'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Title & Stars */}
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold font-serif text-[var(--text-primary)] break-words">
                      {item.title}
                    </h3>
                    <div className="flex items-center gap-0.5 shrink-0" aria-label={`重要度 ${item.importance} 星`}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={`w-3 h-3 ${
                            n <= item.importance
                              ? 'text-[var(--accent-gold)] fill-[var(--accent-gold)]'
                              : 'text-[var(--text-muted)]/35'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Content */}
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)] break-words">
                    {item.content}
                  </p>

                  {/* Tags */}
                  {item.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {item.tags.map((tag, i) => (
                        <span
                          key={i}
                          className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[10px] text-[var(--text-muted)]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Quick Actions */}
                  {isConfirmingDelete ? (
                    <div className="pt-1.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--accent-seal)] font-medium">
                        确定抹去这条记忆？
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(null)}
                          className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmDelete(item.id)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--accent-seal)] text-white text-[11px] font-bold"
                        >
                          确认删除
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-1.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1 text-[11px]">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleTogglePin(item)}
                          className={`px-2 py-1 rounded-lg flex items-center gap-1 transition ${
                            item.pinned
                              ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-semibold'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]'
                          }`}
                        >
                          {item.pinned ? (
                            <>
                              <PinOff className="w-3 h-3" />
                              取消置顶
                            </>
                          ) : (
                            <>
                              <Pin className="w-3 h-3" />
                              置顶
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(item)}
                          className="px-2 py-1 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] flex items-center gap-1"
                        >
                          {item.status === 'active' ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" />
                              标记已了结
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3 h-3" />
                              重启
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditEditor(item)}
                          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent-gold)]"
                          aria-label="编辑记忆"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(item.id)}
                          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent-seal)]"
                          aria-label="删除记忆"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
        )}

        {/* Bottom Sticky Add Button */}
        <div className="safe-bottom px-4 pt-2.5 pb-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] font-sans-ui">
          <button
            type="button"
            onClick={openCreateEditor}
            className="w-full py-2.5 px-4 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold text-sm flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            手动铭刻记忆
          </button>
        </div>

        {/* Inline Editor Modal */}
        {editorOpen && (
          <div
            className="fixed inset-0 z-60 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={editorForm.id ? '编辑记忆' : '手动铭刻记忆'}
          >
            <div className="glass-sheet w-full max-w-md rounded-t-3xl rounded-b-none sm:rounded-3xl border border-[var(--accent-gold-border)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 font-sans-ui text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--accent-gold)]">
                  {editorForm.id ? '修订记忆条目' : '手动铭刻新记忆'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="p-1 text-[var(--text-muted)]"
                  aria-label="关闭编辑器"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">分类</label>
                  <select
                    value={editorForm.category}
                    onChange={(e) =>
                      setEditorForm({ ...editorForm, category: e.target.value as MemoryCategory })
                    }
                    className="w-full rounded-xl px-2.5 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  >
                    {MEMORY_CATEGORIES_LIST.map((cat) => (
                      <option key={cat} value={cat}>
                        {MEMORY_CATEGORY_META[cat].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">重要度（1~5 星）</label>
                  <select
                    value={editorForm.importance}
                    onChange={(e) =>
                      setEditorForm({
                        ...editorForm,
                        importance: Number(e.target.value) as 1 | 2 | 3 | 4 | 5,
                      })
                    }
                    className="w-full rounded-xl px-2.5 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--accent-gold)]"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} 星
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] mb-1">记忆标题</label>
                <input
                  type="text"
                  value={editorForm.title}
                  onChange={(e) => setEditorForm({ ...editorForm, title: e.target.value })}
                  placeholder="如：青云集黑市张掌柜"
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] mb-1">记忆内容（50~200 字精炼事实）</label>
                <textarea
                  rows={4}
                  value={editorForm.content}
                  onChange={(e) => setEditorForm({ ...editorForm, content: e.target.value })}
                  placeholder="记下关键人物关系、秘境坐标、未了仇怨或重要承诺…"
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] mb-1">实体关键词标签（顿号或逗号分隔）</label>
                <input
                  type="text"
                  value={editorForm.tagsText}
                  onChange={(e) => setEditorForm({ ...editorForm, tagsText: e.target.value })}
                  placeholder="如：青云集、张掌柜、黑市"
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </div>

              <label className="flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editorForm.pinned}
                  onChange={(e) => setEditorForm({ ...editorForm, pinned: e.target.checked })}
                  className="w-4 h-4 accent-[var(--accent-gold)]"
                />
                <span>常驻置顶（每回合强制注入 Prompt，不占检索名额）</span>
              </label>

              <div className="safe-bottom grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="py-2.5 rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] font-medium"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!editorForm.title.trim() || !editorForm.content.trim()}
                  onClick={handleSaveEditor}
                  className="py-2.5 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold disabled:opacity-40"
                >
                  保存铭刻
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/** 信息差小徽章：secret 显示「密·独知」，known_by 显示「密·N人知」（点击展开知情者名单），public 不显示 */
const MemoryVisibilityBadge: React.FC<{
  item: MemoryItem;
  open: boolean;
  onToggle: () => void;
}> = ({ item, open, onToggle }) => {
  const vis = effectiveVisibility(item);
  if (vis === 'public') return null;
  const kb = normalizeKnownBy(item.knownBy);
  if (vis === 'secret') {
    return (
      <span
        data-testid="memory-secret-badge"
        className="px-1.5 py-0.5 rounded border border-[var(--accent-gold-border)] text-[var(--accent-gold)] text-[10px] font-bold"
      >
        密·独知
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1 min-w-0">
      <button
        type="button"
        data-testid="memory-knownby-badge"
        aria-expanded={open}
        onClick={onToggle}
        className="px-1.5 py-0.5 rounded border border-[var(--accent-gold-border)] text-[var(--accent-gold)] text-[10px] font-bold"
      >
        密·{kb.length}人知
      </button>
      {open && (
        <span data-testid="memory-knownby-list" className="text-[10px] text-[var(--text-secondary)] break-words">
          知情者：{kb.length > 0 ? kb.join('、') : '未列出'}
        </span>
      )}
    </span>
  );
};
