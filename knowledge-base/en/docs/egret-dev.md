# Advance a game clock and keep a local session open

English | [简体中文](../../Cns/docs/egret-dev.md)

Use a trusted, self-contained game with a local `index.html`. From a checkout, with the game in `game/`, replace the Playwright path below with a trusted installation. The first command runs a verification script. The second opens a session.

```sh
node tools/egret.mjs verify game/index.html --play game/play.mjs --playwright /trusted/playwright/index.mjs
node tools/egret.mjs dev game --playwright /trusted/playwright/index.mjs
```

## Advance a script

Save this as `game/play.mjs`. A game with the current engine copy can also run `node vendor/egret.mjs verify --play play.mjs` from its own directory with Playwright installed.

```js
export const fixedClock = true;

export default async function play(player) {
  await player.hold('right');
  try {
    await player.advance(0.25);
  } finally {
    await player.letGo('right');
  }
  await player.picture('moved');
}
```

- In ordinary verification the blind run keeps real time. The scripted replay starts in a fresh browser context. With `fixedClock` enabled, the verifier installs and pauses Playwright's page clock before navigation. The scripted startup check advances it to sample actual frame callbacks and drawing. The script begins **after** that check. Script-only verification starts with the page clock paused at load. Look for `checks.played.clock` equal to `playwright-fixed`. In the scripted startup report, `sampleMs` measures the page time used to count callbacks. `elapsedMs` and the deadline use wall time.
- `advance(seconds)` accepts finite numbers from 0.001 to 60. It runs intermediate timers and animation-frame callbacks, carrying fractional milliseconds between calls. Sixty advances of 1/60 total 1000 ms. The game controls its own pause, time scale, simulation and rendering. A duration does not prescribe a frame count.
- `wait(seconds)` still waits in real time. Input delays and `until` also use real time. Use `hold`, `advance` and `letGo` to keep a key pressed during a simulation step. Without the opt-in, `advance` rejects the call. The multi-screen verifier keeps its existing real-time behavior.
- Randomness, asset completion, network, audio and GPU execution retain their own timing. A deterministic clock alone cannot guarantee identical game outcomes. Virtual samples provide no hardware performance evidence. A silent game can pass the play script while failing the sound check.

## Drive one game through standard input

`dev` requires the checkout. See [command discovery](engine-command-line.md). Omit the folder to use the working directory or name a child using forward slashes. Only the launcher selects the folder and trusted executable code. Without `--playwright`, the tool resolves Playwright from the checkout. `EGRET_DEV_CHROMIUM` optionally selects an installed headless Chromium executable at launch.

Wait for the first JSON line with `ok: true` and `protocol: "jsonl"`. This means the entry loaded. Use `inspect` to check game readiness and errors. Send one JSON object per line, at most 4096 bytes before LF. Read one reply for each request, in order. For example, with a canvas larger than 40 by 25 CSS pixels, send these lines and read the responses.

```jsonl
{"op":"inspect"}
{"op":"input","action":"hold","key":"right"}
{"op":"advance","seconds":0.25}
{"op":"input","action":"letGo","key":"right"}
{"op":"input","action":"tap","x":40,"y":25}
{"op":"screenshot"}
{"op":"reload"}
{"op":"stop"}
```

| Operation | Contract |
| --- | --- |
| `inspect` | Returns `elapsedMs`, counted frame callbacks, canvas count, `ready`, `state`, warning codes, recent errors and the last observed canvas loss or restoration event in `graphics`. The game may publish plain data at `window.egretGame.state` or `window.state`. The snapshot limits depth, entries and strings. |
| `advance` | Uses the same seconds range and clock driver as a fixed play script. Read `elapsedMs` for the total. |
| `input` | `key`, `hold` and `letGo` take `key` (one letter, digit, left, right, up, down, space, enter, escape or shift). `tap`, `move` and `press` take `x` and `y` in CSS pixels relative to the largest canvas. The point must be inside the canvas and viewport. `release` takes no coordinates. |
| `screenshot` | Returns a 960 × 640 PNG in `png` as base64. The client chooses where to save it. |
| `reload` | Reads the same entry again in an isolated context in the same browser. Clears input, storage, errors and elapsed time. After `PAGE_UNAVAILABLE`, fix the game and reload. Restart the command if the browser disconnected. |
| `stop` | Ends the session. Stop, end of input and interruption release the browser and local listener. |

The listener binds only to an ephemeral IPv4 loopback port. Each game request requires the session header. It serves regular local web assets up to 64 MiB under the selected project. Links, hidden paths, traversal, other origins, WebSockets, workers, downloads and further navigations are restricted. No request can select another project, supply page code or specify an output path. Invalid requests return `INVALID_REQUEST` or `OUTSIDE_CANVAS`. A string in a reply, error text and `state` included, that looks like a host path, URL or percent-escape is replaced whole by `[redacted]`: one with a backslash, a slash other than between two digits, or a drive letter and colon not followed by a space. Text such as `Score: 120`, `Wave 2/5` or `TypeError: ...` is kept. Keep secrets out of game data and screenshots. Run only trusted projects and scripts.

For a local replay, set `EGRET_TEST_PLAYWRIGHT` to the absolute Playwright `index.mjs` and run `node --test tests/cli/egret-dev.test.mjs`. Without that setting, the browser cases are skipped. The fixture builds a local canvas game and tests input, timing, error isolation, changed files, recovery and shutdown. Device loss and physical hardware require separate verification.
