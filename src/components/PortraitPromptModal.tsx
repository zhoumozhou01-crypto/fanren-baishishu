import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Loader2, Palette, Settings, Sparkles, X } from 'lucide-react';
import {
  generatePortraitImage,
  isTagStyleImageModel,
  resolveImageGenConfig,
  type GeneratedPortraitResult,
} from '../services/imageGenClient';
import { containsChinese } from '../services/npcBook';
import { requestAuxJsonCompletion, resolveAuxModelConfig } from '../services/llmClient';
import type { ApiConfig } from '../types/game';


const AUTO_TAG_HINT = '正在按剧情相貌生成精准英文 Tag…';
const ANIME_STYLE_HEAD = ['anime style', 'official art', '2d', 'anime coloring', 'cel shading', 'clean lineart'];

/** 「AI转英文Tag」转换提示词：画风词必须在最前，并忠实还原年龄、体型、脸部、衣着、器物、神态与身份背景 */
const TAG_TRANSLATE_SYSTEM_PROMPT =
  'You translate Chinese character descriptions into NovelAI / Danbooru style English tags for an image model. ' +
  'Output JSON only: {"tags":"tag1, tag2, tag3"}. Use only lowercase English tags separated by commas. ' +
  'Never output any Chinese characters, names in Chinese, or explanations. Keep it a single character portrait. ' +
  'The very first tags MUST be these pure Japanese anime style tags, in this exact order, before gender, solo, clothing, or anything else: anime style, official art, 2d, anime coloring, cel shading, clean lineart. ' +
  'Be 100% faithful to the character as written: real age, body type, facial features (for example pockmarked face, scar, high cheekbones, short beard / goatee / stubble, wrinkles, weathered face), clothing details and how worn they are (for example open chest, worn grey-brown robe), held objects (for example iron ruler), personality and expression (for example arrogant sneer, suspicious wary eyes, gloomy expression), and a background that fits the character identity and scene (for example a dock, an old alley, or a medicine shop). ' +
  'Do not beautify the character. Do not turn a rough, older, scarred, bearded, or shabby person into a pretty young anime boy. Do not default every portrait to a blue sky, white clouds, and a pure handsome youth. ' +
  'NovelAI tends to ignore unusual identifying traits, so emphasize the most important ones with NovelAI double curly braces, using at most 2 to 3 weighted groups in total, for example: a missing arm with an empty sleeve {{missing arm, empty sleeve}}, a pockmarked face {{pockmarked face, rough skin}}, a scar {{facial scar}}, a beard {{short beard, stubble}}, a rugged weathered man {{rugged mature man, weathered face}}, a gaunt face with high cheekbones {{gaunt face, high cheekbones}}, a fierce or gloomy expression {{fierce scowl}}. Keep the braces exactly as written. Only weight traits that the character information actually supports. ' +
  'Never output young man, cute, handsome youth, pretty boy, bishounen, or similar pretty-boy words for a middle-aged, rugged, sinister, or weathered man. ' +

  'Never output ink wash, ink painting, traditional Chinese painting, traditional ancient chinese, xianxia, hanfu, cultivator, spiritual qi, immortal aura, or any other ink-wash or classical painting style words.';

/** 从辅助模型返回里取出 Tag 文本 */
function pickTags(raw: unknown): string {
  if (!raw) return '';
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw.filter((t) => typeof t === 'string').join(', ');
  if (typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    for (const k of ['tags', 'prompt', 'english_tags', 'result']) {
      const v = o[k];
      if (typeof v === 'string' && v.trim()) return v;
      if (Array.isArray(v)) return v.filter((t) => typeof t === 'string').join(', ');
    }
  }
  return '';
}

