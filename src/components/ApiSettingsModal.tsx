import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { API_PRESETS, testApiConnection } from '../services/llmClient';
import {
  DEFAULT_EMBEDDING_CONFIG,
  EMBEDDING_PRESETS,
  testEmbeddingConnection,
} from '../services/memoryRag';
import type { ApiConfig, ApiProtocol, EmbeddingConfig, EmbeddingProtocol } from '../types/game';

interface Props {
  open: boolean;
  config: ApiConfig;
  onClose: () => void;
  onSave: (next: ApiConfig) => void;
}

function hydrateConfig(config: ApiConfig): ApiConfig {
  return {
    narrativePerson:
      config.narrativePerson === 'third' || config.narrativePerson === 'first'
        ? config.narrativePerson
        : 'second',
    ...config,
    writingStyle: config.writingStyle === 'classical' ? 'classical' : 'plain',
    embedding: {
      ...DEFAULT_EMBEDDING_CONFIG,
      ...(config.embedding ?? {}),
    },
  };
}

export const ApiSettingsModal: React.FC<Props> = ({ open, config, onClose, onSave }) => {
  const [draft, setDraft] = useState<ApiConfig>(() => hydrateConfig(config));
  const [showKey, setShowKey] = useState(false);
  const [showEmbKey, setShowEmbKey] = useState(false);
  const [embExpanded, setEmbExpanded] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingEmb, setTestingEmb] = useState(false);

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const embResultRef = useRef<HTMLDivElement | null>(null);

  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    message: string;
  } | null>(null);

  const [embTestResult, setEmbTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    dimensions?: number;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const hydrated = hydrateConfig(config);
    setDraft(hydrated);
    setTestResult(null);
    setEmbTestResult(null);
    setEmbExpanded(Boolean(hydrated.embedding.enabled));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const scrollElementFullyIntoView = (el: HTMLDivElement | null) => {
    if (!el) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: 'smooth', block: 'end' });
        const container = scrollBodyRef.current;
        if (container) {
          const elRect = el.getBoundingClientRect();
          const cRect = container.getBoundingClientRect();
          if (elRect.bottom > cRect.bottom - 12) {
            container.scrollBy({
              top: elRect.bottom - cRect.bottom + 24,
              behavior: 'smooth',
            });
          }
        }
      });
    });
  };

  useEffect(() => {
    if (!testResult) return;
    scrollElementFullyIntoView(resultRef.current);
  }, [testResult]);

  useEffect(() => {
    if (!embTestResult) return;
    scrollElementFullyIntoView(embResultRef.current);
  }, [embTestResult]);

  if (!open) return null;

  const activePreset = API_PRESETS.find((p) => p.id === draft.presetId) ?? API_PRESETS[0];
  const emb = draft.embedding;
  const activeEmbPreset =
    EMBEDDING_PRESETS.find((p) => p.id === emb.presetId) ?? EMBEDDING_PRESETS[0];

  const updateEmb = (patch: Partial<EmbeddingConfig>) => {
    setDraft((prev) => ({
      ...prev,
      embedding: {
        ...prev.embedding,
        ...patch,
      },
    }));
  };

  const handleSelectPreset = (presetId: string) => {
    const p = API_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setDraft((prev) => ({
      ...prev,
      presetId: p.id,
      protocol: p.protocol,
      baseUrl: p.baseUrl,
      model: p.models[0] || prev.model,
      ...(p.id === 'deepseek' ? { temperature: 0.7 } : {}),
    }));
    setTestResult(null);
  };

  const handleSelectEmbPreset = (presetId: string) => {
    const p = EMBEDDING_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    updateEmb({
      presetId: p.id,
      protocol: p.protocol,
      baseUrl: p.baseUrl,
      model: p.models[0] || emb.model,
    });
    setEmbTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testApiConnection(draft);
    setTestResult(res);
    setTesting(false);
  };

  const handleTestEmbedding = async () => {
    setTestingEmb(true);
    setEmbTestResult(null);
    const res = await testEmbeddingConnection(draft);
    setEmbTestResult(res);
    setTestingEmb(false);
  };

  const handleSave = () => {
    onSave(draft);
    onClose();
  };

  const handleClearKey = () => {
    const cleared = { ...draft, apiKey: '' };
    setDraft(cleared);
    setTestResult(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 modal-backdrop-blur p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="模型与 API 配置中心"
    >
      <div className="scroll-card modal-pop-in w-full max-w-lg max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl overflow-hidden border-[var(--accent-gold-border)]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--accent-gold)]" />
            <h2 className="text-base font-bold tracking-wide text-[var(--text-primary)]">
              模型与 API 配置中心
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5"
            aria-label="关闭设置"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div
          ref={scrollBodyRef}
          className="flex-1 overflow-y-auto px-4 pt-4 pb-8 space-y-4 font-sans-ui text-sm"
        >
          {/* Privacy note */}
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-xs text-[var(--text-secondary)]">
            <ShieldCheck className="w-4 h-4 text-[var(--accent-gold)] shrink-0 mt-0.5" />
            <span>
              API Key 仅保存在本机浏览器 <code className="text-[var(--accent-gold)]">localStorage</code> 中，直接从你的设备请求目标大模型，不经任何第三方服务器。留空则自动启用「离线演示试玩模式」。
            </span>
          </div>

          {/* Presets */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
              快捷预设模板
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {API_PRESETS.map((p) => {
                const selected = draft.presetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className={`px-2.5 py-2 rounded-xl text-left border transition-all ${
                      selected
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)]'
                    }`}
                  >
                    <div className="font-semibold text-xs truncate">{p.name}</div>
                    <div className="text-[10px] opacity-75 truncate mt-0.5">
                      {p.protocol === 'gemini' ? 'Gemini 原生' : 'OpenAI 兼容'}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-1.5">{activePreset.note}</p>
          </div>

          {/* Protocol */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              接口协议格式
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'openai', label: 'OpenAI 兼容格式' },
                  { id: 'gemini', label: 'Google Gemini 原生' },
                ] as { id: ApiProtocol; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, protocol: item.id }))}
                  className={`py-2 px-3 rounded-xl text-xs font-medium border transition ${
                    draft.protocol === item.id
                      ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Base URL */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Base URL（接口地址）
            </label>
            <input
              type="url"
              value={draft.baseUrl}
              onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
              placeholder={
                draft.protocol === 'gemini'
                  ? 'https://generativelanguage.googleapis.com/v1beta'
                  : 'https://api.x.ai/v1'
              }
              className="w-full rounded-xl px-3 py-2.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)] text-xs"
            />
          </div>

          {/* API Key */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">API Key</label>
              {draft.apiKey && (
                <button
                  type="button"
                  onClick={handleClearKey}
                  className="text-[11px] text-[var(--accent-seal)] hover:underline"
                >
                  清空（切回离线试玩）
                </button>
              )}
            </div>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => setDraft((prev) => ({ ...prev, apiKey: e.target.value }))}
                placeholder="输入你的 API Key（留空则为离线演示模式）"
                className="w-full rounded-xl pl-3 pr-10 py-2.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)] text-xs"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Model */}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Model 模型名称（可点选常用或手动输入任意模型 ID）
            </label>
            <input
              type="text"
              value={draft.model}
              onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
              placeholder="例如 grok-3-mini / deepseek-chat / gemini-2.5-flash"
              className="w-full rounded-xl px-3 py-2.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)] text-xs"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {activePreset.models.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDraft((prev) => ({ ...prev, model: m }))}
                  className={`px-2 py-1 rounded-lg text-[11px] border transition ${
                    draft.model === m
                      ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* Temperature */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                Temperature 叙事温度
              </label>
              <span className="text-xs font-semibold text-[var(--accent-gold)]">
                {draft.temperature.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.4}
              step={0.05}
              value={draft.temperature}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, temperature: Number(e.target.value) }))
              }
              className="w-full accent-[var(--accent-gold)]"
            />
            <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
              <span>0.0 严谨克制</span>
              <span>0.70 推荐文风</span>
              <span>1.4 瑰丽奇诡</span>
            </div>
            <p
              data-testid="temperature-hint"
              className="mt-1 text-[10px] text-[var(--text-secondary)]"
            >
              推荐 0.65~0.75（过高易出语病或漏字，过低易重复）
            </p>
          </div>

          {/* Narrative person */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">叙事人称</label>
              <span className="text-[10px] text-[var(--text-muted)]">控制剧情旁白称呼主角的方式</span>
            </div>
            <div
              role="radiogroup"
              aria-label="叙事人称"
              data-testid="narrative-person-group"
              className="grid grid-cols-3 gap-1.5"
            >
              {(
                [
                  { id: 'second', label: '第二人称', sub: '你 · 推荐' },
                  { id: 'third', label: '第三人称', sub: '他/她' },
                  { id: 'first', label: '第一人称', sub: '我' },
                ] as const
              ).map((opt) => {
                const active = (draft.narrativePerson ?? 'second') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-person={opt.id}
                    onClick={() => setDraft((prev) => ({ ...prev, narrativePerson: opt.id }))}
                    className={`min-w-0 px-1.5 py-2 rounded-xl border text-center cursor-pointer touch-manipulation select-none transition ${
                      active
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="pointer-events-none text-[11px] font-bold leading-tight truncate">{opt.label}</div>
                    <div className="pointer-events-none text-[10px] leading-tight opacity-85 truncate">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Writing style */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">正文文风</label>
              <span className="text-[10px] text-[var(--text-muted)]">控制剧情正文的写作风格</span>
            </div>
            <div
              role="radiogroup"
              aria-label="正文文风"
              data-testid="writing-style-group"
              className="grid grid-cols-2 gap-1.5"
            >
              {(
                [
                  { id: 'plain', label: '通俗大白话（推荐）', sub: '一眼看懂，直接讲透' },
                  { id: 'classical', label: '典雅古风', sub: '白描冷峻仙侠风' },
                ] as const
              ).map((opt) => {
                const active = (draft.writingStyle ?? 'plain') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-style={opt.id}
                    onClick={() => setDraft((prev) => ({ ...prev, writingStyle: opt.id }))}
                    className={`min-w-0 px-2 py-2 rounded-xl border text-center cursor-pointer touch-manipulation select-none transition ${
                      active
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="pointer-events-none text-[11px] font-bold leading-tight truncate">{opt.label}</div>
                    <div className="pointer-events-none text-[10px] leading-tight opacity-85 truncate">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Test connection */}
          <div className="pt-1">
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface-2)] text-[var(--accent-gold)] font-medium text-xs hover:bg-[var(--accent-gold-soft)] disabled:opacity-50 transition"
            >
              {testing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  正在测试连通性…
                </>
              ) : (
                <>
                  <Wifi className="w-4 h-4" />
                  测试连通性
                </>
              )}
            </button>

            {testResult && (
              <div
                ref={resultRef}
                role="status"
                aria-live="polite"
                data-testid="api-test-result"
                className={`mt-2.5 flex items-start gap-2 rounded-xl px-3 py-2 text-xs border ${
                  testResult.ok
                    ? 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/40 text-[var(--accent-jade)]'
                    : 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)]/40 text-[var(--accent-seal)]'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span className="break-all">{testResult.message}</span>
              </div>
            )}
          </div>

          {/* Memory & Embedding Collapsible Section */}
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 overflow-hidden">
            <button
              type="button"
              onClick={() => setEmbExpanded((v) => !v)}
              className="w-full px-3.5 py-3 flex items-center justify-between text-left"
              aria-expanded={embExpanded}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Database className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    记忆与向量模型（可选）
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)] truncate">
                    {emb.enabled
                      ? `已启用语义向量 · Top-${emb.topK} · 保留 ${emb.recentTurns} 轮`
                      : `默认本地词法检索 · Top-${emb.topK} · 保留 ${emb.recentTurns} 轮`}
                  </div>
                </div>
              </div>
              {embExpanded ? (
                <ChevronUp className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              )}
            </button>

            {embExpanded && (
              <div className="px-3.5 pb-4 pt-1 border-t border-[var(--border-subtle)] space-y-3.5">
                {/* Enable toggle */}
                <label className="flex items-center justify-between gap-2 pt-2 cursor-pointer">
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      启用语义向量增强
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      关闭或接口异常时自动平滑降级为本地中文词法检索，绝不报错
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={emb.enabled}
                    onChange={(e) => updateEmb({ enabled: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent-gold)] shrink-0"
                  />
                </label>

                {/* Top-K & Recent turns sliders (always useful even in lexical mode) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[var(--text-secondary)]">检索条数 Top-K</span>
                      <span className="font-semibold text-[var(--accent-gold)]">{emb.topK} 条</span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={10}
                      step={1}
                      value={emb.topK}
                      onChange={(e) => updateEmb({ topK: Number(e.target.value) })}
                      className="w-full accent-[var(--accent-gold)]"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[var(--text-secondary)]">短期原文保留轮数</span>
                      <span className="font-semibold text-[var(--accent-gold)]">
                        {emb.recentTurns} 轮
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={16}
                      step={1}
                      value={emb.recentTurns}
                      onChange={(e) => updateEmb({ recentTurns: Number(e.target.value) })}
                      className="w-full accent-[var(--accent-gold)]"
                    />
                  </div>
                </div>

                {/* Embedding Presets */}
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    向量模型预设
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {EMBEDDING_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectEmbPreset(p.id)}
                        className={`px-2.5 py-2 rounded-xl text-left border transition ${
                          emb.presetId === p.id
                            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <div className="font-semibold text-[11px] truncate">{p.name}</div>
                        <div className="text-[10px] opacity-75 truncate">
                          {p.protocol === 'gemini' ? 'Gemini embedContent' : 'OpenAI /embeddings'}
                        </div>
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)] mt-1">{activeEmbPreset.note}</p>
                </div>

                {/* Embedding Protocol */}
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    向量接口协议
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'openai', label: 'OpenAI 兼容 Embeddings' },
                        { id: 'gemini', label: 'Google Gemini 原生' },
                      ] as { id: EmbeddingProtocol; label: string }[]
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => updateEmb({ protocol: item.id })}
                        className={`py-1.5 px-2.5 rounded-xl text-[11px] font-medium border transition ${
                          emb.protocol === item.id
                            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Reuse main credentials checkbox */}
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={emb.reuseMainCredentials}
                    onChange={(e) => updateEmb({ reuseMainCredentials: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent-gold)]"
                  />
                  <span>复用主对话 Base URL 与 API Key</span>
                </label>

                {!emb.reuseMainCredentials && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        向量专用 Base URL
                      </label>
                      <input
                        type="url"
                        value={emb.baseUrl}
                        onChange={(e) => updateEmb({ baseUrl: e.target.value })}
                        placeholder="https://api.siliconflow.cn/v1"
                        className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        向量专用 API Key
                      </label>
                      <div className="relative">
                        <input
                          type={showEmbKey ? 'text' : 'password'}
                          value={emb.apiKey}
                          onChange={(e) => updateEmb({ apiKey: e.target.value })}
                          placeholder="仅保存在本地 localStorage"
                          className="w-full rounded-xl pl-3 pr-9 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEmbKey((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)]"
                          aria-label={showEmbKey ? '隐藏向量密钥' : '显示向量密钥'}
                        >
                          {showEmbKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Embedding Model */}
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    向量模型名称
                  </label>
                  <input
                    type="text"
                    value={emb.model}
                    onChange={(e) => updateEmb({ model: e.target.value })}
                    placeholder="如 BAAI/bge-m3 / text-embedding-3-small / text-embedding-004"
                    className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {activeEmbPreset.models.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateEmb({ model: m })}
                        className={`px-2 py-0.5 rounded-lg text-[10px] border ${
                          emb.model === m
                            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Test Embedding Connection */}
                <div>
                  <button
                    type="button"
                    disabled={testingEmb}
                    onClick={handleTestEmbedding}
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] text-[var(--accent-gold)] font-medium text-xs hover:bg-[var(--accent-gold-soft)] disabled:opacity-50 transition"
                  >
                    {testingEmb ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        正在测试向量接口…
                      </>
                    ) : (
                      <>
                        <Database className="w-3.5 h-3.5" />
                        测试向量接口
                      </>
                    )}
                  </button>

                  {embTestResult && (
                    <div
                      ref={embResultRef}
                      role="status"
                      aria-live="polite"
                      data-testid="embedding-test-result"
                      className={`mt-2 flex items-start gap-2 rounded-xl px-3 py-2 text-xs border ${
                        embTestResult.ok
                          ? 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/40 text-[var(--accent-jade)]'
                          : 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)]/40 text-[var(--accent-seal)]'
                      }`}
                    >
                      {embTestResult.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span className="break-all">{embTestResult.message}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="safe-bottom px-4 pt-3 pb-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] flex gap-2.5 font-sans-ui">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] text-sm font-medium"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="flex-1 py-2.5 rounded-xl bg-[var(--accent-gold)] text-[#14100b] text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Sparkles className="w-4 h-4" />
            保存配置
          </button>
        </div>
      </div>
    </div>
  );
};
