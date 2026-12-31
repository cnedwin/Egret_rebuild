# EGS milestones and acceptance

English | [简体中文](MILESTONES.zh-CN.md) · [Project](README.md) · [Design](docs/design.md)

**0.8.5** Both client packages and new games use Engine 7.7.0. A custom transport can finish reconnecting while the previous socket is still closing. After a connection loss or a protocol error, the old socket can no longer disconnect the replacement or start another retry. Protocol 1, server rules and the database schema are unchanged.

**0.8.4** Both client packages and new games use Engine 7.6.0. A join or reconnect can receive a first frame and still fail if the scene closes, pauses or loses the connection. The client now checks the room again before reporting success. The release record identifies the Studio module by engine version, source commit and SHA-256. Protocol 1, server rules and the database schema are unchanged.

**0.8.3** Both client packages and new projects use Engine 7.5.0. Packaging checks the Studio module. Installation tests check scene `Scope` and event identity. Leaving a room, a failed join or a drawing error releases the room’s dedicated client from the scene scope. If the client closes after the first view but before the join completes, the join rejects with `ROOM_DISPOSED`. On Windows the first build uses a shorter temporary path and keeps the existing executable cache layout. Protocol 1, server rules and the database schema are unchanged.

**0.8.2** The client and the 2D module for new projects move to Engine 7.4.0. This fixes the `Scope` type conflict in `joinGameRoom` for 7.4.0 projects. Protocol 1, server rules and the database schema are unchanged.

**0.8.1** The client and the 2D module in the source kit move from Engine 7.3.1 to 7.3.2. Server rules, protocol and database schema are unchanged. Rebuild the editable project in a new directory and let active rooms finish on the original server.

**0.8.0** Keep a table number across matches, reject stale grants and let a server referee rule without occupying a seat. Fleet can place new rooms across hosts and show capacity in the operator console. Clients can retry through configured backup endpoints. The four-seat turn profile is opt-in. Its limits are admission controls. Sustained capacity on dedicated hardware remains unverified.

**0.7.0** Run a shared map with up to 100 occupied or reserved seats per realm. Choose global or local updates and enable only the chat channels your game uses. Separate chat and combat processes can run on other hosts. The world client can reconnect with a fresh ticket and recover state from a snapshot.

**0.6.0** Use the client SDK to create or match a room, join by code, watch, cancel a queued seat and read the confirmed result. New Quest projects allocate whole rounds by default. The eight-seat Starspan example shows how to declare one bounded integer action and implement its rules in TypeScript without rebuilding the host. Inspect model readiness and room ID capacity before deployment.

**0.5.1** pins `@egret/engine` 7.3.1 in the npm and GitHub Packages clients and includes the Wing 1.4.1 2D module in the source kit. It retains the 0.5.0 protocol and database schema.

**0.5.0** hardens admission and [room storage](deploy/README.md). Gateways verify the credentials they issue before reading storage, admit a socket only after its credential verifies and give each seat its own command credit. Room writes, admission and node upkeep use separate PostgreSQL sessions, and replay exports no longer lock a live room. Once a project carries the current `worker.mjs`, a rule that throws on a player command refuses it with `RULES_FAILED`. The protocol and database schema are unchanged.

**0.4.3** adds optional Apple sign-in and revocation, StoreKit verification and entitlement reconciliation to the [example lobby](examples/lobby/README.md). RSDK clients use `createAppleGameCloud`. Default builds retain the existing login flow.

