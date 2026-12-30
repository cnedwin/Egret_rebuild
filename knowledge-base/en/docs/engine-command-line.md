# The engine command line

English | [简体中文](../../Cns/docs/engine-command-line.md)

`egret` is one command for the work around a game. In an engine checkout it runs [local game sessions](egret-dev.md), serves the examples, builds the engine packages, exports a game for a platform and checks the toolchain. In a game's engine copy it is the agent guide: `guide`, `card`, `list`, `explain`, `notes`, `check`, `verify` and `new`, as [the agent guide](agent-guide.md) describes them.

Each command hands its work to the script of this repository that already does it. The command line adds no exporter of its own. A request that no script implements, such as a Douyin package of a plain browser game, fails as "not available" with the reason. It is never passed to another exporter. With `--json`, each command prints an initial result object, so a tool or an agent can read what was written, where and why it failed. The object gives each fact once, because an agent reads every tool result again; `--detail` adds the delegate's own report.

## Running it

| Where | How |
| --- | --- |
| An engine checkout | `node tools/egret.mjs <command>`, or `pnpm egret <command>` |
| Anywhere, after linking the checkout | `egret <command>` |
| A game made with `egret new` | `node vendor/egret.mjs <command>` |

The repository's own manifest, the root `package.json`, declares `egret` as a bin. `npm link` or `pnpm link --global`, run in the checkout, puts `egret` on the path. The command then runs from the checkout through the link, and relative paths are read from the folder it is run in.

Use [egret api](egret-api.md) to read public declarations. The command catalog describes the symbol and optional module, project and version inputs. Only the local CLI accepts a project path for this query.

In a game's engine copy, `api`, `dev`, `serve`, `build`, `export` and `doctor` exit with code 3 and `EGRET_CLI_CHECKOUT_REQUIRED`: the scripts they hand work to are not part of the copy.

## Check a route before exporting

```sh
node tools/egret.mjs help --json
node tools/egret.mjs help --json --project Wing/games/five-lanterns
node tools/egret.mjs help --json --project Wing/games/five-lanterns --target android
node tools/egret.mjs help --json --project runtime-sdk/examples/portable-square --target android
```

The first call keeps the old help in `text`. `globalOptions` lists `--json` and `--detail`. Its `tools` list describes the six checkout commands. Each entry gives its `operation`, CLI `parameters` and the `mcp` definition from Wing's `tools/list` (`null` for `serve`, `dev` and `api`). Positions start at zero after the command name. For export, read each route's `options` as keys into `parameters`. The route table lists candidates. To choose one for a game, use the inputs in `discovery`.

