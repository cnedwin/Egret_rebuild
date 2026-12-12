# EGS source kit and upgrades

English | [简体中文](README.zh-CN.md) · [EGS](../README.md) · [External study](study.md) · [0.4 storage migration](../docs/stability.md)

The source preview contains the Rust CLI, editable games, the pinned Egret 2D browser module, runtime source, license files and deployment example. Use the full repository for Wing, RSDK, the generation compiler suite and optional browser checks. Keep local archives, builds, invitations, study data and recordings out of Git and CI artifacts.

## Build from a known commit

Use a trusted checkout with Git, tar, Node.js 26.7.0, Rust 1.100.0, Cargo and a native linker. Run the POSIX commands from the repository root. The [kit tool](kit.mjs) packages committed files from HEAD. It rejects links and unexpected file types, checks extracted file bytes against Git objects and refuses to replace an existing archive. Share the committed revision and the archive digest through a trusted channel. A digest from the same untrusted source cannot authenticate a package.

~~~sh
set -eu
STUDY="$(mktemp -d)"
export STUDY
node GameServer/release/kit.mjs "$STUDY/source.tar.gz" > "$STUDY/kit.json"
node -e 'const f=require("node:fs"), d=process.env.STUDY, k=JSON.parse(f.readFileSync(d+"/kit.json")); require("node:assert/strict").equal(require("node:crypto").createHash("sha256").update(f.readFileSync(d+"/source.tar.gz")).digest("hex"), k.sha256)'
mkdir "$STUDY/clean"
tar -xzf "$STUDY/source.tar.gz" -C "$STUDY/clean"
~~~

Use a fresh directory for each attempt. For a downloaded package, verify the receipt against the trusted commit and digest before extraction. Install the CLI locally by building it in place. Use Cargo's `--offline` option only with an already populated cache. Leave `CARGO_TARGET_DIR` unset for the paths below.

~~~sh
unset EGS_SECRET EGS_ADMIN_KEY EGS_DATABASE_URL EGS_BOT_URL EGS_BOT_SEAT EGS_AUTHOR_URL
cd "$STUDY/clean"
cargo build --release --locked --manifest-path GameServer/Cargo.toml
export EGS_BIN="$PWD/work/cargo-target/release/egs"
"$EGS_BIN" --version
node --test GameServer/rules/tests/*.test.mjs GameServer/tests/agent.test.mjs GameServer/tests/fork.test.mjs GameServer/tests/project.test.mjs GameServer/tests/network.test.mjs
lab="$STUDY"
"$EGS_BIN" new "$lab/quiz" --template buzzer
"$EGS_BIN" --project "$lab/quiz" dev --port 0 --record-dir "$lab/replays"
~~~

Open the two private player URLs in separate tabs. Complete a match and close both tabs. Stop the host with Ctrl+C. Follow [edit and replay](../README.md) to change the rule and [the trial protocol](study.md) to record onboarding. Automation timings and human onboarding are separate.

## Compatibility and rollout

| Boundary | Check before upgrading |
| --- | --- |
| Project and package | Preserve version 1 game settings and the complete private manifest. Use a new output directory for each package. Keep the original source, executable, rules, seed and digest together. |
| Sessions | Use protocol 1 and the SDK shipped with that build. Discard old credentials and reauthenticate after changing secrets. Keep the original build for active rooms. |
| Persistence | The local exercise uses PostgreSQL 16.16. Compare the [schema](../storage/schema.sql) and practice backup and restore on a disposable copy. This release has no automatic downgrade for incompatible schemas. |
| Runtime | Default TypeScript rules need Node. Model HTTP, WASM, lobby and extensions are optional. The lobby is process-local. Run its matching tests separately. |

1. Run `egs inspect`, `egs test --games 2` and `egs build --output <new-directory>` with the selected project. Keep recordings private. Replay them with their original version before comparing an edited copy.
2. Deploy the candidate on separate endpoints using the [deployment guide](../deploy/README.md). Verify `/healthz`, then use a disposable room to exercise commands, reconnect and settlement. Route only fresh room IDs to the candidate.
3. For rollback, route new rooms to the previous build. Keep both versions available until their rooms finish. Recover existing rooms with the original rules and seed. Check [recovery](../deploy/verification.md) and [database promotion](../deploy/postgres-failover.md) separately. Reconcile ambiguous external deliveries by their stable key.

## Source review and disclosure

On 12 December 2026, both lockfiles matched the [inventory](../docs/dependencies.md). All 281 distinct registry archives matched their lockfile digests and had license declarations. The original examples use Apache-2.0. Retain LICENSE, NOTICE and the third-party notices. No model weights, compiled Rust server, Node executable or database image ships in this kit. Review each binary distribution separately.

[Report a vulnerability privately](https://github.com/cnedwin/Egret_rebuild/security/advisories/new). Include the component, revision, platform, impact and a minimal sanitized reproduction. Keep credentials, customer data and private recordings out of public issues. For non-sensitive changes, see [contributing](https://github.com/cnedwin/Egret_rebuild/blob/main/CONTRIBUTING.md).
