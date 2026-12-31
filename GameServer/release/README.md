# EGS source kit and upgrades

English | [简体中文](README.zh-CN.md) · [EGS](../README.md) · [External study](study.md) · [0.4 storage migration](../docs/stability.md)

The 0.8.5 source kit contains the Rust CLI, editable games, the pinned Egret 2D browser module, runtime source, license files and deployment example. Use the full repository for Wing, RSDK, the generation compiler suite and optional browser checks. Keep local archives, builds, invitations, study data and recordings out of Git and CI artifacts.

## Install 0.8.5

Keep a table number across matches, reject stale grants and let a server referee rule without occupying a seat. Fleet can place new rooms across hosts and show capacity in the operator console. Clients can retry through configured backup endpoints. [Successive matches](../examples/table-rotation/README.md) · [Deployment and recovery](../deploy/README.md) · [Shared worlds](../docs/world.md)

Both EGS 0.8.5 clients pin `@egret/engine@7.7.0`. New projects use the matching 2D module. A game on 7.7.0 shares one engine with the client without an EGS `overrides` entry. Check the [release list](https://github.com/cnedwin/Egret_rebuild/releases) and your chosen registry before installing. Client installation requires access to public npm.

The Studio preset in a new project’s `client/engine.mjs` omits the optional `@egret/engine/display` and `@egret/engine/preparation` entries. In an npm project, import either entry as needed from the same `@egret/engine@7.7.0` installation the game and client share. Avoid loading a second engine.

For Wing 1.9.0 templates on Engine 7.6.0, keep [EGS 0.8.4](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.4) and [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1). Keep [EGS 0.8.3](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.3) and RSDK 1.3.0 for Engine 7.5.0. Keep [EGS 0.8.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.2) and RSDK 1.2.1 for Engine 7.4.0. Use [EGS 0.8.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.1) and RSDK 1.2.0 for Engine 7.3.2, and [EGS 0.8.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.0) for Engine 7.3.1.

**If you need to keep the 0.8.4 client.** The published client depends on Engine 7.6.0. If the game already uses 7.7.0, add the following to the project’s `package.json` before installing. With GitHub Packages, write `@cnedwin/egret-egs-client` in both places.

~~~json
{
  "dependencies": {
    "@egret/egs-client": "0.8.4",
    "@egret/engine": "7.7.0"
  },
  "overrides": {
    "@egret/egs-client": { "@egret/engine": "$@egret/engine" }
  }
}
~~~

Check that `npm ls @egret/engine` lists only 7.7.0. When upgrading to the 0.8.5 client, remove the override for the old client and keep any unrelated overrides.

For mobile builds on Engine 7.7.0, use [RSDK 1.4.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.4.1). RSDK 1.3.1 requires Engine 7.6.0 and RSDK 1.3.0 requires 7.5.0.

The full Windows installers for Wing 1.9.0 and 1.8.1 include EGS 0.8.4 and 0.8.3 respectively. In-app updates keep the original host. To test 0.8.5 in Wing, set `EGS_BIN` to the absolute path of the 0.8.5 executable and `EGS_PROJECT` to the absolute path of the matching project directory containing `game.json`. With Wing 1.5.1, run the CLI in a separate terminal.

Install the CLI and client from the same channel. The Rust host and CLI use Node.js 26.7.0. The first CLI command that needs the server compiles the locked source using Rust 1.100.0, Cargo and a native linker. Allow access to the dependency registry or prepare a Cargo cache. Only the resulting executable stays in the user cache, keyed by system, architecture and source commit. On Windows the first build uses a shorter temporary path and keeps the existing executable cache layout. Version checks work without Cargo. Games that only need the client can install the client alone.

Run `egs capabilities` before creating a project. Set `EGS_NPM_MODEL_HTTP=1` for the optional model client. It builds once in a separate cache for the same system, architecture and source revision. Unset the variable or set it to `0` to reuse the offline build. `--version` alone cannot confirm build features. [Configuration and explicit probes](../docs/compute-and-models.md).

- **Release archives.** Download the seven assets into an empty directory. Compare the GitHub digest of `egs-release.json` with the local SHA-256 and check its `sourceCommit` against the tag. Run `shasum -a 256 -c SHA256SUMS`. In a fresh project replace the package names in the install command below with the paths to `egret-egs-0.8.5.tgz` and `egret-egs-client-0.8.5.tgz`. The EGS 0.8.5 client pins `@egret/engine` 7.7.0. For other builds, check `dependencies["@egret/engine"]` in the client’s `package.json`. To build without installing npm packages, extract `egret-egs-0.8.5-source.tar.gz` into an empty directory and follow the Cargo steps below. The record identifies the engine commit in `engine.sourceCommit`. Compare `engine.moduleSha256` with the SHA-256 of a new project’s `client/engine.mjs`.
- **npm.** Once both packages are available, run these commands in an empty directory. Expect version 0.8.5, two team wins and two function exports followed by `true`.
- **GitHub Packages.** With package read access, map only `@cnedwin` to `https://npm.pkg.github.com`. Use `@cnedwin/egret-egs@0.8.5` and `@cnedwin/egret-egs-client@0.8.5` and change the import accordingly. Keep credentials outside the project.

~~~sh
npm init -y
npm install --ignore-scripts --save-exact @egret/egs@0.8.5 @egret/egs-client@0.8.5
npm ls @egret/engine
./node_modules/.bin/egs --version
./node_modules/.bin/egs new sample --template dribble
./node_modules/.bin/egs --project sample test --games 2
node --input-type=module -e 'import { createGameClient } from "@egret/egs-client"; import { createAppleGameCloud } from "@egret/egs-client/cloud-native"; console.log(typeof createGameClient, typeof createAppleGameCloud)'
node --input-type=module -e 'import { openWorld, openChat, maintainWorld } from "@egret/egs-client/world"; import { joinWorldMedia } from "@egret/egs-client/agora"; console.log([openWorld, openChat, maintainWorld, joinWorldMedia].every(fn => typeof fn === "function"))'
~~~

After installation, try the eight-seat example from the same directory. The commands create two new folders and a private recording. Use fresh paths on a second run. The example uses the public npm package. With GitHub Packages, run `node node_modules/@cnedwin/egret-egs/source/GameServer/examples/tiles/install.mjs seed table` for the installation step. All other commands in this block stay the same.

~~~sh
./node_modules/.bin/egs new seed --template quest --players 8 --min-players 8
node node_modules/@egret/egs/source/GameServer/examples/tiles/install.mjs seed table
./node_modules/.bin/egs --project table inspect
node --test table/rules/tests/rules.test.mjs
./node_modules/.bin/egs --project table test --games 1 --record solo.egs
./node_modules/.bin/egs --project table replay solo.egs
~~~

Use the root client entry for rooms, `/scene` for Egret scenes, `/cloud` for player services and `/native` or `/cloud-native` with the RSDK network adapter. With standalone Android and iOS kits, copy the client into the game project and use [relative imports](../docs/agent-workflow.md#use-the-rsdk-network). The [client guide](../docs/agent-workflow.md) covers Wing and native projects.

## Optional Apple services

Enable the required Apple login or StoreKit capabilities in the RSDK project. The client imports `createAppleGameCloud` from `/cloud-native` and uses the existing network adapter. Build the optional feature for the example lobby separately from the root of the extracted source kit.

~~~sh
cargo build --locked --manifest-path GameServer/Cargo.toml --features apple-services --example lobby
~~~

Follow the [lobby guide](../examples/lobby/README.md) for player bindings, application identifiers and private keys. StoreKit requires PostgreSQL. Use separate namespaces for sandbox and production orders. Drain all replicas and coordinate migration before changing Apple login settings on a shared lobby. Installing the client leaves payments disabled.

## Upgrade from 0.8.0 through 0.8.4

For a client-only upgrade, you can keep the 0.8.4 host. Protocol 1 and the database schema are unchanged. The deployment manifest must match the exact EGS version. If upgrading the host, rebuild the editable project with 0.8.5 in a new directory and preserve the original deployment and manifest. Route only new rooms to the new build. Keep active rooms and reconnects on their original processes. To roll back, stop creating rooms on the new build and let matches finish before switching back to the original entry point.

Rebuilding preserves the project’s `client/` files. Create the same template in a new directory with 0.8.5 and compare the files, preserving local edits. From 0.8.4, manually merge the reconnect fix in `GameClient.mjs`. From 0.8.3 or earlier, update `GameClient.mjs`, `scene.mjs` and `scene.d.mts` together. The scene adapter imports a function from the updated client. Include `engine.mjs` when moving to Engine 7.7.0.

After a connection loss or protocol error, a custom transport can resume the room and deliver the first frame on a new socket before the old socket’s `close()` returns. In 0.8.5, cleanup of the old socket leaves the new connection ready without marking the room disconnected or starting another reconnect.

Leaving a room, a failed join or a drawing error releases the room’s dedicated client from the scene scope. Closing the room while handling its first frame rejects the join or reconnect with `ROOM_DISPOSED`. Pausing during reconnection rejects `resume()` with `ROOM_PAUSED`. Handle `ROOM_DISCONNECTED` if the room has no ready connection at handoff or another connection replaces a reconnect attempt.

If your game depends on `@egret/engine` directly, upgrade the game engine and client together. Run `npm ls @egret/engine @egret/runtime @egret/contracts` and verify that both use the same 7.7.0 installation. Mixing 7.6.0 and 7.7.0 can cause `TS2345` or `TS2322` when passing a scene or its `Scope` to `joinGameRoom`. Event objects can also fail `instanceof` checks.

## Upgrade from 0.7.x

Protocol 1 remains supported. Back up the database and rebuild the editable project into a new directory. Route new games gradually. Keep existing rooms and reconnects on the original processes, keys and database until drained. To roll back, stop admitting new rooms on 0.8.5 and let active matches finish before restoring the previous entry point.

Use `egs dev` locally without Linux or a database. Standalone memory hosts support [match generations](../docs/table-generations.md). For multiple hosts use a dedicated PostgreSQL database and an encrypted private network. Follow the [deployment guide](../deploy/README.md) to provision identical builds and signing secrets with a separate admin key for each host. Build the offline Linux kit separately from source.

Custom rules stay isolated by default. Share processes only for reviewed stateless rules. The four-seat turn profile is opt-in. Its limits are admission controls. Sustained capacity on dedicated hardware remains unverified. See [measurement criteria](../docs/density.md).

## Upgrade from 0.6.x, 0.5.x or 0.4

**Moving from [0.6.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.6.0).** Room APIs are unchanged. Run `egs world` and `egs chat` separately. Read the [deployment guide](../docs/world.md) before enabling optional world persistence. The game supplies the Agora Web SDK. Run token issuance and result delivery only on a trusted backend.

**Moving from [0.5.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.5.1).** Leave unmarked Quest projects unchanged to keep their original move budgets. Use the 0.8.5 host, rules and Wing adapter together for `turnActionV1`. Older lobbies lack `getRoomDetails`. If the client reports `CLOUD_NOT_FOUND`, keep the existing session and check the lobby version before issuing another write. Check the [live lobby origin policy](../docs/live-lobby.md) before accepting browser connections through a proxy.

Rebuild the editable project into a new directory with 0.8.5. The deployment manifest records the EGS version, so loading a 0.7.x, 0.6.x, 0.5.x or 0.4 deployment directly fails verification. Keep the original manifest and server until existing rooms finish. The original room schema remains compatible. New multi-host features create additional tables. Shared lobbies preserve the original signature at default limits. Keep [capacity settings](../docs/live-lobby.md) consistent across replicas and plan a migration before changing shared limits.

- **Database sessions.** A node with `EGS_DATABASE_URL` keeps up to six PostgreSQL sessions instead of four: four for room actors, one for admission and one for node upkeep. A fleet router uses one admission session, and `egs export-replay` opens its own session. Count the sessions of every node that uses the database, of either version, against `max_connections`. The [deployment guide](../deploy/README.md) describes the sessions and the schema installation on first boot.
- **Rules.** Projects created with 0.4.3 or earlier keep their `worker.mjs`. Their unchanged built-in rules still share the rules pool, and an exception in the rules still suspends the room. To have such a player command refused with `RULES_FAILED`, copy `GameServer/worker.mjs` from the 0.8.5 source into the editable project and rebuild it. The rules hash and build hash then change, so rooms started with the earlier package must finish on it. See the [stability notes](../docs/stability.md).
- **Clients.** Clients of 0.4 keep working. The protocol is unchanged, and `RULES_FAILED` arrives as an ordinary refusal receipt. Each player seat may have eight commands in flight, and all spectators of a room share sixteen. Beyond that the server stops reading the connection until earlier commands are answered. Credentials of either version are accepted by the other, as described under compatibility and rollout below.
- **Capacity reports.** `connections` now counts admitted sockets only. Until its credential verifies, a socket waits outside that count for at most two seconds, in a budget of 64 per node, or 64 per allowed node at a fleet router.

Use `egs fleet` to start game processes on one machine. Read headroom with `egs capacity --json` and resize with `egs scale --nodes 2 --json`. Follow the [local fleet guide](../deploy/README.md) to set separate game and admin secrets before starting. Use `--auto` for demand-based resizing or `--adaptive` on supported Linux hosts for additional resource checks.

## Rehearse, publish and recover

From a clean repository checkout, confirm the version in both Cargo files, run the [server tests](../../.github/workflows/game-server.yml) and rehearse the exact release.

~~~sh
out="$(mktemp -d)/release"
node GameServer/release/pack.mjs --version 0.8.5 --out "$out"
(cd "$out" && shasum -a 256 -c SHA256SUMS)
node tools/publish-registry.mjs --product egs --release "$out" --dry-run
~~~

1. Install Wing’s locked dependencies in the full repository. Download the engine release’s `release.json`, `egret-browser.zip` and the three versioned GitHub archives for `egret-contracts`, `egret-runtime` and `egret-engine`. Run `node GameServer/release/verify-studio.mjs <download-directory>` to verify all five assets, rebuild the Studio module from the three packages and compare it with `GameServer/vendor/egret2d.mjs`. The packer checks the module version and digest. The tag workflow verifies the engine source commit and release assets and repeats the rebuild. After the pull request and main checks pass, tag the reviewed main commit `egs-v0.8.5`. The [release workflow](../../.github/workflows/egs-release.yml) builds from the committed bytes, tests both pairs in new directories and checks the source build. Only a tag publishes GitHub assets and GitHub Packages. The latter are checked by package name, version, repository and integrity. Check their visibility separately.
2. Download the release and verify its seven assets. Check that each npm package trusts `cnedwin/Egret_rebuild`, `npm-publish.yml`, environment `npm`, with publish and dist-tag permissions.
3. Run the [npm workflow](../../.github/workflows/npm-publish.yml) from main with `tag`, the full `source_commit` and the 64 hex digits of the GitHub asset digest for `egs-release.json` as `manifest_sha256`. Keep `tags_only=false` for a new version so GitHub Actions publishes with OIDC. Use `tags_only=true` only when both versions are already published with matching bytes. The workflow checks the exact bytes, installs by name and runs the sample before reconciling `next`. Check both packages with `node tools/check-npm-next.mjs --plan egs-v0.8.5`. After a clean installation, run `npm audit signatures` and check both provenance statements against the workflow run and archive digests.
4. If interrupted, compare every published digest and rerun the failed job for the same tag. Keep matching packages. Stop on different bytes, incomplete release assets or a newer stable version. Investigate before issuing a new patch. Never move a released tag. Archive the commit, asset digests, registry integrity and test results privately.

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
| Runtime | Default TypeScript rules need Node. Model HTTP, WASM, lobby and extensions are optional. Admission is process-local by default. Test [shared lobbies](../docs/live-lobby.md) separately. |

1. Run `egs inspect`, `egs test --games 2` and `egs build --output <new-directory>` with the selected project. Keep recordings private. Replay them with their original version before comparing an edited copy.
2. Deploy the candidate on separate endpoints using the [deployment guide](../deploy/README.md). Verify `/healthz`, then use a disposable room to exercise commands, reconnect and settlement. Route only fresh room IDs to the candidate.
3. For rollback, route new rooms to the previous build. Keep both versions available until their rooms finish. Recover existing rooms with the original rules and seed. Check [recovery](../deploy/verification.md) and [database promotion](../deploy/postgres-failover.md) separately. Reconcile ambiguous external deliveries by their stable key.

A host with a room layout signs grants and tickets that name the layout before the signature, for example `p2.<expiry>.<nonce>.l4-2-0.<signature>`, and verifies them before it reads storage. Clients treat credentials as opaque. Nodes of 0.4.3 ignore the extra field, so a credential from either version is accepted by the other during rollout and rollback. A 0.4.3 credential without the field is checked with the host layout first. A current one in that shape that fails this check, such as one for a room of another layout or a forgery, costs one storage read that never queues; while that read cannot start or complete, the request is answered 503 and the client retries. These credentials expire within an hour of issue.

## Source review and disclosure

On 12 December 2026, both lockfiles matched the [inventory](../docs/dependencies.md). All 281 distinct registry archives matched their lockfile digests and had license declarations. The original examples use Apache-2.0. Retain LICENSE, NOTICE and the third-party notices. No model weights, compiled Rust server, Node executable or database image ships in this kit. Review each binary distribution separately.

[Report a vulnerability privately](https://github.com/cnedwin/Egret_rebuild/security/advisories/new). Include the component, revision, platform, impact and a minimal sanitized reproduction. Keep credentials, customer data and private recordings out of public issues. For non-sensitive changes, see [contributing](https://github.com/cnedwin/Egret_rebuild/blob/main/CONTRIBUTING.md).
