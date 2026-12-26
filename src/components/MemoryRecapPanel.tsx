import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { ApiConfig, MidTermRecapEntry, SaveSlot } from '../types/game';
import {
  appendMidTermRecap,
  applyLongTermArchive,
  archiveMidTermRecapsWithAI,
  currentLifeRecaps,
  lifeTurnPairs,
  midTermResultStillApplicable,
  shortWindowTurns,
  shouldArchiveMidTerm,
  summarizeRolledOutTurnsManually,
  unsummarizedRolledOutTurns,
} from '../services/historyCompactor';
import {
  getTurnVectorsBySaveId,
  makeTurnVectorId,
  putTurnVector,
  updateTurnVectorEmbedding,
  type TurnVectorRecord,
} from '../services/turnVectorDb';
import {
  fetchEmbeddingVector,
  hasUsableEmbeddingConfig,
  resolveEmbeddingCredentials,
} from '../services/memoryRag';
import { stripGameStateForDisplay } from '../services/streamParser';

interface Props {
  save: SaveSlot;
  apiConfig: ApiConfig;
  refreshToken: number;
  onPatchSave: (saveId: string, patch: Partial<SaveSlot> | ((latest: SaveSlot) => Partial<SaveSlot> | null)) => void;
  getLatestSave: () => SaveSlot | null;
}