A project query returns `exports.allowed` and `exports.routes` for all targets or just the requested one. It needs no output path. For the bundled `five-lanterns` project the list is `["web","wechat","douyin"]`. Asking only for Android gives an empty list and exit 3. The same query through Wing uses the workspace ID, never a client-supplied path. Send this request to the running MCP server, or as one line to `node Wing/bin/egret-wing-mcp.mjs` with Wing's dependencies installed.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"wing_describe_commands","arguments":{"projectId":"five-lanterns","target":"android"}}}
```

Read the JSON in `result.content[0].text` even when `result.isError` is true. In both answers `exports.routes.android` has `available: false`, `code: "EGRET_CLI_UNAVAILABLE"`, `detectedKind: "wing"`, `reason: "unsupported-project"`, `requiredMarkers: ["project.json"]` and `next: "use-portable-rsdk-project"`. The same applies to `ios` and `harmonyos`. Use a [portable RSDK project](native-portable-project.md) such as `portable-square` in the last command. Adding an empty manifest cannot convert a game.

- Exit 0 means at least one requested route matched. Inspect each target separately. Exit 3 means none matched. A bad target or folder is a usage error (2).
- Discovery and execution select the first marker for the target in the same order. A marker must be a regular file. A JSON marker must contain a UTF-8 object. Android, iOS and HarmonyOS require the exact spelling `project.json`, even on Windows. `PROJECT.JSON` does not qualify. At route selection a link, directory or malformed manifest gives `invalid-marker` and `repair-project-marker` without falling through to another exporter. A missing delegate gives `missing-delegate` and `restore-checkout`.
- `scope` is `checkout-route-only`. Discovery checks files, including the engine entry for `serve`. It runs no game or delegate, writes no export and checks neither the full manifest nor dependencies, SDKs, signing or device support. Execution checks the route again. Only the run can report what it wrote.
- In a game's engine copy, text help and the JSON catalog exit with 0. The catalog has `tools: []` and `checkoutRequired: true`. A project query there exits with 3 and `EGRET_CLI_CHECKOUT_REQUIRED`.

## The commands

| Command | What it does | Delegate |
| --- | --- | --- |
| [`api [<module>] <symbol>`](egret-api.md) | Reads a public signature from the build or a package installed in `--project`. | `tools/egret-api.mjs` |
| [`dev [<folder>] [--playwright <index.mjs>]`](egret-dev.md) | Opens a local game with a paused clock and accepts JSONL requests on stdin. | `tools/egret-dev.mjs` |
| `serve [--port <n>]` | Serves this checkout's examples at `http://127.0.0.1:4173/examples/mobile/index.html`; `--port 0` takes any free port. It runs until Ctrl+C. | `tools/serve-example.mjs`, `createExampleServer` |
| `build` | Builds the five engine packages, as `pnpm build` does. | `tools/build.mjs` |
| `doctor [--strict] [--preinstall]` | Checks the toolchain and installation, check by check, and names the repair of each failed check. | `tools/doctor.mjs`, `inspectEnvironment` |
| `export <target> [<folder>] --out <path>` | Exports the game in the folder, or the current folder, for `web`, `wechat`, `douyin`, `android`, `ios` or `harmonyos`. | By target and folder, below |

`serve` listens on the loopback address only, and needs a built engine. It serves the checkout's examples, not a game folder; a folder given to it is "not available". So is a folder given to `build` or `doctor`: `egret check` reads a game's files.

`--out` names a new path; `export` refuses a path that exists. Without `--json` a delegate script prints as it runs. With `--json` its output is captured, and the end of it, up to 16 KiB of each stream, goes into the result's `details`. `--detail` prints those details; a script that fails keeps them without it.

## What `export` hands each target to

The kind of folder decides the delegate. A file in the folder marks its kind: `wing.project.json` an Egret Wing project, `project.json` a portable native project and `index.html` a browser game folder. Among the kinds a target takes, the first the folder holds, in that order, is used.

| Target | Egret Wing project | Portable native project | Browser game folder |
| --- | --- | --- | --- |
| `web` | `Wing/server/exporter.mjs` `exportPlayableHtml`: one playable HTML file | not available | not available: the folder is already the web build |
| `wechat` | `Wing/server/exporter.mjs` `exportWechatMiniGameZip`: a mini game zip | not available | `tools/wechat/export-wechat.mjs` `exportWechat`: the mini game folder |
| `douyin` | `Wing/server/exporter.mjs` `exportWechatMiniGameZip` for Douyin: a mini game zip | not available | not available: this repository has no Douyin exporter for it |
| `android` | not available | `runtime-sdk/android/player/export-project.mjs`: the game folder an app's assets hold | not available |
| `ios` | not available | `runtime-sdk/ios/prepare.mjs`: the prepared scene `runtime-sdk/ios/build.sh` builds | not available |
| `harmonyos` | not available | `runtime-sdk/harmonyos/prepare.mjs`: a HarmonyOS Stage project | not available |

A portable native project that also holds `index.html` exports to WeChat as a browser game folder. Each successful export adds an `info` diagnostic, `EGRET_CLI_NEXT_STEP`, that names the next step: the devtools to open, the build script or the checker.

The options of an export are the delegate's:

- Native targets: `--esbuild <folder of the esbuild package>`, `--sourcemap` and `--capability-report`. The three scripts require esbuild 0.28.2.
- WeChat from a browser game folder: `--esbuild`, `--entry <file>`, `--appid <id>`, `--orientation portrait|landscape`, `--name <project name>`, `--no-minify`, `--subpackage <name>=<folder>` (repeatable) and `--playwright <Playwright index.mjs>`, which re-encodes WebP pictures as JPEG or PNG. The [WeChat mini game guide](wechat-minigame.md) describes the export.
- An Egret Wing project takes no option. The export uses the engine the project runs on in Wing. It needs Wing's own dependencies: `npm ci --ignore-scripts` in `Wing/`.

