import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

interface SseChunkEvent {
  requestId: string;
  line: string;
}

interface SseDoneEvent {
  requestId: string;
  aborted?: boolean;
}

interface SseErrorEvent {
  requestId: string;
  status?: number;
  statusText?: string;
  body?: string;
  message?: string;
  networkError?: boolean;
}

interface NativeSsePlugin {
  startStream(options: {
    requestId: string;
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    connectTimeout?: number;
    readTimeout?: number;
  }): Promise<void>;
  abortStream(options: { requestId: string }): Promise<void>;
  addListener(eventName: 'sseChunk', listenerFunc: (event: SseChunkEvent) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'sseDone', listenerFunc: (event: SseDoneEvent) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'sseError', listenerFunc: (event: SseErrorEvent) => void): Promise<PluginListenerHandle>;
}

const NativeSse = registerPlugin<NativeSsePlugin>('NativeSse');

export class NativeSseHttpError extends Error {
  status: number;
  statusText: string;
  body: string;
  networkError: boolean;

  constructor(status: number, statusText: string, body: string, networkError = false, message?: string) {
    super(message || `HTTP ${status} ${statusText}`.trim());
    this.name = 'NativeSseHttpError';
    this.status = status;
    this.statusText = statusText;
    this.body = body;
    this.networkError = networkError;
  }
}

export function isNativeSseAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSse');
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

let requestSeq = 0;

export interface NativeSseStreamInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  connectTimeout?: number;
  readTimeout?: number;
}

export async function streamViaNativeSse(
  url: string,
  init: NativeSseStreamInit,
  onLine: (line: string) => void
): Promise<void> {
  if (init.signal?.aborted) {
    throw createAbortError();
  }

  const requestId = `sse-${Date.now()}-${++requestSeq}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const handles: PluginListenerHandle[] = [];

    const cleanup = () => {
      if (init.signal) {
        init.signal.removeEventListener('abort', onAbort);
      }
      while (handles.length > 0) {
        const h = handles.pop();
        void h?.remove().catch(() => {});
      }
    };

    const finishResolve = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      if (settled) return;
      void NativeSse.abortStream({ requestId }).catch(() => {});
      finishReject(createAbortError());
    };

    if (init.signal) {
      init.signal.addEventListener('abort', onAbort, { once: true });
    }

    Promise.all([
      NativeSse.addListener('sseChunk', (ev) => {
        if (settled || ev.requestId !== requestId) return;
        try {
          onLine(ev.line ?? '');
        } catch (cbErr) {
          void NativeSse.abortStream({ requestId }).catch(() => {});
          finishReject(cbErr);
        }
      }),
      NativeSse.addListener('sseDone', (ev) => {
        if (settled || ev.requestId !== requestId) return;
        if (ev.aborted || init.signal?.aborted) {
          finishReject(createAbortError());
        } else {
          finishResolve();
        }
      }),
      NativeSse.addListener('sseError', (ev) => {
        if (settled || ev.requestId !== requestId) return;
        if (init.signal?.aborted) {
          finishReject(createAbortError());
          return;
        }
        if (!ev.networkError && typeof ev.status === 'number' && ev.status > 0) {
          finishReject(
            new NativeSseHttpError(ev.status, ev.statusText ?? '', ev.body ?? '', false, ev.message)
          );
          return;
        }
        finishReject(new Error(ev.message || '原生流式连接中断或网络异常'));
      }),
    ])
      .then((added) => {
        handles.push(...added);
        if (settled || init.signal?.aborted) {
          onAbort();
          return;
        }
        return NativeSse.startStream({
          requestId,
          url,
          method: init.method ?? 'POST',
          headers: init.headers,
          body: init.body,
          connectTimeout: init.connectTimeout,
          readTimeout: init.readTimeout,
        });
      })
      .catch((startErr) => {
        finishReject(startErr);
      });
  });
}
