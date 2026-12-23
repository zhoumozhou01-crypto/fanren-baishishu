import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater, type BundleInfo } from '@capgo/capacitor-updater';
import { fetchWithNativeFallback } from './nativeFetch';

export const APP_BUNDLE_VERSION = import.meta.env.VITE_APP_BUNDLE_VERSION || 'local-dev';
export const OTA_MANIFEST_URL =
  'https://github.com/zhoumozhou01-crypto/fanren-baishishu/releases/download/android-latest/ota-manifest.json';
const GITHUB_RELEASE_API_URL =
  'https://api.github.com/repos/zhoumozhou01-crypto/fanren-baishishu/releases/tags/android-latest';

export interface OtaManifest {
  version: string;
  commit?: string;
  builtAt?: string;
  url: string;
  checksum: string;
  notes?: string;
}

export type OtaStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'up-to-date' | 'error';

export interface OtaState {
  status: OtaStatus;
  currentVersion: string;
  latestVersion?: string;
  notes?: string;
  message?: string;
  readyBundle?: BundleInfo | null;
}

type OtaListener = (state: OtaState) => void;

let state: OtaState = {
  status: 'idle',
  currentVersion: APP_BUNDLE_VERSION,
  readyBundle: null,
};

const listeners = new Set<OtaListener>();
let initialized = false;
let inFlightCheck: Promise<OtaState> | null = null;

function emit(patch: Partial<OtaState>): OtaState {
  state = { ...state, ...patch };
  for (const fn of listeners) {
    try {
      fn(state);
    } catch {
      // Ignore listener errors
    }
  }
  return state;
}

export function getOtaState(): OtaState {
  return state;
}

export function subscribeOtaState(listener: OtaListener): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

export async function getRunningBundleVersion(): Promise<string> {
  if (!Capacitor.isNativePlatform()) return APP_BUNDLE_VERSION;
  try {
    const current = await CapacitorUpdater.current();
    const activeVersion = current?.bundle?.version?.trim();
    if (activeVersion && current?.bundle?.id && current.bundle.id !== 'builtin') {
      return activeVersion;
    }
  } catch {
    // Fall back to embedded Vite version
  }
  return APP_BUNDLE_VERSION;
}

async function cleanupOldBundles(keepIds: Set<string>): Promise<void> {
  try {
    const { bundles } = await CapacitorUpdater.list();
    for (const b of bundles) {
      if (!b?.id || b.id === 'builtin' || keepIds.has(b.id)) continue;
      await CapacitorUpdater.delete({ id: b.id }).catch(() => {});
    }
  } catch {
    // Non-fatal cleanup error
  }
}

function formatShortError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '网络异常';
  return cleaned.length > 60 ? cleaned.slice(0, 60) + '…' : cleaned;
}

async function fetchOtaManifest(): Promise<OtaManifest> {
  let primaryErr: unknown = null;
  try {
    const resp = await fetchWithNativeFallback(OTA_MANIFEST_URL + '?t=' + Date.now(), {
      method: 'GET',
      cache: 'no-store',
    });
    if (!resp.ok) throw new Error('manifest HTTP ' + resp.status);
    const text = await resp.text();
    const parsed = JSON.parse(text) as Partial<OtaManifest>;
    const version = typeof parsed.version === 'string' ? parsed.version.trim() : '';
    const url = typeof parsed.url === 'string' ? parsed.url.trim() : '';
    const checksum = typeof parsed.checksum === 'string' ? parsed.checksum.trim() : '';
    if (version && url && checksum) {
      return {
        version,
        url,
        checksum,
        commit: parsed.commit,
        builtAt: parsed.builtAt,
        notes: parsed.notes,
      };
    }
    primaryErr = new Error('manifest 缺少 checksum 或版本字段');
  } catch (err) {
    primaryErr = err;
  }

  // 回退：通过 GitHub Releases API 获取 zip 资产的 browser_download_url 与 sha256 digest
  const apiResp = await fetchWithNativeFallback(GITHUB_RELEASE_API_URL, {
    method: 'GET',
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  });
  if (!apiResp.ok) {
    throw primaryErr ?? new Error('GitHub API HTTP ' + apiResp.status);
  }
  const rel = JSON.parse(await apiResp.text()) as {
    body?: string;
    assets?: Array<{ name?: string; browser_download_url?: string; digest?: string; updated_at?: string }>;
  };
  const zipAsset = rel.assets?.find((a) => a.name === 'fanren-baishishu-web-bundle.zip');
  const url = zipAsset?.browser_download_url?.trim() || '';
  const digestRaw = zipAsset?.digest?.trim() || '';
  const checksum = digestRaw.startsWith('sha256:') ? digestRaw.slice(7).trim() : digestRaw;
  const verMatch = rel.body?.match(/v\d+-[0-9a-f]{7}/i);
  const version = verMatch ? verMatch[0] : (zipAsset?.updated_at ?? '');
  if (!version || !url || !checksum) {
    throw primaryErr ?? new Error('未能解析最新 OTA 版本信息');
  }
  return { version, url, checksum };
}

