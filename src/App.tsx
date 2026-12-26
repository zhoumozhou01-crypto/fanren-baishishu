import React, { useEffect, useRef, useState } from 'react';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { CharacterCreation } from './components/CharacterCreation';
import { GamePlay } from './components/GamePlay';
import { HomeLobby } from './components/HomeLobby';
import {
  loadAchievementStore,
  saveAchievementStore,
  type AchievementStore,
} from './services/achievements';
import {
  loadCodexStore,
  saveCodexStore,
  scanAndRecordCodexFromAllSaves,
  scanAndRecordCodexFromSave,
  type CodexStore,
} from './services/codex';
import { audioEngine, DEFAULT_AUDIO_CONFIG } from './services/audioEngine';
import { registerBackHandler, setupNativeBackButton, syncNativeStatusBar } from './services/nativeBridge';
import {
  applyReadyOtaUpdate,
  getOtaState,
  initOtaOnStartup,
  subscribeOtaState,
  type OtaState,
} from './services/otaUpdater';
import { deleteMemoriesBySaveId } from './services/memoryDb';
import { deletePortraitsBySaveId } from './services/portraitDb';
import { deleteTurnVectorsBySaveId } from './services/turnVectorDb';
import {
  loadApiConfig,
  hydrateSaveSlots,
  loadSaveSlots,
  loadTheme,
  persistSaveSlots,
  saveApiConfig,
  saveTheme,
} from './services/storage';
import type { ApiConfig, AudioConfig, SaveSlot, ThemeMode } from './types/game';

