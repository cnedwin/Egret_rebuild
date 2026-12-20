# One table, successive matches

This guide covers standalone hosts. For four-seat tables with PostgreSQL and Fleet, follow the [dedicated mesh procedure](../deploy/README.md). The wire ID differs from the business ID.

[简体中文](table-generations.zh-CN.md)

Use a stable server-side `roomId` for a fixed table. Keep the assigned `generation` with the current booking. It is also the socket's `matchId`. The game service owns members, settlement, admission policy and durable storage. Only the game service may call the admin endpoints.

## Upgrade from 0.7.0

Deploy the matching server build before changing the backend. Run one memory host with a numbered layout, for example `egs serve --game buzzer --players 4 --min-players 2`, a strong `EGS_SECRET` and a separate `EGS_ADMIN_KEY`. Keep these keys off clients. Use the existing transport and session exchange. Move new tables to the endpoints below. Finish legacy tables on their original host. Legacy allocations and managed tables cannot claim each other's IDs. To migrate a used ID, drain the old host, use a fresh memory host and do not mix issuance paths.

This is an opt-in memory facility. Existing PostgreSQL placement, recovery and capacity reporting are unchanged. A database-backed host or a host without a numbered layout returns 501. Direct loopback hosts supervised through stdin work too. These routes are local to the node and are not exposed by the fleet router. A memory restart loses all tables, receipts and signing keys. Recover bookings from the application's ledger and issue fresh grants. Do not use this API as durable settlement storage.

## Operator contract

Send JSON by POST under `/v1/admin/matches/` with `Authorization: Bearer <EGS_ADMIN_KEY>`. No query parameters. IDs use 1–64 ASCII letters, digits, underscores or hyphens. Use a fresh request ID for each intended creation and retain it for retries.

| Path suffix | JSON fields | Effect |
| --- | --- | --- |
| `open` | `roomId, requestId`, optional `room` as in `/v1/rooms` | Allocates one layout. Returns `generation, roomId, room, state`. A retry returns the current state of that creation. |
| `grant` | `roomId, generation, seat` | One short-lived grant. Exchange it as a bearer at `POST /v1/session` with no body. Use the ticket with the existing game client. |
| `status` | `roomId, generation` | Returns the state, committed sequence string `seq` and `commandBudget` without player data. |
| `close` | `roomId, generation, reason`, optional `expectedSeq` | `settled` after the service has recorded settlement or `dissolved` for an intentional stop. Returns final counts. Repeat the same close safely on that generation. |
| `rotate` | close fields plus `requestId` | Seals and replaces one match under the same table lock. A retry with identical inputs returns the successor without starting another. |

Alternatively call `open` after `close` with `previousGeneration` and a new request ID. The layout stays fixed. Use the new generation for every seat and a **new client room handle**. No snapshot, pending input, command ID, receipt, grant or ticket transfers between matches. Transfer validated application checkpoints separately. Network disconnect and temporary absence only detach the socket. Do not close the match on either event. A returning player uses the same live generation. An idle or failed actor becomes `expired`, cannot restart under old tickets and may have unknown counts (null). Reconcile with the application, then dissolve it explicitly.

Before settlement stop accepting new intents, resolve unconfirmed commands and persist the result. Pass the last observed sequence as a canonical decimal string, for example `"42"`. The actor checks it behind already queued inputs. A mismatch leaves the game running. A close doesn't guarantee a receipt reached the peer. An unread socket message cannot enter the next generation. A stale generation or conflicting request returns 409. Invalid credentials return 401 at session exchange. On a lost HTTP response retry with the same identity and payload. Use 503 for backoff and check `GET /v1/admin/capacity` before admitting more work. A 429 at the layout limit calls for reusing an existing table or provisioning other capacity. Closed tables retain one slot per ID.

## Long matches

`commandBudget` reports `used, limit, remaining, warning` for successful receipts. The warning starts with at most 10% remaining. Check at round boundaries and before a burst. Quest retains 4,096 receipts. Dribble retains 65,536. A duplicate success uses no new slot. Check `refusalBudgets` too. Each seat has 1,024 remembered refusals. An exhausted seat may hit `COMMAND_LIMIT` even with room for successes. A normal close sends `MATCH_CLOSED` to connected clients so they stop reconnecting. Drain blocks rotation while allowing existing players back. Keep purchases, scores and moves that change the outcome idempotent. Coalesce replaceable presentation updates before sending them. The existing Dribble direction window remains specific to movement. No generic switch lets players discard receipts.

## Verification

From GameServer with `EGS_BIN` set to the built binary run `node --test tests/matches.test.mjs tests/node-capacity.test.mjs tests/quest.test.mjs`. PostgreSQL cases use a disposable test database in CI.

On Windows x64 with Node 26.7.0 and Rust 1.100.0, an independent five-seat Quest fixture reproduced the 0.7.0 refusal of a 65th distinct room after 64 disconnects. The original room could reconnect. The next probe succeeded after a 127 s sleep. On the same machine, the new release-mode host closed 64 in parallel in 23.2 ms. The next room's first view arrived 114.5 ms from the start of close, with one private worker left. The run warned at 3,687 successful commands, refused command 4,097 and replayed 4,096. A distinct allocation-only run made 4,097 generations on one layout in 1.005 s. These are local observations, not latency guarantees or a database benchmark.
