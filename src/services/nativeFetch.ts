import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface NativeFallbackOptions {
  /** Set true when downloading binary resources (e.g. generated images) */
  binary?: boolean;
  /** Native Android connect timeout in ms (default 20000) */
  connectTimeout?: number;
  /** Native Android read timeout in ms (default 120000 for long LLM replies) */
  readTimeout?: number;
}

function normalizeHeaders(headersInit?: HeadersInit): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headersInit) return result;
  if (headersInit instanceof Headers) {
    headersInit.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }
  if (Array.isArray(headersInit)) {
    for (const [key, value] of headersInit) {
      result[key] = value;
    }
    return result;
  }
  for (const [key, value] of Object.entries(headersInit)) {
    if (value !== undefined) result[key] = String(value);
  }
  return result;
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  );
}

function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64;
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * 直接通过 CapacitorHttp.request 走安卓原生网络层发起请求（绕过 WebView CORS 限制），
 * 并转换为标准 Response 对象返回。
 */
export async function requestViaCapacitorHttp(
  url: string,
  init?: RequestInit,
  options?: NativeFallbackOptions
): Promise<Response> {
  const headers = normalizeHeaders(init?.headers);
  const method = (init?.method ?? 'GET').toUpperCase();
  let data: unknown = undefined;
  if (typeof init?.body === 'string') {
    const contentType = Object.entries(headers).find(
      ([k]) => k.toLowerCase() === 'content-type'
    )?.[1];
    if (contentType && contentType.toLowerCase().includes('application/json')) {
      try {
        data = JSON.parse(init.body);
      } catch {
        data = init.body;
      }
    } else {
      data = init.body;
    }
  }

  const nativeReq = CapacitorHttp.request({
    url,
    method,
    headers,
    data,
    connectTimeout: options?.connectTimeout ?? 20000,
    readTimeout: options?.readTimeout ?? 120000,
    responseType: options?.binary ? 'blob' : 'text',
  });

  const signal = init?.signal;
  const nativeRes = signal
    ? await new Promise<Awaited<typeof nativeReq>>((resolve, reject) => {
        const onAbort = () => {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          reject(abortErr);
        };
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
        nativeReq.then(
          (res) => {
            signal.removeEventListener('abort', onAbort);
            resolve(res);
          },
          (reqErr) => {
            signal.removeEventListener('abort', onAbort);
            reject(reqErr);
          }
        );
      })
    : await nativeReq;

  const respHeaders = new Headers();
  if (nativeRes.headers) {
    for (const [k, v] of Object.entries(nativeRes.headers)) {
      if (typeof v === 'string') {
        try {
          respHeaders.set(k, v);
        } catch {
          // Skip invalid header names/values
        }
      }
    }
  }

  const status = typeof nativeRes.status === 'number' && nativeRes.status >= 200 ? nativeRes.status : 500;

  if (options?.binary) {
    const contentType = respHeaders.get('content-type') || 'image/png';
    const bytes =
      typeof nativeRes.data === 'string'
        ? base64ToUint8Array(nativeRes.data)
        : new Uint8Array(0);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: contentType });
    return new Response(blob, { status, headers: respHeaders });
  }

  const bodyText =
    typeof nativeRes.data === 'string'
      ? nativeRes.data
      : nativeRes.data == null
        ? ''
        : JSON.stringify(nativeRes.data);

  return new Response(bodyText, { status, headers: respHeaders });
}

/**
 * 保留浏览器原生 fetch 优先；仅当处于 Capacitor 原生环境且普通 fetch 失败（如 CORS 跨域报错）时，
 * 自动回退走 CapacitorHttp.request 原生网络层。
 */
export async function fetchWithNativeFallback(
  url: string,
  init?: RequestInit,
  options?: NativeFallbackOptions
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (!Capacitor.isNativePlatform() || init?.signal?.aborted || isAbortError(err)) {
      throw err;
    }
    return requestViaCapacitorHttp(url, init, options);
  }
}