An option the route does not take is a usage error, so it is never ignored. Without `--esbuild`, the command looks for esbuild where the project folder or the checkout can import it. The repository does not install esbuild; install it outside the checkout, for example `npm install --prefix <folder> --no-save --ignore-scripts esbuild@0.28.2`. Without it the result is `EGRET_CLI_PREREQUISITE_MISSING` with that sentence.

The [portable native project](native-portable-project.md) and [Android project player](android-project-player.md) pages describe the projects the native targets take.

## The result object

`dev` always uses JSONL in a checkout. It prints an initial result followed by one reply per request. For other commands, `--json` anywhere on the command line limits stdout to a single result object.

| Field | Meaning |
| --- | --- |
| `schemaVersion` | `2`. A field may be added within a version; none is removed or changes its meaning. |
| `command` | The command that ran: `serve`, `export`, `guide` and so on; `help` for the usage. |
| `target` | For `export`, the target named. |
| `ok` | `true` when `exitCode` is 0. For `verify` it is the pass. |
| `exitCode` | The process exit code, below. |
| `summary` | One sentence about the outcome of `serve`, `build`, `export` and `doctor`. |
| `outputs` | What was written or started: `{ kind, path, description }` for a `file` or `folder`, `{ kind: "url", url, description }` for `serve`. Paths are absolute. |
| `diagnostics` | `{ severity, code, message }`, `severity` being `error`, `warning` or `info`. Some carry more fields, such as `check` for doctor and verify, or `file`, `line` and `card` for check. |
| `counts` | The numbers of a `check` or `verify` run, below. |
| `delegate` | The script and arguments run (`{ script, args }`), or the module and function called (`{ module, function }`). |
| `details` | With `--detail`, the delegate's own report: the doctor report, the WeChat export report, the captured end of a script's output, or the whole report of a `verify` run. |
| `omitted` | `{ fields: ["details"], flag: "--detail" }` when the result left `details` out. |
| `text` | For `guide`, `card`, `list`, `explain`, `notes` and `new`, the text they print without `--json`. |

A `serve` with `--json` prints its object once the server listens and keeps serving.

### What `--detail` adds

Without `--detail`, `details` is left out and `omitted` names it. The summary, the diagnostics and the outputs already say what it shows, and a `verify` report stays on disk. The one exception is a delegate that failed (`EGRET_CLI_DELEGATE_FAILED`): the captured end of its output is held nowhere else, so its `details` stay. Without `--json`, `--detail` changes nothing.

| Command | Without `--detail` | `--detail` adds |
| --- | --- | --- |
| `verify` | A diagnostic for each failed check with its first reason, the report and the pictures as outputs, and `counts` | The whole report as `details.report`, and the browser run's stderr as `details.stderr` when it wrote any |
| `check` | Each diagnostic with its file, line and card, plus `counts` and `coverage` | The project-relative paths checked, in `details.sources` |
| `doctor` | A diagnostic for each failed check with its repair | Every check, passed or not |
| `build`, `export` | The outputs and diagnostics | The captured output of a script, the WeChat export report or the size of a Wing export |

### `check` and `verify`

`check --json` gives each finding once, as a diagnostic whose `code` is its rule (`unknown-name`, `bare-storage` and so on) and whose `file`, `line` and `card` place it. `counts` holds `errors`, `warnings`, `files` and `engineImports`, the numbers of the line the command prints last.

`egret check <game> --strict --json --detail` scans the game's TypeScript, JavaScript and HTML, including nested modules. `coverage.entry` identifies a recognized entry such as Wing's `src/main.ts`, `typeScriptFiles` counts the TypeScript sources including tests, and `declarations` identifies the tables used for Wing aliases. In a Wing project, the checker reads the declarations and runtime exports of the engine Wing selects locally for `@egret/2d`, `@egret/3d` and public `@egret/engine` entries. A named value must be available both on the stage and in the exported game's engine bundle. For `@egret/wing/runtime` and for aliases outside a Wing project, the checker first looks for declarations in the project, then in the Wing installation. Declaration files are lookup data and do not count as game sources.

