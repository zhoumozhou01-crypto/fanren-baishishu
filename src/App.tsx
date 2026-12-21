import React, { useEffect, useState } from 'react';
import { ApiSettingsModal } from './components/ApiSettingsModal';
import { CharacterCreation } from './components/CharacterCreation';
import { GamePlay } from './components/GamePlay';
import { HomeLobby } from './components/HomeLobby';
import { deleteMemoriesBySaveId } from './services/memoryDb';
import {
  loadApiConfig,
  loadSaveSlots,
  loadTheme,
  saveApiConfig,
  saveSaveSlots,
  saveTheme,
} from './services/storage';
import type { ApiConfig, SaveSlot, ThemeMode } from './types/game';

type ViewMode = 'lobby' | 'create' | 'play';

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => loadApiConfig());
  const [saves, setSaves] = useState<SaveSlot[]>(() => loadSaveSlots());
  const [activeSaveId, setActiveSaveId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('lobby');
  const [settingsOpen, setSettingsOpen] = useState(false);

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

  const activeSave = saves.find((s) => s.id === activeSaveId) ?? null;

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'ink' ? 'paper' : 'ink'));
  };

  const handleSaveApiConfig = (next: ApiConfig) => {
    setApiConfig(next);
    saveApiConfig(next);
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
      {view === 'lobby' && (
        <HomeLobby
          saves={saves}
          apiConfig={apiConfig}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => setSettingsOpen(true)}
          onStartNew={() => setView('create')}
          onContinueSave={(id) => {
            setActiveSaveId(id);
            setView('play');
          }}
          onDeleteSave={handleDeleteSave}
          onRenameSave={handleRenameSave}
          onImportSave={handleImportSave}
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
          onToggleTheme={handleToggleTheme}
          onUpdateSave={handleUpdateSave}
          onBackHome={() => setView('lobby')}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      <ApiSettingsModal
        open={settingsOpen}
        config={apiConfig}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveApiConfig}
      />
    </>
  );
}

export default App;
