# Configuring a shared world in EGS

English | [简体中文](world.zh-CN.md) · [EGS](../README.md) · [Design decisions and measurements](world-evaluation.md)

Install the [0.8.3 CLI and client](../release/README.md) or build from source. With npm, use `npx egs` in place of `"$EGS_BIN"` in the examples. EGS 0.6.0 room packages, turn-based rules and [lobby messages](live-lobby.md) keep their existing contracts. A world runs one simulation with optional PostgreSQL persistence with up to 100 occupied or reserved seats. Run one instance per logical realm. The application chooses a realm and provides account and group membership.

## Start with the game

| Game | Example arguments | What a player gets |
| --- | --- | --- |
| Cooperative room | `--global --sync-hz 20 --chat room` | All actors are visible. Text stays within each granted room. |
| Tactical arena | `--view-meters 80 --sync-hz 15 --chat party` | Exact local players, team chat only. |
| Exploration | `--view-meters 250 --sync-hz 5 --overview-meters 1000 --chat nearby --nearby-meters 100` | Longer sight, shorter speech range and coarse population counts. |
| No text | Omit `--chat` | No text routes. Parties still control friendly fire and may use voice. |

Use the repository root with a POSIX shell. Supply a different private `EGS_WORLD_ADMIN_KEY` to each server and its trusted game backend through secret management. Use at least 32 random printable ASCII characters with no spaces. Keep keys out of command lines and browser bundles. On Windows point `EGS_BIN` at the corresponding .exe.

~~~sh
cargo build --locked --manifest-path GameServer/Cargo.toml
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
"$EGS_BIN" world --realm north --port 8790 --map-width-meters 30000 --map-height-meters 8000 \
  --view-meters 135 --sync-hz 10 --nearby-meters 200 --chat party,room,nearby,ext:supply
# In another terminal with a different key
"$EGS_BIN" world --realm south --port 8791 --global --sync-hz 20 --chat nearby,guild --nearby-meters 50
~~~

- Set independent width and height in whole metres. The default is 4,096 on each axis. Coordinates on the wire are integer centimetres from zero to one centimetre short of each edge. Spawn defaults to the centre. The bound of 21,474,836 metres per axis follows from the coordinate representation. It makes no promise about terrain streaming or client rendering.
- Choose a circular `--view-meters` (default 64) for discovery, precise state and pursuit, or explicitly choose `--global`. Only occupied cells are indexed. The server checks distances at the individual observer, including at the boundary. When a player leaves view, discard their state. A return supplies a new full record. An unseen actor cannot be targeted by ID.
- `--sync-hz` accepts 1–20 (default 10). A fixed 20 Hz simulation runs regardless of the replication cadence. Non-divisors distribute sends over those steps. Movement and action deltas compare with the last sent state, so a slow connection can skip superseded views. Combat events travel separately. The optional `--overview-meters` exposes occupied square counts every second, including reconnect reservations. Leave this off for fog of war.
- `--chat` enables an ordered subset of `world,guild,party,room,nearby` and up to 16 named routes like `ext:supply`. A typo or duplicate fails at startup. `--nearby-meters` independently sets an inclusive speech radius. Without an override it follows the configured view radius (64 m for global). A larger radius reveals the sender ID and text beyond sight. Select it deliberately. Distance is straight-line without terrain occlusion.
- Inspect `world.map` and `world.chat` after connecting. Build tabs from `chat.channels` and refresh them on `membership`. A muted user can listen and read. Deployment settings apply at launch. Live membership changes do not require a restart.

## Join and communicate

Expose only `/world/v1/socket` through an authenticated, rate-limited WSS edge with an origin policy. The binary listens on loopback. Keep status and management routes private. The snippets assume an authenticated account and application UI callbacks.

~~~js
// Game backend. Get identity and permissions from the authenticated account.
const res = await fetch('http://127.0.0.1:8790/world/v1/tickets', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + process.env.EGS_WORLD_ADMIN_KEY,
             'Content-Type': 'application/json' },
  body: JSON.stringify({ realm: 'north', player: account.numericId, party: 8, room: 'bridge', revision: 1,
    channels: ['supply'], entry: [6200, 3200], mounted: true })
});
if (!res.ok) throw new Error('WORLD_UNAVAILABLE');
const { ticket } = await res.json(); // Return only to this player over HTTPS.
~~~

