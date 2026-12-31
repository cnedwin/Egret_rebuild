# Change a game with an agent

English | [简体中文](agent-workflow.zh-CN.md) · [First match](../README.md) · [SDK and protocol](../wing/README.md)

## From a request to a tested copy

Build the default server and set `EGS_BIN` as in the first match. The following example changes a seven-point quiz to three points and locks a player out of the current question after a wrong answer. Run it in a fresh shell. Offline descriptions select supported templates and settings. No model, database or Wing process is required.

~~~sh
lab="$(mktemp -d)"
"$EGS_BIN" new "$lab/quiz" --description "Buzzer quiz, 7 points"
cd "$lab/quiz"
"$EGS_BIN" inspect
patch='{"targetScore":3,"lockOnWrong":true}'
"$EGS_BIN" plan --patch "$patch" > "$lab/plan.json"
id="$(node -p "require(process.argv[1]).sourceId" "$lab/plan.json")"
"$EGS_BIN" fork --patch "$patch" --source-id "$id" --output "$lab/short"
"$EGS_BIN" --project "$lab/short" test --games 2
~~~

- Each editable copy includes [project instructions](../authoring/AGENTS.md) under both `AGENTS.md` and `CLAUDE.md`. Deployment packages exclude them. Run the command arrays from `inspect` in the project directory. Read `publicContract` for legal actions and `egret` for client methods.
- Read `egret.services` to discover the optional [player services](player-services.md). Use the declared client methods, keep `serverOnly` on a trusted backend and check the lobby configuration before testing.
- `plan` accepts the parameters of the active quiz or Firefly Relay template exposed by `inspect`. Check `diff`, `check` and `warnings` before writing. `BOT_ANSWER_WINDOW_TOO_SHORT` means the normal 100 ms clock leaves too few steps to buzz and answer. Increase the question duration or reduce the delay. Dribble and extended manifests keep manual editing.
- `fork` rechecks the game, seed, settings and rules against `sourceId`, reruns the checks and writes only to a fresh directory. A stale ID requires a new plan. Client assets are outside this identity. Preserve custom files separately. The copy includes only the template files and fresh instructions.

## Generate Firefly Relay

