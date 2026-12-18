# Dependency-aware local checks

English | [简体中文](../../Cns/docs/dependency-aware-checks.md)

Use local selection to get relevant feedback while editing. The push hook checks the clean committed snapshot and publication structure; protected merge CI retains the complete gate. No previous PASS is cached or reused, and local success never authorizes merging or claims browser/device acceptance.

## Run and explain

~~~text
node tools/check-incremental.mjs --base origin/main --explain
node tools/check-incremental.mjs --base origin/main
~~~

Fetch the target branch first; fork contributors can use upstream/main. The base must be an ancestor of HEAD. Committed, staged and working changes are considered separately, including opposing edits; untracked files also participate. The explanation reports the profile and its reasons; for package sources, the changed sources and packages, the affected packages, the number of affected sources and the public entries among them; the selected test files and the number omitted, and each shared test with the reason it is shared; and for every other changed path, the tests that reach it. Missing or unrelated bases fail rather than guessing. A clean tree selects all behavior tests rather than assuming an earlier pass.

| Change | Local feedback |
| --- | --- |
| Existing reading Markdown only | Environment, text hygiene, publication/bilingual derivation and read-only knowledge-base checks |
| Waiting changelog entries, contribution declarations, files of the separate products, and tests, helpers, fixtures and tools that a test reaches, alone or with existing reading Markdown | Environment and hygiene, a build and only the tests that reach those paths, then the publication and read-only knowledge-base checks; no build or test runs when no test reaches them |
| TypeScript sources of the package builds: each package's src, and the engine's web and rendering | The tests that reach a changed source or a source that imports one, all shared tests, and the tests that the other changed paths select |
| package.json and tsconfig files, the lockfile or workspace files, CI configuration, the build and the files it runs, the test runner and the modules it imports | All behavior tests with a reason |
| New, deleted or renamed reading files, other paths that no test reaches, a deleted package source, an import that does not resolve, changed sources that no test reaches, an unavailable test list, a named reader that the runner no longer lists, hidden/sparse Git index flags | All behavior tests with a reason |

The dependency and full profiles run environment and hygiene checks, a complete build, the generic package dependency boundary, the API compatibility check, selected or all behavior tests and headless examples. They do not rerun the specialized source/type and publication-tool suites. Complete merge checks retain those suites. Rendering changes still require their affected real-browser evidence.

## Package sources

Selection for package sources is computed each time the selector runs, from the files as they are. No list has to be renewed when a test, a helper or a source changes.

The source side is the import graph of the packages' TypeScript sources. Each package's tsconfig files name the folders it builds: src into dist for every package, and for the engine also web into dist/web and rendering into dist/rendering. A source imports another through a relative path, through an `@egret/*` specifier that the package's package.json `exports` map sends to an output file, or through one of the engine's `#` imports; an output file maps back to its source through the build folders. Import lines that are comments are left out. An import that names no file leaves the graph unbuilt, and the selector then selects all behavior tests with the reason `Cannot resolve <specifier> from <file>`. A changed source affects itself and every source that imports it, directly or through others, across packages.

The test side is what each test reaches. A test reaches the files whose paths it writes as strings, relative to itself or from the repository root (an import, a `new URL(...)`, a script it runs), and the files those reach in turn. A JSON file is data: the paths it lists are reached, but not followed further, or a test that reaches a ledger would reach every file the ledger lists. The package folders are not walked. Instead, every `@egret/*` specifier written in a reached file, and every path to a package source or output file, names a source through the exports map or the build folders. A test is selected when a source it names is affected.

A test whose use of the packages cannot be read this way is shared: it is selected for every package change, and the explanation names its reason and the file that shows it. The signs are looked for in the files the test runs: the test, the modules it imports, and the files of the test folders that a test or helper names, such as a child script. A tool that lists tests names them as data, so its list adds nothing to what a test runs.

