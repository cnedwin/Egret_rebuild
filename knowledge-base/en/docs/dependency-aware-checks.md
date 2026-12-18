# Dependency-aware local checks

English | [简体中文](../../Cns/docs/dependency-aware-checks.md)

Use local selection to get relevant feedback while editing. The push hook checks the clean committed snapshot and publication structure; protected merge CI retains the complete gate. No previous PASS is cached or reused, and local success never authorizes merging or claims browser/device acceptance.

## Run and explain

~~~text
node tools/check-incremental.mjs --base origin/main --explain
node tools/check-incremental.mjs --base origin/main
~~~

Fetch the target branch first; fork contributors can use upstream/main. The base must be an ancestor of HEAD. Committed, staged and working changes are considered separately, including opposing edits; untracked files also participate. The explanation reports the profile, reasons, changed/affected packages and selected/shared/omitted test files; for paths outside the packages it lists the tests that each kind of path selects. Missing or unrelated bases fail rather than guessing. A clean tree selects all behavior tests rather than assuming an earlier pass.

| Change | Local feedback |
| --- | --- |
| Existing reading Markdown only | Environment, text hygiene, publication/bilingual derivation and read-only knowledge-base checks |
| Waiting changelog entries, contribution declarations, files of the separate products and new behavior test files, alone or with existing reading Markdown | Environment and hygiene, a build and only the root tests that read those paths, then the publication and read-only knowledge-base checks; no build or test runs when no root test reads them |
| Existing TypeScript source under the four packages' src directories or engine web/rendering | Propagate changed packages to reverse dependents, then select reviewed test owners, all shared tests and the tests that the other changed paths select |
| Contracts or any change affecting every test | All behavior tests |
| Other new/deleted/renamed files, changed existing tests, tests/helpers, metadata/policy, tool/CI changes, package/lock/config changes, unknown paths | All behavior tests |
| Stale catalog, changed package owners, unsupported graph, missing test member, unavailable test list, a named reader that the runner no longer lists, hidden/sparse Git index flags | All behavior tests with a reason |

The dependency and full profiles run environment and hygiene checks, a complete build, the generic package dependency boundary, the API compatibility check, selected or all behavior tests and headless examples. They do not rerun the specialized source/type and publication-tool suites. Complete merge checks retain those suites. Rendering changes still require their affected real-browser evidence.

## Changes outside the packages

The behavior tests are the files that `node tools/test.mjs --list` prints: the test files in the area folders under tests/, apart from the evidence lane, and the Spine package tests. A selection names only files from that list.

- A waiting changelog entry, `changes/<name>.json`, selects tests/repository/changelog.test.mjs, whose CL01 reads every waiting entry in the repository. The other root tests that use entries write their own. The push hook also reads the waiting entries through `node tools/check-api-compatibility.mjs`.
- A contribution declaration, `contributions/<name>.json`, selects no root test: the root tests that use declarations write their own in temporary repositories. `node tools/check-publication.mjs --contribution`, which this profile runs, plans the repository's declarations.
- Wing, GameServer, runtime-sdk and Bones are delivered separately, with their own tests and workflows. A change in one of their folders selects the root tests that read that product: the test, or a file it reaches, lies in the folder or names it as a path (`Wing/`, `'Wing'`). A file reaches every file whose path it writes as a string, relative to itself or from the repository root (an import, a `new URL(...)`, a script it runs), and every file that those reach. A path put together at run time is not followed, so a test that reaches a product only that way must name the product's folder. In the tree of 2026-12-18, of 508 behavior tests, a Wing change selected 54, runtime-sdk 54, Bones 43 and GameServer 1. These are scheduling counts, not coverage claims.
- A behavior test file that the base does not have selects itself, without a catalog edit. A changed existing test, a new helper and a new test file that the runner does not list still select all behavior tests.

Wing's own tests have their own selector. In `Wing/`, `node scripts/select-tests.mjs --base origin/main` lists the test files that reach a changed file through an import or a path written as a string, followed from file to file, and `--run` runs them one at a time as `npm test` does. A change to Wing's package.json, package-lock.json or vendor/, or to a Wing file that no test reaches, selects every Wing test; a Markdown file that no test reaches selects none. The Egret Wing workflow still runs every Wing test.

