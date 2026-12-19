# EGS 0.4 stability and capacity

English | [简体中文](stability.zh-CN.md) · [Game Server](../README.md) · [Multiplayer](multiplayer.md)

The 0.4 series changes admission, direction input and storage. Upgrade the server before relying on the new direction window. The browser, Wing and native RSDK can use the same Egret client. Package the matching native network implementation to get the Android and iOS receive fixes.

## Design a view that can be delivered

The server checks every player projection and the spectator projection before accepting a transition. The 65,536 byte limit covers the complete UTF-8 JSON message, including escaping. It reserves the longest valid room, match, connection, time and counter fields so a later owner can still send the view. The 16 KiB client command limit and 256 KiB rule response limit apply separately.

Keep large assets outside the view. Run `egs test` and `egs build` and exercise the largest reachable data set with all seats. Simulations cover only the transitions visited. If an action would exceed the view limit, it receives `VIEW_TOO_LARGE` without a successful transition or a new snapshot. A legacy snapshot that already exceeds the budget can prevent a seat joining. Preserve its history and investigate the old rule version before moving players to a fresh match.

## Stop and resume movement

For Dribble, use `room.setDirection(x, y)` with each axis in `-1, 0, 1`. Release the control with `room.setDirection(0, 0)`. Read `egs inspect` under `protocol.directionInput` and check the current view's actions. The preview keeps only the last unsent direction while waiting for a receipt. When a player leaves or a new socket takes over, the server records a neutral move if that seat still has a nonzero direction.

- A server advertising `room.snapshot.inputWindow` keeps the most recent 32 direction receipts for each live connection. The SDK uses the server-issued `connectionId` as a prefix and appends an increasing number. A duplicate returns the original receipt inside this window. Different content with the same number is a conflict. Old connections, superseded numbers and evicted entries receive `STALE_INPUT`. Read the current view and send the player's current intent. Never replay a held direction after resume.
- The movement itself still enters the normal authoritative event log with PostgreSQL. Its short-lived acknowledgement does not become a durable command receipt. Older hosts without the field use the normal `move` command. If a movement needs a durable receipt, use `room.sendCommand('move', { x, y })` explicitly.
- Keep important actions such as starting a match on `sendCommand`. If a receipt is lost, use `retryCommand` on the original room object. A match can store 4,096 successes, or 65,536 for Dribble, and 1,024 recorded refusals per seat. These limits still apply to the normal command path.
- Under pressure, adjacent Dribble tick and movement views may share one outbound position. The initial view, receipts, controller changes, final views and errors remain ordered barriers. Exhausting the bounded queue can still disconnect a slow reader. After an established transport fails, Android and iOS drain already queued messages before reporting a read failure. Explicit closure, protocol refusal and queue overflow retain their cancellation rules. A network failure can still prevent a message from arriving.
- A connection may have up to eight commands in flight for its seat, shared with a replaced connection of the same seat; all spectators of a room share sixteen. Beyond that the server stops reading that connection until earlier commands are answered, so the sender waits while views and receipts keep arriving. One connection sending too fast never disconnects other players or refuses a rejoin.

## Deploy and recover

The host pools only the reviewed built-in rule sources, identified by their complete rules hash. Unchanged built-in rules beside the earlier `worker.mjs` of projects created with EGS 0.4.3 or older still share the pool, as in 0.4; when their rules throw, that worker ends its process and the pool starts a fresh one. A startup check warms one Node process. Additional processes start on demand up to the number of available processors or four, whichever is smaller. `--rule-workers 1` through `64` sets the bound. Use `--rule-workers 0` to isolate every room. A modified rule module or any other worker always uses a private process. `/healthz` reports the configured pool limit as `ruleWorkers`, with zero for isolation. Each exchange runs exclusively. A timeout or broken pipe retires the child. An affected room may require recovery. When the rules throw while evaluating a player command, the worker reports the fault, the host retires that process and the command receives a refusal with `RULES_FAILED`. The refusal is recorded like a rule rejection, so a retry with the same command ID returns the same receipt and the room keeps playing. Exceptions on system inputs, ticks, movement and bot decisions, invalid rule output and projects whose `worker.mjs` predates this answer still suspend the room for recovery. To receive `RULES_FAILED`, copy the current `worker.mjs` into the editable project and rebuild it. Review every rule for mutable module state before updating a built-in hash in Rust.

With PostgreSQL, successful ordinary receipts move to `egs_receipts`. Each transition still commits its snapshot, event, applicable receipt and settlement in one transaction. The snapshot carries a receipt count. Claim and export validate the event history, snapshot and stored success receipts. Recovery cost still depends on history length.

