# Diagnostics

English | [简体中文](DIAGNOSTICS.zh-CN.md)

Egret Migrate gives a code whenever it stops or has something to point out. For each code, this page says what the tool found and what to do next. The [README](README.md) describes the commands. [Rewrite an Egret 5 game](REWRITE.md) describes `study`, `rewrite` and `review` in detail, and [Port an Egret 5 game](PORT.md) `port` and `compare`.

## Where a code appears

A command that fails ends with exit code 1 and writes one line of JSON to standard error. At a terminal, `auto`, `guard` and `web` say the reason in words and put the code after it. The JSON looks like this:

```json
{"status":"failed","diagnostic":{"code":"…","message":"…","details":{}},"next":"…"}
```

Look up `code` on this page. `message` and `details` name the file, line or value it is about. `next` is there when another command can help.

- `port` reads the whole project before it stops, so one run lists every problem. The error itself is `PORT_REFUSED`. The problems are in `details.problems`, each with its own `code`, `path` and `message`. Notes do not stop a port. They are in `notes` of the report and of `port.json`.
- `inspect` puts codes into `conversion.reasons`, `conversion.diagnostics` and `findings`. `gap-report` puts them into `issues`, `admission` and `findings`. What is in `findings` does not stop a conversion.
- For a 5.3 project, `convert` collects its open points in `details.reasons` and `details.diagnostics` of `MIGRATE_REVIEW_REQUIRED`.
- A game made with `convert` throws errors with a `LEGACY_` code while it runs. Read `code` on the error in the browser console or in the rejected Promise. A game made with `port` runs on its own Egret 5 modules and does not throw these.

A code without the prefix `AUTO_`, `GUARD_`, `WEB_`, `STUDY_`, `REWRITE_`, `REVIEW_`, `PORT_`, `COMPARE_`, `MIGRATE_` or `LEGACY_` comes from Node.js. `ERR_PARSE_ARGS_UNKNOWN_OPTION` is an option that the command does not have, `ENOENT` is a file or folder that does not exist, and `EEXIST` is an output folder that exists already.

There are three routes to Egret 7. `rewrite` begins a new Egret 7 project, in which the behaviour of the game is written anew. `port` keeps the project as it is and lets Egret 7 draw it. `convert` rewrites the project for Egret 7 display objects and takes only the forms it knows. Where a row below says "use `port`", run this command. The project needs no change for it:

```sh
egret-migrate port --source <project or published web build> --out <new directory>
```

## auto, guard and web

