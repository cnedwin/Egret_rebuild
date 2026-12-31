---
name: egret-migrate
description: Turn classic Egret 5 web games and 2D games of Cocos Creator 3.8 into genuine Egret 7 games with the local Egret Migrate CLI. Read and play the original, begin a Wing project from it, write its behaviour anew and compare both screen by screen. Use for Egret 5 migration, rewriting, porting, upgrade and migration reports, and for bringing a Cocos Creator game to Egret 7.
---

# Turn an Egret 5 game into an Egret 7 game

## Choose the route

- **`rewrite` is the default.** The result is a genuine Egret 7 game in a project of Wing. Pictures, sounds, data, interfaces and skeletons are carried over, and you write the behaviour anew after the original until both look, sound and play alike. The game can then be developed further in Wing and exported from there.
- **`port`** keeps the old code and the Egret 5 modules, and lets Egret 7 draw the stage in the browser. The result is still an Egret 5 project: changes are made in the old sources, and neither Wing nor the exports to mini-games, native apps and the desktop take it. Use it when the game has to run again soon and will hardly change, or when only a published build is left.
- **`convert`** puts the old sources onto Egret 7 display objects. It takes a limited set of APIs. Use it only when the user asks for it, or to go on with a project that has a `conversion.json`. Its steps are under [The convert route](#the-convert-route).

- **`auto`** does the whole rewrite by itself, with Claude Code, Codex or WorkBuddy as the writers, and the user watches it on a page. Offer it when the user wants the game done rather than to work on it with you. It uses up the allowance of the agents and runs for hours, so let the user decide, and have them start it in their own terminal: `npx --yes @egret/migrate@1.7.1 auto --source ./old-game --out ./new-game`. `AUTO.md` of the package describes it. When it ended with `needs you`, go on by hand from `report.md` in the folder of the migration, with the steps below.

A game of **Cocos Creator 3.8** in 2D takes `rewrite` or `auto`, by the same commands. `port` and `convert` are for Egret 5 only. It needs a build for Web Mobile that was made from its present sources, in its `build` folder or named with `--old` in each command. Making one takes the editor, so ask the user for it. Models in 3D and animations of Spine cannot be brought over: `auto` stops where a game shows any, and goes on without them only with `--anyway`, which is for the user to decide. Where this skill says EXML, RES or DragonBones, `COCOS.md` of the package tells what it is there, and `design/how.md` of the new project is `skill/rewrite-cocos.md`.

Before you start, tell the user what the route gives and what it asks for. A rewrite is programming work: `study` counts the files and what they do. If the user only asked to see the old game run, offer `port` and let them choose.

Read `REWRITE.md`, `COCOS.md`, `PORT.md` and `DIAGNOSTICS.md` of the installed `@egret/migrate` package when you need an option or an error code.

Keep a file `migration-notes.md` beside the output folders, never inside the original project. Write down the source path, the versions, every command with its result, open problems and the next step. Update it after each step. When you take over a migration, read it first and go on from there. After three attempts at the same problem without progress, stop, write down what you tried and ask the user.

## Rewrite a game

Five steps. None of them changes the source folder.

### 1. Read the original

```sh
egret-migrate doctor
egret-migrate study --source ./old-game --out ./study
```

`study` compiles the game and plays it, and `review` plays it again, so `commands.study.ready`, `commands.rewrite.ready` and `commands.review.ready` of `doctor` must be true. What `doctor` says of esbuild and `--with migrate-full` is for `convert` alone. Begin with the `README.md` of the study. Look at the pictures, and serve `original/web` to play the game yourself. Egret 7 draws it there; the pictures show it as its own renderer does.

- "Not reached yet" names the places in the code that the run did not come to. Write steps files that go there, and run `study` again with `--steps` into a new folder. The same files compare the two games later. `PORT.md` describes them under "Compare both games".
- The status `incomplete` means that the sources were read, but the original could not be run. "What stops it from running" names the cause, such as missing classic modules (`--classic-modules`). With `--old`, `study` plays a build that runs. Without a running original there is nothing to compare with: tell the user before you go on.
- An entry `browser` under "What stops it from running" means that no browser could be opened. All that the sources tell is there, and `rewrite` begins the project from it, so go on. Run `study` once more as soon as there is a browser, and give that folder to `review`.

**Done when** the status is `studied`, every screen and window has a picture, and you know the reason for all that is still listed as not reached or missing.

### 2. Begin the new project

```sh
egret-migrate rewrite --source ./old-game --study ./study --out ./new-game --id old-game
```

It writes a Wing project that runs at once and opens with a gallery of every interface. Files are slots under their old names, EXML skins are code in `src/skins`, JSON is tables, DragonBones are skeletons of Egret 7, script libraries and rules that never touched the engine are modules, and the old code stands in `design/original` to be read. Read `design.md` to its end: what came over, what is written anew and in which order, and what to look at.

`--id` takes small letters, digits and hyphens. It is part of every asset address and of the save, so choose it once.

Check both the engine recorded in the project and the one running in Wing. New projects request Engine 7.7.0. Wing 1.9.0 ships with 7.6.0. Select 7.7.0 in Wing and check the generated types before testing. Wing 1.8.0 and 1.8.1 ship with 7.5.0. Use Wing 1.9.0 or newer. Commit the project first. If the stage fails, check `game.mjs` and restore it from Git if replaced.

**Done when** Wing opens the folder, the gallery shows every interface as the pictures do, the type check passes, all that `design.md` lists to look at is settled or noted, and the folder is under Git.

### 3. Write the game

Follow `design/how.md` of the new project, which is `skill/rewrite.md` of the package, or `skill/rewrite-cocos.md`: the rules of a Wing project, tables from the old code to the new, what the old engine really did, and a small common layer that works. In short:

- Write the common layer first: words, events, save, sound, change of screens, windows, the loading screen. Then write the files of `design.md`, in its order and in the places that it names, with the same classes and methods as before.
- For each file, read the old code from top to bottom beside its pictures. Take numbers and words from the tables. Keep rules in modules without the engine, with tests.
- After each module, check the types, run the tests, export the pages, `review` the steps that reach it, look at the pictures, fill in `design/ledger.json`, commit.
- For a large game with several Agents, one writes the common layer. Then each takes whole folders, and every file has one owner.

**Done when** every file in the table of `design.md` is written, and every unit and thing in the ledger says where it went.

### 4. Compare

Record the actual backend for every shader row. Check `direct` and `offscreen` separately where both were observed. A WebGL 2 fallback cannot verify WebGPU. When replacing the gallery, update `FIRST_PICTURES` to name only opening images and keep the fallback to drawing on demand.

```sh
egret-migrate review --study ./study --game ./pages --project ./new-game --steps ./steps/shop.mjs --steps ./steps/battle.mjs --out ./review-1
```

`./pages` holds the web pages that Wing exported. `review` plays the same steps in both games and compares pictures, words, sounds and values, and checks the ledger. Open `index.html`, or read `review.txt`.

- `different`, or a screen that only one of the games shows: find the cause in the code of the new game. If a step failed, read which side it failed on.
- `close`: look at the pictures. Say `close` is fine only when a player would not see the difference.
- Cover the first start with an empty save, every window, a round won and a round lost, settings, another app and back, and an old save. Compare at the design size and in a longer or wider window (`--view 390x844`).

**Done when** the status is `same` or `close` for the steps of every way through the game, the ledger is `complete`, and you have looked at the pictures yourself.

### 5. Go on in Wing

Take out the gallery and the slots that nothing uses. Run Wing's own check of the project. Export web pages, a single HTML file, a mini-game or an app, and start each export: every one has conditions of its own. Apps need the tools of each platform and those that fit the engine of the project. For 7.7.0 check the engine version of the installed kit or desktop player before exporting. For Engine 7.6.0 these are Wing 1.9.0, RSDK 1.3.1 for Android, iOS and HarmonyOS, and desktop player 0.2.1 for computers. A frame holds 8 effects or masks of any shape there and words have no shadow, so look at every screen in the app as well. The [guide to packages](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/wing-mobile-builds.md) has the rest.

**Done when** Wing finds no error, the web pages run in a normal browser without the controlled clock, a copy of a real save opens at the address of the old game or the report says that it does not, and the report is written.

### What the project alone does not settle

- **SDKs of a platform**, such as login, payment, advertising and sharing. Keep the calls in the module that held them. `src/sdk` has the script libraries that came along, and `design.md` names those that have to be written anew. Where the service is not there, let the stand-in answer as that of the original did, and report it. A stand-in must never pretend a login or a payment in what goes to players. Keys and app ids come from the user and stay out of the project.
- **A server.** Compare both games against the user's test server, or give both the same invented answers in the steps. Report which screens were opened without a server.
- **Pictures or sounds that are missing.** `rewrite` leaves an empty slot for a picture that nobody has, and names it in `design.md`. Ask the user for the file. Until it comes, use a plain stand-in and say so in the label of the slot and in the report. New art is the user's decision.
- **Mistakes of the original.** One that is plain to see may be done as it was meant. Write it into the ledger and `design.md`. What changes the balance or the look of the game is the user's decision.

### Never

- Never write a layer that imitates `egret.*`, `eui.*`, `RES.*` or `dragonBones.*`, and never put files of the old engine into the new project.
- Never call finished what was not compared. Name the part instead.
- Never write `done` for something that is not there, and never change steps to make a difference disappear.
- Never pass off a difference that you did not intend as one on purpose.

### When to take another route

- Take `port` when there are no sources, for `rewrite` needs them, or when the user needs the game to run now. The port can serve players while the rewrite goes on.
- Take `convert` for a project that began with it, or at the user's wish.

### Report to the user

State the versions, the commands to repeat the result, how many screens are `same` and `close` at which sizes, the tests, what is different on purpose, what was dropped and why, every stand-in for a service, a picture or a server, and what was not checked, such as phones, exports and other browsers.

## Port a game

Read `compare.json` → `renderer.diagnostics` after playing and redrawing through two memory warnings. Report missing or half-size pages, shader budget warnings and reuploads. Zero samples give no evidence about texture quality. A return after eviction alone is a performance warning.

1. **Play the original.** Serve the runnable web build of the old game and open it. Note how the player reaches each main screen. If only the source is there and nobody can build it, go on without `--old` in the steps below: `compare` then checks Egret 7 against the project's own renderer. Say in the report that no original was compared. If the game starts on neither side, there is nothing to check. Tell the user what is missing.
2. **Check the tools.** Run `egret-migrate doctor`. `commands.port.ready` and `commands.compare.ready` must be true. Install what `needs` names.
3. **Port.** Run `egret-migrate port --source <old project> --out <new folder>`.
   - On `PORT_REFUSED`, settle every entry of `details.problems`, then run it once more. All problems are listed at once.
   - Do not edit game code to get past an entry unless it names a file with an error in it. The usual causes are missing classic modules, a missing compiler or a page that starts the game in its own way.
   - Read `notes`. Each one is a fact about this project that you may have to act on, such as a build step of its own.
   - Read `game.typeErrors` and `game.firstTypeErrors` in `port.json`. They do not stop a port. Compare them with what the old compiler reported, if you know it.
4. **Compare without steps.** Run `egret-migrate compare --ported <new folder> --old <runnable old build> --out <compare folder>`. This shows whether both games start and look the same on the first screens.
5. **Write the steps.** List the scenes and panels in the project. Write a steps file that reaches all of them, and add: the first start with an empty save, one full round with a win and one with a loss, buying or upgrading, changing settings, and closing and reopening with the save (`reload()`). While something moves, take a picture every frame or two. Record money, score and level with `state`. Put `await` in front of every call.
   - If the game stops at the login of its server, do not give up on the screens behind it. Find the functions that open them and call them with `evaluate`, with data you make up. Put each screen in a `part` of its own:

     ```js
     await player.part('bag', async () => {
       await player.evaluate(() => window.BagPanel.open([{ id: 1, count: 3 }]));
       await player.step(30);
       await player.shot('bag');
     });
     ```

     State in the report which screens were opened this way, and that no server was involved.
6. **Compare with the steps** at the design size, at two phone sizes (`--view 390x844 --density 3` and `--view 412x892 --density 2.625`) and at the widest size the game supports. Name even sizes: Egret 5 makes its canvas even, so an odd window gives the two games stages of other sizes. WeChat mini games and many phones have WebGL 2 only: compare once more with `--backend webgl2`. Look at the pictures yourself, not only at the status: two black pictures are also the same.
7. **Work through what differs.**
   - `different`: open `index.html` of the comparison and look at the marked pixels. Then find the display object they belong to. If only one side has the picture or value, read `failures` first: its steps stopped.
   - `unsteady`: the original does not repeat itself. Find what ignores the clock, such as a video or a server's answer, and leave it out of that picture.
   - `covered`: the classic renderer showed the stage at that moment. The player sees the right picture, but Egret 7 was not checked. Wait a second or two in the steps first. If the picture stays covered, look at `renderer.reasons`: `pictures` and `canvas-size` mean that the screen holds more than Egret 7 draws in one frame at this size. Compare it at a smaller density, and report the screen.
   - `incomplete`: read `notes` in `compare.json`. A failed step is an error in the steps file more often than in the game.
8. **Build the release** with `port --release` into another folder and compare it with a release build of the original. Without one, leave out `--old`. Check that both use the same frame rate: `data-frame-rate` in the page. A debug page and a release page may differ there, and whatever moves by a step each frame then runs at another speed.
9. **Check it live.** Serve the release and play it in a normal browser without the controlled clock. `window.egret7.status.shown` must be `egret7`, and `errors` must be 0. Where `shown` stays `classic`, `reasons` says why. Open a copy of a real save at the address the live game uses.

### Done means

- `port.json` belongs to the current sources, and its notes are settled or reported.
- Every scene and panel on your list has a picture whose status is `same` or `close`.
- `against` is `build` in the comparisons you report, or the report says that no original was compared.
- No `different` picture and no failed step is left. Each `covered` and each `unsteady` picture has a stated reason, and no screen is `covered` at every size.
- Values from `state` and the sounds are equal, and the port has no new console errors.
- A save of the original opens in the port.

### Limits for yourself

- Never edit files in the port, and never change a picture or a status by hand. Change the project or report a defect.
- Never call a game finished while a part was not compared. Name the part instead.

### Report to the user

State the versions, the commands to repeat the result, how many pictures were compared at which sizes with the largest difference, what the classic modules in the port are and how large they are, what was not checked, and the limits: the result is still an Egret 5 project and a web game, and it cannot run in Egret 7's native players, its desktop host or mini-game packages. Developing it further with Egret 7 takes a rewrite.

## The convert route

Run `inspect --source <project> --target-host web --engine <egret2d.mjs>`. Check `routes.targetHost` for missing or uncertain `CustomFilter` support and page dimensions. Recheck `engineReview.hosts` after atlas splitting. For the old Android adapter run `inspect --source <project> --target-host legacy-android` separately. Its 223 PNG bindings, 1,048,576 pixels per page and lack of custom filters apply only to `openLegacyAndroid`.

Read the installed English or Chinese Egret Migrate guide for the selected CLI version. Resolve the source folder and a fresh output folder.

Migrate 1.7.1 targets Engine 7.7.0 by default. Run `egret-migrate doctor` to check which local build it found. To select a different build, pass `--engine ./egret2d.mjs` to `doctor`, `inspect`, `convert`, `port`, `study` or `review`. Omit this option on `rewrite`.

To use one build for both rewritten interfaces and converted display features, select `--with migrate-full,display,skin`. Check that `engine.features.skinUi` is true in `doctor`. The `display` entry alone does not supply `createSkinUi`.

Read `engine.features.display` in `doctor` and `routes.targetHost.display` in `inspect`. Build with `--with migrate-full,display` for optional display exports. Compare order, click targets on overlaps and transparent pixels, cache invalidation and stage reentry. On 7.5 or a reduced build, clicks may fall back to geometry. Keep synchronous `drawToTexture`. Use `drawToTextureAsync` explicitly only in Web code that can await a snapshot of a node bound to this engine. Optional display hints remain advisory under `--strict-api`. Check `engineReview.hosts.web.pending` separately.

Default to Egret 7.7.0 for new projects. Read `engine.version` and `engine.sha256` from `doctor`. Automatic discovery only selects local `egret2d.mjs` or `@egret/2d` builds marked 7.7.0. To use another build, name it with `--engine` or `EGRET_MIGRATE_ENGINE` and give its version, for example `--engine ./egret2d-7.4.0.mjs --engine-version 7.4.0`. If the target is missing, supply a matching bundle or install `@egret/2d@7.7.0`. Match both values against `target.version` and `target.sha256` in `conversion.json` after conversion. `rebuild` keeps the pinned engine. Preserve previous results and rerun the same scenario and save checks on the new engine.

Rebuilds pinned to 7.3.2, 7.4.0, 7.5.0 or 7.6.0 still support qualifying standalone RES KTX2 images. When upgrading to 7.7.0, keep the old directory and compare project IDs. Save progress in the old game, then load it in the upgraded game using the same browser profile, scheme, host and port.

Start by checking environment readiness with `egret-migrate doctor` (which looks for local `egret2d.mjs` / `@egret/2d`, `esbuild`, `playwright` or `playwright-core`, and `qrcode-generator` and checks for export names associated with `--with migrate-full` optional subsystems). When an original browser release exists, play a complete route first and record how to reach it, the input that changes the outcome, the visible result, and what persists after reopening.

For the Egret 5.0.14 EraserSanGuoSha lobby, follow the installed guide's `--profile eraser-lobby` route with the unmodified repository root. Compare two browser sessions on the original server. Record the actual selected room, join action and server-confirmed match start. For a playable two-seat table choose `--profile eraser-table`, compare per-seat moves and HP through the server's winner announcement and next deal, and report disconnection behavior separately.

### DragonBones migration

For projects declaring dragonBones, pass `--auto-bones` to both inspection and conversion. Review `original.bones[].playback` in `conversion.json` per RES triple. Use a reviewed `--bones` map for ambiguous names. Keep the original inputs and any `compat` reason. Set `"compatibilityOnly": true` for a single mapped rig when comparison calls for the previous player. Never discard unsupported tracks. For `bones7`, verify the generated skeleton, atlas, page and player hashes with `verify`. Check poses, slot order, event counts, fades, loop seams, restart and save restoration against the old build. Report visual differences separately from gameplay checks. Rebuild changed outputs before verifying again.

For `bones7`, expect Bones 7.1.2 on new conversions. Its three core files match 7.1.0 and 7.1.1 byte for byte. Verify old reports against their recorded hashes. Reconvert from the original to recover solid CSS backdrops. Compare additive effects, tint on rotated attachments and transparent edges at the same pose and viewport.

Migrate 1.3.0 converts slot colours with the classic Egret 5 transform. Flashes match Egret 5 on every texel and other tints come close, but plain multiplied tints differ from earlier conversions. Review each `MIGRATE_DRAGONBONES_TINT_CLAMPED` finding, a slot whose multiplier plus offset passes full scale, and compare its mid tones with the old build. Easing curves of several segments now play every segment. A malformed curve is refused with `MIGRATE_DRAGONBONES_UNSUPPORTED`, naming the animation and frame; correct the source data with its owner. A game converted before 1.3.0 keeps its earlier colours and first-segment curves until it is converted again.

On Web, check `region` by default. With smoothing and a matching atlas that passes the single-binding, rotation and transparent-border checks, Egret 7.2.7 and later can use `page` with `linear-srgb` on shared WebGL2 and WebGPU. Expect `linear` on 7.2.6 and `nearest` with `pixel-crisp`. For native playback require `region` with `linear` or `nearest` even on padded pages. Check native frames separately.

### Prepare a classic project with Migrate 1.7.1

- Check `adapters` in `gap-report` for modules and repeated calls needing host work. Resolve them before strict conversion. For semantic checks use the original `lib/typescript.js` from a separate `typescript@5.9.3` installation. The CLI verifies its SHA-256 before loading.
- If a supported 5.0.15, 5.1 or 5.2 project lacks `manifest.json`, pass `--auto-source-order` with `--typescript` to `gap-report`, `inspect` and `convert`. Check `sourceOrderPlan.ordered` against actual startup. For a cycle or ambiguous order, switch to an explicit `--source-order <order.json>`.
- Test inline skin parts before stage entry and creation callbacks after entry. With `--typescript`, use anonymous EXML literals or same-file constants for recognized EUI `.skinName` assignments. Adapt interpolated or fetched XML separately.
- For a standalone Web image declared as RES `image`, check the lowercase `.ktx2` extension, the 7.7.0 bundle’s KTX2 support and a single 2D sRGB UASTC 4×4 level. For images with alpha, verify premultiplied colours and the premultiplied flag. Resolve `gap-report` and `convert` findings for invalid or renamed files and atlas pages. Compare source and output bytes. Check the `ktx2` inventory in `conversion.json`. Only projects using these images need the verified Basis Universal 2.50 JS, WASM, `LICENSE.txt` and `NOTICE.txt` in `web/basis/`. Serve over HTTP or HTTPS, allow `blob:` workers in the CSP and check decoding and transparent edges in the browser. Container checks alone cannot verify display. Migrate does not encode PNGs into KTX2. Keep PNGs for atlases, fonts, pixel reads and native targets.
- For a PNG carrying `caBX`, check the Web texture limits on 7.7.0 and on rebuilds pinned to 7.2.6, 7.2.7, 7.3.0, 7.3.1, 7.3.2, 7.4.0, 7.5.0 or 7.6.0. A displayable PNG may have one nonempty `caBX` before its first `IDAT` and must pass all chunk CRC checks. Compare the SHA-256 of the source, editable and Web copies. Display success does not authenticate credentials. Handle targets earlier than 7.2.6 and images needing re-encoding separately.
- Review `issues.assets` before opting into `--allow-legacy-srgb` on `gap-report` and `convert`. Only recognized historical sRGB profiles qualify. Re-export other unsupported profiles, compare colors and retain `resourceTransforms`. Rebuilds and upgrades keep recorded order inference, strict checks and historical sRGB approval.

### Convert and verify

1. Run `egret-migrate doctor [--cwd <workspace>] [--engine <egret2d.mjs>]` and `egret-migrate gap-report --source <old-project> [--merge-manifests] [--auto-bones] [--max-sources 4095]`.
   - `gap-report` requires **no proprietary Egret 5 compiler**: it scans all TypeScript sources, EXML skins, `.res.json` manifests, and DragonBones triples, reporting exact `file:line:column`, `suggestedAction`, and `egret7Equivalent` entries for any non-ported host or shader APIs (such as `egret.Geolocation`, `egret.Video`, or `egret.CustomFilter`), plus auto-discovered `--bones` triples (`discoveredBones`).
   - Run `egret-migrate inspect --source <old-project>` (adding `--merge-manifests`, `--extra-assets <json>`, `--auto-bones`, or `--max-sources <1..4095>` when needed) and check `routes.web.status` and `routes.web.apiReview` separately. A lexical scan cannot establish complete behavior.
2. Run `egret-migrate convert --source <old-project> --out <new-project>` (passing `--engine`/`--engine-version`/`--esbuild` explicitly or letting zero-config discovery resolve them, plus `--merge-manifests`, `--extra-assets`, `--bones` or `--auto-bones`, `--max-sources`, and optional `--preset classic-parity`).
   - Conversion automatically rewrites `const enum` declarations and injects `egret.registerClass(...)` metadata for `getDefinitionByName` / `egret.is` reflection, converts multi-page/text/XML/JSON BMFonts, `.res.json` & spritesheet `scale9grid` and rotated frames, `particle.GravityParticleSystem`, supported EUI controls & layouts, multi-filter chains (`ColorMatrixFilter`, `BlurFilter`, `GlowFilter`, `DropShadowFilter`), and DragonBones curves/events/fades/tints without loading legacy runtimes.
   - If TypeScript compilation or skin parsing reports an error, follow the exact `src/*.ts:line` or `*.exml:line:column` span in the error payload to repair an editable copy. Retry `convert` after a failed first conversion. Only use `egret-migrate rebuild --source <editable-copy> --out <new-build>` on a completed conversion with `conversion.json`.
3. For dynamic EUI screens, replace bound models, switch states in both directions, mutate `ArrayCollection`s, test `Scroller` inertia and virtual `List`/`TileLayout` rows, and verify DragonBones `EventObject` callbacks, crossfades, and slot attachments.
4. Run `egret-migrate verify --converted <new-project> --scenario <scenario.mjs> --out <evidence-dir>` (include `--old <working-old-index.html>` for side-by-side baseline comparison, or omit `--old` when verifying a source-only project through the five ordered gameplay checkpoints: `first-action`, `round-finished`, `restart`, `first-action-after-restart`, `save-restored`).
5. Synthesize an upgraded Egret 7 player experience with `egret-migrate upgrade --source <verified-project> --out <upgraded-project> --preset hd-smooth|pixel-crisp|mobile-ergonomic` (preserving the exact `projectId` save namespace while unlocking WebGPU-first `backend: 'auto'`, DPR 2× HiDPI crispness or integer pixel scaling, hardware texture sampling, static layer caching, 44px ergonomic mobile touch targets, and live DOM ARIA semantics projection for assistive tools and browser agents), then re-verify with `egret-migrate verify` and optionally launch LAN/QR mobile testing via `egret-migrate preview --run <evidence-dir> --address <LAN-IPv4>`.

Query `egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput` with the actual version and API. Check the required modules and host features. For alias-heavy sources pass `--typescript <trusted typescript@5.9.3 lib/typescript.js>` to gap-report, inspect and convert. Read diagnostics and selected script findings separately. Repeat the flag for rebuild and upgrade. Strict API checks persist. Verify TabBar and ViewStack selection after inserting or removing a page. Compare the unmodified project and each adapted copy separately. Retain the full browser inventory, including `legacy-layout.json` when present. Report external SDKs, source edits and the last verified gameplay step.

For a 7.7.0 target, confirm the exact bundle and its optional ports. Use `convert --strict-api` to stop on reported API or engine gaps. To update an earlier conversion, use `upgrade --engine <egret2d.mjs> --engine-version 7.7.0` with the source and a fresh output directory. Omit visual flags to preserve its settings. Check project ID, both digests and live saves. Capture one named picture per checkpoint in the shared scenario. Review `comparison.json` and use `verify --old <index.html> --max-changed <0..1>` only with a reviewed threshold. Report untested or missing functionality.

A successful migration delivers an editable Egret 7 project, a Web build with its runtime files, verified gameplay checkpoints, and optional Egret 7 experience upgrades. If a dependency, source, permission, or external server is unavailable, retain existing artifacts and report the exact stopping point. Keep sources and reports local unless the user authorizes distribution.

For an unfamiliar project with native targets, also inspect `routes.web.nextAction`, `routes.android.nextAction`, and `routes.hostUsage` from `egret-migrate inspect`. See [the two-route intake](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.md#inspect-both-routes-before-choosing-a-target).
