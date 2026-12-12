// SPDX-License-Identifier: Apache-2.0
package org.egret.runtime.network;

import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import org.egret.runtime.player.ProjectHostServices.Reply;
import org.egret.runtime.player.PlayerNetworkMailboxTest;
import org.java_websocket.WebSocket;
import org.java_websocket.client.WebSocketClient;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.server.DefaultSSLWebSocketServerFactory;
import org.java_websocket.server.WebSocketServer;
import org.json.JSONObject;

/** Real loopback transports and default hostname/certificate checks. Supply an ephemeral localhost TLS key via args. */
public final class PlayerNetworkTest {
    private static final class Answer implements Reply {
        final CompletableFuture<String> value = new CompletableFuture<>();
        Runnable cancel;
        @Override public void resolve(String json) { value.complete(json); }
        @Override public void reject(String code) { value.complete("!" + code); }
        String get() throws Exception { return value.get(6, TimeUnit.SECONDS); }
    }
    private static Answer begin(PlayerNetwork network, String op, int id, String... fields) {
        JSONObject value = new JSONObject().put("op", op).put("id", id);
        for (int index = 0; index < fields.length; index += 2) value.put(fields[index], fields[index + 1]);
        return begin(network, value);
    }
    private static Answer begin(PlayerNetwork network, JSONObject value) {
        Answer answer = new Answer();
        answer.cancel = network.begin(value.toString(), answer);
        return answer;
    }
    private static Answer nextText(PlayerNetwork network, Object sequence) {
        return begin(network, new JSONObject().put("op","receive").put("id",1).put("ackSequence",sequence));
    }