**0.4.2** adds [local fleets](deploy/README.md#local-fleet) to the CLI. New rooms follow available capacity. Running matches keep their node. Operators can inspect capacity, drain nodes or enable automatic resizing. The example lobby releases active slots after verifying finished matches.

**0.4.1** distributes a [source kit, CLI and client](release/README.md) from one commit. Each registry has separate, checksummed archives. A fresh consumer creates a project and plays two automated matches. The [0.4 migration rules](docs/stability.md) still apply.

**0.4.0-beta.1** adds [wire limits, a direction window and pooling for built-in rules](docs/stability.md). Successful receipts use separate storage. Back up the database before upgrading and finish converted rooms on 0.4.

**0.3.0-beta.1** adds [shared admission, GitHub login and live notifications](docs/live-lobby.md). The shared registry targets small deployments. A simulated provider covers the protocol. External sign-in, production failover, sustained load and physical devices require separate checks.

**0.2.0-beta.1** adds [custom game graphs](docs/quest.md) with authoring, validation, multiplayer preview and replay. The 0.1 developer preview is frozen at `c1a91eb4`. This source beta does not qualify unreviewed games for production.

**Source preview 0.1.0.** Checks below cover the three bundled games. See [browser and Wing checks](wing/README.md), [model and WASM controls](docs/compute-and-models.md), [process failures](deploy/verification.md) and [CI commands](../.github/workflows/game-server.yml). The initial simulation with seed 42 ran 10,000 quizzes and 120,000 transitions, with 5,000 wins per alternating scripted player. Database faults were exercised separately. The later combined fault runs are described under M3. Section 10 still requires independent onboarding and human review of generated games before v1.0.

| Stage | Question to answer | Design sections |
| --- | --- | --- |
| [M0](#m0) | Can two processes reproduce a match without exposing private state? | 04, 05, 07 |
| [M1](#m1) | Can two people play and edit a game in Wing? | 02, 03, 07 |
| [M2](#m2) | Can a second game reuse the same interfaces? | 02, 05, 06 |
| [M3](#m3) | Can a room recover and settle a result once? | 07, 08 |
| [M4](#m4) | Can an external developer ship and operate a game independently? | 09, 10 |

## M0

**Run the four-player buzzer quiz.** Start with a versioned protocol, a Rust host, a separate TypeScript rules process, a CLI and one template.

- [x] Pin the rules package and parameters. Record the initial state, ordered inputs, logical time, random seed and accepted external results. Replay in two fresh processes with live inference and reward delivery disabled. Compare state hashes and seat messages at each step, then compare the final result.
- [x] Send two valid buzzes together. Check that only the first accepted player gets to answer. Retry after a lost acknowledgement and verify that the score changes once.
- [x] Inspect the messages delivered to each player. Neither player may see the other seat’s private fields or the server’s answer key.

Save the replay input and both traces. If they differ, identify the first sequence number and the affected view.

## M1

**Play in Wing.** Connect the Egret client SDK to two independent player sessions, two bots and a read-only spectator. Add multiplayer checks to Wing.

- [x] Copy the template, play a match, change the wrong-answer rule and replay the same inputs to locate the first changed ruling.
- [x] Disconnect and reconnect. Check the spectator’s view and reject a late bot action after a human takes the seat back.
- [x] Run the checks, export the project and build it outside Wing. Inspect the public package and source maps for private rules, answers and test credentials.

On 2026-12-12 the [Wing browser test](wing/tests/browser.mjs) used Edge 158.0.4370.61, Playwright 1.65.2 and Node 26.7.0. In one match, p2 kept a wrong choice private, passed to bot control at sequence 6 and rejoined on a new connection at 7. Both players scored by 10. The spectator had no actions. The [HTTP model test](tests/models.test.mjs) held a valid reply across p2’s return and checked human scoring. A separate match verified offline replay of an accepted substitute action for p1. This uses a controlled endpoint and automated players. See [Wing checks and standalone build](wing/README.md).

## M2

**Generate and reuse a game.** Add natural-language creation, model adapters, Co-op Dribble and a batched WASM example.

- [ ] Generate an editable client, rules, bots and tests. Run independent checks and review the rules against the original game description.
- [x] Disconnect the model and finish a match using rule-based bots. Verify that a late model response cannot apply a second action.
- [x] Build the second template without changing the shared scheduler or gateway. Compare TypeScript and WASM results on identical inputs.

[Firefly Relay](docs/agent-workflow.md) exercises the same scheduler and gateway after extraction of the quiz and dribble profiles. Only the closed registry, game logic and tooling need to know its commands. The [generation and WASM record](docs/compute-and-models.md) includes both failed attempts, ten final playable projects and 48 matching dribble steps. The [rules suite](rules/tests/rules.test.mjs) checks 4,752 matches across all relay settings and strategy pairs. The first item stays open for human review.

## M3

**Recover rooms across nodes.** Exercise leases, event logs, snapshots, settlement and staged rollouts on three nodes with PostgreSQL.

- [x] Stop the gateway and the room owner separately. While the database is unreachable, verify that the server withholds durable acknowledgements and suspends new settlements. Reconnect the old owner after its lease expires and check that stale writes fail.
- [x] Match every successful turn-based receipt to a committed action. Restore real-time rooms from a complete snapshot and apply subsequent irreversible records. Check that a retried result awards points once.
- [x] Route new rooms to a new build, roll back the routing change and recover existing rooms with their original build.

See [the combined campaign and 100 process takeovers](deploy/verification.md) and [separate PostgreSQL promotion](deploy/postgres-failover.md). Each commit contains a complete game state snapshot. Since 0.4, successful ordinary command receipts are stored separately. The audit replays later events independently from the observed checkpoint. The deployment test does not cover multiple physical machines. The [lobby](examples/lobby/README.md) and [optional service examples](extensions/README.md) exercise first-release integration points separately.

## M4

**Validate independent deployment.** The [source kit and upgrade guide](release/README.md) covers the CLI distribution, compatibility, dependency review and private disclosure. Use [the study protocol](release/study.md) for five independent TypeScript developers, one complete deployment and ten human design reviews. The kit and automated rehearsal alone cannot establish these outcomes.

- [ ] Have an external developer start from a clean environment, create and modify a game, deploy it, upgrade, recover and roll back without help.
- [ ] Record time to first match and first rule edit. Track download time separately.
- [x] Review dependency and sample licenses, compatibility, upgrade instructions and the vulnerability reporting channel.

For the release review, collect a portable quiz project, a real multiplayer playtest record, a reproducible failure replay and onboarding times. Record versions, conditions, raw measurements and failed cases alongside the results.
