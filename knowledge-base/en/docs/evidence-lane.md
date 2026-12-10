# Evidence lane: checks bound to exact bytes

English | [简体中文](../../Cns/docs/evidence-lane.md)

A change to a product file no longer needs a recorded successor identity before it can merge. The checks that compare product files with recorded bytes still exist and can still be run. They report; they do not decide.

A product file is a source or emitted file of a package: anything under `packages/<name>/src`, `dist`, `web` or `rendering`.

## Why

Six boundary tools, a shared strict-type helper and its twelve callers, the B1 verifier and two maintenance tools each recorded the SHA-256 of product files. A change to one source line had to be admitted in every one of them as a new layer, and each layer kept the layers before it. The first round of 2D cost reductions changed four sources and needed edits in 23 tool and test files that had nothing to do with rendering.

A recorded hash proves one thing: these are the bytes that were checked. It does not say the bytes are correct, and it says nothing about the next version. What a reviewer needs from a merge check is whether the product still behaves and still presents the same public types. Those are checked directly.

## What decides a merge

`node tools/verify.mjs` runs, in order:

| Check | What it establishes |
| --- | --- |
| `build` | Every package compiles |
| `check-boundaries` | Package dependency direction, approved import edges, DOM-free core |
| `check-spine-content` | Optional Spine dependency and its notice |
| `check-type-lanes` | Consumers of fourteen features compile, and fail, exactly as recorded |
| `check-api-compatibility` | No public entry, name or member is gone unless the base deprecated it ([policy](version-and-deprecation-policy.md)) |
| `check-types` | The remaining public type fixtures and their diagnostics |
| `test` | Every behavior test file outside the evidence lane |
| `verify-spine-f2-source` | The Spine experiment source |

None of these compares a product file with a recorded hash.

## Conditions removed from the retained type checks

`check-types` recorded product bytes in three places. Each is gone:

- The mesh lane chose its expected diagnostic by the hash of `Mesh2D.d.ts`. It now expects the diagnostic the generic declaration reports; a declaration that reports another one fails the comparison itself.
- The scene lane compared every declaration in its compiler closure with a recorded hash, and the list of those declarations with a recorded list. It now holds only the compiler's own libraries, its fixtures and its configurations to recorded bytes.
- The same lane recorded the line and column of 33 missing browser names inside browser declarations, which refused any edit that moved a line of one. It now requires that every diagnostic is one of the recorded codes inside a browser declaration of the engine, and that there is at least one. Its other five lanes are unchanged.

The type gate case in `tests/project/project-boundaries.test.mjs` runs the whole gate a second time after giving every emitted declaration of the four packages one more first line and one more last line.

## Type lanes

A type lane is one compiler configuration under `tests/types` and the exact lines the compiler prints for it. A positive lane prints nothing. A negative lane prints the errors a consumer must get. The table is `tests/types/type-lanes.json`.

~~~text
node tools/check-type-lanes.mjs
node tools/check-type-lanes.mjs --record
~~~

The first command compiles every lane and compares. The second rewrites the table from what the compiler prints now. Use it when a public type was meant to change, then read the difference: each changed line is a change a consumer will see. The table records no file identity, so an edit that leaves public types alone never touches it.

The compiler names a module by its location on the machine. The tool replaces the checkout directory with `<repository>` so that one table serves every machine.

The lanes were recorded from the tree in which the earlier byte-bound type replays all passed, and 23 of the 28 lanes those replays owned match their saved diagnostics line for line. The other five had been superseded by later observations inside the helper.

## What became evidence

`tools/lib/evidence-lane.mjs` lists the tools and test files that were written against one exact set of product bytes.

The tools are in `tools/evidence/`, apart from the rest of `tools/`, which decides merges. They moved there on 2026-11-30 with only their relative paths changed. The maintenance tools compare them with bytes recorded before the move, so they read them through `tools/lib/evidence-folder.mjs`, which gives those bytes back exactly. Every tool in the lane was already stale before the move and is still stale after it.

| Kind | Checks |
| --- | --- |
| Source and emission identity | The SpriteSheet, sequence playback, browser PNG, bitmap resource slot, bitmap binding ticket and atlas import boundary tools, and their test files |
| Type replays | Fourteen `*-types` tools bound to recorded source and declaration identities, `tests/repository/strict-successor-boundaries.test.mjs` and `tests/animation/sequence-reset-types.test.mjs` |
| Maintenance history | `tests/publication/incremental-checks-evidence.test.mjs`: the cases that rebuild earlier revisions of tools from recorded bytes |