    private static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
    }

    // Read the listener for this fixture's established loopback socket. Drive the
    // library callbacks in a fixed order without a production test hook or a timing race.
    private static WebSocketClient listener(PlayerNetwork network) throws ReflectiveOperationException {
        var field = PlayerNetwork.class.getDeclaredField("sockets");
        field.setAccessible(true);
        synchronized (network) {
            return (WebSocketClient) ((java.util.Map<?, ?>) field.get(network)).get(1);
        }
    }

    private static void verifyFailedTransport(String gateway) throws Exception {
        try (PlayerNetwork network = new PlayerNetwork(List.of(gateway))) {
            check(begin(network, new JSONObject().put("op","open").put("id",1).put("url",gateway)
                .put("allowText",true)).get().equals("null"), "open before transport failure");
            WebSocketClient socket = listener(network);
            socket.onMessage("view");
            check(new JSONObject(begin(network,"receive",1).get()).getBoolean("ackNext"), "head awaits combined ACK");
            socket.onMessage("SESSION_REPLACED");
            socket.onError(new java.net.SocketException("fixture lost connection"));
            socket.onClose(1006, "", true);
            socket.onMessage("late");
            check(begin(network,"sendText",1,"text","stale").get().equals("!NETWORK_SOCKET_CLOSED"), "no writes after failure");
            String skipped = nextText(network,2).get();
            check(skipped.equals("!NETWORK_STALE_PACKET"), "cannot skip queued terminal packet: " + skipped);
            for (int i = 0; i < 2; i++) {
                JSONObject last = new JSONObject(nextText(network,1).get());
                check(last.getLong("sequence") == 2 && last.getString("text").equals("SESSION_REPLACED"),
                    "combined ACK and retry preserve the queued terminal packet");
            }
            check(nextText(network,2).get().equals("!NETWORK_SOCKET_FAILED"), "failure follows final ACK");
            check(begin(network,"close",1).get().equals("null") &&
                begin(network,"receive",1).get().equals("!NETWORK_STALE_SOCKET"), "close retires failed socket");
        }
        try (PlayerNetwork network = new PlayerNetwork(List.of(gateway))) {
            check(begin(network,"open",1,"url",gateway).get().equals("null"), "binary socket");
            WebSocketClient socket = listener(network);
            socket.onMessage(ByteBuffer.wrap(new byte[]{1}));
            socket.onError(new java.net.SocketException("fixture lost connection"));
            check(new JSONObject(begin(network,"receive",1).get()).getString("body").equals("AQ=="),
                "ordinary read returns previously queued binary data");
            check(begin(network,"ack",1,"sequence","1").get().equals("null") &&
                begin(network,"receive",1).get().equals("!NETWORK_SOCKET_FAILED"), "ordinary ACK drains to failure");
        }
        try (PlayerNetwork network = new PlayerNetwork(List.of(gateway))) {
            check(begin(network,"open",1,"url",gateway).get().equals("null"), "binary-only socket");
            WebSocketClient socket = listener(network);
            socket.onMessage(ByteBuffer.wrap(new byte[]{1}));
            socket.onMessage("text forbidden");
            check(begin(network,"receive",1).get().equals("!NETWORK_BINARY_REQUIRED"),
                "a policy refusal still discards queued packets immediately");
        }
    }

    public static void main(String[] args) throws Exception {
        KeyStore keys = KeyStore.getInstance("PKCS12");
        char[] password = System.getProperty("javax.net.ssl.trustStorePassword").toCharArray();
        try (InputStream stream = Files.newInputStream(Path.of(args[0]))) { keys.load(stream, password); }
        KeyManagerFactory managers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        managers.init(keys, password);
        SSLContext serverContext = SSLContext.getInstance("TLS");
        serverContext.init(managers.getKeyManagers(), null, null);
        HttpsServer http = HttpsServer.create(new InetSocketAddress("localhost", 0), 0);
        ExecutorService serverWorkers = Executors.newCachedThreadPool();
        http.setExecutor(serverWorkers);
        http.setHttpsConfigurator(new HttpsConfigurator(serverContext));
        AtomicInteger redirected = new AtomicInteger(), socketOpenCount = new AtomicInteger();
        CountDownLatch slowEntered = new CountDownLatch(1), slowRelease = new CountDownLatch(1);
        http.createContext("/echo", exchange -> {
            byte[] bytes = exchange.getRequestBody().readAllBytes();
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream out = exchange.getResponseBody()) { out.write(bytes); }
        });
        http.createContext("/conditional", exchange -> {
            if (!exchange.getRequestMethod().equals("PUT") || !"Bearer synthetic".equals(exchange.getRequestHeaders().getFirst("Authorization"))
                    || !"\"v6\"".equals(exchange.getRequestHeaders().getFirst("If-Match"))) {
                exchange.sendResponseHeaders(400, -1); exchange.close(); return;
            }
            exchange.getRequestBody().readAllBytes();
            exchange.getResponseHeaders().add("ETag", "\"v7\"");
            exchange.getResponseHeaders().add("Set-Cookie", "ignored=1");
            exchange.sendResponseHeaders(204, -1); exchange.close();
        });
        http.createContext("/redirect", exchange -> {
            exchange.getResponseHeaders().add("Location", "/unexpected");
            exchange.sendResponseHeaders(302, -1); exchange.close();
        });
        http.createContext("/unexpected", exchange -> { redirected.incrementAndGet(); exchange.sendResponseHeaders(200,-1); exchange.close(); });
        http.createContext("/slow", exchange -> {
            slowEntered.countDown();
            try { slowRelease.await(5, TimeUnit.SECONDS); } catch (InterruptedException error) { Thread.currentThread().interrupt(); }
            exchange.close();
        });
        http.start();
        CountDownLatch wsStarted = new CountDownLatch(1), burstSent = new CountDownLatch(1), normalClose = new CountDownLatch(1);
        CountDownLatch closeHeld = new CountDownLatch(1), releaseHeldClose = new CountDownLatch(1);
        WebSocketServer ws = new WebSocketServer(new InetSocketAddress("localhost", 0), 1) {
            @Override public void onStart() { wsStarted.countDown(); }
            @Override public void onOpen(WebSocket connection, ClientHandshake handshake) { socketOpenCount.incrementAndGet(); }
            @Override public void onError(WebSocket connection, Exception error) { }
            @Override public void onClose(WebSocket connection, int code, String reason, boolean remote) {
                if (code == 1000 && remote) normalClose.countDown();
            }
            @Override public void onMessage(WebSocket connection, String text) { connection.send(text); }
            @Override public void onMessage(WebSocket connection, ByteBuffer data) {
                byte[] bytes = new byte[data.remaining()];
                data.get(bytes);
                if (bytes.length == 1 && bytes[0] == 77) {
                    // A locally owned test peer temporarily withholds processing,
                    // including close frames, to check the provider's deadline.
                    closeHeld.countDown();
                    try { releaseHeldClose.await(5, TimeUnit.SECONDS); }
                    catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
                } else if (bytes.length == 1 && bytes[0] == 99) {
                    for (int i = 0; i < 65; i++) connection.send(new byte[]{(byte)i});
                    burstSent.countDown();
                } else connection.send(bytes);
            }
        };
        ws.setWebSocketFactory(new DefaultSSLWebSocketServerFactory(serverContext));
        ws.start();
        check(wsStarted.await(5, TimeUnit.SECONDS), "WebSocket server started");
        String web = "https://localhost:" + http.getAddress().getPort();
        String gateway = "wss://localhost:" + ws.getPort();
        String badHttps = web.replace("localhost", "127.0.0.1"), badWss = gateway.replace("localhost","127.0.0.1");
        String redirectSocket = "wss://localhost:" + http.getAddress().getPort();
        http.createContext("/ws-redirect", exchange -> {
            exchange.getResponseHeaders().add("Location", gateway);
            exchange.sendResponseHeaders(302, -1); exchange.close();
        });
        // Both origins are enabled; no HTTP redirect is an instruction to dial a
        // different endpoint. The test uses only locally owned TLS listeners.
        try (PlayerNetwork strict = new PlayerNetwork(List.of(redirectSocket, gateway))) {
            check(begin(strict, "open", 1, "url", redirectSocket + "/ws-redirect").get().startsWith("!"),
                "WSS redirect refused");
            check(socketOpenCount.get() == 0, "redirect did not open destination");
        }
        byte[] payload = new byte[]{0, -1, 1, -128, 42};
        String packet = Base64.getEncoder().encodeToString(payload);
        try (PlayerNetwork net = new PlayerNetwork(List.of(web, gateway, badHttps, badWss))) {
            String reply = begin(net, "http", 0, "url", web + "/echo", "method", "POST", "body", packet).get();
            JSONObject response = new JSONObject(reply);
            check(response.getInt("status") == 200 && Arrays.equals(payload, Base64.getDecoder().decode(response.getString("body"))), "HTTPS payload");
            JSONObject redirectedResponse = new JSONObject(begin(net, "http", 0, "url", web+"/redirect").get());
            check(redirectedResponse.getInt("status") == 302 && redirected.get() == 0
                && redirectedResponse.getJSONObject("headers").getString("location").equals("/unexpected"), "redirect not followed");
            JSONObject capability = new JSONObject(begin(net, "capabilities", 0).get());
            check(capability.getString("webSocketRedirects").equals("reject"), "strict capability");
            JSONObject put = new JSONObject().put("op", "http").put("url", web + "/conditional").put("method","PUT")
                .put("body",packet).put("contentType","application/json; charset=utf-8").put("headers",
                    new JSONObject().put("Authorization","Bearer synthetic").put("If-Match","\"v6\""));
            JSONObject putResponse = new JSONObject(begin(net, put).get());
            check(putResponse.getInt("status") == 204 && putResponse.getString("body").isEmpty()
                && putResponse.getJSONObject("headers").getString("etag").equals("\"v7\"")
                && !putResponse.getJSONObject("headers").has("set-cookie"), "PUT and bounded response headers");
            JSONObject headResponse = new JSONObject(begin(net,"http",0,"url",web+"/echo","method","HEAD").get());
            check(headResponse.getInt("status") == 200 && headResponse.getString("body").isEmpty(), "HEAD response");
            JSONObject badHeader = new JSONObject().put("op","http").put("url",web+"/echo")
                .put("headers",new JSONObject().put("Host","localhost"));
            check(begin(net,badHeader).get().equals("!NETWORK_INVALID_REQUEST"), "transport-owned header rejected");
            check(begin(net,"http",0,"url","http://localhost/test").get().startsWith("!"), "cleartext refused");
            check(begin(net,"http",0,"url","https://unlisted.invalid/test").get().startsWith("!"), "unlisted origin refused");
            check(begin(net,"http",0,"url",badHttps+"/echo").get().startsWith("!"), "HTTPS hostname mismatch");
            Answer slow = begin(net,"http",0,"url",web+"/slow");
            check(slowEntered.await(4,TimeUnit.SECONDS), "read in flight"); slow.cancel.run(); slowRelease.countDown();
            check(!slow.value.isDone(), "canceled read suppressed");
            check(begin(net,"open",1,"url",badWss).get().startsWith("!"), "WSS hostname mismatch");
            check(begin(net,"open",2,"url",gateway).get().equals("null"), "WSS open");
            Answer first = begin(net,"receive",2);
            check(begin(net,"receive",2).get().equals("!NETWORK_READ_PENDING"), "one pending receive");
            first.cancel.run();
            check(begin(net,"send",2,"body",packet).get().equals("null"), "send accepted");
            JSONObject echoed = new JSONObject(begin(net,"receive",2).get());
            check(!first.value.isDone() && echoed.getString("body").equals(packet), "canceled receive and binary echo");
            check(begin(net,"ack",2,"sequence",echoed.get("sequence").toString()).get().equals("null"), "accept received head");
            PlayerNetworkMailboxTest.verify(net, 2, payload, () -> check(begin(net,"send",2,"body",packet).get().equals("null"), "send for delayed delivery"));
            Answer closing = begin(net,"close",2);
            Answer duplicateClose = begin(net,"close",2);
            check(closing.get().equals("null") && duplicateClose.get().equals("null"), "explicit close settles both callers");
            check(normalClose.await(2, TimeUnit.SECONDS), "peer observed normal WSS close handshake");
            try (PlayerNetwork stream = new PlayerNetwork(List.of(gateway))) {
                check(begin(stream,new JSONObject().put("op","open").put("id",1).put("url",gateway).put("allowText",true)).get().equals("null"),
                    "open text stream");
                check(begin(stream,"sendText",1,"text","白鹭🪶").get().equals("null"), "text sent");
                JSONObject text = new JSONObject(begin(stream,"receive",1).get());
                check(text.getBoolean("ackNext") && text.getLong("sequence") == 1 && text.getString("text").equals("白鹭🪶"),
                    "text packet offers combined ACK");
                Answer read = nextText(stream,1);
                check(nextText(stream,1).get().equals("!NETWORK_READ_PENDING"), "single combined reader");
                read.cancel.run();
                check(begin(stream,"sendText",1,"text","second").get().equals("null"), "second text sent");
                check(nextText(stream,2).get().equals("!NETWORK_STALE_PACKET"), "cannot skip an unoffered text packet");
                check(nextText(stream,3).get().equals("!NETWORK_STALE_PACKET") &&
                      nextText(stream,true).get().equals("!NETWORK_STALE_PACKET"), "invalid ACK refused");
                JSONObject again = new JSONObject(nextText(stream,1).get());
                check(!read.value.isDone() && again.getString("text").equals("second") && again.getLong("sequence")==2,
                    "canceled next read retains unacknowledged head");
                check(begin(stream,"ack",1,"sequence","2").get().equals("null"), "can switch to ordinary ACK");
                check(nextText(stream,1).get().equals("!NETWORK_STALE_PACKET"), "older ACK is stale");
                check(begin(stream,"close",1).get().equals("null"), "close text stream");
            }
            verifyFailedTransport(gateway);
            try (PlayerNetwork timeoutCase = new PlayerNetwork(List.of(gateway))) {
                check(begin(timeoutCase, "open", 1, "url", gateway).get().equals("null"), "deadline test socket");
                check(begin(timeoutCase, "send", 1, "body", "TQ==").get().equals("null"), "hold close at local peer");
                check(closeHeld.await(2, TimeUnit.SECONDS), "local peer held");
                Answer waiting = begin(timeoutCase, "receive", 1);
                Answer timeout = begin(timeoutCase, "close", 1);
                check(waiting.get().equals("!NETWORK_SOCKET_CLOSED"), "explicit close retires reader");
                check(timeout.get().equals("!NETWORK_CLOSE_TIMEOUT"), "graceful close deadline");
            } finally { releaseHeldClose.countDown(); }
            check(begin(net,"open",3,"url",gateway).get().equals("null"), "reconnect");
            check(begin(net,"send",2,"body",packet).get().equals("!NETWORK_STALE_SOCKET"), "old handle refused");
            check(begin(net,"send",3,"body","Yw==").get().equals("null"), "burst requested");
            check(burstSent.await(3,TimeUnit.SECONDS), "burst sent");
            long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(4);
            while (!ws.getConnections().isEmpty() && System.nanoTime() < until) Thread.sleep(10);
            check(begin(net,"receive",3).get().equals("!NETWORK_BACKPRESSURE"), "bounded inbound messages");
            check(begin(net,"open",4,"url",gateway).get().equals("null"), "fresh socket after overload");
            Answer pending = begin(net,"receive",4);
            net.closeSession();
            check(pending.get().equals("!NETWORK_SESSION_CLOSED") && begin(net,"open",5,"url",gateway).get().equals("!NETWORK_SESSION_CLOSED"), "session closes socket and pending read");
            System.out.println("PASS HTTPS/WSS loopback, bytes, trust, redirects, origin policy, cancellation, reconnect, backpressure and session closure");
        } finally {
            slowRelease.countDown();
            releaseHeldClose.countDown();
            http.stop(0);
            serverWorkers.shutdownNow();
            ws.stop(2000);
        }
    }
}
