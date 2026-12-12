# Two-player lobby

English | [简体中文](README.zh-CN.md)

This standalone Rust example adds identity, invitations and matchmaking beside [EGS](../../README.md). A game can keep its own account system. The lobby decides who owns each seat. EGS still authenticates socket admission and commits match actions. The default path needs no database. The optional save store reuses the existing PostgreSQL driver.

## Run the complete example

From `GameServer/`, use the [server prerequisites](../../README.md). The integration tests start an EGS service and a separate lobby on ephemeral loopback ports, generate disposable identities, play through the public GameClient and stop the processes. The example reuses the optional HTTP client enabled by `model-http`. It never calls a model.

```sh
cargo build --locked --bin egs
cargo build --locked --features model-http --example lobby
cargo test --locked --features model-http --example lobby
EGS_TEST_LOBBY=1 node --test tests/lobby.test.mjs
```

To connect your own local game, run `egs serve` and `cargo run --locked --features model-http --example lobby` as separate processes. Use the port printed by each process. Supply the following variables privately to the lobby.

| Variable | Value |
| --- | --- |
| `EGS_PORT` | Port of the trusted EGS service on `127.0.0.1` |
| `EGS_ADMIN_KEY` | Same strong administrator credential as the service. The lobby does not need `EGS_SECRET`. |
| `EGS_LOBBY_IDENTITIES` | JSON array of 1–128 objects with a unique `playerId` and `credential`. Use an ASCII ID of 1–64 letters, digits, underscores or hyphens and a separate random 32-byte credential encoded as 64 hex characters. Optional `deviceCredentials` supplies up to seven additional distinct credentials for the same stable ID. |
| `EGS_LOBBY_PORT` | Optional loopback port, default 0 for automatic selection |

Keep the administrator credential and account table out of builds, logs, URLs and browser storage. For an application, replace [IdentityProvider](service.rs) with a verifier returning a stable account ID from a trusted login proof. The local account table illustrates that boundary. Use TLS for public traffic and expose only the lobby, EGS session exchange and socket routes through a trusted reverse proxy.

## Requests

Send JSON objects by POST with one `Authorization: Bearer …` header. Use the player's private credential only for login. All other requests use its returned `session`. Responses specify `Cache-Control: no-store`. Query strings, extra fields, bodies over 512 bytes (16 KiB for `writeSave`) and client-selected roles are rejected.

| Route | Body | Result |
| --- | --- | --- |
| `/lobby/login` | `{}` | `playerId`, `session`, Unix-second `expiresAt` and current `rooms`. Login replaces the previous ten-minute session. |
| `/lobby/logout` | `{}` | Retire the current session and return `{ok:true}`. |
| `/lobby/readSave` | `{slot}` | Private slot, version and saved data. |
| `/lobby/writeSave` | `{slot, version, data}` | Replace with a JSON object or delete with explicit null. A missing field is invalid. |
| `/lobby/create` | `{requestId}` | The owner gets `p1`, `roomId`, `joinCode`, `watchCode` and `codeExpiresAt`. |
| `/lobby/join` | `{requestId, code}` | The first other player using the join code gets `p2`. Occupied seats cannot be taken. |
| `/lobby/watch` | `{requestId, code}` | A watch code grants only the spectator role. |
| `/lobby/match` | `{requestId}` | The first player waits as `p1`. The next distinct player gets `p2`. Repeat the original request to observe `status` changing from `waiting` to `matched`. |
| `/lobby/cancel` | `{roomId}` | Only the owner can cancel a waiting match. A retry stays `cancelled`. Use a fresh request ID to queue again. |
| `/lobby/grant` | `{roomId}` | One member's `game`, `roomId`, `seat`, `grant` and `expiresAt`. Waiting or cancelled matchmaking entries receive no grant. |
| `/lobby/result` | `{roomId, matchId}` | Members receive only `roomId`, `matchId`, `phase`, `winner` and decimal-string `seq`. Take the match ID from the admitted room snapshot. |

Use one fresh request ID per intent, such as a UUID. Retrying the same ID for that player returns current membership. Changing the action or code returns 409. Codes use ten random hexadecimal digits, expire five minutes after room creation and share a five-miss limit per player per 60-second window. Logging in again does not reset that limit. Automatic matching also expires after five minutes. Authentication failures return 401, denied membership 403, conflicting requests 409 and exhausted budgets 429.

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

## Cloud saves

Use a dedicated PostgreSQL database on `127.0.0.1`. Supply both variables below to enable saves. Without either setting the lobby starts independently and the save routes return 404. Supplying only one fails startup.

| Variable | Purpose |
| --- | --- |
| `EGS_LOBBY_DATABASE_URL` | Private PostgreSQL connection string. The role needs permission to create and access `public.egs_lobby_saves`. The example uses a loopback connection without TLS. |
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

On `SAVE_CONFLICT` (409), reload and reconcile the user's intent. A timeout or 503 can leave the commit outcome unknown. Read again before writing. A successful `login` returns only `playerId`, `expiresAt` and room summaries. Use `getRoomGrant(roomId)` on the same client to obtain a single private seat grant. `logout()` forgets the session locally and requests server revocation. `dispose()` cancels local work only. Login rotation and revocation apply to a single lobby process. Separate instances share save versions, not sessions.

Run the [PostgreSQL checks](../../tests/cloud.test.mjs) with disposable test data. Set `EGS_TEST_DATABASE_URL` to the loopback database. Run from the complete checkout after the builds above. An optional `EGS_BROWSER` path enables the browser test with Wing's Playwright installation. It routes a test origin to the local lobby.

~~~sh
cargo test --locked --features model-http --example lobby -- --include-ignored
EGS_TEST_LOBBY=1 node --test tests/cloud.test.mjs client/tests/cloud.test.mjs
~~~

The [Rust store](saves.rs) uses up to four active connections. The [native adapter](../../client/cloud-native.mjs) uses the RSDK network profile. Each write body and the stored JSON payload must fit within 16 KiB each. Use JSON objects with finite numbers and strings. Encode large integers as strings for JavaScript.

## Limits

This sample holds at most 128 rooms for one hour each, 16 created rooms per player, 4,096 request receipts in total and 128 per player. Membership, queue state and receipts are local to one process. The first result read opens a short-lived spectator connection and checks the exact match ID. A different match returns 409. An observed final result stays cached until the lobby forgets that room. A match already evicted from an in-memory EGS service may be unavailable. For durable settlement, read the committed results in [PostgreSQL](../../deploy/README.md) and persist membership and idempotency keys in the business service.
