package com.fanren.baishishu;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "NativeSse")
public class NativeSsePlugin extends Plugin {
    private static final int MAX_ERROR_BODY_BYTES = 65536;

    private final ConcurrentHashMap<String, HttpURLConnection> activeConnections = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AtomicBoolean> canceledFlags = new ConcurrentHashMap<>();
    private final ExecutorService executor = Executors.newCachedThreadPool();

    @PluginMethod
    public void startStream(PluginCall call) {
        final String requestId = call.getString("requestId");
        final String urlString = call.getString("url");
        if (requestId == null || requestId.isEmpty() || urlString == null || urlString.isEmpty()) {
            call.reject("Missing required requestId or url");
            return;
        }

        final String method = call.getString("method", "POST");
        final JSObject headers = call.getObject("headers", new JSObject());
        final String body = call.getString("body", "");
        final int connectTimeout = call.getInt("connectTimeout", 20000);
        final int readTimeout = call.getInt("readTimeout", 120000);

        final AtomicBoolean canceled = new AtomicBoolean(false);
        canceledFlags.put(requestId, canceled);

        executor.execute(() -> runStream(requestId, urlString, method, headers, body, connectTimeout, readTimeout, canceled));
        call.resolve();
    }

    @PluginMethod
    public void abortStream(PluginCall call) {
        final String requestId = call.getString("requestId");
        if (requestId != null && !requestId.isEmpty()) {
            AtomicBoolean canceled = canceledFlags.get(requestId);
            if (canceled != null) {
                canceled.set(true);
            }
            final HttpURLConnection conn = activeConnections.remove(requestId);
            if (conn != null) {
                executor.execute(() -> {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                        // ignore disconnect errors
                    }
                });
            }
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        for (AtomicBoolean flag : canceledFlags.values()) {
            flag.set(true);
        }
        for (HttpURLConnection conn : activeConnections.values()) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
                // ignore
            }
        }
        activeConnections.clear();
        canceledFlags.clear();
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    private void runStream(
        String requestId,
        String urlString,
        String method,
        JSObject headers,
        String body,
        int connectTimeout,
        int readTimeout,
        AtomicBoolean canceled
    ) {
        HttpURLConnection conn = null;
        BufferedReader reader = null;
        OutputStream out = null;
        try {
            if (canceled.get()) {
                emitDone(requestId, true);
                return;
            }

            URL url = new URL(urlString);
            conn = (HttpURLConnection) url.openConnection();
            activeConnections.put(requestId, conn);

            if (canceled.get()) {
                emitDone(requestId, true);
                return;
            }

            conn.setRequestMethod(method != null && !method.isEmpty() ? method : "POST");
            conn.setConnectTimeout(connectTimeout);
            conn.setReadTimeout(readTimeout);
            conn.setDoInput(true);
            conn.setUseCaches(false);

            boolean hasAccept = false;
            boolean hasAcceptEncoding = false;
            if (headers != null) {
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    String value = headers.getString(key);
                    if (key != null && value != null) {
                        if ("accept".equalsIgnoreCase(key)) hasAccept = true;
                        if ("accept-encoding".equalsIgnoreCase(key)) hasAcceptEncoding = true;
                        conn.setRequestProperty(key, value);
                    }
                }
            }
            if (!hasAccept) {
                conn.setRequestProperty("Accept", "text/event-stream");
            }
            if (!hasAcceptEncoding) {
                // Prevent transparent gzip buffering from delaying SSE chunk delivery
                conn.setRequestProperty("Accept-Encoding", "identity");
            }

            if (body != null && !body.isEmpty()) {
                byte[] bodyBytes = body.getBytes(StandardCharsets.UTF_8);
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(bodyBytes.length);
                out = conn.getOutputStream();
                out.write(bodyBytes);
                out.flush();
                out.close();
                out = null;
            }

            if (canceled.get()) {
                emitDone(requestId, true);
                return;
            }

            int status = conn.getResponseCode();
            String statusText = conn.getResponseMessage() != null ? conn.getResponseMessage() : "";

            if (status < 200 || status >= 300) {
                InputStream errStream = conn.getErrorStream();
                if (errStream == null) {
                    try {
                        errStream = conn.getInputStream();
                    } catch (Exception ignored) {
                        errStream = null;
                    }
                }
                String errBody = readLimitedUtf8(errStream, MAX_ERROR_BODY_BYTES);
                if (!canceled.get()) {
                    JSObject errPayload = new JSObject();
                    errPayload.put("requestId", requestId);
                    errPayload.put("status", status);
                    errPayload.put("statusText", statusText);
                    errPayload.put("body", errBody);
                    errPayload.put("networkError", false);
                    notifyListeners("sseError", errPayload);
                } else {
                    emitDone(requestId, true);
                }
                return;
            }

            reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
            String line;
            while (!canceled.get() && (line = reader.readLine()) != null) {
                JSObject chunkPayload = new JSObject();
                chunkPayload.put("requestId", requestId);
                chunkPayload.put("line", line);
                notifyListeners("sseChunk", chunkPayload);
            }

            emitDone(requestId, canceled.get());
        } catch (Exception e) {
            if (canceled.get()) {
                emitDone(requestId, true);
            } else {
                JSObject errPayload = new JSObject();
                errPayload.put("requestId", requestId);
                errPayload.put("status", 0);
                errPayload.put("statusText", "");
                errPayload.put("body", "");
                errPayload.put("message", e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
                errPayload.put("networkError", true);
                notifyListeners("sseError", errPayload);
            }
        } finally {
            activeConnections.remove(requestId);
            canceledFlags.remove(requestId);
            if (out != null) {
                try {
                    out.close();
                } catch (Exception ignored) {
                }
            }
            if (reader != null) {
                try {
                    reader.close();
                } catch (Exception ignored) {
                }
            }
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void emitDone(String requestId, boolean aborted) {
        JSObject donePayload = new JSObject();
        donePayload.put("requestId", requestId);
        donePayload.put("aborted", aborted);
        notifyListeners("sseDone", donePayload);
    }

    private static String readLimitedUtf8(InputStream in, int maxBytes) {
        if (in == null) return "";
        try (InputStream stream = in; ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int total = 0;
            int n;
            while ((n = stream.read(buf)) != -1) {
                int toWrite = Math.min(n, maxBytes - total);
                if (toWrite > 0) {
                    baos.write(buf, 0, toWrite);
                    total += toWrite;
                }
                if (total >= maxBytes) break;
            }
            return new String(baos.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception ignored) {
            return "";
        }
    }
}