- It installs loader hooks: `register` or `registerHooks` with `node:module`, or a `--loader`, `--experimental-loader` or `--import` flag.
- It imports with a computed specifier: `import(name)`, or `require` from `createRequire` with an argument that is not a string literal.
- It reads the packages through a computed path: a template literal that continues a `packages/` path with `${...}`, or a string that names a package folder to be completed at run time, such as `'packages'` or `'packages/engine/dist/'`.
- It runs Node in a subprocess or worker while it reaches the packages, by name or through a file it reaches that finds them at run time by one of the signs above: `node:child_process` with `process.execPath`, `'node'` or `fork`, or `new Worker`.

In the tree of 2026-12-18 the graph held 551 sources, 2,273 import edges and 65 public entries, and 142 of the 527 test files were shared: 93 import with a computed specifier, 101 run Node in a subprocess, 61 read the packages through a computed path and 19 install loader hooks, and a test may show several signs. A change to packages/engine/src/particles/trail2D.ts affected 2 sources and the entry `@egret/engine/particles`, and selected 145 tests: 3 that reach it and the 142 shared ones. The particles tests themselves are among the shared ones, since they import the engine's entries through a variable and run Node in a subprocess. A change to packages/contracts/src/index.ts affected 409 sources in all five packages and selected 479 tests. These are scheduling counts, not coverage claims.

The graph is read from the text, not by the compiler: an import written in an unusual form, or a path put together at run time that none of the four signs shows, is missed. The push hook and protected CI run every test.

## Changes outside the packages

The test files a selection may name are those that `node tools/test.mjs --list` prints, which are the test files in the area folders under tests/, apart from the evidence lane, and the Spine package tests, together with the test files of tests/publication, apart from the evidence lane. In the tree of 2026-12-18 there were 508 and 19 of them. A selection names only files from that list.

- A waiting changelog entry, `changes/<name>.json`, selects tests/repository/changelog.test.mjs, whose CL01 reads every waiting entry in the repository. The other root tests that use entries write their own. The push hook also reads the waiting entries through `node tools/check-api-compatibility.mjs`.
- A contribution declaration, `contributions/<name>.json`, selects no root test: the root tests that use declarations write their own in temporary repositories. `node tools/check-publication.mjs --contribution`, which this profile runs, plans the repository's declarations.
- Wing, GameServer, runtime-sdk and Bones are delivered separately, with their own tests and workflows. A change in one of their folders selects the root tests that read that product: the test, or a file it reaches, lies in the folder or names it as a path (`Wing/`, `'Wing'`). A file reaches every file whose path it writes as a string, relative to itself or from the repository root (an import, a `new URL(...)`, a script it runs), and every file that those reach; the paths a JSON file lists are reached, but not followed further. A path put together at run time is not followed, so a test that reaches a product only that way must name the product's folder. In the tree of 2026-12-18, of 527 test files, a Wing change selected 59, runtime-sdk 47, Bones 29 and GameServer 8. These are scheduling counts, not coverage claims.
- A test, a helper, a fixture or a tool selects the tests that reach it in the same way, and a changed or new test reaches itself. A file that no test reaches, and a new test file that the runner does not list, select all behavior tests. The build (tools/build.mjs and the files it runs) and the test runner (tools/test.mjs and the modules it imports) take part in every test, so a change to them selects all behavior tests. In the tree of 2026-12-18 a change to tests/helpers/seeded-random.mjs selected the 3 tests that import it, and a change to tools/check-incremental.mjs the 7 tests that reach it.

Wing's own tests have their own selector. In `Wing/`, `node scripts/select-tests.mjs --base origin/main` lists the test files that reach a changed file through an import or a path written as a string, followed from file to file, and `--run` runs them one at a time as `npm test` does. A change to Wing's package.json, package-lock.json or vendor/, or to a Wing file that no test reaches, selects every Wing test; a Markdown file that no test reaches selects none. The Egret Wing workflow still runs every Wing test.

## Package boundaries and evidence

