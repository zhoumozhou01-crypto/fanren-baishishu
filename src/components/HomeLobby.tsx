import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Download,
  Edit3,
  Moon,
  Plus,
  Settings,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  X,
  KeyRound,
} from 'lucide-react';
import { ACHIEVEMENTS } from '../data/achievements';
import { AchievementsModal } from './AchievementsPanel';
import { registerBackHandler } from '../services/nativeBridge';
import { AncientCorners, BookSpineBinding, InkMountainBackdrop, VerticalCinnabarSeal } from './AncientDecor';
import ClickSpark from './reactbits/ClickSpark';
import DarkVeil from './reactbits/DarkVeil';
import HoldButton from './reactbits/HoldButton';
import ShinyText from './reactbits/ShinyText';
import SpotlightCard from './reactbits/SpotlightCard';
import type { AchievementStore } from '../services/achievements';
import type { CodexStore } from '../services/codex';
import { formatWorldYear, resolveWorldYear } from '../services/chronicle';
import { getMemoriesBySaveId, getRelationsBySaveId, putMemoriesBulk, putRelationsBulk } from '../services/memoryDb';
import { getPortraitsBySaveId } from '../services/portraitDb';
import {
  exportAllSavesToJson,
  exportSaveToJson,
  parseImportedSaveFile,
  restoreImportedPortraits,
  type ExportedPortrait,
  type SaveBundleEntry,
} from '../services/storage';
import {
  fetchSaveByCode,
  uploadAllSavesAsCode,
  uploadSaveAsCode,
} from '../services/saveCode';
import type { ApiConfig, SaveSlot, ThemeMode } from '../types/game';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface Props {
  saves: SaveSlot[];
  apiConfig: ApiConfig;
  theme: ThemeMode;
  achievementStore: AchievementStore;
  codexStore: CodexStore;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onStartNew: () => void;
  onContinueSave: (id: string) => void;
  onDeleteSave: (id: string) => void;
  onRenameSave: (id: string, title: string) => void;
  onImportSave: (save: SaveSlot) => void;
  onPlayPageTurn?: () => void;
}

