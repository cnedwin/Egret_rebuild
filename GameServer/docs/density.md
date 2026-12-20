# Measuring turn-based rooms

[简体中文](density.zh-CN.md) · [Match lifecycle](table-generations.md) · [Referee](referee.md)

## Upgrade from 0.7.0

Keep the existing server configuration to retain the default room and socket limits (64 and 512), private custom-rule processes and reconnect grace. No SDK change or database migration is required. A layout is a longer-lived allocation than an actor. Check HTTP 503 against active rooms and sockets, 429 against the layout budget (4096 IDs in memory), and `COMMAND_LIMIT` against the Quest receipt ledger (4096 successes per match). Finish a match explicitly and open a new generation on the same business ID. Never erase receipts on disconnect. PostgreSQL deployments keep their existing lifecycle.

The authenticated capacity report adds `ruleProcesses.private` and `.shared` for child handles held by this node plus cumulative `.spawned`. An idle child that has exited can still be counted until checked or replaced. Use OS sampling for process residency. `ruleWorkers` remains the pool setting. Zero can mean a private child for every active room. Public health does not disclose these counts.

## Opt-in observations

Add `--match-timings` to Quest `serve`. On a private operator connection, POST `{"after":0}` to `/v1/admin/timings` with the admin bearer header. Use the returned `after` for the next page. Each process keeps 8192 recent operations in memory, up to 256 per response. Check the clock epoch, cursor, lost records, failed enqueues and both counters for requests that never reached normal recording (`notAdmitted`, `abandoned`). The latter counters start after reading an authenticated referee body or a player text frame. An overwritten or incomplete run cannot qualify. Restart without the flag to disable. Never put admin credentials in a browser, URL or log.

The node measures complete input through admission, room queue, rule-slot wait, rule exchange, persistence when applicable, projection and enqueue. A monotonic process-local clock and a randomized table label allow pairing a committed choice with its final ruling by intent sequence. No raw identifiers, payloads, cards or credentials are recorded. The ring records actor operations. The separate `wire` totals cover downstream WebSocket payload encoding and writes. Payload bytes exclude network headers.

- `server` spans both operations through final view and referee reply enqueue. The gap `outsideActors` includes network, the intervening read and external work. `combinedProcessing` sums the two individual operation durations. Percentiles are not additive.
- `ack` ends when the acting player receives the confirmed private view. `all` covers the last of four. `refereeAck` ends at the HTTP caller. `externalRoundTrip` spans the first receipt to sending the ruling, including checking the pending intent. An independent business service's CPU time and durable commit latency are unmeasured here.
- The fixture stops on missing samples, unexpected sequence changes, conflicting retries or wrong seat markers. Histograms use nearest rank, microsecond bins through 1 s and rounded-up milliseconds above. No subtraction between client and server clocks.

## Reproduce workload A

From GameServer use Node 26.7.0 and set `EGS_BIN` to the absolute release executable. The temporary test project uses public rules, seed 42, four real WebSockets and an HTTP referee with no seat. Review the fixture and worker together before changing the [stateless rule pin](stateless-rules.md). Never opt arbitrary rules into the pool.

```sh
cargo build --locked --release
node --test tests/density*.test.mjs tests/rule-processes.test.mjs
node tests/density/run.mjs --rooms 64 --workers 0
node tests/density/run.mjs --rooms 64 --workers 4
node tests/density/run.mjs --rooms 64 --workers 8
node tests/density/run.mjs --rooms 64 --workers 8 --faults
node tests/density/run.mjs --rooms 64 --workers 8 --no-timings
```

Windows x64, Core Ultra 9 275HX, 64 GB, local loopback, release build, memory storage. Each run used 256 players, 512 hands and 2048 immediate decisions. Ranges across three runs per mode below are throughput and p95 milliseconds. The load generator and synthetic referee shared a process on the server machine. Initial seating and closing were outside the play interval.

| Mode | decision/s | server | combinedProcessing | workerWait | queue | ack | all |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| private ×64 | 1575–1714 | 36.419–38.534 | 1.323–1.548 | 0–0 | 0.027–0.028 | 47.258–49.478 | 47.377–49.887 |
| shared ×4 | 1189–1299 | 59.497–65.679 | 57.337–62.537 | 37.260–40.843 | 18.867–20.576 | 60.426–66.916 | 60.517–66.971 |
| shared ×8 | 1502–1535 | 40.272–42.826 | 12.352–12.579 | 8.605–8.728 | 0.606–0.934 | 51.978–56.284 | 52.066–56.379 |

