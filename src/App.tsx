import React, { useEffect, useState } from 'react';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { CharacterCreation } from './components/CharacterCreation';
import { GamePlay } from './components/GamePlay';
import { HomeLobby } from './components/HomeLobby';
import {
  loadAchievementStore,
  saveAchievementStore,
  type AchievementStore,
} from './services/achievements';
import { audioEngine, DEFAULT_AUDIO_CONFIG } from './services/audioEngine';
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
  const [activeSaveId, setActiveSaveId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('lobby');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'imageGen' | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'ink' ? '#0d0b0a' : '#f2eadb');
    }
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveSaveSlots(saves);
  }, [saves]);

  useEffect(() => {
    saveAchievementStore(achievementStore);
  }, [achievementStore]);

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
    setActiveSaveId(newSave.id);
    setView('play');
  };

  const handleUpdateSave = (next: SaveSlot) => {
    setSaves((prev) =>
      prev
        .map((item) => (item.id === next.id ? next : item))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    );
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
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => {
            setSettingsInitialSection(null);
            setSettingsOpen(true);
          }}
          onStartNew={() => setView('create')}
          onContinueSave={(id) => {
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
