import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  Palette,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { API_PRESETS, testApiConnection, isAiFateJudgeEnabled, isCrossLifeEvolutionEnabled, resolveAuxModelConfig } from '../services/llmClient';
import {
  AMBIENT_OPTIONS,
  audioEngine,
  DEFAULT_AUDIO_CONFIG,
} from '../services/audioEngine';
import { Capacitor } from '@capacitor/core';
import { haptics } from '../services/haptics';
import {
  applyReadyOtaUpdate,
  checkForOtaUpdate,
  getOtaState,
  subscribeOtaState,
  type OtaState,
} from '../services/otaUpdater';
import {
  DEFAULT_EMBEDDING_CONFIG,
  EMBEDDING_PRESETS,
  resolveEmbeddingCredentials,
  testEmbeddingConnection,
} from '../services/memoryRag';
import {
  DEFAULT_IMAGE_GEN_CONFIG,
  DEFAULT_TAG_STYLE_PROMPT,
  IMAGE_GEN_MODEL_PRESETS,
  isTagStyleImageModel,
  stylePromptForImageModel,
  resolveImageGenConfig,
  testImageGenConnection,
} from '../services/imageGenClient';
import {
  FetchedModelsPanel,
  FetchModelsButton,
  useModelFetcher,
} from './ModelPickerControl';
import {
  clearCurrentChatKey,
  migrateChatProfiles,
  migrateEmbeddingProfiles,
  migrateImageGenProfiles,
  switchChatPreset,
  markChatTemperatureCustomized,
  applyDeepSeekTemperatureDefault,
  switchEmbeddingPreset,
  switchImageGenOption,
} from '../services/presetProfiles';
import type {
  AmbientSoundMode,
  ApiConfig,
  ApiProtocol,
  AudioConfig,
  EmbeddingConfig,
  EmbeddingProtocol,
  ImageGenConfig,
  ImageGenKeySource,
  ImageGenProtocol,
  ImageGenSize,
  StoryLength,
  ThinkingMode,
  WorldbookMode,
} from '../types/game';

interface Props {
  open: boolean;
  initialSection?: 'imageGen' | null;
  config: ApiConfig;
  onClose: () => void;
  onSave: (next: ApiConfig) => void;
}

function hydrateConfig(config: ApiConfig): ApiConfig {
  const rawAudio = config.audio;
  const hydrated: ApiConfig = {
    narrativePerson:
      config.narrativePerson === 'third' || config.narrativePerson === 'first'
        ? config.narrativePerson
        : 'second',
    ...config,
    writingStyle:
      config.writingStyle === 'free' || config.writingStyle === 'classical'
        ? config.writingStyle
        : 'plain',
    storyLength: config.storyLength === 'brief' || config.storyLength === 'short' || config.storyLength === 'long' ? config.storyLength : 'medium',
    disableStreaming: Boolean(config.disableStreaming),
    thinkingMode:
      config.thinkingMode === 'off' || config.thinkingMode === 'low' || config.thinkingMode === 'high'
        ? config.thinkingMode
        : 'default',
    bodyFont: config.bodyFont === 'sans' ? 'sans' : 'serif',
    storyFontSize:
      config.storyFontSize === 'sm' || config.storyFontSize === 'lg' || config.storyFontSize === 'xl'
        ? config.storyFontSize
        : 'md',
    worldbookMode:
      config.worldbookMode === 'full' || config.worldbookMode === 'modular' ? config.worldbookMode : 'compact',
    crossLifeAiEvolution: config.crossLifeAiEvolution !== false,
    fateDiceEnabled: config.fateDiceEnabled !== false,
    embedding: {
      ...DEFAULT_EMBEDDING_CONFIG,
      ...(config.embedding ?? {}),
    },
    imageGen: {
      ...DEFAULT_IMAGE_GEN_CONFIG,
      ...(config.imageGen ?? {}),
    },
    audio: {
      sfxEnabled: Boolean(rawAudio?.sfxEnabled),
      hapticsEnabled: rawAudio?.hapticsEnabled !== false,
      ambient:
        rawAudio?.ambient === 'rain' || rawAudio?.ambient === 'wind' || rawAudio?.ambient === 'furnace'
          ? rawAudio.ambient
          : 'off',
      volume:
        typeof rawAudio?.volume === 'number' && Number.isFinite(rawAudio.volume)
          ? Math.max(0, Math.min(100, Math.round(rawAudio.volume)))
          : DEFAULT_AUDIO_CONFIG.volume,
    },
  };
  // 确保每个预设的独立档案存在，且当前预设的档案与当前表单一致
  const migrated = migrateChatProfiles(hydrated);
  return {
    ...migrated,
    embedding: migrateEmbeddingProfiles(migrated.embedding),
    imageGen: (() => {
      const img = migrateImageGenProfiles(migrated.imageGen ?? { ...DEFAULT_IMAGE_GEN_CONFIG });
      // 已保存为 NovelAI / FLUX 且画风仍是旧默认中文前缀：打开设置时直接显示英文默认画风 Tag
      return { ...img, stylePrompt: stylePromptForImageModel(img.model, img.stylePrompt) };
    })(),
  };
}

