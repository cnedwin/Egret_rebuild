# Comparing ways of making 3D models

English | [简体中文](../../Cns/docs/model-benchmark.md)

Does a change to Wing's modelling kit, its art guide or its preview bench give better models? Is one agent better at them than another? One pretty model answers neither: the same agent makes a good and a poor one from the same words. `Wing/scripts/model-benchmark.mjs` has every way of working, an **arm**, make the same twelve models several times. It measures and draws them alike, has them judged by people or models that do not know who made what, and sets the ratings beside the numbers.

```sh
node Wing/scripts/model-benchmark.mjs measure --out bench --agent codex
node Wing/scripts/model-benchmark.mjs sheet --out bench
node Wing/scripts/model-benchmark.mjs report --out bench
```

## The briefs

`Wing/scripts/model-briefs.json` holds twelve requests as a creator would write them, three for each role a model has in Wing. The role sets the triangle budget; `helmet` has one of its own.

| Role | Budget | Briefs |
| --- | --- | --- |
| `hero` | 18,000 | `fox` (English), `opera-warrior` (Chinese), `airship-mechanic` (English) |
| `figure` | 8,000 | `heron` (Chinese), `snail-stall` (English), `stone-lion` (Chinese) |
| `prop` | 3,000 | `helmet` (English, 18,000), `teapot` (Chinese), `field-radio` (English) |
| `scenery` | 1,500 | `teahouse` (Chinese), `lighthouse` (English), `covered-bridge` (Chinese) |

`--only fox,helmet` takes some of them and `--briefs` another file. A folder of results keeps the words it began with and refuses others under the same name.

## Models made by an agent

`measure --agent codex` or `--agent claude` starts one session for each model, three for each brief unless `--runs` says otherwise. The sessions spend the quota of the account the agent is signed in with. Without `--agent` the script only says how many it would start. With it, it first prints how many it starts, of which agent, and how long each may take.

A session works in a new folder with what a studio build gives an agent: the art guide, the modelling kit, the engine's documents and the preview bench. Its task is one model in `src/model.ts`, with the brief and its budget. The session is one turn: nobody answers questions, reviews the model or asks for another round.

- `--arm` names the arm. Without it, the arm has the agent's name. Give a new name whenever the agent's model, its effort or the checkout changes.
- `--settings` reads `model` and `effort` from `studioAgents.codex.build` or `studioAgents.claude.build` in a JSON file. To reuse a `--studio-agents` file from the studio benchmark, put its contents under `studioAgents`. The script also reads `customCliPaths` and `codexSandbox` at the top level. Keep credentials out of the file.
- A session that writes no model is a result, and counts as a failure. A timed-out run counts as a failure and receives zero when rated. The script keeps partial files and records the time and looks, but sends no unfinished picture to judges. One that could not work, because the agent is signed out or its quota is spent, stops the script and is not counted.
- The same command goes on where it stopped. It makes the first run of every brief before the second of any.

## Models that are ready

`measure --models <folder>` takes models made elsewhere. A brief's folder holds one for each arm, `<brief>/<arm>/`, or several, `<brief>/<arm>/<run>/`. The model is the first of these files:

| File | How it becomes a model |
| --- | --- |
| `model.kit.ts`, `model.ts`, `model.mjs`, `model.js` | Its default export is looked at: what the kit's `defineModel` returns, an `Object3D`, or a function that returns one. A function with a parameter is given the engine. Files beside it can be imported. |
| `model.json` | A recipe of parts, compiled to a `.glb` as Wing does it |
| `model.glb` | Loaded with the engine's `loadGltf3D` |

Wing's modelling kit is put at `kit/model3d.ts` unless the folder has a kit of its own. A folder with `src/` is treated as a game folder. To compare old and new models, use the same checkout to measure both sets and draw their pictures.

To measure an agent’s runs again, use `--models bench/runs --out again`. Keep `bench/results.json` alongside `bench/runs/`. Wing matches the brief, arm and run number to carry over timeouts as failures, even if an older result also marked the run as successful. Copying only the model files loses the timeout history.

A model that does not compile, load or draw is a failed run, with its reason in the report.

## What is measured

Every model is opened on Wing's preview bench and drawn once: front, three-quarter, right and back-left, under the same light, on the same ground, in a picture of the same size. The view is fitted to the model, so a picture does not tell its scale. The line that names the model and its triangles is cut off.

From the same page come the size, triangles, draws, the time to build it, and the findings of Wing's model check against the brief's budget. Every model meets the same check, a file as well as one built in code. A playtest of a game says less of a file: only whether it is over its budget. A session adds its time, how often the agent looked at a model, and the model and effort it worked with. All of it goes to `results.json`.

## The blind sheets

`sheet` writes a folder for each brief into `blind/`:

- `sheet.html`, one page with the request and the pictures under plain numbers. It loads nothing and sends nothing. A judge rates likeness, shape, detail, material and overall from 0 to 10, may add a sentence, and exports the ballot as a file.
- `1.jpg`, `2.jpg` and so on, and `ballot.json`, for a judge that is a model.

Neither holds an arm's name, a path, a triangle count or a time. The order comes from a seed. The seed, and which run each number is, are only in `key.json`. Give judges `blind/` alone. Once `key.json` exists, further measurements and new sheets need a separate output folder so that existing ballots still match the results. The script also preserves a nonempty `blind/` if its key has been moved.

A model that judges gets one brief at a time in a new session, with the pictures and `ballot.json`, and this request:

> These pictures show models made from the request in ballot.json. Each picture has four views of one model. Rate every model from 0 to 10 for likeness (is it what was asked for, with everything named), shape (outline, proportions, pose), detail, material and overall (is it good enough for a finished game). 0 is unrecognisable or missing, 5 is usable but rough, 10 could ship as it is. Fill in the ratings and write one sentence a model in note. Change nothing else.

Let a model that made one of the arms judge only beside others: it may prefer its own style.

## The report

Put the ballots into `bench/ballots/` and run `report`. It writes `report.md`:

- **Numbers**, for each arm: models made, the middle time, looks, triangles, draws and build time, and the findings.
- **Ratings**, for each arm: the mean over the briefs, how far runs of one brief lie apart, and the worst and best run. The judges of a run are averaged first, then the runs of a brief, then the briefs. A failed run has 0, or an arm would gain by failing.
- **Arm against arm**: how many briefs each won, the mean gap, and an exact two-sided sign test. The brief is the unit, because three runs of one brief are not three independent cases.

The test is strict about small numbers. With two arms, one must win all of six briefs before the split is unlikely to be luck (p = 0.031). With twelve briefs, 10 to 2 is enough (p = 0.039). With more arms the limit is shared among the pairs, and the report prints it. When there are too few briefs for any result to count, it says so.

`--ballots` takes another folder. Report people and models separately before mixing them: they can disagree about the same picture.

## What it does not measure

- **Movement and play.** The pictures are still, and no judge turns the model or sees it in a game.
- **Equal numbers.** Ratings are for how a model looks. Read them beside triangles and findings: an arm that spends three times the budget should look better.
- **The machine.** Build time and session time depend on what else runs. Measure arms on one machine, and compare build times only roughly.
- **Perfect blindness.** Names are hidden, a style is not. A judge who knows the kit may recognise it.

On December 22, 2026, twelve models that six arms had made from `fox` and `helmet` went through `measure --models`: two kit arms, three of plain engine code and one of part recipes. All were drawn, and each number on their sheets was checked against the key. They have not been judged on these sheets. The agent route has been run only with a stand-in for the agents, so no result of an agent is recorded here.

Related: [the agent benchmark](agent-bench.md), for whole games.
