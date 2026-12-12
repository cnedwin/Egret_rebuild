# Egret Game Server (EGS) product and architecture proposal

English | [简体中文](design.zh-CN.md) · [Project](../README.md) · [Milestones](../MILESTONES.md)

**First release decisions · v1.0 scope · Original draft dated 12 December 2026**

Egret Game Server (EGS) is a proposed open-source multiplayer game server that developers outside the Egret team can host themselves. The goal is for a developer to describe a game in Egret Wing and get an editable Egret client, server rules in standard TypeScript, AI players and tests. The developer can then play from several perspectives locally and deploy the same game package to a multi-node cluster they control.

Three questions will determine whether the first release succeeds. How long does it take to make a first multiplayer game? How much can the developer reuse for a second game? If a node fails, can the server preserve acknowledged player actions and confirmed results?

> **Decision status** · The ten decisions below define the product scope for the first release. The technology choices, command names, templates and numerical targets are proposals to revisit after measuring the prototype. This document preserves the original proposal. See the [current preview](../README.md) and [measured recovery results](../deploy/verification.md) for implemented behavior.

## 01 Ten product decisions

| Topic | Decision | Effect on the first release |
|---|---|---|
| Name | Egret Game Server, abbreviated EGS | Use the full name publicly and EGS or egs in projects and commands. |
| Product | A general-purpose engine that prioritizes ease of integration | Measure delivery by the tasks outside developers can complete on their own. |
| Relationship to Nakama | An independent Rust engine with compatibility for interfaces that actual projects need | EGS can start, deploy and evolve independently. Maintain the compatibility layer separately. |
| First users | Outside developers who can self-host the open-source server | Release source, installation packages, documentation, examples and automated acceptance tests together. |
| Game rules | Standard TypeScript first, with a separate JavaScript runtime | Typical games can use TypeScript throughout and move performance-critical work to Rust/WASM. |
| First integration | Deep integration with Egret Engine and Egret Wing | Deliver one complete development workflow first. Keep the protocol and CLI usable independently. |
| Clustering | Open-source support for multiple nodes, room placement and failover from the first release | Require a cluster recovery drill before the first public release. |
| Recovery | Preserve acknowledged actions in turn-based rooms, restore real-time rooms from the latest snapshot and deduplicate settlement | Design separate procedures for acknowledgements, snapshots and match completion. |
| AI coding | Generate four editable parts of a project from a short description | The developer publishes after a successful multiplayer playtest. |
| AI players | Support rule-based bots, local and cloud models, seat filling and hosting | The core game must run even when models are unavailable. |

## 02 From a short description to the first match

Wing could offer the following example when creating a multiplayer game. New users could run it as written or change any rule.

> A four-player buzzer quiz starts with two people. Bots fill empty seats. An AI host reads the questions and announces results. Each question lasts 10 seconds. After a wrong answer, other players can still buzz in. Spectators see only public information. The first player to reach 5 points wins.

| Step | What the developer sees | What the engine does |
|---|---|---|
| Describe the game | An editable summary of player count, start conditions, timing, scoring, AI roles and disputed cases | Fill in how to handle ties, disconnects, timeouts and invalid input from the template. Mark each assumption. |
| Generate the project | Files and diffs grouped by client, rules, bots and tests | Generate the shared protocol and acceptance cases before the code. If compilation fails, identify the file and return input that reproduces the failure. |
| Play online | Two independent windows for human players, two bots filling seats and one read-only spectator view | Run a real server with separate sessions and exchange messages over the network. Send each viewer only the data they may see. |
| Change a rule | Replace “play continues after a wrong answer” with “the player who answered incorrectly is locked out for this question” | Replay the same inputs on a copy. Identify the first event and screen where the ruling differs. |
| Verify and publish | Review game health checks, select a staging or production cluster and confirm the version | Check protocol, asset and server versions. Deploy to staging first. Assign the new version to new rooms only after developer confirmation. |

**A second template tests reuse.** In the proposed Co-op Dribble game, two players steer a moving object together. Its position updates at a fixed time step, and a bot can take over for a disconnected player. This tests input merging, prediction correction, batched WASM computation and snapshot recovery. If the second game requires changes to the Rust core or Wing’s main workflow, first look for missing extension points.

### What open-source users should receive

