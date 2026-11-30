# Native production network profile

[简体中文](../../Cns/docs/native-network-production.md)

The existing optional native project network service keeps the same binary protocol and project lifetime. It does not replace browser networking or channel-specific SDKs.

## Bounded HTTP contract

The client exported as `@egret/native-player-network` (and its existing Android alias) accepts GET, HEAD, POST, PUT, DELETE and OPTIONS. POST and PUT can carry up to 32 KiB of raw bytes; other methods cannot carry a body. PATCH is not in this common profile. The optional `contentType` is a bounded ASCII media type with simple parameters.

```js
const network = createPlayerNetwork(host.host);
const capabilities = await network.capabilities(host.signal);
const reply = await network.request('https://directory.example.invalid/profile', {
  method: 'PUT',
  bytes: new TextEncoder().encode('{"color":"white"}'),
  contentType: 'application/json; charset=utf-8',
  headers: { Authorization: 'Bearer ' + sessionToken, 'If-Match': revision },
  signal: host.signal
});
if (reply.status === 204) useRevision(reply.headers?.etag);
```

Request header names are case insensitive and admitted from this list: Accept, Accept-Language, Authorization, Cache-Control, If-Match, If-None-Match, If-Modified-Since, If-Unmodified-Since, X-Request-ID and X-API-Key. Duplicate names and other headers are refused; the game cannot override authority, proxy, framing, upgrade, connection or cookie fields. Response metadata includes only Content-Type, Content-Length, Content-Language, ETag, Last-Modified, Cache-Control, Location, Retry-After and WWW-Authenticate when provided, never Set-Cookie. Header values must be printable ASCII, at most 2,048 characters each, and total names plus values at most 4,096. Native providers enforce these limits independently of JavaScript. Response header names are lowercase; absence means unavailable. Status codes are returned as data rather than translated into generic errors, and HEAD/204/304 have empty bodies. Older providers may omit the response headers property and do not implement the new capabilities operation.

HTTPS keeps system TLS, the explicit origin allowlist and no automatic redirects. Location is response metadata, not a request instruction. A later explicit request is independently checked against the profile. HarmonyOS NetworkKit can return a redirect-limit error rather than exposing the 3xx response. Four concurrent requests, the 12-second connect/read timeouts, 32 KiB HTTP/WS data bounds, the existing acknowledged receive queue and project cleanup remain unchanged. The provider is not a cookie jar, generic browser fetch, streaming upload, authentication negotiator or arbitrary socket API.

## Explicit WSS redirect policy

```json
{
  "schemaVersion": 2,
  "origins": ["https://directory.example.invalid", "wss://gateway.example.invalid"],
  "webSocketRedirects": "reject"
}
```

Android admits only HTTP 101 when establishing a binary WebSocket and constrains DNS resolution to the original connection URI. The pinned Java-WebSocket client owns that endpoint for its connection; no redirect or credentials are forwarded. Its capability reports `webSocket:true` and `webSocketRedirects:"reject"` for either profile version. On an established socket, explicit close sends the normal code 1000 protocol frame off the UI thread, retires waiting reads and new sends, and settles all current close callers on the local normal-close callback. A separate two-second deadline forces retirement and rejects with NETWORK_CLOSE_TIMEOUT if that callback does not arrive. This is not an application-level acknowledgement; connecting, canceled and shutdown sockets retain forced retirement.

The official HarmonyOS SDK exposes system certificate validation but no WebSocket no-redirect or pre-dial final-origin control. A version 2 export therefore reports `webSocket:false` and `webSocketRedirects:"unavailable"`, and refuses socket opening with `NETWORK_WSS_REDIRECT_POLICY_UNAVAILABLE` before creating any vendor transport. It does not try a racy HTTPS preflight or an insecure fallback. Existing version 1 exports retain their prior direct trusted WSS support and report `webSocketRedirects:"platform-default"`; final-origin redirect isolation on that platform has not been established. New applications requiring that guarantee should choose version 2 and use HTTPS until HarmonyOS supplies a qualified strict transport. This preserves historical direct binary echo evidence without extending it to redirects.

## Apple Foundation provider

