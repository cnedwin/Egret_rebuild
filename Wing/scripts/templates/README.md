# The official template pipeline

Wing's official templates are whole games that Wing's studio built from a written brief and that were then polished to Wing's template standard (see [Official templates](../../docs/ARCHITECTURE.md#official-templates)). This folder holds the scripts of that pipeline and the requests it sends to the studio's agent. The first templates were made with copies of these scripts in a temporary folder; they are kept here, without paths of the machine they ran on, so that the next template is made the same way.

The scripts that run an agent spend its quota and are not part of the test suite. The importer is tested on a small staged game (`tests/template-import.test.mjs`).

| File | What it does | Runs an agent |
| --- | --- | --- |
| `template-polish.mjs` | Runs a list of requests on a game in Wing's studio, one edit after another, then plays it, runs its rule tests and reads its readiness | yes |
| `curate-requests.json` | The curation request (1) and the interface request (2), in Chinese, as Wing's agents are asked | — |
| `shrink-art.mjs` | Makes a game's art smaller without changing what a player sees: the style picture becomes a JPEG 1024 pixels wide, an icon over 600 KB shrinks to 512 pixels, an opaque picture over 300 KB becomes a JPEG of the same size with every mention of its file name following it, and every other PNG is stored again without loss | no |
| `check-template.mjs` | Checks a staged or imported game against the template standard, apart from its guide and English design | no |
| `import-template.mjs` | Imports a staged game into `Wing/games/<id>/` with its English design, guides and declarations; `--dry-run` writes nothing | no |
| `example-config.json` | The import config of Tidelight, as an example | — |
| `example-briefs.json` | Tidelight's brief, as an example of a brief for `scripts/studio-benchmark.mjs` | — |
| `adopt-studio.mjs` | A manual repair: mounts a studio folder whose build failed at its last step | no |

## Before you start

- Node.js 26.7.0, and Wing's dependencies and build: `cd Wing && npm ci --ignore-scripts --no-audit --no-fund && npm run build`.
- Microsoft Edge or Google Chrome. Wing finds them where they install; elsewhere, set `WING_BROWSER_EXE` to the browser.
- A local agent that writes games, Codex or Claude Code, signed in as Wing's AI Center uses it.
- A work folder outside the repository, called `<work>` below, for briefs, the studio's Wing homes, the staged games and the guides. Nothing in it is committed.

The commands are run from the repository's root.

## The pipeline

### 1. Build in the studio

Write the brief of each template in Chinese, in a list such as [`example-briefs.json`](example-briefs.json): what kind of game it is, that its code is split into modules by system and its content is all data, the size of its content, and its wow moment, which must also show while the game plays itself. Then build the games whole:

```sh
node Wing/scripts/studio-benchmark.mjs --briefs <work>/briefs.json --out <work>/batch-a --agent codex --build whole --rounds 1
```

A whole game takes two to four hours. Several lists can be built at once, each with its own `--out`. Each run starts a Wing of its own, with its home in `<out>/home`: its builds are in `<out>/home/builds.json` and its log is what the command prints; the build queue of the workbench lists the builds of the Wing home it runs in. A game made is in `<out>/home/games/<project id>`, and `<out>/results.json` names its project id, its time and what its playtests saw.

### 2. Curation pass

```sh
node Wing/scripts/templates/template-polish.mjs --home <work>/batch-a/home --project <project id> \
  --requests Wing/scripts/templates/curate-requests.json --only 1 --out <work>/polish/<id>-curate
```

The first request of `curate-requests.json` asks for the template standard while play, feel, numbers and art stay as they are: content read from `tables.json` and `tuning.json` only, tables the code does not read wired or removed, the wow moment under a rule test and simplified when reduced motion is set, `release.json` in both languages with a drawn icon, the key moments tracked, and credits that name the studio's agent. Each run keeps the agent's replies in `results.json`, its progress in `polish.log`, and the playtest, tests and readiness after it in `summary.json`, with the playtest's pictures under `final/`.

### 3. Interface pass

The same command with `--only 2` and its own `--out`: the agent reads Wing's interface patterns, writes the design's `## 界面` section with the game's tokens and each screen's one primary action, sets them with `wing.ui.theme`, and fixes what Wing measured on a phone (words under 12 CSS pixels, buttons under 44, controls that overlap or cover the pause button).

### 4. Independent review

A second agent, not the one that built the game, reviews it: it reads `design.md`, `plan.json`, the tables, the modules and tests, the last `summary.json` and its pictures, and plays the game. It writes a numbered list of fixes in Chinese, each with what is wrong, where it is and how to tell it is fixed, and keeps it as a list of one request, `<work>/review/<id>.json`. The builder then makes the fixes:

```sh
node Wing/scripts/templates/template-polish.mjs --home <work>/batch-a/home --project <project id> \
  --requests <work>/review/<id>.json --out <work>/polish/<id>-review
```

### 5. Final consistency pass

A last request asks that what the design, plan, tables, store page and tests say matches what the code does. For example:

```text
核对 design.md、plan.json、tables.json、release.json 和规则测试与代码是否一致：文档写了而代码没有做到的，以代码的实际行为为准改文档，或补上代码，不删玩法；玩法、数值和美术风格保持不变，测试全部通过。
```