~~~sh
"$EGS_BIN" new "$lab/relay" --description "Firefly, 11 lights, 4 per turn, no repeats. Violet theme. Winning bot."
cd "$lab/relay"
"$EGS_BIN" inspect
"$EGS_BIN" plan --patch '{"misere":true}'
node --test rules/tests/*.test.mjs
"$EGS_BIN" dev --port 0
~~~

With two players connected, p1 starts. Press a number or tap an available count to light that many fireflies. Turns alternate. With `noRepeat` enabled, the last count cannot be repeated unless only one light remains. By default the player who lights the last firefly wins. The plan above previews the reverse rule without applying it. Use `fork` to try it in another directory.

Review the returned `writes` list. The generated client palette, TypeScript defaults, bot preference and tests are editable. Keep all four keys in `game.json` when planning a change. A fork preserves the generated defaults test and changes the selected settings. For a new variant, start from the original template. See [generation and validation](compute-and-models.md).

## Connect Wing over stdio

After [setting up Wing](../wing/README.md), register the following local MCP process in the agent's settings. Adapt the surrounding configuration to the client. Replace example paths with absolute, physical paths to the checkout, binary and an existing private workspace. Use a trusted checkout and projects only. Wing loads the ten tools only for a configured stdio session. Before creating a project, call `wing_egs_capabilities` with the intended template to check local settings without contacting a model. The editor's HTTP tools remain unchanged.

~~~json
{
  "command": "node",
  "args": ["/repo/Wing/bin/egret-wing-mcp.mjs"],
  "env": {
    "EGS_BIN": "/repo/work/cargo-target/debug/egs",
    "EGS_WORKSPACE": "/private/egs-projects"
  }
}
~~~

Use lowercase project IDs starting with a letter and containing up to 48 letters, digits or hyphens. Set `EGS_PROJECTS` to comma-separated IDs to reopen selected projects after a restart. Each tool returns an `ok` flag. On `EGS_SOURCE_CHANGED`, read the project again. `EGS_PLAN_UNCHANGED` means no edit is needed. For `EGS_INVALID_BOT_DELAY`, choose a delay shorter than the question. For `EGS_RULE_ASSERTION_FAILED`, run the local rule tests before retrying.

| Task | Tools and arguments |
| --- | --- |
| Start a quiz | Call `wing_egs_create` with `{"projectId":"quiz","template":"buzzer"}`, then `wing_egs_inspect` with the project ID. A configured [author model](compute-and-models.md) receives descriptions when used in place of the template. |
| Test a change | Call `wing_egs_plan` with `projectId` and `patch`. Pass both with the returned `sourceId` and a fresh `newProjectId` to `wing_egs_fork`. |
| Verify unattended | Call `wing_egs_check` on the original. Pass its `recordingId` and the new project ID to `wing_egs_compare` in the same session to find the first divergence. Check the new project too. |
| Play together | Call `wing_egs_preview` with a project ID. Open `launchUrl` locally and click within two minutes. Stop with `wing_egs_stop` and the returned `sessionId` even after a failed test. One preview runs for up to 15 minutes. A joined match provides a recording on stop. |
| Build | Call `wing_egs_export` with `projectId` and a fresh `outputId`. Keep the result local and share only approved public files. |

Keep launch links, private recordings in `.egs-records-*` and credentials out of chat and source control. The tool returns a local activation page so the agent does not need seat invitations.

## Choose how a player joins

- **Local preview.** Use `dev` or Wing and pass one matching `ticket` to the scene. These links are for loopback testing. The development server rejects grant and session requests.
- **Signed-in player.** Use `serve` behind a trusted HTTPS/WSS endpoint. The application authenticates the player. Its backend decides the room and seat, then calls `POST /v1/grants` privately. Pass only that player's grant and room metadata to the client in memory. The client exchanges the grant at `POST /v1/session` before each socket attempt. The [SDK guide](../wing/README.md) gives the exact request and response fields.

Keep `EGS_SECRET` on the server and `EGS_ADMIN_KEY` within the trusted services. Never give the agent a live credential or the full set of invitations from `/v1/rooms`. Keep grants and tickets out of prompts, logs, screenshots, project files and packages. For unattended checks, use the local tests below. They create their own credentials.

## Join from Egret 7

In a client module next to `client/`, pass an Egret Play game or another scene with a scope, the login result for this quiz and a synchronous drawing function. Replace the example host with the trusted host serving the game. Keep endpoint selection independent of player input.

~~~js
import { createGameTicketProvider } from './client/index.mjs';
import { joinGameRoom } from './client/scene.mjs';

export function joinQuiz(scene, login, updateScoreboard) {
  const { roomId, seat, grant } = login;
  const game = 'buzzer';
  const getTicket = createGameTicketProvider({
    url: 'https://game.example.invalid/v1/session', roomId, game, seat, grant
  });
  return joinGameRoom(scene, {
    url: 'wss://game.example.invalid/v1/socket', roomId, game, getTicket,
    draw(view) { updateScoreboard(view); }
  });
}
~~~

`await joinQuiz(scene, login, updateScoreboard)` returns the room after the first draw. Returning `false` from `draw` skips invalidation. Disposing the scope also cancels a pending join. For local preview, skip provider creation, use the loopback socket URL and pass the invitation's `ticket` instead of `getTicket`. Supplying both fails with `INVALID_JOIN`.

## Use the RSDK network

For a standalone Android or iOS kit, create a fresh game project with a `client/` directory beside `project.json`. Copy the contents of either 0.8.5 client package (`@egret/egs-client` or `@cnedwin/egret-egs-client`), including the licenses, into that directory. If unpacking an archive directly, take the files inside `package/` so the entry is `client/index.mjs`. Keep the package’s `engine.mjs` so the kit resolves a single engine. Do not overwrite it with the Studio module from the browser preview.

When copying the quiz from the repository, change `../client/` to `./client/` in the game’s root `game.mjs`. Android checks that bundle inputs belong to the project or the kit. The RSDK 1.4.0 iOS exporter treats `@egret/egs-client` as an unknown workspace export. The relative imports below work with both kits.

The [native quiz](../native/game.mjs) adapts its score bars to the player count and shows team totals in team mode. The four answer regions stay in place. Complete application login before scene startup. The embedding application supplies the synchronous `globalThis.takeGameLogin()` hook, which returns `{roomId, grant, seat}` from memory. Supply the seat authorized by the grant, such as `p10`. Omitting `seat` keeps the original `p1` default. Package network support and replace both example origins in the code and the [version 2 network profile](../native/network-profile.json). The provider must support HTTPS POST with an authorization header and WSS with redirects rejected.

The optional [cloud save path](../examples/lobby/README.md#cloud-saves) also accepts `{roomId, credential}` from the same hook. The native quiz uses `createNativeGameCloud` with the packaged network to authenticate, restore the `theme` from slot 0, request the player's current room grant and sign out before joining with the seat in that grant. The theme `星光🌌` changes the first frame's background. No score is restored from player data. The application controls trusted credential storage. The packaging test uses controlled mailboxes, without a physical device.

The following excerpt assumes an Egret `scope` and RSDK `services`. Use the full sample for startup cancellation and cleanup.

~~~js
import { createPlayerNetwork } from '@egret/native-player-network';
import { createNativeGameTicketProvider, createNativeGameTransport } from './client/native.mjs';
import { createGameClient } from './client/index.mjs';

const { roomId, grant, seat = 'p1' } = globalThis.takeGameLogin();
const network = createPlayerNetwork(services.host);
const game = 'buzzer';
const getTicket = createNativeGameTicketProvider(network, {
  url: 'https://game.example.invalid/v1/session', roomId, grant, game, seat
});
const transport = await createNativeGameTransport(network, 'wss://game.example.invalid/v1/socket');
const client = scope.use(createGameClient(transport));
const room = await client.joinRoom({ roomId, game, getTicket });
~~~

The adapters use the [RSDK player network](../../knowledge-base/en/docs/native-network-production.md) for HTTPS and WSS without browser `fetch`, `WebSocket` or `TextDecoder`. They prefer `receiveText()` to avoid a second byte array and fall back to `receive()` on older channels. On channels that return `ackNext: true`, the next read carries the acknowledgement for the last decoded text packet. Other channels acknowledge it separately. Only the game receipt tells you whether a command succeeded.

## Handle interruptions and verify the integration

1. Call `room.pause()` on backgrounding. On return, await `room.resume()` and redraw the authoritative view before enabling input. Check `room.state === 'ready'` and `room.snapshot.view.actions` before sending an action.
2. If the grant expires, `INVALID_TICKET` stops recovery. After admission the native sample calls the optional `onLoginRequired` callback from `takeGameLogin()` once, including on automatic reconnect. Return to application login, create a provider with the new grant and join again. A new room object has no retry history.
3. If a command failed with a `commandId`, decide whether to retry it after the original room object recovers. Use `room.retryCommand(commandId)` to preserve the original bytes. Never submit a second answer just because its receipt is missing.
4. Dispose the scene on exit even if a check failed. Report the step, state and error code, without the session data.

After the [SDK and EGS build](../wing/README.md), run these checks from the repository root. The integration dependencies supply esbuild 0.28.2.

~~~sh
node --test GameServer/tests/session.test.mjs GameServer/client/tests/session.test.mjs
pnpm --dir integrations install --frozen-lockfile --ignore-scripts
EGRET_PLAYER_ESBUILD="$PWD/integrations/node_modules/esbuild" node --test GameServer/native/native.test.mjs
~~~

The [packaging test](../native/native.test.mjs) runs both iOS and Android exporters. It connects their JavaScript output to a local server through controlled native mailboxes, checks for a new ticket and the other player's updated score after resume, and covers missing network permission and closure during admission. Device TLS, signing, installation and GPU rendering require separate acceptance.

## Author an eight-player placement game outside the checkout

**Starspan** is a four-by-four board. Each player places two pieces on cells worth one or two stars. A second piece a knight’s move from the first earns a bridge bonus. The server computes the score. The client shows the current seat's legal choices and the shared board. The spectator receives no choices or energy.

To preview with this adapter, use the EGS 0.8.5 host, templates and Wing server dependencies from the same full checkout. The full Wing 1.9.0 Windows installer includes the EGS 0.8.4 host. An in-app update keeps the original host. To select 0.8.5 in Wing, set `EGS_BIN` to the absolute path of its executable and `EGS_PROJECT` to the absolute path of the matching project directory containing `game.json`. With Wing 1.5.1, run the CLI in a separate terminal. The CLI source kit alone supports the terminal workflow below. The 0.5.1 CLI predates the action contract. Check `inspect` for `turnActionV1` before playing a new game. Version output alone is insufficient. Provision the host once. The author needs the executable, matching template files and Node.js 26.7.0. Creating another game does not require Rust. Wing still runs from a configured checkout. A source-only npm installation requires a compiler on first use.

From an empty directory, set `adapter` to the absolute path of `GameServer/wing/egs-wing.mjs`, `sample` to `GameServer/examples/tiles` and `egs` to the executable. Use private directories. These shell examples use POSIX variables.

```sh
node "$adapter" --egs "$egs" new seed --template quest --players 8 --min-players 8
node "$sample/install.mjs" seed table
"$egs" --project table inspect
node "$adapter" --egs "$egs" --project table check
node "$adapter" --egs "$egs" --project table preview --record-dir private-records
```

The installer reads a fresh copy and writes a separate game. Edit `table/rules/quest.ts` for scores or legal moves and `table/play/main.mjs` for the interface. Keep credentials and private rules out of public assets. Run the checks again after editing. To create the seed without Wing, use `"$egs" --project "$templates" new seed --template quest --players 8 --min-players 8` with a trusted EGS template directory.

For `$templates`, use a trusted editable Quest template with `game.json`, rules, client, licenses and public assets. Without Wing you can also check the installed rules, record one game and replay it from the parent directory. Use a new recording path each time.

```sh
node --test table/rules/tests/rules.test.mjs
"$egs" --project table test --games 1 --record solo.egs
"$egs" --project table replay solo.egs
```

Open the local link privately. Start as p1. Play an empty cell as each seat in turn. Switch to p3–p8 with the selector. Return to the three initial views for the next round. After 16 moves, compare the spectator's result. Stop the preview with Ctrl+C and use a new terminal without Wing. Substitute the actual private recording for `$trace`.

```sh
"$egs" --project table build --output deploy
"$egs" --project deploy replay "$trace"
"$egs" --project deploy test --games 1
```

In a second preview add `--no-hold`. With only p1 and p2 connected, start must fail. A spectator never occupies a player slot. The default preview connects six local clients to demonstrate a full roster.

### Declare one turn command

```json
{
  "playerCount": 8, "minPlayers": 8, "teamCount": 0, "fullRounds": true, "turnLimit": 16,
  "turnActionV1": {
    "name": "place", "field": "cell", "minimum": 0, "maximum": 15,
    "counter": "round", "tickMs": 100
  }
}
```

This is part of `game.json` → `config`. The Quest profile pins the declared individual roster. Keep an explicit round mode. The host accepts one replacement for `choose`. Both identifiers use 1–24 lowercase ASCII letters. Built-in commands, system names and reserved fields are excluded. Use one integer field with inclusive bounds `0 ≤ minimum < maximum ≤ 63`. The round clock is 100 ms with zero lag. The server owns time, seats, p1 start authority and bot control. A declaration cannot make the stock rule understand a new command.

The host reserves `constructor`, `prototype`, `join`, `system`, `control`, `bot`, `init`, `tick`, `start`, `move`, `choose`, `light`, `answer`, `buzz`, `seat`, `type`, `payload`, `round` for both `name` and `field`. Use `ignite(tower)` for a beacon game. The built-in action `light` belongs to Firefly. Run `egs inspect` immediately after a rename. A Node rule test alone cannot verify host admission.

Render only `view.choices` on the active seat and send `room.sendCommand("place", { cell: 5 })` only when advertised. The worker must implement the new action, validate the board and project each seat separately. The host checks the advertised integer choices and read-only spectator fields. Authors still need to review other private data. The declaration participates in room identity and recording validation. Unmarked games keep the previous protocol. Custom TypeScript remains outside the shared executor pool. Run only trusted code. The ordinary template patch and fork tools do not rewrite a custom protocol.
