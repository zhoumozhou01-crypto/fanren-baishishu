import { createPortal } from 'react-dom';
import React, { useEffect, useState } from 'react';
import { Image as ImageIcon, Loader2, Palette, Settings, Sparkles, X } from 'lucide-react';
import {
  generatePortraitImage,
  resolveImageGenConfig,
  type GeneratedPortraitResult,
} from '../services/imageGenClient';
import type { ApiConfig } from '../types/game';

/** 未生成立绘时的雅致古风剪影占位 */
export const AncientSilhouette: React.FC<{ gender?: string; className?: string }> = ({
  gender = '',
  className = '',
}) => {
  const isFemale = gender.includes('女');
  return (
    <div
      className={`relative flex flex-col items-center justify-center bg-gradient-to-b from-[var(--bg-surface-2)] to-[var(--bg-page)] text-[var(--accent-gold)]/45 select-none overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 96 120" className="w-3/4 h-3/4 opacity-80" fill="none">
        <circle cx="48" cy="36" r="15" fill="currentColor" opacity="0.55" />
        {isFemale ? (
          <path
            d="M33 34C32 22 40 16 48 16C56 16 64 22 63 34C66 44 65 56 60 62H36C31 56 30 44 33 34Z"
            fill="currentColor"
            opacity="0.35"
          />
        ) : (
          <path
            d="M42 18C42 14 54 14 54 18V22H42V18Z"
            fill="currentColor"
            opacity="0.65"
          />
        )}
        <path
          d="M20 112C22 82 32 66 48 66C64 66 74 82 76 112H20Z"
          fill="currentColor"
          opacity="0.48"
        />
        <path
          d="M34 72L48 88L62 72"
          stroke="var(--accent-gold)"
          strokeWidth="1.5"
          opacity="0.45"
        />
      </svg>
      <span className="absolute bottom-1.5 text-[9px] font-sans-ui text-[var(--text-muted)] tracking-widest">
        尚未绘像
      </span>
    </div>
  );
};

interface PromptModalProps {
  open: boolean;
  title: string;
  initialPrompt: string;
  apiConfig: ApiConfig;
  onClose: () => void;
  onOpenSettings: () => void;
  onGenerated: (result: GeneratedPortraitResult) => Promise<void> | void;
}

export const PortraitPromptModal: React.FC<PromptModalProps> = ({
  open,
  title,
  initialPrompt,
  apiConfig,
  onClose,
  onOpenSettings,
  onGenerated,
}) => {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPrompt(initialPrompt);
      setError(null);
      setGenerating(false);
    }
  }, [open, initialPrompt]);

  if (!open) return null;

  const resolved = resolveImageGenConfig(apiConfig);

  const handleGenerate = async () => {
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await generatePortraitImage(apiConfig, prompt.trim());
      await onGenerated(res);
      onClose();
    } catch (err) {
      setError((err as Error)?.message || '立绘生成失败，请检查生图配置。');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/70 modal-backdrop-blur p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        if (!generating) onClose();
      }}
    >
      <div
        className="glass-sheet modal-pop-in w-full max-w-md rounded-t-3xl rounded-b-none sm:rounded-3xl border border-[var(--accent-gold-border)] overflow-hidden font-sans-ui"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[var(--accent-gold)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">{title}</h3>
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
            aria-label="关闭立绘弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!resolved.hasKey ? (
          <div data-testid="image-gen-unconfigured-guide" className="p-5 space-y-4 text-center">
            <div className="mx-auto w-11 h-11 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] flex items-center justify-center text-[var(--accent-gold)]">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h4 className="text-sm font-bold text-[var(--text-primary)]">尚未配置立绘生图 API</h4>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                立绘为按需点画，不会在剧情推演时自动扣费。请先在「模型设置」中配置生图密钥（支持直接复用硅基流动主对话或向量接口 Key）。
              </p>
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]"
              >
                暂不绘制
              </button>
              <button
                type="button"
                data-testid="goto-image-gen-settings-btn"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Settings className="w-3.5 h-3.5" />
                前往模型设置 → 立绘生图配置
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>
                模型：<strong className="text-[var(--text-secondary)]">{resolved.model}</strong>
              </span>
              <span>尺寸：{resolved.size}</span>
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">
                立绘描述词（已按角色档案自动拼好，可自由微调）
              </label>
              <textarea
                data-testid="portrait-prompt-textarea"
                rows={4}
                value={prompt}
                disabled={generating}
                onChange={(e) => setPrompt(e.target.value)}
                className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] leading-relaxed focus:outline-none focus:border-[var(--accent-gold)]"
              />
            </div>

            {error && (
              <div className="rounded-xl px-3 py-2 bg-[var(--accent-seal-soft)] border border-[var(--accent-seal)]/40 text-xs text-[var(--accent-seal)] break-words">
                {error}
              </div>
            )}

            <div className="flex gap-2.5 pt-1 safe-bottom">
              <button
                type="button"
                disabled={generating}
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] disabled:opacity-40"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="start-generate-portrait-btn"
                disabled={generating || !prompt.trim()}
                onClick={handleGenerate}
                className="flex-1 py-2.5 px-3 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    丹青绘制中…
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    开始绘制
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const PortraitLightbox: React.FC<{
  src: string | null;
  title: string;
  onClose: () => void;
}> = ({ src, title, onClose }) => {
  if (!src || typeof document === 'undefined') return null;
  // 通过 Portal 挂到 body：彻底脱离抽屉遮罩的 React 事件冒泡链，关闭灯箱绝不误关侧边栏
  return createPortal(
    <div
      data-testid="portrait-lightbox"
      className="fixed inset-0 z-[80] flex flex-col items-center justify-center bg-black/85 modal-backdrop-blur p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="relative max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-2 px-1 font-sans-ui">
          <span className="text-sm font-bold text-white/95 truncate">{title}</span>
          <button
            type="button"
            data-testid="portrait-lightbox-close"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="p-1.5 rounded-lg bg-white/10 text-white hover:bg-white/20"
            aria-label="关闭大图预览"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <img
          src={src}
          alt={title}
          className="w-full max-h-[75dvh] object-contain rounded-2xl border border-[var(--accent-gold-border)] shadow-2xl bg-[var(--bg-surface)]"
        />
      </div>
    </div>,
    document.body
  );
};
