# Game lobby

English | [简体中文](README.zh-CN.md)

This standalone Rust example adds identity, invitations and matchmaking beside [EGS](../../README.md). A game can keep its own account system. The lobby decides who owns each seat. EGS still authenticates socket admission and commits match actions. The default path needs no database. The optional save store reuses the existing PostgreSQL driver.

See [player services](../../docs/player-services.md) for login through a trusted provider, whole-party matching, friends, guilds, messages, notifications, seasonal leaderboards and tournaments. By default each lobby manages its own sessions. See [shared lobbies, GitHub sign-in and live updates](../../docs/live-lobby.md) for cross-process admission and subscriptions.

## Optional Apple services

From `GameServer/`, run `cargo build --locked --features apple-services --example lobby`. Keep the normal lobby settings. Use a TLS gateway with private administrator routes, no body or authorization logging and a request limit large enough for a signed transaction (256 KiB plus the envelope). Leave each feature unconfigured to disable it. See the [iOS client](../../../runtime-sdk/ios/README.md).

Existing games can leave Sign in with Apple disabled. Guests can play locally without an EGS session. StoreKit purchases through EGS can use an existing EGS login. On iOS, the same local save key addresses the same data across account changes. Login does not merge local and cloud saves. Use separate keys for guests and each player, and ask before importing guest progress.

With `EGS_LOBBY_SHARED=1`, enabling or disabling Sign in with Apple, changing its team or bundle ID, or changing player bindings changes the registry signature. Before changing these settings in an existing namespace, drain all replicas, [coordinate the registry migration](../../docs/live-lobby.md) and restart with identical settings. A new namespace does not inherit saves or device registrations.

**Account binding.** Use `EGS_LOBBY_PROVIDERS` with a pre-existing player, for example `[{"provider":"apple","subject":"verified-sub","playerId":"alice"}]`. Obtain the subject from a verified binding. Never infer it from an email. Set `EGS_LOBBY_APPLE_CLIENT_ID` to the native bundle ID and set `EGS_LOBBY_APPLE_TEAM_ID`, `EGS_LOBBY_APPLE_KEY_ID` and `EGS_LOBBY_APPLE_KEY_FILE` for a private Sign in with Apple key. Restrict the absolute key path to the service user. The optional `EGS_LOBBY_APPLE_DELETION_URL` requires these sign-in credentials and only links to your HTTPS deletion flow. Revoking access does not delete the account.

POST `/lobby/apple/start` with action `login` or `revoke`. Pass its state and nonce to Apple. POST `state`, `identityToken` and `authorizationCode` to `/lobby/apple/finish`. Login exchanges the verified result for a one-use login code accepted by `claimLogin`. Revocation needs the same session bearer on both calls and fresh consent for that player. If Apple fails after local session retirement, sign in again to retry. The operator owns account deletion, data retention and pending requests. Present the configured deletion flow from the app. See [token revocation and account deletion](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple).