The declared graph is contracts → runtime → engine, with contracts also consumed directly by engine and project. Impact follows consumers, not prerequisites: a runtime change affects runtime and engine; a project change does not imply engine source changes. The selector reads these edges from the sources themselves. Development builds and generic boundary checks cover package wiring; strict consumer type cases remain in the complete merge gate.

The SpriteSheet boundary and the other checks that freeze source and emitted-file identities no longer decide a merge; they are [evidence](evidence-lane.md), and a source edit needs no successor baseline. Dependency feedback runs the complete build and generic dependency boundary, then selected behavior tests. The retained boundary and type checks remain in the complete merge gate. This gives earlier diagnostics; it does not make an ordinary source edit pass the complete gate.

An end-to-end positive control uses an isolated history with a deliberately faulty ancestor and the exact accepted source restored in the current snapshot. This verifies healthy-snapshot execution and selection from a real committed source delta; it does not demonstrate acceptance of an unreviewed source edit. Separate current-source behavioral and forbidden-dependency controls must fail, and their exact diagnostics and restoration must be retained. The earlier comment-only attempt failed at immutable source admission and is retained as a limitation, not counted as a positive pass.

## The retired catalog

Dependency selection was once decided by tools/incremental-test-catalog.json, a reviewed list that bound exact package manifests, complete-gate schedules, the top-level behavioral test files and support-module bytes. As introduced it bound 190 test files, 110 of them shared; a project-only change selected 114 files, engine 184 and runtime 187. Any edit of a test or helper left it stale, and by 2026-12-18 it held 150 rows at paths of the earlier layout in which every test lay directly under tests/, so every package edit selected all behavior tests. The computed graph replaces it, and the selector no longer reads it. The file remains only as the input of `node tools/prepare-check-maintenance.mjs --catalog`, described in [check maintenance](check-maintenance.md); removing the file and that mode is a separate change.

## Acceptance and limits

The runner binds HEAD, index entries, tracked raw file identities and untracked membership before and after the dependency or selected run. Persistent input drift refuses the final local PASS. This is a consistency check for one run, not a reusable receipt, a hostile-process isolation guarantee or execution of an older staged file: checks execute the current working tree. The committed push gate separately verifies the actual submitted snapshot.

Regression controls in tests/publication/incremental-selection.test.mjs build packages in temporary repositories. Their sources import one another through relative paths, `@egret/*` specifiers and a `#` import, and their tests reach them by specifier, by output path and through a helper. The controls show that a leaf engine module selects only the tests that reach it beside the shared tests; that a contracts change reaches every package and nearly every test; that a helper or a test selects the tests that reach it, itself included; that each of the four signs makes a test shared with its reason, while a tool that only lists tests does not; that the paths a JSON file lists are reached and not followed further, whatever the order of the walk; and that package manifests, tsconfig files, the lockfile, CI, the build and what it runs, the runner, a deleted source, an import that does not resolve and changed sources that no test reaches select all behavior tests. Earlier controls cover independent Git layers, hidden index flags, waiting entries and declarations, product readers reached through an import, a tool, a script path and a JSON list, new test files, an unavailable test list or reader, and execution binding. One case builds the graph of the repository itself and requires every import and every package entry to resolve. Wing/tests/select-tests.test.mjs exercises Wing's selector. Release evidence must additionally include a genuine selected positive run and separate observed behavioral and forbidden-dependency failures, followed by restoration. Record exact commands, environment, scope and failures; final delivery evidence belongs to the PR.

The real committed push hook and protected M0 / merge-ready job remain mandatory. Full integrated checks run for the merge candidate; local development feedback is not required to repeat them on each edit. The selector does not change CI permissions or branch protection. Independent AI review is not human approval. Independent newcomer/external-fork validation (#52), target devices/hosts, full Spine and scenario/performance budgets (#54) remain open; this tooling increment does not complete all of M0.

Maintainers can prepare raw baseline differences with the [check maintenance workflow](check-maintenance.md); its catalog candidates no longer affect selection. Proposals remain review-required and do not replace current source admission or full gates.
