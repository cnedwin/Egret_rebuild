# Egret Migrate

English | [简体中文](README.zh-CN.md)

Egret Migrate is a local command-line tool and agent skill that turns classic Egret 5 web games and 2D games of Cocos Creator 3.8 into Egret 7 games. Keep the old project and its runnable browser build alongside the new one.

## Have a whole game rewritten with one command

Install [Node.js](https://nodejs.org) 26 or newer, [Git](https://git-scm.com) 2.34 or newer and one coding agent: Claude Code, Codex or WorkBuddy. The desktop app of ChatGPT or Claude is enough as well, because it brings Codex or Claude Code along. Then run this in the folder of the old project:

```sh
npx --yes @egret/migrate@1.7.1 auto
```

If Windows says that running scripts is disabled, write `npx.cmd` in place of `npx`, or use the Command Prompt.

It plays the original by itself, has the agents of your computer write the game anew as a project of Egret 7 for Wing, and then plays the same steps in both games until they agree. You can watch in the browser, and play both games there at the end. The new project goes beside the old one, which is not changed. A small game takes about an hour and a large one several hours, on the allowance of your own agent. If you only want to rewrite a game, you need not read any further. [Have a whole game rewritten](AUTO.md) tells what happens on the way, what the page shows, and the options.

A game of Cocos Creator needs a build for the web beside its sources. [Rewrite a game of Cocos Creator 3.8](COCOS.md) tells how to make one, and what comes over.

## Choose a route

Migrate 1.7.1 targets Engine 7.7.0 by default. `auto`, `guard` and `web` bring the engine along. The other commands take the one that you provide: `egret-migrate doctor` tells which local build it found. To select a different build, pass `--engine ./egret2d.mjs` to `doctor`, `inspect`, `convert`, `port`, `study` or `review`. Omit this option on `rewrite`.

To go step by step yourself, or only to have the old game run again, there are three routes:

| | `rewrite` | `port` | `convert` |
| --- | --- | --- | --- |
| Choose it when | You want to go on developing the game | The old game has to run again soon and will hardly change | You go on with an earlier conversion |
| What happens | Pictures, sounds, data, interfaces and skeletons come over by rule. You or a coding agent write what the game does anew, with the original beside it | The project stays as it is. Egret 7 draws the stage in place of the classic renderer | The old sources are moved by rule onto Egret 7 display objects and its project store |
| What it takes | Web projects with their sources, for Egret 5.1.0 to 5.4.1 or Cocos Creator 3.8 in 2D, and programming work | Web projects and published web builds for Egret 5.1.0 to 5.4.1, with their own modules and third-party libraries | Projects that use only the supported APIs, skins and resources |
| Does it look and play as before | `review` compares both games screen by screen and lists what is still missing | Yes, and `compare` checks it picture by picture | Closely. Text, layout and timing can differ |
| What you get | An Egret 7 game as a project of Wing | A web game that still contains the classic modules | An editable Egret 7 project without them |
| Changing the game later | Edit the new project, in Wing or in its code | Edit the old project and port it again. Wing and the exports to mini-games, native apps and the desktop do not take a port | Edit the new project |
| Guide | [Rewrite an Egret 5 game](REWRITE.md), [a game of Cocos Creator](COCOS.md) | [Port an Egret 5 game](PORT.md) | [The convert route](#the-convert-route) |

To rewrite a game yourself, start with `study` and `rewrite`:

```sh
npm install --save-dev --save-exact @egret/migrate@1.7.1 @egret/2d@7.7.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
npx egret-migrate study --source ./old-game --out ./study
npx egret-migrate rewrite --source ./old-game --study ./study --out ./new-game
```

`study` reads the original and plays it. `rewrite` begins a project that you can open in Wing, with every interface of the old game in it. Then you write what the game does, and `review` compares the two screen by screen. [The guide](REWRITE.md) goes through each step, and the [skill](#use-with-an-agent) lets a coding agent do the work.

[Diagnostics](DIAGNOSTICS.md) explains every error code.

## The convert route

Check the bundle and the intended host before converting.

```sh
npx egret-migrate doctor --engine ./egret2d.mjs
npx egret-migrate inspect --source ./old-game --target-host web --engine ./egret2d.mjs
npx egret-migrate inspect --source ./old-game --target-host legacy-android
```

Read `routes.targetHost`. A status of `blocked` names a limit that the project exceeds. For `review-required`, resolve the entries in `pending`. A result of `within-limits` covers only the checks listed. The inspector reads the Web bundle without executing it. When the selected code uses `egret.CustomFilter`, conversion requires evidence of the public filter, the display setter and the compiler in this build. A version number alone cannot confirm those features. The default scan uses lexical rules. For complex types, nested destructuring or shadowed names, pass `--typescript` to both `inspect` and `convert`, then review dynamic access.

Inspect counts the original resource pages. Check `engineReview.hosts` in the conversion report for the pages after movie atlas conversion. For Web, check how many pages appear **in one frame** when the project holds over 64. The old `openLegacyAndroid` adapter accepts PNG bindings numbered 1–223, up to 4,096 pixels per edge and 1,048,576 pixels per page. It lacks `CustomFilter`. These limits apply only to this adapter. Check other RSDK players individually.

`convert` is for supported classic Egret 5 Web 2D source projects. It uses the Egret 7 project store and the existing browser verifier. When it refuses a project, `port` usually takes it without changes.

## Check the display features of a converted project

The standard `@egret/2d@7.7.0` bundle and the Studio preset on its own both omit the optional `display` entry. Run these commands in the folder where you installed `@egret/migrate@1.7.1` above. Set `ENGINE_ROOT` to the absolute path of the built engine checkout at tag `v7.7.0` and `ESBUILD` to the absolute path of the installed esbuild module. Use the engine checkout only to package the bundle. It still contains Migrate 1.7.0.

```sh
OUT="$PWD/engine77"
(cd "$ENGINE_ROOT" && node tools/pack-single-file.mjs --esbuild "$ESBUILD" --version 7.7.0 --with migrate-full,display --out "$OUT")
MIGRATE=./node_modules/@egret/migrate/bin.mjs
node "$MIGRATE" doctor --engine "$OUT/egret2d.mjs"
node "$MIGRATE" inspect --source ./old-game --auto-bones --target-host web --engine "$OUT/egret2d.mjs"
node "$MIGRATE" convert --source ./old-game --auto-bones --esbuild "$ESBUILD" --engine "$OUT/egret2d.mjs" --engine-version 7.7.0 --out ./converted77
```

The example matches DragonBones files by resource name. If the names do not match, supply a mapping with `--bones`.

To use one build for both rewritten interfaces and converted display features, select `--with migrate-full,display,skin`. Check that `engine.features.skinUi` is true in `doctor`. The `display` entry alone does not supply `createSkinUi`.

Read `engine.features.display` for the exports in this file. Direct calls, assignments and EXML can add hints to `routes.targetHost.display` and `engineReview.hosts.web.display`. Verify dynamic access and the actual images in play. These checks cover the Web bindings created by `convert`. A rewrite uses the APIs of its chosen engine directly. Optional display hints remain advisory under `--strict-api`. Check `engineReview.hosts.web.pending` separately.

| Egret 5 behavior | What to check on 7.7 | 7.5 or a bundle without display |
| --- | --- | --- |
| `sortableChildren`, `zIndex`, `sortChildren()` | Check overlapping buttons before and after a frame. Ties keep the last committed order. Explicit sorting is immediate. | The bridge changes child indices when sorting. |
| `Bitmap.pixelHitTest` or an EXML Image | Test a transparent hole and an opaque pixel after scaling and changing the picture. A manual hit area takes priority. | Pointer picking uses geometry. An explicit `hitTestPoint(x,y,true)` can still test a readable bitmap. |
| `cacheAsBitmap` | Stable eligible panels reuse their drawing. Changes and ineligible panels draw live. Check hits, removal and reentry. | The existing isolation boundary remains. |
| Frame listeners | `observeDisplay` stops tracking on disposal. Leaving the stage does not end a listener. | The classic cleanup path remains. |

Pixel masks need a single readable RGBA page and local dimensions up to 4,096 per side. Compressed, tiled or unreadable images can fall back to geometry with `LEGACY_WEB_PIXEL_HIT_UNAVAILABLE`. Verify hit targets separately from the picture.

`RenderTexture.drawToTexture` keeps its synchronous raster path. For an explicit Web GPU snapshot in adapted code, use `await texture.drawToTextureAsync(sprite, rect, 1)` on a bundle with `createRenderTexture2D`. This Migrate extension reads pixels back for `getPixel32`, `toDataURL` and bitmap reuse. Use a node already bound to this engine. A node removed from this stage remains eligible. The call waits for an idle host when available. Use it for occasional captures within 2,048 pixels per side. Existing crops outside a smaller snapshot disappear until they fit again. Check the boolean result and handle rejection. Failure keeps the previous successful picture. Dispose the texture when done. A missing snapshot entry rejects with `LEGACY_TEXTURE_SOURCE_UNSUPPORTED`.

Migrate 1.7.1 targets Egret 7.7.0 by default for new conversions in the CLI and agent skill. Automatic discovery only selects local `egret2d.mjs` or `@egret/2d` builds marked 7.7.0. Use `--engine` or `EGRET_MIGRATE_ENGINE` to select another build and give its version, for example `--engine ./egret2d-7.4.0.mjs --engine-version 7.4.0`. `rebuild` keeps the pinned engine. To change it, follow the [migration checks](#check-an-egret-770-migration) with `upgrade` and retest gameplay and saves in a fresh directory.

Rebuilds pinned to 7.3.2, 7.4.0, 7.5.0 or 7.6.0 still support qualifying standalone RES KTX2 images. When upgrading to 7.7.0, keep the old directory and compare project IDs. Save progress in the old game, then load it in the upgraded game using the same browser profile, scheme, host and port.

An optional local package, `@egret/legacy`, exposes the browser bindings under `@egret/legacy/web` and the DOM-free packet codec under `@egret/legacy/protocol`. From a source checkout, install it with `npm install ./tools/egret-migrate`. Generated games already include these bindings. Read the [packet guide](compat/README.md) for wire types and limits.

## Classic soundtracks and resource counts

Declare a local WAV, MP3 or Ogg file with RES type `sound`. After `RES.loadConfig`, a call to `await RES.getResAsync("music")` returns the soundtrack. Call `sound.play(0, 1)` to play it once and listen for `egret.Event.SOUND_COMPLETE` on the **returned channel**. The channel accepts volume from 0 to 1. Switching tracks or calling `stop()` retires the old channel. Destruction returns the media resource. The browser streams the file with its media element and requires a user gesture where autoplay is restricted. The Android player reads a declared, uncompressed APK asset with MediaPlayer. One soundtrack can play per view. The Android position uses the native position sampled after preparation or resume and advances with the foreground clock. Android codec availability depends on the device.

`RES.profile()` logs and returns an immutable count of declarations, groups, URL aliases, ready and pending resources, and active and queued reads. The host supplies browser label or native text-page counters. One generated one-second WAV produced exactly one natural completion on Windows Edge 158 with both 5.3.10 and the migrated host, and on Galaxy Z Fold7 with trimmed V8. Stopping and replacing channels produced no completion, the returned event target matched the playing channel, and the loaded resource count fell from one to zero after release. These tests check events and ownership. Audio quality requires a listening test.

## Classic display filters

A `CustomFilter` keeps its source: `rewrite` writes each into `src/shaders/`, `convert` hands it to the `CustomFilter` of Egret 7.5.0 or later, and `review` compares both sides at several moments. See [Shaders](REWRITE.md#shaders).

Assign one `egret.ColorMatrixFilter` to a display object's `filters` array. The browser adapter uses the existing shared effect group for the complete subtree. A 4×5 matrix uses four channel coefficients and a byte-scale offset per output row. Setting the filter's `matrix` property updates every attached node. Assign `null` or `[]` to clear the converted matrix and return its targets to the host. Pre-existing masks and blur settings stay on the node. The shared host's existing effect-group limits apply.

A Windows Edge 158 check ran the [synthetic panel and image](../../tests/fixtures/migrate-editor/filters.js) in both the original 5.3.10 WebGL player and the converted WebGL2 renderer. Their sampled opaque red pixels changed from `(255,0,0,255)` to `(0,32,255,255)` and back after clearing the matrix. The converted resource retired successfully. The Web adapter accepts a blur radius from 0 to 8 per axis, and glow or drop-shadow blur from 0 to 16 per axis. It averages the two axes. Unequal radii can change the appearance, so compare the result on screen. Oversized radii report `LEGACY_FILTER_RADIUS_UNSUPPORTED`. The migrated Android adapter checks `services.capabilities.subtreeEffects`. An EGR6 host can apply one color matrix to a subtree. Older frame protocols report `LEGACY_ANDROID_FILTER_UNSUPPORTED`. The original Egret 5 Android binding has its own compatibility surface.

## Text entry in migrated controls

A classic `egret.TextField` with `type = egret.TextFieldType.INPUT` and an `eui.EditableText` share the same editing session. Set `inputType = egret.TextFieldInputType.TEL`, `restrict = '0-9'` and `maxChars = 3` for a quantity. A tap or `setFocus()` opens the editor when the field is on stage. Listeners can read `field.text` on each bubbling `egret.Event.CHANGE`. Handle `egret.FocusEvent.FOCUS_IN` and `FOCUS_OUT` on the field or its parent. Programmatic assignment to `text` outside an editing session does not send a user-change event.

Web editing requires a bundle with `createBrowserTextInput`. Android uses the system editor in the matching player library. The adapter accepts plain text, telephone and password requests, and character ranges such as `a-zA-Z0-9_`. Verify the selected keyboard, masking and restrictions on the target host. The desktop and phone checks exercised one single-line field. Chinese composition, cursor movement under an animating parent, assistive technology and production forms require separate game checks.

With the [shared fixture](../../tests/fixtures/migrate-editor/board.js), Edge 158 on Windows ran the original 5.3.10 player and the converted browser game. Fold7 on Android 17 ran the converted game on trimmed V8. All three reported `focusIn(1) → change(14) → change(142) → focusOut(142)` on the parent, with the edited field as the target. On the phone a fourth digit exceeded the three-character limit. Closing the view returned both text pages and left zero occupied bytes. The numeric entries were automated through the real system editors.

## Compile a classic 5.3 business manifest

Use this route when inspection calls for manual adaptation but the team's original TypeScript still builds. Supply the matching, trusted Egret TypeScript-Plus `lib/typescript.js` from outside the original project. The CLI loads that compiler as a local tool. It hashes each original input and parses each emitted script without running game code.

```sh
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/lib/typescript.js --compiler-sha256 <approved-sha256> --out ./classic-first --theme resource/default.thm.json
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/lib/typescript.js --out ./classic-reviewed --theme resource/default.thm.json --baseline ./classic-first/classic-build.json
```

Review `classic-build.json` before accepting it as the baseline. It records the compiler and standard libraries, original module order and fingerprints, one output and SHA-256 per business source, configured files omitted by the original manifest, and semantic diagnostics with source lines and columns. Missing original libraries and required host adapters remain listed. A changed diagnostic set rejects the reviewed build. Compiler options, syntax or source-order errors stop the build before publishing any output.

The default `--target config` respects the original TypeScript target. Its ES5 subclass calls can fail when a migrated superclass is an ES2015 class. Select `--target es2015` for that case and review a separate diagnostic baseline. This target retains native superclass construction and exposes emitted top-level classes by their original names for classic skin lookups. Both targets enable the original compiler's `__reflect` metadata. `--mode debug` and `--mode release` select the original DEBUG and RELEASE defines.

Copy `classic/` into the editable Android game and merge `v8-scripts.json` into its `project.json`. With no groups, startup follows `manifest.game` exactly and precedes the bundled game entry. If host classes must be installed first, put the business scripts in deferred groups. For example, pass `--groups groups.json` with `[{"name":"business","from":"src/Boot.ts"}]`, using the name of the first original source to defer. The game's entry installs its reviewed adapters and then calls `await EgretRuntimeScripts.loadGroup("business")`. A group owns the contiguous range up to the next boundary. Load dependent groups in original order. The exporter checks up to 4,095 additional scripts, 16 MiB per script, 64 MiB including the game entry, and a 64 KiB Android project manifest.

With `--theme`, `static-skins.json` contains the descriptor trees accepted by the EUI adapter, unresolved mappings and remaining EXML locations, including parser messages and offsets when available. Constructors with application-specific behavior, original external services, visuals, logging in and gameplay still require their own integration checks.

A private 5.3.10 project emitted 1,633 scripts totaling 10,189,917 bytes with its original target. The compiler reported the same ten semantic diagnostics on repeat. All 1,633 scripts matched the retained old build after normalizing line endings, the source-map trailer and trailing whitespace. The Android exporter copied every script with its exact generated SHA-256. The independent ES2015 build emitted 8,737,317 bytes and 60 diagnostics. At the tested revision, the static EUI reader accepted 451 of 935 referenced paths, flagged 478 unsupported EXMLs and identified six missing files. Eight default skin mappings remained unresolved. These receipts cover static emission and packaging. A small original fixture separately verifies actual native class construction, namespaced inheritance and reflection. The private game was not executed in this check.

### Load a project's compiled EUI skins

Use the original project's authorised, matching EUI release tools on a working copy. For tools that expose the EXML publishing policy, select `new ExmlPlugin('gjs')` in the existing release pipeline. Keep the original path-based theme and save the generated theme under a second name. Each generated `exmls` entry must have `path`, `className` and the `gjs` constructor expression. Record the SHA-256 of the generated file. Keep the original EXML and its build tools with the editable project.

In the project copy, create `migration/theme-profile.json`:

```json
{
  "schemaVersion": 1, "origin": "project-regenerated", "format": "gjs",
  "global": "ShelfTheme", "provider": "migration/published.thm.json",
  "sha256": "<SHA-256 of the exact provider file>", "namespaces": ["sample"]
}
```

```sh
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/lib/typescript.js --theme resource/default.thm.json --theme-factories migration/theme-profile.json --out ./classic-with-skins
```

A project can supply an existing classic `.js` registry instead. Set `format` to `registry`, set `origin` to `project-owned`, and list `entries` with one original EXML path and class name per factory. The named global must implement `names()` and `get(className)`, returning its original constructor. Registry source bytes are preserved. Register its original dependencies first. Use only code the application has permission to run and distribute.

The command emits an ordered classic script and `theme-factories.json`. Optional `after: "src/Boot.ts"` places the script immediately after that original source in the same startup or deferred group. Load the script, then install factories before constructing controls:

```js
import { registerLegacyThemeFactories } from '@egret/legacy/theme-factories';

registerLegacyThemeFactories(eui, themeManifest, {egret, namespaces: {sample}});
const panel = new eui.Component();
panel.skinName = 'resource/Panel.exml';
```

Supply the game's real custom constructors in the named namespaces. Review `missingProviders`, `unresolvedMappings` and the separate static-skin report. This adapter supports the tested controls and property-based states. Factories that require further EUI classes, state operations or game-specific services need a corresponding adapter and a runtime comparison.

The public fixture in `tests/fixtures/migrate-theme-factories` starts with an original EXML and includes its 5.3.10 compiler output. Windows Edge 158 on an RTX 5090 Laptop ran the old and migrated skins: both exposed three parts, changed the label from closed to open and back, selected item B and instantiated the custom marker. The migrated WebGL2 run used one texture page (7,280 bytes) and refused zero frames. In a separate private project inventory, the unchanged registry provided 929 of 935 paths in the primary theme and 28 of 34 in the secondary theme. Each theme retained six missing paths and six unresolved mappings. These counts establish provider availability. Visual and gameplay acceptance remain per project.

The same compile writes `sdk-surface.json`. It reads the matching declarations under `libs/modules` with the project's compiler. Each entry records its qualified name, declaring location, visibility, and whether it is a namespace value, a static member, an instance member, or an erased type. Match this inventory to `api-usage.json` and the trusted host's bindings. Inherited members can be declared on the superclass. Computed members, exported aliases, overloaded signatures and instance behaviour still need project tests. Project-modified SDK declarations describe that supplied distribution.

## Rebuild edited EXML with its original compiler

Use this route for source skins that depend on project controls or exceed the static reader's vocabulary. Build the original script target once, then run the project's own local HTML entry in an isolated browser session. Specify a property that becomes available after its reflective controls have initialized. The command serves the supplied directory and the verified script artifacts to this session, blocks external network requests and writes results to a new directory.

```sh
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/typescript.js --out ./original-build
egret-migrate compile-theme --source ./old-client --classic ./original-build --theme resource/default.thm.json --entry index.html --ready Main.ready --namespaces app --playwright ./tools/playwright/index.mjs --out ./skin-build
egret-migrate compile-classic --source ./old-client --compiler ./original-tools/typescript.js --target es2015 --theme resource/default.thm.json --compiled-theme ./skin-build --out ./android-scripts
```

Use the project's real readiness property and namespaces. Each theme build records the source and bootstrap digests, produced classes and missing or failing skins. A changed skin or a newly supplied missing file requires regeneration. A Windows Edge run of the tool generated 929 factories from a theme referencing 935 paths. Six source files were absent. Constructing each component on a target host and playing through its UI remain separate checks.

## Install and run

Download the CLI archive from the [Migrate 1.7.1 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.7.1), or install `@egret/migrate@1.7.1` from public npm or `@cnedwin/egret-migrate@1.7.1` from GitHub Packages. The CLI can export the bundled skill for Codex, Claude Code or WorkBuddy.

```text
npm install --save-exact @egret/migrate@1.7.1
npx --no-install egret-migrate skill --out ./.claude/skills
```

From an Egret source checkout with built packages, you can also pack the local CLI directly using an installed esbuild module and npm CLI entry:

```text
node tools/egret-migrate/pack.mjs --esbuild <esbuild-module> --npm <npm-cli.js> --out <new-package-dir>
npm install --prefix <tool-folder> <new-package-dir>/egret-migrate-1.7.1.tgz
```

Use the installed `egret-migrate` command or invoke `node <tool-folder>/node_modules/@egret/migrate/bin.mjs` directly. The CLI works outside the engine checkout. Supply a pinned Egret 7 `egret2d.mjs` (7.0.2 or later; from 7.2.0 a repeat fill of a sheet frame tiles, and on 7.0 it is stretched), an installed esbuild module, Playwright with Chromium and, for preview, qrcode-generator 2.0.4. These tools are selected explicitly.

```text
egret-migrate inspect --source <old-project>
egret-migrate convert --source <old-project> --out <new-project> --engine <egret2d.mjs> --engine-version <7.x.y> --esbuild <esbuild-module>
egret-migrate verify --old <old-built-index.html> --converted <new-project> --scenario <shared-scenario.mjs> --playwright <playwright-index.mjs> --out <new-evidence-directory>
egret-migrate preview --run <new-evidence-directory> --address <LAN-IPv4> --qr-module <qrcode.mjs>
```

The profile reads the classic HTML stage declaration, the Egret engine/compiler configuration, the ordered `manifest.json` game scripts and a local RES manifest. It admits `egret`, `game`, `res`, `assetsmanager`, `promise`, and the supported subset of `tween`, `particle`, `eui` and `dragonBones`. The bridge implements the display, listener, image/JSON group and local storage operations covered by the tests. The classic 5.1 profile accepts matching engine/compiler declarations for 5.1.7 and 5.1.9. An explicit `--source-order` JSON array may name portable `src/*.ts` paths in load order. `--resources` selects a different project-relative manifest. Custom runtime modules and dynamic stage sizes require project-specific adaptation.

### Inspect a 5.3 project

Matched 5.3.x engine and compiler declarations enter read-only inspection. The report preserves game script order, lists missing or unlisted TypeScript sources and custom startup libraries, and lists type declaration files. Eligible editable outputs retain those declarations and a supplied tsconfig.json. Custom HTML bootstrap scripts require review before the old host is replaced. For each local `.res.json` and `.thm.json` it lists referenced resources or skins missing from the supplied files. Remote resources are identified by their RES name. The scan covers the project root and its `src/` and `resource/` trees. Resources discovered through server responses or constructed paths still need a gameplay trace.

Read `conversion.status`. `eligible` means the selected inputs passed the classic Web profile checks. `review-required` includes reason codes and prevents conversion from creating an output. For example, `MIGRATE_SOURCE_LIMIT` identifies a program exceeding the 512-script conversion limit. Project-specific startup libraries, additional resource manifests, and missing skins remain visible in the same report. The ordered list stays complete above that conversion limit. Inspection reads project declarations locally and does not execute legacy scripts. The input digest covers the files read. It does not attest every discovered file's bytes, game behavior, or a vendor service.

### Rebuild an editable conversion

Edit the copied TypeScript, EXML, original resources or manifests in the conversion directory. Keep the previous `conversion.json` and its pinned browser bundle. Rebuild into a fresh sibling directory, then rerun the same gameplay scenario.

```text
egret-migrate rebuild --source <editable-conversion> --out <new-build-directory> --esbuild <esbuild-module>
```

The command preserves the project ID used for the game's local save namespace. It validates the bundled engine digest, admits the edited inputs again, recompiles and writes `inputChanges.added`, `.changed` and `.removed` to the new conversion receipt. These paths compare admitted raw inputs against the previous receipt. Generated files in `web/` are replaced from their sources. Game saves continue to require the same browser origin.

For large MovieClip atlases, `convert --movie-atlases <json>` takes an explicit list of RES keys such as `[{"data":"action_json","texture":"action_png"}]`. Rebuild reuses the retained `movie-atlases.json` mapping.

A new conversion that applies a project transaction keeps `project-transaction.json` so a subsequent rebuild can replay the correction. To replace the correction or rebuild an older edited conversion missing the transaction, supply `--transaction <file>`. Restore missing inputs in the editable source and retry. To change the pinned engine on an existing conversion, run `upgrade --engine <egret2d.mjs>` into a fresh directory.

### A networked lobby from Egret 5.0.14

Use `eraser-lobby` with the upstream repository root containing both `client/` and `socket.io/`. The profile imports the original lobby and room classes, their two skins, the list-row and button skins, the two button images and the bundled Socket.IO client. It selects these inputs from the checkout and records their identities. The rest of the game can stay in the source tree. [Reference checkout](https://github.com/EraserTeam/EraserSanGuoSha/tree/30c315bb7296efd0518eb0c31dd0e4d115742b69)

```text
egret-migrate inspect --profile eraser-lobby --source <EraserSanGuoSha-root>
egret-migrate convert --profile eraser-lobby --source <EraserSanGuoSha-root> --out <new-project> --engine <egret2d.mjs> --engine-version <7.x.y> --esbuild <esbuild-module> --socket-url http://127.0.0.1:43676
```

Start the original Node game server separately. Set its `PORT` to the port used above to enable the original multi-room flow. Serve the generated `web/` directory over HTTP. The Socket.IO origin defaults to the page origin when both services share an origin. Use an explicit loopback origin when running them on separate local ports.

Open the output in two independent browser sessions. In A, click **创建房间** (create room). In B, click **刷新列表** (refresh), select the row with A's room number and click **加入房间** (join). Verify that both clients reach the match handoff for the same room after the server starts the game. Leaving before the second player joins can be checked in a fresh room. The `eraser-table` profile below continues from this handoff.

The Windows reference run used two isolated Chromium 157 sessions with software WebGL2 and an unchanged source checkout. Leaving and refreshing removed the first room from the list. In the next room, both canvases and their accessible status text showed the same room number, two players and distinct seats. The original server logged both joins and the start of that room. The two clients used the imported Socket.IO bytes without a replacement protocol. Mobile input and rendering performance were outside this run.

### Play a two-player EraserSanGuoSha match

Use `--profile eraser-table` in the preceding commands to migrate the match as well as the lobby. The converter reads the owner's TypeScript rules, card catalog, original card faces and Socket.IO bundle. It emits an editable project, copies the upstream license alongside the Web build and uses Egret 7 for the table and its controls. Players can select a card and a legal target, answer a prompt, discard or end a turn. The server deals the hands, assigns damage, announces the winning seats and starts the next match. Close a client during a match and refresh the other lobby to see the original server release the room. The upstream protocol has no account save or seat resume.

For a desktop comparison, start a fresh original loopback server for each build with the same shuffle seed. Use two separate browser contexts per build. Record the hands as each seat receives them, outgoing actions, HP changes, winner and next deal. On Windows Chromium 157 with software WebGL2, the original and migrated clients each completed five turns in 43 canvas clicks. Their 24 outgoing match commands, eight HP updates and seat 0's victory matched. Each client then received its next seat assignment. The compact layout targets the source game's two seats and 1136 × 640 stage. It uses the original card faces and text cues for effects. The audio pack and original animated table skin are outside this profile. Physical mobile input and each individual card and skill need separate verification. Both clients received their next deal. When a client closed during that deal, the remaining player returned to an empty lobby. On Node 26 the original server subsequently exited from `Round.catchError` while removing the room in both comparisons. An operator needs to address server teardown before using this flow for a live service.

### EUI, atlas resources and skeletal exports

Use the same import transaction and browser host for static and dynamic skins. For `eui`, the default theme is `resource/default.thm.json`; select another admitted local theme with `--theme <relative-path>`. The compiler reads declared EXML as data. It preserves named skin parts, nesting, literal properties, sizing and supported basic/linear layouts. Application code can access skin parts by their original IDs. Version 0.3 also binds property chains such as `{hostComponent.model.title}` and `{data.name}`, registers project components referenced by a qualified EXML name, and applies state-specific properties and membership. Replace a bound model and detach and reattach the screen when verifying an import. The parser reports unsupported expressions at the declaration. Keep the original theme and record any reduced theme selection; unused default skins may have unsupported declarations. The bridge uses the existing display tree and scoped labels.

An EUI `Image` with `fillMode="repeat"`, or an `egret.Bitmap` given `fillMode = "repeat"` and a width or height in game code, tiles its picture over its box as Egret 5 did: one tile is the picture's untrimmed size, starting at the box's corner. A whole picture repeats as its page. A sheet frame repeats as its region of the page, with its trimmed margins transparent in every tile and nothing of the rest of the sheet showing; its view is leased in the next task, and the frame shows nothing until then. A sheet frame tiles on Egret Engine 7.2.0 or later; Egret Engine 7.0 repeats only whole pages, so there a sheet frame is stretched. The Android player replays clamped samplers only, so there every repeat fill is stretched over its box. Game code may name the mode as `egret.BitmapFillMode.REPEAT`. A nine-slice grid still wins over repeat. A picture split over several pages, because it is larger than one page, is still stretched over its box, and a box more than 8,192 texels from the tile's start is stretched too. The EXML compile no longer reports `MIGRATE_EUI_REPEAT_FILL_AS_SCALE`: `inspect`, `gap-report`, `conversion.json` and `static-skins.json` list `findings` only when there are some, and no admitted declaration has one now.

The `data-scale-mode` of `index.html` is kept. `showAll`, `noBorder` and `exactFit` keep a stage of the design's size. `fixedWidth`, `fixedHeight`, `fixedNarrow` and `fixedWide` size the stage as Egret 5 did. When the window changes, `stage.stageWidth` and `stage.stageHeight` follow it, EUI lays its roots out again against the new size, and the stage dispatches `egret.Event.RESIZE`. `noScale` is refused at `inspect`.

Traditional RES sheets with ordinary or explicitly rotated frames, trim offsets and declared subkeys use one native page and the existing SpriteSheet API. The page is referenced by its authored local path. Both bare declared subkeys and qualified sheet/frame names can resolve the same frame. Compatible PNGs are kept byte-for-byte; supported legacy PNGs outside the target decoding profile can be normalized offline to RGBA8, with decoded pixels compared and old/new SHA-256 recorded. Non-sRGB color profiles and unknown semantic metadata require explicit adaptation. Missing or ambiguous names need an explicit repair.

Supply a local JSON mapping for every admitted DragonBones skeleton/atlas/texture set:

```json
[{"skeleton":"actor_ske_json","atlas":"actor_tex_json","texture":"actor_tex_png"}]
```

Pass `--bones <mapping.json>` to both `inspect` and `convert`. These names are RES keys. The declared atlas page must match the selected PNG and its dimensions. A known page rename requires `"allowRenamedPage": true` on that mapping; the report records the original path and checks the dimensions. The converter writes editable original source and neutral native bone descriptors at the corresponding Web JSON resource paths. The compatibility factory accepts those descriptors and plays them using Egret 7 display nodes, texture leases and the engine clock. No DragonBones runtime or licensed Spine SDK is distributed with the new game. The original resources remain in the editable output.

### Migrate 1.3.0 browser compositing, slot colours and bone textures

Convert from the original project again to capture the page and player backgrounds separately. An admitted solid CSS backdrop is displayed behind a transparent canvas, so additive effects see the game pixels first. An explicit `clearAlpha` takes precedence. Older records with only a clear color retain their opaque clear. The generated page owns its margins. An embedded canvas leaves its host page alone.

Both `compat` and `bones7` use the same slot painter. Since Migrate 1.2.1 it keeps the slot tint when switching between regular and rotated attachments. Select `pixel-crisp` or set `slot.display.smoothing = false` for nearest sampling within the region.

In Migrate 1.3.0 a DragonBones slot colour is the classic transform: on each straight 8-bit sRGB code c of a texel, c × M + O, clamped, with multipliers M from 0 to 100% and offsets O from 0 to 255. The shared material tints in linear light, so each channel becomes light D(min(1, M + O)) and dark D(O), where D is the sRGB decode. A flash, with multipliers at 0, shows as in Egret 5 on every texel, and any tint does on black and white texels while M + O stays within full scale. Between those, a multiplied tint comes within 7.5 of 255 codes and a mixed tint within 27. A tint whose multiplier plus offset passes full scale is clamped and can differ by up to about 90 codes in mid tones. `inspect`, `gap-report` and `conversion.json` list each such slot once as a `MIGRATE_DRAGONBONES_TINT_CLAMPED` finding with its armature, slot, clip, channel and largest sum. Negative colour offsets and alpha offsets other than 0 are refused. A game converted by a version before 1.3.0 keeps the earlier mapping, which turned a flash dark on light texels, until it is converted again.

With smoothing enabled, the shared WebGL2 and WebGPU hosts support `linear-srgb` from Egret 7.2.7 on, which interpolates premultiplied sRGB values before tint. Browser bundles without that filter, including 7.2.6, fall back to `linear` and may show different edges. Native playback must use `region` even for padded pages, with `linear` for smoothing or `nearest` when smoothing is off.

Changing the armature display's own `sharedMaterial` or `blendMode` updates ordinary slots immediately, including on a stopped pose. After moving a stopped display to a different parent or changing an ancestor's material, call `display.armature.invalidUpdate()` to refresh inheritance. Slots with their own tint or blend keep their appearance.

On the Web, `region` is the default. A smoothed slot can use `page` with `linear-srgb` when the atlas has a single binding, no rotated regions and a fully transparent one-texel border around each region, including the corners. The converter checks up to 1,024 regions, the pixels of one picture that the target engine takes (4,096 × 4,096 from 7.5.0 on, 4,194,304 before) and 1,048,576 border samples per page. A different texture binding or rectangle restores `region`. Reconvert after changing a PNG or its atlas. Hold the pose, viewport and background fixed when comparing additive effects and transparent edges.

### DragonBones playback in Migrate 1.3.0

For a classic project with the dragonBones module, use `--auto-bones` on both commands, or use the same explicit `--bones` file when names are ambiguous.

```sh
egret-migrate inspect --source ./legacy --auto-bones
egret-migrate convert --source ./legacy --auto-bones --out ./converted
```

Read `bones[].playback` in the inspection and `original.bones[].playback` in `conversion.json`. A single game can use both paths.

- **bones7** uses Wing's importer. The generated `egret.bones/1` skeleton and UTF-8 atlas (`.atlas.bin`, read as text) sit next to the PNG. The converter copies the three standalone Bones 7.1.2 files to `web/bones7/` once. `egret-bones.mjs`, `motionforge/pose.mjs` and `motionforge/atlas.mjs` are byte-for-byte identical to 7.1.0 and 7.1.1. The optional Egret mesh adapter is excluded. The game needs no Wing install or network download at runtime. Use the paths in the report to open the JSON and atlas with `createBonesRig(document, atlasText)`. The old clock still controls play counts. A finite clip in the exported file holds its last cycle. Check `clips[].playTimes` for the original count.
- **compat** keeps the previous region player and records a reason. Examples include disabled scale inheritance, multiple armatures and a failed pose comparison. To stay on this path for one pair, add `"compatibilityOnly": true` to that entry in an explicit map and convert again. A project with no eligible pair carries no extra player. Invalid RES bindings, mismatched PNG dimensions and unsupported legacy data still require correction.

Both paths keep `EgretFactory`, the existing texture lease, display order, slot effects, events and animation controls. The bridge uses legacy interpolation for fade transitions, bone overrides and cycles whose wrap mode differs. The converter checks bone transforms at up to 33 regular times per clip and on both sides of stepped keys with a tolerance of 0.001 per matrix component. Sampling cannot establish visual parity. Exercise the original actions, transitions and restart in both versions. `verify` checks the recorded hashes for the player, skeleton, atlas and page before it launches a browser. If an output changed, use `rebuild` into a new directory and run the comparison again.

The supported skeletal subset is local-transform DragonBones 5.x rigid region rigs, parent-first bones, ordinary attachment order, trimmed and rotated rectangles, bounded animation channels, linear and stepped interpolation, `tweenEasing` and Bezier `curve` easing of one or more segments, finite and looping clips, and admitted slot display/alpha changes. Version 0.3 adds disabled scale inheritance, held single-frame poses and additive region slots. Weighted meshes, IK, deformation timelines, animated draw order, unsupported easing and layered blending require further conversion. The importer diagnoses unsupported declarations. An Agent can adapt the source/export with its owner, or produce separately licensed Spine data using the Egret 7 Spine path and verify the pose and behavior. Automated conversion to Spine and arbitrary DragonBones skeletons is pending.

A DragonBones `curve` holds four numbers for one cubic Bezier segment from (0, 0) to (1, 1), and six more for each further segment: the anchor where the previous segment ends, then the next segment's two control points, up to 64 numbers. The converter refuses a curve of another length, a number that is not finite or lies outside ±10, or anchors that do not progress in time inside the key, with `MIGRATE_DRAGONBONES_UNSUPPORTED` naming the animation and frame. Versions before 1.3.0 kept only the first segment of a longer curve. The Egret 5 DragonBones player samples a curve at evenly spaced points, about one per frame, and interpolates between them; the converted player evaluates the curve at the exact time, so poses between those points can differ slightly.

Basic layout resolves edge constraints and percent dimensions. `eui.ArrayCollection` changes update a `List` or `DataGroup` with typed item renderers. Verify selection, cancellation, row ordering and vertical scroll against the old game. With a fixed row height, a vertical virtual list reuses renderers as items enter and leave the viewport. Variable-height rows use the full layout. A Scroller can also host a plain Group. Reparenting it through a legacy container releases scrolling immediately. When mixing in a raw Egret 7 container, clear `scroller.viewport = null` before moving the Group. Row-major TileLayout supports fixed-size cells, horizontal and vertical gaps, and padding. Inline button skins give each button its own named parts. Check navigation, state changes and saved progress against a runnable copy of the original game. Other tile orientations, live skin replacement and stroked text need separate migration rules. Custom legacy events can bubble and be canceled. The engine retains ownership of pointer and stage events.

Conversion writes editable TypeScript and its admitted inputs, a `web/` build, `history.json` and `conversion.json` in a new directory. The project-store receipt tracks the imported stage and resource identities. For a data correction, supply `--transaction <json>` based on the import revision. For a source correction, change the editable copy and convert again to another directory. Preserve the reported project ID through `--project-id` when the rebuilt copy needs to retain its storage namespace. Saved browser values are origin-local. Export/import only explicitly selected keys using the game's save format when moving between origins.

Use one self-contained verify-game scenario with the steps `first-action`, `round-finished`, `restart`, `first-action-after-restart` and `save-restored` in order. Assert observable behavior before recording each step. The script may export `viewport` with the browser width and height for matching responsive layouts. The CLI stores both results and will preview only the passing new artifact from that comparison. The legacy entry hash describes the HTML supplied to the verifier. Pin the underlying legacy build separately for repeatable comparisons.

For a LAN test, choose a private local address and install the [qrcode-generator module](https://www.npmjs.com/package/qrcode-generator/v/2.0.4), then pass its `dist/qrcode.mjs`. On a USB-authorized Android device, a preview on `127.0.0.1` can use the printed port with `adb reverse`. Preview expires after 15 minutes. The displayed build SHA-256 identifies the browser files checked on desktop.

## Check an Egret 7.7.0 migration

Run `egret-migrate --version` to confirm 1.7.1. From a built checkout you can use `node tools/egret-migrate/bin.mjs` in place of `egret-migrate`. Work on a copy and keep the original release playable. The commands assume that esbuild and Playwright are installed and the scenario is trusted.

```sh
egret-migrate doctor --engine ./egret2d.mjs
egret-migrate gap-report --source ./original --auto-bones
egret-migrate inspect --source ./original --auto-bones --target-host web --engine ./egret2d.mjs
egret-migrate convert --source ./original --auto-bones --engine ./egret2d.mjs --engine-version 7.7.0 --strict-api --out ./converted
egret-migrate verify --old ./original/index.html --converted ./converted --scenario ./scenario.mjs --out ./comparison
```

- Check `engine.version` and `engine.sha256` in the `doctor` report for the 7.7.0 bundle. After conversion, match these against `target.version` and `target.sha256` in `conversion.json` and confirm `versions.engineVersion` in `web/project.json` is 7.7.0. Keep the 7.2.7, 7.3.0, 7.3.1, 7.3.2, 7.4.0, 7.5.0 and 7.6.0 results separately and rerun the same scenario for 7.7.0.
- `gap-report` scans the wider tree and checks project admission with the selected entry, manifest and script order. `inspect` separates structural eligibility from `routes.web.apiReview` for the selected scripts. Positions use one-based lines and UTF-16 columns. Literal indexed calls and template expressions are checked. Dynamic names need review. For aliases and shadowed names, use the optional semantic analysis below.
- `convert` records `apiReview` and `engineReview`. With `--strict-api`, unsupported uses, host adapter notices and missing detected browser features stop conversion before compilation. Optional entries differ even at the same version. The current checks cover bitmap fonts and text editing via EUI `TextInput` / `EditableText` or `egret.TextFieldType.INPUT`. The default npm 2D build can lack both ports. Use a bundle built with `--with migrate-full` when required. Static name checks can miss custom or dynamically selected controls. Exercise them in the browser.
- To move an existing conversion, use `egret-migrate upgrade --source ./converted --engine ./egret2d.mjs --engine-version 7.7.0 --out ./upgraded`. The old digest must still match. Without visual flags this preserves the existing profile, project ID and save namespace. Review `previousTarget`, `target` and `inputChanges`. A custom file without a version banner needs a declared version. Ordinary `rebuild` keeps the pinned engine. Changing origins or storage formats can still require a save migration.
- Have the scenario call `await player.picture(name)` once for each of the five required checkpoints, alongside `player.checkpoint(name)`. In a paired run, `comparison.json` reports dimensions, digests and the fraction of pixels whose absolute RGB channel differences sum to more than 36. For a stable scene, `--max-changed 0.02` illustrates a per-checkpoint limit of 2%. Enforcement requires `--old` and one comparable image per side for every checkpoint. Missing, repeated or mismatched captures fail that check. Without a limit, the pictures are diagnostic. Verify scores, actions, restart and saved state with separate assertions.

### Standalone KTX2 images on the Web

Use an Engine 7.7.0 browser bundle with KTX2 support. For an existing compressed picture, add an entry like this to the RES `resources` array. Use the lowercase `.ktx2` extension.

```json
{"name":"hall","type":"image","url":"assets/hall.ktx2"}
```

Migrate preserves the file bytes and does not compress PNGs into KTX2. Supply [one 2D sRGB UASTC 4×4 image](../../knowledge-base/en/docs/compressed-textures-2d.md) with a single mip level. For images with alpha, premultiply the colour channels by alpha and set the premultiplied flag. Review `gap-report` and `convert` for invalid containers, mismatched extensions and unsupported uses such as atlas pages. Keep PNGs for atlases, bitmap fonts, pixel reads and native targets.

Only projects with these images receive the verified Basis Universal 2.50 files in `web/basis/`. Check the images and runtime files under `ktx2` in `conversion.json`. Deploy `basis_transcoder.js`, `basis_transcoder.wasm`, `LICENSE.txt` and `NOTICE.txt` together. Serve `web/` over HTTP or HTTPS. If you use a Content Security Policy, allow `blob:` workers and loading the transcoder from the game site. A container check cannot confirm decoding. Test the picture in the target browser and compare its colours and transparent edges with the original.

### Check a binding and analyze aliases

```sh
egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput
npm install --prefix ./migration-tools --ignore-scripts --save-exact typescript@5.9.3
TS_API=./migration-tools/node_modules/typescript/lib/typescript.js
egret-migrate gap-report --source ./original --typescript "$TS_API"
egret-migrate inspect --source ./original --typescript "$TS_API"
egret-migrate convert --source ./original --engine ./egret2d.mjs --typescript "$TS_API" --strict-api --out ./reviewed
egret-migrate rebuild --source ./reviewed --typescript "$TS_API" --out ./rebuilt
```

Omit `--symbol` to list the Web adapter catalog for 7.7.0. The source version selects a declaration rule. Check the actual project with `inspect`, including the specific Wing 5.0.14 profiles, Wing 5.0.15, matching 5.1.7 or 5.1.9, two 5.2.x declarations or matching 5.3.x with inventory review. The catalog checks 160 first-level names against enabled bindings. All 20 additional public members verified against 5.2.7 are now bound, subject to the listed module and host requirements. It does not establish availability in every old SDK or the behavior of arbitrary methods.

- `binding` marks an adapter name. `conditional` lists prerequisites in `requires`. For example, `eui.TextInput` requires a theme and the text input port. `adapter-needed` requires host work. `unsupported` identifies a known runtime gap. `typeOnly` permits an erased annotation. Treat `unknown` as unverified.
- `strictSourceReady` covers the full source scan, including notices. A selected script set can have different findings. Consult `apiReview` and the exact bundle's `engineReview` before packaging. Check individual members such as `egret.Event.ADDED` separately from `egret.Event`.
- Without `--typescript` the scanner uses lexical rules. The optional compiler is a separate development tool. Its original npm file is checked against a pinned SHA-256 before loading. It reads a virtual program of supplied scripts and follows aliases, local shadows, destructuring and constant keys. The report records the mode, compiler version and digest. Syntax diagnostics require review. This is not a full type check. Function returns, arbitrary object fields, control flow and unavailable modules still need review.
- Repeat `--typescript` on semantic rebuilds and upgrades. A saved `--strict-api` policy stays active. Neither the compiler nor its local path is shipped with the game. Set `EGRET_MIGRATE_TYPESCRIPT` to the same file to run the optional semantic tests. Set `EGRET_MIGRATE_REFERENCE_527` to the original 5.2.7 build directory to check all 20 public assignments against the pinned egret, game, assetsmanager and eui files.

### Large classic games

Keep the original project intact. For classic scripts that share namespaces, conversion compiles the ordered program together. With `--typescript`, the same verified compiler also lowers namespace scripts before packaging. External module imports need a project adapter. A declared but unused DragonBones module can remain dormant under `--auto-bones`. Actual code references or incomplete skeleton data still require review.

- **Review script order** for a supported 5.0.15, 5.1 or 5.2 project missing `manifest.json`. Pass `--auto-source-order --typescript "$TS_API"` to `gap-report`, `inspect` and `convert`. Review `sourceOrderPlan.ordered` and test startup. The tool uses explicit references and dependencies it can identify during initialization. Dynamic calls may escape analysis. An existing manifest takes priority. To resolve a cycle, replace automatic ordering with `--source-order ./order.json`, a reviewed JSON array of project-relative TypeScript paths. Special profiles and the 5.3 inventory follow their own rules.
- **Check host APIs** in `gap-report`. The `adapters` array lists modules needing review and groups repeated host calls by symbol, with the first location and usage count. Implement the required host behavior before retrying strict conversion.
- **Check EUI screens** before and after stage entry. Nested inline skin parts are available when the skin is assigned. Creation callbacks still run on stage entry. With `--typescript`, the converter can precompile an anonymous EXML string assigned to `.skinName` on a recognized EUI control. Use a literal directly or assign it to a `const` in the same file. Verify dynamic bindings and state changes in the player. Interpolated or downloaded XML needs project adaptation. The player only looks up precompiled strings.
- **Shared image and binary files**. RES `image` and `bin` entries may share a PNG when the Web build can keep the original bytes. If the image needs re-encoding, use separate image and binary copies at distinct paths, even across manifests. Keep the original bytes for `bin`.
- **PNGs with content credentials**. `gap-report` checks the default 7.7.0 target. For 7.2.6, 7.2.7, 7.3.0, 7.3.1, 7.3.2, 7.4.0, 7.5.0, 7.6.0 and 7.7.0, `convert` and `rebuild` preserve an otherwise supported noninterlaced RGB8 or RGBA8 image with one nonempty `caBX` before the first `IDAT` and valid CRCs throughout. The original file must fit the Web limits of 8 MiB, 1,024 chunks, 4,096 pixels per edge and, for a target before 7.5.0, 4,194,304 pixels in total. Both the editable project and the Web directory keep the original bytes. When the game loads a texture by URL, it omits that chunk only in the temporary decode copy. Neither the migration tool nor the engine authenticates credentials. Earlier targets and images that require re-encoding or splitting still need separate preparation.
- **Review PNG color profiles** under `issues.assets` in the output of `gap-report`. Supported standard sRGB profiles are recognized by digest. If `requiredOption` names `--allow-legacy-srgb`, review the historical white point before using that flag on `gap-report` and `convert`. It admits only recognized historical sRGB profiles. Re-export unknown or non-sRGB profiles in standard sRGB. Review `resourceTransforms` in `conversion.json` for the affected files and digests.

`rebuild` and `upgrade` retain strict checking, automatic order inference and historical color approval when recorded. Repeat `--typescript "$TS_API"` for semantic conversions. Recheck startup and colors after edits.

When compiled skins or atlas tables exceed the project transaction limits, conversion retries with a tracked `web/legacy-layout.json` file. Ship it with `project.json` and the rest of `web/`. Rebuild from the source theme and manifests to regenerate the file and its digest. The project limits stay unchanged.

Check the [classic behavior notes](compat/README.md) before accepting a game. Test an original checkout and each adapted copy separately. Record the source revision, changed assets, launch environment and last playable step. A successful conversion alone cannot verify login, rendering, saves or a complete round.

For a simple classic page, migration carries an opaque three- or six-digit hexadecimal background from `html`, `body` or `.egret-player` to `stage.clearColor`. The player takes precedence over the page. Only the numeric color goes into the Web player. Check external stylesheets, responsive rules, images, transparent colors and scripted changes separately. The dynamic UI comparison samples a pixel outside the inventory panel.

The earlier dynamic UI check paired the original [5.2.7 EUI](https://github.com/egret-labs/egret-core/blob/005e354799c114bbab2ca9582f62642bfe3ff3fd/build/eui/eui.js) with the 7.2.4 adapter. Five tab checks cover name binding, click, insertion, removal and programmatic selection. After removal of a preceding page, the original can highlight two rows. The adapter deliberately highlights only the active page. The comparison checks this difference explicitly.

The dynamic UI fixture reads its target from the versioned bundle, checks the delivered digest and accepts a Playwright or playwright-core entry. For the Web adapter, test single-line labels against the original font and compare focus, blur, page restoration and looping tweens. Stage service registration does not implement a game's external service.

Implementation and regression work used AI assistance. Behavioral references include the original [5.2.7 Web text and timer implementation](https://github.com/egret-labs/egret-core/blob/005e354799c114bbab2ca9582f62642bfe3ff3fd/build/egret/egret.js), [Tween](https://github.com/egret-labs/egret-core/blob/005e354799c114bbab2ca9582f62642bfe3ff3fd/build/tween/tween.js), [5.3.10 Stage](https://github.com/egret-labs/egret-core/blob/fc784edde01d00cfad66203d89ec957b28ff6ad3/src/egret/display/Stage.ts) and [Web lifecycle](https://github.com/egret-labs/egret-core/blob/fc784edde01d00cfad66203d89ec957b28ff6ad3/build/egret/egret.web.js). The optional reference tests use separately supplied SDK files and TypeScript-Plus. The compatibility code is independently implemented.

## Use with an Agent

Use the `skill/SKILL.md` shipped in the package in each client. Install the same instructions under `.agents/skills/egret-migrate` for Codex or `.claude/skills/egret-migrate` for Claude Code. Import the skill folder through WorkBuddy's local skill upload. Each client uses its own local file and command permissions. For example, ask “Turn this Egret 5 project into an Egret 7 game with Egret Migrate. Keep its gameplay and its saves, and compare every screen with the original.”

### Agent-driven diagnosis & experience synthesis

- `egret-migrate doctor [--cwd <dir>] [--engine <egret2d.mjs>]`: Zero-config readiness check that discovers `egret2d.mjs` / `@egret/2d`, `esbuild`, `playwright` or `playwright-core`, and `qrcode-generator`, and checks for export names associated with `--with migrate-full` subsystems (`bitmapfont`, `textInput`, `particles`, `gestures`, `semantics`).
- `egret-migrate gap-report --source <old-project> [--merge-manifests] [--auto-bones] [--max-sources 4095]`: Static scanner (requiring **no** proprietary Egret 5 compiler) over TypeScript sources, EXML skins, `.res.json` manifests, and DragonBones triples, reporting exact `file:line:column`, `suggestedAction`, and `egret7Equivalent` guidance alongside auto-discovered DragonBones mappings (`discoveredBones`).
- `egret-migrate convert` & `rebuild`: Supports automatic `const enum` expansion and `egret.registerClass` metadata injection, exact `src/*.ts:line` compile error mapping, `.res.json` & spritesheet `scale9grid` and rotated frames, BMFont text/XML/JSON/multi-page fonts, `particle.GravityParticleSystem`, supported EUI controls/constraints/virtualized `List` & `TileLayout` + `Scroller` throw inertia, multi-filter chains (`ColorMatrixFilter`, `BlurFilter`, `GlowFilter`, `DropShadowFilter`), concurrent `Sound.EFFECT` SFX + `Sound.MUSIC` BGM, `URLLoader`, and DragonBones `EventObject`/curves/crossfades/slot tints.
- `egret-migrate verify [--old <old-index.html>] --converted <new-project> --scenario <scenario.mjs> --out <evidence-dir>`: Runs side-by-side baseline comparison when `--old` is provided, or standalone converted-only checkpoint verification when no old HTML build exists.
- `egret-migrate upgrade --source <converted-project> --out <upgraded-project> --preset classic-parity|hd-smooth|pixel-crisp|mobile-ergonomic`: Preserves the deterministic `projectId` save namespace while unlocking WebGPU-first `backend: 'auto'`, 2× HiDPI crispness or integer pixel scaling, hardware texture sampling, static layer caching, 44px ergonomic touch targets, and live DOM ARIA semantics projection for screen readers and browser agents.

## 1.2.0 browser checks

On Windows in Chrome 157 at 640 × 1136, the [Egret 5.2.2 dbplay project](https://github.com/xiashu/egret-code/tree/8f4a47b79fd574913689936ecd5c16462dc576ba) ran its original `run` clip. The 37-bone character retained disabled scale inheritance through `compat`. A test script also placed the project's separate ground effect on the same stage and played `newAnimation` through Bones 7.1.0. That effect passed 33 transform samples. The two Migrate versions (1.1.2 and 1.2.0, both targeting 7.2.6) produced identical RGBA pixels at effect frames 1, 9 and 19 with the character at frames 2, 18 and 38. Compared with Egret 5, 9.24–9.87% of pixels differed by more than 10 in at least one RGB channel. Edge smoothing and effect brightness still differ. The teaching project has no game round or save. Its artwork is excluded from the distribution.

The separate [Lantern Guardian fixture](https://github.com/cnedwin/Egret_rebuild/tree/migrate-v1.2.0/tests/fixtures/egret-migrate-eui) compared the original 5.2.7 build and the conversion in the same browser. The first action, round end, restart, next action and restored save passed. These results cover desktop Web only.

## First verification

The standalone package was installed offline in a clean directory. In Windows Chrome 157, both the original Egret 5.2.7 Web build and the adapted Egret 7.0.2 build of the selected single-player Minesweeper case passed one scripted round, including a numbered square opening, flag and unflag, loss, restart and opening a square again. The test held the viewport at 640 × 1136 and the seed at 739081. The Agent's input repair retained the board logic, replaced the scene's EUI presentation and made local PNGs from 13 atlas frames. The sample is external to this package. [Pinned source and license](https://github.com/zjalen/Multi_Minesweeper/tree/57d48a8781bf104a60dac4b47556c0ce3be711d0)

On Galaxy Z Fold7, Chrome 157 decoded the QR image, loaded all 19 matching files over USB preview and replayed that same scenario on hardware WebGL2. The build identity was `cc6038460782728dc0bb96c5b5a3c9d5e558ca831c5bf4a6e63d32111a616eff`. This case has no original board save. It checked persistence of an isolated test value. A separate original game, Dawn Signal Run, checked actual progress on both engine generations and recovered a best result of 3 after reload. Its paired build also passed on Fold7. Existing save import across browser origins, additional EUI layouts and full source-to-platform compatibility remain to be tested. Claude Code and WorkBuddy adapter instructions are available; their host invocation is still pending verification.

## Version 0.2 verification

Lantern Guardian is an original migration control authored for this test, with three nested EXML skins, a three-bone/three-slot DragonBones 5.5 rig, three clips, a playable three-move round, dynamic score and progress UI, restart and a saved best score. The old side used the genuine Egret 5.2.7 WebGL/EUI/DragonBones runtime; the new side used Egret 7.0.2 and the native region descriptor. The same source TypeScript and EXML were admitted without gameplay edits. Both passed the five ordered browser checkpoints in Chrome 157 (Windows, software WebGL), including observed upper/lower lamp poses and restored best score 3. The independently installed CLI produced the verified 11-file Web artifact `39b2600b3e81f78bd4469823c2131dc742d19b6d8167694c13b8123047b5885b`. Layout and sampled colors supported the gameplay assertions; font baselines and animation sampling phase differ between the renderers.

Galaxy Z Fold7 (Chrome 157, hardware WebGL2) decoded the local QR, loaded all 11 identical browser files and passed the same five checkpoints by physical-device touch, including upward strike, downward guard and best score 3 restored on reload. The first run observed the score change but missed a transient animation pose during screenshot sampling; a repeat on the unchanged build at higher stage sampling cadence passed. The original failure is retained. The original source and test scenario are reproducible from `tests/fixtures/egret-migrate-eui/` with a local copy of the [Egret 5.2.7 SDK build](https://github.com/egret-labs/egret-core/tree/v5.2.7/build) and esbuild 0.27.4. The preparation tool verifies the five old runtime files and stages them locally instead of distributing them.

```text
node tests/fixtures/egret-migrate-eui/prepare.mjs --legacy-libs <Egret-5.2.7-build> --esbuild <esbuild-module> --out <old-fixture>
egret-migrate convert --source <old-fixture> --bones tests/fixtures/egret-migrate-eui/bones.json --out <new-fixture> --engine <egret2d.mjs> --engine-version 7.0.2 --esbuild <esbuild-module>
egret-migrate verify --old <old-fixture>/index.html --converted <new-fixture> --scenario tests/fixtures/egret-migrate-eui/scenario.mjs --playwright <playwright-module> --out <new-proof>
```

The earlier Minesweeper case was also rerun with its original 13-frame packed atlas, retaining the previously adapted UI and board logic. The first run exposed text chunks in the old PNG that the target decoder refuses. Offline normalization preserved the decoded RGBA plane, retained the original file outside `web/`, and removed the need to crop 13 separate PNGs. The final desktop round/restart/storage-probe comparison passed. This reuses the historical game and does not add a new saved-board capability.

Separately, the historical Egret CoreExample DragonBoy asset (DragonBones 5.0, 19 bones, 18 slots, four clips) was tested with its original skeleton, atlas and PNG. In ten controlled samples across stand, walk, jump and fall, old/new browser poses agreed over 180 visible slot transforms, with maximum position difference approximately 0.00000125 stage units and occupancy IoU 97.78–98.24%. Color/edge smoothing was not identical. These are specific animation results, not a complete game or a performance benchmark. [Historical example source](https://github.com/egret-labs/egret-examples)

The pinned [Egret 5.2.2 `dbplay` training project](https://github.com/xiashu/egret-code/tree/8f4a47b79fd574913689936ecd5c16462dc576ba/%E9%BE%99%E9%AA%A8%E7%AF%87/dbplay) also displayed two distinct original run poses in Chromium. Version 0.3 exercises its 37-bone character and separate light effect as animation references. This training project has no full game round. No independent, licensed historical 5.x game satisfying all three complex EUI/EXML, skeletal animation and playable-save requirements was established in this batch. A commercial-scale combined migration remains open, with these separate controls providing concrete next-step evidence. No historical art or SDK binaries are included in the CLI.

## Version 0.3 comparisons

- **Animal Chess.** The original Egret 5.0.15 browser game and the adapted Egret 7 build followed the same seeded board on Windows Chromium 157 with software WebGL. Both revealed 16 pieces, completed the same 14 moves through elimination and accepted the first move after reloading. At six checkpoints the piece states and ordering matched. The presented 600 × 600 images had mean absolute RGB differences of 4.01–4.54 on a 0–255 scale. On a Galaxy Z Fold7, Chrome 157 with an Adreno 830 decoded the preview QR and replayed the same 14 moves and six checkpoints via automated touch. The game has no saved-board feature. Two project files changed in the migration copy: the theme selection excludes 13 unused stock skins, and the entry removes unused template registrations and replaces access to the private child array with public display traversal. All game textures stayed in their original formats. The target was built from engine commit `0728eccc`; the archived 7.0.2 browser bundle used by earlier controls rejected the JPEG backgrounds. [Pinned game source](https://github.com/tangjx/cubs/tree/ae7da87b961a3c7fd8f1ef6bd4ec3aac914efbc2)
- **Historical region animation.** The Egret 5.2.2 player and Egret 7.0.2 played ten clips of the same 37-bone, 36-slot character. Across 28 poses and 1,008 slot comparisons, visibility and ordering agreed. The largest visible-slot origin difference was 0.00000633 stage units. Silhouette intersection over union was 98.80–99.38%. The separate three-slot additive effect measured 95.73–96.62%. These checks used Chromium 157 software WebGL. Smoothing and color differences remain visible in a pixel comparison. [Pinned dbplay project](https://github.com/xiashu/egret-code/tree/8f4a47b79fd574913689936ecd5c16462dc576ba)
- **Historical goods list.** On Egret 5.1.9 and Egret 7, an existing custom renderer showed seven names, descriptions and loaded icons. Both versions selected the second item, scrolled by dragging and selected the final item. Editing and replacing the selected last item kept index 6 and the settled scroll position of 224 stage units in both versions. Its description and icon updated. The old list virtualized its rows. The new list instantiated all seven. The component TypeScript and two EXML skins were byte-identical. The migrated harness mounts just the goods list. Eight PNGs with embedded color profiles were converted in the browser, with matching decoded RGBA hashes for each input/output pair. Other screens in the original application remain unverified. [Pinned component source](https://github.com/JuntaoWu/egret-demo/tree/dfb9f4e8b304c1d3792c17d8d2d62cda7c21c1d9)
- **Dynamic stock panel.** An original control runs the same EXML and TypeScript on Egret 5.2.7 and Egret 7.0.2. Six checkpoints cover selecting rows using screen coordinates, replacing the model, entering a conditional state, editing the collection, scrolling 32 units and reentering the screen. Separate regression tests exercise duplicate items and binding disposal when the entire game closes. The previous Lantern Guardian receipt covers its own restoration of a saved score.

Reproduce the original inventory screen with four local Egret 5.2.7 libraries and esbuild 0.27.4. The fixture checks the library hashes and writes both builds, screenshots and a comparison report to a new directory.

```text
node tests/fixtures/egret-migrate-dynamic-ui/verify.mjs --legacy-libs <Egret-5.2.7-build> --engine <egret2d.mjs> --esbuild <esbuild-module> --playwright <playwright-module> --browser <chromium-executable> --out <new-directory>
```

One candidate for a combined online benchmark is UniversalIdle on Egret 5.2.33. Its project includes game-specific EXML and DragonBones data. A complete run needs a rebuilt client, a generated `config.pack` and the game's STOMP and MongoDB services. The checked-in client has no confirmed game path that plays the bundled character. Its end-to-end gameplay, persistence and artwork rights still need independent evidence. [Pinned source](https://github.com/MoeCrow/UniversalIdle/tree/dc200eeee78318dc6d3ab9760196c9be3e8e4e41)

Use the comparator with a fixed legacy browser build and a fixed target bundle. For older Wing projects, 5.0.15 stores the SDK in `egret_version`. The 5.1.9 profile reads matching engine and compiler declarations. A preloaded tween module in these two profiles does not convert game-side calls to unsupported tween APIs. Register such calls as explicit migration work.

See [project migration requirements](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/legacy-project-migration.md) for the complete migration scope.

## Inspect both routes before choosing a target

Run `egret-migrate inspect --source <old-project>`. The JSON retains the editable Web migration report and adds `routes.web`, `routes.android` and `routes.hostUsage`. Each target supplies a status and a machine-readable `nextAction`. Keep the JSON with the inputs so the next contributor can resume the same action.

For Web, follow the conversion reasons and original manifest order. Projects above the 512-source conversion limit include ordered ranges for reviewing a gameplay slice. Verify dependencies across ranges before attempting a smaller conversion. For Android, supply a compiled 5.3.x directory with `--published <directory>`. Use the published directory as `--source` when editable sources are unavailable. Inspect lists core, module and game groups, missing scripts and byte/count limits. `ready-for-preparation` calls for the native preparer's ABI checks and an actual launch.

Add `--compiler <trusted-typescript.js>` to locate browser globals, channel calls and dynamic resource requests in the authored business scripts and extra startup libraries, or in published business scripts when only the build is available. Optionally pin the compiler with `--compiler-sha256 <sha256>`. The report includes coverage, counts and up to eight example locations per category. Check whether each relevant call executes in the target host.

For a failed Android launch, also supply `--prepared <matching-prepared-directory> --android-run <launch.json>` with `--published`. The run must contain the measured `apkSha256` and the player's `lastError`. A mapped result identifies the packaged script, the original published path and the verified script SHA-256. Earlier preparations can use their saved ordered groups when the mapped bytes match. Keep the APK with the run and compare its digest before attributing the observation to a build. Opening a title, entering a server and completing gameplay each require a separate observation.
