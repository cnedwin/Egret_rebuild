# EGS multiplayer preview in Egret Wing

English | [简体中文](README.zh-CN.md) · [Egret Game Server](../README.md)

Use this checkout adapter to run two players and a spectator on [Wing's live stage](../../Wing/server/play-preview.mjs). The quiz adds two server bots. Each pane opens its own WebSocket and receives its own view. Switching focus keeps the other sessions connected. The adapter reuses Wing's preview server and health records. Launch it from the terminal or enable the [optional Wing MCP tools](../docs/agent-workflow.md). The desktop menu stays unchanged.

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

Open the returned `url` locally. Wait until both player panes are connected. The first player starts the game. Press Space or **抢答** to buzz, then choose A–D. The first player to reach the target wins. For the second example use `--template dribble` with a fresh destination. Hold the arrows or WASD to steer the ball to the gold flag. Both players' inputs count.

**Treat the preview URL as a credential.** The fragment contains all three short-lived development invitations. Each page removes the fragment from its own history entry. Use the terminal link to open the page again. Keep the startup JSON, raw recordings and private paths out of public reports. Stop both loopback services with Ctrl+C. A launcher can pass `--stdio` and close stdin to stop them. The adapter uses the in-memory host with fresh tickets. Deployment secrets and database settings stay outside the preview.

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

`check` and `preview --check` run a simulation, replay it, inspect the deployment's public files and start three real sessions on the new deployment, including a reconnect. Copies retain the result in `.wing/health.json`. The checkout template stays unchanged. The public check compares exact paths and SHA-256 values for eight browser files and scans for source maps, ticket formats and selected private rule markers. Review custom data and game-specific leakage separately. Serve the game through EGS. Keep the full deployment, its rules and manifest private.

## Use the SDK without Wing

The [module](../client/index.mjs) and [declarations](../client/index.d.mts) are local project files. In the checkout, Node and bundlers use the public `@egret/engine` entry. For browsers, EGS serves the bundled Egret module as `/client/engine.mjs`. The following example sits next to the `client/` directory. Supply an Egret scope, an absolute `ws:` or `wss:` socket URL ending in `/v1/socket`, a room ID, a game name, **one** matching invitation and a synchronous drawing function.

~~~js
import { createGameClient, RoomEvent } from './client/index.mjs';

export async function attachGame(scope, url, roomId, game, ticket, draw) {
  const client = scope.use(createGameClient({ url }));
  const room = await client.joinRoom({ roomId, game, ticket });
  const off = room.on(RoomEvent.CHANGE, event => {
    draw(event.payload.view);
  });
  draw(room.snapshot.view);
  return { room, off };
}
~~~

`joinRoom` resolves after the first immutable snapshot. Read it once and subscribe to subsequent changes. `off()` removes just this listener and is safe to repeat. `GameRoom` extends Egret's `EventDispatcher`. The descriptors `RoomEvent.CHANGE`, `STATE_CHANGE`, `RECEIPT` and `ERROR` carry a snapshot, state string, receipt and `EgretError` respectively. Listeners are synchronous and support `priority`, `once` and `signal`. Disposing the scope disposes the client and its rooms. A standalone caller must call `client.dispose()`.

Use `room.snapshot.view.actions` to enable controls. Send `room.sendCommand('start')`, `room.sendCommand('buzz')`, `room.sendCommand('answer', { choice: 0 })` or `room.sendCommand('move', { x: 1, y: 0 })` when allowed. Choices are zero-based. Movement components are −1, 0 or 1. Send zero on both axes when releasing input. Spectators are read-only. Treat `accepted: false` as an authoritative rejection. A lost receipt or disconnect rejects the promise with a `commandId`. After recovery, `room.retryCommand(commandId)` resends the original bytes. The client retains up to 32 unconfirmed commands and never automatically replays an intent.

## Protocol v1

| Direction | Fields and behavior |
| --- | --- |
| Join | The first text frame contains `version: 1`, `type: 'join'`, `roomId`, `game` and `ticket`. The host assigns the seat. |
| View | `type: 'view'` supplies `roomId`, `matchId`, `game`, `seat`, `epoch`, `seq`, `serverNowMs`, `connectionId` and the permitted `view`. Each authenticated socket gets a fresh command ID prefix. It grants no seat access. The countdown uses the current server time at delivery, including after a reconnect. Older epochs and stale frames are discarded. |
| Command | The SDK adds `roomId`, `matchId`, `commandId`, `epoch` and `turnOrTick` to the action `type` and `payload`. A caller-supplied command ID uses 1–64 ASCII letters, digits, underscores or hyphens. Use one ID per intent. |
| Result | `type: 'receipt'` carries `commandId`, `accepted`, `seq`, `epoch` and an error code on rejection. A connection error uses `type: 'error'` and `error`. |

All frames carry `version: 1`. Counters `seq`, `epoch` and `turnOrTick` are decimal strings. The client caps outbound JSON at 16 KiB of UTF-8 and incoming JSON at 64 KiB. A command waits 5 seconds by default. Network loss starts exponential reconnect attempts with the existing ticket and a 10-second overall budget. Use `room.disconnect()` to pause and `await room.reconnect()` to resume. Invalid credentials and a replaced session require an explicit decision before rejoining.

## Verify

After building the SDK and EGS as above, set `EGS_BROWSER` to a local Chromium-based browser executable for the last command. Set `EGS_EVIDENCE` to an existing private directory to retain screenshots. Browser tests launch headless instances and close their sessions on exit.

~~~sh
node --test GameServer/client/tests/*.test.mjs GameServer/play/tests/*.test.mjs GameServer/wing/tests/*.test.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --target es2023 --module nodenext --moduleResolution nodenext --lib ES2023 GameServer/client/tests/public-api.mts
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --target es2023 --module nodenext --moduleResolution nodenext --lib ES2023,DOM GameServer/client/tests/browser-types.mts GameServer/client/tests/scene-api.mts GameServer/client/tests/native-api.mts
node --test --test-concurrency=1 GameServer/tests/browser.mjs GameServer/wing/tests/browser.mjs GameServer/client/tests/scene-browser.mjs
~~~

The Node suites cover transport, controls, copy isolation, replay divergence, public file rejection and real loopback services. The browser suites separately exercise both templates and the Wing stage, including the three Egret canvases, reconnection and focus switching. These checks do not measure device performance or certify a production deployment.
