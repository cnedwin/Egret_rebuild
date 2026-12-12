// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.network;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.ByteBuffer;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;
import org.egret.runtime.player.ProjectHostServices;
import org.egret.runtime.player.ProjectHostServices.Reply;
import org.java_websocket.WebSocket;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.exceptions.InvalidDataException;
import org.java_websocket.exceptions.InvalidHandshakeException;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.drafts.Draft_6455;
import org.java_websocket.handshake.ServerHandshake;
import org.json.JSONException;
import org.json.JSONObject;

/** One optional, origin-restricted transport per game session. Register this handler as network.request. */
public final class PlayerNetwork implements ProjectHostServices.Handler, AutoCloseable {
    public static final String ACTION = "network.request";
    private static final int HTTP_BYTE_LIMIT = 4 * 1024 * 1024;
    private static final int WS_BYTE_LIMIT = 1024 * 1024;
    private static final int WS_TEXT_LIMIT = 256 * 1024;
    private static final int WS_QUEUE_LIMIT = 64;
    private static final int MAX_CONCURRENT_SOCKETS = 4;
    private static final int TIMEOUT_MS = 12000;
    private static final int CLOSE_TIMEOUT_MS = 2000;
    private static final Set<String> HTTP_METHODS = new HashSet<>(java.util.Arrays.asList("GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"));
    private static final Set<String> REQUEST_HEADERS = new HashSet<>(java.util.Arrays.asList("accept", "accept-language", "authorization",
        "cache-control", "if-match", "if-none-match", "if-modified-since", "if-unmodified-since", "x-request-id", "x-api-key"));
    private static final Set<String> FORBIDDEN_CUSTOM_HEADERS = new HashSet<>(java.util.Arrays.asList(
        "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port", "x-real-ip"));
    private static final String[] RESPONSE_HEADERS = {"content-type", "content-length", "content-language", "etag", "last-modified",
        "cache-control", "location", "retry-after", "www-authenticate"};
    private static final int HEADER_VALUE_LIMIT = 2048;
    private static final int HEADER_TOTAL_LIMIT = 4096;
    private final Set<String> origins = new HashSet<>();
    private final Set<Socket> liveTransports = new HashSet<>();
    private final LinkedHashMap<Integer, Socket> sockets = new LinkedHashMap<>();
    private final Set<HttpCall> requests = new HashSet<>();
    private final ThreadPoolExecutor http = new ThreadPoolExecutor(0, 4, 15, TimeUnit.SECONDS, new SynchronousQueue<>());
    private final ScheduledThreadPoolExecutor timers = new ScheduledThreadPoolExecutor(1);
    // A slow platform TLS disconnect must not postpone a close deadline.
    private final ScheduledThreadPoolExecutor closeTimers = new ScheduledThreadPoolExecutor(1);
    private int lastId;
    private boolean closed;

    public PlayerNetwork(Collection<String> allowedOrigins) {
        for (String value : allowedOrigins) {
            URI uri = URI.create(value);
            String enabledOrigin = origin(uri);
            if ((!uri.getRawPath().isEmpty() && !uri.getRawPath().equals("/")) || uri.getRawQuery() != null)
                throw new IllegalArgumentException("Expected a secure origin without a path or query");
            origins.add(enabledOrigin);
        }
        timers.setRemoveOnCancelPolicy(true);
        timers.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
        closeTimers.setRemoveOnCancelPolicy(true);
        closeTimers.setExecuteExistingDelayedTasksAfterShutdownPolicy(false);
    }

    private static String origin(URI uri) {
        String scheme = uri.getScheme();
        int port = uri.getPort();
        if (!("https".equals(scheme) || "wss".equals(scheme)) || uri.getHost() == null ||
            uri.getRawUserInfo() != null || uri.getRawFragment() != null || port == 0 || port > 65535 ||
            uri.getRawAuthority().endsWith(":")) throw new IllegalArgumentException("Expected a secure origin");
        return scheme + "://" + uri.getHost().toLowerCase(Locale.ROOT) + ":" + (port < 0 ? 443 : port);
    }