export const HomeLobby: React.FC<Props> = ({
  saves,
  apiConfig,
  theme,
  achievementStore,
  codexStore,
  onToggleTheme,
  onOpenSettings,
  onStartNew,
  onContinueSave,
  onDeleteSave,
  onRenameSave,
  onImportSave,
  onPlayPageTurn,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [includePortraits, setIncludePortraits] = useState(true);
  const [exportingAll, setExportingAll] = useState(false);
  const [codeImportOpen, setCodeImportOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [codeImporting, setCodeImporting] = useState(false);
  const [codeImportError, setCodeImportError] = useState('');
  const [codeBusyId, setCodeBusyId] = useState<string | null>(null);
  const [codeResult, setCodeResult] = useState<{ code: string; provider: string; bytes: number } | null>(null);
  const [codeCopyMsg, setCodeCopyMsg] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const deleteTarget = saves.find((x) => x.id === deleteTargetId) ?? null;
  const unlockedAchCount = ACHIEVEMENTS.filter((a) => Boolean(achievementStore.unlocked[a.id])).length;

  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    setIsStandalone(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setInstallGuideOpen(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  useEffect(() => {
    if (!deleteTargetId && !installGuideOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDeleteTargetId(null);
        setInstallGuideOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTargetId, installGuideOpen]);

  useEffect(() => {
    if (!achievementsOpen && !installGuideOpen && !deleteTargetId) return;
    return registerBackHandler(() => {
      if (deleteTargetId) {
        setDeleteTargetId(null);
        return true;
      }
      if (installGuideOpen) {
        setInstallGuideOpen(false);
        return true;
      }
      if (achievementsOpen) {
        setAchievementsOpen(false);
        return true;
      }
      return false;
    });
  }, [achievementsOpen, installGuideOpen, deleteTargetId]);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredPrompt(null);
          return;
        }
      } catch {
        // Fallback to minimal manual guide
      }
    }
    setInstallGuideOpen(true);
  };

  const isRealApi = Boolean(apiConfig.apiKey.trim());

  const collectPortraits = async (saveId: string): Promise<ExportedPortrait[]> => {
    if (!includePortraits) return [];
    try {
      const map = await getPortraitsBySaveId(saveId);
      return Object.values(map)
        .filter((r) => r && typeof r.dataUrl === 'string' && r.dataUrl)
        .map((r) => ({
          imageKey: r.imageKey,
          saveId: r.saveId,
          dataUrl: r.dataUrl,
          mimeType: r.mimeType || 'image/webp',
          ...(r.isExternalUrl ? { isExternalUrl: true } : {}),
          updatedAt: r.updatedAt,
        }));
    } catch {
      return [];
    }
  };

  const handleExportOne = async (slot: SaveSlot) => {
    const mems = await getMemoriesBySaveId(slot.id);
    const rels = await getRelationsBySaveId(slot.id).catch(() => []);
    const portraits = await collectPortraits(slot.id);
    exportSaveToJson(slot, mems, rels, portraits);
  };

  const handleExportAll = async () => {
    if (exportingAll || saves.length === 0) return;
    setExportingAll(true);
    try {
      const entries: SaveBundleEntry[] = [];
      let portraitCount = 0;
      for (const slot of saves) {
        const memories = await getMemoriesBySaveId(slot.id).catch(() => []);
        const relations = await getRelationsBySaveId(slot.id).catch(() => []);
        const portraits = await collectPortraits(slot.id);
        portraitCount += portraits.length;
        entries.push({ save: slot, memories, relations, portraits });
      }
      exportAllSavesToJson(entries);
      setImportMsg({
        ok: true,
        text: `已导出全部 ${entries.length} 个存档${includePortraits ? `，含 ${portraitCount} 张立绘缩略图` : ''}`,
      });
    } catch {
      setImportMsg({ ok: false, text: '导出失败，请重试。' });
    } finally {
      setExportingAll(false);
    }
  };

  const applyImportedSaveText = async (text: string): Promise<boolean> => {
      const parsed = parseImportedSaveFile(text);
      if (parsed.ok) {
        let memCount = 0;
        let portraitCount = 0;
        const titles: string[] = [];
        for (const item of parsed.saves) {
          if (item.memories.length > 0) {
            await putMemoriesBulk(item.memories);
            memCount += item.memories.length;
          }
          if (item.relations.length > 0) {
            await putRelationsBulk(item.relations);
          }
          let save = item.save;
          if (item.portraits.length > 0) {
            const restored = await restoreImportedPortraits(save, item.portraits, item.sourceSaveId);
            save = restored.save;
            portraitCount += restored.count;
          }
          onImportSave(save);
          titles.push(save.title);
        }
        const memHint =
          memCount > 0
            ? apiConfig.embedding?.enabled
              ? `，已恢复 ${memCount} 条记忆（可进入「记忆阁」一键后台重建向量）`
              : `，已恢复 ${memCount} 条记忆`
            : '';
        const portraitHint = portraitCount > 0 ? `，已恢复 ${portraitCount} 张立绘` : '';
        const failHint = parsed.failed > 0 ? `，另有 ${parsed.failed} 个存档无法读取` : '';
        const label =
          parsed.saves.length === 1
            ? `已导入存档「${titles[0]}」（第 ${parsed.saves[0].save.state.lifeNumber} 世）`
            : `已导入 ${parsed.saves.length} 个存档`;
        setImportMsg({ ok: true, text: `${label}${memHint}${portraitHint}${failHint}` });
        return true;
      }
      setImportMsg({ ok: false, text: parsed.error });
      return false;
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await applyImportedSaveText(text);
    } catch {
      setImportMsg({ ok: false, text: '读取文件失败，请重试。' });
    } finally {
      e.target.value = '';
    }
  };

  const copyShortCode = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        try {
          if (navigator.clipboard.readText) {
            const got = await navigator.clipboard.readText();
            if (got !== text) return false;
          }
        } catch {
          // 无法回读时，writeText 成功返回才算写入成功。
        }
        return true;
      }
    } catch {
      // 继续尝试旧的复制办法
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', 'true');
      area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(area);
      area.focus();
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  };

  const handleGenerateOneCode = async (slot: SaveSlot) => {
    if (codeBusyId) return;
    setCodeBusyId(slot.id);
    setCodeCopyMsg('');
    setCodeCopied(false);
    try {
      const memories = await getMemoriesBySaveId(slot.id).catch(() => []);
      const relations = await getRelationsBySaveId(slot.id).catch(() => []);
      const result = await uploadSaveAsCode(slot, memories, relations);
      setCodeResult(result);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : '存档码生成失败，请稍后再试';
      setImportMsg({ ok: false, text: message });
    } finally {
      setCodeBusyId(null);
    }
  };

  const handleGenerateAllCodes = async () => {
    if (codeBusyId || saves.length === 0) return;
    setCodeBusyId('__all__');
    setCodeCopyMsg('');
    setCodeCopied(false);
    try {
      const entries: SaveBundleEntry[] = [];
      for (const slot of saves) {
        const memories = await getMemoriesBySaveId(slot.id).catch(() => []);
        const relations = await getRelationsBySaveId(slot.id).catch(() => []);
        entries.push({ save: slot, memories, relations });
      }
      const result = await uploadAllSavesAsCode(entries);
      setCodeResult(result);
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : '存档码生成失败，请稍后再试';
      setImportMsg({ ok: false, text: message });
    } finally {
      setCodeBusyId(null);
    }
  };

  const handleImportByCode = async () => {
    if (codeImporting) return;
    setCodeImporting(true);
    setCodeImportError('');
    try {
      const payload = await fetchSaveByCode(codeInput);
      const ok = await applyImportedSaveText(JSON.stringify(payload));
      if (ok) {
        setCodeImportOpen(false);
        setCodeInput('');
      } else {
        setCodeImportError('存档码内容不是有效存档');
      }
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : '存档码已失效或网络不通';
      setCodeImportError(message);
    } finally {
      setCodeImporting(false);
    }
  };

  const formatTime = (ts: number) => {
    try {
      return new Date(ts).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="min-h-dvh ink-bg flex flex-col">
      <div
        className="app-stage flex-1 flex flex-col min-h-dvh"
        data-modal-open={achievementsOpen || installGuideOpen || Boolean(deleteTarget) ? 'true' : 'false'}
      >
      {/* Top Bar */}
      <header className="safe-top sticky top-0 z-20 px-4 py-3 flex items-center justify-between gap-2 glass-bar border-b border-[var(--glass-border)]">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="seal-stamp px-1.5 py-0.5 rounded text-[11px] font-bold shrink-0 whitespace-nowrap">百世</span>
          <span className="text-xs font-sans-ui text-[var(--text-secondary)] truncate">
            {isRealApi ? `已配置：${apiConfig.model}` : '离线演示模式'}
          </span>
        </div>
        <div className="flex items-center gap-2 font-sans-ui shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            className="shrink-0 whitespace-nowrap h-9 inline-flex items-center justify-center gap-1 px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="切换主题模式"
          >
            {theme === 'ink' ? <Sun className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" /> : <Moon className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />}
            <span>{theme === 'ink' ? '宣纸' : '玄墨'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="shrink-0 whitespace-nowrap h-9 inline-flex items-center justify-center gap-1 px-2.5 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-xs font-medium text-[var(--accent-gold)]"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span>模型设置</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-xl mx-auto px-4 pt-8 pb-10 flex flex-col">
        {/* Hero Title · Ancient Book Scroll Cover */}
        <section
          data-testid="home-cover-card"
          className="scroll-card ancient-card shimmer-sweep rounded-[22px] px-5 pt-7 pb-8 text-center mb-7 overflow-hidden"
        >
          <div className="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
            <DarkVeil
              color={theme === 'ink' ? '#b88936' : '#c99f4c'}
              lightMode={theme === 'paper'}
              speed={0.28}
              quality={0.55}
              opacity={theme === 'ink' ? 0.34 : 0.22}
              grain={0}
              mouseInteraction={false}
              className="w-full h-full"
            />
          </div>
          <InkMountainBackdrop />
          <AncientCorners />
          <div className="relative z-10">
            <div className="flex items-center justify-center flex-wrap gap-2 mb-4 font-sans-ui">
              <div className="inline-flex items-center justify-center gap-2 px-3 py-1 rounded-full border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[11px] text-[var(--accent-gold)] whitespace-nowrap">
                <span>东方暗黑仙侠 · AI 高自由度沙盒文游</span>
              </div>
              <button
                type="button"
                data-testid="lobby-achievements-badge"
                onClick={() => {
                  onPlayPageTurn?.();
                  setAchievementsOpen(true);
                }}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-full border border-[var(--accent-gold-border)] bg-[var(--bg-surface-2)] text-[11px] font-semibold text-[var(--accent-gold)] hover:bg-[var(--accent-gold-soft)] whitespace-nowrap"
              >
                <Award className="w-3 h-3 shrink-0" />
                <span>问道成就 {unlockedAchCount}/{ACHIEVEMENTS.length}</span>
              </button>
            </div>

            <div className="flex items-center justify-center gap-2.5 mb-3">
              <h1 className="text-4xl sm:text-5xl font-bold tracking-[0.2em] text-[var(--text-primary)] pl-[0.15em]">
                <ShinyText
                  text="凡人百世书"
                  color={theme === 'ink' ? '#ece2d0' : '#251e18'}
                  shineColor={theme === 'ink' ? '#f2cf7e' : '#a6721a'}
                  speed={3.2}
                  delay={4.2}
                  shineWidth={28}
                  softness={0.8}
                  trigger="loop"
                />
              </h1>
              <VerticalCinnabarSeal text="百世" className="shrink-0 mt-1" />
            </div>

            <div className="flex items-center justify-center gap-2.5 mb-3.5">
              <span className="h-[1px] w-7 bg-[var(--accent-gold-border)]" />
              <p className="text-sm text-[var(--text-secondary)] tracking-[0.2em]">
                以凡躯撼天命 · 以岁月熬长生
              </p>
              <span className="h-[1px] w-7 bg-[var(--accent-gold-border)]" />
            </div>

            <p className="text-xs leading-relaxed text-[var(--text-secondary)] max-w-md mx-auto font-sans-ui opacity-90">
              仙凡隔绝，世道森严。你偶得无字黑书，可历百世轮回——身死肉身消，然资质底蕴、功法记忆与跨世因果长存。自由输入任意行动，走出独属你的苍凉仙途。
            </p>
          </div>
        </section>

        {/* Primary Action Buttons */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-7 font-sans-ui">
          <ClickSpark
            className="col-span-2"
            sparkColor={theme === 'ink' ? ['#cfa85f', '#f0cf84', '#e8cfa0'] : ['#845912', '#c89a45', '#9a6e22']}
            sparkCount={10}
            sparkRadius={30}
            sparkSize={8}
            shape="star"
            duration={440}
            glow={0.35}
          >
            <button
              type="button"
              onClick={onStartNew}
              className="shimmer-sweep-cta w-full py-3.5 px-5 rounded-[18px] bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold text-base flex items-center justify-center gap-2 shadow-lg"
            >
              <Plus className="w-5 h-5" />
              开启新轮回
            </button>
          </ClickSpark>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="py-3.5 px-2 rounded-[18px] border border-[var(--glass-border)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium text-sm flex items-center justify-center gap-1.5 hover:border-[var(--accent-gold-border)] min-w-0"
          >
            <Upload className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
            <span className="truncate">导入存档</span>
          </button>
          <button
            type="button"
            data-testid="import-save-code"
            onClick={() => {
              setCodeImportError('');
              setCodeImportOpen(true);
            }}
            className="py-3.5 px-2 rounded-[18px] border border-[var(--glass-border)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium text-sm flex items-center justify-center gap-1.5 hover:border-[var(--accent-gold-border)] min-w-0"
          >
            <KeyRound className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
            <span className="truncate">存档码导入</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleFileChange}
          />
        </section>

        {importMsg && (
          <div
            className={`mb-5 px-3.5 py-2.5 rounded-xl text-xs font-sans-ui border ${
              importMsg.ok
                ? 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/40 text-[var(--accent-jade)]'
                : 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)]/40 text-[var(--accent-seal)]'
            }`}
          >
            {importMsg.text}
          </div>
        )}

        {/* Save Slots */}
        <section className="flex-1">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold tracking-wider text-[var(--accent-gold)] flex items-center gap-1.5">
              <BookOpen className="w-4 h-4" />
              旧卷续读（本地存档）
            </h2>
            <span className="text-xs font-sans-ui text-[var(--text-muted)]">
              共 {saves.length} 卷
            </span>
          </div>
          {saves.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 font-sans-ui">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] min-w-0">
                <input
                  type="checkbox"
                  data-testid="export-include-portraits"
                  checked={includePortraits}
                  onChange={(e) => setIncludePortraits(e.target.checked)}
                  className="accent-[var(--accent-gold)]"
                />
                <span>导出时包含立绘缩略图</span>
              </label>
              <button
                type="button"
                data-testid="export-all-saves"
                onClick={() => void handleExportAll()}
                disabled={exportingAll}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[11px] font-semibold text-[var(--accent-gold)] whitespace-nowrap active:scale-[0.98] transition disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                {exportingAll ? '正在导出…' : '一键导出全部存档'}
              </button>
              <button
                type="button"
                data-testid="generate-all-save-code"
                onClick={() => void handleGenerateAllCodes()}
                disabled={codeBusyId !== null}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--accent-gold)] whitespace-nowrap active:scale-[0.98] transition disabled:opacity-60"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {codeBusyId === '__all__' ? '正在生成…' : '生成全部存档码'}
              </button>
            </div>
          )}

          {saves.length === 0 ? (
            <div className="scroll-card rounded-2xl p-6 text-center">
              <p className="text-sm text-[var(--text-secondary)] mb-1">案头尚无旧卷</p>
              <p className="text-xs text-[var(--text-muted)] font-sans-ui">
                点击上方「开启新轮回」抽取你的第一世背景，或点击右上角「模型设置」接入大模型。
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {saves.map((slot) => {
                const s = slot.state;
                const isRenaming = renamingId === slot.id;
                return (
                  <SpotlightCard
                    key={slot.id}
                    data-testid="save-scroll-card"
                    spotlightColor="var(--accent-gold)"
                    intensity={0.13}
                    borderGlow={0.45}
                    spotlightSize={240}
                    style={
                      {
                        '--spotlight-card-surface': 'var(--bg-surface)',
                        '--spotlight-card-border': 'var(--ancient-border-outer)',
                        '--spotlight-card-shadow': 'var(--shadow-card)',
                      } as React.CSSProperties
                    }
                    className="!rounded-2xl !pl-8 !pr-4 !py-4"
                  >
                    <BookSpineBinding />
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="min-w-0 flex-1">
                        {isRenaming ? (
                          <div className="flex items-center gap-1.5 font-sans-ui">
                            <input
                              type="text"
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  if (renameText.trim()) onRenameSave(slot.id, renameText.trim());
                                  setRenamingId(null);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setRenamingId(null);
                                }
                              }}
                              className="flex-1 min-w-0 px-2.5 py-1 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--accent-gold)] text-xs text-[var(--text-primary)]"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (renameText.trim()) onRenameSave(slot.id, renameText.trim());
                                setRenamingId(null);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold"
                            >
                              确定
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="seal-stamp px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0">
                              第 {s.lifeNumber} 世
                            </span>
                            <h3 className="text-base font-bold text-[var(--text-primary)] truncate">
                              {slot.title}
                            </h3>
                          </div>
                        )}
                      </div>
                      <span className="text-[11px] font-sans-ui text-[var(--text-muted)] shrink-0">
                        {formatTime(slot.updatedAt)}
                      </span>
                    </div>

                    <div className="space-y-1.5 font-sans-ui text-xs text-[var(--text-secondary)] mb-3.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate font-medium text-[var(--text-primary)]/90">{s.identity.name}</span>
                        <span className="shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] font-medium text-[11px]">
                          {s.realm}
                        </span>
                      </div>
                      <div className="text-[11px] flex items-center gap-x-2 gap-y-1 flex-wrap text-[var(--text-secondary)] tabular-nums">
                        <span className="whitespace-nowrap">寿元 {s.age}/{s.maxAge}岁</span>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                        <span className="text-[var(--text-muted)] whitespace-nowrap">
                          {formatWorldYear(resolveWorldYear(slot))}
                        </span>
                        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">底蕴 {s.heritage.points}点</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 font-sans-ui">
                      <button
                        type="button"
                        onClick={() => onContinueSave(slot.id)}
                        className="flex-1 min-h-[38px] py-2 px-3 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] font-semibold text-xs hover:bg-[var(--accent-gold)] hover:text-[var(--accent-gold-ink)] active:scale-[0.98] transition"
                      >
                        {slot.pendingSettlement ? '进入轮回结算阁' : '继续游玩'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(slot.id);
                          setRenameText(slot.title);
                        }}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-95 transition"
                        title="重命名存档"
                        aria-label="重命名存档"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportOne(slot)}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-[var(--text-secondary)] hover:text-[var(--accent-gold)] active:scale-95 transition"
                        title="导出 JSON 存档"
                        aria-label="导出存档"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTargetId(slot.id)}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-[var(--text-secondary)] hover:text-[var(--accent-seal)] active:scale-95 transition"
                        title="删除存档"
                        aria-label="删除存档"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      data-testid="generate-save-code"
                      onClick={() => void handleGenerateOneCode(slot)}
                      disabled={codeBusyId !== null}
                      className="mt-2 w-full min-h-[36px] rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] text-[var(--accent-gold)] text-xs font-semibold active:scale-[0.98] transition disabled:opacity-60"
                    >
                      {codeBusyId === slot.id ? '正在生成存档码…' : '生成存档码'}
                    </button>
                  </SpotlightCard>
                );
              })}
            </div>
          )}
        </section>

        {/* Subtle PWA Install Entry (non-intrusive) */}
        {!isStandalone && (
          <div className="mt-8 pt-2 flex justify-center font-sans-ui pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              data-testid="pwa-install-btn"
              onClick={handleInstallClick}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/75 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)] hover:text-[var(--accent-gold)] transition whitespace-nowrap"
            >
              <Smartphone className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
              <span>添加到手机桌面（全屏畅玩）</span>
            </button>
          </div>
        )}
      </main>
      </div>


      {codeImportOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="存档码导入"
          data-testid="save-code-import-dialog"
          onClick={() => {
            if (!codeImporting) setCodeImportOpen(false);
          }}
        >
          <div
            className="w-full max-w-[358px] rounded-2xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)] shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-base font-bold">存档码导入</h3>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setCodeImportOpen(false)}
                className="min-w-[36px] min-h-[36px] rounded-xl border border-[var(--border-subtle)] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)] mb-2 font-sans-ui">
              粘贴短存档码（如 B1-xxxxxxxx）。导入会新增存档，不会清空现有存档，也不会改动 API Key。
            </p>
            <input
              data-testid="save-code-input"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="B1-xxxxxxxx"
              className="w-full min-h-[42px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-sm font-mono tracking-wide outline-none"
            />
            {codeImportError && (
              <p className="mt-2 text-xs text-[var(--accent-seal)] font-sans-ui" data-testid="save-code-import-error">
                {codeImportError}
              </p>
            )}
            <button
              type="button"
              data-testid="save-code-import-submit"
              onClick={() => void handleImportByCode()}
              disabled={codeImporting}
              className="mt-3 w-full min-h-[42px] rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-sm font-bold disabled:opacity-60"
            >
              {codeImporting ? '正在导入…' : '导入存档'}
            </button>
          </div>
        </div>
      )}

      {codeResult && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="存档码"
          data-testid="save-code-result-dialog"
          onClick={() => setCodeResult(null)}
        >
          <div
            className="w-full max-w-[358px] rounded-2xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] p-3 text-[var(--text-primary)] shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-base font-bold">存档码</h3>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setCodeResult(null)}
                className="min-w-[36px] min-h-[36px] rounded-xl border border-[var(--border-subtle)] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div
              data-testid="save-code-value"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-3 text-center font-mono text-2xl tracking-wider break-all"
            >
              {codeResult.code}
            </div>
            <button
              type="button"
              data-testid="copy-save-code"
              onClick={() => {
                void copyShortCode(codeResult.code).then((ok) => {
                  if (ok) {
                    setCodeCopied(true);
                    setCodeCopyMsg('已复制存档码');
                    return;
                  }
                  setCodeCopied(false);
                  setCodeCopyMsg('复制失败，请长按上方存档码手动复制');
                });
              }}
              className="mt-3 w-full min-h-[42px] rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-sm font-bold"
            >
              {codeCopied ? '已复制' : '一键复制存档码'}
            </button>
            {codeCopyMsg && (
              <p className="mt-2 text-xs text-center text-[var(--text-secondary)] font-sans-ui" data-testid="save-code-copy-msg">
                {codeCopyMsg}
              </p>
            )}
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-muted)] font-sans-ui">
              不含 API Key 与立绘，适合跨设备转移或发给他人排查（云端临时保存，重要存档建议定期留底）
            </p>
          </div>
        </div>
      )}

      <AchievementsModal
        open={achievementsOpen}
        store={achievementStore}
        codexStore={codexStore}
        onClose={() => setAchievementsOpen(false)}
      />

      {installGuideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 modal-backdrop-blur sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="添加到手机桌面引导"
          onClick={() => setInstallGuideOpen(false)}
        >
          <div
            data-testid="pwa-install-guide-modal"
            className="glass-sheet gold-frame modal-pop-in w-full max-w-sm rounded-t-3xl rounded-b-none sm:rounded-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] font-sans-ui space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ios-drag-handle" aria-hidden="true" />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  添加到手机桌面 · 全屏畅玩
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInstallGuideOpen(false)}
                className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="关闭引导"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              将《凡人百世书》添加到主屏幕后，可隐藏浏览器上下栏，获得接近原生 App 的沉浸体验。
            </p>
            <ol className="space-y-2 text-xs text-[var(--text-primary)]">
              <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <span className="shrink-0 w-5 h-5 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] text-[11px] font-bold flex items-center justify-center">
                  1
                </span>
                <span className="leading-snug">
                  点击浏览器菜单（Safari 为底部分享按钮，Chrome 为右上角 <strong>⋮</strong>）。
                </span>
              </li>
              <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <span className="shrink-0 w-5 h-5 rounded-full bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] text-[11px] font-bold flex items-center justify-center">
                  2
                </span>
                <span className="leading-snug">
                  选择<strong>「添加到主屏幕」</strong>或<strong>「安装应用」</strong>即可从桌面全屏打开。
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setInstallGuideOpen(false)}
              className="w-full py-2.5 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold"
            >
              知道了
            </button>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 modal-backdrop-blur p-5"
          role="dialog"
          aria-modal="true"
          aria-label="删除存档确认"
          onClick={() => setDeleteTargetId(null)}
        >
          <div
            className="glass-sheet gold-frame modal-pop-in w-full max-w-sm rounded-[22px] p-5 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ios-drag-handle mb-3" aria-hidden="true" />
            <div className="mx-auto mb-3 seal-stamp w-11 h-11 rounded-md flex items-center justify-center text-lg font-bold">
              焚
            </div>
            <h3 className="text-lg font-bold tracking-wider text-[var(--text-primary)] mb-2">
              焚去此卷旧存档？
            </h3>
            <div className="rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] px-3 py-2.5 mb-3 font-sans-ui text-xs text-[var(--text-secondary)] space-y-1">
              <div className="text-sm font-bold text-[var(--text-primary)] break-words">
                {deleteTarget.title}
              </div>
              <div>
                第 {deleteTarget.state.lifeNumber} 世 ·{' '}
                <span className="text-[var(--accent-gold)]">{deleteTarget.state.realm}</span>
              </div>
            </div>
            <p className="text-xs font-sans-ui text-[var(--text-muted)] mb-4">
              长按 1.4 秒「焚去此卷」彻底删除，提前松手自动取消；如需保留可先导出 JSON 存档。
            </p>
            <div className="grid grid-cols-[1fr_1.6fr] gap-2.5 font-sans-ui items-center">
              <button
                type="button"
                onClick={() => setDeleteTargetId(null)}
                className="h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] text-sm font-medium"
              >
                取消
              </button>
              <HoldButton
                holdTime={1400}
                releaseTime={240}
                resetAfter={600}
                doneLabel="已焚去"
                backgroundColor="var(--accent-seal-soft)"
                fillColor="var(--accent-seal)"
                textColor="var(--accent-seal)"
                fillTextColor="#ffffff"
                size="md"
                radius={12}
                wave={true}
                glow={true}
                className="w-full justify-center font-bold border border-[var(--accent-seal)]/45"
                onHold={() => {
                  onDeleteSave(deleteTarget.id);
                  setDeleteTargetId(null);
                }}
              >
                长按焚去此卷
              </HoldButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