export const MemoryRecapPanel: React.FC<Props> = ({ save, apiConfig, refreshToken, onPatchSave, getLatestSave }) => {
  const windowTurns = shortWindowTurns(apiConfig);
  const midTerms = useMemo(() => currentLifeRecaps(save), [save]);
  const pendingCount = unsummarizedRolledOutTurns(save, windowTurns).length;
  const [records, setRecords] = useState<TurnVectorRecord[]>([]);
  const [summarizing, setSummarizing] = useState(false);
  const [filling, setFilling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingLong, setEditingLong] = useState(false);
  const [longDraft, setLongDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [midDraft, setMidDraft] = useState('');

  const reloadVectors = useCallback(async () => {
    const rows = await getTurnVectorsBySaveId(save.id);
    setRecords(rows);
  }, [save.id]);

  useEffect(() => {
    void reloadVectors();
  }, [reloadVectors, refreshToken, save.messages.length, save.state.lifeNumber]);

  const progress = useMemo(() => {
    const life = save.state.lifeNumber;
    const currentIds = new Set(lifeTurnPairs(save.messages).map((p) => p.turnId));
    const byTurn = new Map(records.map((r) => [r.turnId, r]));
    let total = 0;
    let done = 0;
    for (const id of currentIds) {
      total++;
      const rec = byTurn.get(id);
      if (rec && Array.isArray(rec.embedding) && rec.embedding.length > 0) done++;
    }
    for (const rec of records) {
      if (rec.lifeNumber === life && currentIds.has(rec.turnId)) continue;
      if (rec.lifeNumber === life && !currentIds.has(rec.turnId)) continue;
      if (rec.lifeNumber > life) continue;
      total++;
      if (Array.isArray(rec.embedding) && rec.embedding.length > 0) done++;
    }
    return { done, total };
  }, [records, save.messages, save.state.lifeNumber]);

  const handleManualSummarize = async () => {
    if (summarizing) return;
    const latest = getLatestSave() ?? save;
    if (unsummarizedRolledOutTurns(latest, shortWindowTurns(apiConfig)).length === 0) {
      setNotice('没有已滚出短期窗口、且尚未总结的旧回合');
      return;
    }
    setSummarizing(true);
    setNotice(null);
    try {
      const res = await summarizeRolledOutTurnsManually({ save: latest, apiConfig });
      if (!res) {
        setNotice('这次没有总结成功，前情保持原样');
        return;
      }
      const now = getLatestSave();
      if (!now || now.id !== latest.id) return;
      if (!midTermResultStillApplicable(now, res, shortWindowTurns(apiConfig))) {
        setNotice('剧情已变化，这次总结没有写入');
        return;
      }
      const nextRecaps = appendMidTermRecap(now, res.entry);
      onPatchSave(now.id, { midTermRecaps: nextRecaps });
      setNotice('已总结成一条中期前情');
      const after: SaveSlot = { ...now, midTermRecaps: nextRecaps };
      if (shouldArchiveMidTerm(after)) {
        const archived = await archiveMidTermRecapsWithAI({ save: after, apiConfig });
        const latestAfter = getLatestSave();
        if (archived && latestAfter && latestAfter.id === after.id) {
          const patch = applyLongTermArchive(latestAfter, archived);
          if (patch) onPatchSave(latestAfter.id, patch);
        }
      }
    } catch {
      setNotice('这次没有总结成功，前情保持原样');
    } finally {
      setSummarizing(false);
    }
  };

  const handleFillVectors = async () => {
    if (filling) return;
    setFilling(true);
    setNotice(null);
    try {
      const latest = getLatestSave() ?? save;
      const life = latest.state.lifeNumber;
      const pairs = lifeTurnPairs(latest.messages);
      const existing = await getTurnVectorsBySaveId(latest.id);
      const byTurn = new Map(existing.map((r) => [r.turnId, r]));
      for (const p of pairs) {
        if (byTurn.has(p.turnId)) continue;
        const excerpt = stripGameStateForDisplay(p.narrative || '').replace(/\s+/g, ' ').trim().slice(0, 900);
        if (!excerpt) continue;
        const rec: TurnVectorRecord = {
          id: makeTurnVectorId(latest.id, p.turnId),
          saveId: latest.id,
          turnId: p.turnId,
          lifeNumber: life,
          turnIndex: p.turnIndex,
          action: (p.action || '').slice(0, 120),
          excerpt,
          embedding: null,
          embeddingModel: null,
          createdAt: Date.now(),
        };
        await putTurnVector(rec);
        byTurn.set(p.turnId, rec);
      }
      const rows = [...byTurn.values()].filter((r) => {
        if (r.lifeNumber === life && !pairs.some((p) => p.turnId === r.turnId)) return false;
        return !(Array.isArray(r.embedding) && r.embedding.length > 0);
      });
      if (!hasUsableEmbeddingConfig(apiConfig)) {
        await reloadVectors();
        setNotice(rows.length > 0 ? '原文已补存，但还没有可用的向量接口，暂用文字检索' : '原文记录已齐全');
        return;
      }
      const model = resolveEmbeddingCredentials(apiConfig).model.trim();
      let ok = 0;
      let fail = 0;
      let cursor = 0;
      const worker = async () => {
        while (cursor < rows.length) {
          const rec = rows[cursor++];
          try {
            const vec = await fetchEmbeddingVector(apiConfig, rec.excerpt, 15000);
            const saved = await updateTurnVectorEmbedding(rec.saveId, rec.turnId, vec, model);
            if (saved) ok++;
            else fail++;
          } catch {
            fail++;
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, Math.max(1, rows.length)) }, () => worker()));
      await reloadVectors();
      setNotice(rows.length === 0 ? '原文向量已经齐全' : `补齐完成：成功 ${ok} 段` + (fail > 0 ? `，失败 ${fail} 段` : ''));
    } catch {
      setNotice('补齐没有完成，已有记录保持原样');
    } finally {
      setFilling(false);
    }
  };

  const saveLong = () => {
    const text = longDraft.replace(/\s+/g, ' ').trim();
    onPatchSave(save.id, (latest) => {
      if (latest.state.lifeNumber !== save.state.lifeNumber) return null;
      return text ? { longTermRecap: text } : { longTermRecap: undefined, longTermRecapToTurn: undefined };
    });
    setEditingLong(false);
  };

  const saveMid = (entry: MidTermRecapEntry) => {
    const text = midDraft.replace(/\s+/g, ' ').trim();
    if (!text) return;
    onPatchSave(save.id, (latest) => ({
      midTermRecaps: (latest.midTermRecaps ?? []).map((e) => (e.id === entry.id ? { ...e, summary: text } : e)),
    }));
    setEditingId(null);
  };

  const deleteMid = (id: string) => {
    onPatchSave(save.id, (latest) => ({
      midTermRecaps: (latest.midTermRecaps ?? []).filter((e) => e.id !== id),
    }));
  };

  return (
    <div
      data-testid="memory-recap-view"
      className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3.5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 font-sans-ui text-xs"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
        <span>
          短期窗口 <strong className="text-[var(--text-primary)]">{windowTurns}</strong> 轮
        </span>
        <span>
          中期摘要 <strong className="text-[var(--accent-gold)]">{midTerms.length}</strong> 条
        </span>
        <span>
          原文向量 <strong className="text-[var(--text-primary)]">{progress.done}/{progress.total}</strong>
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          data-testid="recap-manual-summarize"
          disabled={summarizing}
          onClick={() => void handleManualSummarize()}
          className="px-2.5 py-1 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[11px] font-medium disabled:opacity-60"
        >
          {summarizing ? '总结中…' : '✨ 手动总结前情'}
        </button>
        <button
          type="button"
          data-testid="recap-fill-vectors"
          disabled={filling}
          onClick={() => void handleFillVectors()}
          className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] text-[11px] font-medium disabled:opacity-60"
        >
          {filling ? '补齐中…' : '补齐原文向量'}
        </button>
      </div>
      {pendingCount > 0 && (
        <p className="text-[10px] text-[var(--text-muted)]">已滚出短期窗口、尚未总结的旧回合：{pendingCount} 轮</p>
      )}
      {notice && <p className="text-[11px] text-[var(--accent-gold)] break-words">{notice}</p>}

      <section className="scroll-card rounded-[18px] p-3 space-y-2">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">长期前情大纲</h3>
        {editingLong ? (
          <div className="space-y-2">
            <textarea
              value={longDraft}
              onChange={(e) => setLongDraft(e.target.value)}
              rows={5}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none"
            />
            <div className="flex gap-1.5">
              <button type="button" onClick={saveLong} className="px-2.5 py-1 rounded-lg bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-[11px] font-bold">
                保存
              </button>
              <button type="button" onClick={() => setEditingLong(false)} className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                取消
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setLongDraft(save.longTermRecap || '');
              setEditingLong(true);
            }}
            className="w-full text-left text-[12px] leading-relaxed text-[var(--text-secondary)] break-words"
          >
            {save.longTermRecap?.trim() ? save.longTermRecap : '还没有长期前情。点这里可以手写。'}
          </button>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">中期分段摘要</h3>
        {midTerms.length === 0 ? (
          <p className="text-[11px] text-[var(--text-muted)]">本世还没有中期分段摘要。</p>
        ) : (
          midTerms.map((entry) => (
            <div key={entry.id} className="scroll-card rounded-[16px] p-3 space-y-1.5">
              <div className="text-[11px] text-[var(--accent-gold)]">
                第{entry.fromTurn}~{entry.toTurn}回合
              </div>
              {editingId === entry.id ? (
                <div className="space-y-2">
                  <textarea
                    value={midDraft}
                    onChange={(e) => setMidDraft(e.target.value)}
                    rows={3}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => saveMid(entry)} className="px-2.5 py-1 rounded-lg bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-[11px] font-bold">
                      保存
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                      取消
                    </button>
                    <button type="button" onClick={() => deleteMid(entry.id)} className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] text-[var(--accent-seal)]">
                      删除
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(entry.id);
                    setMidDraft(entry.summary);
                  }}
                  className="w-full text-left text-[12px] leading-relaxed text-[var(--text-secondary)] break-words"
                >
                  {entry.summary}
                </button>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
};