- **Local play.** Ship examples with pinned versions, rule-based bots and a local playtest entry point. Developers should be able to play their first match, edit rules and run tests without a model API key.
- **Editable projects.** Keep both handwritten and AI-generated source. Put generated protocol files in a separate directory. AI tools should propose diffs that preserve user edits. Developers can export the full project and build it with the CLI outside Wing.
- **Self-hosting.** Publish the source for the Rust core, cluster services, rules runtime, client, AI adapter interfaces, Wing integration, deployment manifests, migration scripts and failure tests. Operators configure model accounts, weights and assets as needed.
- **Contribution support.** The proposed license follows Wing’s Apache-2.0 choice. Confirm the license through project governance before release, review third-party dependencies and example rights, and provide a contribution guide, compatibility matrix, upgrade notes and a vulnerability reporting channel.

## 03 Integration with Egret Engine and Wing

The proposed extensions below use Wing 1.0.3 and Egret Engine 7.2.2 as their reference point, as documented in section 11. Each project’s lockfile will record the actual versions of its engine, client SDK, rules interface, Node, WASM modules and protocol.

| Existing entry point | Proposed EGS feature | Acceptance check |
|---|---|---|
| Project Hub, template copies and gameplay genes | Add “Create a multiplayer game” and “Try multiplayer on a copy”. First choose which state the server controls. | Discard a failed experiment and verify that the original template and existing single-player projects still preview unchanged. |
| Wing creation assistant | Generate the public protocol and win/loss examples first, then generate server and client code against that protocol. Keep the single-player entry point and attach multiplayer code through an adapter. | Inspect changes by file. Verify that a creator can independently edit timing, player count, questions or bot difficulty. |
| Stage preview | Show two human players, two AI players and one spectator together. Use the debug panel to switch views, throttle traffic, disconnect, resend and simulate a node exit. | Locate the first divergent event and open it to inspect the rule and version. Restrict debug views to local use. |
| Game health checks | Test protocol drift, private data leaks, bot timeouts, duplicate scoring and node takeover. | Select a failure to replay the shortest counterexample. After a fix, rerun the affected checks and retain the records. |
| Publish and test | Build the public client package and server rules package separately. Generate a release manifest with checksums. | Search the public package and source maps for test keys, private answers and server code. All must be absent. Wait for server readiness before assigning new rooms to the new version. |
| Wing MCP and CLI | Share commands with structured results so external coding assistants can also create rooms, simulate matches and replay them. | Reproduce a Wing failure in a terminal with the same state hash and error location. |

The proposal adds a separate `@egret/egs-client` package. Egret Engine handles input, rendering and interpolation. The SDK handles authentication, networking, sequence numbers, reconnection and visible state. Existing single-player projects need no network package. The shared protocol generates public client SDK types. Client build entry points exclude server dependencies.

### Proposed tools

These commands describe the target interfaces. The [preview CLI](../README.md) implements creation, play, simulation, replay and packaging. The [Wing adapter](../wing/README.md) uses this CLI. [Wing MCP tools](agent-workflow.md) cover creation, local validation, preview and export. The deployment command remains future work.

| Action | CLI draft | Output |
|---|---|---|
| Create | `egs new quiz --template buzzer` | A complete, editable project |
| Play | `egs dev --players 2 --bots 2 --spectators 1` | A local server, playtest links for each role and a debug timeline |
| Simulate | `egs test --games 1000 --seed 42` | Outcome distribution, failed assertions and a minimal failure recording |
| Replay | `egs replay failure.egs` | The first divergent sequence number, rules version and seat views |
| Build | `egs build` | Client, rules package, version manifest, compatibility report and health report |
| Deploy | `egs deploy --target staging` | Staging address and deployment record. The developer selects and confirms production separately. |

## 04 Interfaces and runtime architecture

```mermaid
flowchart TD
    Wing["Egret Wing or CLI"] --> Build["Protocol, build and multiplayer checks"]
    Build --> Client["Egret client and TS SDK"]
    Build --> Packages["Version-pinned game package"]
    Client --> Gateway["Rust gateway and sessions"]
    Gateway --> Routes["Room lookup and forwarding"]
    Routes --> Owner["Room owner"]
    Packages --> Owner
    Owner --> TS["Separate TS rules process"]
    Owner --> Compute["Rust and WASM computation"]
    Owner --> Agents["AI decisions and hosting"]
    Agents --> Gateway
    Owner --> PG["PostgreSQL ownership, events, snapshots and results"]
    PG --> Delivery["Idempotent delivery and scoring"]
```

