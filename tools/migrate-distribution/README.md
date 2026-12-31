# Egret Migrate: from Egret 5 to Egret 7

English | [简体中文](README.zh-CN.md)

`egret-migrate` turns classic Egret 5 web games, and 2D games of Cocos Creator 3.8, into games of **Egret Engine 7**. They look and play as before, and their code is that of Egret 7, so that you can go on developing them. You run one command, and it has the AI on your computer do the writing and the comparing.

## Rewrite a game

You need three things on your computer:

- [Node.js](https://nodejs.org) 26 or newer. `node --version` tells which one you have. If it is older than 26, install a new one from their page;
- [Git](https://git-scm.com) 2.34 or newer. `git --version` tells which one you have;
- a coding agent, which is an AI that writes code by itself: Claude Code, Codex or WorkBuddy. The desktop app of ChatGPT or Claude is enough as well, because it brings Codex or Claude Code along. The tool finds it by itself, and there is nothing to set up.

Then one command does it. Run it in the folder of the old project, the one with `egretProperties.json`. For a game of Cocos Creator that is the one with `assets` and `package.json`, and it has to hold [a build for the web](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/COCOS.md):

```sh
npx --yes @egret/migrate@1.7.1 auto
```

If Windows says that running scripts is disabled, write `npx.cmd` in place of `npx`, or use the Command Prompt.

It plays the original by itself and has the agent write it anew, until both games play the same. The new project goes beside the old one, which is not changed. You can watch in the browser, and play both games there at the end. You also get a folder that goes on your web site as it is.

The first time it fetches tools of about 300 MB, and never again after that. Then a small game takes about an hour, and a large one several hours. It uses the allowance of your own agent: a subscription costs nothing more. For whoever pays by use, the part of Claude Code came to about $35 for a small game of 20 classes when it was measured, and to one or two dollars for a small wish afterwards. If you have several agents, it uses all of them. `--agent codex`, `--agent claude` or `--agent workbuddy` keeps it to one.

**If you only want to rewrite a game, you need not read any further.** [Have a whole game rewritten](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/AUTO.md) says what happens on the way and where you can have a say.

## What else it does

| Commands | What you get |
| --- | --- |
| `auto` | The above: the whole rewrite in one command, compared with the original screen by screen |
| `guard`, `web` | For a game that was rewritten. `guard` plays it as it was before a change and after it, and shows what a player would notice. `web` makes a folder of it that goes on your web site as it is |
| `study`, `rewrite`, `review` | The same game of Egret 7, step by step and by your own hand: a project of [Egret Wing](https://github.com/cnedwin/Egret_rebuild#play-a-template-in-egret-wing) that you go on developing. Egret Wing is where games of Egret 7 are made: you change them there, try them, and export them for each platform. Pictures, sounds, data, interfaces, skeletons of DragonBones 2 to 5.6, particles and Tiled maps come over by rule, and the ranking of friends in WeChat keeps the program that draws it. What the game does, you or an agent write anew, with the original beside it |
| `port`, `compare` | The old game as it is, with its own Egret 5 modules, while Egret 7 draws the stage. It stays an Egret 5 project: to change it, edit the old sources and port them again |
| `inspect`, `convert`, `verify` | A project that uses supported APIs only, moved by rule onto Egret 7 display objects |

Migrate 1.7.1 targets Engine 7.7.0 by default. `auto`, `guard` and `web` bring the engine along. The other commands take the one that you provide: `npx --yes @egret/migrate@1.7.1 doctor` tells which local build it found. To select a different build, pass `--engine ./egret2d.mjs` to `doctor`, `inspect`, `convert`, `port`, `study` or `review`. Omit this option on `rewrite`.

To rewrite a game step by step, begin like this:

```sh
npm install --save-dev --save-exact @egret/migrate@1.7.1 @egret/2d@7.7.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
npx egret-migrate study --source ./old-game --out ./study
npx egret-migrate rewrite --source ./old-game --study ./study --out ./new-game
```

`study` reads the sources, plays the original in a browser and lists everything that the game does. `rewrite` begins the new project, which shows every interface of the old game at once. `design.md` in it says what is left to write. When a part of it is written, `review` plays both games with the same steps and shows where a picture, a word or a sound differs. [Rewrite an Egret 5 game](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/REWRITE.md) goes through each step.

## Keep an old game running

```sh
npx egret-migrate port --source ./old-game --out ./ported
npx egret-migrate compare --ported ./ported --old ./old-game --out ./compared
```

`./ported/web` is the finished web game, and `./compared/index.html` shows the pictures of both sides. It takes projects and published web builds for Egret 5.1.0 to 5.4.1. Read [Port an Egret 5 game](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/PORT.md) for the options, the steps file and the limits.

[Diagnostics](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/DIAGNOSTICS.md) explains every error code.

## Quick start for AI coding agents (Codex / Claude Code / WorkBuddy)

`egret-migrate` is a skill for coding agents as well: once it is exported, they know how to use each of its commands.

The CLI copies the three Bones 7.1.2 playback modules only when a rig qualifies. These files are byte-for-byte identical to 7.1.0 and 7.1.1. The portable skill ZIP contains instructions only.

Use `--auto-bones` on both `inspect` and `convert` for a classic project declaring dragonBones. Check `original.bones[].playback` in `conversion.json`. For ambiguous names, supply a reviewed `--bones` map of RES triples. Add `"compatibilityOnly": true` to a mapping to keep its previous player. See the [conversion rules and browser checks](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.md).

Download the CLI archive and portable skill ZIP from the [Migrate 1.7.1 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.7.1). To install the CLI from public npm, run the following command.

```sh
npm install --save-exact @egret/migrate@1.7.1
```

To use GitHub Packages, add `@cnedwin:registry=https://npm.pkg.github.com` to the project’s `.npmrc` and sign in to GitHub Packages with read access. Keep `@egret` on public npm to download the engine.

```sh
npm install --save-exact @cnedwin/egret-migrate@1.7.1
```

Export the built-in agent skill directly into your agent's `skills/` directory (such as `~/.codex/skills`, `./.claude/skills`, or your WorkBuddy workspace skills folder):

```sh
npx --no-install egret-migrate skill --out ./.claude/skills
```

Your coding agent can then follow `egret-migrate/SKILL.md`. It rewrites the game by default, and `rewrite.md` beside it says how. It uses `port` and `compare` when the old game only has to run again, and `inspect`, `convert`, `rebuild` and `verify` when you ask for a converted project.

## Reviewing a 7.7.0 migration

Read `engine.features.display` in `doctor` and `routes.targetHost.display` in `inspect`. Build with `--with migrate-full,display` for optional display exports. Compare order, click targets on overlaps and transparent pixels, cache invalidation and stage reentry. On 7.5 or a reduced build, clicks may fall back to geometry. Keep synchronous `drawToTexture`. Use `drawToTextureAsync` explicitly only in Web code that can await a snapshot of a node bound to this engine. Optional display hints remain advisory under `--strict-api`. Check `engineReview.hosts.web.pending` separately.

Run `inspect --source ./old-game --target-host web --engine ./egret2d.mjs` to check the actual bundle for `CustomFilter` and image sizes. Read `routes.targetHost`. For the old Android adapter, use `--target-host legacy-android` and omit `--engine`. Its page and pixel limits apply only to that adapter.

`review` checks direct and offscreen draws separately. A WebGL2 fallback fails a requested WebGPU comparison. `compare` reports missing and half-size images, shader budget warnings and repeated uploads. The loading screen that `rewrite` creates prepares up to four loaded pages for the first view. If preparation fails, the game can upload them when drawing.

Automatic discovery only selects local `egret2d.mjs` or `@egret/2d` builds marked 7.7.0. Use `--engine` or `EGRET_MIGRATE_ENGINE` to select another build explicitly. Use `egret-migrate doctor --engine ./egret2d.mjs` to check the engine version and SHA-256. `rebuild` keeps the pinned engine. To move to 7.7.0, run `egret-migrate upgrade --source ./converted --engine ./egret2d.mjs --engine-version 7.7.0 --out ./upgraded`. Check `previousTarget` and `target` in `conversion.json`. Repeat the same scenario and save checks in the new directory and retain the earlier results separately.

Rebuilds pinned to 7.3.2, 7.4.0, 7.5.0 or 7.6.0 still support qualifying standalone RES KTX2 images. When upgrading to 7.7.0, keep the old directory and compare project IDs. Save progress in the old game, then load it in the upgraded game using the same browser profile, scheme, host and port.

### Standalone KTX2 images on the Web

Use a 7.7.0 browser bundle with KTX2 support. Declare existing files as RES `image` with the lowercase `.ktx2` extension. Each must hold one 2D sRGB UASTC 4×4 image with one mip level. For images with alpha, premultiply the colour channels by alpha and set the premultiplied flag. Migrate preserves the bytes and does not compress PNGs into KTX2. Review `gap-report` and `convert` for invalid files, mismatched extensions and unsupported atlas pages. Keep PNGs for atlases, bitmap fonts, pixel reads and native targets.

Only these Web conversions copy the verified Basis Universal 2.50 transcoder into `web/basis/`. Check the images and runtime files under `ktx2` in `conversion.json`. Keep the JS, WASM, `LICENSE.txt` and `NOTICE.txt` together. Serve over HTTP or HTTPS and allow `blob:` workers in your CSP. Test decoding and display in the target browser after the container checks.

### DragonBones rendering in Migrate 1.3.0

Convert the original again to capture solid CSS backgrounds behind the transparent canvas. Compare additive effects and check that tint follows rotated attachments. With smoothing on, the shared WebGL2 and WebGPU hosts of Egret 7.2.7 and later can use `linear-srgb`. Sampling defaults to `region`. For a matching, singly bound atlas with no rotated regions and verified transparent padding around every region, Web can use `page` with `linear-srgb`. The 7.2.6 browser bundle falls back to `linear`. Native playback requires `region` with `linear` or `nearest`, even for padded atlases. Use `pixel-crisp` for nearest sampling.

Migrate 1.3.0 converts slot colours with the classic Egret 5 transform. Flashes match Egret 5 on every texel and other tints come close, though plain multiplied tints change from earlier conversions. A tint whose multiplier plus offset passes full scale is clamped and listed as a `MIGRATE_DRAGONBONES_TINT_CLAMPED` finding. Easing curves of several segments play every segment, and a malformed curve is refused with `MIGRATE_DRAGONBONES_UNSUPPORTED`. A game converted by an earlier version keeps its previous colours and curves until it is converted again.

### Resources and optional modules

On 7.2.6, 7.2.7, 7.3.0, 7.3.1, 7.3.2, 7.4.0, 7.5.0, 7.6.0 and 7.7.0, a non-interlaced 8-bit RGB or RGBA PNG within browser texture limits can retain its original bytes with one nonempty caBX chunk before the first IDAT. Every chunk must pass its CRC check. This does not authenticate credentials. For a target earlier than 7.2.6 or a file requiring re-encoding, keep the original and supply a separate compatible runtime image.

Use `egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput` to look up a binding and its requirements. Replace the version and symbol with those of your game. In `gap-report`, review `adapters` for custom modules and repeated host calls. Check the selected scripts with `inspect`. Use `convert --strict-api` to stop on reported API and engine gaps.

For alias analysis and static EXML strings, supply an external `typescript@5.9.3` installation with `--typescript <path-to-lib/typescript.js>`. The CLI checks the compiler file against a pinned SHA-256. It can precompile anonymous `.skinName` literals and same-file constants on recognized EUI controls. Inline skin parts are available before stage entry. Test dynamic bindings, tab clicks, text input and page changes on the target build. Dynamically generated XML needs adaptation.

If a supported 5.0.15, 5.1 or 5.2 project lacks `manifest.json`, add `--auto-source-order` alongside `--typescript` on `gap-report`, `inspect` and `convert`. Review `sourceOrderPlan` and test startup. For a disputed order, use `--source-order <order.json>` instead. Only after reviewing a reported historical sRGB profile, pass `--allow-legacy-srgb` to `gap-report` and `convert`. Unknown or non-sRGB profiles require re-export. Check colors against the original.

`rebuild` and `upgrade` preserve recorded strict checks, order inference and historical sRGB approval. Repeat `--typescript` for semantic conversions.

Check the exact browser bundle. The default `@egret/2d@7.7.0` omits bitmap fonts and editable text. If strict conversion returns `MIGRATE_ENGINE_FEATURES`, select a matching bundle with the required entries. For example, from a built [v7.7.0 engine checkout](https://github.com/cnedwin/Egret_rebuild/tree/v7.7.0) with `ESBUILD` set to the installed esbuild module, create a new output directory with this command.

```sh
node tools/pack-single-file.mjs --esbuild "$ESBUILD" --version 7.7.0 --with migrate-full,display --out ./migrate-engine
egret-migrate doctor --engine ./migrate-engine/egret2d.mjs
```

Pass `--engine ./migrate-engine/egret2d.mjs` to `convert` and retain its SHA-256. The installed CLI and the engine build are separate.

## Core CLI commands

In a folder where the package is installed, put `npx` in front of these. Anywhere else write `npx --yes @egret/migrate@1.7.1` for `egret-migrate`.

```sh
egret-migrate --version
egret-migrate doctor
egret-migrate auto [--source <Egret-5-or-Cocos-3.8-project>] [--out <new-project>] [--old <running-build>] [--agent claude|codex|codebuddy]
egret-migrate guard [--project <new-project>] [--keep]
egret-migrate web [--project <new-project>] [--out <folder>]
egret-migrate study --source <Egret-5-or-Cocos-3.8-project> --out <new-folder> [--old <running-build>] [--steps <steps.mjs>] [--view 720x1280] [--query name=value]
egret-migrate rewrite --source <Egret-5-or-Cocos-3.8-project> --study <study-folder> --out <new-project> [--old <running-build>] [--id <project-id>] [--title <name>]
egret-migrate review --study <study-folder> --game <built-web-game> --out <new-folder> [--project <new-project>] [--old <running-build>] [--steps <steps.mjs>] [--view 720x1280] [--backend webgpu|webgl2] [--engine <egret2d.mjs>]
egret-migrate port --source <Egret-5-project-or-web-build> --out <new-folder> [--release] [--classic-modules <Egret-5-release>] [--backend webgl2|webgpu|auto]
egret-migrate compare --ported <port-folder> --out <new-folder> [--old <running-old-build>] [--steps <steps.mjs>] [--view 720x1280] [--density 1]
egret-migrate gap-report --source <Egret-5-project> --merge-manifests --auto-bones
egret-migrate inspect --source <Egret-5-project> [--target-host web|legacy-android] [--engine <egret2d.mjs>] --merge-manifests --auto-bones
egret-migrate convert --source <Egret-5-project> --out <Egret-7-project> [--engine <egret2d.mjs> --engine-version <7.x.y> --esbuild <esbuild-module>] --merge-manifests --auto-bones
egret-migrate rebuild --source <editable-conversion> --out <new-build-dir> [--esbuild <esbuild-module>]
egret-migrate verify [--old <old-index.html>] --converted <Egret-7-project> --scenario <scenario.mjs> [--playwright <playwright-module>] --out <evidence-dir>
egret-migrate upgrade --source <Egret-7-project> --out <upgraded-project> --preset hd-smooth
```

Converted projects already bundle the required classic compatibility bridges locally and run without extra runtime dependencies. Advanced projects that wire custom assemblies manually may also import `@egret/migrate/web`, `@egret/migrate/protocol`, `@egret/migrate/theme-factories`, `@egret/migrate/android`, or `@egret/migrate/scene`.

Full workflow documentation and scope boundaries: [Egret Migrate guide](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.md).
