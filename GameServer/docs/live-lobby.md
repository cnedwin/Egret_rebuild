# Shared lobbies, sign-in and live social updates

English | [简体中文](live-lobby.zh-CN.md)

Start with the [Rust lobby](../examples/lobby/README.md) and [player services](player-services.md). The CLI exposes the optional capabilities through `egs inspect` under `egret.services`. Decide independently whether to share admission state, enable a GitHub sign-in flow or subscribe to changes. None is required to play offline.

## Handle failed operations

Only saves report `INVALID_SAVE`, `SAVE_CONFLICT` or `SAVE_TOO_LARGE`. For other lobby actions an HTTP 400 or 413 means `INVALID_CLOUD_REQUEST`, and a 409 means `CLOUD_CONFLICT`. Check your current room or device status before retrying. An invalid invitation consumes one miss. Using a known, active code for a full room or an incompatible role does not consume one.

A failing `RoomEvent.CHANGE` or `RoomEvent.RECEIPT` listener reports `ROOM_CHANGE_LISTENER_FAILED` or `ROOM_RECEIPT_LISTENER_FAILED` through `RoomEvent.ERROR`. The committed snapshot or receipt remains available and a listener exception alone does not restart the connection.

## Share a lobby across processes

By default each lobby owns its sessions, one-time login codes, invitations, parties, queues, room memberships and request receipts. PostgreSQL alone shares saves, linked devices and player services. Add `EGS_LOBBY_SHARED=1` to every lobby replica to share the admission state too. Keep the existing administrator key, account table, optional provider mappings and room configuration identical on all replicas. Point them at the same game gateway, PostgreSQL database and namespace. Start the gateway first. The shared registry binds its game, build hash and room layout from `/healthz`. Set `EGS_LOBBY_PLAYERS` for a configurable gateway, including a two-seat Quest game.

```sh
export EGS_LOBBY_SHARED=1
export EGS_LOBBY_NAMESPACE=quiz_dev
# Use the existing EGS_LOBBY_DATABASE_URL and private lobby settings.
cargo run --locked --features model-http --example lobby
```

Run the same command in a second terminal with the same environment and a different or automatically allocated lobby port. Keep `EGS_LOBBY_DATABASE_URL` private and use a PostgreSQL endpoint on `127.0.0.1`. Leave `EGS_LOBBY_SHARED` unset or set it to `0` for process-local admission. A shared deployment requires PostgreSQL, rejects incompatible peers at startup and returns 503 when its registry cannot be verified or accessed. Repair the configuration or database before retrying. Keep the shared setting consistent across traffic targets.

- A player has one current ten-minute lobby session across replicas. Login rotates it, logout retires it, and a linked session requires an active device. Any replica may redeem a one-time provider code within 60 seconds. Redemption and session replacement commit together. A primary account alone may administer devices.
- Retry admission and party commands with the same request ID and payload. The lobby consults current membership before returning the receipt. The same room, party, queue position, cancellations and observed final results survive lobby restarts within their existing lifetimes. The gateway issues fresh seat grants for active matches. A verified final result retires the room for new admissions and grants. Rotation suppresses late grant replies and leaves grants, tickets and sockets already issued by the gateway on their normal lifetimes.
- PostgreSQL serializes mutations on one bounded row per game. It checks the database clock after obtaining the lock and compacts expired entries on writes and startup. Business writes verify the current session in their own transaction. Gateway calls run outside the lock. The registry has an 8 MiB ceiling even with higher admission limits. This design suits small deployments. It does not distribute the simulation or recover a lost in-memory match.
- Session tokens and login codes are represented by digests. Owners recover invitations from random nonces and a server-only HMAC key. Receipts hold keyed fingerprints. The authenticated snapshot still contains player identifiers and membership data. Restrict database and backup access. Before changing the key, account table, provider mappings, gateway build, room layout or admission limits, drain replicas and plan a coordinated registry migration. A new namespace starts with separate saves, devices and player services.

