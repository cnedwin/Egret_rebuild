# EGS multiplayer preview in Egret Wing

English | [简体中文](README.zh-CN.md) · [Egret Game Server](../README.md)

Use this checkout adapter to preview multiplayer games on [Wing's live stage](../../Wing/server/play-preview.mjs). The default quiz has two players, two server bots and a spectator. Each pane opens its own WebSocket and receives its own view. Switching focus keeps the other sessions connected. The adapter reuses Wing's preview server and health records. Start with `node GameServer/wing/egs-wing.mjs --project <copy> preview` or use `wing_egs_preview` in the [optional Wing MCP tools](../docs/agent-workflow.md). [Try Starspan with eight seats](#try-the-eight-seat-starspan-example-in-wing). The desktop menu stays unchanged.

## Play a project copy

From the repository root, use Node 26.7.0, pnpm 11.25.0, npm and the [EGS build prerequisites](../README.md). These examples use a POSIX shell. On Windows set `EGS_BIN` to the built `egs.exe`. Alternatively, pass `--egs <binary>` or put `egs` on `PATH`.

~~~sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
npm ci --ignore-scripts --prefix Wing
cargo build --locked --manifest-path GameServer/Cargo.toml --target-dir work/cargo-target
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
workdir="$(mktemp -d)"
adapter=GameServer/wing/egs-wing.mjs
node "$adapter" new "$workdir/quiz" --template buzzer
node "$adapter" --project "$workdir/quiz" preview --check --record-dir "$workdir/records"
~~~

Open the returned `url` locally within two minutes and click **Open preview**. Wait until both player panes are connected. The first player starts the game. Press Space or **抢答** to buzz, then choose A–D. The first player to reach the target wins. For the second example use `--template dribble` with a fresh destination. Hold the arrows or WASD to steer the ball to the gold flag. Both players' inputs count.

**Keep the launch page private.** The CLI and MCP return a one-use local link without tickets. Clicking the button opens the stage with short-lived invitations. Each page clears its fragment. Restart the preview for another link. Keep startup JSON, raw recordings and private paths out of public reports. Stop the local services with Ctrl+C. A launcher can pass `--stdio` and close stdin to stop them. The adapter uses the in-memory host with fresh tickets. Deployment secrets and database settings stay outside the preview.

## Check model settings before creating a project

Use the trusted EGS binary configured above. Both commands read local settings without opening a project or contacting a model provider.

~~~sh
node "$adapter" capabilities
node "$adapter" capabilities --template quest
~~~

In a configured Wing stdio session, call `wing_egs_capabilities` with `{}` or `{"template":"quest"}`. The existing `EGS_BIN` and private `EGS_WORKSPACE` are required for registration. The workspace can be empty. The only optional argument is `template` (`buzzer`, `dribble`, `firefly` or `quest`). Omit it to see both roles without a template filter.

- `modelHttp` reports whether the binary includes the model HTTP client. For each of `author` and `bot`, check `supported` for template support, `configured` for the presence of endpoint and model variables, and `status` and `next` for the local result and suggested action. `featureMissing`, `unconfigured` and `invalid` distinguish build, setup and validation issues. `ready` leaves service availability unverified.
- For Quest, `author` applies to `--brief`, which requires online authoring. For the other templates it applies to selection by `--description`. The `description` field tells you whether a later description stays local (`offline`), goes to the configured author (`online`) or cannot run (`blocked`). Use `--template` or a local Quest `--design` to keep creation offline.
- Only the native buzzer host supports a model player. **Wing previews and play checks receive no model settings.** They use rule bots even when `bot.status` is `ready`.

Wing accepts no probe option. Only an explicit [native CLI probe](../docs/compute-and-models.md) can send a fixed, potentially billable request and report `available` or `unavailable`. Keep credentials in the trusted process environment. Wing filters the report to versioned fields and known codes. For `EGS_CAPABILITIES_UNAVAILABLE`, check the executable and whether it supports this command. `EGS_CAPABILITIES_INVALID` means the response did not match the expected report. Existing commands do not depend on this check.

## Preview a 12-player quiz or a team match

Stop the first preview with Ctrl+C. Reuse the shell variables above to create two separate copies.

~~~sh
node GameServer/wing/egs-wing.mjs new "$workdir/party" --template buzzer --players 12 --min-players 10
node GameServer/wing/egs-wing.mjs new "$workdir/teams" --template buzzer --players 10 --teams 2
node "$adapter" --project "$workdir/party" preview --check
~~~

- `--players` opens 2–16 playable seats on the buzzer template. Without this option, the quiz keeps two players and two server bots. Dribble and Firefly Relay keep their two-player rules.
- `--min-players` sets the start threshold from 2 to the seat count. The default requires every seat. In the first copy, player 1 can start with 10 players connected. The host assigns bots to vacant seats at the start.
- `--teams 2` requires an even seat count of at least four. Odd seats join team A and even seats join team B. The first team whose combined score reaches the target wins. Personal scores remain visible and each player's answer stays private. The default is individual play (`--teams 0`).

Wing opens player 1, player 2 and the spectator first. By default, clients without a UI join the remaining seats so you can start immediately. Start as player 1, select player 12 under **其他玩家视角**, buzz, then switch away and back to answer. Each seat opens a pane only on first selection and stays connected while hidden. Use **1、2 号和观众** to return to the initial panes. To try the team match, stop the preview and run `node "$adapter" --project "$workdir/teams" preview --check`.

For Wing MCP, pass `playerCount`, `minPlayers` and `teamCount` directly to `wing_egs_create`, for example `{"projectId":"party","template":"buzzer","playerCount":12,"minPlayers":10}`. To change the room, pass `{"projectId":"party","patch":{"playerCount":10,"minPlayers":10,"teamCount":2}}` to `wing_egs_plan`. Use the same flat fields in `patch` for `wing_egs_fork` and supply the returned `sourceId` and a fresh `newProjectId`.

## Read a local fleet snapshot

This optional diagnostic requires an operator-managed EGS fleet service on the same computer. Set `EGS_FLEET_PORT` to its listening port and supply `EGS_ADMIN_KEY` privately to the trusted CLI or Wing stdio process. Use a separate key of 32–4096 printable ASCII characters without spaces. Keep the key out of projects, command arguments, prompts and checked-in MCP settings. Only configure a local port that the operator controls. For a normal preview leave these variables unset.

~~~sh
node GameServer/wing/egs-wing.mjs capacity --json
~~~

In an existing [stdio session](../docs/agent-workflow.md) with these variables, request `wing_egs_inspect` with `{"projectId":"quiz","includeCapacity":true}`. The normal inspection skips this request. Wing contacts only the configured loopback fleet endpoint, never follows redirects and accepts no key, address or port from the tool call. The command returns a version 1 report. The inspection puts it under `capacity` and rejects a different game. Compare the fleet's `buildHash` with your intended deployment separately.

Read `activeRooms` and `connections` alongside pending reservations (`reservedRooms`). Reservations already consume capacity. Use `availableRooms`, `availableConnections` and `estimatedRooms` to estimate how many more rooms of the configured size can start. Check each node's `ready` and `draining` flags, queues, `rejected` and `ruleFailures` before acting. Earlier reports may omit these fields. Treat a missing value as unknown. Verify sustained throughput with a separate load test.

Before assigning a fresh ID, also check `routeCapacity.remaining` for the fleet and `layoutCapacity.remaining` on the target node. A full in-memory layout table returns HTTP 429 for new IDs even when the room estimate is positive. Legacy and PostgreSQL layouts have no such quota. Missing data from older hosts is unknown.

Compare `recommendedNodes` with the target `desiredNodes` and ceiling `maxNodes`. A fleet started with `egs fleet --auto` reports `auto: true` and may resize after a delay. For example, an idle two-node fleet can recommend one node while both still run. Wing only reads the snapshot and leaves the health score unchanged.

| `reason` | What to check |
| --- | --- |
| `capacity` or `workers` | The fleet recommends more nodes. Check room and connection headroom or rule worker pressure. |
| `spare` or `steady` | The fleet recommends fewer nodes or keeping the target. |
| `limit` | Demand has reached the configured ceiling. Review the limit and host resources. |
| `unavailable` or `draining` | Check unready nodes and ongoing room drain before changing the target. |

If Wing reports `EGS_CAPACITY_UNCONFIGURED`, check the trusted process environment. For `EGS_CAPACITY_UNAVAILABLE`, verify the service, port, authentication and running nodes. For `EGS_CAPACITY_INVALID`, check the fleet response version and game. A single gateway's report lacks the fleet summary.

## Edit, compare and export

1. Play a wrong answer once and stop the preview. The host writes a private `.egs` file under the specified recording directory.
2. In the copy's `game.json`, change `config.lockOnWrong` from `false` to `true`. Players who answer incorrectly must now wait for the next question. Restart the preview after changes.
3. Run `node "$adapter" --project "$workdir/quiz" compare <recording.egs>` with the actual file. A divergence exits nonzero and identifies the first changed view or ruling by sequence. Ordinary replay checks the original rule identity and full state. Comparison applies the recorded inputs to the current rules.
4. Run the checks and export to new directories. The last two commands use the EGS binary directly, independently of Wing.

~~~sh
node "$adapter" --project "$workdir/quiz" check --record "$workdir/simulation.egs"
node "$adapter" --project "$workdir/quiz" build --output "$workdir/deploy"
"$EGS_BIN" --project "$workdir/quiz" build --output "$workdir/independent"
"$EGS_BIN" --project "$workdir/independent" replay "$workdir/simulation.egs"
~~~

`new` also accepts `--description <text>` in place of `--template`. This selects a supported template and settings. Build with `--features model-http` and configure `EGS_AUTHOR_URL`, `EGS_AUTHOR_MODEL` and, when needed, `EGS_AUTHOR_KEY` only to use the optional authoring service. With this configuration the description is sent to that service. Keep credentials out of prompts.

`check` and `preview --check` run a simulation, replay it, inspect the deployment's public files and connect every playable seat and a spectator to the new deployment, including a reconnect. The `sessions` summary verifies a fresh connection to the same match. The check rejects known private field names even in nested projections and verifies that the spectator has no actions. Copies retain the result in `.wing/health.json`. The checkout template stays unchanged. The public check compares exact paths and SHA-256 values for eight browser files and scans for source maps, ticket formats and selected private rule markers. Review custom data and game-specific leakage separately. Serve the game through EGS. Keep the full deployment, its rules and manifest private.

## Try the eight-seat Starspan example in Wing

Stop the previous preview. Run these commands from the repository root with the variables above. The [installer](../examples/tiles/install.mjs) reads a fresh eight-seat Quest copy and writes a separate project. Keep the original template and the installed rules separate.

~~~sh
node "$adapter" new "$workdir/seed" --template quest --players 8 --min-players 8
node GameServer/examples/tiles/install.mjs "$workdir/seed" "$workdir/tiles"
node "$adapter" --project "$workdir/tiles" preview --check --no-hold
~~~

1. Click **打开联机舞台 · Open preview**. The initial panes show p1, p2 and a read-only spectator. With `--no-hold`, p3–p8 show **未代持** (open). The stage shows six missing local seats. Start as p1 to see the server reject the attempt with `NEED_PLAYERS`. The spectator does not count.
2. Select p8 under **其他玩家视角**. Its label changes to **已切换至舞台** (opened on stage). Return to **1、2 号和观众**. Hidden panes stay connected. Open p3–p7 in turn, wait for each to connect, then return to p1 to start. The stage counts local panes and holders. Only the server knows which players are connected.
3. Stop with Ctrl+C. Repeat without `--no-hold` to let local clients hold p3–p8 by default (**本地代持**). Opening a seat replaces its holder. The separate `--check` session always connects all seats and closes before the preview opens.

For Wing MCP, put the trusted copy under `EGS_WORKSPACE` and register its directory name in `EGS_PROJECTS` at startup. Use `wing_egs_inspect` and `wing_egs_check`, then call `wing_egs_preview` with `{"projectId":"tiles","holdSeats":false}`. Omit the boolean for default holding. Open `launchUrl` locally and stop with `wing_egs_stop` using the returned `sessionId`. The preview tool cannot choose a player or send a game command. Only run projects you trust locally. Keep external rules out of shared hosts.

In this copy, `inspect.turnActionV1` declares `place` in place of `choose`. Wing checks both identifiers and the integer range against the v1 restrictions and `publicContract.actions`. It sends one legal move from the current seat's `view.choices`, for example `{"type":"place","payload":{"cell":0}}` if cell 0 is offered. Only the active seat, including a bot-controlled seat, receives choices. The host determines identity, turn and permissions. The 16 moves give each player two turns. Standard Quest keeps `choose`.

## Create a turn-based Quest

Stop the previous preview. Use the built-in quest or supply a scene graph as JSON. Quest supports 2–16 players, defaults to two and uses individual scores (`teamCount: 0`).

~~~sh
node "$adapter" new "$workdir/quest" --template quest --players 5 --min-players 2
design='{"title":"Island","targetScore":7,"turnLimit":12,"energy":2,"palette":"ocean","strategy":"greedy","scenes":[{"name":"Port","moves":[{"label":"Sail","energy":-1,"points":2,"next":0},{"label":"Rest","energy":1,"points":1,"next":0}]}]}'
node "$adapter" new "$workdir/island" --design "$design" --players 3
node "$adapter" --project "$workdir/island" preview --check
~~~

Start as player 1. Choose a move for each player in turn, switching to player 3 in the seat menu. Only the current player receives legal moves. When `view.actions` includes `choose`, use `room.sendCommand('choose', { choice: option.choice })` with an entry from `view.choices`. Its `label`, `points` and `energy` describe the move. Unavailable moves leave gaps in the original indices. Each player sees their own energy. Spectators receive `energy: null` and no choices.

Select at most one of `--template`, `--description`, `--design` and `--brief`. The local design limit is 4096 UTF-8 bytes. Each of 1–8 uniquely named scenes must be reachable from scene zero via `next`. Give each scene 2–4 distinct moves, including one with a nonnegative energy change. To generate a quest with the configured authoring service, use `--brief 'Design a coastal mail route'` instead. This requires the model configuration above and sends the brief (up to 2048 UTF-8 bytes) to the service. Keep credentials out of all inputs.

### Check how many turns each seat gets

`--template quest` creates an official Quest with `config.fullRounds: true` and leaves `turnLimit` unset. The five-seat example above allows 15 moves even when only two players are needed to start. EGS counts all playable seats, including bots, and excludes spectators. Reconnecting leaves the budget unchanged. Reaching the target score can still end the match early.

In Wing MCP, pass `template: "quest"`, a `design` object or a `brief` to `wing_egs_create`. See `tools/list` for the schema. In `--design` or MCP `design`, both `fullRounds` and `turnLimit` are optional. Neither accepts `null`. The CLI's `new` command and MCP's `wing_egs_create`, `wing_egs_inspect` and `wing_egs_plan` return a top-level `turnBudget`. For the five-seat example it is `{"mode":"automatic","turnLimit":15,"perSeat":[3,3,3,3,3]}`. The array lists opportunities in seat order from p1 if play reaches the limit.

| Mode | How EGS sets the total |
| --- | --- |
| `automatic` | With full rounds and no total, EGS uses the smallest multiple of the seat count that is at least 12. |
| `explicit` | With full rounds, supply a total of 2–128 moves divisible by the seat count. EGS leaves invalid totals unchanged. |
| `fixed` | Set `fullRounds: false` for a fixed total of 2–128 moves (default 12). Some seats may get zero moves. |
| `legacy` | An existing project without `config.fullRounds` keeps its original settings. Inspection leaves the file unchanged. |

Wing MCP can suggest the nearest legal total only after the request passes schema validation and EGS knows the seat count. A patch containing only `{"turnLimit":129}` exceeds the MCP maximum of 128 and returns `EGS_INVALID_ARGUMENT` before Wing reads the room layout. With 12 seats and full rounds, MCP accepts 128 for validation and EGS suggests 120. The CLI can also suggest 120 for a 12-seat design requesting 129.

To try eight moves across three seats, pass `{"fullRounds":false,"turnLimit":8,"targetScore":5}` as the `patch` to `wing_egs_plan`. Expect `perSeat: [3,3,2]`. The target score can range from 1 to 100. Use the same patch and the returned `sourceId` with `wing_egs_fork`.

Run `wing_egs_check` on the copy. Like `check` and `preview --check`, it reads the budget from `egs inspect` on the deployment. It checks the live seat count and compares `view.turnLimit` across all player and spectator views, including after a player reconnects. For a legacy project with no explicit `turnLimit`, the first player's view supplies the reference total. If the custom rule uses a different default from the inspection estimate, the health report omits `turnBudget`.

Use the returned `recordingId` for `wing_egs_compare` and a fresh `outputId` for `wing_egs_export`. Keep recordings and design files private.

## Play Firefly Relay

After stopping the quiz, reuse the shell variables above. Create a separate project for each experiment.

~~~sh
node "$adapter" new "$workdir/relay" --template firefly
node "$adapter" --project "$workdir/relay" preview --check
~~~

Wait for both players, then start as player 1. Take turns tapping a count or pressing a number key in the active pane. In the default game, try 2, 3, 2. Player 1 lights the seventh firefly and wins. The spectator follows the board without input controls. A bot can take over a disconnected seat. Rejoining restores the current turn and legal choices.

| Setting | Default | Rule |
| --- | --- | --- |
| `length` | `7` | Use 5–48 fireflies. |
| `maxStep` | `3` | Set the limit to 2–4 per turn. Light at least one, up to the remaining count. |
| `noRepeat` | `false` | When enabled, the count must differ from the previous move unless only one firefly remains. |
| `misere` | `false` | When enabled, the player lighting the last firefly loses. |

### Create a variant from a description

With no authoring service configured, the following example uses local presets. It selects the violet scene and a bot that looks for a winning move. A configured authoring service receives the description. Keep credentials out of it.

~~~sh
node "$adapter" new "$workdir/violet" --description 'Firefly, 11 lights, 4 per turn, no repeats. Violet theme. Winning bot.'
node --test "$workdir/violet/rules/tests/generated.test.mjs"
node "$adapter" --project "$workdir/violet" check
~~~

Both `new` and `wing_egs_create` report `game`, `check` and, for this template, `design` and `writes`. The palette is `lagoon` or `violet`. The fallback strategy is `highest`, `lowest` or `winning`. The five entries in `writes` identify the customized parts of the copy, including its generated test.

- `game.json` and `rules/firefly.ts` set the game parameters and rule defaults.
- `rules/agents/firefly.ts` selects the bot strategy, and `play/board.mjs` selects the Egret scene palette.
- `rules/tests/generated.test.mjs` checks that the defaults, bot and scene agree with the requested design.

### Change rules through Wing MCP

In a separate [Wing MCP workspace](../docs/agent-workflow.md), call `wing_egs_create` with `{"projectId":"relay","template":"firefly"}`. For a custom design, replace `template` with `description`. Use `wing_egs_inspect` to see the project contract. The following `tools/call` parameters simulate a change without editing the original.

~~~json
{
  "name": "wing_egs_plan",
  "arguments": {
    "projectId": "relay",
    "patch": { "length": 5, "maxStep": 4, "noRepeat": true, "misere": true }
  }
}
~~~

Pass the same arguments plus the returned `sourceId` and a fresh `newProjectId` such as `reverse-relay` to `wing_egs_fork`. Only the four settings in the table can be patched for this game. Choose the palette and bot strategy when creating a project. Run `wing_egs_check` and `wing_egs_preview` on the new project. After opening the launch page, try 1, 2, 1, 1. Player 2 may repeat 1 to finish and loses under the reverse rule. Stop the preview with `wing_egs_stop` using its `sessionId`. Use the returned `recordingId` and the new project ID with `wing_egs_compare` to verify the recorded match.

## Authorize one seat after login

Use `dev` and the Wing preview for local play with fixed one-hour tickets. Neither provides renewable sessions. For signed-in players run `serve` behind a trusted TLS endpoint. Serve the browser game and its HTTPS and WSS routes on the same host and port. Preserve the public Host header on WebSocket upgrades. EGS checks the browser Origin against it.

| Caller | Request | Result |
| --- | --- | --- |
| Trusted application backend | After authenticating the player, choose the room and permitted seat. Send `POST /v1/grants` with `Authorization: Bearer <EGS_ADMIN_KEY>` and only `{"roomId":"quiz_1","seat":"p1"}` as JSON. | The response contains `{roomId, game, seat, grant, expiresAt}`. The grant is valid for one hour for this game, room and seat. Return only this player's data over the authenticated channel. |
| Browser or native client | Before opening each socket, send `POST /v1/session` over HTTPS with `Authorization: Bearer <grant>`, no body and no query string. | Check `{roomId, game, seat, ticket, expiresAt}` against the authorized session. Each request issues a fresh ticket valid for at most 120 seconds, capped by the grant expiry. |
| Client SDK | Open `/v1/socket` over WSS and send only the ticket as the credential in the join frame. | EGS verifies the ticket on admission and sends the seat's view. No periodic exchange is necessary while connected. |

Use one Authorization header per request. Both endpoints return `Cache-Control: no-store`. Expiry times are Unix seconds on the server clock. Room IDs contain 1–64 ASCII letters, digits, underscores or hyphens. Allowed seats are `p1` through `pN` for the configured player count N, plus `spectator`. The default is `p1`, `p2` and `spectator`. The application owns account login and seat assignment. Use trusted service configuration for both URLs. Keep grants in memory and out of URLs and logs. The separate admin endpoint `POST /v1/rooms` returns all room invitations. Keep that response on the backend. A grant needs no prior call to that endpoint.

## Use the SDK without Wing

The [module](../client/index.mjs) and [declarations](../client/index.d.mts) are local project files. In the checkout, Node and bundlers use the public `@egret/engine` entry. For browsers, EGS serves the bundled Egret module as `/client/engine.mjs`. The following example sits next to `client/`. Pass an Egret scope, the login result from the application backend and a synchronous drawing function. Replace the example host with your trusted host.

~~~js
import { createGameClient, createGameTicketProvider, RoomEvent } from './client/index.mjs';

export async function attachGame(scope, login, draw) {
  const { roomId, game, seat, grant } = login;
  const getTicket = createGameTicketProvider({
    url: 'https://game.example.invalid/v1/session', roomId, game, seat, grant
  });
  const client = scope.use(createGameClient({ url: 'wss://game.example.invalid/v1/socket' }));
  const room = await client.joinRoom({ roomId, game, getTicket });
  const off = room.on(RoomEvent.CHANGE, event => {
    draw(event.payload.view);
  });
  draw(room.snapshot.view);
  return { room, off };
}
~~~

The browser provider omits cookies and referrers and refuses redirects. It checks the game's name, room and seat in each response. A custom `getTicket(signal)` must return a promise for a ticket string and respect cancellation. For local preview use the loopback `ws:` URL ending in `/v1/socket` and call `client.joinRoom({ roomId, game, ticket })` with one invitation. Pick exactly one of `ticket` and `getTicket`. The same choice applies to [Egret scenes and RSDK](../docs/agent-workflow.md).

`joinRoom` resolves after the first immutable snapshot. Read it once and subscribe to subsequent changes. `off()` removes just this listener and is safe to repeat. `GameRoom` extends Egret's `EventDispatcher`. The descriptors `RoomEvent.CHANGE`, `STATE_CHANGE`, `RECEIPT` and `ERROR` carry a snapshot, state string, receipt and `EgretError` respectively. Listeners are synchronous and support `priority`, `once` and `signal`. Disposing the scope disposes the client and its rooms. A standalone caller must call `client.dispose()`.

Use `room.snapshot.view.actions` to enable controls. Send `room.sendCommand('start')`, `room.sendCommand('buzz')`, `room.sendCommand('answer', { choice: 0 })` or `room.sendCommand('move', { x: 1, y: 0 })` when allowed. Quiz choices are zero-based. Movement components are −1, 0 or 1. Send zero on both axes when releasing input. For Firefly Relay, send `room.sendCommand('light', { count: 2 })` only when `actions` includes `light` and `view.choices` includes 2. The `turn` field identifies the active seat and `lit` counts the lights. Spectators are read-only.

## Pause, recover and retry

- **Background.** Call `room.pause()` to enter `paused`, close the socket, cancel ticket requests and stop automatic retries. Pending commands reject with `ROOM_PAUSED` and their `commandId`. This pauses the client only. The match can advance.
- **Foreground.** Wait for `await room.resume()` before enabling input. It resolves on a valid view for the same match and seat. Concurrent calls share the attempt. An older epoch or a lower sequence in the same epoch fails recovery with `ROOM_STALE_SNAPSHOT`. A new epoch can restore an earlier sequence. Use `room.disconnect()` and `room.reconnect()` for manual disconnection. Calling `reconnect()` while paused rejects with `ROOM_PAUSED`.
- **Network loss.** Socket loss, `ROOM_UNAVAILABLE`, failed requests and exchange statuses 408, 429 or 5xx trigger exponential backoff from 200 ms up to 2 seconds. Each join or recovery has one overall `reconnectTimeoutMs` budget, 10 seconds by default, including ticket exchange. Each attempt calls `getTicket` again or reuses the fixed invitation. On `ROOM_CONNECT_TIMEOUT`, offer a manual retry.
- **Access denied.** An expired grant, a 401 or 403 response or invalid session data stops retries with `INVALID_TICKET`. Check the configuration and obtain a fresh grant from the authenticated backend before joining again. On `SESSION_REPLACED`, another connection took this seat. Ask the player whether to reclaim it.
- **Missing receipt.** Each command waits up to `commandTimeoutMs` (5 seconds by default). A timeout or interruption can leave its outcome unknown. Keep the error's `commandId`. Once the same room is ready, call `room.retryCommand(commandId)` only if that intent still applies. It resends the original bytes. The client keeps at most 32 unconfirmed commands until resolved, evicted or disposed. It never resends them automatically. A receipt with `accepted: false` is a final rejection of that command.

## Protocol v1

| Direction | Fields and behavior |
| --- | --- |
| Join | The first text frame contains `version: 1`, `type: 'join'`, `roomId`, `game` and `ticket`. The host assigns the seat. |
| View | `type: 'view'` supplies `roomId`, `matchId`, `game`, `seat`, `epoch`, `seq`, `serverNowMs`, `connectionId` and the permitted `view`. Each authenticated socket gets a fresh command ID prefix. It grants no seat access. The countdown uses the current server time at delivery, including after a reconnect. Older epochs and stale frames are discarded. |
| Command | The SDK adds `roomId`, `matchId`, `commandId`, `epoch` and `turnOrTick` to the action `type` and `payload`. A caller-supplied command ID uses 1–64 ASCII letters, digits, underscores or hyphens. Use one ID per intent. |
| Result | `type: 'receipt'` carries `commandId`, `accepted`, `seq`, `epoch` and an error code on rejection. A connection error uses `type: 'error'` and `error`. |

All frames carry `version: 1`. Counters `seq`, `epoch` and `turnOrTick` are decimal strings. The client caps outbound JSON at 16 KiB of UTF-8 and incoming JSON at 64 KiB.

## Verify

After building the SDK and EGS as above, set `EGS_BROWSER` to a local Chromium-based browser executable before running the tests to include the MCP browser checks. Set `EGS_EVIDENCE` to an existing private directory to retain screenshots. Browser tests launch headless instances and close their sessions on exit.

~~~sh
node --test GameServer/tests/session.test.mjs GameServer/client/tests/*.test.mjs GameServer/play/tests/*.test.mjs GameServer/wing/tests/*.test.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --target es2023 --module nodenext --moduleResolution nodenext --lib ES2023 GameServer/client/tests/public-api.mts
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --target es2023 --module nodenext --moduleResolution nodenext --lib ES2023,DOM GameServer/client/tests/browser-types.mts GameServer/client/tests/scene-api.mts GameServer/client/tests/native-api.mts
node --test --test-concurrency=1 GameServer/tests/browser.mjs GameServer/wing/tests/browser.mjs GameServer/client/tests/scene-browser.mjs
~~~

To check the Wing changes separately, run the adapter tests, the two ordinary Quest browser cases, then the Starspan browser case that rebuilds a standalone deployment.

~~~sh
node --test --test-concurrency=1 --test-name-pattern 'v1 identifiers|external eight-seat|Wing CLI --no-hold|leave extra seats|headless seats|without holders' GameServer/wing/tests/check.test.mjs GameServer/wing/tests/cli.test.mjs GameServer/wing/tests/mcp.test.mjs GameServer/wing/tests/multi-stage.test.mjs
node --test --test-name-pattern 'Wing shows eight Quest' GameServer/wing/tests/browser.mjs
node --test --test-name-pattern 'eight-seat placement game' GameServer/wing/tests/browser.mjs
~~~

The Node suites cover transport, controls, copy isolation, replay divergence, public file rejection and real loopback services. The browser suites exercise all four templates on local services, including the three Egret canvases, reconnection and focus switching. The 12-player quiz checks switching away from player 12 during a buzz, returning to answer and keeping the choice private from the spectator. The three-player quest verifies that a move keeps its original index when an earlier choice is unavailable. The Firefly Relay checks use keyboard and touch input in Chromium and replay a reverse game from a Wing MCP preview. These checks do not measure device performance or certify a production deployment.