~~~js
// Browser. Render from actors and provide the private ticket out of band.
import { openWorld } from '@egret/egs-client/world';
const world = await openWorld({
  endpoint: 'ws://127.0.0.1:8790/world/v1/socket', realm: 'north', ticket,
  onEvent(message, actors) {
    if (message.type === 'combat') showHits(message.impacts);
    if (message.type === 'chat') showText(message.text);
    if (message.type === 'delta' || message.type === 'snapshot') draw(actors);
  }
});
console.log(world.chat.channels); // ['party', 'room', 'nearby', 'ext:supply']
world.send({ op: 'move', x: 1, y: 0 });
world.send({ op: 'say', channel: 'ext:supply', text: 'Bridge secure' });
// Reissue held movement or pursuit within one second. Stop on focus loss.
world.send({ op: 'move', x: 0, y: 0 });
~~~

A ticket expires in 30 seconds and is consumed by the first WebSocket text frame within four seconds of opening. Never put credentials in URLs or diagnostics. One player can occupy one seat. Losing a connection stops held controls and reserves the actor for 30 seconds by default. Issuing a new ticket replaces the previous ticket for this player. Obtain a fresh ticket with matching grants and mount. A snapshot recovers current state. Previously committed hits still resolve.

| Route | Audience in this realm |
| --- | --- |
| `world` | All connected members except blocked pairs |
| `guild` | Members of the selected guild. Supply `guild` when the sender belongs to more than one. |
| `party` | Matching nonzero numeric party |
| `room` | Matching backend-assigned room. An existing lobby must pass the room explicitly. |
| `nearby` | Players in range at send time, even across a grid edge |
| `ext:ID` | Explicitly enabled route and matching backend `channels` grants |

Use nonzero u32 player IDs. Party zero means solo. Guild, room and extension IDs allow 1–64 ASCII letters, digits, hyphens and underscores. A grant supports up to eight guilds, 16 extension IDs and 128 blocked players. Blocking works in both directions for text. Render messages as plain text. Each sender can send one message of up to 512 UTF-8 bytes per 500 ms across all routes. No history is stored. Limit each incoming frame to 2 KiB and each connection to 60 regular inputs per second plus 10 heartbeat frames. A 256-event queue closes a slow consumer on overflow.

POST the complete social grant to `/world/v1/membership` with the same backend authorization. For example, `{"realm":"north","player":8,"revision":2,"party":4,"guilds":["dawn"],"room":"gate","muted":false}`. Omit spawn and mount. Omitted social fields clear on replacement. Increase the revision for changes. Identical retries are safe. A conflicting or older update returns 409. Changes to an existing seat invalidate pending tickets. An absent seat returns 404. Keep durable revisions in the game backend.

Use movement axes in {-1,0,1}. Other commands include `{op:'pursue',target:2}`, `{op:'attack',target:2,side:'thrust'}`, `{op:'guard',side:'left'}` or `{op:'respawn'}`. Directions include left, right and thrust. Guard accepts null to release. Attacks wind up for five steps and recover by step 15. Contact checks reach (3.1 m), position, facing, party and matching guard at impact. A sustained mounted thrust deals 45 instead of 25. Simultaneous strikes can defeat both participants. Respawn after 100 steps. Cells filter visibility within one map owner, so crossing a boundary never transfers character authority.

## Optional Agora adapter