Wing scans authored modules such as `src/build/score.ts` and skips generated output at the project root. A runtime import of `./score.js` in Wing needs that JavaScript file even if `score.ts` exists. A standalone TypeScript build can emit the JavaScript from that source. The checker follows relative JavaScript and TypeScript paths, including extensionless names, and ignores query strings and fragments when locating files.

When `index.html` loads browser modules directly, `import './dep'` requests `./dep`. Finding only `dep.mjs` or `dep/index.js` triggers `native-module-url`. Write the actual URL, for example `./dep.mjs`. This warning makes `--strict` exit 1. `coverage.complete` describes source coverage only. If the server rewrites these URLs, `--rewritten-urls` suppresses just this warning. Missing sources still produce `incomplete-check`.

A named export missing from a verified bundle gives `entry-not-in-copy`. The checker reports `incomplete-check` if the scan is empty, a source file exceeds 2 MiB, a relative module was not scanned or the required declarations or runtime export table cannot be read. This warning sets `coverage.complete` to false and fails `--strict`. A game may have no engine imports. Explicit type-only imports and re-exports are checked for missing names without requiring a browser import map entry. HTML imports are checked inside executable inline scripts. Literal dynamic imports are recognized even in template expressions. Computed module names require a runtime test. This static import check runs without a compiler. Use the project's own TypeScript build for type checking and module resolution, then play the result.

`verify --json` reads the run's `report.json` and prints:

```json
{
  "schemaVersion": 2,
  "command": "verify",
  "ok": false,
  "exitCode": 1,
  "outputs": [
    { "kind": "file", "path": "<out>/report.json", "description": "the whole report: every check, what decided it and engineWarnings" },
    { "kind": "file", "path": "<out>/1-start.png", "description": "picture" }
  ],
  "diagnostics": [
    { "severity": "error", "code": "EGRET_CLI_VERIFY_CHECK", "message": "makesSound: no sound started (1 audio contexts)", "check": "makesSound" }
  ],
  "counts": { "checks": 8, "failed": 1, "engineWarnings": 1 },
  "omitted": { "fields": ["details"], "flag": "--detail" }
}
```

The outputs list the report and each picture, the three of the blind run and those a play script took. With `--screens`, each diagnostic names a failed `screen` instead of a `check`, with the first error found on it, and `counts` holds `screens`. `engineWarnings` counts the warnings the report lists; their codes and messages are in the report. A run that ends before it writes its report gives one `EGRET_CLI_DELEGATE_FAILED` diagnostic with the line of stderr that says why, and keeps the end of stderr in `details`.

### Version 2

Version 1 printed some facts twice. `verify --json` printed its report as `text` and again as `details.report`, and its one diagnostic was the first line of that JSON. `check --json` printed each finding under `findings` and again under `diagnostics`. Version 2 prints each fact once:

- `details` appears only with `--detail`, or for a failed delegate, and `omitted` says when it was left out;
- `check` has no `findings`, `files` or `engineImports`: the findings are the diagnostics, and the numbers are `counts`;
- `verify` has no `text`: each failed check is a diagnostic, the report and the pictures are outputs, and the report is `details.report` with `--detail`.

The other fields keep their meaning.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Done. |
| 1 | Failed: a delegate failed, a prerequisite is missing, a doctor check failed or a WeChat package is over 30 MB. The guide commands keep their own failures, such as `check` with findings. |
| 2 | Usage error: an unknown command, target or option, a missing `--out`, or an output path that exists. |
| 3 | Not available here: no script of this repository does what was asked, or the command needs an engine checkout. |

## Diagnostic codes

