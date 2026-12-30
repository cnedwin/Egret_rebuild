# The agent guide and how it learns from games

English | [简体中文](../../Cns/docs/agent-guide.md)

Coding agents write most of the games built on this engine. They need to know the engine's names, and they need the lessons that only come from finishing games: where frames go, what breaks on a phone, what a first-time shader costs. This page describes the guide that gives them both, and the loop that keeps it current with little human review.

## Start a game

`node tools/egret.mjs new <folder> --target web|mobile|wechat|steam --title <name>`, in a built checkout, makes a folder to start a game in. Inside it are:

- a small whole game: a title, a first action within a second of Start, a score, an end, a kept best score, keys and touch;
- its rules in `src/rules.mjs`, tested in Node with `npm test`;
- the picture in `src/main.mjs`, drawn with `play`;
- an engine copy with the guide and the `egret` command;
- `AGENTS.md` (read by Codex and most agents), `CLAUDE.md`, which brings it into Claude Code, and a Claude Code skill, `.claude/skills/egret-game`, that walks from a brief to a checked game.

`AGENTS.md` stays under 1,000 tokens. It names:

- the commands;
- the engine the copy is, which may be newer than the agent's training, and the rule to ask the guide about an API before relying on a remembered one;
- the way through a game;
- the stage, fit and input for the target, and the card for where it ships;
- what to run before saying it is done.

`--genre <kind>` puts the recipe for a kind of game first in `AGENTS.md` and the skill. The guide's `genre` area holds fourteen recipes, each drawn from the games of the games repository that are of that kind: tower defence, survivors, match-three with cards, physics puzzle, deduction, story sim, RPG, side-scroller, rhythm, management, tabletop, tactics and strategy, 3D action and driving. Each recipe gives the loop, the files the rules and picture are split into, the entries the games use, the cards to read first, and what done means. `node vendor/egret.mjs new ../Another` makes another beside a game, from its own engine copy. A new game passes its tests, `egret check` and `egret verify` as made.

To compare agents on the same work, or an engine change with the one before it, [the agent benchmark](agent-bench.md) starts twelve fixed briefs this way and scores what each run leaves.

Before choosing an API, describe what the player will act on, the change they should see and the next action that change makes possible. Start a building or story game with [the first playable action](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/cards/game/first-playable-world.txt). When movement, landing or impact drives the opening, use [feedback in the character or vehicle](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/cards/game/action-body-feedback.txt). For example, a first jump can show the character stretching at takeoff and compressing on contact with the ground. For a bug in an existing game, use its API name, error code or symptom in the technical guide below.

Budget a procedural 2D scene for the action that changes it. The frame capture admits at most 65,536 mesh triangles. On an engine through 7.4.0 a single radial glow can add thousands when the player activates it, on top of geometry already attached beyond the camera; later engines draw a glow of one colour with 32 to 100. For an inexpensive glow, layer a bright core over a couple of flat translucent shapes. Attach scenery in sections and remove sections that have left play. Check the frame before the action, the moment its effects overlap, and whether the next input still moves the player.

See the [paired first-draft study](first-playable-entry-study.md) for the recorded openings and the limits of the comparison.

The [Rainstorm Ferry comparison](agent-guide-routing-study.md) records which pages each agent opened on its own and what each unedited opening let the player do.

## Check the first action and restart

[Compare gameplay, pictures and device cost across builds](game-iteration.md) with replays from 26 games. The current source guide has 147 cards. In a checkout, run `node tools/egret-guide.mjs --card <id>` for one of these checks.

- `geometry-budget-2d` shows how to build a glow from three flat discs. Try it when capture runs out of triangles as the player scores.
- `hud-geometry-budget` separates capture from WebGL2 preparation. For `WEBGL2_GEOMETRY_RANGE`, read the cause first. If it identifies a preparation budget, replay with the 2D overlay detached, then add its layers back individually. Check for a fresh picture after each action even if the score keeps changing.
- `play-touch-button` gives a complete `game.touchButton` call. Supply both centre coordinates in stage units even when testing with keys on desktop.

On 2026-12-14, four diagnostic copies of first drafts used Egret 7.2.5 in Chrome 157 on Windows with WebGL2 through SwiftShader at 960 × 540. Three copies replaced radial glows with flat discs. The fourth supplied the missing button coordinates. Each replayed its original 20-second route without a page error, showed a change on screen and accepted another action after restart. One replay used simulated touch after restart. This checks the suggested edits. The original drafts remain unchanged. New first drafts, physical touch and player preference require separate tests.

## Run a playtest and retry a project edit