export const ApiSettingsModal: React.FC<Props> = ({ open, initialSection = null, config, onClose, onSave }) => {
  const [draft, setDraft] = useState<ApiConfig>(() => hydrateConfig(config));
  const [showKey, setShowKey] = useState(false);
  const [showEmbKey, setShowEmbKey] = useState(false);
  const [showImgKey, setShowImgKey] = useState(false);
  const [activeTab, setActiveTab] = useState<'chat' | 'embedding' | 'imageGen' | 'reading'>(() =>
    initialSection === 'imageGen' ? 'imageGen' : 'chat'
  );
  const [testing, setTesting] = useState(false);
  const [testingEmb, setTestingEmb] = useState(false);
  const [testingImg, setTestingImg] = useState(false);
  const [otaState, setOtaState] = useState<OtaState>(() => getOtaState());
  const isNativeApp = Capacitor.isNativePlatform();

  useEffect(() => {
    if (!isNativeApp) return;
    return subscribeOtaState(setOtaState);
  }, [isNativeApp]);

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const embResultRef = useRef<HTMLDivElement | null>(null);
  const imgResultRef = useRef<HTMLDivElement | null>(null);

  const [imgTestResult, setImgTestResult] = useState<{
    ok: boolean;
    durationMs?: number;
    message: string;
    previewUrl?: string;
  } | null>(null);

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

  const chatModelFetcher = useModelFetcher('chat');
  const embModelFetcher = useModelFetcher('embedding');
  const imgModelFetcher = useModelFetcher('image');
  const auxModelFetcher = useModelFetcher('chat');
  const [auxTesting, setAuxTesting] = useState(false);
  const [auxTestResult, setAuxTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    const hydrated = hydrateConfig(config);
    setDraft(hydrated);
    setTestResult(null);
    setEmbTestResult(null);
    setImgTestResult(null);
    chatModelFetcher.reset();
    embModelFetcher.reset();
    imgModelFetcher.reset();
    setActiveTab(initialSection === 'imageGen' ? 'imageGen' : 'chat');
    scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSection]);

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
    // 离开前存入旧预设档案；目标预设有档案则原样恢复，否则用默认值且 Key 置空
    setDraft((prev) => switchChatPreset(prev, p.id));
    setTestResult(null);
    chatModelFetcher.reset();
  };

  const handleSelectEmbPreset = (presetId: string) => {
    const p = EMBEDDING_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setDraft((prev) => ({ ...prev, embedding: switchEmbeddingPreset(prev.embedding, p.id) }));
    setEmbTestResult(null);
    embModelFetcher.reset();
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

  const imgCfg: ImageGenConfig = {
    ...DEFAULT_IMAGE_GEN_CONFIG,
    ...(draft.imageGen ?? {}),
  };

  const handleSwitchImageGen = (patch: { protocol?: ImageGenProtocol; keySource?: ImageGenKeySource }) => {
    setDraft((prev) => {
      const switched = switchImageGenOption(
        { ...DEFAULT_IMAGE_GEN_CONFIG, ...(prev.imageGen ?? {}) },
        patch
      );
      // 切换后恢复出的档案若是英文 Tag 模型 + 旧默认中文前缀，同样换成英文
      return {
        ...prev,
        imageGen: { ...switched, stylePrompt: stylePromptForImageModel(switched.model, switched.stylePrompt) },
      };
    });
  };

  const updateImageGen = (patch: Partial<ImageGenConfig>) => {
    setDraft((prev) => {
      const merged: ImageGenConfig = {
        ...DEFAULT_IMAGE_GEN_CONFIG,
        ...(prev.imageGen ?? {}),
        ...patch,
      };
      // 切到 nai / novelai / flux：旧默认中文画风前缀自动换成英文默认画风 Tag
      if (patch.model !== undefined) {
        merged.stylePrompt = stylePromptForImageModel(merged.model, merged.stylePrompt);
      }
      return { ...prev, imageGen: merged };
    });
  };

  const handleTestImageGen = async () => {
    setTestingImg(true);
    setImgTestResult(null);
    const res = await testImageGenConnection(draft);
    setImgTestResult(res);
    setTestingImg(false);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (scrollBodyRef.current) {
          scrollBodyRef.current.scrollTop = scrollBodyRef.current.scrollHeight;
        }
        imgResultRef.current?.scrollIntoView({ behavior: 'instant', block: 'end' });
      });
    });
  };

  const updateAux = (patch: Partial<NonNullable<ApiConfig['auxModel']>>) => {
    setDraft((prev) => ({
      ...prev,
      auxModel: { keySource: 'chat', ...(prev.auxModel ?? {}), ...patch },
    }));
    setAuxTestResult(null);
  };

  const handleTestAux = async () => {
    setAuxTesting(true);
    setAuxTestResult(null);
    const resolved = resolveAuxModelConfig({
      ...draft,
      auxModel: { keySource: 'custom', ...(draft.auxModel ?? {}) },
    });
    if (!resolved) {
      setAuxTestResult({ ok: false, message: '请先填写独立后台模型的 Base URL、API Key 和模型名称。' });
      setAuxTesting(false);
      return;
    }
    const res = await testApiConnection(resolved);
    setAuxTestResult({ ok: res.ok, message: res.message });
    setAuxTesting(false);
  };

  const handleSave = () => {
    onSave(draft);
    onClose();
  };

  const handleClearKey = () => {
    // 仅清空当前选中预设的 apiKey，其他预设档案里的 Key 不动
    const cleared = clearCurrentChatKey(draft);
    setDraft(cleared);
    setTestResult(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 modal-backdrop-blur p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="模型与 API 配置中心"
    >
      <div className="glass-sheet modal-pop-in w-full max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl rounded-b-none sm:rounded-3xl overflow-hidden border border-[var(--glass-border)]">
        {/* Header + 4-Segment Top Tabs */}
        <div className="glass-bar px-4 pt-2 pb-3 border-b border-[var(--glass-border)] flex flex-col gap-2.5 shrink-0">
          <div className="ios-drag-handle" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sliders className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
              <h2 className="text-base font-bold tracking-wide text-[var(--text-primary)] truncate">
                模型与 API 配置中心
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-white/5 shrink-0"
              aria-label="关闭设置"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="设置分类"
            className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] font-sans-ui"
          >
            {(
              [
                { id: 'chat', label: '对话模型' },
                { id: 'embedding', label: '向量记忆' },
                { id: 'imageGen', label: '立绘生图' },
                { id: 'reading', label: '阅读与音效' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`settings-tab-${tab.id}`}
                  onClick={() => {
                    setActiveTab(tab.id);
                    scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'auto' });
                  }}
                  className={`py-1.5 px-1 rounded-lg text-[11px] font-semibold tracking-tight transition-all whitespace-nowrap truncate ${
                    active
                      ? 'bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div
          ref={scrollBodyRef}
          className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-8 space-y-4 font-sans-ui text-sm"
        >
          {activeTab === 'chat' && (
            <>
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
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="min-w-0 text-xs font-medium text-[var(--text-secondary)] truncate">
                Model 模型名称（可选常用或手填）
              </label>
              <FetchModelsButton
                controller={chatModelFetcher}
                testId="fetch-chat-models-btn"
                onFetch={() => {
                  void chatModelFetcher.fetchModels({
                    protocol: draft.protocol,
                    baseUrl: draft.baseUrl,
                    apiKey: draft.apiKey,
                  });
                }}
              />
            </div>
            <input
              type="text"
              data-testid="chat-model-input"
              value={draft.model}
              onChange={(e) => setDraft((prev) => applyDeepSeekTemperatureDefault(prev, e.target.value))}
              placeholder="例如 grok-3-mini / deepseek-chat / gemini-2.5-flash"
              className="w-full rounded-xl px-3 py-2.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)] text-xs"
            />
            <FetchedModelsPanel
              controller={chatModelFetcher}
              testId="chat-models-panel"
              selectedModel={draft.model}
              onSelect={(m) => setDraft((prev) => applyDeepSeekTemperatureDefault(prev, m))}
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {activePreset.models.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setDraft((prev) => applyDeepSeekTemperatureDefault(prev, m))}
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
                setDraft((prev) => markChatTemperatureCustomized(prev, Number(e.target.value)))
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
              {/deepseek/i.test(draft.model || '')
                ? 'DeepSeek 写剧情推荐 1.25~1.35，过低容易出现八股套词'
                : '推荐 0.65~0.75（过高易出语病或漏字，过低易重复）'}
            </p>
          </div>

          {/* Thinking mode (TTFT speed control) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">
                思考强度（控制首字速度）
              </label>
            </div>
            <div
              role="radiogroup"
              aria-label="思考强度"
              data-testid="thinking-mode-group"
              className="grid grid-cols-2 gap-1.5"
            >
              {(
                [
                  { id: 'default', title: '默认', sub: '不传参，由接口决定' },
                  { id: 'off', title: '极速/少思考', sub: '最快出字，适合日常跑团' },
                  { id: 'low', title: '轻思考', sub: '速度与逻辑均衡' },
                  { id: 'high', title: '深思考', sub: '深度推演，首字较慢' },
                ] as const
              ).map((opt) => {
                const active = (draft.thinkingMode ?? 'default') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`thinking-mode-${opt.id}`}
                    onClick={() => setDraft((prev) => ({ ...prev, thinkingMode: opt.id as ThinkingMode }))}
                    className={`px-2.5 py-2 rounded-xl border text-left transition flex flex-col gap-0.5 ${
                      active
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)]'
                    }`}
                  >
                    <div className="pointer-events-none text-xs font-semibold leading-tight truncate">{opt.title}</div>
                    <div className="pointer-events-none text-[10px] leading-tight opacity-80 truncate">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[10px] text-[var(--text-muted)] leading-relaxed">
              仅对支持思考参数的模型生效（如 Gemini 思考版/推理模型）；若接口不支持将自动忽略并回退。
            </p>
          </div>

          {/* Worldbook loading mode */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">世界书加载模式</label>
            </div>
            <div
              role="radiogroup"
              aria-label="世界书加载模式"
              data-testid="worldbook-mode-group"
              className="grid grid-cols-3 gap-1.5"
            >
              {(
                [
                  { id: 'compact', title: '精简自由', sub: '推荐·省流' },
                  { id: 'modular', title: '按需提速', sub: '原版分块' },
                  { id: 'full', title: '全量静态', sub: '原版1.2万' },
                ] as const
              ).map((opt) => {
                const active = (draft.worldbookMode ?? 'compact') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`worldbook-mode-${opt.id}`}
                    onClick={() => setDraft((prev) => ({ ...prev, worldbookMode: opt.id as WorldbookMode }))}
                    className={`min-w-0 px-2 py-2 rounded-xl border text-left transition flex flex-col gap-0.5 ${
                      active
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)]'
                    }`}
                  >
                    <div className="pointer-events-none text-xs font-semibold leading-tight truncate">{opt.title}</div>
                    <div className="pointer-events-none text-[10px] leading-tight opacity-80 truncate">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
            <p data-testid="worldbook-mode-hint" className="mt-1.5 text-[10px] text-[var(--text-muted)] leading-relaxed">
              {(draft.worldbookMode ?? 'compact') === 'full'
                ? '全量静态：发送完整一字不拆的原版世界书（约 1.2 万字），适合支持自动前缀缓存的官方直连渠道。'
                : (draft.worldbookMode ?? 'compact') === 'modular'
                  ? '按需提速：按当前地域、境界、行动从原版世界书分块挂载，每回合减少无关字数，加快中转站首字响应。'
                  : '精简自由（推荐）：约 3 千字的纯静态精简世界书，中转站可省下大部分世界书额度，官方直连照样命中前缀缓存，并留出更多空白让 AI 自由发挥。'}
              此选项为全局偏好，切换渠道预设不会改变它。
            </p>
          </div>

          {/* Relay non-streaming compatibility mode */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3 py-2.5">
            <label
              data-testid="disable-streaming-toggle"
              className="flex items-start gap-2.5 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={Boolean(draft.disableStreaming)}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, disableStreaming: e.target.checked }))
                }
                className="mt-0.5 w-4 h-4 accent-[var(--accent-gold)] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  关闭流式（中转站兼容模式）
                </div>
                <div className="text-[10px] text-[var(--text-muted)] leading-relaxed mt-0.5">
                  部分中转站不支持流式（stream: true 会报 404）；勾选后主对话直接走非流式请求，避免每次先等待流式失败回退
                </div>
              </div>
            </label>
          </div>

          {/* 天道裁判与跨世演化（后台辅助模型，全局偏好） */}
          <div
            data-testid="aux-model-card"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3 py-2.5 space-y-2.5"
          >
            <div className="text-xs font-semibold text-[var(--accent-gold)]">天道裁判与跨世演化</div>
            <label data-testid="fate-dice-toggle" className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isAiFateJudgeEnabled(draft)}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, enableAiFateJudge: e.target.checked, fateDiceEnabled: e.target.checked }))
                }
                className="mt-0.5 w-4 h-4 accent-[var(--accent-gold)] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">启用 AI 天道暗骰裁判</div>
                <div className="text-[10px] text-[var(--text-muted)] leading-relaxed mt-0.5">
                  有风险的行动先由后台模型判断难度，再由本机随机摇点决定成败（最多等 4.5 秒）；超时、失败或日常行动时直接跳过，不影响剧情。
                </div>
              </div>
            </label>
            <label data-testid="cross-life-evolution-toggle" className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isCrossLifeEvolutionEnabled(draft)}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    enableCrossLifeEvolution: e.target.checked,
                    crossLifeAiEvolution: e.target.checked,
                  }))
                }
                className="mt-0.5 w-4 h-4 accent-[var(--accent-gold)] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">转生时启用 AI 推演沧海桑田</div>
                <div className="text-[10px] text-[var(--text-muted)] leading-relaxed mt-0.5">
                  确认转生时额外推演一次数十载江湖变迁（最多 1 次请求，12 秒超时）；失败或关闭时自动改用本地推演，不影响转生。
                </div>
              </div>
            </label>

            <label data-testid="hidden-director-toggle" className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enableHiddenDirector !== false}
                onChange={(e) => setDraft((prev) => ({ ...prev, enableHiddenDirector: e.target.checked }))}
                className="mt-0.5 w-4 h-4 accent-[var(--accent-gold)] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">启用后台江湖暗线与记忆/前情精炼</div>
                <div className="text-[10px] text-[var(--text-muted)] leading-relaxed mt-0.5">
                  回合结算后在后台推演暗线、整理记忆与前情，不拖慢正文；关闭后跳过这些自动调用，记忆阁里的「AI整理」仍可手动使用。
                </div>
              </div>
            </label>

            <label data-testid="world-calamity-toggle" className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enableWorldCalamity !== false}
                onChange={(e) => setDraft((prev) => ({ ...prev, enableWorldCalamity: e.target.checked }))}
                className="mt-0.5 w-4 h-4 accent-[var(--accent-gold)] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-primary)]">启用九州纪元大劫</div>
                <div className="text-[10px] text-[var(--text-muted)] leading-relaxed mt-0.5">
                  每隔数十年，九州会按岁月自然迎来一场时代级大劫。酝酿时在回合结算后后台推演一次，失败则用本地大劫；关闭后不再酝酿或推进。
                </div>
              </div>
            </label>

            <div>
              <div className="text-[11px] font-medium text-[var(--text-secondary)] mb-1">后台辅助模型来源</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'chat', label: '复用当前对话模型' },
                    { id: 'custom', label: '独立后台快模型（推荐按量）' },
                  ] as { id: 'chat' | 'custom'; label: string }[]
                ).map((item) => {
                  const active = (draft.auxModel?.keySource ?? 'chat') === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={'aux-source-' + item.id}
                      onClick={() => updateAux({ keySource: item.id })}
                      className={
                        'py-2 px-2 rounded-xl text-[11px] font-medium border transition leading-snug ' +
                        (active
                          ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]')
                      }
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-[var(--text-muted)] leading-relaxed mt-1">
                此设置为全局偏好，切换渠道预设不会改变它。
              </p>
            </div>

            {(draft.auxModel?.keySource ?? 'chat') === 'chat' && isAiFateJudgeEnabled(draft) && (
              <p data-testid="aux-chat-billing-hint" className="text-[10px] text-[var(--text-muted)] leading-relaxed">
                若主接口为按次计费，开启暗骰每回合会多计 1 次调用，建议配一个按量快模型（如 deepseek-flash）。
              </p>
            )}

            {draft.auxModel?.keySource === 'custom' && (
              <div className="space-y-2.5 pt-1" data-testid="aux-custom-fields">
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
                      onClick={() => updateAux({ protocol: item.id })}
                      className={
                        'py-2 px-2 rounded-xl text-[11px] font-medium border transition ' +
                        ((draft.auxModel?.protocol ?? 'openai') === item.id
                          ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]')
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Base URL（接口地址）</label>
                  <input
                    type="url"
                    data-testid="aux-base-url"
                    value={draft.auxModel?.baseUrl ?? ''}
                    onChange={(e) => updateAux({ baseUrl: e.target.value })}
                    placeholder={
                      draft.auxModel?.protocol === 'gemini'
                        ? 'https://generativelanguage.googleapis.com/v1beta'
                        : 'https://api.deepseek.com/v1'
                    }
                    className="w-full rounded-xl px-3 py-2.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">API Key</label>
                  <input
                    type="password"
                    data-testid="aux-api-key"
                    value={draft.auxModel?.apiKey ?? ''}
                    onChange={(e) => updateAux({ apiKey: e.target.value })}
                    placeholder="独立后台模型的 API Key"
                    className="w-full rounded-xl px-3 py-2.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)] text-xs"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="min-w-0 text-xs font-medium text-[var(--text-secondary)] truncate">模型名称</label>
                    <FetchModelsButton
                      controller={auxModelFetcher}
                      testId="fetch-aux-models-btn"
                      onFetch={() => {
                        void auxModelFetcher.fetchModels({
                          protocol: draft.auxModel?.protocol ?? 'openai',
                          baseUrl: draft.auxModel?.baseUrl ?? '',
                          apiKey: draft.auxModel?.apiKey ?? '',
                        });
                      }}
                    />
                  </div>
                  <input
                    type="text"
                    data-testid="aux-model-input"
                    value={draft.auxModel?.model ?? ''}
                    onChange={(e) => updateAux({ model: e.target.value })}
                    placeholder="例如 deepseek-flash"
                    className="w-full rounded-xl px-3 py-2.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)] text-xs"
                  />
                  <FetchedModelsPanel
                    controller={auxModelFetcher}
                    testId="aux-models-panel"
                    selectedModel={draft.auxModel?.model ?? ''}
                    onSelect={(m) => updateAux({ model: m })}
                  />
                </div>
                <button
                  type="button"
                  data-testid="aux-test-btn"
                  disabled={auxTesting}
                  onClick={() => void handleTestAux()}
                  className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface-2)] text-[var(--accent-gold)] font-medium text-xs hover:bg-[var(--accent-gold-soft)] disabled:opacity-50 transition"
                >
                  {auxTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wifi className="w-4 h-4" />}
                  {auxTesting ? '正在测试连接…' : '测试连接'}
                </button>
                {auxTestResult && (
                  <div
                    role="status"
                    data-testid="aux-test-result"
                    className={
                      'text-[11px] leading-relaxed break-words ' +
                      (auxTestResult.ok ? 'text-emerald-500' : 'text-[var(--accent-seal)]')
                    }
                  >
                    {auxTestResult.message}
                  </div>
                )}
              </div>
            )}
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
            </>
          )}

          {activeTab === 'embedding' && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 overflow-hidden">
              <div className="px-3.5 py-3 flex items-center gap-2 min-w-0">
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
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="min-w-0 text-[11px] text-[var(--text-secondary)] truncate">
                      向量模型名称
                    </label>
                    <FetchModelsButton
                      controller={embModelFetcher}
                      testId="fetch-emb-models-btn"
                      onFetch={() => {
                        const creds = resolveEmbeddingCredentials(draft);
                        void embModelFetcher.fetchModels({
                          protocol: creds.protocol,
                          baseUrl: creds.baseUrl,
                          apiKey: creds.apiKey,
                        });
                      }}
                    />
                  </div>
                  <input
                    type="text"
                    data-testid="emb-model-input"
                    value={emb.model}
                    onChange={(e) => updateEmb({ model: e.target.value })}
                    placeholder="如 BAAI/bge-m3 / text-embedding-3-small / text-embedding-004"
                    className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs"
                  />
                  <FetchedModelsPanel
                    controller={embModelFetcher}
                    testId="emb-models-panel"
                    selectedModel={emb.model}
                    onSelect={(m) => updateEmb({ model: m })}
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
            </div>
          )}

          {activeTab === 'imageGen' && (
            <div
              data-testid="image-gen-settings-section"
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 overflow-hidden"
            >
              <div className="px-3.5 py-3 flex items-center gap-2 min-w-0">
                <Palette className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                    立绘生图 API 配置（可选）
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)] truncate">
                    按需绘制主角与 NPC 古风立绘，绝不自动扣费
                  </div>
                </div>
              </div>
              <div className="px-3 pb-3 pt-2 border-t border-[var(--border-subtle)] space-y-3">
                {/* Protocol */}
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    生图接口协议
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'openai-images', label: 'OpenAI 兼容生图 (/images)' },
                        { id: 'chat-image', label: '自定义中转 / 对话生图' },
                      ] as { id: ImageGenProtocol; label: string }[]
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSwitchImageGen({ protocol: p.id })}
                        className={
                          'py-1.5 px-2 rounded-lg text-[11px] font-medium border transition ' +
                          (imgCfg.protocol === p.id
                            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]')
                        }
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Key source */}
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    密钥来源（支持复用硅基流动等现成 Key）
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'custom', label: '自定义填写' },
                        { id: 'chat', label: '复用主对话' },
                        { id: 'embedding', label: '复用向量接口' },
                      ] as { id: ImageGenKeySource; label: string }[]
                    ).map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        data-testid={`image-gen-keysource-${k.id}`}
                        onClick={() => handleSwitchImageGen({ keySource: k.id })}
                        className={
                          'py-1.5 px-1.5 rounded-lg text-[11px] font-medium border transition ' +
                          (imgCfg.keySource === k.id
                            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]')
                        }
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>
                </div>

                {imgCfg.keySource === 'custom' ? (
                  <>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        生图 Base URL
                      </label>
                      <input
                        type="text"
                        data-testid="image-gen-baseurl-input"
                        value={imgCfg.baseUrl}
                        onChange={(e) => updateImageGen({ baseUrl: e.target.value })}
                        placeholder="https://api.siliconflow.cn/v1"
                        className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-gold)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        生图 API Key（仅存本地浏览器）
                      </label>
                      <div className="relative">
                        <input
                          type={showImgKey ? 'text' : 'password'}
                          data-testid="image-gen-apikey-input"
                          value={imgCfg.apiKey}
                          onChange={(e) => updateImageGen({ apiKey: e.target.value })}
                          placeholder="sk-..."
                          className="w-full rounded-xl pl-3 pr-9 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-gold)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowImgKey((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                          aria-label="显示或隐藏生图密钥"
                        >
                          {showImgKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="rounded-lg px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                    当前将自动复用「{imgCfg.keySource === 'chat' ? '主对话接口' : '记忆阁向量接口'}」的 Base URL 与 API Key。
                  </div>
                )}

                {/* Model ID + presets */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="min-w-0 text-[11px] text-[var(--text-secondary)] truncate">
                      生图模型 ID
                    </label>
                    <FetchModelsButton
                      controller={imgModelFetcher}
                      testId="fetch-img-models-btn"
                      onFetch={() => {
                        const creds = resolveImageGenConfig(draft);
                        const protocol: ApiProtocol = /generativelanguage\.googleapis\.com/i.test(creds.baseUrl)
                          ? 'gemini'
                          : 'openai';
                        void imgModelFetcher.fetchModels({
                          protocol,
                          baseUrl: creds.baseUrl,
                          apiKey: creds.apiKey,
                        });
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {IMAGE_GEN_MODEL_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateImageGen({ model: preset })}
                        className={
                          'px-2 py-0.5 rounded-full text-[10px] border transition ' +
                          (imgCfg.model === preset
                            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-bold'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]')
                        }
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    data-testid="image-gen-model-input"
                    value={imgCfg.model}
                    onChange={(e) => updateImageGen({ model: e.target.value })}
                    placeholder="Kwai-Kolors/Kolors"
                    className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-gold)]"
                  />
                  <FetchedModelsPanel
                    controller={imgModelFetcher}
                    testId="img-models-panel"
                    selectedModel={imgCfg.model}
                    onSelect={(m) => updateImageGen({ model: m })}
                  />
                </div>

                {/* Size */}
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    图片尺寸
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: '768x1024', label: '768×1024 竖版' },
                        { id: '1024x1024', label: '1024×1024 方版' },
                        { id: '1024x768', label: '1024×768 横版' },
                      ] as { id: ImageGenSize; label: string }[]
                    ).map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        onClick={() => updateImageGen({ size: sz.id })}
                        className={
                          'py-1.5 px-1 rounded-lg text-[10px] font-medium border transition ' +
                          (imgCfg.size === sz.id
                            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]')
                        }
                      >
                        {sz.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Default Style Prompt */}
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    默认画风前缀
                  </label>
                  <textarea
                    rows={2}
                    data-testid="image-gen-style-prompt"
                    value={imgCfg.stylePrompt}
                    onChange={(e) => updateImageGen({ stylePrompt: e.target.value })}
                    className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-gold)]"
                  />
                  {isTagStyleImageModel(imgCfg.model) && /[\u3400-\u9fff]/.test(imgCfg.stylePrompt) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <span className="text-[10px] text-[var(--text-muted)] leading-relaxed">
                        当前是英文 Tag 模型，这段中文画风不会拼进立绘描述词。
                      </span>
                      <button
                        type="button"
                        data-testid="use-english-style-btn"
                        onClick={() => updateImageGen({ stylePrompt: DEFAULT_TAG_STYLE_PROMPT })}
                        className="px-2 py-0.5 rounded-full text-[10px] border border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]"
                      >
                        换成英文画风
                      </button>
                    </div>
                  )}
                </div>

                {/* Test Image Gen Button */}
                <div>
                  <button
                    type="button"
                    data-testid="test-image-gen-btn"
                    disabled={testingImg}
                    onClick={handleTestImageGen}
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] text-[var(--accent-gold)] font-medium text-xs hover:bg-[var(--accent-gold-soft)] disabled:opacity-50 transition"
                  >
                    {testingImg ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        正在测试生图接口…
                      </>
                    ) : (
                      <>
                        <ImageIcon className="w-3.5 h-3.5" />
                        测试生图接口
                      </>
                    )}
                  </button>

                  {imgTestResult && (
                    <div
                      ref={imgResultRef}
                      role="status"
                      aria-live="polite"
                      data-testid="image-gen-test-result"
                      className={`mt-2 rounded-xl px-3 py-2 text-xs border space-y-2 ${
                        imgTestResult.ok
                          ? 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/40 text-[var(--accent-jade)]'
                          : 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)]/40 text-[var(--accent-seal)]'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {imgTestResult.ok ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        )}
                        <span className="break-words">{imgTestResult.message}</span>
                      </div>
                      {imgTestResult.ok && imgTestResult.previewUrl && (
                        <div className="flex items-center gap-2.5 pt-1">
                          <img
                            data-testid="image-gen-test-preview"
                            src={imgTestResult.previewUrl}
                            alt="生图接口测试缩略图"
                            className="w-16 h-20 object-cover rounded-lg border border-[var(--accent-gold-border)] bg-black/20 shrink-0"
                          />
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            <div>立绘接口连通正常</div>
                            <div className="text-[10px] text-[var(--text-muted)]">
                              耗时 {((imgTestResult.durationMs ?? 0) / 1000).toFixed(1)}s
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'reading' && (
            <>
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
              className="grid grid-cols-3 gap-1.5"
            >
              {(
                [
                  { id: 'plain', label: '通俗白话', sub: '清晰直白' },
                  { id: 'classical', label: '典雅古风', sub: '冷峻白描' },
                  { id: 'free', label: '自由叙事', sub: '无束缚·省流' },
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

          {/* Story length */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">单轮篇幅长度</label>
              <span className="text-[10px] text-[var(--text-muted)]">控制每回合剧情字数与出字速度</span>
            </div>
            <div
              role="radiogroup"
              aria-label="单轮篇幅长度"
              data-testid="story-length-group"
              className="grid grid-cols-2 gap-2"
            >
              {(
                [
                  { id: 'brief', title: '极简速推', sub: '约 200～350 字', hint: '极速省流' },
                  { id: 'short', title: '精炼快速', sub: '约 400～600 字', hint: '出字更快' },
                  { id: 'medium', title: '标准', sub: '约 600～900 字', hint: '均衡默认' },
                  { id: 'long', title: '详尽长文', sub: '约 900～1300 字', hint: '细节丰富' },
                ] as const
              ).map((opt) => {
                const active = (draft.storyLength ?? 'medium') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`story-length-${opt.id}`}
                    onClick={() => setDraft((prev) => ({ ...prev, storyLength: opt.id as StoryLength }))}
                    className={`px-2 py-2 rounded-xl border text-left transition flex flex-col gap-0.5 ${
                      active
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)]'
                    }`}
                  >
                    <div className="pointer-events-none text-xs font-semibold leading-tight truncate">{opt.title}</div>
                    <div className="pointer-events-none text-[10px] leading-tight opacity-90 truncate">{opt.sub}</div>
                    <div className="pointer-events-none text-[9px] leading-tight opacity-70 truncate">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Body font */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">正文字体</label>
              <span className="text-[10px] text-[var(--text-muted)]">仅切换阅读字体，不影响玩法</span>
            </div>
            <div
              role="radiogroup"
              aria-label="正文字体"
              data-testid="body-font-group"
              className="grid grid-cols-2 gap-1.5"
            >
              {(
                [
                  { id: 'serif', label: '古风宋体（默认）', sub: '古典沉浸，韵味悠长' },
                  { id: 'sans', label: '清爽黑体', sub: '清晰利落，护眼易读' },
                ] as const
              ).map((opt) => {
                const active = (draft.bodyFont ?? 'serif') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-font={opt.id}
                    onClick={() => setDraft((prev) => ({ ...prev, bodyFont: opt.id }))}
                    className={`min-w-0 px-2 py-2 rounded-xl border text-center cursor-pointer touch-manipulation select-none transition ${
                      active
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <div
                      className="pointer-events-none text-[11px] font-bold leading-tight truncate"
                      style={{
                        fontFamily:
                          opt.id === 'sans'
                            ? '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif'
                            : '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", Georgia, serif',
                      }}
                    >
                      {opt.label}
                    </div>
                    <div className="pointer-events-none text-[10px] leading-tight opacity-85 truncate">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>


          {/* Story font size */}
          <div data-testid="story-font-size-section">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">正文字号</label>
              <span className="text-[10px] text-[var(--text-muted)]">仅调整剧情正文大小，不影响玩法</span>
            </div>
            <div
              role="radiogroup"
              aria-label="正文字号"
              data-testid="story-font-size-group"
              className="grid grid-cols-4 gap-1.5"
            >
              {(
                [
                  { id: 'sm', label: '小', px: 14 },
                  { id: 'md', label: '标准', px: 16 },
                  { id: 'lg', label: '大', px: 18 },
                  { id: 'xl', label: '特大', px: 20 },
                ] as const
              ).map((opt) => {
                const active = (draft.storyFontSize ?? 'md') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`story-font-size-${opt.id}`}
                    data-size={opt.id}
                    onClick={() => setDraft((prev) => ({ ...prev, storyFontSize: opt.id }))}
                    className={`min-w-0 px-1 py-2 rounded-xl border text-center cursor-pointer touch-manipulation select-none transition ${
                      active
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="pointer-events-none text-[11px] font-bold leading-tight truncate">{opt.label}</div>
                    <div className="pointer-events-none text-[10px] leading-tight opacity-85 truncate">{opt.px}px</div>
                  </button>
                );
              })}
            </div>
            <p
              data-testid="story-font-size-preview"
              className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3 py-2 text-[var(--text-primary)] break-words"
              style={{
                fontFamily:
                  (draft.bodyFont ?? 'serif') === 'sans'
                    ? '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif'
                    : '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", Georgia, serif',
                fontSize:
                  draft.storyFontSize === 'sm' ? 14 : draft.storyFontSize === 'lg' ? 18 : draft.storyFontSize === 'xl' ? 20 : 16,
                lineHeight:
                  draft.storyFontSize === 'sm' ? 1.75 : draft.storyFontSize === 'lg' ? 1.9 : draft.storyFontSize === 'xl' ? 1.95 : 1.85,
              }}
            >
              山雨欲来风满楼，长生路远步步惊心。
            </p>
          </div>

          <label
            data-testid="show-turn-stats-toggle"
            className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3 cursor-pointer"
          >
            <span className="min-w-0">
              <span className="block text-xs font-bold text-[var(--text-primary)]">显示每回合耗时与 Token 统计</span>
              <span className="block text-[10px] text-[var(--text-muted)]">在正文底部显示本回合耗时、首字时间和 Token 用量，默认开启</span>
            </span>
            <input
              type="checkbox"
              checked={draft.showTurnStats !== false}
              onChange={(e) => setDraft((prev) => ({ ...prev, showTurnStats: e.target.checked }))}
              className="w-4 h-4 shrink-0 accent-[var(--accent-gold)]"
            />
          </label>

          {/* Ancient Audio & Ambient Sound Section */}
          <div
            data-testid="audio-settings-section"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3 space-y-2.5"
          >
            {(() => {
              const audioCfg: AudioConfig = draft.audio ?? DEFAULT_AUDIO_CONFIG;
              const updateAudio = (patch: Partial<AudioConfig>) => {
                const nextAudio: AudioConfig = { ...audioCfg, ...patch };
                setDraft((prev) => ({ ...prev, audio: nextAudio }));
                if (patch.volume !== undefined) {
                  audioEngine.setVolume(nextAudio.volume);
                }
                if (patch.ambient !== undefined) {
                  audioEngine.setAmbient(nextAudio.ambient, nextAudio.volume);
                }
                if (patch.sfxEnabled === true) {
                  audioEngine.setVolume(nextAudio.volume);
                  audioEngine.playJadeChime(true);
                }
                if (patch.hapticsEnabled === true) {
                  haptics.lightTap(true);
                }
              };
              const hapticsOn = audioCfg.hapticsEnabled !== false;
              return (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {audioCfg.sfxEnabled || audioCfg.ambient !== 'off' ? (
                        <Volume2 className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
                      ) : (
                        <VolumeX className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[var(--text-primary)]">
                          音效与触感
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          古风微音效（默认静音）与手机微震动触感
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={audioCfg.sfxEnabled}
                          onChange={(e) => updateAudio({ sfxEnabled: e.target.checked })}
                          className="w-4 h-4 accent-[var(--accent-gold)]"
                        />
                        <span>微音效</span>
                      </label>
                      <label
                        data-testid="haptics-toggle"
                        className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={hapticsOn}
                          onChange={(e) => updateAudio({ hapticsEnabled: e.target.checked })}
                          className="w-4 h-4 accent-[var(--accent-gold)]"
                        />
                        <span>触感震动</span>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {AMBIENT_OPTIONS.map((opt) => {
                      const active = audioCfg.ambient === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`ambient-opt-${opt.id}`}
                          onClick={() => updateAudio({ ambient: opt.id as AmbientSoundMode })}
                          className={`py-1.5 px-1 rounded-lg text-[11px] font-medium border transition whitespace-nowrap ${
                            active
                              ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-bold'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                          title={opt.desc}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] text-[var(--text-secondary)] shrink-0">音量</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={audioCfg.volume}
                      onChange={(e) => updateAudio({ volume: Number(e.target.value) })}
                      className="flex-1 accent-[var(--accent-gold)]"
                    />
                    <span className="text-[11px] text-[var(--accent-gold)] font-semibold tabular-nums w-9 text-right">
                      {audioCfg.volume}%
                    </span>
                  </div>
                </>
              );
            })()}
          </div>

          {isNativeApp && (
            <div
              data-testid="ota-settings-section"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    客户端热更新（OTA）
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)] truncate">
                    当前版本：{otaState.currentVersion}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {otaState.status === 'ready' ? (
                    <button
                      type="button"
                      data-testid="ota-apply-btn"
                      onClick={() => void applyReadyOtaUpdate()}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-[11px] font-bold whitespace-nowrap"
                    >
                      立即重启生效
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="ota-check-btn"
                      disabled={otaState.status === 'checking' || otaState.status === 'downloading'}
                      onClick={() => void checkForOtaUpdate({ silent: false })}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] text-[var(--accent-gold)] text-[11px] font-semibold disabled:opacity-50 whitespace-nowrap"
                    >
                      {otaState.status === 'checking'
                        ? '检查中…'
                        : otaState.status === 'downloading'
                          ? '下载中…'
                          : '检查热更新'}
                    </button>
                  )}
                </div>
              </div>
              {otaState.message && (
                <div
                  className={`text-[11px] ${
                    otaState.status === 'error'
                      ? 'text-red-400'
                      : otaState.status === 'ready'
                        ? 'text-[var(--accent-gold)] font-semibold'
                        : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {otaState.message}
                </div>
              )}
            </div>
          )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="glass-bar-bottom px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[var(--glass-border)] flex gap-2.5 font-sans-ui">
          <button
            type="button"
            onClick={() => {
              const prevAudio = config.audio ?? DEFAULT_AUDIO_CONFIG;
              audioEngine.setAmbient(prevAudio.ambient, prevAudio.volume);
              onClose();
            }}
            className="flex-1 py-2.5 rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] text-sm font-medium"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="flex-1 py-2.5 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Sparkles className="w-4 h-4" />
            保存配置
          </button>
        </div>
      </div>
    </div>
  );
};