### One project with four editable parts

| Proposed path | Owner | Purpose |
|---|---|---|
| `game.mjs`, `src/client/` | Client | Connect to Wing preview, render the Egret scene and submit player intent. |
| `private/egs/rules/` | Server | Control authoritative timing, rulings, state and what each role can see. |
| `private/egs/agents/` | Bots and host | Define rule-based strategies, model prompts, timeout fallbacks, role permissions and budgets. |
| `private/egs/tests/` | Tests | Cover normal and exceptional matches, recorded inputs, view assertions and failure scenarios. |
| `shared/protocol/`, `egs.lock` | Shared contract and build | Generate types and runtime validators for both sides. Publish only public fields and keep the lockfile in the project. |

Wing’s existing preview code filters `private` paths. EGS still needs a separate allowlist of public files for each of browser preview, asset export, source maps and mini game packaging. The developer’s private project export must remain separate from the client package players download. The deployment environment supplies secrets.

### Two entry points for game authors

```ts
interface GameRules<State, Input, View> {
  step(state: State, input: Input, ctx: StepContext): Transition<State>
  view(state: Readonly<State>, viewer: Viewer): View
}
```

`step` receives authenticated, ordered inputs and returns a candidate state, domain events and pending actions. Room creation, joins, disconnects, timers, host actions and bot commands all use this entry point. `view` generates a separate view for each player, bot or spectator. All state changes must go through `step`. The framework creates state from explicit initial configuration. Room data must stay out of process globals.

| Contract | First release design |
|---|---|
| Client → EGS | Send `roomId / matchId / commandId / epoch / turnOrTick / type / payload`. Resolve the seat and permissions from the session. Clients cannot declare their own score or identity. |
| EGS → client | Return the reason for acceptance or rejection, room epoch, commit sequence number and changes visible to that seat. Real-time acknowledgements distinguish receipt from persistence. |
| EGS → rules process | Supply trusted identity, seat control epoch, rules version, base sequence number, logical clock and replayable random inputs. |
| Rules process → EGS | Return a proposed result with its base sequence number. The host checks recipients, state size, action permissions and resource quotas. Discard stale results. |
| Reconnection | The client presents reconnect credentials and its last sequence number. The server resumes updates or sends a full snapshot according to seat permissions. A new room epoch forces a full refresh. |

Represent 64-bit IDs and sequence numbers as strings at JavaScript boundaries. The first release would use HTTPS for the control plane, WebSocket for matches and versioned JSON by default for easier debugging. Test compact binary messages for high-frequency real-time data before deciding whether to adopt them more widely. The protocol compiler generates TypeScript types, message validators and test samples together.

## 05 Roles of Rust, TypeScript and WASM

**Rust runs the server, TypeScript defines the rules and WASM handles intensive computation.** Each room pins a version manifest. Developers can start with TypeScript alone and replace pure functions with Rust compiled to WASM when they find a bottleneck. For batch pathfinding, send the map and a set of start and end points together, then return the paths in one response. This avoids multiple calls across process boundaries for every entity in every frame.

| Component | v1 design | Constraints |
|---|---|---|
| Rust node | A single binary handles connections, routing, scheduling and room execution by default. Nodes reuse long-lived connections. | Players can connect through any gateway. Process events serially within a room and run rooms in parallel. A node may act only on rooms it currently owns under a valid lease. |
| Standard TypeScript | Type-check and bundle rules as ESM at build time. Run them in a pool of isolated Node.js child processes. The first release allows developer-pinned npm dependencies for pure computation. | Share the same version lock in development and production. Disable direct I/O, runtime installs, the system clock and implicit randomness. Group processes by project and version. Isolate mutable state between rooms. |
| Rust/WASM | The Rust host compiles validated WASM with Wasmtime and reuses a compilation cache it creates. The first example includes a TypeScript reference implementation with identical input vectors. | Pin the module hash and limit instructions, memory, input, output and host calls. Expose only explicitly declared pure computation interfaces. |
| PostgreSQL | Store project versions, room ownership, command deduplication records, events, snapshots, results and pending deliveries. | Database transactions determine the outcome across nodes. Node-local caches only accelerate reads. |
| Model adapters | Handle inference outside the room loop with separate queues, timeouts and budgets. | Configure authoring and live game models independently. Keep secrets in their respective controlled environments. |

### Running third-party code

