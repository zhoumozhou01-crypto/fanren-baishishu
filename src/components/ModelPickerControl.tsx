import React, { useMemo, useState } from 'react';
import { Check, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { fetchAvailableModels, type ModelListPurpose } from '../services/llmClient';
import type { ApiProtocol } from '../types/game';

export interface ModelFetcherController {
  purpose: ModelListPurpose;
  loading: boolean;
  models: string[];
  open: boolean;
  error: string | null;
  query: string;
  setQuery: (q: string) => void;
  setOpen: (v: boolean) => void;
  clearError: () => void;
  fetchModels: (creds: { protocol: ApiProtocol; baseUrl: string; apiKey: string }) => Promise<void>;
  reset: () => void;
}

export function useModelFetcher(purpose: ModelListPurpose): ModelFetcherController {
  const [loading, setLoading] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const fetchModels = async (creds: {
    protocol: ApiProtocol;
    baseUrl: string;
    apiKey: string;
  }) => {
    setError(null);
    if (!creds.apiKey.trim()) {
      setOpen(false);
      setError('请先填写 API Key，再拉取可用模型列表。');
      return;
    }
    setLoading(true);
    const res = await fetchAvailableModels({
      ...creds,
      purpose,
    });
    setLoading(false);
    if (res.ok) {
      setModels(res.models);
      setQuery('');
      setOpen(true);
      setError(null);
    } else {
      setOpen(false);
      setError(res.error ?? '该接口暂不支持拉取模型列表，请直接手动填写模型 ID。');
    }
  };

  const reset = () => {
    setModels([]);
    setOpen(false);
    setError(null);
    setQuery('');
  };

  return {
    purpose,
    loading,
    models,
    open,
    error,
    query,
    setQuery,
    setOpen,
    clearError: () => setError(null),
    fetchModels,
    reset,
  };
}

interface ButtonProps {
  controller: ModelFetcherController;
  onFetch: () => void;
  testId?: string;
}

export const FetchModelsButton: React.FC<ButtonProps> = ({
  controller,
  onFetch,
  testId,
}) => (
  <button
    type="button"
    data-testid={testId}
    disabled={controller.loading}
    onClick={onFetch}
    className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[11px] font-semibold hover:border-[var(--accent-gold)] active:scale-[0.97] disabled:opacity-60 transition-transform"
  >
    {controller.loading ? (
      <>
        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
        <span>拉取中…</span>
      </>
    ) : (
      <>
        <RefreshCw className="w-3 h-3 shrink-0" />
        <span>拉取模型</span>
      </>
    )}
  </button>
);

interface PanelProps {
  controller: ModelFetcherController;
  selectedModel: string;
  onSelect: (modelId: string) => void;
  testId?: string;
}

export const FetchedModelsPanel: React.FC<PanelProps> = ({
  controller,
  selectedModel,
  onSelect,
  testId,
}) => {
  const filtered = useMemo(() => {
    const q = controller.query.trim().toLowerCase();
    if (!q) return controller.models;
    return controller.models.filter((m) => m.toLowerCase().includes(q));
  }, [controller.models, controller.query]);

  return (
    <>
      {controller.error && (
        <div
          data-testid={testId ? `${testId}-error` : undefined}
          className="mt-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--accent-seal)]/35 bg-[var(--accent-seal-soft)] text-[11px] text-[var(--accent-seal)] leading-snug"
        >
          {controller.error}
        </div>
      )}

      {controller.open && controller.models.length > 0 && (
        <div
          data-testid={testId}
          className="mt-2 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] overflow-hidden shadow-sm"
        >
          {/* Search & Count Header */}
          <div className="px-2.5 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid={testId ? `${testId}-search` : undefined}
                value={controller.query}
                onChange={(e) => controller.setQuery(e.target.value)}
                placeholder="筛选，如 deepseek / gemini / flux"
                className="w-full pl-7 pr-2 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)]"
              />
            </div>
            <span className="shrink-0 whitespace-nowrap text-[10.5px] text-[var(--text-muted)] tabular-nums">
              共 {filtered.length} 个
            </span>
            <button
              type="button"
              onClick={() => controller.setOpen(false)}
              className="shrink-0 whitespace-nowrap inline-flex items-center gap-0.5 px-1.5 py-1 rounded-md text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="收起模型列表"
            >
              <X className="w-3 h-3" />
              <span>收起</span>
            </button>
          </div>

          {/* Scrollable Model Items */}
          <div className="max-h-[220px] overflow-y-auto overscroll-contain divide-y divide-[var(--border-subtle)]">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
                未匹配到含「{controller.query.trim()}」的模型
              </div>
            ) : (
              filtered.map((modelId) => {
                const isSelected = selectedModel === modelId;
                return (
                  <button
                    key={modelId}
                    type="button"
                    data-testid={testId ? `${testId}-item` : undefined}
                    onClick={() => {
                      onSelect(modelId);
                      controller.setOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-[11.5px] font-mono flex items-center justify-between gap-2 transition ${
                      isSelected
                        ? 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-semibold'
                        : 'text-[var(--text-primary)] hover:bg-[var(--accent-gold-soft)]/50'
                    }`}
                  >
                    <span className="min-w-0 break-all leading-snug">{modelId}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--accent-gold)]" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </>
  );
};