Four slots spent 37.260–40.843 ms waiting at p95 versus 3.085–3.252 ms exchanging rules. Eight reduced waiting while retaining fewer child processes than private execution. The separate eight-worker fault run checked 128 player and 128 ruling retries plus 64 session replacements (p95 53.604 ms to first view). Timings off, one run each, private and eight workers reached 1781 and 1519 decisions/s. Those single controls do not establish overhead. The saturated loop cannot certify steady capacity. Measure staggered decisions every three seconds per table, every five-minute window and the whole run, then isolate recovery bursts. This sample has no remote load machine or public network data.

## Opt-in managed tables

Use this profile only for small, externally adjudicated turn-based Quest games. Ordinary servers retain their existing rule isolation, simulation clock and quotas. Keep the current mode for real-time actions, spectators or rules that rely on the simulation clock. For PostgreSQL and Fleet use the [dedicated mesh procedure](../deploy/README.md). Four required players use four sockets. An operator issues rulings over HTTP and holds no player seat.

1. Review the rule snapshot and adapter as described in [stateless rules](stateless-rules.md). Keep the approved digest outside the running project. Provision separate server and operator secrets. Set `config.playerCount` and `config.minPlayers` to 4, `config.teamCount` to 0 and `config.turnScheduleV1` to `"events"` in game.json. The initial state must expose a `refereeV1` projection. This profile rejects `turnActionV1` and model adapters.
2. Start a new standalone memory host. Opt into measurements only as needed.

```sh
egs --project ./table serve --game quest --rule-workers 8 \
  --stateless-rules-sha256 "$APPROVED_RULES_HASH" \
  --turn-tables 256 --turn-memory-mib 1024 --match-timings
```

3. Use the [managed match endpoints](table-generations.md) for every generation. The legacy creation and grant endpoints reject this profile. Spectator grants are unavailable. If a public display is needed, the trusted server can forward just the spectator projection. Never expose the complete referee read.
4. Drive deadlines and decisions from the [referee](referee.md). The host performs periodic connection maintenance, including delegation and idle retirement, but sends no periodic game ticks. A rule must validate deadlines and reject stale inputs itself. Reconnecting restores control. A disconnected seat does not end a match.
5. Before switching back to the ordinary profile, stop new admissions, settle or dissolve outstanding generations, save authoritative results in the application and drain the host. No in-memory session moves to a new host automatically.

The profile reserves 4 MiB of admission credit per active table. For example, requesting 256 tables with 32 MiB admits eight, with four seats each plus 64 node-wide handover slots. See `turnTables` on the operator capacity endpoint. Credits constrain admissions. They do not measure real memory consumption or enforce an OS hard limit. Allow additional space for rule workers, state, queues and the host, enforce an independent process budget and calibrate against your own workload. Requesting more than 256 tables fails at startup.

### Reproduce workload B

Use the release executable as above. Run the second command three consecutive times with a fresh host and separate logs.

```sh
node --test tests/turn-tables.test.mjs tests/density.test.mjs
node tests/density/steady.mjs --rooms 256 --workers 8 --minutes 30
```

The driver gives each table an absolute arrival every three seconds. Per-table order stays serial. Lag and backlog are reported even when prior work has not finished. Each match completes eight scored hands before closing and reopening the same ID with a fresh generation. The active population can briefly dip during these transitions. The driver checks sampled deficits against in-progress handovers, records full reload duration, and fails if capacity is unavailable for two seconds. Each 30-minute period requires 153600 decisions and final acknowledgements, with 25600 server samples in each five-minute window. The last eight offers per table complete the ongoing match outside that period. Tail data cannot make up for missing scheduled work. Client and server percentiles use their own clocks. The round trip to align the measurement window is reported separately. The server p95 must stay below 50 ms in every window and overall. Use a separate OS observer for private memory, working set, handles and CPU. The bundled driver uses loopback and shares a process with the test referee. Independent-machine and production qualification remain separate.

### Qualification status

The 256-table setting is an admission ceiling for the opt-in profile. Capacity qualification remains open. A Windows loopback diagnostic on the machine above used Node 26.7.0, eight shared workers, 256 tables and 1024 player sockets. The driver completed 153600 decisions in 30 minutes with no backlog. Server, acting player and all-seat p95 were 5.309, 5.699 and 5.751 ms. The slowest of 4608 generation changes took 17.509 ms. The OS sampler stopped partway through, so this run cannot establish a resource budget. A separate run stopped after 117760 decisions without a final report. Neither counts toward the three required runs. Repeat the complete protocol on dedicated hardware before sizing a deployment.

Size the application and the game node separately. A lower lobby cap, shared HTTP quota or proxy connection limit can block creation before a table reaches EGS. Keep the existing limits for a five-seat ruleset with an in-room referee. Moving to this profile requires adapting the game to four seats and the server referee API first.