The default self-hosted model assumes operators install game packages they have reviewed. JavaScript workers run under low-privilege accounts with read-only file systems, restricted outbound access and resource quotas. The host limits data exchanged between processes. On timeout, end the current call first. If necessary, recycle the process and restore affected rooms from their last committed state. A platform that lets strangers upload and execute arbitrary code needs separate tenant isolation and software supply chain verification. Node’s vm module or worker threads alone cannot provide that guarantee.

### Calling WASM from TypeScript

Rules submit bounded batches of work. The Rust host routes them to Wasmtime by version. The SDK wraps the round trip in one rules call, with replayable results for a given input, version and instruction budget. Use fixed-width integers or fixed-point values for quantities that affect rulings. Specify collection order and the random number algorithm. Disable nondeterministic computation options in the runtime. If a module fails, use a TypeScript fallback only when the same test suite has verified its equivalence. Otherwise discard the proposed change and return the reason.

### Measuring runtime costs

Compare total elapsed time for TypeScript alone and TypeScript calling Rust/WASM with the same rules, message sizes, hardware and durability level. Record cold starts, compilation cache behavior, serialized bytes, time waiting across processes, memory per 1,000 active rooms, P99 latency and cost per 10,000 matches. The first release requires an independently runnable TypeScript path. Enable WASM by default only for modules that show an end-to-end benefit in load tests.

## 06 AI coding and AI players

**Authoring models generate code. Runtime models submit game actions.** Give each group separate permissions, logs, budgets and entry points. An authoring model can read the current working copy and failure reports. A bot in a match receives only its own view, permitted actions and a limited history.

| Role | Responsibilities | Safeguard or fallback |
|---|---|---|
| Coding assistant | Generate game descriptions, shared types, the four groups of project files, simulation inputs and patches. | Wing runs fixed engine acceptance cases. The generator cannot delete or edit mandatory assertions. The developer reviews changes and publishes. |
| Rule-based bot | Choose legal actions using the difficulty setting and public information. Run offline tests and fill empty seats. | The rules process makes the final decision. If no one acts, use the fallback action defined by the game. |
| Language model player | Use the seat view to choose a strategy and dialogue, then select one legal action. | Hand over to a rule-based bot if the model times out, reaches a quota, returns malformed output or becomes unavailable. |
| AI host | Read questions, explain rules, announce confirmed results and request the next round. | Server rules control timing, scoring, winners and round changes. Use prepared lines on timeout. |

### How an AI decision proceeds

1. The room creates a request with a `decisionId`, room epoch, seat control epoch, round, deadline and allowed actions. Send only the data needed for this decision.
2. The adapter connects to a local inference endpoint or cloud service. Limit concurrency, tokens, calls and wait time per room and project. Record usage, estimated cost where available and fallback rate per match.
3. Once the response passes structural validation, route it through the ordinary player command path. Leaving, changing rounds, timing out or returning a seat to a human invalidates the old request. Accept at most one action per decision, whether it comes from the model or the fallback.
4. Record the accepted action and required version information for replay. Pin the versions of host lines, question banks and assets when generating them so ongoing matches keep the same content. Tests can use recorded responses to reproduce failures.

In **real-time games**, low-latency rules or WASM control each movement step. Call a language model only for strategy changes, dialogue and hosting. **Authoring tools** should support cloud and local models. When a model cannot complete a step, identify that step and preserve the editable template and the last project that passed its checks.

## 07 How the server decides who buzzed in first

In the four-player buzzer quiz, two people and two bots share a room and see the same question. Only the server stores the answer. Even if players send packets simultaneously, just one player wins the right to answer.

| Event | Server decision | How to detect errors |
|---|---|---|
| A room starts and pins the rules | Record the server rules package content hash, protocol version and random seed. | Reproduce the old room’s result after a new release. |
| Two seats buzz in together | Process commands serially in server acceptance order. The first legal command changes state. Return an explicit rejection reason for the other command. | Replay must award the same player the right to answer at the same sequence number. |
| A player disconnects and resends | Track seats, connections and commands separately. Deduplicate by match, seat and command ID. Report an error if the same ID carries different content. | Drop an acknowledgement and retry. Check that the score changes only once. |
| A person returns while the model is thinking | Advance the seat control epoch and reject late commands from the previous controller. | Force the model to respond after the person takes over. Check that the room does not change again. |
| A spectator joins mid-match | Send only spectator-visible state. Resume updates at the sequence number immediately after the snapshot. | Inspect the raw bytes received by the client for answers or other players’ private data. Neither may appear. |
| A match ends | Derive a stable result ID from the committed final state. Deduplicate score updates with that ID. | Disconnect after persisting the score and before acknowledging it. Verify that a retry leaves the score unchanged. |

