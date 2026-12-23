import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/game';

type BackHandler = () => boolean;

const backHandlers: BackHandler[] = [];

/**
 * 注册一个安卓返回键/侧滑拦截器（LIFO 后进先出）。
 * 返回 true 表示已消费（例如关闭了当前弹窗/抽屉），不再继续向下传递。
 */
export function registerBackHandler(handler: BackHandler): () => void {
  backHandlers.push(handler);
  return () => {
    const idx = backHandlers.lastIndexOf(handler);
    if (idx >= 0) backHandlers.splice(idx, 1);
  };
}

/** 同步原生沉浸式透明状态栏样式 */
export async function syncNativeStatusBar(theme: ThemeMode): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: true });
    await StatusBar.setBackgroundColor({ color: '#00000000' });
    await StatusBar.setStyle({
      style: theme === 'ink' ? Style.Dark : Style.Light,
    });
  } catch {
    // Ignore on platforms where StatusBar plugin is unavailable
  }
}

export interface BackButtonControllerOptions {
  getView: () => 'lobby' | 'create' | 'play';
  goLobby: () => void;
  onShowExitToast: (message: string) => void;
}

/**
 * 在 Capacitor 原生端监听安卓返回键/全面屏侧滑：
 * 1. 若有弹窗/抽屉打开，优先关闭最顶层弹窗；
 * 2. 若在游玩页或创角页，返回首页大厅；
 * 3. 若在首页大厅，2 秒内连按两次才退出 App，首次触发轻提示。
 */
export function setupNativeBackButton(options: BackButtonControllerOptions): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};

  let lastLobbyBackAt = 0;
  let removed = false;
  let handlePromise = CapApp.addListener('backButton', () => {
    // 1. 优先关闭任意已打开的弹窗/抽屉（按注册顺序逆序）
    for (let i = backHandlers.length - 1; i >= 0; i--) {
      try {
        if (backHandlers[i]()) {
          return;
        }
      } catch {
        // Ignore handler errors and continue
      }
    }

    // 2. 游玩页或创角页返回首页大厅
    const currentView = options.getView();
    if (currentView === 'play' || currentView === 'create') {
      options.goLobby();
      return;
    }

    // 3. 首页大厅：2 秒内连按两次才退出
    const now = Date.now();
    if (now - lastLobbyBackAt <= 2000) {
      void CapApp.exitApp();
      return;
    }
    lastLobbyBackAt = now;
    options.onShowExitToast('再滑一次退出百世书');
  });

  return () => {
    if (removed) return;
    removed = true;
    void handlePromise.then((h) => h.remove()).catch(() => {});
  };
}