**StoreKit.** Set `EGS_LOBBY_DATABASE_URL` and `EGS_LOBBY_NAMESPACE` as below. Set `EGS_STOREKIT_CONFIG_FILE` to an absolute private JSON path. Use separate sandbox and production namespaces, the matching In-App Purchase key, the official [Apple Root CA G3](https://www.apple.com/certificateauthority/AppleRootCA-G3.cer) in DER and the app's exact product list. The other supported values are `Production` and `Auto-Renewable Subscription`.

```json
{
  "issuerID": "00000000-0000-0000-0000-000000000000",
  "keyID": "EXAMPLE123",
  "bundleID": "org.example.island",
  "environment": "Sandbox",
  "privateKeyFile": "/srv/keys/in-app-purchase.p8",
  "rootCertificateFile": "/srv/keys/AppleRootCA-G3.cer",
  "products": {
    "island.coin": "Consumable",
    "island.pass": "Non-Consumable"
  }
}
```

Player operations under `/lobby/storekit/` use POST with the session bearer. Send the JSON body `{}` for `account`, `entitlements` and the separate `/lobby/apple/account` endpoint. Use the `account` UUID as the purchase's appAccountToken. Send `transactionID`, `productID` and `jws` to `confirm`. EGS checks the signed transaction and retrieves independent [transaction information](https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info). Finish only after durable acknowledgement. Use `entitlements` for active items and balances. Use `consume` with a unique `requestID`, `productID` and integer `quantity` from 1 to 1,000,000. The built-in client buys one unit at a time. The server credits the verified quantity of 1–10 units per consumable transaction. Refunds can produce a negative balance after spending.

Check previously recorded orders with `reconcile` (owner) or private `refresh` (administrator) using only transaction and product IDs. Only a trusted server can call `refresh` with the `EGS_ADMIN_KEY` bearer. Keep that key off player devices. Arrange periodic refresh and verification of incoming Apple events separately. No notification receiver or OCSP client is included. Exercise expired subscriptions, refunds, refund reversals and restore in the sandbox. Keep backups and retain the transaction ledger across upgrades.

## Run the complete example

From `GameServer/`, use the [server prerequisites](../../README.md). The integration tests start an EGS service and a separate lobby on ephemeral loopback ports, generate disposable identities, play through the public GameClient and stop the processes. The example reuses the optional HTTP client enabled by `model-http`. It never calls a model.

```sh
cargo build --locked --bin egs
cargo build --locked --features model-http --example lobby
cargo test --locked --features model-http --example lobby
EGS_TEST_LOBBY=1 node --test tests/lobby.test.mjs tests/lobby-multi.test.mjs
```

To connect your own local game, run `egs serve` and `cargo run --locked --features model-http --example lobby` as separate processes. Use the port printed by each process. Supply the following variables privately to the lobby.

| Variable | Value |
| --- | --- |
| `EGS_PORT` | Port of the trusted EGS service on `127.0.0.1` |
| `EGS_ADMIN_KEY` | Same strong administrator credential as the service. The lobby does not need `EGS_SECRET`. |
| `EGS_LOBBY_IDENTITIES` | JSON array of accounts (1–128 by default) with a unique `playerId` and `credential`. Use an ASCII ID of 1–64 letters, digits, underscores or hyphens and a separate random 32-byte credential encoded as 64 hex characters. Optional `deviceCredentials` supplies up to seven additional distinct credentials for the same stable ID. |
| `EGS_LOBBY_IDENTITIES_FILE` | Alternatively supply the same JSON in a private regular file. Choose exactly one input, up to 2 MiB. A file avoids platform limits on environment variable size. |
| `EGS_LOBBY_PLAYERS` | For a configurable buzzer or Quest host, set its exact `playerCount` from 2 through 16. Omit the variable for the original two-player host. |
| `EGS_LOBBY_PORT` | Optional loopback port, default 0 for automatic selection |

Keep the administrator credential and account table out of builds, logs, URLs and browser storage. For an application, replace [IdentityProvider](service.rs) with a verifier that maps trusted login proofs to stable account IDs and access levels and checks active accounts. The local account table illustrates that boundary. Use TLS for public traffic and expose only player routes, EGS session exchange and sockets through a trusted reverse proxy. Keep `issueLogin`, `createSeason`, `recordScore` and `closeSeason` internal.

## Configure a multiplayer lobby

Run `egs serve --game buzzer --players 12 --min-players 10` first. Set `EGS_PORT` to the port it prints and start the lobby with `EGS_LOBBY_PLAYERS=12`. With this setting the lobby reads the loopback host's `/healthz` when it starts. An unavailable service, missing room settings or incompatible capacity prevents startup. Use one lobby per host configuration. Start a fresh lobby when changing the configuration. Quest accepts individual scores only and disables whole-party matchmaking. A 5v5 quiz uses `egs serve --game buzzer --players 10 --teams 2` and `EGS_LOBBY_PLAYERS=10`. Odd seats belong to `teamA` and even seats to `teamB`.

For a private invitation, each member can obtain a grant immediately. The host decides whether enough players are connected to start. In the twelve-seat example, ten players can start and bots cover the vacant seats. Automatic matching waits for all twelve distinct members before issuing any grants. The lobby's `matched` status means all player seats are assigned. A participant may still need to connect. Spectators never consume a player seat.

### Use different room sizes on one host

In this mode `create` and `match` accept an optional `room`. Omit it to use all host defaults. To request a smaller room, supply `playerCount` between 2 and the host capacity. Inside this object, `minPlayers` defaults to `playerCount` and ranges from 2 through `playerCount`. Use the default `teamCount` of 0 for individual scoring, or 2 for two teams with an even number of seats and at least four players.

~~~json
{"requestId":"table-1","room":{"playerCount":6,"minPlayers":4,"teamCount":2}}
~~~

The lobby returns the effective layout in `room` on creation and admission. Changing it on a retry returns 409. The gateway reserves that exact layout on the first grant, even for an observer. Later grants verify it again. Automatic queues match all three settings. The [multiplayer tests](../../tests/lobby-multi.test.mjs) exercise separate rooms on one host, competing invitations, queue withdrawal and a 5v5 team result.

## Requests

Send JSON objects by POST with one `Authorization: Bearer …` header. Use the player's private credential only for login. Use a one-time link code for `claimDevice` and the returned login `session` for the other requests in this table. See [player services](../../docs/player-services.md) for separate login and management credentials. Responses specify `Cache-Control: no-store`. Query strings, extra fields, bodies over 512 bytes (16 KiB for `writeSave`) and client-selected roles are rejected.

| Route | Body | Result |
| --- | --- | --- |
| `/lobby/login` | `{}` | `playerId`, `session`, Unix-second `expiresAt` and current `rooms`. Login replaces the previous ten-minute session. |
| `/lobby/logout` | `{}` | Retire the current session and return `{ok:true}`. |
| `/lobby/linkDevice` | `{}` | A primary session issues one `linkCode` with Unix-second `expiresAt`. |
| `/lobby/claimDevice` | `{}` | The link code as bearer yields a new `deviceId` and `credential` once. |
| `/lobby/devices` | `{}` | A primary session receives `devices` with each registered `deviceId` and Unix-second `createdAt`. |
| `/lobby/revokeDevice` | `{deviceId}` | A primary session removes that registration on its own account. Retries return `{ok:true}`. |
| `/lobby/readSave` | `{slot}` | Private slot, version and saved data. |
| `/lobby/writeSave` | `{slot, version, data}` | Replace with a JSON object or delete with explicit null. A missing field is invalid. |
| `/lobby/create` | `{requestId, room?}` | The owner gets `p1`, `roomId`, `joinCode`, `watchCode` and `codeExpiresAt`. |
| `/lobby/join` | `{requestId, code}` | The next distinct player gets the first available seat. A full configurable room returns 409. The original two-player invitation keeps its 403 response. |
| `/lobby/watch` | `{requestId, code}` | A watch code grants only the spectator role. |
| `/lobby/match` | `{requestId, room?}` | The first player waits as `p1`. Each other player gets the lowest vacant seat. Repeat the original request to observe `status` changing from `waiting` to `matched`. |
| `/lobby/cancel` | `{roomId}` | Withdraw your own pending match request. Others keep their seats. A retry stays `cancelled`. Use a fresh request ID after this queue fills, empties or expires. |
| `/lobby/grant` | `{roomId}` | One member's `game`, `roomId`, `seat`, `grant` and `expiresAt`. Waiting or cancelled matchmaking entries receive no grant. |
| `/lobby/roomDetails` | `{roomId}` | Read your seat and the room phase. A withdrawn player sees only their cancellation. |
| `/lobby/result` | `{roomId, matchId}` | Members receive only `roomId`, `matchId`, `phase`, `winner` and decimal-string `seq`. Take the match ID from the admitted room snapshot. |

Use one fresh request ID per intent, such as a UUID. Retrying the same ID for that player returns current membership. Changing the action or code returns 409. Room join and watch codes use ten random hexadecimal digits, expire five minutes after room creation and share a five-miss limit per player per 60-second window. Logging in again does not reset that limit. Automatic matching also expires after five minutes. Authentication failures return 401, denied membership 403, conflicting requests 409 and exhausted budgets 429.

## Connect the SDK

Pass the single-seat grant response as `grantReply` and replace both example addresses with your endpoints.

```js
import { createGameClient, createGameTicketProvider } from '../../client/index.mjs';

const client = createGameClient({ url: 'wss://game.example.invalid/v1/socket' });
const getTicket = createGameTicketProvider({
  ...grantReply, url: 'https://game.example.invalid/v1/session'
});
const room = await client.joinRoom({
  game: grantReply.game, roomId: grantReply.roomId, getTicket
});
```

The provider obtains a fresh ticket for each connection. Call `room.pause()` on suspension, await `room.resume()` on return and dispose the client on exit. On `INVALID_TICKET`, repeat login, find the same membership, request a new grant and rejoin. Login rotation does not revoke a previously issued EGS grant, ticket or socket. Those follow the [service lifetimes](../../docs/agent-workflow.md).

### Play through a room with the SDK

Create three separate `createGameCloud` clients from `@egret/egs-client/cloud`. Use the codes before they expire and give each invitee only the relevant code. Pick a unique `requestId` per intent. Preserve the ID and parameters on retry. The new methods accept an optional second `AbortSignal` argument. Cancelling a local wait cannot undo a server operation.

```js
// Each client has already signed in with its own account.
const room = { playerCount: 8, minPlayers: 2 };
const created = await host.createRoom({ requestId: 'eight-seat-table', room });
const { roomId, joinCode, watchCode } = created;
await guest.joinRoomByCode({ requestId: 'join-1', code: joinCode });
await observer.watchRoom({ requestId: 'view-1', code: watchCode });
const ref = { roomId };
const details = await guest.getRoomDetails(ref);
if (details.canRequestGrant) {
  const grantReply = await guest.getRoomGrant(roomId);
  // Connect as shown above. Each member gets a separate grant.
}
```

A login summary of `waiting` means seats remain unassigned. An invitation can still be ready, playing or even settled. `matched` means all seats were assigned. Neither status indicates presence. Read `getRoomDetails({roomId})` after login or reconnection and follow its `phase`.

| Phase | Available action |
|---|---|
| `queued` | The queue entered with `matchRoom({requestId, room})` still needs players. Offer `cancelMatch({roomId})` only when `canCancel` is true. Recheck details if the last seat races a withdrawal. |
| `admitted` | Request a grant subject to server checks. Read the authoritative snapshot for game state. Only p1 can start after the minimum is reached. While waiting for the host, offer reconnection or a fresh room with a new request ID. Spectators have read-only access. |
| `finished` | Members call `getRoomResult({roomId, matchId})` using the snapshot ID first. A confirmed final result releases active capacity once. After signing in again use the `matchId` from details to read it again. |
| `cancelled` | You withdrew or the queue expired. Use a new request ID to match again. |

Older lobbies can return 404 for details. The SDK reports `CLOUD_NOT_FOUND`. Leave the phase unknown and use the known admission path or suggest upgrading the lobby. Avoid automatic create or join retries. Reconcile membership after timeouts.

## Cloud saves

Use a dedicated PostgreSQL database on `127.0.0.1`. Supply both variables below to enable saves. Without either setting the lobby starts independently and the save routes return 404. Supplying only one fails startup.

| Variable | Purpose |
| --- | --- |
| `EGS_LOBBY_DATABASE_URL` | Private PostgreSQL connection string. The role must be able to create tables, indexes and the `public.egs_social_id` sequence and access data for [saves](saves.rs), [devices](saves/devices.rs), [social features](saves/social.rs) and [competitions](saves/ranks.rs). The example uses a loopback connection without TLS. |
| `EGS_LOBBY_NAMESPACE` | Stable game identifier of 1–64 ASCII letters, digits, underscores or hyphens. Use different names for staging and production. Never reassign a player ID to another person. |

Each verified identity owns slots 0–7 per namespace. Only the server selects the namespace and player. A read returns `{slot, version, data}`. Version `"0"` means never written. Supply the exact decimal string on writes. One atomic insert or conditional update wins across processes. Deleting with `deleteSave(slot, version)` stores a new version with null data. Old devices cannot recreate a deleted slot by retrying version zero.

Bundle the [optional client](../../client/cloud.mjs) with your application. New editable projects include it under `client/`. The built-in public Play allowlist is unchanged. Keep credentials in the application's secure login flow. The example stores client preferences and local progress. Verify awards, purchases and competitive scores independently on the server.

~~~js
import { createGameCloud } from '../../client/cloud.mjs';

export async function saveCheckpoint(credential, nextLevel) {
  const cloud = createGameCloud({ url: 'https://game.example.invalid/lobby' });
  try {
    await cloud.login(credential);
    const slot = await cloud.readSave(0);
    const level = Math.max(slot.data?.level ?? 0, nextLevel);
    return await cloud.writeSave(0, slot.version, { ...slot.data, level });
  } finally {
    await cloud.logout().catch(() => {});
    cloud.dispose();
  }
}
~~~

On `SAVE_CONFLICT` (409), reload and reconcile the user's intent. A timeout or 503 can leave the commit outcome unknown. Read again before writing. A successful `login` returns only `playerId`, `expiresAt` and room summaries. Use `getRoomGrant(roomId)` on the same client to obtain a single private seat grant. `logout()` forgets the session locally and requests server revocation. `dispose()` cancels local work only. Session rotation and logout affect a single lobby by default and all compatible replicas with `EGS_LOBBY_SHARED=1`.

Run the [PostgreSQL checks](../../tests/cloud.test.mjs) with disposable test data. Set `EGS_TEST_DATABASE_URL` to the loopback database. Run from the complete checkout after the builds above. An optional `EGS_BROWSER` path enables the browser test with Wing's Playwright installation. It routes a test origin to the local lobby.

~~~sh
cargo test --locked --features model-http --example lobby -- --include-ignored
EGS_TEST_LOBBY=1 node --test tests/devices.test.mjs tests/cloud.test.mjs client/tests/cloud.test.mjs
~~~

The [Rust store](saves.rs) uses up to four active connections. The [native adapter](../../client/cloud-native.mjs) uses the RSDK network profile. Each write body and the stored JSON payload must fit within 16 KiB each. Use JSON objects with finite numbers and strings. Encode large integers as strings for JavaScript.

## Link another device

Enable the same two settings as for cloud saves. With both absent, the four enrollment routes return 404. The [device registry](saves/devices.rs) stores separate SHA-256 digests of random 32-byte codes and credentials. Use the same account configuration in every lobby sharing a game namespace.

1. On the original device, use `login` with the primary account credential and call `linkDevice()`. Transfer the returned `linkCode` privately. Codes and credentials issued by this flow have 64 lowercase hexadecimal characters each. Each `deviceId` has 32. Anyone holding it can add a device for the next 120 seconds. Issuing a new code replaces the previous one.
2. On the new device, call `claimDevice(linkCode)`, protect the returned credential in the application's secure storage and call `login(credential)`. Keep secrets out of URLs, logs, screenshots, source and localStorage. A failed or lost response may leave a registered device. Check the list, revoke unrecognized entries and issue a fresh code.
3. To manage devices, sign in again with the primary credential. Each login replaces the previous session in that lobby. Use `listDevices()` and `revokeDevice(deviceId)`. Up to seven devices per player and game can be enrolled. The configured `deviceCredentials` are separate, cannot manage devices and must be rotated in the account configuration.

Invalid, expired or used codes return 401. A secondary session cannot manage devices (403). A full registry returns 429. Successful removal invalidates any outstanding code and blocks subsequent device logins and session requests across lobbies sharing this database and namespace. It leaves issued EGS grants, tickets and active sockets on their existing lifetimes. Removing an account from configuration preserves its devices and saves. Revoke unwanted registrations before removal. Restoring the same player ID restores access for any remaining registered credentials. The example relies on an existing account and does not implement account recovery.

In a [standalone source kit](../../release/README.md), build both the CLI and lobby in the same profile. From `GameServer/` with `EGS_TEST_DATABASE_URL` set and `EGS_BROWSER` unset, run `EGS_TEST_LOBBY=1 node --test tests/cloud.test.mjs tests/devices.test.mjs`. These tests load the client from the generated game and need no workspace packages. For a release build point `EGS_BIN` at the release executable. The browser case, general lobby suite and SDK unit tests use the full checkout.

The [device integration tests](../../tests/devices.test.mjs) use two independent processes to compete for one code and verify revocation across restarts.

## Limits

EGS 0.4.1 counts all 128 retained rooms against one limit. Since 0.4.2, EGS counts active rooms separately. Set the following optional limits at startup using positive decimal integers without leading zeros. Invalid settings prevent startup.

| Variable | Default | Maximum | Scope |
| --- | ---: | ---: | --- |
| `EGS_LOBBY_MAX_ROOMS` | 128 | 512 | Active rooms, including open queues |
| `EGS_LOBBY_MAX_PARTIES` | 128 | 512 | Active parties |
| `EGS_LOBBY_MAX_RECEIPTS` | 4096 | 8192 | Room entry receipts |
| `EGS_LOBBY_MAX_ACCOUNTS` | 128 | 2048 | Accounts loaded by this process |
| `EGS_LOBBY_MAX_STREAMS` | 128 | 2048 | Live social sockets on this process, up to two per account |

After a match ends, have one member call `/lobby/result` with the original room and match IDs. When the lobby verifies a committed `finished` result, it releases active capacity for that room, its creator and its matched parties. Closing sockets alone does not release it. A cancelled queue also frees its active slot. New grants for a retired room return 409 and its invitations stop working. Existing grants and tickets follow their original lifetimes. Original members can recover the result. Retry the original request ID for the same assignment, or use a fresh ID to start another room.

Rooms and entry receipts expire one hour after creation of the room. Matched parties remain available for five minutes after matching. Each registry caps total retained rooms and parties separately at its corresponding active limit plus 512. Each player may create up to 16 active rooms and retain up to 128 memberships and 128 room receipts. Party operations have a separate 4096-receipt budget with 128 per player. Exhausting a budget can still return 429. Shared registries require identical admission settings and retain the [8 MiB snapshot limit](../../docs/live-lobby.md).

Membership, queue state and receipts are local unless sharing is enabled. The spectator membership limit is 60 minus the configured player capacity. Multiple tabs count as separate live connections. Since 0.4, the first result read uses a spectator ticket and a single `observe` frame on `/v1/socket`. The owner sends one committed public view and closes the socket without taking a live seat. The lobby shares overlapping reads of the same room, layout and match within one process. Each caller still needs membership and the exact match ID. Node socket, room inbox and lobby request limits still apply. If an older gateway rejects this frame with `INVALID_JOIN`, the lobby retries once with a temporary spectator join, which requires a free spectator slot. A different match returns 409. An observed final result stays cached until the lobby forgets that room. A match already evicted from an in-memory EGS service may be unavailable. For durable settlement, read the committed results in [PostgreSQL](../../deploy/README.md) and persist membership and idempotency keys in the business service.