Since 0.4.2, EGS binds `EGS_LOBBY_MAX_ROOMS`, `EGS_LOBBY_MAX_PARTIES` and `EGS_LOBBY_MAX_RECEIPTS` to the shared registry. Defaults preserve the EGS 0.4.1 signature. A different setting requires a coordinated migration. Restart with the original settings to read an existing namespace. `EGS_LOBBY_MAX_ACCOUNTS` and `EGS_LOBBY_MAX_STREAMS` are per-process limits. Keep the actual account table identical. See the [lobby limits](../examples/lobby/README.md#limits) for the full ranges and when to call `/lobby/result`.

Run from `GameServer/` with a disposable local PostgreSQL database in `EGS_TEST_DATABASE_URL`.

```sh
cargo build --locked --features model-http --bin egs --example lobby
cargo test --locked --features model-http --example lobby -- --include-ignored
EGS_TEST_LOBBY=1 node --test tests/distributed.test.mjs tests/live.test.mjs tests/lobby-capacity.test.mjs
```

## GitHub login for browser games

Use a dedicated [GitHub.com OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) for sign-in. The lobby uses the authorization code flow with PKCE S256, exchanges the code on the server and reads [the authenticated user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user). It maps the numeric GitHub `id` to a configured player. Renaming the GitHub account does not change this ID. The lobby requests no scopes and rejects tokens with additional scopes. Keep the OAuth client secret and provider tokens outside the game.

1. Serve the game and the lobby under one HTTPS origin, for example `https://game.example.com`. Register exactly `https://game.example.com/lobby/github/callback` as the authorization callback URL. Use the same origin in `EGS_LOBBY_GITHUB_ORIGIN`, without a path or trailing slash.
2. Supply `EGS_LOBBY_GITHUB_CLIENT_ID` and `EGS_LOBBY_GITHUB_CLIENT_SECRET` privately to the lobby. Omit all three settings to disable these routes. Partial configuration prevents startup.
3. Register the player in `EGS_LOBBY_IDENTITIES` and add an entry such as `{"provider":"github","subject":"12345678","playerId":"alice"}` to the `EGS_LOBBY_PROVIDERS` array. Replace the example subject with the verified decimal ID. The lobby never selects an account by login name, email or a browser-supplied player ID.
4. Route `/lobby/github/*` to the same lobby process throughout the flow, even with shared player storage. Preserve `Origin`, `Cookie`, `Set-Cookie` and `Authorization`. Suppress callback query strings, credentials and response bodies in logs. Keep the separate `/lobby/issueLogin` administrator endpoint private. Allow outbound HTTPS to `github.com` and `api.github.com`.

Call this example from a user click. Pass a [cloud client](../client/cloud.d.mts) for the same lobby. Bundle the module with the game. The example uses a new browser tab so the game can keep its polling key in memory across authorization.

~~~js
async function signInWithGitHub(cloud) {
  const tab = window.open("about:blank", "_blank")
  if (!tab) throw new Error("Allow the sign-in tab")
  tab.opener = null
  const post = (action, headers = {}) => fetch("/lobby/github/" + action, {
    method: "POST", credentials: "same-origin", redirect: "error",
    headers: { "content-type": "application/json", ...headers }, body: "{}"
  })
  const start = await post("start")
  if (start.status !== 200) throw new Error("Sign-in unavailable")
  const { authorizeUrl, flowId } = await start.json()
  tab.location.replace(authorizeUrl)
  const deadline = Date.now() + 300000
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1500))
    const reply = await post("finish", { authorization: "Bearer " + flowId })
    if (reply.status === 202) continue
    if (reply.status !== 200) break
    const { loginCode } = await reply.json()
    return cloud.claimLogin(loginCode)
  }
  throw new Error("Restart sign-in")
}
~~~

The start response also includes `expiresAt` in Unix seconds. Start one attempt per browser at a time. A new start replaces the attempt bound to that browser's host-only cookie with Secure, HttpOnly and SameSite=Lax. The callback checks that cookie and the returned state, then consumes the challenge once. After authorization, close the sign-in tab and return to the game. The game must supply both its polling key and the original cookie to finish. A pending request returns 202. A successful finish returns `{loginCode,expiresAt}` once. Redeem the code within 60 seconds. Restart after a denied, interrupted or expired attempt. Never put the polling key or login code in a URL, storage or logs.

The lobby caps outstanding attempts at 256 per process and runs at most eight provider exchanges at once. A flow expires after five minutes or when its process stops. Rate-limit public traffic at the HTTPS proxy. The loopback tests use a simulated provider. Verify the registered callback and cookie handling in the intended browser before deployment.

## Live social updates

A database-backed lobby accepts an optional WebSocket upgrade at `GET /lobby/live`. Put it behind trusted WSS and keep the same origin as the HTTPS lobby. The reverse proxy must support WebSocket upgrades. An RSDK package must allow both HTTPS and redirect-free WSS to that origin. HTTP-only clients can continue polling.