### Keep computation inside a room bounded

The gateway authenticates the player. The room checks the seat, control epoch, round and action permissions. Only one executor at a time may commit the room’s next state. Timing events, timeouts, AI actions and player commands enter one ordered input stream. Server deadlines determine when time runs out. Clients render countdowns locally to avoid broadcasting every second.

The rules module computes a proposed change from the current state and input. The host checks output size, event types and resource budgets, then commits according to the room’s recovery policy. External tasks handle slow I/O. Validate asynchronous results again when they return to the room. Give each connection its own send queue. If it falls behind, coalesce replaceable state updates first and request resynchronization if it cannot catch up. Under overload, explicitly reject critical actions or return a pending status that the client can query with the original command ID.

For replay, fix the initial room state, rules package, parameters, time, random source and accepted external results. At each step compare the canonical state hash and the messages visible to each seat. Use recorded AI decisions. Disable live inference and external reward delivery during replay.

## 08 Multi-node clusters and failure drills

The first release proposes three ways to run the same code. For local preview, Wing or the CLI starts one node with in-memory state and local replay files. This tests gameplay without external services. The cluster example tests multi-node recovery by starting three EGS nodes and PostgreSQL with Docker Compose. On one machine, the drill covers process failures only. A production deployment spreads nodes across hosts or availability zones and uses a separate highly available PostgreSQL service and a package repository that can retrieve the same version repeatedly.

1. **Placement.** Filter nodes by region, installed game version, room type and available capacity. Choose a lightly loaded node based on queue wait time, active rooms, CPU and memory. Creation requests carry an idempotency key. A database uniqueness constraint prevents retries from creating a second room.
2. **Joining.** The client uses a short-lived admission ticket to connect to any gateway. The gateway finds the room owner and forwards the request. The owner checks the project, room, identity and ticket validity, then authenticates again on reconnect. If the gateway’s cache is stale, it retries with the latest ownership record.
3. **Lease renewal.** The database records `room_id / owner / epoch / lease_until / seq / build_hash`. Use the database clock to evaluate lease validity. Nodes renew leases in batches and pause when renewal is uncertain. Stop writes early enough to allow for clock skew within a lease.
4. **Takeover.** Once a lease expires or the owner releases it, a candidate node acquires a higher epoch through a conditional update. A commit from the old node must still match the owner, epoch, valid lease and expected sequence number. Check ownership, write events and advance the sequence number in one transaction. Discard the result if any condition fails. Gateways and clients drop messages from older epochs.
5. **Recovery.** The new node loads the pinned rules package, verifies the snapshot and event sequence, then restores timers, AI tasks and unsent results. Fire each overdue timer once using a stable ID. Resume client updates from the last acknowledged sequence number. If history is insufficient, send a snapshot appropriate to each seat. Freeze the room and report the cause if the required version is unavailable or the log has gaps.
6. **Upgrades.** Assign a small share of new rooms to the new version first. Let existing rooms finish on their original version and shut down nodes after they drain. To roll back, switch the version assigned to new rooms. Retain packages still in use or within the recovery window.

### Initial deployment limits

The first release targets multiple nodes in a single region, with one owner authorized to commit state for each room. New rooms automatically use capacity from added nodes. Let running matches finish normally and reserve takeover for failures or explicit handoffs. A popular live broadcast needs separate distribution of spectator traffic. Capacity tests must record room distribution and hotspots alongside total connections.

### A complete failure drill

Start three nodes and create a room. Terminate the gateway and room node in separate tests, then restore network access to the former owner after its lease expires. Cross-check client receipts, database events, each seat’s view and scoring outcomes. During database isolation, withhold confirmation of durable operations and block new settlements. Resume result delivery on recovery. Test database primary failure separately, with synchronous durability, correct leader election and fencing of the former primary.

### Two room recovery policies