## Package and test ownership

The declared graph is contracts → runtime → engine, with contracts also consumed directly by engine and project. Impact follows consumers, not prerequisites: a runtime change affects runtime and engine; a project change does not imply engine source changes. Development builds and generic boundary checks cover package wiring; strict consumer type cases remain in the complete merge gate.

The reviewed tools/incremental-test-catalog.json binds exact package manifests, complete-gate schedules, the top-level behavioral test files and support-module bytes. As introduced it bound 190 test files, 110 of them shared. Tests with source inspection, subprocesses, privileged hooks or unclear dependency closure stay shared; they are always selected. Explicit package ownership is based on reviewed imports and support closures, not test filenames or an automatic coverage claim. The original test code and assertions are unchanged.

For the catalog as introduced, a project-only change selected 114 files and omitted 76; engine selected 184 and omitted six; runtime selected 187 and omitted three. These are scheduling counts, not speed or coverage measurements. Shared source-bound tests can dominate elapsed time, so a small code edit may still take minutes. No universal acceleration factor is promised.

In the tree of 2026-12-18 the catalog holds 150 test rows, 83 of them shared, all at paths of the earlier layout in which every test lay directly under tests/, and the runner schedules that it pins have changed since. It no longer matches the tests in their area folders, so an edit of package source selects all behavior tests with the reason that dependency selection is unavailable. Narrower package feedback returns when a maintainer renews the catalog for the area folders by the route below.

The SpriteSheet boundary and the other checks that freeze source and emitted-file identities no longer decide a merge; they are [evidence](evidence-lane.md), and a source edit needs no successor baseline. Dependency feedback runs the complete build and generic dependency boundary, then selected behavior tests. The retained boundary and type checks remain in the complete merge gate. This gives earlier diagnostics; it does not make an ordinary source edit pass the complete gate.

An end-to-end positive control uses an isolated history with a deliberately faulty ancestor and the exact accepted source restored in the current snapshot. This verifies healthy-snapshot execution and selection from a real committed source delta; it does not demonstrate acceptance of an unreviewed source edit. Separate current-source behavioral and forbidden-dependency controls must fail, and their exact diagnostics and restoration must be retained. The earlier comment-only attempt failed at immutable source admission and is retained as a limitation, not counted as a positive pass.

## Maintaining the catalog

Contributors do not have to edit a shared catalog when adding or changing tests: a new behavior test selects itself, and other stale or new inputs select all behavior tests. Maintainers may restore narrower feedback after independent review of package ownership, helper imports, exact membership and raw bytes. Refresh only reviewed current test/support and package identities; never modify historical evidence. Review the resulting selection and rerun representative positive and negative controls. A changed catalog itself selects all behavior tests until integrated.

The runner binds HEAD, index entries, tracked raw file identities and untracked membership before and after the dependency or selected run. Persistent input drift refuses the final local PASS. This is a consistency check for one run, not a reusable receipt, a hostile-process isolation guarantee or execution of an older staged file: checks execute the current working tree. The committed push gate separately verifies the actual submitted snapshot.

## Acceptance and limits

Regression controls exercise reverse dependencies, shared tests, raw catalog drift, missing members, unknown/configuration/new files, independent Git layers, hidden index flags, waiting entries and declarations, product readers reached through an import, a tool and a script path, new test files, and an unavailable test list or reader. Wing/tests/select-tests.test.mjs exercises Wing's selector. Release evidence must additionally include a genuine selected positive run and separate observed behavioral and forbidden-dependency failures, followed by restoration. Record exact commands, environment, scope and failures; final delivery evidence belongs to the PR.

The real committed push hook and protected M0 / merge-ready job remain mandatory. Full integrated checks run for the merge candidate; local development feedback is not required to repeat them on each edit. The selector does not change CI permissions or branch protection. Independent AI review is not human approval. Independent newcomer/external-fork validation (#52), target devices/hosts, full Spine and scenario/performance budgets (#54) remain open; this tooling increment does not complete all of M0.

Maintainers can prepare raw baseline differences and conservative catalog candidates with the [check maintenance workflow](check-maintenance.md). Proposals remain review-required and do not replace current source admission or full gates.