    private URI endpoint(String value, String scheme) {
        if (value.length() > 2048) throw new IllegalArgumentException("Invalid network endpoint");
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c <= 0x20 || c == '\\') throw new IllegalArgumentException("Invalid network endpoint");
        }
        URI uri = URI.create(value);
        if (!scheme.equals(uri.getScheme()) || !origins.contains(origin(uri)))
            throw new IllegalArgumentException("Network origin is not enabled");
        return uri;
    }

    private static String checkedHeader(Object value) {
        if (!(value instanceof String)) throw new IllegalArgumentException("Invalid HTTP header");
        String text = (String)value;
        if (text.length() > HEADER_VALUE_LIMIT || !text.matches("[ -~]*"))
            throw new IllegalArgumentException("Invalid or oversized HTTP header");
        return text;
    }

    private static boolean isAllowedRequestHeader(String name) {
        return REQUEST_HEADERS.contains(name) ||
            (name.length() <= 64 && name.matches("x-[a-z0-9-]+") && !FORBIDDEN_CUSTOM_HEADERS.contains(name));
    }

    private static Map<String, String> requestHeaders(JSONObject value) throws JSONException {
        Map<String, String> headers = new LinkedHashMap<>();
        if (!value.has("headers")) return headers;
        JSONObject source = value.getJSONObject("headers");
        int total = 0;
        for (Iterator<String> fields = source.keys(); fields.hasNext();) {
            String field = fields.next();
            String name = field.toLowerCase(Locale.ROOT);
            if (!isAllowedRequestHeader(name) || headers.containsKey(name))
                throw new IllegalArgumentException("Unsupported HTTP request header");
            String text = checkedHeader(source.get(field));
            total += name.length() + text.length();
            if (total > HEADER_TOTAL_LIMIT) throw new IllegalArgumentException("HTTP headers exceed limit");
            headers.put(name, text);
        }
        return headers;
    }

    private static JSONObject responseHeaders(HttpsURLConnection connection) throws JSONException {
        JSONObject headers = new JSONObject();
        int total = 0;
        for (String name : RESPONSE_HEADERS) {
            String field = connection.getHeaderField(name);
            if (field == null) continue;
            String text = checkedHeader(field);
            total += name.length() + text.length();
            if (total > HEADER_TOTAL_LIMIT) throw new IllegalArgumentException("HTTP headers exceed limit");
            headers.put(name, text);
        }
        return headers;
    }

    private static byte[] decode(String encoded, int limit) {
        if (encoded.length() > 4 * ((limit + 2) / 3)) throw new IllegalArgumentException("Payload exceeds limit");
        byte[] bytes = Base64.getDecoder().decode(encoded);
        if (bytes.length > limit) throw new IllegalArgumentException("Payload exceeds limit");
        return bytes;
    }

    private static String checkedSocketText(String text) {
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (Character.isHighSurrogate(c)) {
                if (i + 1 >= text.length() || !Character.isLowSurrogate(text.charAt(i + 1)))
                    throw new IllegalArgumentException("Unpaired surrogate in WebSocket text");
                i++;
            } else if (Character.isLowSurrogate(c)) {
                throw new IllegalArgumentException("Unpaired surrogate in WebSocket text");
            }
        }
        byte[] utf8 = text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        if (utf8.length > WS_TEXT_LIMIT) throw new IllegalArgumentException("WebSocket text exceeds limit");
        return text;
    }

    private static String data(String prefix, byte[] bytes) {
        return prefix + Base64.getEncoder().encodeToString(bytes) + "\"}";
    }

    private int activeSocketCount() {
        int active = 0;
        for (Socket item : sockets.values()) if (!item.ended) active++;
        return active;
    }

    private void trimEndedSockets() {
        Iterator<Map.Entry<Integer, Socket>> it = sockets.entrySet().iterator();
        while (sockets.size() >= 16 && it.hasNext()) {
            if (it.next().getValue().ended) it.remove();
        }
    }

    @Override public synchronized Runnable begin(String input, Reply reply) {
        if (closed) { reply.reject("NETWORK_SESSION_CLOSED"); return null; }
        try {
            JSONObject value = new JSONObject(input);
            String op = value.getString("op");
            if (op.equals("capabilities")) {
                reply.resolve("{\"httpMethods\":[\"GET\",\"HEAD\",\"POST\",\"PUT\",\"DELETE\",\"OPTIONS\"],\"httpHeaders\":true,\"webSocket\":true,\"webSocketRedirects\":\"reject\",\"maxHttpBytes\":" + HTTP_BYTE_LIMIT + ",\"maxWebSocketBytes\":" + WS_BYTE_LIMIT + ",\"maxConcurrentSockets\":" + MAX_CONCURRENT_SOCKETS + "}");
                return null;
            }
            if (op.equals("http")) {
                HttpCall request = new HttpCall(endpoint(value.getString("url"), "https"), value, reply);
                requests.add(request);
                try { request.work = http.submit(request); }
                catch (RejectedExecutionException busy) {
                    requests.remove(request);
                    reply.reject("NETWORK_BACKPRESSURE");
                    return null;
                }
                return request::cancel;
            }
            Object requestedId = value.get("id");
            if (!(requestedId instanceof Number)) throw new IllegalArgumentException();
            int id = ((Number) requestedId).intValue();
            if (id < 1 || id != ((Number) requestedId).doubleValue()) throw new IllegalArgumentException();
            if (op.equals("open")) {
                URI target = endpoint(value.getString("url"), "wss");
                boolean allowText = false;
                if (value.has("allowText")) {
                    Object flag = value.get("allowText");
                    if (!(flag instanceof Boolean)) throw new IllegalArgumentException();
                    allowText = (Boolean) flag;
                }
                if (id <= lastId || sockets.containsKey(id) || activeSocketCount() >= MAX_CONCURRENT_SOCKETS) {
                    reply.reject("NETWORK_SOCKET_BUSY");
                    return null;
                }
                if (liveTransports.size() >= MAX_CONCURRENT_SOCKETS * 2) { reply.reject("NETWORK_BACKPRESSURE"); return null; }
                trimEndedSockets();
                lastId = id;
                Socket next = new Socket(target, id, allowText, reply);
                sockets.put(id, next);
                liveTransports.add(next);
                next.deadline = timers.schedule(() -> {
                    synchronized (PlayerNetwork.this) {
                        if (sockets.get(id) == next && next.opening != null) next.release("NETWORK_TIMEOUT");
                    }
                }, TIMEOUT_MS, TimeUnit.MILLISECONDS);
                next.connect();
                return () -> {
                    synchronized (PlayerNetwork.this) {
                        if (sockets.get(id) == next) {
                            sockets.remove(id);
                            next.release("NETWORK_CANCELED");
                        }
                    }
                };
            }
            Socket current = sockets.get(id);
            if (op.equals("close")) {
                if (current != null && !current.ended) return current.closeExplicitly(reply);
                sockets.remove(id);
                reply.resolve("null");
                return null;
            }
            if (current == null || current.explicitlyClosed) { reply.reject("NETWORK_STALE_SOCKET"); return null; }
            if (op.equals("receive")) return current.receive(value.opt("ackSequence"), reply);
            if (op.equals("ack")) {
                if (current.acknowledge(value.getLong("sequence"), false, reply)) reply.resolve("null");
                return null;
            }
            if (op.equals("send")) {
                byte[] payload = decode(value.getString("body"), WS_BYTE_LIMIT);
                if (current.ended || current.closing || !current.isOpen()) reply.reject("NETWORK_SOCKET_CLOSED");
                else if (current.hasBufferedData()) reply.reject("NETWORK_BACKPRESSURE");
                else {
                    current.send(payload);
                    reply.resolve("null");
                }
                return null;
            }
            if (op.equals("sendText")) {
                if (!current.allowText) throw new IllegalArgumentException("WebSocket text disabled");
                String text = checkedSocketText(value.getString("text"));
                if (current.ended || current.closing || !current.isOpen()) reply.reject("NETWORK_SOCKET_CLOSED");
                else if (current.hasBufferedData()) reply.reject("NETWORK_BACKPRESSURE");
                else {
                    current.send(text);
                    reply.resolve("null");
                }
                return null;
            }
            reply.reject("NETWORK_UNKNOWN_OPERATION");
        } catch (JSONException | IllegalArgumentException invalid) { reply.reject("NETWORK_INVALID_REQUEST"); }
        return null;
    }

    private final class HttpCall implements Runnable {
        final URI endpoint;
        final String method, contentType;
        final Map<String, String> headers;
        final byte[] body;
        final Reply reply;
        HttpsURLConnection current;
        Future<?> work;
        boolean canceled;

        HttpCall(URI endpoint, JSONObject value, Reply reply) throws JSONException {
            this.endpoint = endpoint;
            this.reply = reply;
            method = value.optString("method", "GET");
            if (!HTTP_METHODS.contains(method)) throw new IllegalArgumentException();
            body = value.has("body") ? decode(value.getString("body"), HTTP_BYTE_LIMIT) : null;
            if (body != null && !method.equals("POST") && !method.equals("PUT")) throw new IllegalArgumentException();
            contentType = value.optString("contentType", "application/octet-stream");
            if (contentType.length() > 128 || !contentType.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+(?:;[ ]*[A-Za-z0-9.+-]+=[A-Za-z0-9.+-]+)*"))
                throw new IllegalArgumentException();
            headers = requestHeaders(value);
        }

        void cancel() {
            synchronized (PlayerNetwork.this) {
                if (canceled) return;
                canceled = true;
                requests.remove(this);
                if (work != null) work.cancel(true);
                if (current != null) {
                    HttpsURLConnection connection = current;
                    timers.execute(connection::disconnect);
                }
            }
        }

        @Override public void run() {
            HttpsURLConnection connection = null;
            try {
                connection = (HttpsURLConnection) endpoint.toURL().openConnection();
                synchronized (PlayerNetwork.this) {
                    if (canceled || closed) return;
                    current = connection;
                }
                connection.setConnectTimeout(TIMEOUT_MS);
                connection.setReadTimeout(TIMEOUT_MS);
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setRequestMethod(method);
                for (Map.Entry<String, String> field : headers.entrySet())
                    connection.setRequestProperty(field.getKey(), field.getValue());
                if (body != null) {
                    connection.setDoOutput(true);
                    connection.setRequestProperty("Content-Type", contentType);
                    connection.setFixedLengthStreamingMode(body.length);
                    try (OutputStream output = connection.getOutputStream()) { output.write(body); }
                }
                int status = connection.getResponseCode();
                byte[] bytes;
                if (status < 100 || status > 599) throw new IOException("Invalid HTTP response status");
                try (InputStream input = method.equals("HEAD") || status == 204 || status == 304 ? null :
                        status >= 400 ? connection.getErrorStream() : connection.getInputStream()) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] chunk = new byte[4096];
                    int count;
                    while (input != null && (count = input.read(chunk)) >= 0) {
                        if (out.size() + count > HTTP_BYTE_LIMIT) throw new IOException("Response exceeds limit");
                        out.write(chunk, 0, count);
                    }
                    bytes = out.toByteArray();
                }
                synchronized (PlayerNetwork.this) {
                    if (!canceled && !closed) reply.resolve(new JSONObject().put("status", status)
                        .put("body", Base64.getEncoder().encodeToString(bytes)).put("headers", responseHeaders(connection)).toString());
                }
            } catch (JSONException failure) {
                synchronized (PlayerNetwork.this) { if (!canceled && !closed) reply.reject("NETWORK_HTTP_FAILED"); }
            } catch (IOException | RuntimeException failure) {
                synchronized (PlayerNetwork.this) { if (!canceled && !closed) reply.reject("NETWORK_HTTP_FAILED"); }
            } finally {
                if (connection != null) connection.disconnect();
                synchronized (PlayerNetwork.this) { requests.remove(this); current = null; }
            }
        }
    }

    private static final class QueuedMessage {
        final byte[] bytes;
        final String text;
        QueuedMessage(byte[] bytes, String text) { this.bytes = bytes; this.text = text; }
    }

    private final class Socket extends WebSocketClient {
        final int id;
        final boolean allowText;
        final ArrayDeque<QueuedMessage> pending = new ArrayDeque<>();
        Reply opening, reader;
        final ArrayDeque<Reply> closeReplies = new ArrayDeque<>();
        ScheduledFuture<?> deadline, closeDeadline;
        boolean textOffered, ended, closing, explicitlyClosed;
        int closeCode = 1006;
        long headSequence = 1;
        String failure;

        Socket(URI target, int id, boolean allowText, Reply reply) {
            super(target, new Draft_6455(Collections.emptyList(), WS_BYTE_LIMIT), Collections.emptyMap(), TIMEOUT_MS);
            this.id = id;
            this.allowText = allowText;
            opening = reply;
            setDnsResolver(uri -> {
                synchronized (PlayerNetwork.this) {
                    // The pinned client owns one endpoint for this connection.
                    // Even a future resolver call cannot dial a redirected URI.
                    if (ended || closed || !target.equals(uri))
                        throw new java.net.UnknownHostException("Connection canceled or endpoint changed");
                }
                return java.net.InetAddress.getByName(uri.getHost());
            });
        }

        @Override public void run() {
            try { super.run(); }
            finally { synchronized (PlayerNetwork.this) { liveTransports.remove(this); } }
        }

        @Override public void onWebsocketHandshakeReceivedAsClient(WebSocket connection, ClientHandshake request,
                ServerHandshake response) throws InvalidDataException {
            // Only a switching-protocols response may admit a game socket.
            // A Location header or another HTTP status is never a new dial instruction.
            if (response.getHttpStatus() != 101) throw new InvalidHandshakeException("Expected HTTP 101");
            super.onWebsocketHandshakeReceivedAsClient(connection, request, response);
        }

        @Override public void onOpen(ServerHandshake ignored) {
            synchronized (PlayerNetwork.this) {
                if (sockets.get(id) != this || ended || closed) { stopTransport(); return; }
                deadline.cancel(false);
                opening.resolve("null");
                opening = null;
            }
        }

        @Override public void onMessage(ByteBuffer packet) {
            synchronized (PlayerNetwork.this) {
                if (sockets.get(id) != this || ended || closing) return;
                if (packet.remaining() > WS_BYTE_LIMIT || pending.size() >= WS_QUEUE_LIMIT) { release("NETWORK_BACKPRESSURE"); return; }
                byte[] message = new byte[packet.remaining()];
                packet.get(message);
                pending.add(new QueuedMessage(message, null));
                offerHead();
            }
        }

        @Override public void onMessage(String text) {
            synchronized (PlayerNetwork.this) {
                if (sockets.get(id) != this || ended || closing) return;
                if (!allowText) { release("NETWORK_BINARY_REQUIRED"); return; }
                if (text == null || text.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > WS_TEXT_LIMIT ||
                    pending.size() >= WS_QUEUE_LIMIT) { release("NETWORK_BACKPRESSURE"); return; }
                pending.add(new QueuedMessage(null, text));
                offerHead();
            }
        }

        @Override public void onClose(int code, String reason, boolean remote) {
            synchronized (PlayerNetwork.this) {
                if (ended || sockets.get(id) != this) return;
                ended = true;
                closeCode = code;
                if (deadline != null) deadline.cancel(false);
                if (opening != null) { opening.reject("NETWORK_CONNECT_FAILED"); opening = null; }
                if (closing) finishClose(code == 1000 ? null : "NETWORK_CLOSE_FAILED");
                finishReader();
            }
        }

        @Override public void onError(Exception error) {
            synchronized (PlayerNetwork.this) { if (sockets.get(id) == this && !ended) release("NETWORK_SOCKET_FAILED"); }
        }

        Runnable closeExplicitly(Reply reply) {
            if (!closing && !isOpen()) {
                // The socket has not completed its handshake. Cancellation
                // remains a forced retirement, rather than a protocol close.
                explicitlyClosed = true;
                sockets.remove(id, this);
                release("NETWORK_SOCKET_CLOSED");
                reply.resolve("null");
                return null;
            }
            if (closeReplies.size() >= 32) { reply.reject("NETWORK_BACKPRESSURE"); return null; }
            closeReplies.add(reply);
            if (!closing) {
                closing = true;
                explicitlyClosed = true;
                failure = "NETWORK_SOCKET_CLOSED";
                pending.clear();
                finishReader();
                closeDeadline = closeTimers.schedule(() -> {
                    synchronized (PlayerNetwork.this) {
                        if (sockets.get(id) == this && !ended && closing) release("NETWORK_CLOSE_TIMEOUT");
                    }
                }, CLOSE_TIMEOUT_MS, TimeUnit.MILLISECONDS);
                // A graceful close writes the normal close frame through the
                // pinned protocol client. Never invoke it with the UI lock held.
                timers.execute(() -> {
                    synchronized (PlayerNetwork.this) {
                        if (sockets.get(id) != this || ended || !closing) return;
                    }
                    try { close(1000); }
                    catch (RuntimeException unavailable) {
                        synchronized (PlayerNetwork.this) {
                            if (sockets.get(id) == this && !ended) release("NETWORK_CLOSE_FAILED");
                        }
                    }
                });
            }
            // A canceled waiter does not resurrect a socket being retired.
            return () -> { synchronized (PlayerNetwork.this) { closeReplies.remove(reply); } };
        }

        private void finishClose(String error) {
            if (closeDeadline != null) closeDeadline.cancel(false);
            closeDeadline = null;
            sockets.remove(id, this);
            while (!closeReplies.isEmpty()) {
                Reply reply = closeReplies.remove();
                if (error == null) reply.resolve("null"); else reply.reject(error);
            }
        }

        Runnable receive(Object ack, Reply reply) {
            if (closing) { reply.reject("NETWORK_SOCKET_CLOSED"); return null; }
            if (reader != null) { reply.reject("NETWORK_READ_PENDING"); return null; }
            // ACK and registration happen under the same lock, before a new packet can arrive.
            if (ack != null) {
                if (failure != null && pending.isEmpty()) { reply.reject(failure); return null; }
                if (!allowText || !(ack instanceof Number) || ((Number) ack).longValue() != ((Number) ack).doubleValue()) {
                    reply.reject("NETWORK_STALE_PACKET");
                    return null;
                }
                if (!acknowledge(((Number) ack).longValue(), true, reply)) return null;
            }
            reader = reply;
            if (!pending.isEmpty()) { offerHead(); return null; }
            if (ended) { finishReader(); return null; }
            return () -> { synchronized (PlayerNetwork.this) { if (reader == reply) reader = null; } };
        }

        void offerHead() {
            if (reader == null || pending.isEmpty()) return;
            QueuedMessage head = pending.element();
            if (head.text != null) {
                try {
                    String packet = new JSONObject().put("done", false).put("sequence", headSequence)
                        .put("text", head.text).put("ackNext", true).toString();
                    textOffered = true;
                    reader.resolve(packet);
                } catch (JSONException invalid) {
                    reader.reject("NETWORK_SOCKET_FAILED");
                }
            } else {
                reader.resolve(data("{\"done\":false,\"sequence\":" + headSequence + ",\"body\":\"", head.bytes));
            }
            reader = null;
        }

        boolean acknowledge(long sequence, boolean combined, Reply reply) {
            if (sequence > 0 && sequence == headSequence - 1) return true;
            if (sequence != headSequence || pending.isEmpty() || (combined && !textOffered)) {
                reply.reject("NETWORK_STALE_PACKET");
                return false;
            }
            pending.remove();
            textOffered = false;
            headSequence++;
            return true;
        }

        void finishReader() {
            if (reader == null) return;
            if (!pending.isEmpty()) { offerHead(); return; }
            if (failure == null) reader.resolve("{\"done\":true,\"code\":" + closeCode + "}");
            else reader.reject(failure);
            reader = null;
        }

        void release(String reason) {
            // A failed transport may have already delivered a terminal message.
            // Keep admitted packets and their ACKs only after an established read failure.
            boolean drain = opening == null && !closing && reason.equals("NETWORK_SOCKET_FAILED");
            ended = true;
            failure = reason;
            if (deadline != null) deadline.cancel(false);
            if (opening != null) { opening.reject(reason); opening = null; }
            if (closing) finishClose(reason);
            if (!drain) pending.clear();
            finishReader();
            stopTransport();
        }

        void stopTransport() {
            // TLS close can write a close_notify. Keep it off Android's UI thread, and outside the library's state lock.
            final java.net.Socket transport = getSocket();
            if (transport == null || transport.isClosed()) return;
            Runnable cleanup = () -> {
                try { transport.close(); } catch (IOException ignored) { /* Already closed by the peer. */ }
            };
            if (!timers.isShutdown()) timers.execute(cleanup);
            else cleanup.run(); // Only a late library callback can arrive after session shutdown.
        }
    }

    @Override public void closeSession() { close(); }

    @Override public synchronized void close() {
        if (closed) return;
        closed = true;
        for (Socket item : new ArrayList<>(sockets.values())) item.release("NETWORK_SESSION_CLOSED");
        sockets.clear();
        for (HttpCall request : new ArrayList<>(requests)) request.cancel();
        http.shutdownNow();
        timers.shutdown(); // Drain the already scheduled disconnects before releasing this owner.
        closeTimers.shutdown();
    }
}