| Guarantee | Turn-based rooms | Real-time rooms |
|---|---|---|
| Success acknowledgement | Respond after the command receipt, state events and pending deliveries commit in one transaction. | Acknowledge only receipt of ordinary input. Persist final scores and irreversible events separately. |
| Restored state | Verify the snapshot and replay subsequent committed events. Preserve every action that received a success acknowledgement. | Load the latest complete snapshot, including tick, random state, timers and input watermarks. Apply subsequent irreversible records. |
| Old packets | Return the original receipt for committed commands by stable ID. Revalidate uncommitted commands in the new epoch. | Invalidate old-epoch inputs, timers, model callbacks and JavaScript callbacks. Clients correct their state using the new snapshot. |
| Storage outage | Stop acknowledging new actions and retain existing receipts. | Pause when the snapshot is too old or the lease is lost. Block settlement commits while paused. |

**Check for a finished match before recovery.** Read the durable completion marker first. For a finished match, only resume result delivery. Commit the final state, result and pending delivery task in one transaction. Form a stable business key from project, match, round, player and reward item. Exclude the room epoch from the deduplication key. The scoring service uses a unique constraint and a transaction to make updates idempotent. If an external recipient cannot honor the same key, reconcile the result before retrying.

**Handle unknown commit outcomes.** If the connection drops after a write, look up the receipt with the original command ID first. While the outcome is uncertain, the node must neither announce success nor execute the command again with a new ID. After takeover, only the authenticated originator may retrieve an old receipt.

## 09 First release scope and future work

| Scenario | Planned first release | Next technical evaluation |
|---|---|---|
| Card, board and party games | Events and timers, private seat views, matchmaking or room codes, reconnection, AI substitutes and a text-based host | More complex tournament formats, voice hosting and a separate RTC adapter |
| Small real-time competitions | Fixed time steps, input merging, state correction, snapshot recovery and one WASM acceleration example | Large-scale entity simulation, spatial partitioning and improved network prediction |
| Mount & Blade multiplayer mod | Define how to request an external dedicated server, signal readiness, issue admission tickets and report results. Provide a simulated integration. | Let the existing dedicated server run the simulation. Measure frame time and synchronization bandwidth for 10 players with 50 AI soldiers each. |
| LiveGame | A main table with one host and seven players, a separate read-only spectator view and vote events that support aggregation | Use a separate spectator gateway for broadcasts and aggregate votes across shards. Test 10,000 simultaneous arrivals and voting peaks just before the deadline. Route audio and video through a separate media service. |

### Nakama compatibility

Use call records from actual integrations to guide compatibility. The native SDK should first cover short-lived sessions, basic identity integration, room creation, invite codes, simple matchmaking, messaging, spectating, reconnection and result queries. Map persistent player IDs through a replaceable identity provider. Connect friends, guilds, wallets, complex tournaments and administration tools through external service interfaces as projects need them.

For a migration, first record the exact SDK version, actual calls, error codes, timing and legacy data samples. Prefer the EGS SDK for clients that can upgrade. For clients that must stay unchanged, verify the protocol adapter separately. Rehearse data export, validation, trial cutover and rollback. Port existing Go plugins separately or keep them running in their original environment. Publish only the versions and capabilities that pass regression tests.

## 10 Delivery and acceptance

Each milestone requires verifiable deliverables. The first three stages target developer previews. Public v1.0 requires acceptance of the cluster, AI features, integration by outside developers and the full open-source distribution.

| Stage | Deliverables | Completion criteria |
|---|---|---|
| M0 Run the rules | A protocol, Rust host, TypeScript rules process, CLI and buzzer quiz template | Replaying the same match repeatedly in two processes produces the same result. Neither player can see the other’s private information. |
| M1 Play online in Wing | Egret SDK, two player windows, spectator view, multiplayer health checks and bots | Copy a template, play online, edit a rule, reconnect, run tests and build the exported project independently from a terminal. |
| M2 Generate and reuse games | Natural-language generation, model adapters, Co-op Dribble and a WASM example | The second game uses the same interfaces. Matches can finish when the model loses connectivity. New rules pass fixed tests. |
| M3 Test node failure and takeover | Multi-node deployment, leases, logs, snapshots, deduplication of match results and a staged rollout | Verify gateway exit, room process crash, network isolation, return of the old node and release rollback. |
| M4 Enable independent publishing | Open-source repository, release packages, documentation, cluster manifests and reproducible reports | Starting with a clean environment, an outside developer independently creates, edits, deploys, upgrades, recovers and rolls back a game of their own. |

### Proposed acceptance targets

These are targets for the first prototype. Record actual configurations, versions, raw data and failure samples before committing to public metrics.