Kept as a list of one request, it is run as in step 4. Its `summary.json` should have no `bootError`, no failed test and the readiness the template standard asks for; what the guides' check finds in step 7 comes back here.

### 6. Stage and shrink art

Copy the game to a staging folder, and make its art smaller there, never in the studio's home:

```sh
cp -r <work>/batch-a/home/games/<project id> <work>/stage/<id>
node Wing/scripts/templates/shrink-art.mjs <work>/stage/<id>
node Wing/scripts/templates/check-template.mjs --dir <work>/stage/<id>
```

The importer takes only the game's own files from the staging folder: its top files, `src/`, `tests/`, `assets/`, `tools/`, `checks/`, `scripts/` and the pictures of its play in `.wing/shots/`. `check-template.mjs` prints what it found as JSON and exits with 1 when the game misses part of the standard.

The studio agents draw every picture as a PNG, which keeps every stroke of painted art losslessly: a 1360×765 background took 2.8 MB. On 8 December 2026 `shrink-art.mjs` took the eleven official templates from 247.6 MB to 163.4 MB: 72 opaque pictures became JPEGs, and 342 other PNGs were stored again with the same pixels. A picture `release.json` names stays a PNG, as the stores take PNGs. After it, run the game's tests: a test that held a picture to `.png` now finds `.jpg`.

### 7. English design and guides

Write, in `<work>/guides/<id>/`:

- `design.md`: the English edition of the studio's Chinese design, with the same sections, pictures, sounds and checks (`tests/templates.test.mjs` compares the two with `designSummary`);
- `GUIDE.md` and `GUIDE.zh-CN.md`: the reading guide in both languages, which maps every module, system and table, says how the wow moment is made and how to add content, and names what the template meets and the engine features it uses.

Check each claim of the guides against the template's files and run its tests while writing them. An inconsistency the check finds goes back to the game, in step 5, before the template is imported.

### 8. Import

Copy [`example-config.json`](example-config.json) to `<work>/<id>.config.json` and fill it in. `source` and `guides` are read from the config's folder; `guides` defaults to `guides/<id>`.

| Field | What it holds |
| --- | --- |
| `source` | The staged game's folder |
| `id`, `name` | The template's id, a lowercase slug, and its English name |
| `exampleOf` | The skeleton it is the example of, one of `Wing/server/skeletons/` |
| `wow` | Its wow moment, `zh` and `en` |
| `date` | Its `createdAt` and `updatedAt`, an ISO date |
| `shots` | The pictures of its play it keeps from `.wing/shots/`; the first is its card's cover |
| `omit` | Fields of `wing.project.json` that would mislead a reader of the template |
| `role` | The origin role of its files in the contributions file: who built it, from what, and what was changed |
| `guideRole`, `designRole` | The origin roles of its guides and of its English design: who wrote them and from what |

Try it, then import it:

```sh
node Wing/scripts/templates/import-template.mjs --config <work>/<id>.config.json --dry-run
node Wing/scripts/templates/import-template.mjs --config <work>/<id>.config.json
```

The dry run reads and checks everything and lists what it would write. The import replaces `Wing/games/<id>/` and the template's declarations in `contributions/egret-wing.json` (`--contributions` names another file, `--repo` another checkout). Text is written through `tools/write-repository-text.mjs`; the game's own address in its files, `/games-live/<project id>/`, follows the template's id. A game whose text names a path of the machine it was made on, or a template without its English design or guides, is refused, and nothing is written.

### 9. List it and test it

Add the id to `FEATURED_TEMPLATE_IDS` in `Wing/server/workspace-manager.mjs`, in the order the hub lists the templates, and add it to the table of templates in both `Wing/docs/ARCHITECTURE.md` and `Wing/docs/ARCHITECTURE.zh-CN.md`. Then run the standard:

```sh
cd Wing && node --test tests/templates.test.mjs
```

### 10. Pull request

On a branch of its own, add a `changes/<name>.json` entry in English and Chinese, then run the repository's checks before pushing:

```sh
node tools/format.mjs --check
EGRET_METADATA_BASE=origin/main node tools/contribution-metadata.mjs --merge
node tools/check-push.mjs --committed
```

The pull request says which brief and agent built the template and how long it took, the passes it took and the review's fixes, and what was not checked.

## A build that failed at its last step

`adopt-studio.mjs` mounts a studio game whose folder was copied into Wing's home but whose build failed at its last step, as when a program the agent left running held the old folder on Windows. It writes what Wing's mount writes after the move: `wing.project.json`, the slots at the game's own address, its layout, its living bible, its first revision and its chat.

```sh
node Wing/scripts/templates/adopt-studio.mjs --home <work>/batch-a/home --studio <studio id> --project <project id> \
  --briefs <work>/briefs.json --brief <brief id> --skeleton <skeleton>
```

It stays a manual tool, run once by hand on a run that already failed, and it is not part of Wing. Wing itself now keeps a made game when its working folder is held, and resuming an interrupted build belongs in the workbench, not in this script.
