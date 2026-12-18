# Getting started and contributing

English | [中文](../../Cns/docs/getting-started.md)

This guide covers building the engine from source, running examples and contributing changes. To make a game, [download the editable starter](release-archives.md) or [install Wing](https://github.com/cnedwin/Egret_rebuild/blob/main/README.md#get-started) and play a template.

To start with [`create-egret`](https://www.npmjs.com/package/create-egret/v/7.3.0), run `npm create egret@7.3.0 my-game` with Node.js 26.7.0. Use `npm create egret@7.3.0 my-game -- --3d` for a rolling ball in 3D. In `my-game` run `npm install` and `npm start`. Open the [offline guide](agent-guide.md#offline-projects-without-wing) from that directory. You can make a game without cloning the engine repository.

## Prepare the environment

Install Node **26.7.0**, pnpm **11.25.0**, Git and PowerShell **7.6.5**. TypeScript **7.0.2** is installed from the lockfile; no global compiler is needed. Windows is the complete development/merge profile. Linux/macOS CI runs only the explicitly named portable CPU suite; it does not certify their browser or full publication toolchain.

After selecting Node, install the pinned package manager with `npm install --global pnpm@11.25.0 --ignore-scripts` if needed. This optional command changes your global pnpm installation; a separately installed pinned pnpm is also supported. Clone the repository into your preferred directory, then run:

```text
node --version
pnpm --version
node tools/doctor.mjs --preinstall
pnpm setup:dev
pnpm check:quick
pnpm example:browser
```

Open the local URL printed by the server. The server binds only to 127.0.0.1 and exposes the example and its declared modules/assets. Stop it with Ctrl+C. Installation requires access to the package registry, disables lifecycle scripts and uses the frozen lockfile. Repeated setup preserves source changes; it installs dependencies, builds outputs and configures repository-local hooks, without replacing global Node or PowerShell. An existing different hooksPath is reported rather than overwritten.

Doctor is read-only. It reports the actual parent/child Node versions, required tools and local package ownership. A terminal can show the correct Node while a pnpm wrapper starts an older one: diagnose that wrapper and install/select pnpm under Node 26.7.0. Do not bypass version checks or edit old evidence. Missing packages require setup; an occupied port can be changed with `pnpm example:browser --port 4174`.

## First visible result

The default responsive preview offers resource actors, independent pointer regions, managed UI and multilingual paragraphs. Tap a character, change its outfit, pause or step the animation; panel controls select WebGL2 or WebGPU. Narrow panels reflow and pixel density is bounded. Explicit fixed-entry links retain the original qualification pages. Desktop emulation does not establish phone performance.

For a first code edit, change a displayed heading in `examples/mobile/index.html`, reload and verify only the heading changed. Submit a useful, focused improvement rather than an arbitrary demonstration edit. Keep English/Chinese reading documentation in the paired directories and critical code comments in English.

## First contribution

1. Browse [open issues](https://github.com/cnedwin/Egret_rebuild/issues) and check the [public board](https://github.com/users/cnedwin/projects/2) and [milestones](https://github.com/cnedwin/Egret_rebuild/milestones). Before claiming a `good first issue`, confirm where to start, what should change, which command verifies it and who will review it.
2. Fork, create a branch and make a focused change. Questions, reproduction samples, translations and device testing are welcome.
3. Run `pnpm check:quick` during iteration. It builds, checks actual package boundaries, exercises onboarding tools and runs the headless example; it is not the merge gate.
4. Open a draft PR with the problem, behavior, verification, compatibility and sources/AI assistance. English or Chinese drafts are accepted. Maintainers help complete bilingual content and current ledgers; historical evidence is never regenerated.
5. Before public delivery/Main merge, complete `pnpm check:merge`, bilingual review and any affected real-browser verification. The push hook checks a clean committed snapshot and publication structure; complete engine checks remain the protected merge requirement.

The push hook runs `node tools/check-push.mjs --committed`. Its nine-slice bitmap type check (NS1) verifies the byte count and SHA-256 of the native TypeScript 7.0.2 compiler executable and its package metadata against separate records for macOS (`darwin/arm64`) and Windows (`win32/x64`). Both platforms run the same positive case and must match all 41 ordinary diagnostics and 26 import diagnostics by file, line, column, error code and full message. The protected Windows CI requirements for merging remain unchanged.

## Review and current boundaries

Edwin (`@cnedwin`) is the current integration contact. CODEOWNERS routes review requests; it is not evidence of independent approval. AI reviews are labeled separately from human approval. Core changes without independent technical review remain pending. Triage happens as maintainer capacity permits; if delayed, the maintainer records the blocker and next step instead of promising an unstaffed response time.

Contributors may request translation/metadata assistance in the PR. The final integrated tree must be checked after those updates. Public CI runs without repository write permission; initial fork contributions may need maintainer approval to run. Missing/failed/cancelled required jobs cannot produce the final `M0 / merge-ready` pass.

Current ledger generation, dependency-aware local feedback and current/resource/historical Node 26 workflows are available within their documented scope. Complete merge checks remain mandatory. Device and asset checks still require the specified hardware and authorized materials. See the [M0 record](m0-community-foundations.md) and [M1 engineering entry](m1-rendering-resource-plan.md).

[Issue #52](https://github.com/cnedwin/Egret_rebuild/issues/52) tracks the independent first contribution. It records a technical rehearsal and the documentation fix merged in [#76](https://github.com/cnedwin/Egret_rebuild/pull/76). Assessing the experience of a first-time contributor still requires an independent person to follow the public instructions, use their own fork and report what happened.

## Rehearse the first contribution

Use your own fork for an actual contribution. On GitHub choose Fork, copy that fork's clone URL, clone it and create a branch such as `docs/onboarding-note`. Record `git rev-parse HEAD` before editing. Keep the upstream repository as the PR base and your fork/branch as the head; do not push directly to upstream main. A local clone using the maintainer account does not validate an external fork's first-run approval path.

After trying the setup and example, use this checklist to record the results in your draft PR or a relevant open issue.

| Step | Record and expected result |
| --- | --- |
| Environment | OS, Node/pnpm/PowerShell/Git versions and parent/child Node from doctor; redact personal paths |
| Install | Base commit, whether the dependency store was empty, exit result, download time and setup time; no manual package aliases |
| Run | Resources Ready, Frame Completed, Input Ready; two pilots, fixed text, successful outfit change and 0.125-second step |
| Edit | Change only the local heading, reload, observe the change; repeat setup preserves that edit; use a useful correction for the real PR |
| Check | Quick result and full merge result separately; include the first failure and its repair, not just the final success |
| Submit and review | Fork/head/base, PR and CI links, any approval wait, reviewer role and integration outcome; AI and human review are distinct |

Provisional process targets for the next rehearsals are five minutes for setup on a prepared Windows machine, one minute for quick checks, and thirty minutes for the full merge job. Record downloads, initial tool installation, user work and review queues separately; these are investigation thresholds, not a speed guarantee or permission to skip checks. No review-response deadline is promised without staffed coverage.

## Contribution metadata and browser checks

Existing-file contributions edit content, not shared hashes. New files add a uniquely named `contributions/<change-name>.json` declaration with `schemaVersion: 1`, a `files` array of `path`/`originRole` entries (`criticalComment: true` for critical code), and a `documents` array of `{en, zh}` pairs for new reading documents. Declare both document paths in files. Use complete repository-relative paths and explain authorship, license, references and AI assistance. The existing `contributions/m0-tooling.json` is a structural example, not a source statement to copy. Choose a separate filename for each contribution; do not edit another contribution's declaration.

New actual compiler observations use the optional `frozenInputs` array in a contribution declaration. Each row contains exactly `path`, `bytes`, `sha256` and `originRole`; only `tests/types/<name>-diagnostic-expectations.json` is admitted. Independent review must verify the actual unsuppressed compiler output before registration. The declared raw identity must match, the file must be absent from the selected base unless already registered there with the same identity and source statement, and later content or identity changes are refused. Existing evidence, legal originals and unrelated preserved domains remain excluded. This records a new observation; it neither regenerates historical diagnostics nor certifies their meaning.

The normal full prepush derives current publication metadata read-only from the Git merge base with origin/main. It does not require contributors to edit localization.json, source-origin.json or documentation-layout.json. Keep origin/main available and current; in a fork, add/fetch the upstream repository and set EGRET_METADATA_BASE to the exact target-base commit for validation. A one-language draft may be discussed, but the push hook still requires paired final readings. Ask for translation help before delivery if needed.

A change does not carry the three ledgers. Before a merge, CI runs the same check as `node tools/prepush.mjs --integrated`:

```text
node tools/contribution-metadata.mjs --merge --base <base-commit>
```

It requires every ledger to be exactly as the base has it. It then plans the metadata from the last ledger refresh, so every file changed since then must be declared and every reading pair complete, although nothing is written. Set EGRET_METADATA_BASE to the base commit when running prepush if its default merge base differs. CI uses the PR base SHA and never writes back to contributor branches.

The ledgers are refreshed after merges, by a change that carries nothing else. On a branch taken from current main:

```text
node tools/contribution-metadata.mjs --since-ledgers --write
node tools/contribution-metadata.mjs --merge
```

The first command finds the newest commit on main's first-parent line that changed a ledger, plans everything that changed since, and writes all three ledgers. The second confirms that the refresh is complete: a change that carries a ledger at all must carry exactly this. If main moves before the refresh merges, regenerate it. After every merge to main, CI reports how many files have changed since the last refresh.

Between refreshes the ledgers on main describe an earlier state. The merge checks do not read them as current: they derive the current inventory from the last refresh and the files as they stand. The generator changes only current derived fields and registered additions; unrelated old source rows and all historical objects are retained. Deletions, renames, provenance changes to existing rows and historical/schema changes need a separate reviewed migration. Byte hashing remains exact. Generation does not certify translation quality, source rights or behavior.

For current browser checks, install `playwright` and `playwright-core` of the same version, **1.62.1 or newer within 1.x**, in a separate tool directory, and use Windows x64, Node **26.7.0 or newer within 26.x** and installed Edge. These are the minimums that `tools/browser-tool-matrix.json` names: a newer release that does the job may be used, an older release or another major version is refused, and each result records the versions that actually ran. `.node-version` keeps the repository's default Node. Product dependencies stay exactly pinned: the lockfile, `packageManager`, the TypeScript version and the engine's `robust-predicates`.

```text
node tools/browser-verify.mjs --suite shared-webgpu --playwright <absolute-installed-playwright-package> --output <absolute-fresh-directory-outside-repository>
```

For `shared-webgpu` and `shared-webgl2` the same command also runs on macOS arm64 with Edge and an Apple GPU. Both targets require all 30 cases and 11 baseline, fault and restoration groups, with the same artifact identity checks. The Mac run also checks every observation for an Apple Metal adapter or renderer. The result records the host separately. A Mac receipt covers only the recorded Mac. The other suites still require Windows x64. A hosted VM without a hardware adapter cannot complete pixel acceptance.

The wrapper exposes `shared-webgpu`, `shared-webgl2`, `resource-recovery` and `shader-variants` in `tools/browser-tool-matrix.json`. `shared-webgl2` runs the same thirty cases and eleven controls on the shared WebGL2 Host and the World3D WebGL2 renderer, as the [WebGL2 executor contract](webgl2-executor-contract.md#reproducing-the-finite-pixel-matrix) describes. Consult the [recovery contract](resource-recovery-contract.md) for the fixed foreground schedule. The [shader variant census](shader-variant-census.md) compiles every shader variant the engine can build, on WebGPU and WebGL2; run it after a change to a shader generator. The [evidence lane](evidence-lane.md) explains when an exact-byte historical result still applies. For affected World3D and native canvas input, use their [3D verifier](world3d.md#example-and-checks) and [text input example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/text-input/README.md). Desktop browser runs establish only their recorded backend, scene and device coverage.

## Risk-selected local feedback

```text
node tools/check-incremental.mjs --base origin/main --explain
node tools/check-incremental.mjs --base origin/main
```

The first command prints paths, reasons and the selected profile without running checks. In a fork, fetch upstream and use its target ref instead. The base must resolve to an ancestor of HEAD; missing/unrelated refs fail. Omitting --base uses the merge base of HEAD and origin/main. Committed, staged, unstaged and nonignored untracked inputs are all considered.

Existing reading-only edits select document feedback. Existing package TypeScript edits can use [dependency-aware local checks](dependency-aware-checks.md): selected/shared behavioral tests follow package impact after a complete build and generic dependency boundary. New/unknown/configuration/test/tool changes or stale catalogs run all top-level behavior tests instead of recursively invoking full prepush. Complete source/type/publication qualification remains in merge CI; local success is not milestone acceptance.

pnpm check:quick remains available for build/boundary/onboarding feedback. Neither local feedback command replaces the complete committed push hook, integrated merge gate, affected browser acceptance or independent source/bilingual review. A local PASS is not a merge receipt.

If an example never becomes Ready, report backend, failed step and sanitized diagnostics. Missing human participation, phones, mini-game hosts and font workloads remain unexecuted in the [M0 result record](m0-community-foundations.md).

Texture, frame-animation and SpriteSheet changes use the [current historical-domain workflow](historical-browser-workflow.md). Start with setup/headless results; ask maintainers to prepare original review evidence and external process-retirement validation.

Maintainers can prepare raw baseline differences and conservative catalog candidates with the [check maintenance workflow](check-maintenance.md). Proposals remain review-required and do not replace current source admission or full gates.

The default [responsive preview](mobile-examples.md) includes actor selection, multi-touch regions, narrow/wide panels and DPR adaptation. Fixed qualification entries remain available through explicit links.

## Windows CI failures

Follow the [failure governance protocol](windows-ci-governance.md) for a stopped Windows job. Keep the raw recordings private, identify the actual candidate and stopping point, reuse unchanged successful evidence and record one prevention decision for the existing cause family. The linked Skill provides an offline receipt helper; it does not retry or authorize publication.