type ViewMode = 'lobby' | 'create' | 'play';

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => loadApiConfig());
  // 先用 localStorage 镜像同步显示，避免启动时大厅空白；随后从 IndexedDB 主存储读取/迁移
  const [saves, setSaves] = useState<SaveSlot[]>(() => loadSaveSlots());
  const [savesHydrated, setSavesHydrated] = useState(false);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const savesRef = useRef<SaveSlot[]>(saves);
  savesRef.current = saves;
  const bootSavesRef = useRef<SaveSlot[]>(saves);
  const deletedBeforeHydrationRef = useRef<Set<string>>(new Set());
  const [achievementStore, setAchievementStore] = useState<AchievementStore>(() =>
    loadAchievementStore()
  );
  const [codexStore, setCodexStore] = useState<CodexStore>(() => loadCodexStore());
  const [activeSaveId, setActiveSaveId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('lobby');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'imageGen' | null>(null);
  const [exitToast, setExitToast] = useState<string | null>(null);
  const [otaState, setOtaState] = useState<OtaState>(() => getOtaState());
  const [otaBannerDismissed, setOtaBannerDismissed] = useState(false);
  const exitToastTimerRef = useRef<number | null>(null);
  const viewRef = useRef<ViewMode>(view);
  viewRef.current = view;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaThemes = document.querySelectorAll('meta[name="theme-color"]');
    metaThemes.forEach((meta) => {
      meta.setAttribute('content', theme === 'ink' ? '#0c0a09' : '#f2eadb');
    });
    saveTheme(theme);
    void syncNativeStatusBar(theme);
  }, [theme]);

  // Capacitor 原生端启动时通知 notifyAppReady 并静默检查 OTA 热更新
  useEffect(() => {
    initOtaOnStartup();
    return subscribeOtaState((next) => {
      setOtaState(next);
      if (next.status === 'ready') {
        setOtaBannerDismissed(false);
      }
    });
  }, []);

  // 安卓返回键 / 全面屏侧滑防误退
  useEffect(() => {
    const cleanup = setupNativeBackButton({
      getView: () => viewRef.current,
      goLobby: () => setView('lobby'),
      onShowExitToast: (message) => {
        setExitToast(message);
        if (exitToastTimerRef.current !== null) {
          window.clearTimeout(exitToastTimerRef.current);
        }
        exitToastTimerRef.current = window.setTimeout(() => {
          exitToastTimerRef.current = null;
          setExitToast(null);
        }, 2000);
      },
    });
    return () => {
      cleanup();
      if (exitToastTimerRef.current !== null) {
        window.clearTimeout(exitToastTimerRef.current);
      }
    };
  }, []);

  // 设置弹窗打开时优先由返回键关闭
  useEffect(() => {
    if (!settingsOpen) return;
    return registerBackHandler(() => {
      const prevAudio = apiConfig.audio ?? DEFAULT_AUDIO_CONFIG;
      audioEngine.setAmbient(prevAudio.ambient, prevAudio.volume);
      setSettingsOpen(false);
      return true;
    });
  }, [settingsOpen, apiConfig.audio]);

  useEffect(() => {
    document.documentElement.setAttribute('data-font', apiConfig.bodyFont === 'sans' ? 'sans' : 'serif');
  }, [apiConfig.bodyFont]);

  // 从 IndexedDB 读取存档；若 IndexedDB 为空而 localStorage 有旧存档，则无感复制过去（旧数据不删）
  useEffect(() => {
    let cancelled = false;
    hydrateSaveSlots()
      .then((res) => {
        if (cancelled) return;
        const current = savesRef.current;
        if (current === bootSavesRef.current) {
          setSaves(res.slots);
        } else {
          // 读取完成前玩家已经改过存档：以玩家的改动为准，并补回主存储里有、但镜像里没有的存档
          const currentIds = new Set(current.map((x) => x.id));
          const deleted = deletedBeforeHydrationRef.current;
          const missing = res.slots.filter((x) => !currentIds.has(x.id) && !deleted.has(x.id));
          if (missing.length > 0) {
            setSaves([...current, ...missing].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
          }
        }
        if (!res.idbAvailable) {
          setStorageWarning('存档主存储暂时不可用，目前仍使用旧的本地存储。存档较大时可能存不下，建议先导出备份。');
        }
        setSavesHydrated(true);
      })
      .catch(() => {
        if (cancelled) return;
        setSavesHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // 读取/迁移完成前不写回，避免用空列表或旧镜像覆盖 IndexedDB 里的存档
    if (!savesHydrated) return;
    let cancelled = false;
    void persistSaveSlots(saves).then((res) => {
      if (cancelled) return;
      if (!res.idbOk && !res.localOk) {
        setStorageWarning('存档保存失败：手机存储空间可能不足。请立即在大厅导出存档备份，以免丢失进度。');
      } else if (!res.idbOk) {
        setStorageWarning('存档主存储写入失败，目前只写进了旧的本地存储。存档较大时可能存不下，请尽快导出备份。');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [saves, savesHydrated]);

  useEffect(() => {
    saveAchievementStore(achievementStore);
  }, [achievementStore]);

  useEffect(() => {
    saveCodexStore(codexStore);
  }, [codexStore]);

  // 首次加载时静默扫描所有旧存档，将已有功法/随身物/地域一次性补录进万物图鉴
  useEffect(() => {
    if (saves.length === 0) return;
    setCodexStore((prev) => {
      const res = scanAndRecordCodexFromAllSaves(saves, prev);
      return res.newlyAdded.length > 0 ? res.nextStore : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recordSaveInCodex = (targetSave: SaveSlot) => {
    setCodexStore((prev) => {
      const res = scanAndRecordCodexFromSave(targetSave, prev);
      return res.newlyAdded.length > 0 ? res.nextStore : prev;
    });
  };

  const activeSave = saves.find((s) => s.id === activeSaveId) ?? null;

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'ink' ? 'paper' : 'ink'));
  };

  const handleSaveApiConfig = (next: ApiConfig) => {
    setApiConfig(next);
    saveApiConfig(next);
    const audio = next.audio ?? DEFAULT_AUDIO_CONFIG;
    audioEngine.setVolume(audio.volume);
  };

  const handleQuickToggleAudio = () => {
    const prevAudio: AudioConfig = apiConfig.audio ?? DEFAULT_AUDIO_CONFIG;
    const isCurrentlyOn = prevAudio.sfxEnabled || prevAudio.ambient !== 'off';
    const nextAudio: AudioConfig = isCurrentlyOn
      ? { ...prevAudio, sfxEnabled: false, ambient: 'off' }
      : { ...prevAudio, sfxEnabled: true };
    const nextCfg: ApiConfig = { ...apiConfig, audio: nextAudio };
    setApiConfig(nextCfg);
    saveApiConfig(nextCfg);
    audioEngine.setVolume(nextAudio.volume);
    if (isCurrentlyOn) {
      audioEngine.stopAmbient();
    } else {
      audioEngine.playJadeChime(true);
    }
  };

  const handleCreateComplete = (newSave: SaveSlot) => {
    setSaves((prev) => [newSave, ...prev]);
    recordSaveInCodex(newSave);
    setActiveSaveId(newSave.id);
    setView('play');
  };

  const handleUpdateSave = (next: SaveSlot) => {
    setSaves((prev) =>
      prev
        .map((item) => (item.id === next.id ? next : item))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    );
    recordSaveInCodex(next);
  };

  const handleDeleteSave = (id: string) => {
    if (!savesHydrated) deletedBeforeHydrationRef.current.add(id);
    setSaves((prev) => prev.filter((item) => item.id !== id));
    void deleteMemoriesBySaveId(id);
    void deletePortraitsBySaveId(id);
    void deleteTurnVectorsBySaveId(id);
    if (activeSaveId === id) {
      setActiveSaveId(null);
      setView('lobby');
    }
  };

  const handleRenameSave = (id: string, title: string) => {
    setSaves((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title, updatedAt: Date.now() } : item))
    );
  };

  const handleImportSave = (imported: SaveSlot) => {
    setSaves((prev) => [imported, ...prev]);
    recordSaveInCodex(imported);
  };

  return (
    <>
      <div
        className="app-stage min-h-dvh"
        data-modal-open={settingsOpen ? 'true' : 'false'}
      >
      {view === 'lobby' && (
        <HomeLobby
          saves={saves}
          apiConfig={apiConfig}
          theme={theme}
          achievementStore={achievementStore}
          codexStore={codexStore}
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => {
            setSettingsInitialSection(null);
            setSettingsOpen(true);
          }}
          onStartNew={() => setView('create')}
          onContinueSave={(id) => {
            const target = saves.find((s) => s.id === id);
            if (target) recordSaveInCodex(target);
            setActiveSaveId(id);
            setView('play');
          }}
          onDeleteSave={handleDeleteSave}
          onRenameSave={handleRenameSave}
          onImportSave={handleImportSave}
          onPlayPageTurn={() => audioEngine.playPageTurn(Boolean(apiConfig.audio?.sfxEnabled))}
        />
      )}

      {view === 'create' && (
        <CharacterCreation
          apiConfig={apiConfig}
          onCancel={() => setView('lobby')}
          onComplete={handleCreateComplete}
        />
      )}

      {view === 'play' && activeSave && (
        <GamePlay
          save={activeSave}
          apiConfig={apiConfig}
          theme={theme}
          achievementStore={achievementStore}
          codexStore={codexStore}
          onAchievementsChange={setAchievementStore}
          onToggleTheme={handleToggleTheme}
          onToggleAudio={handleQuickToggleAudio}
          onUpdateSave={handleUpdateSave}
          onBackHome={() => setView('lobby')}
          onOpenSettings={(section?: 'imageGen') => {
            setSettingsInitialSection(section ?? null);
            setSettingsOpen(true);
          }}
        />
      )}
      </div>

      {otaState.status === 'ready' && !otaBannerDismissed && (
        <div
          role="status"
          aria-live="polite"
          data-testid="ota-ready-banner"
          className="fixed left-1/2 -translate-x-1/2 bottom-[max(4.5rem,env(safe-area-inset-bottom))] z-[115] w-[calc(100%-2rem)] max-w-sm px-3.5 py-2.5 rounded-2xl bg-[var(--bg-surface)]/95 border border-[var(--accent-gold-border)] shadow-xl backdrop-blur-md font-sans-ui flex items-center justify-between gap-2.5"
        >
          <div className="min-w-0">
            <div className="text-xs font-bold text-[var(--accent-gold)] truncate">
              新版本已后台就绪{otaState.latestVersion ? `（${otaState.latestVersion}）` : ''}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] truncate">
              下次启动自动生效，或立即重启更新
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void applyReadyOtaUpdate()}
              className="px-2.5 py-1.5 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-[11px] font-bold whitespace-nowrap active:scale-[0.98] transition"
            >
              立即重启生效
            </button>
            <button
              type="button"
              onClick={() => setOtaBannerDismissed(true)}
              className="px-2 py-1.5 rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[11px] whitespace-nowrap"
            >
              稍后
            </button>
          </div>
        </div>
      )}

      {storageWarning && (
        <div
          role="alert"
          data-testid="storage-warning"
          className="fixed left-1/2 -translate-x-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-[125] w-[calc(100%-2rem)] max-w-sm px-3.5 py-2.5 rounded-2xl bg-[var(--bg-surface)]/95 border border-[var(--accent-seal)]/50 shadow-xl backdrop-blur-md font-sans-ui flex items-start gap-2"
        >
          <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-[var(--accent-seal)] break-words">{storageWarning}</p>
          <button
            type="button"
            onClick={() => setStorageWarning(null)}
            className="shrink-0 px-2 py-1 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[11px]"
          >
            知道了
          </button>
        </div>
      )}

      {exitToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 -translate-x-1/2 bottom-[max(2rem,env(safe-area-inset-bottom))] z-[120] px-4 py-2 rounded-full bg-[var(--bg-surface)]/95 border border-[var(--accent-gold-border)] text-[var(--text-primary)] text-xs font-sans-ui shadow-lg backdrop-blur-md pointer-events-none whitespace-nowrap"
        >
          {exitToast}
        </div>
      )}

      <ApiSettingsModal
        open={settingsOpen}
        initialSection={settingsInitialSection}
        config={apiConfig}
        onClose={() => {
          setSettingsOpen(false);
          setSettingsInitialSection(null);
        }}
        onSave={handleSaveApiConfig}
      />
    </>
  );
}

export default App;
