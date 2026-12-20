import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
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
import type { ApiConfig, ApiProtocol } from '../types/game';

interface Props {
  open: boolean;
  config: ApiConfig;
  onClose: () => void;
  onSave: (next: ApiConfig) => void;
}

export const ApiSettingsModal: React.FC<Props> = ({ open, config, onClose, onSave }) => {
  const [draft, setDraft] = useState<ApiConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(config);
    setTestResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!testResult) return;
    const id = window.setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 30);
    return () => window.clearTimeout(id);
  }, [testResult]);

  if (!open) return null;

  const activePreset = API_PRESETS.find((p) => p.id === draft.presetId) ?? API_PRESETS[0];

  const handleSelectPreset = (presetId: string) => {
    const p = API_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setDraft((prev) => ({
      ...prev,
      presetId: p.id,
      protocol: p.protocol,
      baseUrl: p.baseUrl,
      model: p.models[0] || prev.model,
    }));
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testApiConnection(draft);
    setTestResult(res);
    setTesting(false);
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="模型与 API 配置中心"
    >
      <div className="scroll-card w-full max-w-lg max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl overflow-hidden border-[var(--accent-gold-border)]">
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
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 font-sans-ui text-sm">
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
              <span>0.85 推荐文风</span>
              <span>1.4 瑰丽奇诡</span>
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
