# Versions and deprecation of the public API

English | [简体中文](../../Cns/docs/version-and-deprecation-policy.md)

From 7.2, every release of the `@egret/*` packages follows the rules below, and a change that removes public API without them is refused before it can merge. A game that builds against one 7.x release keeps building against later 7.x releases. A name goes away only in a major release, after it has shipped deprecated, with its replacement named, for at least one minor release and six months.

## What the public API is

A release publishes five packages to npm under one version: `@egret/contracts`, `@egret/runtime`, `@egret/engine`, `@egret/project` and `@egret/spine`. Their public API is:

- every entry in a package's `exports` map, such as `@egret/engine` or `@egret/engine/web/pointer`;
- every name an entry exports, as its built declarations present it;
- every public or protected member of those names: the properties and methods of a class and its static members, the members of an interface, of an object type, of an enum and of an exported object such as a table of limits. A subclass sees protected members, so they count.

Outside the public API are the package-private `#` imports, files under `dist/` that no entry names, private members (`private` and `#name`), members keyed by a module's own unique symbol (type brands, which no consumer can name), and members that only the language's library declares, such as the methods of `String` on a branded string. The browser bundles `@egret/2d` and `@egret/3d` are built from the engine's entries under the same version and follow the engine.

## Semantic versioning in 7.x

| Release | May contain | Must not contain |
| --- | --- | --- |
| Patch, 7.x.Z | Fixes. A public type changes only as a correction, so that the declaration says what the code already does. | New entries, names or members; deprecations; removals; any other type change |
| Minor, 7.Y.0 | What a patch may contain; new entries, names and members; new optional parameters and options; deprecations | Removals and other breaking changes |
| Major, 8.0.0 | Removals and other breaking changes, each after its deprecation window | A removal whose window has not passed |

A breaking change is one after which consumer code that compiled, or ran as documented, against the previous release no longer does. Examples are removing an entry, a name or a member; making a value type-only; adding a required parameter or option; narrowing what a parameter accepts or widening what a result may be; and changing documented behaviour. The project, resource, bridge and tool formats keep their own versions and compatibility ranges, as the [public API design](public-api-design-and-naming.md) describes under "Compatibility and versions".

A minor release may change a documented behaviour in one case only: when that behaviour can leave a game stuck, with a call that never takes effect or calls that wait for each other for good, and it cannot be corrected while it is kept. The release keeps the earlier behaviour behind an option, and its changelog entry names the change and the option.

## Deprecation

A public name or member is deprecated with a JSDoc `@deprecated` tag on its declaration. The tag starts with the version that first ships the deprecation and names what to use instead, in code:

```ts
/**
 * @deprecated Since 7.2.0. Use `newName` of `@egret/engine/ui` instead.
 */
export function oldName(): void;
```

When nothing replaces it, the tag says so: `@deprecated Since 7.2.0. No replacement: <the reason>.` Tags are source comments and, like all of them, are written in English.

- Deprecations ship in minor releases.
- A deprecated name or member keeps working, and keeps its tests, until it is removed. Its documentation points to the replacement.
- It may be removed once both hold: it has shipped deprecated in at least one minor release, and six months have passed since that release. The removal ships in the next major release.
- `createMouseInput` and `createBitmapButton` of `@egret/engine/web/input` were deprecated before this policy, and their tags name no version. Their window counts from 7.2.0, the first release under this policy.

## Announcing deprecations and removals

A change that deprecates or removes public API lists it in its changelog entry, `changes/<name>.json`, beside `date`, `en` and `zh`:

```json
{
  "date": "2026-12-10",
  "en": { "title": "…", "body": "…" },
  "zh": { "title": "…", "body": "…" },
  "deprecated": [
    {
      "entry": "@egret/engine/ui",
      "name": "OldControl.press",
      "since": "7.2.0",
      "replacement": { "entry": "@egret/engine/ui", "name": "OldControl.activate" }
    }
  ],
  "removed": [{ "entry": "@egret/engine", "name": "oldName", "since": "7.2.0" }]
}
```

- `entry` is the entry consumers import from. `name` is the exported name, or `Name.member`, as the check prints it. One line covers a declaration in every entry that exports it again and every class that inherits it.
- `since` of a deprecation is the version in its tag. `since` of a removal is the version it was deprecated in.
- `replacement` is `null` when nothing replaces the API.
- Both lists are optional. A list that is present holds at least one API, and `node tools/changelog.mjs` checks its shape.

`node tools/changelog.mjs --fold` prints the lists at the end of the entry's section, under the heading Deprecated / Removed in the English changelog and 弃用 / 移除 in the Chinese one:

```text
### Deprecated / Removed

- Deprecated in 7.2.0: `OldControl.press` from `@egret/engine/ui`. Use `OldControl.activate` from `@egret/engine/ui` instead.
- Removed: `oldName` from `@egret/engine`, deprecated in 7.2.0.
```

Searching either changelog for that heading lists every deprecation and removal with its date.

A change that changes the default of a public name, so that code which leaves it out behaves otherwise, lists the name in a third optional list, `changed`, with the version that changes it: `"changed": [{ "entry": "@egret/engine/ui", "name": "UiScreenStackOptions.calls", "since": "7.3.0" }]`. A fold prints it under the heading Changed defaults, 默认值变更 in the Chinese changelog. For a mechanism without a new name, describe the behaviour and list the guide topics below.

## The check

`tools/check-api-compatibility.mjs` compares the public API of the working tree with that of a base commit:

```text
node tools/check-api-compatibility.mjs [--base <commit>]
```

The base is `--base`, else `EGRET_METADATA_BASE`, else the merge base of `HEAD` and `origin/main`. CI sets `EGRET_METADATA_BASE` to the base of the pull request, or to the previous `main` after a merge, and `node tools/check-incremental.mjs` sets it to the base it selected.