/**
 * 在 Capacitor 原生端启动时必须立即调用 notifyAppReady()，
 * 防止 @capgo/capacitor-updater 误判启动失败而回滚；
 * 并在 2.5 秒后静默检查一次 GitHub Releases 热更新。
 */
export function initOtaOnStartup(): void {
  if (initialized || !Capacitor.isNativePlatform()) return;
  initialized = true;

  void CapacitorUpdater.notifyAppReady().catch(() => {});
  void getRunningBundleVersion().then((v) => {
    emit({ currentVersion: v });
  });

  window.setTimeout(() => {
    void checkForOtaUpdate({ silent: true });
  }, 2500);
}

export async function checkForOtaUpdate(options?: { silent?: boolean }): Promise<OtaState> {
  const silent = Boolean(options?.silent);
  if (!Capacitor.isNativePlatform()) {
    return state;
  }
  if (inFlightCheck) return inFlightCheck;

  inFlightCheck = (async () => {
    const runningVersion = await getRunningBundleVersion();
    if (state.status === 'ready' && state.readyBundle) {
      return emit({ currentVersion: runningVersion });
    }
    if (!silent) {
      emit({ status: 'checking', currentVersion: runningVersion, message: '正在检查新版本…' });
    }

    try {
      const manifest = await fetchOtaManifest();
      const remoteVersion = manifest.version;

      // 与当前运行版本、内嵌版本比对，避免重复下载
      if (remoteVersion === runningVersion || remoteVersion === APP_BUNDLE_VERSION) {
        return emit({
          status: silent ? 'idle' : 'up-to-date',
          currentVersion: runningVersion,
          latestVersion: remoteVersion,
          message: silent ? undefined : '已是最新版本',
        });
      }

      emit({
        status: 'downloading',
        currentVersion: runningVersion,
        latestVersion: remoteVersion,
        notes: manifest.notes,
        message: '正在下载新版本（' + remoteVersion + '）…',
      });

      const downloaded = await CapacitorUpdater.download({
        url: manifest.url,
        version: remoteVersion,
        checksum: manifest.checksum,
      });
      await CapacitorUpdater.next({ id: downloaded.id });

      const keepIds = new Set<string>([downloaded.id]);
      try {
        const cur = await CapacitorUpdater.current();
        if (cur?.bundle?.id) keepIds.add(cur.bundle.id);
      } catch {
        // Ignore
      }
      void cleanupOldBundles(keepIds);

      return emit({
        status: 'ready',
        currentVersion: runningVersion,
        latestVersion: remoteVersion,
        notes: manifest.notes,
        readyBundle: downloaded,
        message: '新版本已就绪，点击立即生效',
      });
    } catch (err) {
      if (silent) {
        return emit({ status: 'idle', currentVersion: runningVersion });
      }
      return emit({
        status: 'error',
        currentVersion: runningVersion,
        message: '检查失败：' + formatShortError(err),
      });
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export async function applyReadyOtaUpdate(): Promise<void> {
  if (!Capacitor.isNativePlatform() || !state.readyBundle?.id) return;
  try {
    await CapacitorUpdater.set({ id: state.readyBundle.id });
  } catch (err) {
    emit({
      status: 'error',
      message: '应用更新失败（' + formatShortError(err) + '），请重启 App 后自动生效',
    });
  }
}
