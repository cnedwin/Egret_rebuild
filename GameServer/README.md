# Egret Game Server (EGS)

English | [简体中文](README.zh-CN.md)

**[EGS 0.8.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.2)** · [Install the CLI and client](release/README.md)

Keep a table number across matches, reject stale grants and let a server referee rule without occupying a seat. Fleet can place new rooms across hosts and show capacity in the operator console. Clients can retry through configured backup endpoints. [Match lifecycle](docs/table-generations.md) · [Deployment and recovery](deploy/README.md) · [Capacity criteria](docs/density.md)

Both EGS 0.8.2 client packages pin `@egret/engine@7.4.0`. New projects use the matching 2D module. For native mobile builds, use RSDK 1.2.1 with this engine. Keep the [EGS 0.8.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.1) client and RSDK 1.2.0 for projects on Engine 7.3.2. Use the same engine version for your scene and the client so that `joinGameRoom` receives a compatible `Scope`. A project on Engine 7.5.0 needs one [entry in its `package.json`](release/README.md#install-082) for that. Rebuild into a fresh directory and let existing rooms finish on the original host.

Try [Starspan](docs/agent-workflow.md), a four-by-four board for eight players. The active player places one piece. The server scores each move and keeps the legal choices private. Wing can fill unoccupied seats for a solo preview or leave them open with `--no-hold` to test a real shortage.

[Design a branching game](docs/quest.md) offline or with an author model, then try it with 2–16 seats in Wing. Run a configurable buzzer quiz, cooperative dribble or the turn-based Firefly Relay with a Rust server, editable TypeScript rules and an Egret 2D client. A single host can run offline. The [three-node example](deploy/README.md) uses PostgreSQL for ownership, recovery and settlement.

**Read the [storage migration and capacity notes](docs/stability.md) before upgrading.** A 0.4 claim converts 0.3 room receipts. Older nodes cannot reclaim a converted room.

[Source kit and upgrades](release/README.md) · [Agent workflow, Egret 7 and RSDK](docs/agent-workflow.md) · [Wing and client API](wing/README.md) · [Models and WASM](docs/compute-and-models.md) · [Multiplayer rooms](docs/multiplayer.md) · [Player services](docs/player-services.md) · [Dependencies](docs/dependencies.md) · [Measurements](deploy/verification.md) · [Milestones](MILESTONES.md) · [v1.0 proposal](docs/design.md)

Start a [shared world](docs/world.md) with `egs world`. Configure map dimensions, player visibility and chat channels per game. Run dedicated chat and arena processes, configure disconnect behavior and opt into PostgreSQL recovery. See the [load and failure tests](docs/world-evaluation.md) before planning a deployment.

## Play the first match

Use Node.js 26.7.0 and Rust 1.100.0 with Cargo and a native linker. Run the POSIX shell examples from the repository root. The first build fetches the [locked crates](Cargo.lock). The bundled [Egret 2D module](../Wing/vendor/egret2d/README.md) lets the CLI preview run without installing Wing or npm packages.

~~~sh
unset EGS_SECRET EGS_ADMIN_KEY EGS_DATABASE_URL EGS_BOT_URL EGS_AUTHOR_URL
cargo build --locked --manifest-path GameServer/Cargo.toml
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
lab="$(mktemp -d)"
"$EGS_BIN" new "$lab/quiz" --template buzzer
"$EGS_BIN" --project "$lab/quiz" dev --port 0 --record-dir "$lab/replays"
~~~

Open the three URLs under `links` in separate tabs. Wait for both players, then start from `p1`. Buzz before selecting the sum. Two bots occupy the remaining seats. The spectator can watch the score. First to five wins. Use the connection button to try a disconnect and rejoin. Keep the full links private. Each fragment grants access to one seat for an hour and is removed from the address bar on load. Reopen the original invitation to reload a page. Close the tabs and stop the host with Ctrl+C.

For cooperative dribbling, run `"$EGS_BIN" dev --game dribble --port 0`. Hold the right arrow or the touch control in either player view. The server combines both directions every 50 ms. A bot takes over an absent player after a one-second grace period. A returning player regains control.

Each editable copy includes the same short project guide for Codex and Claude Code. From the copy, run `egs inspect` to discover available actions, parameters, the Egret client API and test commands. The default build keeps model access off. [Enable model HTTP](docs/compute-and-models.md) only when needed.

## Edit, reproduce and export

~~~sh
"$EGS_BIN" --project "$lab/quiz" test --seed 42 --record "$lab/quiz.egs"
"$EGS_BIN" --project "$lab/quiz" replay "$lab/quiz.egs"
node --test "$lab/quiz/rules/tests/rules.test.mjs"
"$EGS_BIN" --project "$lab/quiz" build --output "$lab/package"
"$EGS_BIN" --project "$lab/package" dev --port 0
~~~

Edit `game.json` and [the rules](rules/index.ts) in the copy. For example, deliberately give a wrong answer during a recorded match. Change `lockOnWrong` to `true`, then run `replay <recording> --compare` on that match. The comparison uses the original seed and times with the current rules and settings. It stops at the first changed seat view, domain event or rejected input. Ordinary replay requires the original rule bundle and checks the complete state and all seat hashes. It performs no live inference or payout. Recordings contain private inputs. Store them outside the public directory. A replay validates the recorded prefix and cannot attest to the origin or completeness of a file.

The build writes only to a new directory. It copies eight explicit browser files under `public/`, keeps rules and configuration outside it and hashes the package files in `manifest.json`. The host checks these hashes on load. Retain the package and its digest separately for rollback. Check all public source changes before distributing them. A file allowlist cannot prevent an author from putting private data into a public script. Only run trusted games. The restricted Node worker and input limits do not provide isolation for hostile code.

## Connect a game service

For numbered memory rooms, [reuse a table across matches](docs/table-generations.md), check the receipt budget and release completed matches without waiting for reconnect expiry. See [turn-based measurements](docs/density.md) for room, rule process and acknowledgement costs.

The [game lobby](examples/lobby/README.md) is a separate Rust example. It maps an existing player identity to a session, offers room codes and a configurable queue, grants one seat at a time and reads a match result. An optional [cloud client](examples/lobby/README.md#cloud-saves) restores personal progress across devices with optimistic version checks. A primary login can [link and revoke devices](examples/lobby/README.md#link-another-device). [Player services](docs/player-services.md) add one-time login through a trusted backend, whole-party matching, friends, guilds, messages, an inbox, leaderboards and tournaments. PostgreSQL persists saves, device registrations, social data and season records. See [shared lobbies and live updates](docs/live-lobby.md) for opt-in cross-process sessions, GitHub sign-in and WebSocket subscriptions. The [optional TypeScript examples](extensions/README.md) add text hosting, a host and seven main players with separate spectator voting, and a simulated dedicated server. These adapters add no default runtime dependency.

Use the [server referee example](docs/referee.md) to keep four player seats while resolving intents and publishing private views.

Run [three matches on one table](examples/table-rotation/README.md) with reservations, owner approval, a temporary substitute and reconnect after takeover.

## Run and recover

See the [operator console](deploy/README.md#operator-console) for local process scaling, guarded Linux admission and optional email alerts.

For audited custom rules, compare [private processes and opt-in stateless pools](docs/stateless-rules.md) before selecting a worker count.

- `dev` binds to loopback and issues fixed invitations. Grant and session endpoints require `serve` or `fleet`. Without `EGS_DATABASE_URL`, receipts and game state live in memory. A local trace supports replay. Restarting this mode creates a fresh match.
- `serve` requires distinct `EGS_SECRET` and `EGS_ADMIN_KEY` values of at least 32 bytes. Generate random keys and keep them outside the project. After application login, the trusted backend calls `POST /v1/grants` to authorize one seat. The client exchanges that grant over HTTPS at `POST /v1/session` for a new ticket on each WSS connection attempt. The separate admin call `POST /v1/rooms` returns all player and spectator invitations. Keep that response private. See the [session protocol](wing/README.md) and [Egret and RSDK examples](docs/agent-workflow.md).
- [Place new rooms across hosts](deploy/README.md#place-rooms-across-hosts) with PostgreSQL and a private peer network. Existing rooms retain their owners. This option requires the source build.
- `egs fleet --nodes 1 --max-nodes 4 --auto` starts a loopback router and game processes. Use `egs capacity --json` and `egs scale --nodes 2` from a trusted terminal. See [local capacity and scaling](deploy/README.md#local-fleet) for secrets, database requirements and limits.
- By default the first admitted client creates the room. Use a unique room ID per match. Managed matches can reuse a business table number with a fresh generation for each match. `GET /healthz` reports process and game identity. It does not probe the database. Here `buildHash` identifies the game, configuration, seed and rules. The manifest’s `buildHash` covers all listed package files. Verify both when rolling out a version.
- With PostgreSQL, each transition commits its snapshot, event, applicable receipt and settlement together. Stored ordinary receipts survive takeover. Each match permits 4,096 ordinary success receipts, or 65,536 in Dribble. A player with 1,024 stored refusals cannot send new ordinary commands. Use `room.setDirection(x, y)` for Dribble to retain just the last 32 direction receipts per connection. Each room reserves one connection per playable seat and admits spectators up to a combined limit of 64. The node admits up to 64 rooms and 512 sockets, including forwarded connections.
- Route fresh IDs to the new build first. Keep the previous version reachable for existing rooms. When rolling back, send fresh IDs back to the previous build and retain both versions until their matches finish. Use the original seed, game and rules with `export-replay --room-id <id> --output <file>`. Follow the [deployment guide](deploy/README.md) before connecting to a network. The local example uses plaintext on a trusted network and a single database.
- The [CI workflow](../.github/workflows/game-server.yml) contains reproducible build and test commands. Use only a disposable loopback database for fault injection. [Contributions](../CONTRIBUTING.md) follow the [project license](../LICENSE). For sensitive findings request a private contact through [the maintainers](https://github.com/cnedwin/Egret_rebuild/discussions) without posting the finding, credentials or private data publicly.

EGS 0.8.2 covers four game profiles and optional player services. Independent onboarding, production hardening, cross-host automated database failover, independent review of generated designs and binary distribution review remain open for 1.0.
