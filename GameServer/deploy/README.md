# Deploy Egret Game Server and run three nodes locally

English | [简体中文](README.zh-CN.md) · [Egret Game Server](../README.md) · [Recovery verification](verification.md)

## Size a host and choose ports

Installing the CLI or client alone creates no system service, persistent listener or firewall rule. Start the Rust gateway with `egs serve`. It runs Node.js 26.7.0 child processes for the rules. The [source and CLI guide](../release/README.md) lists the Rust build tools. The final container already contains the compiled executable and Node.js.

| Deployment | Suggested starting point on Linux | Processes |
| --- | --- | --- |
| Small trial with a 10–12 seat quiz room | 2 vCPU, 4 GB RAM, 40 GB SSD | One EGS gateway and its workers. In-memory rooms do not survive restart. |
| Multiple rooms with persistent state and local lobby | 4 vCPU, 8 GB RAM, 80 GB SSD | Gateway, workers, PostgreSQL and the optional [lobby](../examples/lobby/README.md) for sign-in, invitations and matchmaking. |
| Local recovery exercise below | Size for three worker pools and a shared database | Three gateways and PostgreSQL 16.16. The example does not start the lobby or a TLS proxy. |

These are planning estimates. Use the [capacity checks](../docs/stability.md) and a sustained test of your own game to measure memory, tail latency and database growth before selecting a production host. Reserve separate space for backups. The 64 rooms and 512 sockets per node are admission limits. Edited rules run a separate worker per room. Redis, a message broker and Kubernetes are optional infrastructure outside the example.

| TCP port | Reachability and purpose |
| --- | --- |
| 443 | Suggested public HTTPS and WSS entry on a TLS proxy. Forward WebSocket upgrades for `/v1/socket`. Allow only client routes. Keep `/v1/rooms` and `/v1/grants` private. |
| 80 | Optional HTTP redirect or certificate validation when required by the proxy. |
| 8787 | Default `127.0.0.1` HTTP and WebSocket listener for both `dev` and `serve`. Use `--port 0` to choose an available port. Keep `/healthz` internal. |
| 8788, 8789 | Additional loopback mappings for nodes two and three in this example. Each container listens on 8787. |
| 5432 | Private PostgreSQL connection only. No host port is published by Compose. |
| `EGS_LOBBY_PORT` | Optional lobby on loopback. The default 0 picks an available port. Set a fixed port for the proxy and set `EGS_PORT` to the gateway port. |

The game gateway needs no UDP port. If using a separate voice service, size its network independently. Provide two distinct random secrets of at least 32 bytes each through `EGS_SECRET` and `EGS_ADMIN_KEY` for `serve`. Set `EGS_DATABASE_URL` for persistent rooms or peer routing. Use a private network for node traffic. The example below uses plaintext internally.

Each node with `EGS_DATABASE_URL` keeps up to six PostgreSQL sessions: four for room actors, one for admission and one for node upkeep. Admission never takes a room session; when its one session stays busy for 100 ms, the request is answered `ROOM_UNAVAILABLE` or HTTP 503 and the client retries. A fleet router uses one admission session. Size `max_connections` for six sessions per node plus `egs export-replay` and operator tools. On first boot one node installs the schema while the others wait for it, up to 60 seconds, on a separate short-lived session; a fleet installs it before starting its nodes.

Once a second each node renews the leases of all rooms it runs in one statement on its upkeep session, skipping a room whose own write holds its row. Each commit or refusal also extends its room's lease, so a long control step no longer outlives the four-second lease. An expired lease is never renewed; the room is suspended until a later claim recovers it. `egs export-replay` reads one read-only snapshot on its own session without locking the room, so a live room keeps committing while it runs. The export has 60 seconds instead of the three seconds of a room write; it was tested with 100,000 events, about an hour of Dribble play.

## What runs automatically

`egs build` creates a game package with a file manifest. The [CI workflow](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/game-server.yml) starts a disposable Compose stack, checks that the three gateways agree on one room and one winning buzz, then removes the test volume. Recovery runs separately. A release tag does not configure your server, install a proxy, migrate a running database or switch player traffic. The commands below deploy the bundled sample to the Docker host you choose. Never use the CI volume cleanup on persistent data.

### Example measurements