/** 按逗号切分 Tag，但 {{...}} / {...} 加权组内部的逗号不切开，保证权重花括号成对保留 */
function splitTagsOutsideBraces(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '{') depth += 1;
    else if (ch === '}' && depth > 0) depth -= 1;
    if ((ch === ',' || ch === '，' || ch === '\n' || ch === '\r') && depth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

function cleanEnglishTags(text: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  // 全角花括号先换成半角，否则会被当成中文标点而整段丢掉；{ } 权重花括号本身不清洗
  const normalized = text.replace(/｛/g, '{').replace(/｝/g, '}');
  for (const raw of splitTagsOutsideBraces(normalized)) {
    const t = raw.trim().replace(/^[\"'\s]+|[\"'\s.]+$/g, '');
    if (!t || containsChinese(t)) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.join(', ');
}

/** 把纯日系动漫画风词固定放到最开头，模型没写或写在后面时也补齐 */
function putAnimeStyleFirst(tags: string): string {
  const head = new Set(ANIME_STYLE_HEAD.map((t) => t.toLowerCase()));
  const rest = tags
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t && !head.has(t.toLowerCase()));
  return [...ANIME_STYLE_HEAD, ...rest].join(', ');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
  /** 角色的中文外貌 / 身份 / 随身物资料，供「AI 转英文 Tag」翻译使用 */
  tagSourceText?: string;
  apiConfig: ApiConfig;
  onClose: () => void;
  onOpenSettings: () => void;
  onGenerated: (result: GeneratedPortraitResult) => Promise<void> | void;
}

export const PortraitPromptModal: React.FC<PromptModalProps> = ({
  open,
  title,
  initialPrompt,
  tagSourceText,
  apiConfig,
  onClose,
  onOpenSettings,
  onGenerated,
}) => {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [tagHint, setTagHint] = useState<string | null>(null);

  const userEditedRef = useRef(false);
  const generatingRef = useRef(false);
  const autoSeqRef = useRef(0);
  const autoAbortRef = useRef<AbortController | null>(null);
  const latestRef = useRef({ apiConfig, tagSourceText, initialPrompt });
  latestRef.current = { apiConfig, tagSourceText, initialPrompt };

  // 弹窗一打开就同步判断是否会自动转英文 Tag，避免首帧按钮可点、发出旧描述词
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      const resolvedNow = resolveImageGenConfig(apiConfig);
      const willAuto =
        resolvedNow.hasKey &&
        isTagStyleImageModel(resolvedNow.model) &&
        Boolean(resolveAuxModelConfig(apiConfig));
      userEditedRef.current = false;
      setTranslating(willAuto);
    } else {
      setTranslating(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    userEditedRef.current = false;
    generatingRef.current = false;
    setPrompt(initialPrompt);
    setError(null);
    setGenerating(false);
    setTranslating(false);
    setTagHint(null);

    const latest = latestRef.current;
    const resolvedNow = resolveImageGenConfig(latest.apiConfig);
    const canAuto =
      resolvedNow.hasKey &&
      isTagStyleImageModel(resolvedNow.model) &&
      Boolean(resolveAuxModelConfig(latest.apiConfig));
    if (!canAuto) return;

    const seq = ++autoSeqRef.current;
    const ctrl = new AbortController();
    autoAbortRef.current = ctrl;
    const started = Date.now();
    setTranslating(true);
    setTagHint(AUTO_TAG_HINT);

    void (async () => {
      let tags = '';
      try {
        const raw = await requestAuxJsonCompletion<unknown>({
          apiConfig: latest.apiConfig,
          systemPrompt: TAG_TRANSLATE_SYSTEM_PROMPT,
          userPrompt:
            'Character information (Chinese):\n' +
            (latest.tagSourceText || '').trim() +
            '\n\nCurrent prompt box:\n' +
            (latest.initialPrompt || '').trim() +
            '\n\nReturn clean English Danbooru tags only. Put the anime style tags at the very beginning.',
          maxTokens: 500,
          temperature: 0.2,
          timeoutMs: 12000,
          signal: ctrl.signal,
        });
        tags = cleanEnglishTags(pickTags(raw));
      } catch {
        tags = '';
      }
      if (seq !== autoSeqRef.current || ctrl.signal.aborted) return;
      const ok = Boolean(tags) && tags.split(',').length >= 3;
      if (ok) {
        const wait = 1000 - (Date.now() - started);
        if (wait > 0) await sleep(wait);
        if (seq !== autoSeqRef.current || ctrl.signal.aborted) return;
      }
      setTranslating(false);
      if (userEditedRef.current || generatingRef.current) {
        setTagHint((hint) => (hint === AUTO_TAG_HINT ? null : hint));
        return;
      }
      if (ok) {
        setPrompt(putAnimeStyleFirst(tags));
        setTagHint('已按剧情相貌换成精准英文 Tag，可继续微调。');
      } else {
        // 超时或失败：静默保留本地英文 Tag，不打扰绘制
        setTagHint(null);
      }
    })();

    return () => {
      ctrl.abort();
      autoSeqRef.current += 1;
      if (autoAbortRef.current === ctrl) autoAbortRef.current = null;
    };
  }, [open, initialPrompt]);

  if (!open) return null;

  const resolved = resolveImageGenConfig(apiConfig);

  const tagModel = isTagStyleImageModel(resolved.model);

  const handleTranslateTags = async () => {
    if (translating || generating) return;
    autoAbortRef.current?.abort();
    autoSeqRef.current += 1;
    setTranslating(true);
    setTagHint(null);
    const fallback = containsChinese(prompt) ? initialPrompt : prompt;
    try {
      const raw = await requestAuxJsonCompletion<unknown>({
        apiConfig,
        systemPrompt: TAG_TRANSLATE_SYSTEM_PROMPT,
        userPrompt:
          'Character information (Chinese):\n' +
          (tagSourceText || '').trim() +
          '\n\nCurrent prompt box:\n' +
          prompt.trim() +
          '\n\nReturn clean English Danbooru tags only. Put the anime style tags at the very beginning.',
        maxTokens: 500,
        temperature: 0.2,
        timeoutMs: 12000,
      });
      const tags = cleanEnglishTags(pickTags(raw));
      if (tags && tags.split(',').length >= 3) {
        setPrompt(putAnimeStyleFirst(tags));
        setTagHint('已转成英文 Tag，可继续微调。');
      } else {
        setPrompt(fallback);
        setTagHint('转换没有成功，已保留本地英文 Tag。');
      }
    } catch {
      setPrompt(fallback);
      setTagHint('转换没有成功，已保留本地英文 Tag。');
    } finally {
      setTranslating(false);
    }
  };

  const handleGenerate = async () => {
    // 自动提取相貌尚未结束时不绘制，避免发出翻译前的旧描述词
    if (!prompt.trim() || generating || translating) return;
    generatingRef.current = true;
    setGenerating(true);
    setError(null);
    try {
      const res = await generatePortraitImage(apiConfig, prompt.trim());
      await onGenerated(res);
      onClose();
    } catch (err) {
      setError((err as Error)?.message || '立绘生成失败，请检查生图配置。');
    } finally {
      generatingRef.current = false;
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
              <div className="flex items-center justify-between gap-2 mb-1 min-w-0">
                <label className="block text-xs text-[var(--text-secondary)] min-w-0 leading-snug">
                  立绘描述词（已按角色档案自动拼好，可自由微调）
                </label>
                {tagModel && (
                  <button
                    type="button"
                    data-testid="portrait-ai-tag-btn"
                    disabled={translating || generating}
                    onClick={handleTranslateTags}
                    className="shrink-0 px-2 py-0.5 rounded-full text-[10px] border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] disabled:opacity-50 flex items-center gap-1"
                  >
                    {translating ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                    ✨ AI转英文Tag
                  </button>
                )}
              </div>
              {tagHint === AUTO_TAG_HINT && (
                <div data-testid="portrait-ai-tag-auto-hint" className="mb-1 text-[11px] text-[var(--accent-gold)] leading-relaxed">
                  {AUTO_TAG_HINT}
                </div>
              )}
              <textarea
                data-testid="portrait-prompt-textarea"
                rows={4}
                value={prompt}
                disabled={generating}
                onChange={(e) => {
                  userEditedRef.current = true;
                  setPrompt(e.target.value);
                  if (tagHint === AUTO_TAG_HINT) setTagHint(null);
                }}
                className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] leading-relaxed focus:outline-none focus:border-[var(--accent-gold)]"
              />
            </div>

            {tagHint && tagHint !== AUTO_TAG_HINT && (
              <div data-testid="portrait-ai-tag-hint" className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {tagHint}
              </div>
            )}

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
                disabled={generating || translating || !prompt.trim()}
                onClick={handleGenerate}
                className="flex-1 py-2.5 px-3 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    丹青绘制中…
                  </>
                ) : translating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    正在提取相貌…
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