When nothing under `packages/` and no `tsconfig.base.json` differs from the base, there is nothing to compare and the check passes at once. Otherwise it writes the base's packages into a temporary directory, builds them with the installed compiler and asks the compiler, through the TypeScript 7 API, for every entry's exports and their public and protected members, in the base and in the built working tree. The working tree is read from its built declarations, so build first. The check refuses:

| Refusal | When |
| --- | --- |
| `not-deprecated` | An entry, a name or a member is gone, and the base marked neither it nor the name it belongs to `@deprecated` |
| `removal-unannounced` | A deprecated name or member is gone, and no waiting changelog entry lists it under `removed` |
| `removal-version` | The `since` of that announcement differs from the version in the base's tag |
| `deprecation-tag` | A new `@deprecated` tag does not start with `Since X.Y.Z`, or names no replacement in code and does not say "No replacement" |
| `deprecation-unannounced` | A new deprecation is not listed under `deprecated` in a waiting changelog entry |
| `deprecation-version` | The `since` of that announcement differs from the version in the tag |

The API compatibility check accepts additions. The same command also runs the guide check below. Because the base is the change's own base, a name cannot be deprecated and removed in one change.

The check runs in `tools/verify.mjs`, and so in `node tools/prepush.mjs` and in the Windows merge job of CI; in the pre-push hook's `tools/check-push.mjs`, after it builds; and in `tools/check-incremental.mjs` after the build of every route that compiles. A change to documentation only does not run it.

The ordinary name check records nothing and compares no bytes, so it is not part of the [evidence lane](evidence-lane.md). Rewriting a declaration without changing its names and members passes the name comparison.

### Restoring a published table

Adding even an optional key to a closed table changes `keyof` and can break an exhaustive mapping or turn a numeric lookup into `number | undefined`. Put new capabilities on a separate API. The deprecation period and announcement rules apply to **every published key**, including a key present only in an older version.

A correction may withdraw optional development keys from a read-only numeric table only when it restores the public type of **every** published version. It takes two changes.

1. Independently review the entry, tables, numeric types, keys to withdraw, release commits and npm integrity records. Merge the review in `tools/api-table-review.json` with state `pending` first. Include the complete registry history, including prereleases and any empty staging placeholder. A change cannot supply its own approval.
2. Restore the declarations, keep the runtime behaviour and test old and new consumers. Change only the review's state to `applied`. The check reads the review from the comparison base. It requires the exact set of public optional value members, with no deprecated keys in that set, unrelated removals or changes to the verifier. The comparison still reports every removal. The same review cannot be used again.

Only this second step needs a full checkout with release tags and public npm access. The verifier checks all stable tags and registry prerelease tags, looks for missing or additional versions and verifies archive integrity. It reads the packed public declarations without installing or running them. The installed TypeScript compiler checks each released table and the proposed one, including literal values, optionality and read-only fields. Missing history, an unavailable registry or a mismatch blocks the correction. Fetch the full history or restore access and rerun the same check. No exception applies to an unverified key.

### What the ordinary name check does not check

- Types and signatures. A changed parameter or result type can break consumers without removing a name. Review covers it, and the type lanes hold the consumer types of fourteen features exactly.
- Behaviour, which the behaviour tests hold.
- Timing: whether a removal's window has passed, and whether the release that carries a change has the right number. The release review covers it.

## Names an agent can learn

After building, run `node tools/check-agent-names.mjs`. The push and merge checks use the same API comparison as the compatibility check. A PR distribution rehearsal compares against the target branch commit, the first parent of GitHub’s test merge. To reproduce a comparison locally, pass `--base <commit>`.

1. Explain each added entry, exported name, new member of an existing export and changed default in **new text in a topic card**. Spell a member as `Name.member`. For example, `scope.forget(value)` covers `Scope.forget`. A new export covers its own members. Mention the full import path of a new entry. Triggers and evidence alone do not count.
2. Write or revise a line in **`llms.txt`** with a short description and a direct Markdown link to the topic that explains the change. For example, use `guide/cards/assets/ktx2-pictures.txt` as the link target for loading KTX2 pictures. One route can cover several related names. Keep the index short.
3. For a mechanism without a new public name, list its topic ids in the change entry, for example `"guide": ["ktx2-pictures", "ktx2-loaders"]`. Each listed topic needs both updates. Use `changed` for changed defaults. The check compares pending entries and folded notes together, so folding alone creates no new obligation.
4. Changes to package implementation files also trigger the check when the declaration names stay the same. For internal work with no effect on game code, give the files and a reviewable reason in the change entry, for example `"guide": {"files": ["packages/runtime/src/Texture.ts"], "internal": "Reuse a private buffer. 复用私有缓冲区。"}`. Both public changelogs print the reason as written. Include both languages and omit private details. This covers only those files. It cannot excuse a new API or a changed default. The existing `guide/api-name-waivers.json` accepts individual names with a one-line reason. A waiver for a name already mentioned is refused.

Before tagging, run `node tools/check-agent-names.mjs --release vX.Y.Z` with the actual version. The comparison uses the highest lower stable engine tag reachable from the checkout. With public changes, update the version in `llms.txt` and the `changes` card for that major and minor. Include the exact version in its triggers and new body text, and direct readers to the relevant topic ids. For example, searching for `7.3.2` finds `changed-in-7-3`. The tag workflow runs the same check before packing. Review checks that every mechanism is declared, the topics match the behaviour and the examples work.

## Release review

Before a version is tagged, read the Deprecated / Removed parts folded since the previous release:

- a patch release carries none;
- a minor release carries deprecations and no removals;
- a major release carries removals, each of a name or member that shipped deprecated in a minor release at least six months earlier.