On 13 December 2026, the default 0.4.1 release build from [4b399137](https://github.com/cnedwin/Egret_rebuild/commit/4b3991371ab8d03c5a24c2518b0539ecd7089f43) ran `node deploy/capacity.mjs` on an Apple M4 Pro with macOS 27.2.1 and Node.js 26.7.0. The largest sampled sum of gateway and worker RSS for one 12-player quiz was 111.9 MiB in memory and 108.1 MiB with PostgreSQL. For 64 two-player Dribble rooms over five seconds it was 442.4 and 435.9 MiB respectively. These are short local snapshots. RSS can count shared pages more than once and sampling can miss peaks. The measurements exclude clients, proxy, database and lobby.

## Plan for 100 party rooms

A node is one `egs serve` process. One machine can run several nodes. The three services in [compose.yaml](compose.yaml) have explicit names, ports and peer lists so a test can join one room through different gateways. Three is the size of that example. A single node works without peers. For 100 simultaneous rooms of 4–12 players, evaluate **one Linux host with 8 vCPU, 16 GB RAM and 100 GB NVMe**, four EGS processes, PostgreSQL and a reverse proxy. This is a starting estimate for a load test. Provision more storage for recordings, logs, backups and database growth as needed.

With players connected directly to the room owner, the lower bound is the larger of `ceil(rooms / 64)` and `ceil(connections / 512)`. The [room limit](../src/room.rs) and [WebSocket limit](../src/gateway/capacity.rs) are independent. At 100 rooms, 400 and 800 players each require at least two nodes. With 1,200 players, three nodes are the arithmetic minimum. Four nodes at 25 full rooms and 300 players each leave more headroom. A spectator, an overlapping reconnect or a relayed session also consumes capacity. A relay occupies a connection at both gateways. Count that load per node. A socket takes a connection only after its credential verifies. Until then it waits in a separate budget of 64 sockets per node, or 64 per allowed node at the fleet router, for at most two seconds. When that budget is full, the socket that has waited longest is closed with `ROOM_UNAVAILABLE`, which the client retries, so silent sockets cannot keep a player out. A node whose 512 connections are all taken still refuses the upgrade with 503. Four processes on the same machine share a failure domain.

### Short test of direct connections

On 13 December 2026 the same Mac ran the default 0.4.1 release binary with PostgreSQL 16.16. Each process used a unique node ID, shared keys and database, `TOKIO_WORKER_THREADS=2`, and `serve --game buzzer --players 12 --min-players 4 --rule-workers 2`. A local driver created 100 fresh room IDs, set both player count and minimum to the seat count, and assigned rooms round-robin. The mixed run used eleven cycles of 4 through 12 seats plus one eight-seat room. Clients connected directly to the assigned node via WebSocket. All seats were human-protocol clients with no bots.

| Nodes | Seats per room | Players | Round P95 receipt time (ms) | Largest sampled gateway + worker RSS (MiB) |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 4 | 400 | 51.0–51.7 | 883 |
| 4 | 4–12 | 800 | 83.1–91.7 | 964 |
| 4 | 12 | 1,200 | 164.0–192.5 | 1,045 |
| 3 | 12 | 1,200 | 120.9–267.1 | 835 |

After all rooms started, clients buzzed together. The driver required one accepted buzz per room, had the winner answer correctly, and checked every connection, seat projection and match ID. All four runs passed. The four-node cases ran three rounds each and the three-node case ran four. Each range shows the smallest and largest per-round P95 from send to observed receipt, including client polling. The driver sampled RSS between rounds. See the memory caveats above.

These short tests exclude lobby admission, spectators, forwarding, public network delay, TLS, voice and sustained load. The different round counts and local scheduling preclude a general speed comparison. Measure your own rules and target VM. A high-frequency action game may need a different CPU and bandwidth budget.

### Grow from one machine

1. Start with one node for a small trial. Enable PostgreSQL from the start if rooms must survive a restart. Check readiness with a disposable join and a committed action. `/healthz` alone does not check database health.
2. To add a node, give it a unique ID and private endpoint, the same build and compatible settings, keys and database. Update the explicit `--peer` mappings on the affected nodes. Plan any required restart after active rooms finish. The bundled Compose file has fixed identities and port mappings, so duplicating a service with `--scale` alone will not configure the cluster.
3. Have the admission service assign new rooms to gateways with available capacity. Route a room's players and reconnects to its owner when possible. Stop assigning new rooms before removing a node, wait for existing matches to finish and verify recovery before changing routes. For more machines use protected private connectivity and test loss of a host and its database path.
4. Size the [example lobby](../examples/lobby/README.md#limits) separately. EGS 0.4.1 limits the registry to 128 retained rooms and each process to 128 social streams. With 0.7.0, call `/lobby/result` after each match to release the room's active slot once the result is verified. Size the account and stream limits for players and spectators. Retained history, receipts and shared snapshot size still bound turnover.
5. Before launch, sustain the target mix with real rules and reconnects. Record active rooms, sockets, queued messages, worker CPU and memory, database latency, P95/P99 receipt time and failed admissions. Repeat with a draining node and a slow database. Set your scale-out thresholds from the measured latency budget and reserve capacity for failures.

## Local fleet

Use EGS 0.8.0 for this section. The 0.4.1 CLI and the three-node Compose example use static peers. A fleet is a loopback router plus local `serve` processes. It never orders machines, changes firewall rules or moves a live match. Multiple hosts still need private routing, provisioning and database recovery plans.

Set two different random secrets privately before starting. `EGS_SECRET` needs at least 32 bytes. Use 32–4096 printable ASCII characters without spaces for `EGS_ADMIN_KEY`. Keep the same game secret, build and database across restarts. Omit `EGS_DATABASE_URL` only for disposable games. For persistent play supply a PostgreSQL URL whose only host is `127.0.0.1`. The application role needs permission to initialize its tables. The router and children share the host network namespace.

Build from the repository root, then start the stock quiz in a private terminal. With the npm CLI, run from an empty directory, skip the Cargo command and substitute the installed `egs` executable path for `./work/cargo-target/release/egs` below.

~~~sh
cargo build --manifest-path GameServer/Cargo.toml --locked --release --bin egs
./work/cargo-target/release/egs fleet --port 8787 --game buzzer --players 12 --min-players 4 --rule-workers 2 --nodes 1 --max-nodes 4 --auto
~~~

Point the trusted lobby at port 8787. Only proxy public game routes to players. Keep `/v1/admin/*`, `/v1/rooms` and `/v1/grants` private. The child ports are temporary and private. Use another trusted terminal with the same admin key to inspect or change the pool.

~~~sh
./work/cargo-target/release/egs capacity --port 8787 --json
./work/cargo-target/release/egs scale --port 8787 --nodes 3 --json
./work/cargo-target/release/egs scale --port 8787 --nodes 1 --json
~~~

- The default is one node with a ceiling of four. Choose a ceiling from 1 to 16 per local supervisor. Omit `--auto` for manual control. In automatic mode a manual target can change again. Use `--rooms-per-node` (1–64) to lower admission limits for more expensive games. A ceiling limits process count, not CPU or RAM.
- New rooms prefer nodes with spare room slots, connections and rules workers. A reservation counts the requested player seats and one spectator for 60 seconds while awaiting a first join. Reissuing a valid credential for the same live room keeps its route. An expired reservation must compete for capacity again. Hold extra headroom for observers and reconnects. Insufficient capacity returns HTTP 503. Retry with backoff and the same room ID.
- Read `activeRooms`, `reservedRooms` and `connections` together. `estimatedRooms` applies the default room size and one spectator to each node's remaining slots and connection budget. It is an estimate before measuring CPU and latency. `recommendedNodes` is a target count. Compare with `desiredNodes` and `maxNodes`. `reason` explains pressure on room or socket capacity (`capacity`), worker queues (`workers`), the configured ceiling (`limit`), unused capacity (`spare`), drainage (`draining`), unavailability (`unavailable`) or stable load (`steady`).
- The router samples about once per second. It can add one node when average room or socket pressure reaches 80% or worker pressure reaches 85%, with a two-second interval between proactive additions. A full pool can add a node on demand up to its ceiling; while that node starts, another new room that needs one is answered 503 and the client retries. Sampling, node starts and a hung node never delay requests for rooms on other running nodes. After 90 seconds below 35% of the remaining pool's capacity with idle workers, it can drain one node. Watch for a falling node count. Unused reservations, active rooms and sockets delay exit. Repeating the scale-up command can cancel a drain. Stopping the supervisor stops the pool, so wait for matches to finish before shutting it down.
- With PostgreSQL, signed local registrations in `public.egs_local_nodes` refresh every two seconds and expire after six. Room leases remain authoritative. After process loss reconnect with the original grant and allow for lease expiry. In-memory matches cannot recover from process loss. For independently launched processes on this host use `serve --discover` with distinct node IDs. Their authenticated `GET /v1/admin/capacity` and `POST /v1/admin/drain` with `{"draining":true}` or `{"draining":false}` control one node. A fleet manages only its own children.

[Wing and Agent diagnostics](../wing/README.md) read the same summary with `EGS_FLEET_PORT` and the operator-supplied admin key. The optional `includeCapacity` field of `wing_egs_inspect` is read-only. The normal project inspection makes no network requests. Keep operator credentials out of project files, model input and logs.

## Place rooms across hosts

This is an opt-in source build of `egs fleet`. A deployment starts with one host and adds another by starting the same project on that machine. No peer list, client update or restart of the first host is required. Each host runs its own local scheduler and console. PostgreSQL coordinates placement. Only the room owner writes the game state.

### Connect the first two machines

1. Use a dedicated PostgreSQL database for one deployment. Back it up and allow EGS to create its two fleet tables and indexes. Set the same `EGS_DATABASE_URL` target, strong `EGS_SECRET`, game build, seed and layout on both machines. Use separate `EGS_ADMIN_KEY` values. A Fleet router uses one additional maintenance session in mesh mode. Keep the keys in service configuration.
2. Establish a trusted, encrypted private network between all hosts and the database. Only open the peer port to these machines. The peer listener requires a specific private IPv4 address, or loopback for tests. Peers authenticate both ends with fresh challenges before sending tickets. The transport itself does not encrypt traffic. Keep the operator API and console on loopback. Terminate HTTPS and WSS at a trusted ingress.
3. Run one line on each Linux host, replacing the example addresses with the machine's own tunnel address. Choose a unique stable host ID and size each local process limit independently.

~~~sh
# First host
egs fleet --game buzzer --players 12 --host-id east --mesh 10.40.0.11:8791 --adaptive --max-nodes 2
# Additional host
egs fleet --game buzzer --players 12 --host-id west --mesh 10.40.0.12:8791 --adaptive --max-nodes 2
~~~

Use `--auto` or fixed local process counts when host sampling is unavailable. Start each machine with the same mesh-capable build. Run `egs capacity --json` locally. Confirm both entries in `mesh.hosts` and test an actual cross-host join before directing players to the new ingress. The console separates the last advertised host totals from live local process counts. A valid heartbeat proves registration, not network reachability. A second entry point for clients is optional. For ingress failover, configure client backup endpoints as described below or use a load balancer with health checks.

### Placement and maintenance

- Hosts advertise every second. After six seconds without renewal, the host stops receiving new placements. An existing lease still wins. The scheduler considers committed rooms, whole-room reservations, remaining capacity and queue pressure. The selected host checks local limits again. Different builds and secrets cannot share new placements.
- A short database transaction serializes requests for the same room. The initial reservation lasts 12 seconds. Successful admission renews the hold to 60 seconds. A confirmed child exchanges the reservation for its normal lease atomically. A reservation generation prevents late confirmations. Reconnects route to the owner even when the host is full or draining. Each cross-host socket uses capacity at both routers. The game protocol is unchanged.
- To stop placing new rooms, send an authorized `POST /v1/admin/host-drain` with `{"draining":true}` to that machine's loopback Fleet endpoint. The setting lasts for this run. Use `false` to reopen. Remove this ingress from new traffic and wait for active rooms, reservations, local connections and `mesh.routerConnections` to reach zero before stopping the host. A relay can still have connected players with no local rooms. Existing sessions and previously reserved rooms are allowed to continue.
- On failure, retry with the same room and command IDs. Never open a replacement game on a timeout. An unreachable host or unavailable database can cause a temporary 503 or `ROOM_UNAVAILABLE`. Recovery requires the previous lease to expire, healthy capacity, the shared database and a reachable entry point. A surviving host restores committed state and receipts on reconnect. Live sockets cannot migrate after a crash.
- When adopting this mode from a local fleet or changing to an incompatible build, drain the original deployment first. Keep its entry point available until rooms finish. Roll back the same way. In-memory match administration and the world service remain separate. For dedicated turn tables see below. No automatic machine provisioning, rebalancing of active games or capacity guarantee is implied.

### Detect unreachable peers

Each ingress authenticates the peer listener before admitting new rooms. An advertisement alone does not qualify a remote host. `mesh.hosts[].reachable` is local to the reporting ingress. An unsuccessful probe or four seconds without a fresh result removes a peer from new placements. A host must report successfully to PostgreSQL to acknowledge the probe. After two consecutive successes, `warming` allows at most one new placement from warming paths per registration interval. After five, normal scheduling resumes. Local room, process and pressure limits still apply.

A live lease or a valid reservation takes priority even when a peer is unreachable. Expect a temporary refusal until the owner can be reached or its lease expires. A database interruption cannot authorize an independent replacement or a second writer. Clients must treat an unanswered command as unresolved and reuse the command ID. For maintenance, verify both directions from the two consoles and keep existing connections open while draining. During a rolling upgrade, older routers cannot answer these probes. Upgrade idle hosts first and check capacity before draining another one.

For browser WebSocket failover pass the exact game page origin to each remote Fleet router, for example `--game-origin https://play.example.com`. This opt-in applies only to game WebSockets. HTTP is permitted only on loopback for local development. Keep the game page's connection policy and the HTTPS session proxy's origin allowlist in sync. Never enable cross-origin access to the administrator endpoints.

### Reconnect through a backup ingress

Use endpoints configured by your application for the same fleet and room authority. The authenticated backend supplies `login` for one seat. Omit both `fallbackUrls` lists to keep single-endpoint recovery.

```js
import { createGameClient, createGameTicketProvider } from '@egret/egs-client';

const client = createGameClient({
  url: 'wss://a.example.com/v1/socket',
  fallbackUrls: ['wss://b.example.com/v1/socket'],
  reconnectTimeoutMs: 10000,
  commandTimeoutMs: 5000
});
const { roomId, game, seat, grant } = login;
const getTicket = createGameTicketProvider({
  roomId, game, seat, grant,
  url: 'https://a.example.com/v1/session',
  fallbackUrls: ['https://b.example.com/v1/session']
});
const room = await client.joinRoom({ roomId, game, getTicket });
```

- Configure the two lists independently. Each accepts up to seven distinct backups, in order. Only the configured HTTPS endpoints receive the grant. Only the configured WSS endpoints receive the seat ticket. Use lowercase hosts and the exact paths above, without credentials, queries or fragments. For local web tests, a socket list can instead consist entirely of loopback `ws://` URLs. Never populate either list from a room message. The built-in fetch exchange rejects redirects. Custom transports must disable redirects too.
- Pass the provider directly to `joinRoom`. Each room remembers the last working endpoint for each stage. Transport failures and `ROOM_UNAVAILABLE` rotate sockets. A transient exchange failure rotates session endpoints. Custom providers can reject with code `SESSION_UNAVAILABLE` for a transient failure. Ticket requests and handshakes have separate timers under one overall deadline. A sole ticket provider can use the remaining budget. The built-in provider checks the assigned seat on the first view. Invalid credentials, unexpected room or match identity, seat changes and stale recovery views stop retries.
- With backups, a missing command receipt triggers reconnection even if the socket stays open. Keep the error's `commandId`. Once the same room object returns to `ready`, explicitly call `room.retryCommand(commandId)` if the action is still needed. It resends the original bytes. Recovery never submits a second action automatically. Without backups, receipt expiry leaves the socket open. Use `room.pause()` and `room.resume()` for backgrounding, and `client.dispose()` when finished.

For RSDK, pass WSS backups as the third argument of `createNativeGameTransport(network, url, fallbackUrls)`. Set HTTPS backups on `createNativeGameTicketProvider` and allow all configured origins in the packaged network policy.

### Four-seat turn tables on a private mesh

Use a dedicated database, signing secret and encrypted network. Keep the operator key unique per host. Start with a reviewed [event-driven rule](../docs/density.md), the same build, four required players and an approved stateless rules hash on every host. For example, on one host run

```sh
egs --project GAME fleet --game quest --players 4 --min-players 4 \
  --mesh 10.0.0.11:8800 --host-id east --rule-workers 2 \
  --stateless-rules-sha256 "$APPROVED_RULES_HASH" --turn-tables 8 --turn-memory-mib 16
```

Change host ID and private address on the second machine. The example reserves up to four tables per process, with four players each and 64 overlapping socket slots. The 4 MiB per table is a planning credit. It does not cap RSS. Do not mix this pool with ordinary Fleet, another build or a memory-only table server. Drain old games first. Changing the build does not migrate active tables.

- Authenticate every request to the local router with its own operator key. POST `/v1/admin/matches/open` with a logical `roomId` and unique `requestId`. Keep the returned `generation`. This creates a durable record only. It does not reserve capacity. Ask for `grant` with the logical ID, generation and seat p1–p4. Supply **the returned wire roomId** (the generation or `playRoomId`), grant and seat to the player. Do not use the logical ID on the socket. No spectator grant or legacy allocation endpoint is available here.
- Exchange the grant at `/v1/session`. Retry temporary unavailability with the same generation. Use the [referee actions](../docs/referee.md) at `/v1/admin/matches/referee` with logical ID and generation. The router can forward once to the active owner. Restore a lost actor by reconnecting a seat before retrying the identical ruling. A read never starts a game. Private projections and committed ruling receipts survive takeover.
- Use `status` with the logical ID and generation for sequence and budgets. Prefer an exact string `expectedSeq` for `close` or `rotate`, with reason `settled` or `dissolved`. Rotation also requires a fresh request ID. Retry an ambiguous operation unchanged. A later open needs the previous closed generation in `previousGeneration`. Closing invalidates the lease and booking. Disconnected players alone do not close a match. Settlement, retention and archival are operator responsibilities. Include the generation records and event history in database backups.
- In GameServer, point `EGS_TEST_DATABASE_URL` at disposable loopback PostgreSQL and `EGS_BIN` at the matching binary. Run `node --test tests/fleet-tables.test.mjs`. Two local routers, two tables and five simultaneous players exercised cross-entry joins, conflict handling, private views, owner loss, duplicate receipts, rotation, stale grants and return to zero active rooms. This is a functional check. Multi-machine throughput remains unmeasured.

### Install a verified Linux Fleet host

Build once per target architecture on a trusted Linux x64 or arm64 builder. Supply the reviewed Linux EGS binary, Node 26.7.0 binary and the output of `egs build`. The kit contains the pinned runtime and project files from the manifest. It does not fetch packages on the server. Retain applicable licenses and notices when redistributing binaries. PostgreSQL, its backups, private networking, public TLS and a reverse proxy remain separate.

```sh
node deploy/linux-kit.mjs pack --binary "$EGS" --node "$NODE" --project "$BUILD" --out ./kit
```

Send the printed inventory digest separately over an authenticated channel. Transfer the directory preserving modes into a new private path on the host. Run as the intended unprivileged service user. Before executing any bundled code, use a clean shell and trusted system tools in the kit directory. Keep it private and unchanged.

```sh
set -eu
export PATH=/usr/bin:/bin
test ! -L bin && test ! -L inventory.json || exit 1
test "$(sha256sum < inventory.json | cut -d' ' -f1)" = "$digest"
for f in bin/node linux-kit.mjs; do
  test -f "$f" && test ! -L "$f" || exit 1
  want=$(jq -er --arg f "$f" '.files[$f]' inventory.json)
  test "$(sha256sum < "$f" | cut -d' ' -f1)" = "$want"
done
env -i PATH="$PATH" ./bin/node linux-kit.mjs verify --dir . --digest "$digest"
```

Use a new absolute directory with simple names and a trusted parent. Provide the first host's JSON on stdin from a private file outside the game and release tree. Specify `hostId`, private `meshAddress` such as `10.0.0.11:8800` and `databaseUrl`. Optional keys are `port` (loopback, 8787), `mode` (`adaptive`, `auto` or `fixed`), `maxNodes` (4 by default, at most 16) and `profile` with `gameOrigin`, `ruleWorkers`, `turnTables`, `turnMemoryMiB` and `statelessRulesSha256` as needed. Review the game manifest and pin separately. Keep rule approval fixed across a rolling upgrade. A new pin requires a fresh deployment after drain.

```sh
root=/srv/egs/east
./bin/node linux-host.mjs init "$root" "$digest" < "$PRIVATE_CONFIG"
host() { action="$1"; shift; "$root/current/bin/node" "$root/current/linux-host.mjs" "$action" "$root" "$@"; }
host doctor
mkdir -p "$HOME/.config/systemd/user"
host unit > "$HOME/.config/systemd/user/egs.service"
systemctl --user daemon-reload
systemctl --user enable --now egs
host status
```

For a foreground run use `host start` instead of systemd. Enable user services at boot through the machine administrator. Runtime administration needs Linux procfs and util-linux flock. Protect the private state directory, including `host.json` (local admin key) and `cluster.json` (shared database and signing credentials). Never serve this directory as game assets.

For another trusted private host, install the **same verified kit**. Preconfigure a restricted SSH account and pinned host key for the source. Run the first line on the source and transfer the JSON privately to the joining host. Run the second there within 120 seconds. Use an owner-only temporary file and remove it after use. The invitation is single-use, even if the connection drops after redemption. The receiving host gets its own admin key and the shared cluster credentials. Only enroll servers trusted with those credentials. Expiry does not revoke an enrolled machine.

```sh
(umask 077; host invite west 10.0.0.12:8800 > "$PRIVATE_INVITE")
./bin/node linux-host.mjs join /srv/egs/west "$digest" egs@east /srv/egs/east < "$PRIVATE_INVITE"
```

Start the new host and check both directions. For maintenance remove the public ingress, run `host drain`, wait for leases, reservations and relay sockets to clear, then stop the service. In the new verified kit run `./bin/node linux-host.mjs upgrade "$root" "$digest"`. The service lock prevents a live switch. Run `host doctor`, restart and verify before directing traffic back. Use `host resume` to cancel drain before stopping. A trusted external kit can run `rollback "$root"` in place of upgrade to select the previous tree, or reapply the same digest to repair corrupted files. Preserve quarantined copies for investigation. Rollback never restores a database.

On WSL2 x64 with disposable PostgreSQL 16.16 the local host tests exercised install, start, drain, resume, refusal of a live switch, repair and rollback. Run `node --test --test-concurrency=1 tests/linux-*.test.mjs` as a non-root user with `EGS_BIN` and a disposable loopback `EGS_TEST_DATABASE_URL`. SSH transport tests use a substitute. Cross-machine enrollment, actual boot at startup and arm64 need separate verification.

### Read the cluster panel and maintain one host

The console shows the hosts in the local router's placement group. It never needs a remote admin key. Use one console as the notification source for the group to avoid duplicate cluster mail. Open each host's own console for local settings, local event history and maintenance.

- **Read the right count.** Seats are occupied player slots, not unique accounts. An ingress can relay a game connection to another host. Do not add the two socket columns. A lease can already exist before the next room count arrives. PostgreSQL counts current leases and unconsumed bookings together in one snapshot. They can overlap process counters. Never add them to active rooms or subtract bookings again from the net estimate.
- **Check the sample.** Each host shows its EGS version, a short build identifier and the age of its heartbeat. Missing or expired measurements are unknown. An older router can still provide a read-only overview. A partial host list is marked explicitly and cannot justify scaling out.
- **Grow deliberately.** Check process limits, queue growth, health, available routes and outstanding reservations first. A persistent lack of openings with healthy hosts unable to grow can trigger an add-host recommendation. The estimate is for the current game and roster. The existing mail switch covers both local and cluster events, which are tracked separately. No host is purchased or enrolled by an alert.
- **Maintain one machine.** Confirm the host ID in the drain dialog. The console sends the current revision to the local router only. A stale revision requires a refresh. Drain stops new placements and leaves live matches and rejoining players on the original route. Remove new ingress traffic and verify local rooms, leases, reservations, bookings and both socket counts before stopping. Check `host status` from the Linux kit. A missing count or an old sample cannot establish safe shutdown. Resume here to accept new rooms again. Drain state is process-local, so keep the ingress closed during restarts until both directions have been checked.

For a source upgrade, use matching versions of the router, console and Linux kit. The first router adds nullable measurements to the Fleet registry and attempts a concurrent ownership index on the room table. If the optional index is unavailable, inspect the deployment log and the cost of the lease query. Counts still come from the database. The host list prioritizes this process and live hosts, returns up to 256 rows and sets `mesh.truncated` for an incomplete result. Process and resource samples expire independently after six seconds. Automatic add-host advice needs current host resource samples, so fixed deployments without sampling should use manual planning.

When routers first start against the same database, four-seat setup waits for the ownership index builder to release its lock before creating the foreign key. Each wait releases both the transaction and the maintenance connection. Table setup has a 95-second deadline. A router that times out does not admit tables. Check PostgreSQL locks and index status before restarting that router.

The Windows Edge 159 check used PostgreSQL, two loopback Fleet routers, two rooms and four occupied seats. During a local drain the number of eligible hosts changed from two to one, with both games still present. The check also covered cancel, resume, process scaling, Chinese and English layouts, a 390 CSS pixel viewport and sign-out. Mail tests use a substitute. The run does not establish production capacity or email delivery.

The takeover audit compares two read-only PostgreSQL snapshots, one immediately after process exit and one after lease expiry before reconnecting. A commit already in flight can become visible between them. Both log prefixes must survive unchanged, all subsequent records must belong to the recovered writer and every event after the first snapshot must still replay. Run `EGS_PG_AUDIT=1 node --test --test-name-pattern='takeover audit|20 Hz dribble' tests/cluster.test.mjs` on Linux with `psql` and the disposable database below.

### Reproduce the functional checks

From `GameServer`, set `EGS_TEST_DATABASE_URL` to a disposable PostgreSQL database on 127.0.0.1 and `EGS_BIN` to the absolute path of the current executable. Use Node 26.7.0. Set `EGS_BROWSER` to the Chromium executable for browser failover. The process pause test runs on Linux only.

~~~sh
cargo test --locked -- --include-ignored mesh_ drain_requires aggregate_requires heartbeat_does summary_prioritizes process_limit_requires
node --test --test-name-pattern='mesh |fleet routes a room as a unit' tests/fleet.test.mjs
node --test tests/console.test.mjs tests/mesh-monitor.test.mjs
~~~

The fixture uses separate loopback listeners, distinct admin keys, real game processes and PostgreSQL. It exercises simultaneous admission, reconnect, drain, owner loss, receipt replay and incompatible hosts. It does not measure physical network failover, sustained capacity or the latency of a production database.

## Operator console

The console and `--adaptive` below require EGS 0.8.0. The published 0.7.0 host lacks host sampling and the new counters. Its existing `--auto` mode is unchanged. Missing data is displayed as unknown. No cloud account or external service is needed for local monitoring.

Build as above and run the two commands in separate trusted terminals at the repository root. Use Linux with visible cgroup v2 for the first command. Replace `--adaptive` with `--auto` or omit it for a manual fleet on other systems.

~~~sh
./work/cargo-target/release/egs fleet --port 8787 --game buzzer --nodes 1 --max-nodes 4 --adaptive
node GameServer/deploy/console/serve.mjs
~~~

Give the router its two secrets. Give the console only the matching `EGS_ADMIN_KEY`, an independent random `EGS_CONSOLE_PASSWORD` (24–256 characters) and optionally `EGS_FLEET_PORT` (8787) or `EGS_CONSOLE_PORT` (8790). Use private service environment files. Open `http://127.0.0.1:8790` locally or use a private SSH tunnel forwarding that port to the same loopback port. Never publish this listener, its token, the router admin APIs or credentials to a game client. Single operator role, eight in-memory sessions at most, one hour each. A restart invalidates sessions and resets that process's settings, history and alert state.

- **Overview.** Every three seconds the separate console process reads capacity. It keeps 120 samples and 100 operational events in memory. A gap is unknown. Each row shows one local game process, room usage, connections, queues, rule processes and cumulative mean rule time in µs. Occupied player seats exclude spectators and include any seated referee. They are not distinct accounts. Available rooms are an estimate for the configured roster, subject to reservations and separate route and layout ID budgets. The event feed excludes game logs, messages, room IDs and private hands.
- **Scaling.** Keep headroom for full groups and existing sessions. Room, connection and worker pressure drive demand. A quiet CPU alone never starts a child. An adaptive fleet starts one child and checks host resources before each further start. Manual growth requires turning automatic scaling off, confirming the target and waiting for a new sample between additions. Idle processes drain using the existing 90 second policy. Draining never moves a live room. Never multiply the process ceiling by a room limit to promise concurrent users. Fleet still uses the standard 1–64 rooms per process. The experimental turn table profile has separate gates.
- **Host policy.** The Rust supervisor samples Linux memory and CPU plus visible [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) limits. CPU at 80% for three consecutive samples, memory at 85% or less than 512 MiB available pauses cold admission. A single hot CPU sample defers growth. Missing or older than six second readings also stop new admissions. Existing reservations and live routes stay usable. After overload, five consecutive readings at least 5 CPU points and 3 memory points below the thresholds with at least 10% extra free reserve reopen admission. CPU affinity, hidden cgroup ancestors and reclaimable cache are outside this estimate. Check the effective deployment limits before relying on the signal.
- **Changes.** The console reads back the result. Conflicting edits require a refresh. The authenticated `POST /v1/admin/host-policy` accepts the full `hostGuard.policy` from capacity with its current `revision`, `automatic` boolean, `cpu` and `memory` percentages (50–95) and `minFreeMiB` (128–1048576). Stale revisions and changes during startup return 409. Upper process limits remain a launch setting. A timeout can leave a partial change. Check the current nodes before retrying. If the host stays busy, plan a second machine with explicit placement and persistent routing. More children on the same host cannot supply more physical resources.
- **Email.** Optional. Only the console receives `RESEND_API_KEY`, `EGS_MAIL_FROM` (verified sender) and `EGS_MAIL_TO` (one address). Enable in the console or start it with `EGS_MAIL_ENABLED=1`. The test action sends a real email after confirmation. [Resend](https://resend.com/docs/api-reference/emails/send-email) receives addresses, a fixed condition and advice. A condition must persist for 30 seconds. A higher severity can escalate, failed submissions reuse the same key after 60 seconds, and 30 seconds of normal samples trigger a recovery message. Acceptance by the provider does not establish inbox delivery. Run an independent uptime check for loss of the whole machine.

The design draws on spare-capacity targets in [Agones](https://agones.dev/site/docs/reference/fleetautoscaler/) and [GameLift Servers](https://docs.aws.amazon.com/gameliftservers/latest/developerguide/fleets-autoscaling-target.html), and grouping in [Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/). These systems are not runtime dependencies.

For a short functional check use Node 26.7.0, set `EGS_BIN` to the absolute path of the new binary, then run from `GameServer`. Set `EGS_TEST_HOST_GUARD=1` only on a quiet Linux v2 host with over 564 MiB available and less than 1 TiB free. The check raises a reserve threshold instead of consuming memory.

~~~sh
node --test --test-concurrency=1 --test-name-pattern='operator |console |sustained alerts|mail uses|adaptive fleet' tests/console.test.mjs tests/fleet.test.mjs
~~~

## Rehearse two waves of 100 rooms

Use the 0.8.0 source kit, Node.js 26.7.0 and a disposable local PostgreSQL database. Set `EGS_TEST_DATABASE_URL` privately to a PostgreSQL URL on `127.0.0.1` without a query or fragment. Allow sufficient open files for all clients, the router and game processes. From the repository root with the default Cargo target directory, choose a new report path outside source control.

```sh
cargo build --manifest-path GameServer/Cargo.toml --locked --release --features model-http --bin egs --example lobby
EGS_BIN="$PWD/work/cargo-target/release/egs" node GameServer/deploy/party-capacity.mjs --fleet --auto --nodes 4 --rooms 100 --players mixed --waves 2 --seconds 8 --out work/party-report.json
```

The [driver](party-capacity.mjs) starts four shared lobbies. `--fleet --auto` starts one game node and allows up to `--nodes` (1–16). With only `--fleet` the pool has a fixed size. Omit both flags to start individual gateways. To use an existing local buzzer fleet configured with `--players 12 --min-players 4`, omit both flags and privately set `EGS_ADMIN_KEY` and `EGS_CAPACITY_PORTS`. Supply one comma-separated port per lobby. Repeating the fleet port is valid.

Each wave admits all rooms before play. A 100-room mixed wave has 800 players in groups of 4–12, one spectator per room and one player reconnect per room. Set `--players` to a fixed count from 4 to 12, `--spectators 0` or `--reconnect 0` to vary the workload. Choose 1–100 rooms and 1–5 waves. `--seconds` sets the target play time across all waves, from 0 to `35 × waves` seconds, excluding admission and settlement. Each wave gets an equal share for five questions. For example, `--waves 3 --seconds 90` allows 30 seconds per wave. The first question races all players. The winner answers five questions to finish. A second lobby checks the result when available.

By default each wave signs in again. Add `--reuse-sessions` to keep the original ten-minute lobby sessions for later waves. Every seat, including a reconnect, still needs a fresh grant, ticket and socket. The report records `plan.reuseSessions` and `sessionsReused`. An expired session fails the run.

The JSON report includes P95/P99 for successful operations, the fraction of measured operations that failed, unfinished waves and, for a managed fleet, peak node, room and connection counts sampled at phase boundaries. Expected lost buzzes and grant refusals after settlement count as successful checks. Check `ok` and the exit status too. A failed assertion or startup may fail the run before a measured operation fails. The driver closes its sockets and stops only its own processes. The database retains test data. This loopback test excludes public network delay, TLS, voice, social streams and long-term load.

### Local fleet measurements

On 13 December 2026, the Mac above ran a development build of the fleet with four shared lobbies and PostgreSQL 16.16. Each wave had 100 rooms with 12 players, one spectator and one reconnect per room. With `--fleet --auto --nodes 4 --rooms 100 --players 12 --waves 3 --seconds 90 --reuse-sessions` the fleet grew from one to four nodes and peaked at 1,300 game connections. Admission took 32.83, 29.34 and 33.65 seconds. The run lasted 194.84 seconds including about 90 seconds of play. It completed 25,300 measured operations in 300 distinct matches without unexpected failures. Sessions were reused 2,600 times with 4,200 ticket exchanges and socket connections.

| Operation | P95 (ms) | P99 (ms) |
| --- | ---: | ---: |
| Lobby login | 710.8 | 879.7 |
| Grant | 847.2 | 984.3 |
| Ticket exchange | 19.0 | 28.9 |
| Game connection | 43.6 | 91.6 |
| Buzz receipt | 237.3 | 258.2 |

A separate run used four lobbies on the same host and a separately started fleet. Signing in again each wave produced 18,600 measured operations across two waves without unexpected failures. Admission rose from 20.12 to 40.99 seconds. The example lobby serializes shared snapshot updates per namespace and retains history and receipts. Measure logins, grants and snapshot writes separately. Host load varied between runs. These results establish neither a general speedup nor all-day stability.

## Prepare the local deployment

Use Docker Engine with BuildKit, Docker Compose v2 or later, OpenSSL and Node.js 26.7.0. Run the shell examples from the repository root. The first build needs access to Docker Hub and crates.io. The Dockerfile compiles the locked Rust 1.100.0 project and packages the server, Node.js 26.7.0, TypeScript rules, the sample client, Egret 2D and license notices. A separate stage runs `egs build` with the locked CLI and Node.js. The final runtime receives the deployment package with its manifest and verifies the listed files at startup. For `egs new` and `egs fork` use the editable source kit. A Dockerfile-specific allowlist excludes local builds, recordings and credentials from the context.

## Start the cluster

Generate four independent secrets once, outside the checkout. Keep the same file when restarting with the same volume. The database image uses the bootstrap password and [init.sql](init.sql) only on first initialization. Application nodes connect as the dedicated `egs` role. Changing the file alone cannot rotate an existing database password. Use hexadecimal database passwords so they are safe in the connection URL.

```sh
unset EGS_SECRET EGS_ADMIN_KEY EGS_DB_PASSWORD EGS_DB_BOOTSTRAP
keys="$HOME/.config/egret/egs-local.env"
if [ ! -f "$keys" ]; then
  (
    set -euC
    umask 077
    mkdir -p "$HOME/.config/egret"
    for key in EGS_SECRET EGS_ADMIN_KEY EGS_DB_PASSWORD EGS_DB_BOOTSTRAP; do
      value="$(openssl rand -hex 32)"
      printf '%s=%s\n' "$key" "$value"
    done > "$keys"
  )
fi
egs_compose() {
  docker compose --env-file "$keys" -f GameServer/deploy/compose.yaml "$@"
}
egs_compose config --quiet &&
  egs_compose build node1 &&
  egs_compose up -d --wait --no-build
egs_compose ps
```

All three nodes reuse the image built by `node1`. They publish HTTP and WebSocket on loopback ports 8787, 8788 and 8789. PostgreSQL 16.16 has no published port. One database stores room ownership, snapshots, ordered events, results and pending settlement records. A unique room ID identifies one match. Use a fresh ID for the next game.

## Join through separate nodes

Run this in a private terminal. It checks the three builds, creates a room and prints a separate link for each seat. Open the two player links in separate tabs before starting the quiz as player one. The third link is read-only. Each fragment contains a bearer ticket. Keep the full URLs private and close the tabs after testing.

```sh
node --env-file="$keys" --input-type=module <<'JS'
const ports = [8787, 8788, 8789];
const urls = ports.map(port => 'http://127.0.0.1:' + port);
const nodes = await Promise.all(urls.map(async url => {
  const response = await fetch(url + '/healthz');
  if (!response.ok) throw Error('Unhealthy node');
  return response.json();
}));
if (new Set(nodes.map(n => n.buildHash)).size !== 1) throw Error('Mixed builds');
console.table(nodes);
const response = await fetch(urls[0] + '/v1/rooms', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer ' + process.env.EGS_ADMIN_KEY,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ roomId: 'demo-' + crypto.randomUUID() })
});
if (!response.ok) throw Error('Room creation failed ' + response.status);
const { roomId, game, tickets } = await response.json();
const query = new URLSearchParams({ roomId, game });
for (const [i, seat] of ['p1', 'p2', 'spectator'].entries()) {
  console.log(seat, urls[i] + '/?' + query + '#ticket=' + encodeURIComponent(tickets[seat]));
}
JS
```

## Stop and restart

```sh
egs_compose down
```

The named volume keeps match data. Run the startup block again to restore the stack. A room remains tied to its original rules, game, seed and configuration. Restore that build and its settings before reopening an older room.

This setup assumes a trusted host and private container network. Administrators with Docker access can inspect environment variables. Keep the key file and full Compose configuration out of logs and version control. The HTTP, WebSocket, inter-node and PostgreSQL connections here use plaintext. For any wider network, terminate HTTPS and WSS at a trusted gateway, restrict administrative routes and protect internal traffic, including the database connection, with authenticated encrypted tunnels. The single database remains a single point of failure.

## Exercise recovery on the host

Use Node.js 26.7.0, Rust 1.100.0 and a separate disposable PostgreSQL database. Set `EGS_TEST_DATABASE_URL` privately to its PostgreSQL URL with host `127.0.0.1`. Keep the Compose database private. The tests start their own host processes on ephemeral ports and leave match data in the test database for inspection.

```sh
cargo build --locked --manifest-path GameServer/Cargo.toml --bin egs
cargo test --locked --manifest-path GameServer/Cargo.toml --bin egs cluster::tests -- --ignored
node --test GameServer/tests/cluster.test.mjs
EGS_RECOVERY_SAMPLES=100 node --test --test-name-pattern="measure recovery" GameServer/tests/cluster.test.mjs
```

The first two test commands cover concurrent claims and settlement, process crashes, database connection loss, a settings rollback and replay for both games. The last command runs 100 independent three-process drills, up to three at a time. Each terminates a random owner during a quiz. Timing includes reconnection, checking the original receipt and confirming the first new score. The test reports P95, P99 and maximum time in milliseconds. It fails if a recovery fails or if P95 exceeds ten seconds. See the separate [PostgreSQL primary failover drill](postgres-failover.md). Host outages require another environment.

## Cross-check a match after a failure

Use the disposable database and build from the previous section. Install the PostgreSQL client `psql` on `PATH`. Use a simple `postgresql` URL with a numeric IPv4 loopback host, port and database name. The independent reader rejects URL options and fragments. Keep the URL private. If using a custom Cargo output directory, set `EGS_BIN` to that build's executable.

~~~sh
cargo test --locked --manifest-path GameServer/Cargo.toml --bin egs combined_room_faults -- --ignored --nocapture
EGS_PG_AUDIT=1 node --test GameServer/tests/cluster.test.mjs
EGS_FAULT_GAMES=10000 cargo test --locked --manifest-path GameServer/Cargo.toml --bin egs combined_room_faults -- --ignored --nocapture
~~~

The first command runs all four combinations of arrival order and failure timing. The last command runs the longer [room campaign](../src/cluster/campaign.rs) with seeds 42–10041. `EGS_FAULT_GAMES` accepts multiples of four from 4 through 10,000. Each game uses actual room commands, TypeScript rules and PostgreSQL transactions. The test controls lease release and receipt delivery inside the process. It checks duplicate delivery against a temporary consumer keyed by room ID. Production still requires an idempotent consumer of the outbox.

The middle command enables a separate [read-only SQL audit](cluster-audit.mjs) in the three-process tests. It matches each quiz receipt to a stored action or refusal and checks settlement after a reply is lost. The dribble test captures the last committed snapshot after the owner exits, then independently applies later events and checks each seat and the final state. EGS saves the entire snapshot on every commit. The extra reconstruction runs in the test reader.

To inspect a single run, point the local PostgreSQL client at that same disposable database using private client settings. Set `CAMPAIGN` to the `campaign-…` identifier in the `room campaign` line. Run `psql -X -v campaign="$CAMPAIGN" -f GameServer/deploy/cluster-summary.sql` for a [read-only summary](cluster-summary.sql). Check `games` against the requested count. A missing or invalid identifier cannot establish a pass.

Use [the verification record](verification.md) to distinguish the controlled room runs, process crashes and database checks. Inspect records only inside the private test environment, then retire the disposable database.
