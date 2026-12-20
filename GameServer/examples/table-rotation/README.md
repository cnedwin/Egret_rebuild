# Consecutive matches at one table

English | [简体中文](README.zh-CN.md)

Play three stock [Quest](../../docs/quest.md) matches under one `roomId`. The owner plays p1 and approves a p2 reservation for member covering games 1 through 3. Guest fills in for game 2 only. Member gets p2 back in game 3 without another approval.

## Run

Use Node.js 26.7.0 from the repository root. No npm install is needed. The independent policy tests inject admin replies and cover permissions, overlapping bookings, transitions, disconnects and late replies.

```powershell
node --test --test-skip-pattern='three generations share' GameServer/tests/table-rotation.test.mjs
```

The live check needs an EGS binary with all four matches routes. Point `EGS_BIN` at an existing binary or build one with cached dependencies as shown below. The default is `egs` on PATH.

```powershell
cargo build --offline --locked --manifest-path GameServer/Cargo.toml --bin egs --target-dir target
$env:EGS_BIN = (Resolve-Path ./target/debug/egs.exe).Path
node GameServer/examples/table-rotation/demo.mjs
```

By default the demo uses the enclosing `GameServer` folder. For a partial checkout set `$env:EGS_PROJECT` to the absolute path of `GameServer` in a full source tree with `Wing/vendor/egret2d/egret2d.mjs` alongside it. The demo reads these project files, starts its own in-memory host with fresh keys on an ephemeral loopback port, and shuts down only that child.

Expect three JSON lines with the p2 player, winner, sequence, command budget and elapsed time. Failed checks exit nonzero. Game 1 exercises a quick reconnect, then lets EGS take over p2 and make a move before the player returns. Before handing out fresh grants in games 2 and 3, the demo checks rejection of an old generation grant request, an old grant exchange and an unused old socket ticket.

In one Windows release-build loopback run, game 1 took 4054 ms including absence and takeover. Games 2 and 3 took 62 and 93 ms. These are full example durations, including play. To include the live check in the tests, set `EGS_BIN` and omit the skip argument above.

## Integrate the example

- Keep one [Table](table.mjs) per room on the backend. It supports 2–16 seats. Derive actor IDs from authenticated sessions. Never trust the request body to identify the owner or player. The demo uses local test identities.
- `request(player, {seat, first, last, substitute})` creates an immutable application. The owner calls `approve(owner, id)`. Identical pending applications reuse one entry. The owner can reject it or its author can withdraw it via `dismiss(actor, id)`. Game numbers start at 1 and include both endpoints. Reservations cannot overlap for the same seat or player. A substitute can cover one game of an existing reservation, with at most one substitute per seat per game.
- `open(owner, number)` requires a full roster, freezes it before the request and expires pending applications. Retry an uncertain open with the same number to reuse the original `requestId`. This example approves changes only between matches. An issued seat stays assigned even if the player never joins.
- `grant(player, match)` derives a seat from the frozen roster. Give the result only to that player. [quest.mjs](quest.mjs) uses the official JS client, exchanges the grant through `POST /v1/session` on every connection and checks `snapshot.matchId === generation`. The test adapter uses loopback. Use HTTPS and WSS in deployment.
- `control` displays connection state and the authoritative view's `bots`. Stock EGS takes control after roughly one second of absence during play. Grace expiry never releases a seat. Clients never issue system control commands.
- [demo.mjs](demo.mjs) waits for the finished view, checks the sequence and command budget via `status`, then calls `close(owner, match, 'settled', status.seq)`. Use `dissolved` for cancellation. An uncertain close keeps the roster locked pending a same-reason retry or backend reconciliation.

Retain the local `match` object returned by `open` for callbacks. It binds a local game number to the host generation. After an explicit sequence conflict, read `status(match)`, reconcile the result and send the corrected sequence. After a timeout, retry with the same reason and sequence.

## Upgrade from 0.7.0

1. Let existing games finish on their original hosts. Allocate fresh IDs for rotating tables on a single in-memory layout host. Two-seat Quest needs both `--players 2 --min-players 2`.
2. Keep the admin key on the trusted server. Send JSON POSTs with a Bearer credential under `/v1/admin/matches/`. First `open` sends `roomId, requestId, room`. Subsequent opens add the last confirmed closed `previousGeneration`. Send `roomId, generation` to `grant`, `status` and `close`, adding `seat` for grants and `reason` for closes.
3. Create fresh client rooms and grants every game. Discard old reconnect state. Existing endpoints and the session protocol stay unchanged. If the first `open` returns 404 or 405, check that the binary includes the new routes. The demo never falls back to legacy grants.
4. This example assumes one writer per table and loses its state on restart. Recovery requires storing approvals, request IDs, generations and close outcomes and reconciling them with EGS. Use fresh room IDs when uncertain. Authentication, persistence and cross-node migration are outside this example.
