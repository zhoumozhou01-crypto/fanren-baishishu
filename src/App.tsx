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
import {
  loadApiConfig,
  loadSaveSlots,
  loadTheme,
  saveApiConfig,
  saveSaveSlots,
  saveTheme,
} from './services/storage';
import type { ApiConfig, AudioConfig, SaveSlot, ThemeMode } from './types/game';

type ViewMode = 'lobby' | 'create' | 'play';

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => loadApiConfig());
  const [saves, setSaves] = useState<SaveSlot[]>(() => loadSaveSlots());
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

  useEffect(() => {
    saveSaveSlots(saves);
  }, [saves]);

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
    setSaves((prev) => prev.filter((item) => item.id !== id));
    void deleteMemoriesBySaveId(id);
    void deletePortraitsBySaveId(id);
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