iOS uses the same explicit source profile and client. Both input profile versions produce a strict packaged configuration; omit it to retain the offline host. The runtime independently validates canonical HTTPS/WSS origins, uses an ephemeral NSURLSession and system TLS, refuses all HTTPS redirects before another request, and refuses WSS redirect proposals before the upgrade completes. It reports `webSocket:true` and `webSocketRedirects:"reject"`; this is capability admission, not physical TLS evidence. The native HTTP/WSS owner enforces the shared size/concurrency, binary acknowledgment, close and cancellation contract. A graceful local socket close sends code 1000 and waits for the delegate's protocol close or refuses after two seconds. See [iOS packaging and tests](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md), [Apple task redirection](https://developer.apple.com/documentation/foundation/urlsessiontaskdelegate/urlsession(_:task:willperformhttpredirection:newrequest:completionhandler:)) and [Apple WebSocket task](https://developer.apple.com/documentation/foundation/urlsessionwebsockettask).

The iOS Node regression runs the actual strict source exporter and shared client/mailbox. The Foundation fixture, compiled/run by macOS CI, uses controlled HTTPS URLProtocol and a controlled socket task for ownership, redirect refusal and callback behavior. It does not assert actual TCP/TLS or redirected server access, signed iPhone operation or production endpoints. Those remain physical/network acceptance tasks.

## Verification and limits

The shared client, profile and substituted HarmonyOS provider tests cover legacy direct sockets, strict fail-closed policy, bounded request metadata, HTTP methods and statuses, cancellation and existing binary ordering. Node 26.7.0 passed all 9 tests:

```sh
node --test runtime-sdk/project/network.test.mjs runtime-sdk/project/network-profile.test.mjs runtime-sdk/harmonyos/network/provider.test.mjs
```

The Android provider compiles with JDK 17, API 36 and the pinned Java-WebSocket 1.6.0/SLF4J dependencies. The strict HarmonyOS provider compiled in an isolated unsigned arm64 Release HAP using the commercial DevEco toolchain (34/34 tasks). The existing local Java TLS transport regression passed HTTP metadata, PUT/HEAD and refusal of a WSS redirection toward a separately allowed loopback destination. The first strict Fold7 probe displayed all four green tiles and the server counted six HTTP methods, one redirect source request, zero unintended destination opens before direct echo and one direct binary echo. However, the peer did not report a close event after explicit socket closure: this probe failed its complete acceptance. The local loopback regression reproduced the missing normal close on the former implementation, then passed after the fix, including two close callers, the peer observing code 1000, a pending receive retired on explicit close, and a held local peer causing the two-second close deadline. The corrected Fold7 Release APK (trimmed V8 15.8.62.52, Android 17) used network source 4bd1314f9990bae86511d7051d65e695ae033120 with the unchanged game bundle and previously built player AAR. All four tiles matched exactly, six HTTP verbs passed, the permitted redirect source was contacted once, its separately allowed WSS destination opened zero times before the intentional connection, and the direct WSS connection opened, echoed [0, 255, 42] and closed exactly once (peer code 1000, remote=true). The signed APK is 64,390,981 bytes, SHA-256 8f3199d79b8edf6f5b15105a4d0f2a72842eafe5893227676bf085d68766c493. [Physical observation receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/android-native-network-production-20261130.json). The fixture used two controlled localhost TLS listeners and app-specific test trust, not internet services; no human operation, production protocol, throughput or HarmonyOS hardware conclusion follows. See [Android network verification](https://github.com/cnedwin/Egret_rebuild/tree/main/runtime-sdk/android/network) for its desktop JSON test dependency and run instructions.

Source references: [Java-WebSocket 1.6.0](https://github.com/TooTallNate/Java-WebSocket/tree/v1.6.0), [Android HTTPS](https://developer.android.com/reference/javax/net/ssl/HttpsURLConnection), [HarmonyOS NetworkKit WebSocket API](https://developer.huawei.com/consumer/en/doc/harmonyos-references/js-apis-websocket/), and the installed vendor's NetworkKit declarations. No new product dependency or protocol implementation was added. The Windows offline build kit for source 4bd1314f was generated and all 1,012 manifest files verified, including both guide editions at that source and their local README entries.

The accepted [Apple CI #651](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) reports the controlled Foundation HTTPS and binary socket owner, redirect refusal, cancellation and close fixture passed. It is deliberately not proof of a real-world TLS handshake or physical iPhone provider.
