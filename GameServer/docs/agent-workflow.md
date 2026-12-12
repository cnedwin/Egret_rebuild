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
- `plan` accepts only the four quiz parameters exposed by `inspect`. Check `diff`, `check` and `warnings` before writing. `BOT_ANSWER_WINDOW_TOO_SHORT` means the normal 100 ms clock leaves too few steps to buzz and answer. Increase the question duration or reduce the delay. Dribble and extended manifests keep manual editing.
- `fork` rechecks the game, seed, settings and rules against `sourceId`, reruns the checks and writes only to a fresh directory. A stale ID requires a new plan. Client assets are outside this identity. Preserve custom files separately. The copy includes only the template files and fresh instructions.

## Connect Wing over stdio

After [setting up Wing](../wing/README.md), register the following local MCP process in the agent's settings. Adapt the surrounding configuration to the client. Replace example paths with absolute, physical paths to the checkout, binary and an existing private workspace. Use a trusted checkout and projects only. Wing loads the nine tools only for a configured stdio session. The editor's HTTP tools remain unchanged.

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

## Join from Egret 7

In a client module next to the `client` directory, pass the Play game or another scene with a scope, an invitation and a synchronous drawing function. The first draw completes before the promise resolves. Returning `false` skips invalidation. Disposing the scope also closes pending connections.

~~~js
import { joinGameRoom } from './client/scene.mjs';

const room = await joinGameRoom(game, {
  url, roomId, game: 'buzzer', ticket,
  draw(view) { updateScoreboard(view); }
});
if (room.snapshot.view.actions.includes('buzz')) await room.sendCommand('buzz');
~~~

## Use the RSDK network

The [native sample](../native/game.mjs) renders four score bars and accepts four touch regions. Complete login before scene startup. Provide a synchronous `globalThis.takeGameInvitation()` that returns `{roomId, ticket}` for seat `p1` from memory. Configure the same trusted WSS origin in the app and [network profile](../native/network-profile.json). The sample address is a placeholder. The provider must support WebSocket and reject redirects. The game uses the same room, actions and receipts as the browser.

~~~js
import { createPlayerNetwork } from '@egret/native-player-network';
import { createNativeGameTransport } from './client/native.mjs';
import { createGameClient } from './client/index.mjs';

const network = createPlayerNetwork(services.host);
const transport = await createNativeGameTransport(network, 'wss://game.example.invalid/v1/socket');
const client = scope.use(createGameClient(transport));
const room = await client.joinRoom({ roomId, ticket, game: 'buzzer' });
~~~

The [packaging test](../native/native.test.mjs) runs the iOS and Android exporters and tests their JavaScript output with controlled native mailboxes connected to a local server. It also checks refusal without network permission. Device TLS, signing, installation and GPU rendering require separate acceptance.
