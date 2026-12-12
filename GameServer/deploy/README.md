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

## What runs automatically

`egs build` creates a game package with a file manifest. The [CI workflow](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/game-server.yml) starts a disposable Compose stack, checks that the three gateways agree on one room and one winning buzz, then removes the test volume. Recovery runs separately. A release tag does not configure your server, install a proxy, migrate a running database or switch player traffic. The commands below deploy the bundled sample to the Docker host you choose. Never use the CI volume cleanup on persistent data.

### Example measurements

On 13 December 2026, the default 0.4.1 release build from [4b399137](https://github.com/cnedwin/Egret_rebuild/commit/4b3991371ab8d03c5a24c2518b0539ecd7089f43) ran `node deploy/capacity.mjs` on an Apple M4 Pro with macOS 27.2.1 and Node.js 26.7.0. The largest sampled sum of gateway and worker RSS for one 12-player quiz was 111.9 MiB in memory and 108.1 MiB with PostgreSQL. For 64 two-player Dribble rooms over five seconds it was 442.4 and 435.9 MiB respectively. These are short local snapshots. RSS can count shared pages more than once and sampling can miss peaks. The measurements exclude clients, proxy, database and lobby.

## Plan for 100 party rooms

A node is one `egs serve` process. One machine can run several nodes. The three services in [compose.yaml](compose.yaml) have explicit names, ports and peer lists so a test can join one room through different gateways. Three is the size of that example. A single node works without peers. For 100 simultaneous rooms of 4–12 players, evaluate **one Linux host with 8 vCPU, 16 GB RAM and 100 GB NVMe**, four EGS processes, PostgreSQL and a reverse proxy. This is a starting estimate for a load test. Provision more storage for recordings, logs, backups and database growth as needed.

With players connected directly to the room owner, the lower bound is the larger of `ceil(rooms / 64)` and `ceil(connections / 512)`. The [room limit](../src/room.rs) and [WebSocket limit](../src/gateway.rs) are independent. At 100 rooms, 400 and 800 players each require at least two nodes. With 1,200 players, three nodes are the arithmetic minimum. Four nodes at 25 full rooms and 300 players each leave more headroom. A spectator, an overlapping reconnect or a relayed session also consumes capacity. A relay occupies a connection at both gateways. Count that load per node. Four processes on the same machine share a failure domain.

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
4. Budget separately for the [example lobby](../examples/lobby/README.md). It retains up to 128 rooms for an hour and limits each creator to 16. Repeated short matches can exhaust the registry even below 100 simultaneous rooms. The live notification service has 128 stream slots per process. Validate repeated creation, cleanup, login and subscriptions before enabling those features for all players.
5. Before launch, sustain the target mix with real rules and reconnects. Record active rooms, sockets, queued messages, worker CPU and memory, database latency, P95/P99 receipt time and failed admissions. Repeat with a draining node and a slow database. Set your scale-out thresholds from the measured latency budget and reserve capacity for failures.

EGS 0.4.1 uses static peer configuration. Node discovery, capacity-aware placement, automatic draining, cloud provisioning and a built-in `egs scale` command are outside this release. Adding a node does not automatically rebalance live rooms.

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