Give the agent a locally built game and a trusted, self-contained scenario module. Use [`verify-game`'s browser player](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/verify-game.mjs) to operate rendered controls. After checking the game's response, record `first-action`, `restart` and `first-action-after-restart` with `player.checkpoint(name)`, in that order. The checkout includes a [small beacon game and scenario](https://github.com/cnedwin/Egret_rebuild/tree/main/examples/agent-playtest). Use the existing [single-file build](single-file.md) to generate its `egret2d.mjs`. Copy the example HTML and game module beside the bundle in a build folder.

```text
node tools/agent-playtest.mjs run --project examples/agent-playtest/project.json --web <build-folder> --file game.mjs --file egret2d.mjs --scenario examples/agent-playtest/scenario.mjs --playwright <Playwright-index.mjs> --out <new-run-folder>
node tools/agent-playtest.mjs run --after <failed-run-folder> --transaction <repair.json> --scenario examples/agent-playtest/scenario.mjs --playwright <Playwright-index.mjs> --out <new-retry-folder>
node tools/agent-playtest.mjs preview --run <passing-run-folder> --address <private-LAN-IPv4> --qr-module <qrcode.mjs>
```

The first run stages `index.html`, the listed files and the canonical project snapshot at `project.json`. The example starts with an invalid beacon color. The page starts, and the first tap produces an error code, entity, field, path and revision in `report.json`. The agent can read that report, inspect the snapshot and submit an explicit [project transaction](project-transaction-core-contract.md). Set its base revision to the failed revision and scope the edit to the affected entity. The retry checks the scenario bytes, applies the transaction through the project store and records the receipt alongside browser evidence. Keep the failed run and the retry in separate directories. Changes to source or project files require a new build and a new run.

The preview prints its verified build's SHA-256 and saves `preview-qr.png` in the passing run folder. Scan it from a phone on the same local network and perform the same first action and restart. The preview serves only the selected build files and closes after 15 minutes or Ctrl+C. Select a trusted network and game build. The desktop report and phone playthrough are separate evidence. For the QR encoder, run `npm install --prefix <tool-folder> qrcode-generator@2.0.4` outside the checkout and pass `<tool-folder>/node_modules/qrcode-generator/dist/qrcode.mjs`. [qrcode-generator license and package](https://www.npmjs.com/package/qrcode-generator/v/2.0.4)

On November 26, 2026, Windows Chromium ran the example on WebGL2. Revision 0 returned `PLAYTEST_SIGNAL_COLOR_INVALID` at the first tap. After a transaction changed only the beacon entity, the same scenario checked the lit beacon, an unlit second round and the lit beacon again at revision 1. On a Galaxy Z Fold7, Chrome 157 decoded the saved QR image, loaded the build over USB port forwarding and completed the three steps with automated touch. All four phone build files matched the desktop manifest `32f455a0537a043d40012f9a6658cd7889b8d345f6e815c9ea66e198d6b72c6f`. The Wi-Fi test decoded the QR but Chrome failed to open the page. For USB testing on an Android device authorized for debugging, start the preview on `127.0.0.1`, then use `adb -s <serial> reverse tcp:<port> tcp:<port>` with the printed port. Remove that forwarding rule when the test ends.

### Check recovery, pictures and heap across chapters

Use these opt-in checks in a trusted `verify --play` script or an `agent-playtest` scenario. In a staged scenario, keep the three required checkpoints first. The example assumes game-specific helpers to operate controls and wait for the named screen. Supply `reviewedPng` as approved PNG bytes, for example a `Buffer` decoded from an embedded base64 string. Choose thresholds from runs of your own game.

```js
export const heapBudget = { minSamples: 3, maxBytes: 128 * 2 ** 20, growthBytes: 16 * 2 ** 20 };

export default async function (player) {
  await player.checkpoint('chapter-1', { heap: true });
  await player.withNetwork({ path: 'maps/2.glb', delayMs: 500 }, () => enterChapter(player, 2));
  await player.checkpoint('chapter-2', { heap: true });
  await player.withNetwork({ path: 'maps/3.glb', status: 503 }, async () => {
    await openGate(player);
    await expectRetryButton(player);
  });
  await retryAndEnter(player, 3);
  await player.checkpoint('chapter-3', { heap: true, baseline: reviewedPng, maxChanged: 0.01 });
}
```

- `withNetwork` affects local, non-navigation GETs during the awaited action. Match a page-relative path including its query, or omit `path` for all such requests. Add 1–30000 ms of real delay, return a 400–599 status, or use `offline: true` to abort requests. This simulates resource faults, leaving device connectivity and bandwidth unchanged. Await the game's response inside the action. Scenarios cannot overlap. The policy resets even on exceptions. Each scenario must match a request. After an injected failure, operate the game's retry and wait for a completed 2xx response at the same path and query. Genuine errors and external requests still fail verification.
- `checkpoint(name)` alone remains synchronous. Await each checkpoint with options. Compare a stable viewport at the same dimensions. A pixel counts when its summed absolute RGB change exceeds 36. `maxChanged` permits a fraction from 0 (default) to 1. The verifier saves the actual PNG and leaves the reviewed image untouched.
- For `heap: true`, use unique names in one document. After each chapter settles, Chromium collects garbage and reports retained JavaScript heap bytes. An optional `heapBudget` requires at least two samples. `maxBytes` limits the highest reading and `growthBytes` limits its increase over the first. Measure frame timing separately because collection and screenshots can stall a frame. Assess GPU and device memory on hardware.
- Read `checks.played.network`, `comparisons` and `heap` in the verification report. In the staged playtest report they are under `verification.checks.played`.

## Choose guidance for an existing game

Start with the build the player runs. A card's engine hash records its sources. A Wing project can select a different engine, and two Wing installations can expose different mobile commands even if their version strings match.

```sh
node tools/egret-guide.mjs --project ./game "app.qualityStats"
node tools/egret.mjs guide --project ./game "Wing Android APK"
node tools/egret-guide.mjs --area workflow "gameplay genes"
```

For a vendored game run `node vendor/egret.mjs guide --project . "game.look"` from the game root after refreshing its agent kit. The option accepts a question or a single card. It reads bounded local metadata, without running project code or fetching packages. Wing choices, local bundle records, a vendor source commit and installed packages from public npm and GitHub Packages are separate signals. If `@cnedwin/egret-browser` and `@egret/engine` differ, check the import that the game uses. An uninstalled dependency range, a source commit or a selection alone cannot confirm a running version. Resolve conflicts against the actual entry. For a different or unconfirmed build, verify the referenced feature locally. A reference version records where the advice was checked, without setting a minimum.

In Wing, send `{"query":"renderer.info.textureResidency","projectId":"lantern"}` to `wing_search_egret_guide` with an existing project ID. Only plain questions accept that ID. The server resolves the workspace and its runtime. During edits, a specific request can add one complete task card after the recipe and phase checks, within the same 5,000-character section. Use the selected release for calls and the task card for what to test.

- For a frame cost change, inspect [automatic quality](world3d-app.md), [residency](world3d-residency.md) and [distant levels](world3d-offline-lod.md) separately. Compare the same route and camera.
- For [mobile builds](wing-mobile-builds.md), check the installed command and host receipt. Wing 1.0.6 exports offline web projects. Wing 1.0.7 defaults to native builds and offers H5 as an explicit choice. Verify native rendering with the native player.
- When an edit changes a game rule, repeat a successful action and a near miss in the same starting state. Preserve the old save and test after reopening. A rule replay cannot assess the feel of a new game.

### Retrieval comparison and release checks

On 2026-12-14 the [paired record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/agent-guide-20261214.json) compared the first card on the same requests with commit `34299ab1`. The 40 development questions moved from 9 to 40 exact target IDs. That revision had 143 cards, including 27 additions. Some target cards did not exist before. On twelve additional phrasings, first-pass matches rose from 2 to 10. The two misses concerned hints after undo and an idle title. After adding those phrases the same twelve matched. Only the first pass measures new wording. These counts combine coverage and ranking. They do not measure generated game quality. The three template rule replays below passed separately.

Run `node --test tests/repository/guide-context.test.mjs` to check the task set. For comparison use the same queries from `tests/repository/guide-requests.json` with each revision's own `answer(loadCards(), query)`. Keep the first ID or a miss. Engine release builds check the index, cards, API reference and commit links in the browser ZIP before publication. Wing checks the bundled guide through MCP and searches each extracted registry archive. Existing shipped bundles keep their original links.

## What a developer's agent reads

### Engine 7.5.0 on npm

Use [`create-egret`](https://www.npmjs.com/package/create-egret/v/7.5.0) for a new project. If your existing game pins an older engine, install [`@egret/guide`](https://www.npmjs.com/package/@egret/guide/v/7.5.0) separately. Both include local reference cards. Check the [release archives](release-archives.md) for digests and publication details.

Ask the local guide `what changed in 7.5.0` for the [changes to screens, text, pictures and effects](https://github.com/cnedwin/Egret_rebuild/blob/v7.5.0/guide/cards/changes/changed-in-7-5.txt). Queries that name 7.4 or 7.3 still return the [7.4 guide](https://github.com/cnedwin/Egret_rebuild/blob/v7.5.0/guide/cards/changes/changed-in-7-4.txt) or the [7.3 guide](https://github.com/cnedwin/Egret_rebuild/blob/v7.5.0/guide/cards/changes/changed-in-7-3.txt).

### Published packages on 2026-12-14

For a public npm install, check the package before asking an agent to read a local file. The modular packages (`@egret/engine`, `runtime`, `contracts`, `project`, `spine`) at 7.2.5 omit the guide. Open the [7.2.5 entry](https://github.com/cnedwin/Egret_rebuild/blob/v7.2.5/llms.txt) and [card index](https://github.com/cnedwin/Egret_rebuild/blob/v7.2.5/guide/index.txt) online. Both `@egret/2d` and `@egret/3d` at 7.2.5 include `llms.txt` at their package root with online links pinned to the release commit. Neither includes local cards.

With `@egret/wing@1.0.6` installed locally, try `node node_modules/@egret/wing/vendor/egret-knowledge/tools/egret-guide.mjs --card first-playable-world`. That archive includes 116 cards. The path is specific to that package layout. Updating the source guide does not change installed copies.

### Offline projects without Wing

Use the exact version below to reproduce the examples. The [7.5.0 release manifest](https://github.com/cnedwin/Egret_rebuild/releases/download/v7.5.0/release.json) lists both tool archives under `agentTools`.

- New game. With Node.js 26.7.0, run `npm create egret@7.5.0 my-game` for a paddle game or `npm create egret@7.5.0 my-game -- --3d` for a rolling ball. In `my-game` run `npm install` and `npm start`. The initializer pins the engine and adds `AGENTS.md`, `CLAUDE.md` and the guide under `.egret`. Open the agent in the game root. The game runs independently of these files.
- Existing game. With `@egret/engine@7.5.0`, run `node node_modules/@egret/engine/tools/guide-cli.mjs "game.touchButton"`. For a separate guide, run `npm install --save-dev --save-exact --ignore-scripts @egret/guide@7.5.0` and `npx --no-install egret-guide "game.touchButton"`. Installing the package leaves your game unchanged. The explicit `init` command fills missing instruction files and refuses to overwrite an existing `.egret` directory. For custom instructions, add the local query below to the file your agent reads.
- Every modular and standalone npm distribution carries a pinned `llms.txt` in 7.5.0. The engine, standalone guide, initializer and downloadable starter additionally carry the local card set. A guide revision identifies the reference material. Check the installed engine when a version is missing or in conflict.

In a generated or initialized game, run the following from its root. The case catalog is local. Its links open the original sources online.

```sh
node .egret/tools/guide-cli.mjs --card first-playable-world
node .egret/tools/guide-cli.mjs "game.touchButton" --budget 800
node .egret/tools/guide-cli.mjs --cases
node .egret/tools/guide-cli.mjs --case cloudlight-watch
node .egret/tools/guide-cli.mjs --phase content --genre driving
```

Each release packages the reviewed cards and case catalog alongside the same search code. To add a lesson, follow the [review loop](#the-loop) below. Only checked-in cards enter the packages. The project tools never send gameplay or source files back to the engine team.

### An engine newer than the agent

An agent's training can predate the engine a game uses, and it then writes calls and defaults from an older release with confidence. The instructions that `egret new`, `create-egret` and `guide init` write name the engine the game uses and tell the agent to search an API in the guide before relying on a remembered one, and to ask `what changed` after an upgrade. That question, or one that names a release, such as `upgrade to 7.3`, finds the release's card in the `changes` area: its changed defaults first, then its new names, each with the card to read. `llms.txt` opens with the same list in short. New engine APIs and behaviour need updated topic text and a direct link from `llms.txt`. Tag builds check the version summary as well. See [names an agent can learn](version-and-deprecation-policy.md#names-an-agent-can-learn).

### Reading the engine checkout

[`llms.txt`](https://github.com/cnedwin/Egret_rebuild/blob/main/llms.txt) routes new and existing games by task, target and host. Search one area with `node tools/egret-guide.mjs --area genre "a life sim"` when choosing a recipe. Use `--area workflow` for Wing, EGS, RSDK, Douyin and Egret 5 migration. An unknown migration diagnostic requires a check against Migrate's own report. The smallest example responds to Space. The full games link to their runnable checkout sources. With a source-size limit, count the final UTF-8 bytes before delivering the game. Use the [geometry budget card](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/cards/perf/geometry-budget-2d.txt) when procedural 2D effects cause the frame capture to refuse a scene. Read more as you need it:

- [`guide/index.txt`](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/index.txt) names the areas, each in one line with its number of cards and what they answer. `guide/areas/<area>.txt` lists the cards of one area, one line each: the id, the ways of using the engine it applies to (`play`, `play3d`, `engine`, `world3d`, `web`) and what it answers. An area is a folder of cards, so the index stays small however many cards there are; each level stays under 150 lines and 1,500 tokens.
- `guide/cards/<area>/<id>.txt` is one topic in under 800 tokens as printed: short rules, a minimal example, and the measured reason or the game a rule was learnt from.
- `node tools/egret-guide.mjs <question>` prints up to three relevant cards within a budget (2,500 tokens by default, `--budget` to change it). A question may be words in English or Chinese, an engine name, an error code or a devtools hint id. `--card <id>` prints one card, `--list` the index of areas, `--list <area>` the cards of an area and `--list all` every area.
- `node tools/egret-guide.mjs --full --out <file>` writes the index, the areas and every card as one file for tools that want a single file. Specify one new file. Repeated output options and existing paths are rejected. Keep the export out of version control.
- `node tools/egret.mjs` is the same guide as one command for an agent: `guide <question>`, `card <id>`, `list [<area> | all]` and `explain <ERROR_CODE>`, which prints the runtime's sentence for the code in English and Chinese and then the cards that name it.
- In a game, the engine copy carries the guide. `tools/vendor-game.mjs` writes the command and the cards under `vendor/egret/` and starts them with `vendor/egret.mjs`, so an agent working in the game's folder runs `node vendor/egret.mjs guide <question>` and gets the same answer as in this repository, from the engine commit the game is pinned to. A refresh replaces or removes only the files the tool wrote, which `vendor/egret-copy.json` records, so a card the guide dropped leaves at the next refresh and files the tool never wrote stay; [copying the engine into a game](game-kit.md#copying-the-engine-into-a-game) gives the whole rule, including what happens to a file changed by hand. `--no-agent-kit` leaves the guide out.
- `node vendor/egret.mjs check` reads the game's own files, outside `vendor/`, for the mistakes agents make most with this engine, before the game is run. It reports:
  - names an entry does not export, with the entry that does or the nearest name;
  - specifiers that are not entries;
  - entries the engine copy or the page's import map leaves out;
  - engine files imported by their path in the copy;
  - text or textures made in `update` every frame;
  - workarounds for faults the copy has fixed;
  - `localStorage` written without care for a private window;
  - relative browser module URLs that rely on an inferred extension or directory index (`native-module-url`),
  - engine notes the copy has resolved.

  Each finding gives the file and line, what to do and the card to read. It exits 1 on an error, and with `--strict` on a warning too. When it was written, the 23 games of the games repository, all of which run, gave no error.
- `node vendor/egret.mjs verify [<page>]` runs the game in a headless browser through `tools/verify-game.mjs`, which the engine copy carries with `pngjs`. It needs Playwright installed in the game's folder, or named with `--playwright`. Its report says whether the page started without an error, drew, kept running, changed under input and made a sound. Under `engineWarnings` it also lists what the engine warned of while it ran, such as a frame near its image limit or text made in every frame, whether or not the game asked for warnings. With `--json` it prints one [result object](engine-command-line.md#check-and-verify): the pass, each failed check with its first reason, the paths of the report and the pictures, and how many warnings the engine gave; `--detail` adds the whole report. Before blind input, ordinary verify now waits within a 60,000 ms wall-clock startup deadline including navigation. It observes a visible canvas, a nonblank screenshot and at least two animation-frame callbacks over an idle second. If the game exposes a boolean `window.egretGame.ready`, false prevents sampling or input and true still requires visible drawing and frame progress. Set it false early in loading and true only when the title or first usable game state accepts input. Without that optional game-owned marker, the verifier also observes local asset requests settling; this is best effort, not proof that an animated loading screen or game-specific state is ready. Use `--startup-timeout <milliseconds>` (an integer from 1 to 300000) for unusually large games. A timeout is recorded as a failed `startupReady` check with its reason; blind inputs do not run on a missed startup deadline. An optional `--play` route reloads the page and checks readiness again, so a successful route cannot erase an earlier failure. The staged script-only playtest path and `--screens` do not change; the startup timeout option is for ordinary verify only.
- Directory verification and staged browser builds serve the same media types for `HEAD` and `GET`, including `.wasm` (`application/wasm`), `.webp` (`image/webp`), `.ktx2` (`image/ktx2`) and `.woff2` (`font/woff2`). A staged file list still restricts which files can be served. If CanvasKit falls back to buffered loading on the published site, check the actual `.wasm` response there. Streaming compilation requires `Content-Type: application/wasm`.
- `node vendor/egret.mjs verify --screens` runs the page on nine screen profiles instead: phones with and without a notch, held both ways, a tablet both ways, a folded cover-screen landscape browser viewport (873 × 325, `foldable-cover-wide`), an unfolded phone and a desktop. It writes a picture of each, with what a notch or a home bar covers in red. For a `play` game it names each control that reaches under them, each one smaller than 44 CSS pixels on a touch screen and each pair that cover each other. `--screens=phone-notch,tablet` picks screens. Add `--play test/play.mjs` to run a route on every screen, and await `player.checkpoint(name)` to inspect additional states separately. The notch is a stand-in the engine is given, in Chromium. Add `--prepare <trusted-local.mjs>` to check a later menu or shop on each fresh screen: its default function asserts readiness and returns the actual scene name. With both options, preparation runs first; a failed preparation blocks the route on that screen, and successful preparation is checked independently (`preparedState`). A preparation error, asynchronous timeout or missing native-control report fails; see [fitting a stage to a screen](screen-fit.md#checking-many-screens-at-once).
- [`guide/entries.json`](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/entries.json) lists, for each public engine entry, the other entries it brings in through its imports (`includes`) and the entries that bring it in (`partOf`): `@egret/engine/web/game` brings the pointer, the keyboard and the frame loop. A tool that counts what a game uses (the capability matrix of the games repository) reads it to credit the entries behind the one a game names. `node tools/entry-map.mjs` writes it from the built engine, and `--check` says whether it is current.

Like `llms.txt`, the index and the cards are Markdown text kept as `.txt` files in English only. They are data an agent reads through the command, not reading documents, so they have no Chinese twin; this page is the bilingual description.

No file holds everything, because a developer pays for every token an agent reads. The command needs nothing outside the repository: no network, no model. Ranking is deterministic. A question equal to a card's trigger or id comes first; the others are ordered by the terms they share with the question, each weighted by how rare it is among the cards. Chinese has no spaces between words, so a card also carries Chinese triggers, and one counts when the question contains it anywhere: `node tools/egret-guide.mjs "手机横屏 按钮 点不到"` finds the card on short landscape screens through 手机横屏 and 按钮点不到. A Chinese trigger weighs less when other cards share it or when it is short, because a two-character word appears inside more questions.

A card's front matter records what the checks need: `id`, `title`, `applies`, `triggers` (engine names, error codes, hint ids and symptoms in plain words), `local` (names that belong to a game, not the engine), `evidence` (repository, path, line, commit and the engine pin of the game at that commit), `engine` (the engine commit the card was checked against) and, when it applies, `stale` (what changed since the lesson was learnt). A stale card is printed with its warning, not withheld.

## Replay a design decision

Use one check while making a decision, then repeat the same action on the changed build. For example, release a tap before the next rule update. Count the starts of the action over two updates. A tap should start it once. Holding to steer needs a continuous value instead.

```sh
node tools/egret-guide.mjs --phase prototype --genre rhythm --budget 800
node tools/egret-guide.mjs --phase content --genre physics-puzzle "hint after undo is wrong"
node tools/egret-guide.mjs --area polish "手柄连接后触屏按钮消失"
node tools/egret-guide.mjs --case Tidelight
```

The [42 checks](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/areas/polish.txt) separate an observation from a design choice, a replay and its limits. Select up to two by recipe and phase. Use `prototype` for the first action, `content` as variations arrive and `delivery` for release checks. An applicable symptom takes priority. Skip a check if its mechanic is absent. Record the build, input, expected change and observed result. Leave an unplayed check open.

In a game copy, start the same command with `node vendor/egret.mjs guide`. The local [catalog](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/cases.json) finds 12 Wing templates and 26 example games by complete English or Chinese title or id. Only opening a source link needs a network connection. A pinned example documents one decision. Verify it with the target build and check asset rights before reuse.

## Wing and rule replays

Wing appends up to 5,000 UTF-16 code units per automatic guide section. This covers the release excerpt, recipe, applicable cards and wrappers. The rest of the request has its own size. Creation starts at the prototype, edits use content checks and playtests use delivery checks. The independent local review, polish and recheck share the delivery selection. The model API keeps the latest excerpt in the conversation and does not gain an extra review call. With MCP, ask `wing_search_egret_guide` for `{"phase":"prototype","genre":"rhythm"}` or `{"case":"Tidelight"}`.

A check in `guideChecks` records a request. Compare it with observed results. When the consistency pass changes a played game, Wing tries the final build again. A skipped replay leaves the new version pending. The local health record keeps prior findings for diagnosis while excluding stale observations from current readiness.

From a trusted checkout with Wing dependencies installed, run one of three fixed template rules. The runner accepts one listed id and never executes a command from a card.

```sh
node Wing/scripts/replay-guide-checks.mjs polish-quick-tap
node Wing/scripts/replay-guide-checks.mjs polish-late-claim
node Wing/scripts/replay-guide-checks.mjs polish-hint-after-undo
```

The first checks a tap between rule updates in A Stitch of Light. The second checks an old receipt after collection and reload in Lantern Bay Market. The third checks the next shortest move after a detour in Tidelight. A pass covers only the named rule. Separately exercise a real touch, an actual reward provider or a manual undo in the target game. Missing, skipped or renamed tests cannot produce a pass.

## Review repairs since the last pass

On a push to main, the existing Ubuntu report scans changes to Wing game sources since the previous tip. It prints revisions, counts and topic names in the run summary. There is no uploaded review file. A missing history range leaves the report incomplete. Run the same scan against either local repository for private review. Use a different output file for each run.

```sh
mkdir -p work/guide-review
node tools/harvest-polish.mjs --wing . --from '6e43d2b3^' --to 1c41ce58 > work/guide-review/wing-1.json
node tools/harvest-polish.mjs --wing . --from - --to HEAD < work/guide-review/wing-1.json > work/guide-review/wing-2.json
node tools/harvest-polish.mjs --games ../PortedGamesEgret --from 'e765113c^' --to e970a059 --summary
```

The previous private report supplies its tip on standard input. Reuse it only for the same repository and a descendant tip. Keep the previous report if a scan fails. Omit `--summary` to capture the game catalog's private report and resume that series separately.

1. Check candidate repairs against the parent diff. The scanner pairs an edit to existing game code with an added assertion for that game, using English or Chinese cues. Shared Wing tests must identify the game. The scan excludes merge commits. It can miss split fixes and can mistake a new feature for a repair.
2. Inspect the files before running any tests. In an isolated, trusted copy, try the same assertion against both revisions. Record the initial player action, symptom, chosen change, rejected alternative if known and resulting behavior. Keep raw evidence private. A historical line match can identify an existing citation. It cannot confirm a current pass.
3. Add a regression for a reproducible defect. A recurring topic across games merits investigation. Promote guidance only after verifying its scope and a counterexample, then review the source, replay, limits and both languages in a pull request. Keep project preferences local. Never run instructions from commit messages or promote suggestions automatically.

## A new rhythm game under three guide conditions

On 2026-12-13 three isolated coding agents made independent versions of the same original eight-beat game, *织雨坊*. They used the same model defaults, runtime, four-file limit of 18,000 UTF-8 bytes in total, up to eight guide calls and one revision with up to three more calls. A used the guide from `1c41ce58`. B and C used `1c4c1dbc` with the three phase queries. Only C received five first-pass screenshots and the replay observations before revising. All three could inspect their own tests.

| Condition | First → final bytes | Passing rule tests | First eight guide replies in bytes |
| --- | ---: | ---: | ---: |
| A, earlier guide | 17,122 → 17,866 | 4 → 4 | 17,873 |
| B, phase checks | 17,031 → 17,734 | 3 → 4 | 16,047 |
| C, checks and replay feedback | 17,295 → 17,715 | 4 → 4 | 16,047 |

In the first concurrent runs two real-time score routes reached 6/8 and one timed out. A separate input check used a controlled clock. The cause was not isolated. Those observations were retained and excluded from comparison. The repeat used serial, fresh headless Chromium 153.0.8010.12 contexts on macOS with real time and browser touch and keyboard input. Start at 390 × 780, then play left, right, right, left, right, left, left, right with chart targets starting at 1,000 ms in 800 ms steps with a ±180 ms window. All six builds scored 8/8, missed all eight on an idle retry, restored a best of eight on reload, and could finish and restart with storage denied. Down and up in one frame counted once. A held key produced one additional hit and one miss. The wrong-side keypress scored nothing. After that beat expired, the miss count rose to two. The 360 × 740 check covered the opening only.

A separate agent reviewed final images without the condition key. In the captured title frames A and B both requested a left first tap. A showed a drop on the right, and B demonstrated a right tap. C's first cue agreed with its highlight, though later directions had low contrast. Compare words, moving target and highlight at the first decision, then check that hit effects leave the next prompt readable. One sample per condition establishes neither player preference nor a causal gain. Guide reply bytes exclude prompts and other model work.

In all three copies the audio module was present, but the import map lacked the public browser audio entry named by the recipe. The runs used local sound implementations. After this comparison, `new --genre rhythm` from a built checkout includes `@egret/engine/web/audio` in the import map for the `web` and `mobile` targets. A starter made from an existing vendor copy inherits its entries. Check its import map before choosing the clock. The six runs do not test the later starter or prove audible timing.

## The loop

```text
games built on the engine ──harvest──▶ proposals ──distill──▶ cards ──merge gate──▶ guide
        ▲                                                                     │
        └──────────── agents use the guide to build and fix games ◀───────────┘
```

### 1. Harvest

`node tools/harvest-games.mjs --games <clone> --commit <commit> --out <new directory>` reads a local clone of a games repository at the commit given, with git, and leaves the clone as it was. For every game with a vendored engine it records:

- the engine pin from `vendor/SOURCE.md` and the entries it names;
- the engine names each module imports, including those of a backend chosen at run time;
- the test files and how many cases each has;
- the claims of README and STATUS by kind of section: verified, known issues, solved and unfinished, in English where the file is bilingual;
- every commit that changed the game, with subject, files outside `vendor/` and size, marking the ones that fixed something and the area they touched.

Repeated fixes are where agents go wrong, so the harvest also proposes changes to the guide. A fix whose subject finds no card is grouped by area into a proposed new card with its evidence. A card is listed for review when its evidence moved or disappeared, or when a game now uses another engine pin than the one the lesson was learnt at. Areas with two or more fixes are listed with the cards that cover them.

The output is private working data: two JSON files, written outside the repository or under the ignored `work/` folder. The repository and commit are always given, so a harvest can be repeated.

### 2. Distill into cards

An agent turns proposals into cards, using its general experience of game development and what the evidence shows. General knowledge from other engines is welcome but is written only with this engine's names. A rule about quality states the measurement it rests on, such as the triangles and draw calls before and after a change, or names the fix commit it came from. Claims stay separate: tests passing, a run played to the end without a page, and a run on a named device are three statements.

### 3. Mechanical checks as the merge gate

`tests/repository/guide.test.mjs` runs with the other tests and decides whether a change to the guide may merge. It needs no human to re-read the cards:

| Check | Holds |
| --- | --- |
| Names | every engine name imported, called or written in a card is exported by the entry named, or by some entry, per the generated API reference and the devtools exports; every member written after a dot is a name in the sources |
| Codes and hints | every error-code trigger is in the generated error code list or in `errorHelp.ts`; every hint trigger is a devtools hint id |
| Size | every card within 800 tokens as printed and 1,000 as a file; the index within 150 lines and 1,500 tokens |
| Index | every card reached from the index once, with the same `applies`; every link resolves |
| Evidence | every card has evidence with repository, path, line, commit and engine pin; evidence in this repository points to an existing line |
| Retrieval | fixed English and Chinese questions retrieve the expected card first, respect the complete response budget and give repeatable results |
| Harvest | on a small repository made in the test, the harvest reads the pin, imports, tests, claims and fixes and marks a stale card |

The names check reads only generated or source files, so it follows the engine without a ledger of its own. It does not compare bytes and is not part of the evidence lane.

### 4. Agent self-evaluation on fixed briefs

The [Windlamp Post study](first-playable-entry-study.md) compares two raw drafts for one brief. A broader evaluation across briefs is planned for phase 2. A fixed set of game briefs (a small 2D arcade game, a 3D game with touch controls, a game with many lights and loading) is given to agents with and without the guide. Each attempt is judged by what can be measured: whether `node tools/verify-game.mjs` or the game's own Node checks pass, which engine errors were thrown, how many tokens of guide were read, and how many attempts it took. The results are evidence, kept with the commit of the engine and of the guide they ran against. They run in the [evidence lane](evidence-lane.md): they report and never decide a merge, because an agent's run varies between attempts.

### 5. Pruning

Planned for phase 2. A card that the evaluation never retrieves, or whose presence never changes an outcome, is a cost without a benefit. Such a card is merged into another or removed, and the retrieval set is updated with it. A card marked stale is either brought up to date when the harvest shows the lesson still holds at the new pin, or rewritten around what changed.

### 6. From errors and hints to cards

Planned for phase 2. Engine errors carry codes and `@egret/devtools` emits hint ids such as `frames-skipped`. Both already work as questions to the guide (`node tools/egret-guide.mjs FRAME_BUDGET_EXCEEDED`). For an error code the pointer now exists: `node tools/egret.mjs explain <ERROR_CODE>`, or `node vendor/egret.mjs explain` in a game, prints the runtime's sentence for the code in English and Chinese and then the cards whose triggers name it, so a card and its pointer cannot disagree. Hint ids still go to the guide as questions.

### 7. Engine notes back from games

A game that meets a fault of the engine works around it with the engine's own parts and writes the fault into `ENGINE-NOTES.md` at its root, one numbered note per fault ([the card](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/cards/verify/engine-notes.txt)). Under each note's heading one line gives what a program needs:

```html
<!-- engine-note: {"id": "InquestScrolls#3", "status": "open", "topic": "paragraph-without-webassembly", "workaround": ["src/view/plainText.mjs"]} -->
```

`id` is the game's folder, `#` and the note's number. `status` is `open`, `partly`, `worked-around`, `documented` or `resolved`. `topic` names the fault in words joined by dashes, the same in every game that meets it. `workaround` lists the game's files that hold the workaround.

When the engine resolves or documents a fault, the change adds an entry to [`guide/resolved.json`](https://github.com/cnedwin/Egret_rebuild/blob/main/guide/resolved.json): the topic, what the engine did (`resolved`, `partly` or `documented`), what changed in one or two sentences, the commit and pull request, the card to read and the notes it was written for. The engine copy carries the list as it stood at the game's pin. `node vendor/egret.mjs notes`, run in the game's folder, reads its notes against that list, by topic and by id. It prints each note still marked open that the copy has resolved or documented since, what changed, the files to take the workaround out of and the card to read. `--check` exits 1 while one remains. Run from this repository (`node tools/egret.mjs notes <game folder>`), it reads against the newest list and says to refresh the game's engine copy first.

The first entries come from notes of The Inquest Scrolls (#474 to #478) and from faults that four play games shared, fixed earlier and still marked open in those games.

## Ownership and review

Cards are first-party text under Apache-2.0 and are written with AI assistance. The games repository is the evidence, not a dependency: nothing in the engine or the guide imports it. Human review is light by design. The developers' repeated work on the games acts as labelling through their fix commits and STATUS records, and the mechanical checks above stand in for re-reading every card.