### Live connection policy

A browser must send one valid Origin. By default the lobby compares it with Host, using HTTPS for public sites and HTTP for local development on localhost, 127.0.0.1 or [::1]. For public deployment, pin the public origin or require a trusted WSS proxy to validate Host against the public site and preserve both Host and Origin. If the proxy replaces Host, you must set `EGS_LOBBY_LIVE_ORIGIN=https://game.example.com:8443` to the exact public site, including any non-default port. Use no path or trailing slash. The lobby ignores forwarded host headers. A missing Origin remains compatible with native clients. Set `EGS_LOBBY_LIVE_REQUIRE_ORIGIN=1` only when all clients send Origin. A present but invalid or disallowed origin returns 403 before admission. Every client still authenticates in its first message.

The existing live socket limit includes pending upgrades. Reserve file descriptors for this limit plus HTTP requests, database connections and other open files. At most one quarter of that limit, rounded up and capped at 16, may wait for authentication. At the default 128 this permits 16 pending openings within the 128 slots. With a limit of one, even a pending connection occupies the only slot. A full quota returns 429. A successful login frees the pending slot immediately. A failed opening releases its permits on exit. An opening timeout does not invalidate the HTTP session.

On Windows with Node 26.7.0 and PostgreSQL 16.16, the admission and capacity suites passed all 11 cases, including Chrome over loopback, a held handshake, login rotation across replicas and a 129-socket limit. The Windows rule worker grants read access to its private working directory, and the regression rejects a sibling file. These checks do not cover an external TLS proxy or a physical RSDK client.

Call `watchSocial` on a signed-in `createGameCloud` or `createNativeGameCloud` client. The example assumes a game-provided inbox renderer, a chat refresh function and an error handler.

~~~js
const subscription = cloud.watchSocial({
  onChange({ reason, items, next }) {
    renderInbox({ reason, items, next })
    refreshVisibleChat()
  },
  onError(error) { showConnectionStatus(error.code) }
})
// When leaving the social screen
subscription.dispose()
~~~

- A subscription first reads the newest 50 inbox entries over authenticated HTTP. The first callback has reason `ready`. Later callbacks use `changed` after an invalidation or `resumed` after reconnecting the socket. Changes can remove entries, leave an empty inbox or affect only the visible chat or roster. Refresh the relevant `messages`, `friends`, `guilds` or `guildMembers` view with the same client. Clear inaccessible content when permission is lost.
- After the first read the client follows the descending cursor for up to four pages of 50 per refresh until it reaches a previously seen ID. A callback delivers one page. Merge entries by their decimal ID and handle repeats. If a page ends with a non-null `next`, older entries can be fetched with `cloud.inbox({ before: next })`. Only `readNotification({ id })` acknowledges an item. The inbox and message retention limits still apply.
- Each client owns one subscription with one in-flight read. Bursts coalesce. Transport retries start at 250 ms and back off to eight seconds. The SDK reconnects after 15 seconds of silence. Signing in again, logging out or disposing the client stops the subscription. A rejected session clears the local login. A transient network failure preserves it.
- A custom `createSocket(url)` adapter must open a fresh socket without redirects. The SDK derives the WSS endpoint from the lobby URL. It sends only a JSON object containing `session` in the first text frame. Never include the session in the URL or subprotocol. The server rejects query strings, authorization headers and subprotocols on this route. It returns only `ready`, `changed`, `ping` and `unauthorized` text frames. The game receives validated HTTP results. It never needs direct access to the private session.
- Each lobby uses one additional PostgreSQL connection. Transactional notifications contain an opaque random routing value. Every successful LISTEN registration refreshes all existing subscribers to cover missed commits. Reconnecting clients also read the inbox anew. The signal stream is coalesced and has no durable event log. Session sharing across lobby processes requires the shared session configuration. Social data and invalidations use the same game namespace.
- Each lobby permits 128 simultaneous social sockets by default and two subscriptions per account on that process. Set `EGS_LOBBY_MAX_STREAMS` to an integer from 1 to 2048 to change the process limit. The initial frame and each send have a three-second deadline. Incoming frames and messages are limited to 256 bytes. The server checks the session before sending a change and at three-second intervals. Chat authorization follows current friendship, block and guild membership state.