Install the token builder only in the backend. Use a dedicated Agora project or unique realm names per project. Confirm co-host privilege authentication is enabled before setting the flag. See [token authentication](https://doc.shengwang.cn/doc/rtc/javascript/basic-features/token-authentication) and [Web SDK 4.x](https://api-ref.agora.io/en/video-sdk/web/4.x/interfaces/iagorartcclient.html).

~~~js
// Trusted Node backend only. Pin agora-token@2.0.7 for this module API.
import rtc from 'agora-token/src/AccessToken2.js';
import { createWorldMediaIssuer } from './GameServer/extensions/agoraIssuer.mjs';
const issue = createWorldMediaIssuer({
  port: 8790, realm: 'north', adminKey: process.env.EGS_WORLD_ADMIN_KEY,
  appId: process.env.AGORA_APP_ID, certificate: process.env.AGORA_APP_CERTIFICATE,
  rtc, cohostEnabled: process.env.AGORA_COHOST_ENABLED === '1'
});
// Authenticate and rate-limit each request, including renewals. Set Cache-Control: no-store.
const response = await issue(account.numericId, { kind: body.kind, handle: body.handle });
~~~

~~~js
// Browser. requestMedia calls the game's authenticated HTTPS endpoint.
import { joinWorldMedia } from '@egret/egs-client/agora';
const media = await joinWorldMedia({
  sdk: AgoraRTC, kind: 'voice', signal: world.mediaSignal,
  authorize: kind => requestMedia(world.mediaRequest(kind)),
  onTrack: (track, uid, type) => type === 'audio' ? track.play() : track.play(videoSlot(uid)),
  onError: showMediaError
});
// A player gesture can call await media.microphone() and await media.mute(true).
// With kind 'live', an authorized host can call await media.broadcast(gameVideoTrack).
// On exit call await media.leave() and world.close().
~~~

EGS resolves voice to the current party and live video to the realm. Only an unmuted broadcaster may publish live video. A membership change or disconnection aborts the media session. Rejoin with a fresh authorization as needed. A previously issued 90-second token can remain valid until expiry. Enforce immediate revocation through the provider when necessary. The game must obtain user consent for capture. Media flows through the provider, outside the EGS socket.

## Deploy chat independently

Use separate OS processes and resource limits for busy games. The preceding single-process example is convenient for development. In the setup below run each command in its own terminal, with separate `EGS_WORLD_ADMIN_KEY` and `EGS_CHAT_ADMIN_KEY`. Provide both processes a third, shared `EGS_POSITION_KEY` only for nearby chat. Use different keys per realm. Omit `--positions`, `--world-port` and that key for non-spatial chat. Specify the radius explicitly for a standalone service if 64 m is unsuitable.

~~~sh
"$EGS_BIN" world --realm north --port 8790 --positions --grace-seconds 45 --auto-guard
"$EGS_BIN" chat --realm north --port 8792 --chat party,room,nearby --world-port 8790 --nearby-meters 120
~~~

~~~js
import { maintainWorld } from '@egret/egs-client/world';

function serviceLink(service, endpoint) {
  return maintainWorld({
    realm: 'north', endpoint, service,
    authorize: ({ signal }) => getFreshTicket(service, signal),
    onReady(session, returning) {
      if (returning && !session.resumed) discardPreviousSession(service);
      if (service === 'world') draw(session.actors);
      else refreshChannels(session.chat);
    },
    onState: (state, cause) => showStatus(service, state, cause),
    onEvent: event => receive(service, event)
  });
}
const game = serviceLink('world', 'ws://127.0.0.1:8790/world/v1/socket');
const chat = serviceLink('chat', 'ws://127.0.0.1:8792/chat/v1/socket');
// On exit close both links. During recovery link.current is undefined.
~~~

Each process owns its own admission and bounded queues. Issue two one-use tickets via the corresponding backend `/world/v1/tickets` and `/chat/v1/tickets` APIs. Keep the same authenticated player ID. Omit entry, mount and broadcasting in a text grant. Update both membership projections with monotonically increasing revisions. For isolated chat, use `openChat` or the managed link above. Only the world issues media grants. A chat failure cannot cancel a committed attack. The chat process rejects combat input.

For deployment on separate hosts, terminate each public WSS connection at its own edge and forward the internal positions feed through a private mutually authenticated tunnel bound to loopback. Never expose management routes or the feed to game clients. The chat server pulls online IDs and coordinates from a single private connection at most ten times a second. When a pull fails or the sample is 400 ms old, nearby chat fails closed. Other channels continue. Players may move between samples. Avoid nearby text for security-sensitive proximity checks.

`--grace-seconds` accepts 0–300 per service. Start the timer when the server detects loss. The server probes the connection every five seconds and checks for 15 seconds without inbound traffic. The managed browser client probes idle links and retries when a probe interval passes without a reply. A new identity ends recovery before exposing the new snapshot. Default detached characters stop. With `--auto-guard` they defend against thrusts subject to the normal cooldown. They cannot start attacks, use items or collect rewards automatically. Resuming clears guard and held movement. `maintainWorld` uses fresh tickets, a 3 s authorization timeout, an 8 s join timeout and up to six attempts with jittered backoff. For transient ticket-service failures, use `throw new Error('TEMPORARY')` or reject the authorization promise with that error. A permanent refusal ends retries. Explicit closure cancels pending attempts. A later connection can be a new seat, so check `session.resumed` and render the new snapshot. No strike, purchase or previous input is replayed.

Motion-only deltas use the optional `egs-motion-v1` WebSocket subprotocol. IDs and absolute centimetres use variable-length integers. One byte carries facing. First snapshots, contacts, actions and actor changes remain JSON. Select `compact: false` with `openWorld` for the JSON comparison. Use TLS at the network boundary. Keep generic compression off for credentials and free-form text. See [OWASP's WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).

## Durable worlds and independent encounters

A small game can omit both flags. For a persistent world, give each process its own `EGS_WORLD_ADMIN_KEY`. Use the same private PostgreSQL database via `EGS_WORLD_DATABASE_URL` on 127.0.0.1 or ::1. On separate hosts use an authenticated encrypted tunnel to a dedicated database session. Transaction pooling breaks the ownership lock. Bind only the game socket at each WSS edge. Set a positive reconnect window.

~~~sh
"$EGS_BIN" world --realm north --port 8790 --durable
"$EGS_BIN" world --realm duel --port 8791 --durable --arena
~~~

The backend sends JSON to `POST /world/v1/durable` with the receiving process's bearer key. Assign a globally unique encounter ID, never reuse it, and keep the roster in ascending order. One arena process can run one match at a time. Run multiple arenas for concurrent matches. Use matching map dimensions. The two processes exchange positions in centimetres.

| Where | Request | Result |
| --- | --- | --- |
| north | `{"op":"offer","id":"trial7","target":"duel","players":[1,2]}` | Two to 100 online players representing at least two sides leave the map and retain reserved seats. A dead, cooling-down or targeted participant blocks departure. |
| duel | `{"op":"claim","id":"trial7"}` | Admit the transferred roster only. Issue fresh tickets with realm `duel`, `encounter:"trial7"`, the same membership, loadout and revision, and no broadcast privilege. Switch sessions with `openWorld`. |
| duel | `{"op":"finish","id":"trial7"}` | Requires at most one surviving side. Zero survivors is a draw. The server determines HP and winners. |
| north | `{"op":"return","id":"trial7"}` | Reserve the original positions, restore health and cooldown from the result, record one win per survivor and enqueue the outcome atomically. Rejoin north with fresh tickets without an encounter ID. |

Each nonzero party forms a side. Each player with party zero fights alone. Only surviving players receive a win. Both services support `inspect` with the same ID. Before claim, the origin can `cancel`. While a battle is undecided the arena backend can `abort`, then the origin must call `return`. An abort restores original conditions and gives no win. Set a join deadline in the game backend and reconcile pending IDs after a crash. Seats remain reserved until explicitly resolved. Play starts once everyone is connected together. Do not allow clients to choose a winner, grant, arena or deadline. The arena locks teams, disables respawn and disallows social updates. Reconcile social permissions before issuing return tickets.

If the reply is lost, inspect or repeat the same operation and check the **current phase**. HTTP 409 indicates a state conflict. Back off on 429 or 503. `{"op":"rewards","player":1}` reads the win count. The built-in award is a win, with inventory rules left to the game. To publish the outcome to a durable broker use the backend adapter.

~~~js
import { forwardWorldResult } from './GameServer/extensions/worldRelay.mjs';
await forwardWorldResult({
  port: 8790, realm: 'north', adminKey: process.env.EGS_WORLD_ADMIN_KEY,
  async publish({ key, value, signal }) {
    await gameStore.applyOnce(key, value, { signal });
    return true;
  }
});
~~~

Call again after each completion. Back off on an empty queue or error. A single `pull` leases a record for five seconds. `ack` requires its ID and current lease. The adapter allows four seconds, propagates cancellation and acknowledges only a confirmed publish. A consumer must store the stable key with its transaction, including after a broker crash. Delivery can repeat. Keep receipts as long as IDs can recur and plan storage retention and backups.

Checkpoints run roughly once a second outside the 20 Hz simulation. Use `{"op":"save"}` for an explicit barrier. On restart actors resume disconnected, preserving pending strikes and clearing held controls. Disconnected seats retain their remaining grace. An ordinary movement after the last committed save may roll back. A database-session lock and an increasing owner epoch fence writes. A local three-second deadline stops an isolated owner. A successor waits 3.25 seconds on takeover before serving traffic. Use the same realm, role and dimensions on restart. This recovers active seats, not a permanent character inventory after seat expiry.

## Disconnect policy

Choose either `--auto-guard` or a JSON rule list. Example for controlled retreat and defense:

~~~sh
"$EGS_BIN" world --realm road --pilot '{"every_ticks":4,"rules":[{"hp_at_most":20,"action":{"kind":"returnHome"}},{"hostile_within_meters":8,"action":{"kind":"guard","side":"left"}},{"action":{"kind":"followParty"}}]}'
~~~

The first applicable rule wins. Use 1–8 rules, 1–20 ticks and at most 4096 bytes. Other actions are `stop` and `engage` (requires `side`). Only visible opponents qualify, with nearest distance and player ID breaking ties. Normal movement, friendly fire and attack timing apply. Choose attack rules carefully because a win while disconnected still counts. Control returns on join. An arena seat remains after grace expires, with input cleared. The default reconnect policy allows longer waits when a previous connection still holds the seat.
