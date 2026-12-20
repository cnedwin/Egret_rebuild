# Shared world engineering review

English | [简体中文](world-evaluation.zh-CN.md) · [Configuration and API](world.md)

The preview targets 100 players per logical realm. Separate workloads cover mounted pursuit across a spatial boundary and movement during chat bursts. A realm includes a shared map and in-map combat. A dedicated chat process has independent sockets, credentials, admission and backpressure. An optional PostgreSQL-backed handoff transfers players to a separate arena process.

## Design decisions

| Source | What we use and how we check it |
| --- | --- |
| [Nakama](https://heroiclabs.com/docs/nakama/concepts/multiplayer/authoritative/) · [source](https://github.com/heroiclabs/nakama/blob/master/server/match_handler.go) · [chat](https://heroiclabs.com/docs/nakama/concepts/chat/) | Single authority per simulation and bounded queues. Derive recipients from server grants. Reject unconfigured routes and disconnect a congested reader without dropping another player's combat event. |
| [Colyseus](https://docs.colyseus.io/room/reconnection) · [source](https://github.com/colyseus/colyseus/blob/master/packages/core/src/serializer/SchemaSerializer.ts) · [state patches](https://docs.colyseus.io/state) | Reserve a seat for a limited time. Coalesce position changes against the last sent state. Require a fresh snapshot after reconnect and test return to view after missed frames. |
| [Mirror](https://mirror-networking.gitbook.io/docs/manual/interest-management/spatial-hashing) · [source](https://github.com/MirrorNetworking/Mirror/blob/master/Assets/Mirror/Components/InterestManagement/SpatialHashing/SpatialHashingInterestManagement.cs) · [Unreal Replication Graph](https://dev.epicgames.com/documentation/en-us/unreal-engine/replication-graph-in-unreal-engine) · [KBEngine Nex](https://www.kbelab.com/tutorial/manual/engine-feature.html) | Index occupied cells and share candidate lists. Filter by exact distance before delivering player data or attack targets. Test two spectators in the same cell with different visibility. A single crowded area still needs a separate load test. |
| [Photon Fusion](https://doc.photonengine.com/fusion/v2/manual/advanced/lag-compensation) · [interest management](https://doc.photonengine.com/fusion/v2/manual/advanced/interest-management) | Separate delivery scope from hit validation. EGS currently resolves contacts at server time. Bounded historical hit checks need measured latency and fairness tests before adoption. |
| [Agones](https://agones.dev/site/docs/reference/gameserverallocation/) | Allocation can race. Serialize the final admission, test two applicants for seat 100 and reject the loser. Cross-host placement and lease recovery are pending. |
| [Bannerlord Online](https://bannerlord-online.com/forum/threads/siege-mode-test.10187/) | Public siege rules motivate distinguishing players from controlled troops and reinforcements. No conclusions about another game's internal architecture or throughput follow from the rules. |
| [JetStream consumer code](https://github.com/nats-io/nats-server/blob/main/server/consumer.go) · [transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html) · [Nakama writes](https://heroiclabs.com/docs/nakama/concepts/storage/collections/) | Bound outstanding work. Co-commit durable facts and their delivery records. A consumer must deduplicate a retry after a lost acknowledgment. No message broker is required to run the preview. |

These references informed the independent implementation. No third-party server code is included. The test results below apply only to EGS.

## Reliability boundaries

| Path | Policy | Recovery |
| --- | --- | --- |
| Movement | One latest frame per realm plus last delivered view per connection | Replace old state, retain removal and re-entry semantics. Never replay held input. |
| Chat and combat | Separate processes in the isolated deployment. Each socket has 256 event slots. Flush at most 32 queued events together, preserving individual frames. | Disconnect on overflow. Snapshot restores state. Transient chat and hit notifications have no offline log. |
| Nearby presence | One private reader. One request in flight. Sample expires after 400 ms. | Refuse proximity sends if data is stale. Continue nonspatial chat. |
| Existing room results | [Schema](../storage/schema.sql) and [transaction](../src/cluster.rs) record the snapshot, event, receipt, result and outbox where applicable. | Deduplicate by room and command. A room currently has one award. |
| Persistent worlds and arenas | Fence writes by epoch, reserve seats during handoff and admit players only after commit. | Commit results, wins and outbox together on return. Retry expired deliveries and deduplicate at the consumer. |

The [PostgreSQL lock model](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS) informed the single-session design. Keep local contacts on the movement clock. A separate battle process owns an entire encounter. The backend orchestrates offer, claim, finish and return. Disconnecting an HTTP caller does not cancel an admitted job. The 32-slot queue rejects excess work. Slow periodic writes coalesce. No database operation holds the simulation mutex across an await. Game-specific items and troop simulation remain outside this protocol.

## Local measurements

Windows x64 loopback, Node 26.7.0, Rust GNU development build with optimization level 1 and debug information off. Each transport run started two processes with 100 real WebSockets each. Four groups of 25 moved for roughly 30.7 seconds. Regional observers saw 25 actors and global observers saw 100. State delivery targeted 10 Hz. Payload counts exclude headers, TLS and TCP. The interval is the gap between player 1's updates, including local scheduling and test code, not RTT or render time.

| Mode | Delta count | Payload bytes | Gap p95 | Owner step p95 |
| --- | ---: | ---: | ---: | ---: |
| Regional JSON | 30,700 | 18,927,250 | 112.16 ms | 122 µs |
| Regional compact | 30,600 | 6,640,200 | 113.02 ms | 115 µs |
| Global JSON | 30,700 | 68,771,150 | 110.93 ms | 102 µs |
| Global compact | 30,700 | 25,081,900 | 112.19 ms | 101 µs |

Re-encoding exactly the same compact updates as JSON took 18,850,650 and 68,705,050 bytes. Payload reductions were 64.8% and 63.5%. This run establishes smaller updates. There is no measured latency win. Owner time includes waiting for the map lock, simulation and building the shared index. It excludes timer lateness, per-client serialization and network I/O.

- Separate processes with 100 movement and 100 chat sockets. Eight simultaneous text bursts of 100 messages each, 512 bytes per message, delivered 80,000 unique copies. Movement gap p95 was 110.89 ms idle and 111.12 ms during bursts (48 samples each). No owner step exceeded 50 ms in 201 samples. These short windows share a machine.
- One hotspot, 50 duels, four volleys. Each player observed 400 impacts. There were 400 combat envelopes across all sockets and 5,001,000 payload bytes including deltas in 3.60 s. Everyone subsequently respawned. The first development run before batching sent 15,097,300 bytes. Different encoding and overview settings prevent attributing the entire change to batching.
- Two headless Edge 159 pages crossed a grid boundary, chatted and recovered 75 HP on reconnect. A separate WSS loopback test verified the test certificate, TLS 1.3 and binary movement. Another test terminated the chat process mid-strike, then interrupted the positions feed. Retry tests covered authorization timeout, permanent denial, limited guard and handback.
- PostgreSQL 16.16 passed three existing room regressions covering gateway and owner failure, database partition and an uncommitted winner. Map persistence is tested separately. Agora tests covered local token privileges with generated test values, adapter lifecycle and an offline Web SDK 4.24.10 canvas track. No paid RTC session was joined.

### Recovery and deployment checks

- PostgreSQL 16.16 on the same Windows machine. One in-memory case covers disconnect steering and handback. Six database cases cover process restarts including a pending strike, a half-open database proxy, three consecutive proxy-injected 1.1 s save delays, 100-seat admission and group settlement, missing publish confirmation, and simultaneous cancel and claim. A second writer was refused. The half-open owner exited before its replacement accepted traffic. The losing acknowledgment could not consume a new delivery. Expected process failures are asserted by the tests.
- In one 100-seat run, no input advanced combat before everyone arrived. After a disconnect guard expired, the result listed the 99 survivors and the win count check for player 99 returned one. Return and settlement took 12.46 ms on loopback. The battle owner step p95 was 121 µs (96 steps). This is a single short correctness run, not a latency target.
- Fold7 Chrome 159 connected to Windows EGS through USB forwarding with a one-second client probe and 120 ms delay injected per direction. With the old socket held half-open, the phone retried until the stale seat was released. The first retry to the ready snapshot took 19.53 s (22.10 s from the fault, including detection). The snapshot showed 75 HP and left guard on a remote actor. State continued advancing. Earlier hard-close and silent-drop runs restored separate snapshots with 75 and 50 HP. The proxy injected faults. No cellular handover or independent server machines were measured.

For a provisioned project only, the opt-in online check uses two browser pages, synthetic audio and canvas video, and verifies remote reception with [SDK statistics](https://api-ref.agora.io/en/video-sdk/web/4.x/interfaces/remotevideotrackstats.html). It can incur charges. Set the SDK paths below, `EGS_AGORA_APP_ID`, `EGS_AGORA_CERTIFICATE` in the backend environment, `EGS_AGORA_COHOST=1` after enabling co-host authentication, and `EGS_REAL_RTC=1`. Run `node --test GameServer/tests/world-rtc.mjs`. Both online cases were skipped without these credentials. Human listening, camera and microphone consent require separate checks.

## Reproduce

Build from the [configuration guide](world.md). Run from the repository root. Use a fresh disposable loopback PostgreSQL database for `EGS_TEST_DATABASE_URL`. For browser checks, install Wing's Playwright dependency and set `EGS_BROWSER` to the Edge executable. For optional checks supply absolute paths in `EGS_AGORA_BUILDER` (agora-token 2.0.7 AccessToken2.js) and `EGS_AGORA_WEB` (AgoraRTC_N-production.js). Set `EGS_TEST_TLS_KEY` and `NODE_EXTRA_CA_CERTS` only in a private test process using an ephemeral self-signed key and certificate valid for 127.0.0.1. Missing optional prerequisites omit those cases.

~~~sh
cargo fmt --manifest-path GameServer/Cargo.toml --check
cargo clippy --manifest-path GameServer/Cargo.toml --locked --all-targets -- -D warnings
cargo test --manifest-path GameServer/Cargo.toml --locked --bin egs
node --test GameServer/tests/world*.test.mjs GameServer/tests/network.test.mjs GameServer/tests/session.test.mjs GameServer/tests/extensions.test.mjs
EGS_WORLD_LOAD_SECONDS=30 node --test GameServer/tests/world.test.mjs
EGS_WORLD_LOAD_SECONDS=30 node --test GameServer/tests/world-split.test.mjs
EGS_WORLD_LOAD_SECONDS=30 EGS_WORLD_JSON_ONLY=1 node --test --test-name-pattern 'separate world owners' GameServer/tests/world.test.mjs
node --test --test-name-pattern 'gateway crash|database partition' GameServer/tests/cluster.test.mjs
node --test GameServer/tests/world-browser.mjs
~~~

Before production, repeat with isolated machines and release builds, realistic mobile RTT and packet loss, stalled consumers, process restarts, sustained crowded fights and traffic through the actual TLS edge. Measure client decoding, end-to-end input delay, simulation deadline misses, queue depth, per-host CPU and memory. Repeat identical traces on competing frameworks before drawing performance comparisons. Verify real audio, video, consent and revocation with a provisioned project.
