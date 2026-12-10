# Look up public signatures with egret api

English | [简体中文](../../Cns/docs/egret-api.md)

Run these commands in a built engine checkout. Use [the API reference](api-reference.md) to browse names.

```sh
node tools/egret.mjs api createEngine
node tools/egret.mjs api @egret/engine Engine.dispose --json --detail
node tools/egret.mjs api SharedWebGL2Host.whenReady --module @egret/engine/webgl2
node tools/egret.mjs api @egret/engine/webgpu SharedWebGPUHost.whenReady --json
```

The last two queries return `whenReady(): Promise<void>;`. The declarations describe the call. The query opens no device, triggers no recovery and releases no game resource.

## Check an installed game

```sh
node tools/egret.mjs api @egret/engine Engine.dispose --project "./my game" --version 7.2.0 --json --detail
```

Here `7.2.0` is an example of a required version. The tool reads `node_modules/@egret/engine/package.json` directly under the specified folder. It checks the package name and exact version before opening declarations. Omit `--version` to report the installed version. A mismatch returns exit code 3 with the observed version and no signatures. There is no download, parent search or fallback to the checkout.

The public roots come from `exports` type entries or the package's `types` field. The compiler can follow local declaration imports and package aliases within that engine package. It sees a filtered manifest, package-local `.d.ts` files and the checkout compiler’s own standard declarations for utilities such as `Partial`, `Pick` and `Readonly`. A game cannot replace these libraries with its own packages. The command ignores game scripts, JavaScript entries and project compiler settings. A package link must stay inside this installation’s `node_modules`. Linked declaration paths, traversal and external dependencies are excluded. A symbol whose declaration lives in another package, such as a re-export from `@egret/runtime`, can therefore be unavailable. The query limits engine package reads to 4,096 files and 32 MiB. Standard libraries come from the trusted compiler installation and are outside that package budget.

## Pick an entry and a version

Use the exact, case-sensitive export or `Name.member`. Supply one public entry of `@egret/engine` before the name or with `--module`. You can omit the entry when the export is unique. For example, `SharedDeviceSessionState` needs an explicit entry because both graphics backends export it. Suggestions never select a signature.

Without `--project`, the command reads this checkout’s engine manifest and built declarations, including re-exports. Rebuild with `node tools/build.mjs` after changing sources. A previous build can be stale. The private workspace uses `0.0.0` as a placeholder. Release packaging assigns the published version separately. `--version` requires an exact manifest match and never fetches another release. A vendored game returns exit code 3 without loading the compiler.

## Read the result

`--json` prints one CLI result. On success, read `module`, `name`, `source`, `version`, `typeOnly` and `signatures`. The source is `workspace` or `installed`. Overloads keep declaration order. `typeOnly` refers to the owning export. A type-only re-export stays type-only through aliases and `export type *`. Its constructor cannot be queried as a public value. When present, `declaredAs` names the original declaration, `deprecated` carries the replacement guidance and `publicConstructor` describes explicit constructors. Add `--detail` for declaration files and one-based lines.

Class and interface listings show their own public declarations. Ask for a named member to follow inheritance. The signature uses the receiving type’s arguments and mapped modifiers. In the checkout, `@egret/engine/input PointerInput.capture` takes a `DisplayObject` target and `@egret/engine/webgl2 SharedWebGL2HostOptions.enableEffects` is `readonly enableEffects?: boolean;`. The declaration location still points to the original member. Private, protected, internal and computed members are excluded from these listings. The compiler reads a temporary configuration in memory and closes after each query. No game module or game configuration is run.

If a loaded declaration has a syntax error, the command returns exit code 1 and `EGRET_API_INVALID_DECLARATION` with the relative file, one-based line and column, and TypeScript error code. It returns no signatures. This checks syntax in the loaded graph. It does not run a full semantic build or validate runtime behavior.

| Exit | Next step |
| --- | --- |
| 0 | Use the exact entry and signature returned. |
| 1 | Check `diagnostics` and `suggestions` for spelling, entry or build issues. |
| 2 | Read `node tools/egret.mjs api --help` for the accepted arguments. |
| 3 | Check the package version or run in the engine checkout. |

Run the focused tests with `node --test tests/cli/egret-api.test.mjs`.