`auto` runs `study`, `rewrite` and `review` below. When one of them fails, the code of `auto` is `AUTO_STEP`, and `message` begins with the name of that command and gives its words. `guard` compares by itself, so it ends with codes such as `REVIEW_OUTPUT` or `COMPARE_BROWSER`. After you have settled the cause, run the same command again. `auto` goes on where it was.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `AUTO_ARGUMENTS` | The source folder lacks an Egret `egretProperties.json` or a Cocos Creator 3.8 project `package.json`, `--run` belongs to another migration, or the selected engine file is missing. A steps file may also be missing, have a duplicate name or import code from outside its folder. | Check the paths named in `message`, including `--engine` and `EGRET_MIGRATE_ENGINE`. In the original project folder you can omit `--source` and `--out`. |
| `AUTO_OUTPUT` | The new project or the folder of the migration already holds something else, or lies in the old project. Or a new project that was begun is no longer in its place. | Name a new folder outside with `--out` or `--run`, or move the new project back, as `message` says. |
| `AUTO_RUNNING` | Another process works on this migration. `message` names it, and the address of its page. | Look at that page, or stop the process with Ctrl+C first. If that process is something else, delete `running.json` in the folder of the migration. |
| `AUTO_STATE` | The folder of the migration was written by a version that keeps its notes in another form. | Go on with the version that began it, or begin in a new folder. |
| `AUTO_GIT` | Git is missing or older than 2.34, the new project belongs to a larger repository by now, or Git refused a step in it. | Install or update [Git](https://git-scm.com), open a new terminal, and run the same command there. Otherwise do what `message` says, for instance close a program that holds a file open. |
| `AUTO_INSTALL` | npm could not install a tool, or it cannot be used afterwards. `message` says why: no connection, a full disk, a folder that may not be written to, or a file that is not on the network yet. It tries again by itself for a while when the connection was lost or a file was released just now. | Do what `message` says and press **Try again**, or run `auto` again. What was fetched is kept. You can also install the package yourself and say where it is with `--typescript`, `--playwright`, `--engine` or `--wing`. |
| `AUTO_BROWSER` | This computer has no Chrome or Edge, and a browser could not be fetched. | Check the network and run the same command again, or install Chrome or Edge yourself. |
| `AUTO_WING` | Egret Wing was not found under `--wing`, did not start, or refused a request. | For `auto`, read `wing/wing.log` in the folder of the migration. For `guard` and `web`, read `~/.egret-migrate/wing/wing.log`, on Windows `%LOCALAPPDATA%\egret-migrate\wing\wing.log`. |
| `AUTO_ENGINE` | Wing could not fetch the engine that the project needs. | Check the network and run the command again. |
| `AUTO_AGENT` | There is no agent on this computer to write the game, or `--agent` names something else. | Install the command line of Claude Code, Codex or WorkBuddy, and run the command again. `--agent` takes `claude`, `codex`, `workbuddy` or a module that exports a function. |
| `AUTO_ORIGINAL` | The original does not run, so there is nothing to compare with. A project of Cocos Creator also stops here when it is not of version 3.8, when its `.meta` files are missing, when it has no build for the web, when that build was made from other sources or scrambled, or when the game has models in 3D or animations of Spine, which cannot be brought over. | `message` names the cause, and for Cocos Creator also what to do. For Egret 5, [port: what stops it](#port-what-stops-it) says it. With `--old` it plays the build that you name, and with `--anyway` it leaves the models and the animations of Spine out. |
| `AUTO_STEP` | One of the commands that `auto` runs ended without a report. | `message` has its last words. Run `auto` again: it goes on with this step. |
| `AUTO_EXPORT` | The pages that Wing exported cannot be unpacked. | Run the command again. If it stays, report it with the version of Wing. |
| `GUARD_INPUT` | The project is not one of Wing or not in Git, `--from` names no version of it, or `design/steps` has no steps. | Correct what `message` names. |
| `WEB_INPUT` | The folder is no project of Egret Wing. | Run `web` in the folder of the new project, or name it with `--project`. |
| `WEB_OUTPUT` | The folder for the web site exists and holds something else than this game. Nothing in it was touched. | Name another folder with `--out`. |

## study, rewrite and review

What keeps the original from running does not stop `study`. The `README.md` that it writes names these things under "What stops it from running", in the words that `port` has for them.

`study` ends with exit code 1 when the original could not be played. `review` does so when a screen, a sound or a value is `different`, when steps stopped on the way, when only the new game reports an error, or when the ledger is not complete. Those are results and have no code. [The guide](REWRITE.md) explains them. `study` and `review` play the games as `compare` does, so its codes can appear here too.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `STUDY_SOURCE` | `--source` is not a folder, or it holds no game: neither `egretProperties.json`, nor the `package.json` of a project of Cocos Creator 3.8, nor both `index.html` and `manifest.json`. Or it is a project of Cocos Creator of another version, or one whose `assets` lack the `.meta` files. | Pass the folder of the project, or the one that `egret publish` wrote. Open a copy of a project of Cocos Creator 3.0 to 3.7 in version 3.8 first, which upgrades it. Copy a project of Cocos Creator with all its `.meta` files. |
| `STUDY_INPUT` | A file given with `--steps` does not exist, cannot be read or has no default function, or the folder given with `--old` has no `index.html`. | Correct the option that `message` names. |
| `STUDY_TYPESCRIPT` | TypeScript 5 was not found, and the sources are read with it. | Run `npm install --save-dev typescript@5.9.3`, or pass `--typescript <5.x module>`. Other major versions do not work. |
| `STUDY_OUTPUT` | The output folder exists already, or lies inside the old project. | Name a new folder outside the project. |
| `STUDY_NOT_BEGUN` | In `stops` of the report: the page of the game opened, but no game came up in it, or the steps took no picture of it. `message` says what went wrong. If nothing did, the page waits for parameters in its address, for a login or for a server, or it lacks files, which `absent` names. | Look at the pictures of the study. When files are missing, pass a whole copy of the game with `--old`. Pass what the page needs with `--query name=value`, once for each, or write a steps file that gets past it, and study the game again. A steps file takes a picture with `await player.shot('start')`. |
| `STUDY_NO_BUILD` | In `stops` of the report: a project of Cocos Creator has no build for the web, so the original could not be played. The rest of the study is there. | Open the project in Cocos Creator, choose Project > Build, make a build for Web Mobile with Debug ticked, and study the game again. A build that lies elsewhere is passed with `--old <folder>`. |
| `REWRITE_INPUT` | `--study` is not a folder that `study` wrote or is of another game, `--source` is a published build, a project of Cocos Creator has no scene that can be read or lacks the `.meta` file beside each file in `assets`, or `--id` has something else than small letters, digits and hyphens. | Correct the option that `message` names. Copy a project of Cocos Creator with all its `.meta` files. Without its sources a game cannot be rewritten: use `port`. |
| `REWRITE_TYPESCRIPT` | TypeScript 5 was not found, and the sources are read with it. | Run `npm install --save-dev typescript@5.9.3`, or pass `--typescript <5.x module>`. Other major versions do not work. |
| `REWRITE_OUTPUT` | The output folder already holds something, or lies inside the old project. | Name a new folder outside the project. |
| `REVIEW_INPUT` | `--study` is not a folder that `study` wrote, `--game` or `--project` is not a folder, `--game` holds neither web pages nor a project, or a file given with `--steps` does not fit. | Correct the option that `message` names. Export the web pages of the game in Wing, pass their folder with `--game` and the project with `--project`. |
| `REVIEW_LEDGER` | `design/ledger.json` of the project is not valid JSON. | Correct the syntax. |
| `REVIEW_OUTPUT` | The output folder of `review` or `guard` exists already. | Name a new folder. |

## Shaders

`study`, `rewrite`, `review` and `gap-report --typescript` say of every `CustomFilter` whether it goes over by itself, goes over and wants a look, or needs a hand. Each note has the line of the TypeScript, the line of the shader and the next step. What the shader compiler of Egret 7 refuses stands here too, as `SHADER_` before its own code.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `SHADER_SOURCE_FROM_RUN` | The source is put together while the game runs. It was taken from there. | Look for another one that the game makes elsewhere, and play there too. |
| `SHADER_SOURCE_UNKNOWN` | Neither the sources nor the run gave the text of the shader. | Play to where the game uses it: `study --steps <file>`. Or write the text into the sources as a constant. |
| `SHADER_SOURCE_EMPTY` | The fragment shader is empty, so the original drew nothing with it. | Take the filter away, or find out what the game meant. |
| `SHADER_INNER_FIELD` | The game writes to a field inside Egret 5, such as `$fragmentSrc`. | Make one filter for each text and change `filters` instead. |
| `SHADER_VERTEX_DEFAULT` | The vertex shader does what the usual one does, and is left to the engine. | Nothing to do. |
| `SHADER_VERTEX_MOVES` | The vertex shader moves corners, which a 2D shader of Egret 7 does not do. | Move the place that is read in the fragment shader, or draw with a `Mesh2D` whose corners the game moves. |
| `SHADER_SECOND_PICTURE` | The shader reads a second picture. The game bound it itself, or the shader read the object's own picture twice. | Write it with `createShader2D` and name the picture under `textures`. |
| `SHADER_UNIFORM_WORKED_OUT` | The game works out what a uniform begins with, for example from an argument of a constructor. | Pass it to `create…Filter({ … })` where the new game makes the filter. |
| `SHADER_UNIFORM_MISSING` | The shader reads a uniform that the game never gave a value. It was 0. | Check that 0 is meant. |
| `SHADER_UNIFORM_LIST` | A uniform holds something else than a number or `{ x, y, z, w }`. | Give a number for each name. |
| `SHADER_TEXTURE_SIZE` | The shader reads `uTextureSize`: the whole atlas for a picture drawn directly, the object for one drawn over an offscreen canvas. | Look at the pictures of `review`, above all when the picture now lies in another atlas. |
| `SHADER_SCREEN_PLACE` | The shader reads `gl_FragCoord`, so it depends on the size of the canvas. | Use the place on the picture instead, or compare at every size that matters. |
| `SHADER_SHEET_COORDINATES` | Places are those on the whole atlas, because the object shows a part of one. | `convert` keeps the atlas, and nothing changes. `rewrite` cuts it into pictures, and a place then goes from 0 to 1 over the object: reckon with the scaled coordinates that the note gives. |
| `SHADER_TWO_WAYS` | The original drew it directly at times and over an offscreen canvas at others. Places differ between the two. | Compare both. |
| `SHADER_PADDING` | The filter draws beyond its object. | Look at the edges in the pictures. |
| `SHADER_IN_A_ROW` | The object wears more than one filter. | Keep their order. `convert` takes no `CustomFilter` together with another kind. |
| `SHADER_UNDER_CACHE` | It lies under `cacheAsBitmap`, so the original drew it only when the cache was made anew. | Decide whether it should move. |
| `SHADER_WITHOUT_ALPHA` | The shader gives no heed to the opacity of the object. | Nothing, unless the object fades. |
| `SHADER_LOW_PRECISION` | `lowp` or `mediump` is asked for, and Egret 7 counts more finely. | Look at the pictures when it hides a random pattern. |
| `SHADER_BY_FRAME` | A number moves by a step in each frame. The new file moves it by the second, as fast as the original was meant to be. | Give `advance…` the seconds of the frame. |
| `SHADER_MOVES_ITS_OWN_WAY` | The game moves a number with more than a step in every frame: there and back, by a tween, or by the time that passed. | Write those lines again and set `filter.uniforms`. |
| `SHADER_BACKEND_MISMATCH` | The shader page used a different backend or reported none. | Compare `requestedBackend` and `backend` for each path. Retest on a device that supports the request. A ledger entry cannot waive this failure. |
| `SHADER_NOT_SEEN` | The run did not come to where the game draws it. | Add a `--steps` that goes there and run `study` again. |
| `SHADER_OLD_NOT_DRAWN` | Egret 5 of the original could not draw the shader here. | Read the errors beside it, and run `review` where a graphics card is at hand. |
| `SHADER_OLD_NO_EFFECT` | The original looks the same with the shader and without, so nothing is proved. | Play to a moment where it shows. |
| `SHADER_OLD_STOOD_STILL` | The original looks the same at every moment, though its numbers move. | Run `study` longer, or with other steps. |
| `SHADER_FEW_MOMENTS` | A shader that moves is judged by three moments or more. | Run `study` longer there. |
| `SHADER_NEW_NOT_DRAWN` | The file of the new project could not be drawn. | Read the errors beside it. |
| `SHADER_NEW_NO_EFFECT` | The new side looks the same with the shader and without. | Check the names of its uniforms and `filters`. |
| `SHADER_NEW_STANDS_STILL` | The original moves and the new side does not. A picture in the place of a shader is not the shader. | Use the shader, and call `advance…` in every frame. |
| `SHADER_PICTURE_DIFFERS` | More than 2 % of the dots differ at some moment. | Lay the two pictures beside each other. The notes of the shader name what may cause it. |
| `SHADER_SOFTWARE_RENDERER` | The pictures were drawn by software. | Run `review` on a machine with a graphics card before you speak of real devices. |
| `SHADER_NOT_WORN` | The original wore the shader on the way that was played, and the new game does not. | Set `filters` where the original did. |
| `SHADER_NUMBERS_STAND_STILL` | The new game wears the shader, and its numbers never move. | Call `advance…` in every frame of the screen. |

## port: what stops it

These codes are in `details.problems` of `PORT_REFUSED`. Nothing has been written yet, so you can settle them all and run the same command again.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `PORT_REFUSED` | At least one problem stops the port. | Read `details.problems` and settle each entry with the rows below. |
| `PORT_SOURCE` | `--source` is not a folder, or it holds neither `egretProperties.json` nor both `index.html` and `manifest.json`. | Pass the project folder that holds `egretProperties.json`, or the folder that `egret publish` wrote. |
| `PORT_JSON` | `egretProperties.json` or `manifest.json` is not valid JSON. `path` says which. | Correct the syntax. The classic build writes `manifest.json`: run `egret build` again, or delete the file and `port` works out the script order itself. Publish a published build again. |
| `PORT_CLASSIC_MODULES` | The folder given with `--classic-modules` does not hold `egret/egret.js`. | Pass the folder that directly contains `egret/egret.js`, `egret/egret.web.js` and `eui/eui.js`. In an Egret 5 release this is `build`. |
| `PORT_MODULES_MISSING` | The project has no copy of some engine modules that `egretProperties.json` lists. `modules` names them. | Run `egret build -e` in the project, which puts them into `libs/modules`. Or pass `--classic-modules` with the `build` folder of an Egret 5 release. |
| `PORT_MODULE_MISSING` | The engine module has `egret.js` but no `egret.web.js` beside it. | Run `egret build -e` to put it back, or pass `--classic-modules` with the `build` folder of an Egret 5 release. |
| `PORT_LIBRARY_MISSING` | A library is not in the folder that its `path` in `egretProperties.json` names. | Restore the folder from the project's repository, or correct `path`. |
| `PORT_ENGINE_UNSUPPORTED` | The engine script is not a version from 5.1.0 to 5.4.1. | For a project, pass the modules of a release in that range with `--classic-modules`. For a published build, port the project it was made from. |
| `PORT_PAGE` | There is no page to start from: no `index.html`, no `template/web/index.html`, or not the one given with `--page`. Or the page has no element of class `egret-player`, which names the entry class. | Restore the page or that element, or name another page with `--page <index.html>`. Write its path as seen from the project folder. |
| `PORT_PAGE_SCRIPTS` | The page neither reads `manifest.json` nor lists `egret.web.js` in a `<script>` tag, so the place of the Egret 7 renderer is unknown. | List `egret.web.js` in a `<script>` tag, or start the game from `manifest.json` as the standard page does. In a project you can also choose another page with `--page <index.html>`. |
| `PORT_TYPESCRIPT` | TypeScript 5 was not found, and `bin-debug` does not hold all scripts of the last classic build either. | Run `npm install --save-dev typescript@5.9.3`, or pass `--typescript <5.x module>`. Other major versions do not work. |
| `PORT_TSCONFIG` | `tsconfig.json` has a syntax error. `message` is the text from TypeScript. | Correct `tsconfig.json`. |
| `PORT_SOURCES` | `tsconfig.json` includes no TypeScript source. | Correct `include` or `files` so that they cover the sources of the game. |
| `PORT_SOURCE_MODULE` | The source in `path` has an `import` or `export` statement. That makes it a module, which a classic page cannot load. | Use global names or a `namespace` instead. If the project bundles its modules with a build of its own, publish with that build and port the published folder. |
| `PORT_SOURCE_SYNTAX` | The source in `path` has a syntax error, and its script cannot run. The code can also be in `notes`, with a line number: then the script was written, but it may be wrong. | Correct the source and port again. |
| `PORT_SOURCE_CYCLE` | The sources in `files` extend classes of each other, so no order can load them. | Move a parent class to a file of its own. |
| `PORT_ENGINE` | No versioned engine file with the required port APIs was found. | Pass a local build with `--engine ./egret2d.mjs` or install `@egret/2d@7.7.0`. |
| `PORT_ESBUILD` | The tool runs from its source repository, where it has to build the renderer script first, and esbuild was not found. The npm package does not need this. | Install esbuild, or pass `--esbuild <module>`. |
| `PORT_OUTPUT` | The output folder exists already or lies inside the project. | Name a new folder outside the project. |

## port: notes

The port was written. These codes are in its `notes`, and most of them need nothing from you.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `PORT_COMPILED_SCRIPTS` | TypeScript 5 was not found, so the scripts of the last classic build in `bin-debug` were used. Sources edited since then are not in them. | Run `npm install --save-dev typescript@5.9.3` and port again. Or run `egret build` before you port. |
| `PORT_MANIFEST_STALE` | `manifest.json` does not list every source, so the load order was worked out again. | Usually nothing. If the game fails at start, run `egret build` to renew `manifest.json` and port again. |
| `PORT_ENGINE_VERSION` | `egretProperties.json` names another version than the engine script. The script counts. | Nothing, if it is the script you want. Otherwise pass the right modules with `--classic-modules`. |
| `PORT_MODULE_REPLACED` | The project lists the module `res`, which later Egret 5 releases no longer have. `assetsmanager` was used in its place. | Check that the game loads its resources. |
| `PORT_MODULE_UNUSED` | `egretProperties.json` lists a module that has no script, and the `manifest.json` of the last classic build does not list it either. That build ran without it, and so does the port. | Nothing, or remove the entry. If the game needs the module, restore its folder and port again. |
| `PORT_PAGE_CHOICE` | `index.html` and `template/web/index.html` start the game with different settings. `message` lists them. With another frame rate, what moves by a step each frame runs at another speed. | Nothing, if the page in `path` is the right one. Otherwise port again with `--page` and the other page. |
| `PORT_PAGE_FILE` | The page names a file that the project does not have, in `libs/` or elsewhere. | Restore the file, or remove it from the page. |
| `PORT_THEME` | The theme file in `path` is not valid JSON and was copied as it is, or it lies outside of the project and was not copied. `message` says which. | Correct the syntax, or move the theme into the project. Then port again. |
| `PORT_THEME_LIST` | The theme has `autoGenerateExmlsList` on, so its list of skins was renewed in the port. `message` counts the skins that were added and those that no longer exist. The project itself did not change. | Nothing. If a skin is missing, restore its file and port again. |
| `PORT_BUILD_STEPS` | `scripts/config.ts` runs build plugins that `port` does not run. `message` names them. | If the game needs what they write, run that build first or add the files to the project, and port again. |
| `PORT_FILES_LEFT` | Neither the page nor the code names these entries of the project folder, so they were not copied. | If the game needs one, move it into `resource`, or copy it into `web` of the port. |
| `PORT_LINKS_LEFT` | Links in the project lead to no file, or back to a folder that holds them. `message` lists them. Everything else was copied. | If the game needs one, restore what it leads to and port again. |
| `PORT_NOT_MINIFIED` | esbuild was not found, so the scripts of this release build are not minified. With a script in `path`, esbuild could not read that one, and it was copied as it is. | Install esbuild and port again if size matters. A script in `path` needs nothing if the game runs. |

## compare

The renderer counts these engine warnings in `renderer.diagnostics.warnings`.

- `BACKEND_FALLBACK` Automatic selection used a fallback. Record the actual backend.
- `TEXTURE_MEMORY_SHORT` The device ran short of texture memory. Check `peakMissing` and `peakHalved`. Reduce the number or size of visible pages.
- `FRAME_SHADER_BUDGET` A frame exceeded its shader budget. Check material and texture combinations and the number of offscreen draws.
- `SHADER2D_COMPILE_FAILED` Shader compilation failed on the target backend. Check the source and parameters separately on that backend.

`compare` also ends with exit code 1 when the two games differ. That is a result and has no code. [The guide](PORT.md) explains each status.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `COMPARE_INPUT` | An option does not fit: `--ported` is not a folder that `port` wrote, `--old` has no `index.html` or lacks scripts that its page loads, its `manifest.json` is not JSON, `--view` is not a size like `720x1280`, the file given with `--storage` is not JSON, `--raster` is neither `gpu` nor `cpu`, the file given with `--steps` has no default function, or the output folder exists already. | Correct the option that `message` names. If `--old` was never built, build the original first or leave the option out. |
| `COMPARE_BROWSER` | Playwright was not found, or no Chromium browser started. The tool tries the browser of Playwright, then Chrome, then Edge. `study` tells this in `stops` and still writes what it has read. | Run `npm install --save-dev playwright-core`, or pass `--playwright <module>`. Name another browser with `--executable <browser>`. |

## Any command

| Code | What the tool found | What to do |
| --- | --- | --- |
| `MIGRATE_ARGUMENTS` | A required option is missing, the command does not exist, a value is out of range, or two options exclude each other. Or the command needs esbuild, Playwright or an Egret 7 browser bundle and did not find it. | Follow `message`: it names what is missing or misspelled and gives the options of the command. `egret-migrate doctor` shows which tools are missing. |
| `MIGRATE_NODE` | The Node.js of this computer is too old. `auto`, `guard` and `web` look first, and the other commands stop once they need something that it does not have. | Install Node.js 26 or newer from [nodejs.org](https://nodejs.org), open the terminal anew, and run the same command again. |
| `MIGRATE_FAILED` | An error that has no code of its own. Examples are damaged JSON in a file given as an option, and a `--steps` file with a syntax error. | Read `message`, which is the text of the original error. |

## convert, inspect and gap-report

`convert` takes only what it knows how to rewrite. `gap-report` collects these points with the files they concern, and names options worth trying in `recommendedConvertFlags`.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `MIGRATE_REVIEW_REQUIRED` | `convert` found points it cannot settle itself. `details.reasons` lists their codes, and `details.diagnostics` has more on them. | Look up each code in this table, or use `port`. |
| `MIGRATE_VERSION_UNSUPPORTED` | The command does not take this Egret 5 version. `convert` takes 5.1.7, 5.1.9, 5.2.x, 5.3.x and Egret Wing projects of 5.0.15. `compile-classic` and the Android build checks take 5.3.x only. | Use `port`, which takes 5.1.0 to 5.4.1. If only `engineVersion` and `compilerVersion` in `egretProperties.json` differ, make them equal. |
| `MIGRATE_MODULE_UNSUPPORTED` | `egretProperties.json` lists a module that is not one of Egret's own or that has a `path` of its own. Or it does not list `egret`. | Use `port`, which keeps third-party libraries. For `convert`, remove the entry, move plain TypeScript into `src`, and supply other calls with [`provideBindings`](compat/README.md). |
| `MIGRATE_BOOTSTRAP_ADAPTER` | `initial` in `manifest.json` loads scripts besides Egret's own modules. `inventory.scripts.extraInitial` of `inspect` lists them. | The same as for `MIGRATE_MODULE_UNSUPPORTED`. |
| `MIGRATE_TARGET_UNSUPPORTED` | `target.current` in `egretProperties.json` is not `web`. | Set it to `web` if the game also runs in a browser. Or use `port`, which does not read this field. |
| `MIGRATE_ENTRY` | `index.html` does not have exactly one `<div>` of class `egret-player`, or one of its settings is not accepted: an entry class with a dot in its name, a content size that is not a whole number from 1 to 8192, a scale mode such as `noScale`, or a frame rate that is not a whole number from 1 to 240. | Correct the setting, or use `port`. |
| `MIGRATE_HTML_BOOTSTRAP` | The page of a 5.3 project does more than list its scripts and call `egret.runEgret();`. It has a script, button, link or event handler of its own, for example. The standard page that loads `manifest.json` counts too. `convert` writes a new page without all this. | Use `port`, which keeps the page. For `convert`, reduce the page to the scripts in the order of `manifest.json` and `egret.runEgret();`. |
| `MIGRATE_SOURCE_ORDER` | The load order of the scripts is not known. `game` in `manifest.json` is missing, empty or has an entry outside `bin-debug`, or the list given with `--source-order` does not fit. | Run `egret build` to renew `manifest.json`, or pass `--source-order <json>`, a list of `src/….ts` paths. A project before 5.3 without `manifest.json` can use `--auto-source-order` with `--typescript`. `port` finds the order itself. |
| `MIGRATE_SOURCE_ORDER_CYCLE` | `--auto-source-order` found sources that need each other while they load. `details.cycle` lists them. | Write the order yourself and pass it with `--source-order <json>`. Or use `port`, which only needs each parent class before its children. |
| `MIGRATE_SOURCE_LIMIT` | The project has more sources than the limit, which is 512 unless you set it. | Pass `--max-sources <1..4095>`. `port` has no such limit. |
| `MIGRATE_SOURCE_MISSING` | `manifest.json` lists scripts whose sources are not in `src`. `inventory.scripts.missingSources` names them. | Run `egret build`, since the list is older than the project. `port` leaves such names out. |
| `MIGRATE_UNLISTED_SOURCE` | `src` holds sources that `manifest.json` does not list. `inventory.scripts.unlistedSources` names them. | Run `egret build` to renew the list, or delete sources that are no longer used. `port` adds them itself. |
| `MIGRATE_INPUT_FILE` | A file that the command needs is missing, too large, or not a regular file, such as a symbolic link. `details.path` names it. Without `details`, it is `index.html`, `manifest.json`, `resource/default.res.json` or `resource/default.thm.json` of a 5.3 project. | Restore the file, or put a real file in place of the link. If the project keeps its resource list or theme elsewhere, name it with `--resources <manifest>` or `--theme <theme>`. |
| `MIGRATE_INPUT_JSON` | The file in `details.path` is not valid JSON. | Correct its syntax. |
| `MIGRATE_INPUT_CHANGED` | A project file changed while the command was reading it. | Stop the build or watcher that writes to the project, then run the command again. |
| `MIGRATE_INVENTORY_LIMIT` | `src`, `libs` or `resource` holds more than the command reads, for example over 100,000 entries. | Move generated and unused files out of these folders. `port` has no such limit. |
| `MIGRATE_RES_UNSUPPORTED` | An entry of a `*.res.json` file, or the sprite sheet, bitmap font, sound or picture behind it, has a form that `convert` does not take. `details` names it. | Correct the entry or export the file again; `gap-report` has a `suggestedAction` for each. A PNG with an old sRGB profile only needs `--allow-legacy-srgb`. `port` copies resources as they are. |
| `MIGRATE_RESOURCE_MISSING` | A `*.res.json` file names files that do not exist. `inspect` lists them in `inventory.resourceManifests[].missing`, and `gap-report` in `assetPath`. | Restore the files or remove their entries. `port` does not check this, so a missing file fails when the game asks for it, as before. |
| `MIGRATE_EXTERNAL_RESOURCE` | A `*.res.json` file names files on another server. `inventory.resourceManifests[].external` of `inspect` lists them. | Download them into `resource` and change `url`, or use `port`. |
| `MIGRATE_MULTIPLE_RES_MANIFESTS` | A 5.3 project has more than one `*.res.json` file. | Pass `--merge-manifests`, or use `port`. |
| `MIGRATE_THEME_SELECTION` | A 5.3 project has more than one `*.thm.json` file, or it has a theme but does not list the module `eui`. | Pass `--theme <theme>` together with `--merge-manifests`. If the game uses EUI, add `eui` to `modules`. Or use `port`. |
| `MIGRATE_SKIN_MISSING` | The theme lists `.exml` files that do not exist. `inventory.themes[].missing` names them. | Restore the files or remove them from the theme, or use `port`. |
| `MIGRATE_EXML_UNSUPPORTED` | A skin has an element, attribute, binding or state that `convert` does not know, or its XML is not valid. `details` has the path, line and column. | Change that place; `gap-report` lists all of them at once. Or use `port`, which keeps the project's own EUI. |
| `MIGRATE_THEME_UNSUPPORTED` | The theme file is not accepted: it is not valid JSON, has unknown fields or `styles`, lists two skins of the same class, or names a default skin that is not in its list. | Correct what `message` names, or use `port`. |
| `MIGRATE_BONES_MANIFEST` | The project uses DragonBones, and it is not clear which skeleton, atlas and picture belong together. Or the given list does not fit the files. | Pass `--auto-bones`. If that finds no match, pass `--bones <json>` with resource names: `[{"skeleton":"hero_ske_json","atlas":"hero_tex_json","texture":"hero_tex_png"}]`. Or use `port`, which keeps the project's own DragonBones. |
| `MIGRATE_DRAGONBONES_UNSUPPORTED` | A skeleton uses something that the converted player does not have, such as a mesh, IK, a path or a second skin. `details.path` and `details.reason` name it. | Use `port`. For `convert`, export the skeleton again as DragonBones 5.x JSON with pictures on rigid bones only. |
| `MIGRATE_DRAGONBONES_TINT_CLAMPED` | This is only in `findings` and does not stop the conversion. The colour of a slot adds up to more than full brightness, so its middle tones can look different from Egret 5. | Look at that slot in the converted game. If you can see a difference, change the colour in the skeleton, or use `port`. |
| `MIGRATE_MOVIE_ATLAS` | The list given with `--movie-atlases <json>` or one of its pictures is not accepted. It takes 1 to 128 pairs such as `{"data":"action_json","texture":"action_png"}`. | Name the JSON and the PNG of a movie clip, and use each picture for nothing else. Keep it within 8192 pixels a side and 16,777,216 pixels in all. Or use `port`. |
| `MIGRATE_API_REVIEW` | You passed `--strict-api`, and the sources use Egret 5 API that a converted game does not have or that needs a binding. `details.issues` lists file, line and advice. | Change these calls. Or leave out `--strict-api` and test the places that use them. Or use `port`. |
| `MIGRATE_ENGINE_FEATURES` | `details.missing` names absent or unconfirmed capabilities. Projects using `customFilter` or `ktx2` need these features. With `--strict-api` the checks also cover `bitmapfont` and `textInput`. | Run `doctor --engine <file>` on the actual build. Custom filters require the public class, display setter and shader compiler. Try a build made with `tools/pack-single-file.mjs --with migrate-full`. |
| `MIGRATE_COMPILE` | The sources do not compile, or a project with namespaces has a source with `import` or `export`. `details` lists file, line and message. | Correct the sources and convert into a new folder. |
| `MIGRATE_TYPESCRIPT` | `--typescript` is not the unchanged `lib/typescript.js` of `typescript@5.9.3`. Or the conversion used it, and `rebuild` or `upgrade` was run without it. | Install `typescript@5.9.3` and pass its `lib/typescript.js`. `port` takes any TypeScript 5. |
| `MIGRATE_TARGET_VERSION` | The Egret 7 version is not an exact `7.x.y`, or `--engine-version` differs from the version that the file names. | Pass the right file with `--engine <egret2d.mjs>`. Leave out `--engine-version` if the file names its version. |
| `MIGRATE_OUTPUT_OWNER` | The output folder is the project itself, lies inside it, or is reached through a symbolic link. | Name a new folder outside the project by its real path. |
| `MIGRATE_PROJECT_REFUSED` | The new project file was refused: `--transaction` or `--project-id` is not valid, or the skins and sprite sheets are too large for it. `details` has the reason. | Correct the option. If the project is too large, use `port`. |

## compile-classic and compile-theme

These two commands build an Egret 5.3 project with its original TypeScript-Plus compiler. `port` needs neither of them, because it compiles with a standard TypeScript 5. In `static-skins.json`, `gaps` also gives `MIGRATE_EXML_UNSUPPORTED` or `MIGRATE_INPUT_FILE` as the reason for a skin that was left out.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `MIGRATE_COMPILER` | `--compiler` is not the original TypeScript-Plus of Egret, lies inside the game project, or does not match `--compiler-sha256`. `convert` also gives this code when `--esbuild` does not name an esbuild module. | Pass the `typescript.js` of an Egret 5.3 installation outside the project, or correct the hash. For `--esbuild`, name an installed module such as `node_modules/esbuild/lib/main.js`. |
| `MIGRATE_COMPILER_CONFIG` | `tsconfig.json` cannot be used: it has `extends`, `outFile`, `allowJs`, `noEmit`, `isolatedModules` or a `module` setting, covers files outside `src` and `libs`, or a source is an ES module. | Write one `tsconfig.json` without these, or use `port`. |
| `MIGRATE_COMPILER_DIAGNOSTICS` | The configuration or a source has a syntax error. `details` lists file, line and column. | Correct the listed places. |
| `MIGRATE_COMPILER_EMIT` | The compiler did not write exactly one script for each source in `manifest.json`. | Check that `tsconfig.json` and `manifest.json` name the same sources, and run `egret build` to renew `manifest.json`. |
| `MIGRATE_DIAGNOSTIC_BASELINE` | The type errors, the compiler, the engine version or the options differ from the record given with `--baseline`. `details.diagnostics` lists the errors of this run. | Correct new errors. If the change is expected, use the `classic-build.json` of a run without `--baseline` as the new record. |
| `MIGRATE_OUTPUT` | The output folder exists already, lies inside the project, or is reached through a symbolic link. | Name a new folder outside the project by its real path. |
| `MIGRATE_SCRIPT_GROUPS` | The list given with `--groups` does not fit. It is `[{"name":"battle","from":"src/battle/Start.ts"}]`, with a different name for each group and with sources from `manifest.json` in their load order. | Correct the names, the paths or the order. |
| `MIGRATE_SCRIPT_BUDGET` | The scripts are too large for the Android player: over 16 MiB for one script, over 64 MiB together, or over 4096 scripts with the theme. | Remove unused scripts, or move data out of the scripts into resources. |
| `MIGRATE_THEME_FACTORIES` | The compiled theme given with `--compiled-theme` or `--theme-factories` does not fit the project. A skin or a start file changed after the theme was compiled, or `--theme` is missing. | Run `compile-theme` again, then pass its new folder with `--compiled-theme`, together with `--theme <relative-path>`. |
| `MIGRATE_THEME_COMPILER` | `compile-theme` cannot use its input: `--classic` is not the output of `compile-classic --target config` for the same project, a file changed since then, the theme has no skins, or the output folder exists already. | Run `compile-classic` again with `--target config`. Then run `compile-theme` into a new folder. |

## rebuild and upgrade

Both commands start from a folder that `convert` wrote.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `MIGRATE_REBUILD_RECORD` | `conversion.json` is not the record of a finished conversion, or it was changed. | Pass the folder that `convert` wrote. If the record is damaged, convert the original project again. |
| `MIGRATE_REBUILD_ENGINE` | `web/egret2d.mjs` is not the file that the conversion used. | Put the original file back. To change the engine, run `upgrade --engine <egret2d.mjs>`. |
| `MIGRATE_REBUILD_TRANSACTION` | The conversion applied a project transaction, which is a data correction given with `--transaction`. Its copy, `project-transaction.json`, is gone. | Pass the original file with `--transaction <json>`. |
| `MIGRATE_REBUILD_REQUIRED` | The project transaction changes something that only a new conversion can change, such as resources, skins, skeletons or the entry class. Or it sets a stage size or fit that is not valid. | Change the original project and run `convert` again. Use a transaction only for the stage size and fit. |

## verify, preview and skill

| Code | What the tool found | What to do |
| --- | --- | --- |
| `MIGRATE_VERIFY_TARGET` | The folder given with `--converted` is incomplete, or its engine or `project.json` does not match `conversion.json`. | Pass an unchanged folder that `convert` or `rebuild` wrote. |
| `MIGRATE_VERIFY_BONES` | The skeleton files of the converted game do not match `conversion.json`, or they changed during the run. | Run `rebuild` and verify the new folder. |
| `MIGRATE_VERIFY_KTX2` | The KTX2 pictures or the Basis Universal files do not match `conversion.json`, or they changed during the run. | Run `rebuild` and verify the new folder. |
| `MIGRATE_OLD_CHANGED` | The page given with `--old` changed while the old game was running. | Pass a finished build that nothing writes to, then run `verify` again. |
| `MIGRATE_PREVIEW_UNVERIFIED` | The folder given with `--run` is not the result of a passed `verify`. | Run `verify` until it passes, then pass its output folder. |
| `MIGRATE_QR_MODULE` | The module that draws the QR code was not found. | Run `npm install --save-dev qrcode-generator`, or pass `--qr-module <qrcode.mjs>`. |
| `MIGRATE_SKILL_EXISTS` | The folder given with `--out` already has an `egret-migrate` folder. | Move the old folder away and run the command again. |

## Android build checks

`inspect` makes these checks for a 5.3 project when you pass `--published`. With `--prepared` and `--android-run` as well, it finds the script that a failed start on a phone was about.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `MIGRATE_ANDROID_INPUT` | The `manifest.json` of the project and that of the build given with `--published` list different scripts or another order. | Publish the project again and pass that build. |
| `MIGRATE_ANDROID_RUN` | The launch record given with `--android-run` does not fit the build: `apkSha256` or `player.lastError` is missing, a script is missing or too large, or the prepared scripts are not those of the published build. | Prepare and start the app from the same published build, then pass the new record. |

## Room and table profiles

`--profile eraser-lobby` and `--profile eraser-table` are made for one game, the original EraserSanGuoSha repository.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `MIGRATE_LOBBY_PROFILE` | `--source` is not the unchanged root of that repository. Its version, modules, skins, Socket.IO file or card table differ. | Pass the original repository. For any other game, leave out `--profile` and use `port`. |
| `MIGRATE_SOCKET_URL` | `--socket-url` is not the address of a server on this computer, or it was given without one of these profiles. | Pass an address such as `http://localhost:3000`, without a path. Leave the option out to use the address of the page. |

## Converted games at run time

These errors come from a game that `convert` made. Correct the converted source and run `rebuild`, or correct the original project and run `convert` again. The rows are in this order: start and stage, resources, pictures, text, EUI, animation, events, filters, network, Android.

| Code | What the tool found | What to do |
| --- | --- | --- |
| `LEGACY_WEB_PROJECT_INVALID` | The project ID is not `p_` followed by letters, digits, `_` or `-`. It is stored in `web/project.json`. | Restore that file, or run `rebuild`. Keep the ID as it was, because the game's saves are stored under it. |
| `LEGACY_WEB_ENTRY_UNSUPPORTED` | The entry class did not create a display container. | Let it extend `egret.DisplayObjectContainer` or `eui.UILayer`. |
| `LEGACY_BINDINGS_CLOSED` | The game was closed, but its code still used a timer, a tween, `egret.registerClass` or a stage setting. | Cancel timers, requests and callbacks when the game closes. |
| `LEGACY_SCREEN_POLICY_FIXED` | The running game set another orientation, an unknown scale mode, or a content size other than the converted one. | Set `data-orientation`, `data-scale-mode`, `data-content-width` and `data-content-height` in the page of the original project and convert again. Switching between known scale modes works at run time. |
| `LEGACY_WEB_CONFIG_REQUIRED` | The game asked for a resource before the resource list was loaded. | Wait for `RES.loadConfig` first. |
| `LEGACY_WEB_CONFIG_UNSUPPORTED` | `RES.loadConfig` got another list or root folder than the converted one. | Use the original paths, such as `resource/default.res.json` and `resource/`. To convert another list, use `--resources <manifest>` or `--merge-manifests`. |
| `LEGACY_WEB_GROUP_UNKNOWN` | `RES.loadGroup` got a group that is not in the list and was not made with `RES.createGroup`. | Correct the name, create the group first, or add it to the `*.res.json` file and convert again. |
| `LEGACY_WEB_RESOURCE_UNKNOWN` | The game asked for a resource that is not in the list, or for a frame that its sprite sheet does not have. | Correct the name, or add the resource to the `*.res.json` file and convert again. Convert with `--extra-assets <json>` for folders that no list names. |
| `LEGACY_WEB_RESOURCE_READ_FAILED` | The server answered the request for a resource with an error. `message` has the HTTP status. | Check that all of `web` is on the server and that upper and lower case match in the paths. |
| `LEGACY_WEB_RESOURCE_UNSUPPORTED` | A resource record in `web/project.json` does not fit: a repeated name, an unknown type, a path outside the game, a group with an unknown member, or an atlas tile that does not match its picture. | This happens when files were changed after the conversion. Run `rebuild`, or convert again. |
| `LEGACY_RESOURCE_RETIRED` | A resource was released with `RES.destroyRes`, or its group was replaced, while it was still loading. The Promise of that load is rejected. | Nothing, if the game no longer needs it. Otherwise load it again after the release. |
| `LEGACY_SOUND_UNAVAILABLE` | The page or app that starts the game has no sound loader. The hosts that come with the tool have one, so this concerns a host you wrote. | Supply `loadSound` where your host creates the bindings. |
| `LEGACY_WEB_TEXTURE_UNSUPPORTED` | A `Bitmap` got something that is not a texture of this game, a `fillMode` other than `scale`, `clip` or `repeat`, or a nine-slice grid that does not fit its picture. | Use textures from `RES`, and correct `scale9Grid`. A picture listed for `--movie-atlases` cannot have a nine-slice grid, so keep that picture in a file of its own. |
| `LEGACY_TEXTURE_SOURCE_UNSUPPORTED` | Runtime `BitmapData` exceeds 4096 pixels per side or 1,048,576 pixels in all, or `BitmapData.create` did not receive a PNG of at most 64 KiB. Also check whether the texture is ready, belongs to this game and has readable pixels. Async snapshots require the display module and accept up to 2048 pixels per side. | List large pictures in a `*.res.json` file and load them with `RES`. Wait until a texture is loaded before you cut frames from it. For `drawToTextureAsync`, use a Web host and the `display` entry from 7.6 or later. |
| `LEGACY_TEXT_ATLAS_UNSUPPORTED` | `RenderTexture.drawToTexture` got content that this host cannot draw into a texture. The Android player takes only plain text and containers, not rotated, scaled, masked or filtered, and a whole-number clip of at most 2048 a side. | Draw only such text and pass a clip, or put the content on the stage directly. A browser takes other content too. There the code means that a frame lies outside its text atlas or has a trimmed edge. |
| `LEGACY_WEB_TEXT_UNSUPPORTED` | `textAlign` of a text field is not `left`, `center` or `right`. | Use one of the three. |
| `LEGACY_RICH_TEXT_UNSUPPORTED` | `textFlow` or `HtmlTextParser` got a tag or style that a converted game does not have. It knows the tags `font`, `a`, `b`, `i` and `u`, links that start with `event:`, and up to 256 runs and 16,384 characters. | Use only these tags and close each of them. Split a longer text into several text fields. |
| `LEGACY_TEXT_INPUT_UNSUPPORTED` | A text field got the focus, but the browser bundle has no text input. Or `inputType` or `restrict` has a value that is not known. | Build a bundle in the engine repository with `tools/pack-single-file.mjs --with migrate-full` and switch to it with `upgrade --engine <egret2d.mjs>`. If a value is the reason, correct it. |
| `LEGACY_BITMAP_FONT_PROFILE_REQUIRED` | The game uses a bitmap font, and the browser bundle has no bitmap fonts. | Build a bundle in the engine repository with `tools/pack-single-file.mjs --with migrate-full` and switch to it with `upgrade --engine <egret2d.mjs>`. |
| `LEGACY_BITMAP_FONT_INVALID` | The picture of a bitmap font is not a local PNG, or the number of pictures does not match the font file. | Export the font again with its PNG files beside the `.fnt` file, and convert again. |
| `LEGACY_EUI_UNSUPPORTED` | An EUI property got a value that is not accepted, and `message` names it. Examples are `width = "50%"` in code and a state or skin that does not exist. | Correct the value; use `percentWidth` and `percentHeight` for percentages. If a skin is missing, add it to the theme and convert again. Or use `port`, which keeps the project's own EUI. |
| `LEGACY_THEME_FACTORY` | The skins from `compile-theme` do not fit the game. Their script was not loaded first, a skin is missing or listed twice, or it uses something that this EUI does not have. | Load the theme script before the game. Run `compile-theme` again for the current project, or change the skin that `message` names. |
| `LEGACY_TWEEN_UNSUPPORTED` | `egret.Tween` got something it does not take: a target that is not an object, an unknown option, plugin data, or a time that is not a number. | Use only `loop`, `paused`, `override`, `onChange`, `onChangeObj`, `ignoreGlobalPause` and `useTicks` as options, and check the values. |
| `LEGACY_BONES_UNSUPPORTED` | The DragonBones factory got data that was not converted, such as a skeleton that the game downloads itself. Or it was asked for an armature, skin or animation that does not exist. | Use skeletons that were converted with `--auto-bones` or `--bones <json>`, and add the atlas before you build the armature. Or use `port`. |
| `LEGACY_WEB_EVENT_UNSUPPORTED` | An event was not accepted: its name is empty or too long, there are over 1024 different names, the listener is not a function, a touch event is not a `TouchEvent`, the game itself sent `addedToStage` or `removedFromStage`, or the event is still being sent. | Use fixed names and a new event object each time. Send touch events with `egret.TouchEvent.dispatchTouchEvent`. |
| `LEGACY_WEB_EVENT_POOL` | `egret.Event.create` got a class that is not an event. Or an event was released twice, released while it was being sent, or used after its release. | Release each event once, after it was sent, and do not keep it. |
| `LEGACY_FILTER_UNSUPPORTED` | `filters` holds an object that is not a `ColorMatrixFilter`, `BlurFilter`, `GlowFilter`, `DropShadowFilter` or `CustomFilter` of this game. | Use one of these five, or use `port`. |
| `LEGACY_WEB_PIXEL_HIT_UNAVAILABLE` | Picking fell back to geometry. | Check the display entry, readable RGBA pictures and local bounds. |
| `LEGACY_SHADER_UNSUPPORTED` | The game makes a `CustomFilter`, and the player beneath it has none. | In a browser: convert again with Egret 7.5.0 or later. On Android: the player of converted games does not run shaders; take the filter away there. |
| `LEGACY_FILTER_CHAIN_UNSUPPORTED` | `filters` is not an array, or it holds two filters of one kind. An object takes one `ColorMatrixFilter`, one `BlurFilter`, and one `GlowFilter` or `DropShadowFilter`; or only `CustomFilter`s. | Combine colour matrices into one, or put the second filter on a parent container. Or use `port`. |
| `LEGACY_FILTER_RADIUS_UNSUPPORTED` | A filter value is out of range. The blur of a `BlurFilter` goes from 0 to 8, that of a glow or shadow from 0 to 16, and a shadow moves by at most 256. | Use a smaller value, or use `port`. |
| `LEGACY_FILTER_CONFLICT` | The object has `filters`, and the code also set a colour matrix, blur, glow or outline through `renderEffect`. | Use one of the two, or put one of them on a parent container. |
| `LEGACY_FILTER_CLOSED` | A filter was set on an object that is disposed, or after the game was closed. | Cancel the callback that still changes the object. |
| `LEGACY_TRANSPORT_UNSUPPORTED` | The game made a network or channel call that its host does not offer. On Android these are, for example, methods other than GET and POST, cookies, sockets without `wss://`, and packets over 32 KiB. In any host it is an `ExternalInterface` call without a channel. | Set `TYPE_BINARY` before you connect, and keep to these limits. [Classic HTTP, sockets and channel calls](compat/transport.md) shows how to supply a network or a channel. |
| `LEGACY_ANDROID_NEW_VIEW_REQUIRED` | The game was opened a second time in the same Egret player view. | Create a new player view for each start. |
| `LEGACY_ANDROID_FILTER_UNSUPPORTED` | The game set `filters`, and the native library of the Android player is too old to apply them. | Update the Android player, or do not set filters on Android. |
