# Review an external EGS trial

English | [简体中文](study.zh-CN.md) · [M4](../MILESTONES.md#m4) · [Design targets](../docs/design.md#proposed-acceptance-targets)

[study.mjs](study.mjs) checks one reported trial locally. It cannot establish a participant's identity, independence or honesty. A reviewer must inspect the original observations and the trusted package receipt separately. No output authorizes a release. Keep internal rehearsals and [synthetic test controls](../tests/study.test.mjs) out of the trial.

## Collect the observations

1. Invite five TypeScript developers who did not work on EGS. Give each a random 16-digit lowercase hex ID, unrelated to any account. Start both timers once the documented environment is ready. Record downloads separately. Stop the first timer after completing a match in two windows, then the second after changing a rule and passing the tests. Keep failures and timeouts.
2. Have an external developer start clean, create and edit a game, deploy it, upgrade, recover and roll back. Record versions, actions and observed results through the entire run. One of the five may do this. Never combine partial successes from different people.
3. Freeze one model version and budget for the ten [generation briefs](../tests/generation.test.mjs). Compare each result to its original brief, including failures. Keep [offline checks and model trials](../docs/compute-and-models.md) separate.

## Prepare a private directory

Use the unchanged `source.tar.gz` and trusted `kit.json` emitted by [kit.mjs](kit.mjs). Verify their origin independently. Keep all records outside Git. Use short, distinct, anonymized observation logs without names, credentials, addresses, personal paths or raw conversations. Keep the test conditions, version identifiers, failures and review decisions. Each `record` is the lowercase SHA-256 of the corresponding log's exact bytes.

### Capture the original model outputs

Start at the root of the clean, full Git checkout matching the kit commit, with the locked TypeScript compiler installed. Set `STUDY` to the absolute private directory containing `kit.json` and `source.tar.gz`. Rebuild the model-enabled debug CLI here and reset `EGS_BIN` even if you already built a release CLI. The [local model driver](../tests/author-local.mjs) passes the output path and the installed model digest to its test process. Use the dedicated model service port.

Finish any Wing MCP session using this binary before rebuilding it. On macOS a second Cargo build replaced the file even though its SHA-256 stayed the same. Wing rejected the next preview with `EGS_INVALID_PATH`. Starting a fresh session after the build restored the preview. For parallel runs, give each process its own stable copy of the CLI.

~~~sh
set -eu
unset CARGO_TARGET_DIR
cargo build --locked --manifest-path GameServer/Cargo.toml --features model-http
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
cd GameServer
EGS_REVIEW_OUTPUT="$STUDY/generation" node tests/author-local.mjs 11434
~~~

The output directory must be new. Before and after capture the harness checks that the checkout is clean, its HEAD matches the kit commit and the archive bytes match the kit receipt. The format 2 manifest binds this run to both the commit and the archive SHA-256. A different package requires a fresh capture. For a different model, configure the existing author endpoint privately, set `EGS_EVALUATE_AUTHOR=1` and `EGS_AUTHOR_MODEL_SHA256` to its pinned lowercase version digest, and run `node --test tests/generation.test.mjs` with the same output option. Offline captures are labelled and rejected by the study checker.

Before cleanup, each brief retains the available original bytes of `game.json`, `play/board.mjs`, the TypeScript rules and the generated rule test when present. `generation/manifest.json` records relative paths, byte lengths, hashes and test outcomes, including failures. It excludes provider messages, command output and credentials. The reviewer checks each numbered folder against the corresponding brief. Mark missing output as a failed intent check. Keep each attempt separate. The driver makes no automated repairs.

### Record the results

Create a UTF-8 `study.json` object with only the following fields. Each JSON file can be up to 64 KiB.

| Object | Required fields |
| --- | --- |
| Root | `format` = 1, `source` = `external-ts`, `commit` and `sha256` from the kit receipt, `participants`, `deployments`, `generation` |
| Five `participants` rows | `id`, `downloadMs`, `firstGameMs`, `ruleTestMs`, `record` for `<id>-timing.log`. Use whole milliseconds. Both completion times are cumulative and exclude downloads. Use `null` for a missed milestone. |
| `deployments` array | One row per developer with `id`, `record` for `<id>-deployment.log` and boolean `clean`, `create`, `edit`, `deploy`, `upgrade`, `recover`, `rollback`. Use an empty array if pending. |
| `generation` | `source` = `model-human`, public model ID `model`, version digest `modelSha256`, `suiteSha256` of the exact generation test file, `budgetTokens` = 160 per request, `record` for `generation/manifest.json`, `results` |
| Ten ordered `results` rows | `brief` from 1 to 10, `repairs` from 0 to 2, boolean `automated` for compilation, online play and independent tests together, `intent` for the human verdict (`true`, `false`, or `null` if pending) |

## Check the report

Run from the matching source tree with Node.js 26.7.0. Set `STUDY` to the private directory.

~~~sh
node GameServer/release/study.mjs "$STUDY"
~~~

The tool checks the package, suite and generated file digests. It compares the declared model ID, version digest and outcomes with the manifest. It cannot interpret the logs. A result of 0 requires the same four or more people to meet both deadlines (10 and 30 minutes), one complete deployment, ten human reviews and at least eight briefs passing both automated checks and intent review. The output counts automated passes separately and lists download times without IDs. Exit 1 means an unmet target or pending review. Exit 2 means invalid or unreadable data.