The maintenance history cases are bound to recorded bytes of tools, not only of product files: they replay `tools/check-types.mjs` and the boundary tools as they once were.

~~~text
node tools/evidence.mjs --list
node tools/evidence.mjs --tools
node tools/evidence.mjs
~~~

The report marks each check `HOLDS` or `STALE`. A stale check was true of the bytes it was written against. It says nothing about the current bytes, in either direction. It is not a failure and it is not a pass.

`node tools/current-identities.mjs` reports the saved evidence files under `examples`, `verification` and `knowledge-base/evidence` that record identities which are no longer current. `--write` writes the identity of every product file to `current-identities.json`, which Git ignores, and prints one digest of the table. That digest names the whole product as built; evidence can record it beside the commit. After a merge to `main`, CI prints the digest and both reports in the run summary.

When the lane was introduced, every tool in it held for the files as they stood. Seventeen maintenance history cases were stale from that moment, because they replay recorded bytes of `tools/check-types.mjs` and the same change removed the type replays from that file.

To renew a piece of evidence, run its tool or procedure against the current files and save the result with the identities it was run under. Renewal is a deliberate act with its own review. It is never a condition of merging a change.

## Tests that moved, and one that changed

A test file whose subject is an evidence tool is evidence too. `tests/project/project-boundaries.test.mjs` held both kinds: the package boundary cases and the seven-pair resource consumer controls stay, and the replays of the strict type tools moved to `tests/repository/strict-successor-boundaries.test.mjs`. Both use `tests/helpers/project-fixture.mjs`. No case was removed or rewritten.

`tests/animation/spritesheet-fault.test.mjs` is a behavior test that recorded three earlier identities of two emitted modules as a precondition. It now reads the pair as built, once, and holds the whole SDK to those bytes while its cases run. Its fault injection still refuses unless the block it replaces is present exactly once.

The shared baseline check ran three positive controls before a push. One of them, the B1 emitted closure, is bound to emitted bytes and is now evidence; two remain.

## What this gives up

The evidence tools checked more than bytes in passing, such as the exact list of modules one feature may load. Where `check-boundaries`, a retained boundary check or a behavior test covers the same rule, it is still enforced at merge. Where only an evidence tool covered it, it is now reported, not enforced.

Recorded hashes also made an unreviewed edit to a product file impossible to miss. Review of the change itself now carries that.

## Rules for contributors

- Do not add a check that compares a product file with a recorded hash to the merge sequence. `tools/verify.mjs` refuses an evidence tool in its list.
- A new check that needs exact bytes belongs in the evidence lane from the start.
- Do not add successor layers to the evidence tools to make them hold again. Renew the evidence or leave it stale.
- Hashes of files that are not product files, such as third-party notices and frozen compiler inputs, are unchanged by this.

## Readability verification on Windows

The November 15, 2026 capture used Windows, Node 26.7.0, pnpm 11.25.0 and TypeScript 7.0.2. The source tree built for the capture matches main `9cdd47e96b223622cb45ab63085984d420a9afcd`. `node tools/current-identities.mjs --write` recorded 2,085 product files. The generated identity table has SHA‑256 `2b84af3b278acd4f32fad5ba05d13546a5d9ac9d77f4974e22886aa096de86b0`.

`node tools/evidence.mjs --tools --json` ran 20 historical replay tools. All 20 returned `holds: false` on the current build. Their first refusal included removed paths, incompatible recorded path spelling and mismatched compiler input or output bytes. The inventory found changed or missing identities in all 67 saved reports containing product identities, with 2,022 changed entries and 337 missing entries. File entries are counted once per report in which they appear. The run did not execute the 11 historical test files and does not count every inline pin in the repository.

The original receipts and their hashes remain historical records. A current claim needs its own execution and source identity. The readability changes were accepted through the actual format, import boundary, public type and behavior checks for each package. Browser runs covered the UI panel, both World3D renderers and the two Web Hosts on Windows, and the Web Hosts on Fold7. The [readability tracking issue](https://github.com/cnedwin/Egret_rebuild/issues/289) covers the overall plan. The hardware runs check the reported scenes and cleanup paths. They provide no new formal performance acceptance.

The protected `M0 / merge-ready` check retains its existing Windows and cross-platform routes. `Source layout` and advisory lint run as separate checks. The existing input pins for the compiler, third-party files and active source policies remain in force.
