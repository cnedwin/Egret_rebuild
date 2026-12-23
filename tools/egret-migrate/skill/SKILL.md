---
name: egret-migrate
description: Move classic Egret 5 web games to Egret 7.4.0 with the local Egret Migrate CLI, then prove frame by frame that they look and play as before. Use for Egret 5 migration, porting, upgrade and migration reports.
---

# Move an Egret 5 game to Egret 7

## Choose the route

- **`port` is the default.** The project's code, skins, resources and Egret 5 modules stay as they are, and Egret 7 draws the stage. Use it whenever the game has to look and play as before.
- **Tell the user what a port is before you start.** It keeps the old game running and stays an Egret 5 project: changes are made in the old sources, which are then ported again. Wing and the exports to mini-games, native apps and the desktop do not take it. If the user wants to go on developing the game with the tools of Egret 7, say that this needs `convert` or a rewrite, and let the user choose.
- **`convert`** rewrites the sources onto Egret 7 display objects. Use it only when the user asks for an Egret 7 project without the classic modules, or to go on with a project that has a `conversion.json`. It takes a limited set of APIs, and text, layout and timing can differ. Its steps are under [The convert route](#the-convert-route).

Read `PORT.md` and `DIAGNOSTICS.md` of the installed `@egret/migrate` package when you need an option or an error code.

## Port a game

Keep a file `migration-notes.md` beside the output folder, never inside the original project. Write down the source path, the versions, every command with its result, open problems and the next step. Update it after each step. When you take over a migration, read it first and go on from there.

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
6. **Compare with the steps** at the design size, at two phone sizes (`--view 390x844 --density 3` and `--view 411x757 --density 2.625`) and at the widest size the game supports. Look at the pictures yourself, not only at the status: two black pictures are also the same.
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

- After three attempts at the same problem without progress, stop. Write down what you tried and ask the user.
- Never edit files in the port, and never change a picture or a status by hand. Change the project or report a defect.
- Never call a game finished while a part was not compared. Name the part instead.

### Report to the user

State the versions, the commands to repeat the result, how many pictures were compared at which sizes with the largest difference, what the classic modules in the port are and how large they are, what was not checked, and the limits: the result is a web game, and it cannot run in Egret 7's native players, its desktop host or mini-game packages.

## The convert route

Read the installed English or Chinese Egret Migrate guide for the selected CLI version. Resolve the source folder and a fresh output folder.

Default to Egret 7.4.0 for new projects. Read `engine.version` and `engine.sha256` from `doctor`. Automatic discovery only selects local `egret2d.mjs` or `@egret/2d` builds marked 7.4.0. Use `--engine` or `EGRET_MIGRATE_ENGINE` to select another build explicitly. If the target is missing, install `@egret/2d@7.4.0` or supply a matching bundle. Match both values against `target.version` and `target.sha256` in `conversion.json` after conversion. `rebuild` keeps the pinned engine. Preserve previous results and rerun the same scenario and save checks on the new engine.

Rebuilds pinned to 7.3.2 still support qualifying standalone RES KTX2 images. When upgrading to 7.4.0, keep the old directory and compare project IDs. Save progress in the old game, then load it in the upgraded game using the same browser profile, scheme, host and port.

Start by checking environment readiness with `egret-migrate doctor` (which looks for local `egret2d.mjs` / `@egret/2d`, `esbuild`, `playwright` or `playwright-core`, and `qrcode-generator` and checks for export names associated with `--with migrate-full` optional subsystems). When an original browser release exists, play a complete route first and record how to reach it, the input that changes the outcome, the visible result, and what persists after reopening.

For the Egret 5.0.14 EraserSanGuoSha lobby, follow the installed guide's `--profile eraser-lobby` route with the unmodified repository root. Compare two browser sessions on the original server. Record the actual selected room, join action and server-confirmed match start. For a playable two-seat table choose `--profile eraser-table`, compare per-seat moves and HP through the server's winner announcement and next deal, and report disconnection behavior separately.

### DragonBones migration

For projects declaring dragonBones, pass `--auto-bones` to both inspection and conversion. Review `original.bones[].playback` in `conversion.json` per RES triple. Use a reviewed `--bones` map for ambiguous names. Keep the original inputs and any `compat` reason. Set `"compatibilityOnly": true` for a single mapped rig when comparison calls for the previous player. Never discard unsupported tracks. For `bones7`, verify the generated skeleton, atlas, page and player hashes with `verify`. Check poses, slot order, event counts, fades, loop seams, restart and save restoration against the old build. Report visual differences separately from gameplay checks. Rebuild changed outputs before verifying again.

For `bones7`, expect Bones 7.1.2 on new conversions. Its three core files match 7.1.0 and 7.1.1 byte for byte. Verify old reports against their recorded hashes. Reconvert from the original to recover solid CSS backdrops. Compare additive effects, tint on rotated attachments and transparent edges at the same pose and viewport.

Migrate 1.3.0 converts slot colours with the classic Egret 5 transform. Flashes match Egret 5 on every texel and other tints come close, but plain multiplied tints differ from earlier conversions. Review each `MIGRATE_DRAGONBONES_TINT_CLAMPED` finding, a slot whose multiplier plus offset passes full scale, and compare its mid tones with the old build. Easing curves of several segments now play every segment. A malformed curve is refused with `MIGRATE_DRAGONBONES_UNSUPPORTED`, naming the animation and frame; correct the source data with its owner. A game converted before 1.3.0 keeps its earlier colours and first-segment curves until it is converted again.

On Web, check `region` by default. With smoothing and a matching atlas that passes the single-binding, rotation and transparent-border checks, Egret 7.2.7 and later can use `page` with `linear-srgb` on shared WebGL2 and WebGPU. Expect `linear` on 7.2.6 and `nearest` with `pixel-crisp`. For native playback require `region` with `linear` or `nearest` even on padded pages. Check native frames separately.

### Prepare a classic project with Migrate 1.5.0

- Check `adapters` in `gap-report` for modules and repeated calls needing host work. Resolve them before strict conversion. For semantic checks use the original `lib/typescript.js` from a separate `typescript@5.9.3` installation. The CLI verifies its SHA-256 before loading.
- If a supported 5.0.15, 5.1 or 5.2 project lacks `manifest.json`, pass `--auto-source-order` with `--typescript` to `gap-report`, `inspect` and `convert`. Check `sourceOrderPlan.ordered` against actual startup. For a cycle or ambiguous order, switch to an explicit `--source-order <order.json>`.
- Test inline skin parts before stage entry and creation callbacks after entry. With `--typescript`, use anonymous EXML literals or same-file constants for recognized EUI `.skinName` assignments. Adapt interpolated or fetched XML separately.
- For a standalone Web image declared as RES `image`, check the lowercase `.ktx2` extension, the 7.4.0 bundle’s KTX2 support and a single 2D sRGB UASTC 4×4 level. For images with alpha, verify premultiplied colours and the premultiplied flag. Resolve `gap-report` and `convert` findings for invalid or renamed files and atlas pages. Compare source and output bytes. Check the `ktx2` inventory in `conversion.json`. Only projects using these images need the verified Basis Universal 2.50 JS, WASM, `LICENSE.txt` and `NOTICE.txt` in `web/basis/`. Serve over HTTP or HTTPS, allow `blob:` workers in the CSP and check decoding and transparent edges in the browser. Container checks alone cannot verify display. Migrate does not encode PNGs into KTX2. Keep PNGs for atlases, fonts, pixel reads and native targets.
- For a PNG carrying `caBX`, check the Web texture limits on 7.4.0 and on rebuilds pinned to 7.2.6, 7.2.7, 7.3.0, 7.3.1 or 7.3.2. A displayable PNG may have one nonempty `caBX` before its first `IDAT` and must pass all chunk CRC checks. Compare the SHA-256 of the source, editable and Web copies. Display success does not authenticate credentials. Handle targets earlier than 7.2.6 and images needing re-encoding separately.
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

For a 7.4.0 target, confirm the exact bundle and its optional ports. Use `convert --strict-api` to stop on reported API or engine gaps. To update an earlier conversion, use `upgrade --engine <egret2d.mjs> --engine-version 7.4.0` with the source and a fresh output directory. Omit visual flags to preserve its settings. Check project ID, both digests and live saves. Capture one named picture per checkpoint in the shared scenario. Review `comparison.json` and use `verify --old <index.html> --max-changed <0..1>` only with a reviewed threshold. Report untested or missing functionality.

A successful migration delivers an editable Egret 7 project, a Web build with its runtime files, verified gameplay checkpoints, and optional Egret 7 experience upgrades. If a dependency, source, permission, or external server is unavailable, retain existing artifacts and report the exact stopping point. Keep sources and reports local unless the user authorizes distribution.

For an unfamiliar project with native targets, also inspect `routes.web.nextAction`, `routes.android.nextAction`, and `routes.hostUsage` from `egret-migrate inspect`. See [the two-route intake](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.5.0/tools/egret-migrate/README.md#inspect-both-routes-before-choosing-a-target).
