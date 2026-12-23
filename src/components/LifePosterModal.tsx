import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, Loader2, ScrollText, Share2, X } from 'lucide-react';
import {
  buildPosterFilename,
  renderLifePoster,
  type LifePosterInput,
  type PosterTheme,
  type RenderedLifePoster,
} from '../services/lifePoster';
import { registerBackHandler } from '../services/nativeBridge';
import type { ThemeMode } from '../types/game';

interface Props {
  open: boolean;
  input: LifePosterInput | null;
  defaultTheme: ThemeMode;
  onClose: () => void;
}

export const LifePosterModal: React.FC<Props> = ({ open, input, defaultTheme, onClose }) => {
  const [posterTheme, setPosterTheme] = useState<PosterTheme>(
    defaultTheme === 'paper' ? 'paper' : 'ink'
  );
  const [rendered, setRendered] = useState<RenderedLifePoster | null>(null);
  const [rendering, setRendering] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (open) {
      setPosterTheme(defaultTheme === 'paper' ? 'paper' : 'ink');
      setSavedNotice(false);
      setErrorMsg(null);
    }
  }, [open, defaultTheme]);

  useEffect(() => {
    if (!open) return;
    const unregisterBack = registerBackHandler(() => {
      onClose();
      return true;
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregisterBack();
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !input) return;
    let cancelled = false;
    setRendering(true);
    setErrorMsg(null);
    renderLifePoster(input, posterTheme)
      .then((res) => {
        if (!cancelled) {
          setRendered(res);
          setRendering(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : '画卷绘制失败，请重试');
          setRendering(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, input, posterTheme]);

  const filename = useMemo(() => {
    if (!input) return '凡人百世书_往生画卷.png';
    return buildPosterFilename(input.lifeNumber, input.name);
  }, [input]);

  const canNativeShareFile = useMemo(() => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
    if (typeof File === 'undefined') return false;
    if (typeof navigator.canShare === 'function') {
      try {
        const probe = new File([new Uint8Array([0])], 'probe.png', { type: 'image/png' });
        return navigator.canShare({ files: [probe] });
      } catch {
        return false;
      }
    }
    return true;
  }, []);

  if (!open || !input) return null;

  const handleDownload = () => {
    if (!rendered) return;
    try {
      const url = URL.createObjectURL(rendered.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2600);
    } catch {
      const a = document.createElement('a');
      a.href = rendered.dataUrl;
      a.download = filename;
      a.click();
    }
  };

  const handleShare = async () => {
    if (!rendered || !canNativeShareFile || sharing) return;
    setSharing(true);
    try {
      const file = new File([rendered.blob], filename, { type: 'image/png' });
      await navigator.share({
        files: [file],
        title: '《凡人百世书》第 ' + input.lifeNumber + ' 世 · ' + input.name,
        text: '第 ' + input.lifeNumber + ' 世「' + input.name + '」终局境界：' + input.finalRealm + '（评定：' + input.rating + '）',
      });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setErrorMsg('当前设备暂不支持直接分享文件，请点击左侧保存或长按图片保存。');
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/70 modal-backdrop-blur flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="一世一画卷海报预览"
      data-testid="life-poster-modal"
    >
      {/* Top Bar */}
      <div className="safe-top glass-bar px-3.5 pt-2 pb-2.5 border-b border-[var(--glass-border)] flex items-center justify-between gap-2 font-sans-ui">
        <div className="flex items-center gap-1.5 min-w-0">
          <ScrollText className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
          <span className="text-sm font-bold text-[var(--text-primary)] truncate">
            第 {input.lifeNumber} 世 · 往生画卷
          </span>
        </div>

        {/* Theme Switcher */}
        <div className="flex items-center gap-1 p-0.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] shrink-0">
          <button
            type="button"
            data-testid="poster-theme-paper"
            onClick={() => setPosterTheme('paper')}
            className={
              'px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ' +
              (posterTheme === 'paper'
                ? 'bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')
            }
          >
            宣纸卷
          </button>
          <button
            type="button"
            data-testid="poster-theme-ink"
            onClick={() => setPosterTheme('ink')}
            className={
              'px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ' +
              (posterTheme === 'ink'
                ? 'bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]')
            }
          >
            玄墨卷
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
          aria-label="关闭画卷预览"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Poster Preview Area */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 flex flex-col items-center justify-start">
        <div className="w-full max-w-[340px] sm:max-w-[380px] flex flex-col items-center gap-2.5">
          {rendering && !rendered && (
            <div className="w-full aspect-[9/16] rounded-2xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)]/80 flex flex-col items-center justify-center gap-2 text-[var(--text-secondary)] font-sans-ui text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-gold)]" />
              <span>正在研墨装裱高清画卷…</span>
            </div>
          )}

          {errorMsg && (
            <div className="w-full px-3 py-2 rounded-xl border border-red-500/40 bg-red-500/10 text-red-300 text-xs font-sans-ui text-center">
              {errorMsg}
            </div>
          )}

          {rendered && (
            <div className="relative w-full rounded-2xl overflow-hidden shadow-2xl border border-[var(--accent-gold-border)] bg-black/20">
              <img
                src={rendered.dataUrl}
                alt={'第 ' + input.lifeNumber + ' 世「' + input.name + '」往生画卷'}
                data-testid="life-poster-image"
                className={
                  'w-full h-auto block select-auto transition-opacity duration-200 ' +
                  (rendering ? 'opacity-60' : 'opacity-100')
                }
              />
              {rendering && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                  <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-gold)]" />
                </div>
              )}
            </div>
          )}

          <p className="text-[11px] text-[var(--text-muted)] font-sans-ui text-center">
            手机端也可直接长按图片保存到相册
          </p>
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="glass-bar-bottom px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[var(--glass-border)] font-sans-ui">
        <div className="max-w-md mx-auto flex items-center gap-2.5">
          <button
            type="button"
            data-testid="poster-download-btn"
            disabled={!rendered || rendering}
            onClick={handleDownload}
            className="flex-1 py-2.5 px-3.5 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 active:scale-[0.99] transition whitespace-nowrap"
          >
            {savedNotice ? <Check className="w-4 h-4 shrink-0" /> : <Download className="w-4 h-4 shrink-0" />}
            <span>{savedNotice ? '已触发下载' : '保存高清海报 (.png)'}</span>
          </button>

          {canNativeShareFile && (
            <button
              type="button"
              data-testid="poster-share-btn"
              disabled={!rendered || rendering || sharing}
              onClick={handleShare}
              className="shrink-0 py-2.5 px-4 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 active:scale-[0.99] transition whitespace-nowrap"
            >
              {sharing ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Share2 className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />}
              <span>分享画卷</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