| Area | Method | Initial target |
|---|---|---|
| Developer onboarding | Invite 5 TypeScript developers who took no part in the project. Start timing with the documented environment in place. Record download time separately. | At least 4 finish a first match in two windows within 10 minutes and change one rule and pass tests within 30 minutes. |
| AI generation | Use a fixed set of 10 distinct game descriptions, one model version and a fixed budget. Allow at most 2 automated repair attempts per task. | At least 8 projects compile, run online and pass independent cases. Manually check that the rules match the intended game. |
| Turn-based correctness | Simulate 10,000 matches with fixed seeds. Inject failures before and after writes, drop responses and test concurrent commits. | The count must be 0 for each failure category, including lost acknowledged actions, duplicate rewards, disclosures to the wrong seat and commits by a former owner. |
| Takeover | Use three independent nodes, healthy PostgreSQL and working client connectivity. Randomly terminate the room node at least 100 times. | P95 time from fault injection to resumed client control is at most 10 seconds. Also report P99 and the longest observed delay. |
| Real-time recovery | Run Co-op Dribble at 20 Hz and aim for one complete snapshot per second. | Roll back at most 2 seconds under normal load. Pause at the backlog threshold and preserve consistent durable results. |
| Reuse | Review the commit diff for the second template. | Only gameplay, client, bots and tests change. The shared scheduler and gateway stay unchanged. |

### Evaluating the contribution of Rust

Compare complete Nakama/Go and EGS deployments on the same machine with the same message distribution, durability guarantees and error rate limits. To isolate the effect of the language, add a small Go control with the same scheduling and protocol. Include idle rooms, simultaneous action peaks, slow clients, reconnection storms and loss of model access. Measure cost per 1,000 active rooms, P99 action latency, CPU, memory, queue depth and database write volume. Start the next optimization round with the first metric to exceed its target.

**Evidence for the first public release** should include a portable four-player buzzer quiz project, a record of a real multiplayer playtest, a reproducible failure replay and onboarding times for a developer new to the project. Measure TypeScript execution, copying between processes and database acknowledgement overhead before estimating server costs, capacity and the development schedule.

## 11 Design references

The repository baseline is `cnedwin/Egret_rebuild` at commit `fd7c595da9c1`. These references distinguish existing capabilities from the proposed extensions.

| References | What to check |
|---|---|
| [Wing project guide](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/README.md) · [Versions and commands](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/package.json) · [Engine guide](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/README.md) | Egret Engine 7.2.2, Wing 1.0.3, templates and existing tools |
| [Gameplay genes](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/docs/GAMEPLAY-GENES.md) · [Creation orchestration](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/server/agent-orchestrator.mjs) · [Workspace](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/server/workspace-manager.mjs) | Trying rules on a copy while retaining the existing authoring workflow |
| [Preview](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/server/play-preview.mjs) · [Game health checks](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/server/game-health.mjs) · [MCP](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/server/mcp-server.mjs) · [Release tools](https://github.com/cnedwin/Egret_rebuild/blob/fd7c595da9c1174bf937f5034d2793e014cc0858/Wing/server/release-kit.mjs) | Places to extend the workflow and boundaries between private directories and public packages |
| [Nakama architecture](https://heroiclabs.com/docs/nakama/getting-started/architecture/) · [Authoritative matches](https://heroiclabs.com/docs/nakama/concepts/multiplayer/authoritative/) · [Dedicated servers](https://heroiclabs.com/docs/nakama/concepts/multiplayer/session-based/) · [Go plugins](https://heroiclabs.com/docs/nakama/server-framework/go-runtime/go-dependencies/) | Room ownership, client protocols, cluster responsibilities, external server integration and plugin dependencies |
| [Node permissions](https://nodejs.org/api/permissions.html) · [Node VM](https://nodejs.org/api/vm.html) · [Wasmtime resource configuration](https://docs.wasmtime.dev/api/wasmtime/struct.Config.html) · [Deterministic execution](https://docs.wasmtime.dev/examples-deterministic-wasm-execution.html) | Trusted scripts, isolation, resource limits and cross-node replay constraints |
| [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html) · [Synchronous replication](https://www.postgresql.org/docs/current/warm-standby.html) · [Dedicated server mod documentation](https://moddocs.bannerlord.com/multiplayer/custom_game_mode/) | Serializing ownership updates, durability guarantees and the scope of dedicated server adapters |