**Back up the database before upgrading.** Prefer draining older rooms first. Deployment manifests pin the EGS version. Rebuild from the original editable project with 0.4 into a new directory and keep the game, rule hash, seed and effective configuration identical. Never edit an old manifest to change the version. A compatible 0.4 owner converts a validated 0.3 snapshot during the first claim under the room lock. This conversion is one-way. A 0.3 node cannot reclaim that room. For rollback, keep converted rooms on 0.4 until they finish and route new room IDs to the previous build. Do not restore an older database over later acknowledged moves.

A configurable gateway may relay an existing larger room to its current owner with a shared database, matching game and key, and a configured peer. It cannot allocate or take over a room above its capacity. If the route disappears, authenticated players may retry after a compatible owner returns. The legacy ticket domain stays separate. During idle retirement, joins to that room wait for lease release without blocking unrelated rooms.

## Check layout capacity before a long run

On a standalone node, read `GET /v1/admin/capacity` with the operator bearer key. The authenticated drain response includes the same counters. For a [local fleet](../deploy/README.md#local-fleet), use `egs capacity --json` or Wing's capacity command. Inspect each `nodes[].layoutCapacity` separately. A node with `ready: false` can show its last successful sample. The figures are private and do not appear on `/healthz`. Keep the admin endpoint private. Reports contain no room or player IDs.

| `layoutCapacity.storage` | What the node counts |
| --- | --- |
| `memory` | Each distinct configurable room ID allocated by this process, including allocations made before the first join. |
| `postgresql` | A configurable layout in shared storage. The local layout quota does not apply. |
| `legacy` | A game without configurable room layouts, even when a database stores its matches. The local layout quota does not apply. |

Only `memory` reports `used`, `limit` (4,096), `remaining`, `rejected`, `reason` and `recommendation`. Missing diagnostics on an older server mean unknown. Creating a room or issuing a grant can reserve the ID. At zero remaining, `reason` becomes `layout_id_limit` even before the first refusal. Each refusal of a new ID by this table returns HTTP 429 and increments `layoutCapacity.rejected` for the lifetime of the process. The node's existing top-level `rejected` counter stays separate. The original layout still works if other admission checks pass. Omitting the layout reuses it, and a conflicting valid layout returns HTTP 409.

A fleet also reports `routeCapacity` for its own routing table across all storage modes. It reports `used`, `limit`, `remaining`, `rejected` and `reason`. The limit is 4,096 × `maxNodes`. When the table fills, the reason is `route_limit`. This table can refuse a new ID with HTTP 429 before a node sees it. For either table, `reason` is null while space remains. The fleet's scaling `reason`, `availableRooms`, active rooms, pending reservations, lobby slots and command receipt limits measure different resources. Free slots on another node cannot change an existing allocation.

The `use_postgresql` recommendation means long-running configurable games should use PostgreSQL. Plan the transition while space remains. If the table fills, stop assigning new IDs there, preserve existing routes for reconnects and finish or drain those matches safely. Start new games with fresh IDs on a PostgreSQL-backed deployment. Do not retry 429 in a loop. Restarting a memory node loses its state. Neither actor retirement, match completion nor a timer frees a layout. Before allowing reuse, prove that old grants, tickets, reconnects, cross-node routes and replays cannot revive an old match or transfer a seat to another player, including during concurrent requests.

## Exercise capacity locally

Run these commands from the built `GameServer` directory with Node.js 26.7.0. Use the normal debug binary or set `EGS_BIN` to the candidate under test. For database coverage, repeat with `EGS_TEST_DATABASE_URL` pointing to a disposable PostgreSQL instance at `127.0.0.1` without URL options. The database run leaves test history in that instance.

```sh
cargo test --locked --bin egs layout_capacity
node --test --test-name-pattern "layout capacity" tests/node-capacity.test.mjs tests/fleet.test.mjs
node --test tests/stability.test.mjs tests/workers.test.mjs
node deploy/capacity.mjs
```

The layout tests use a two-entry fixture and race two requests for the 4,096th slot on a real in-memory node. The PostgreSQL case skips without a test database. The Wing test also checks older reports and rejects inconsistent totals.

The capacity check connects 12 and 16 separate players, races buzzes, then runs 64 active two-player rooms. It verifies distinct matches, seat projections, acknowledgements and forward progress. The reported times include the local harness. This is a short functional check. Measure sustained load, tail latency and memory on the intended deployment before choosing a worker count.