| Code | When |
| --- | --- |
| `EGRET_CLI_USAGE` | The command line is not complete or not understood. |
| `EGRET_CLI_UNAVAILABLE` | No exporter for the target and folder, a folder given to `serve`, `build` or `doctor`, a delegate missing from the checkout, an unloadable Wing command component, or the Wing guide tools with neither the guide nor a checkout. |
| `EGRET_CLI_CHECKOUT_REQUIRED` | `api`, `dev`, `serve`, `build`, `export` or `doctor` in a game's engine copy, or the Wing MCP discovery, build, export and doctor tools without a checkout. |
| `EGRET_CLI_PREREQUISITE_MISSING` | No esbuild, a built engine missing for `serve`, or Wing's dependencies not installed. |
| `EGRET_CLI_DELEGATE_FAILED` | The delegate exited with an error or threw, or `verify` ended before it wrote its report. The message gives the script and its first error line; `details` holds the output, also without `--detail`. |
| `EGRET_CLI_DELEGATE_WARNING` | A warning the delegate reported. |
| `EGRET_CLI_DOCTOR_CHECK` | One failed doctor check, with its repair. |
| `EGRET_CLI_VERIFY_CHECK` | One failed check of `verify`, `check` naming it, with the first reason it failed; with `--screens`, one failed screen, `screen` naming it. |
| `EGRET_CLI_WECHAT_TOTAL_LIMIT` | The WeChat package with its subpackages is over 30 MB, an error. |
| `EGRET_CLI_WECHAT_MAIN_PACKAGE_LIMIT` | The WeChat main package is over 4 MB, a warning. |
| `EGRET_CLI_WECHAT_WEBP` | WebP pictures that some phones' WeChat does not decode. |
| `EGRET_CLI_WECHAT_REFUSED_FILES` | Files WeChat will not upload. |
| `EGRET_CLI_NEXT_STEP` | What to do with a finished export, as `info`. |
| `EGRET_CLI_FAILED` | Any other failure, such as a guide command that exits with 1. |

## Why the bin is in the repository's manifest

The engine is published as five packages, `@egret/contracts`, `@egret/runtime`, `@egret/engine`, `@egret/project` and `@egret/spine`. They run in a browser, and the package boundary check refuses Node built-ins and `process` in them. The release packer, `tools/pack-release.mjs`, packs only their `dist` folders and drops scripts and development dependencies. A Node command line does not belong in them. A new published package for it would carry a command whose every delegate is missing: the build scripts, Wing and the runtime SDK exporters exist only in a checkout.

So the bin is declared in the root `package.json`, which is private and never published. The published packages and their manifests are unchanged, and the release checks read them as before. A game gets the command another way: `tools/vendor-game.mjs` writes it into the game's engine copy with its result module, `tools/egret-result.mjs`, and the path-identity helper `tools/lib/file-identity.mjs`, which `new` uses to tell whether a folder is inside the copy however its path is spelled. The copy leaves out the checkout's commands, `tools/egret-commands.mjs`.

## The Wing MCP tools

Seven of the tools of Wing's MCP server call the command's own functions. Like the others, each is described in English, then in Chinese.

Four of them use the checkout's result object. Only the CLI includes the usage text in the catalog.

| Tool | Arguments | Function |
| --- | --- | --- |
| `wing_describe_commands` | optional `projectId`, optional `target` with a project | `describeCommands` |
| `wing_build_engine` | `detail` (optional) | `build` |
| `wing_export_project` | `projectId`, `target`, `out` (a new absolute path), `detail` (optional) | `exportProject`, with the Wing project's folder |
| `wing_doctor` | `strict`, `preinstall`, `detail` (all optional) | `doctor` |

`detail: true` keeps `details`, as `--detail` does. A result with `ok` false is a tool error (`isError`) that carries the same object. A Wing project without `project.json` has no native route. A packaged Wing without its checkout returns the JSON-RPC error code `EGRET_CLI_CHECKOUT_REQUIRED` for these four tools. The server imports the command's functions only from the checkout that holds this very server file.

All four tools check the command component before arguments or workspace access, even for an empty object. If the module exists but fails to load or lacks the required exports, the tools report `EGRET_CLI_UNAVAILABLE` in `error.data.code`. Restore the module and its dependencies and restart Wing. Independent tools such as `wing_list_projects` remain available.

For discovery and export, Wing checks the workspace entry before reading the manifest to match the project ID. A directory, link or special file at `wing.project.json` gives `WING_INVALID_PROJECT_MARKER` in `error.data.code`. An unregistered workspace directory that links to another location (including a Windows junction) also fails this check. Register an external project explicitly. Replace an invalid marker with a regular manifest that names the correct project. This refusal happens before export route selection.

The other three are the guide's commands, and work without a checkout:

| Tool | Arguments | Answer |
| --- | --- | --- |
| `wing_search_egret_guide` | `query`: words, an API name, an error code, a hint id or a card id | The text `egret guide` prints: the two or three cards `search` ranks first, within the default budget of 2,500 tokens. A query no card matches is answered so, with the card ids, and nothing else. |
| `wing_explain_error` | `code` | The text `egret explain` prints: the runtime's sentence in English and in Chinese, then the cards that name the code or the nearest ones. A code that is not written in capitals is a JSON-RPC error, `EGRET_CLI_USAGE`. |
| `wing_check_project` | `projectId`, or `folder` (an absolute path); `strict` (optional) | The result object `egret check --json` prints. A result with `ok` false is a tool error. |

These tools import `tools/egret-guide.mjs` and `tools/egret.mjs`. A Wing run from a checkout takes them from the checkout that holds this very server file. The desktop package carries its own copy: `Wing/scripts/build-desktop.mjs` writes the engine knowledge into `vendor/egret-knowledge/`, as it did for the cards an AI reads, and now adds every area and card of the guide, `guide/resolved.json`, the command with the modules it imports, both error code references and the API reference. The package has no built runtime, so `explain` reads the codes and their sentences from the two references, which `tools/error-codes.mjs` writes from the runtime and a test holds equal to it. `check` reads the engine's names from the API reference. A Wing with neither answers `EGRET_CLI_UNAVAILABLE`.

Before this change, the search split Wing's `llms.txt` at its `## ` headings and returned up to three sections that contained the query. When none did, it returned the first two, which had nothing to do with the question.

## What is checked

`tests/cli/egret-command-discovery.test.mjs` compares discovery with export admission for six folder layouts and all targets. It checks the MCP catalog, Wing projects, invalid markers, a changed marker and incomplete checkouts. An existing output stops accepted requests before any exporter runs. The native cases compare file names with RSDK's `inputFile`. `Wing/tests/mcp-workspace.test.mjs` uses a real workspace. `Wing/tests/mcp-engine-commands.test.mjs` imports isolated server copies without a checkout and with missing or broken command dependencies.

`tests/cli/egret-engine-commands.test.mjs` runs the command line with stand-in delegates that record their calls. It covers the parsing of every command, the result object, each usage error, each route with its exact arguments, each "not available" case, missing prerequisites and failed delegates. It also checks the engine copy, the bin through a symbolic link and that the published manifests carry no bin. `serve` runs for real on a free port. ECL14 to ECL16 hold what `--json` leaves out and what `--detail` adds, and run `verify` with a stand-in for the browser run that writes a report: a failed run, a pass, a run that ends without a report and `--screens`. `tests/cli/egret-command.test.mjs` EG02A holds the two error code references equal to the runtime's codes and sentences. `Wing/tests/mcp-engine-commands.test.mjs` checks the build, export and doctor tools against the same functions, with and without `detail`. `Wing/tests/mcp-guide.test.mjs` checks the guide, explain and check tools against `egret guide`, `egret explain` and `egret check`, both from this checkout and from a desktop knowledge copy written by `packEngineKnowledge` into a folder with no checkout or built engine.

On 10 December 2026, on Windows with Node 26.7.0 and Playwright 1.64.0, `verify --json` on `examples/made-every-frame`, which fails two checks and draws one engine warning, printed 6,460 bytes with schema 1 and 1,720 bytes with schema 2; with `--detail`, 4,507 bytes. `check --json` printed 2,705 and 1,479 bytes on `examples/play`, which has four findings, and 773 and 512 bytes on `examples/starter`, which has one. On `examples/agent-playtest`, which has none, it grew from 170 to 210 bytes, for its error and warning counts. The output folder's path was the same length in each pair.

On 10 December 2026, on macOS with Node 26.7.0 and esbuild 0.28.2, these real exports wrote their folders:

- `android` from `runtime-sdk/examples/portable-square`;
- `ios` and `harmonyos` from `runtime-sdk/examples/portable-world3d`;
- `wechat` from a game made with `egret new`.

The Wing exports were not run, because Wing's dependencies were not installed. Building and running the exports was not tried: Android SDK, Xcode, DevEco Studio, and WeChat and Douyin devtools.
