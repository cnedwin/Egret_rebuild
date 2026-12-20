# Business referee for managed Quest matches

This guide covers standalone hosts. For four-seat tables with PostgreSQL and Fleet, follow the [dedicated mesh procedure](../deploy/README.md). The wire ID differs from the business ID.

[简体中文](referee.zh-CN.md) · [Tide Lamps rules](../examples/referee/quest.ts) · [Four-seat configuration](../examples/referee/game.json)

Use a single in-memory `serve` process. Open a match explicitly and join a seat before the first referee call. The gateway looks up an existing actor by room ID and generation. Referee calls cannot create, revive or switch actors. Database hosting, fleet routing, stock Quest rules and `turnActionV1` are unsupported.

## Tide Lamps

In a separate four-player Quest project, substitute the example configuration for `game.json` and the example rules for `rules/quest.ts`. Keep the original worker and rule entry point. Configure separate `EGS_SECRET` and `EGS_ADMIN_KEY` values and run `egs --project <project> serve --port 0 --record-dir <private-directory>`. Player-only simulation cannot complete this game. The HTTP test below prepares its own temporary project.

Once all four seats have joined, p1 sends `start`. In order, each seat submits one `choose` with a payload such as `{"choice":1}` for channel 0–3. The intent locks until the referee certifies or overrides it. A lamp earns one point, matching the seat's tone earns two more and the first use of a channel earns another. After four settlements the highest score wins, with ties favoring the earlier seat.

- The public board shows scores, lit channels, the current turn, deadline and whether a decision is pending. Only a player sees their own `private.{tone,submitted,certified}`. Spectators have no private fields. Tones come from a deterministic demo seed and can be inferred.
- Each turn defaults to 8000 ms. Configure `lampMs` from 100 to 60000. At the deadline the room clock closes input and manual resolution. The backend must call `timer` to accept the pending choice or skip an empty turn. Regular ticks leave the game unchanged. Play pauses if the backend stops.
- Disconnect takeover and rejoin can advance `seq` without changing the pending intent or timer ID. The referee needs no player seat.

## API

Send `POST /v1/admin/matches/referee` with the administrator Bearer credential. Queries are forbidden. Authentication comes first. The JSON request limit is 1,024 bytes, except that a complete `publish` can use one 16 KiB command envelope. Seat grants, socket tickets and player commands confer no referee authority. Each line below is a separate request. Use the generation from `open` and the sequence and timer identifiers from a fresh read.

```jsonl
{"roomId":"lamps","generation":"0123456789abcdef0123456789abcdef","action":{"op":"read"}}
{"roomId":"lamps","generation":"0123456789abcdef0123456789abcdef","action":{"op":"resolve","requestId":"r1","expectedSeq":"3","intentSeq":"3","choice":2}}
{"roomId":"lamps","generation":"0123456789abcdef0123456789abcdef","action":{"op":"timer","requestId":"t2","expectedSeq":"4","timerId":"bell_4"}}
```

- A `read` returns `roomId,generation,seq,serverNowMs,referee,views` without committing. The rule opts in with `state.refereeV1`, the only state field exposed as the referee projection. It contains nullable `pending` with `{seat,intentSeq,choice}` and nullable `timer` with `{timerId,dueMs}`. The five views share one committed frame. Set an optional `timer.expiresAction` to remove that action from delivered views once `serverNowMs >= dueMs`, even on a reconnect before takeover. A connected client must disable it at the deadline too. The rule must independently refuse late input. The complete response must fit in 64 KiB. Never forward it to players.
- Writes use the actor control queue. The actor checks `generation == snapshot.match_id`, looks up successful receipts, then compares `expectedSeq` to the current sequence. Use positive decimal strings without leading zeros for sequences. IDs use 1–64 ASCII letters, digits, underscores or hyphens. Resolve only a matching intent. Fire only a matching, due timer. On stale input, re-read and reassess the decision.
- A successful response contains `roomId,generation,requestId,accepted:true,seq`. An identical retry in the same generation returns the original receipt after subsequent commits. Reusing a successful ID with different content conflicts. Each actor retains at most 4096 successes with no eviction. Refusals consume no entries. An early timer can be retried when due. After a lost response, retry the exact request first. Receipts expire on close or process exit.
- `Room.apply(input, None)` commits a `system/referee` input with the action as payload, preserving worker validation, seat broadcasts and replay. Keep recordings private because they contain intents and rulings. Replay does not restore live actors or receipt tables.

| HTTP | Meaning |
| --- | --- |
| 400 / 401 / 408 / 413 | Invalid request, unauthorized, body timeout, oversized body |
| 404 / 409 | Missing, closed or mismatched generation |
| 409 | `STALE_SEQ`, `REQUEST_CONFLICT`, `REFEREE_LIMIT` or unsupported match |
| 422 | Rule refusal such as `STALE_INTENT`, `STALE_TIMER`, `TOO_EARLY`, `EXPIRED` or oversized view |
| 502 | Rules threw, `RULES_FAILED`, no commit |
| 503 / 504 | Busy, unavailable or timed out. The outcome can be unknown. Retry unchanged first. |

## Upgrade from 0.7.0

Create a four-seat generation on the new host. Keep the player `choose` action and move the extra referee seat to a backend-only call. Adapt the rules to expose `state.refereeV1` and handle `system/referee`. Upgrading the JS client alone does not convert rules. Monitor the independent ruling receipt allowance via `rulingBudget` on `read`.

For a combined public and per-seat result, replace the request's `action` with the object below. Supply exactly one object for each player and none for spectators. The server rule validates and maps the application fields. Tide Lamps shows the channel to everyone and writes each token only to its recipient's view. Custom rules may define other fields. Never forward the full envelope. Recordings contain these data and require restricted access. Duplicate seat keys are rejected. The public object and each private object allow 16 container levels each, counting their root, leaving room for replay framing. The example clears published channels and tokens at the next ruling or timer settlement.

```json
{"op":"publish","requestId":"r2","expectedSeq":"3","intentSeq":"3","public":{"channel":2},"private":{"p1":{"token":"a"},"p2":{"token":"b"},"p3":{"token":"c"},"p4":{"token":"d"}}}
```

## Verification and cost

Run from the repository root. The last command needs `EGS_BIN` pointing to the server build with [table generations](table-generations.md). It exercises `open → grant → /v1/session → WebSocket`, compares differences in `status.commandBudget.used`, checks timing and replay, then reopens the same table with `previousGeneration`.

```powershell
cargo test --offline --locked --manifest-path GameServer/Cargo.toml referee -- --nocapture
node --test GameServer/tests/referee-rules.test.mjs
node --test GameServer/tests/referee.test.mjs
```

Excluding start, both measured cases advance the sequence twice. Two ordinary Quest choices consume two player success receipts. One Tide Lamps intent and an override consume one player receipt plus one separate ruling receipt. This measures player budget usage only. It gives no estimate of latency, throughput, total memory or speed for equivalent gameplay.

Set `$env:EGS_REFEREE_STUDY='1'` and run the last command alone to compare loopback operations. On Windows with the release binary and Node.js 26.7.0, both hosts recorded four seats and a spectator. After one warm-up pair, 24 pairs alternated order. From the first command to both the second acknowledgement and the spectator update, two stock WebSocket choices took 1.236/1.456 ms p50/p95. One choice plus an HTTP read and ruling took 2.190/2.578 ms. The latter frees a seat at the cost of an extra read. The rules and transports differ. Measure business logic and network latency separately in deployment.
