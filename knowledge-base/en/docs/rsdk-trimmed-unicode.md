# Unicode regex preparation for trimmed Android V8

English | [简体中文](../../Cns/docs/rsdk-trimmed-unicode.md)

The Android trimmed V8 profile intentionally omits ICU. On a Galaxy Z Fold7, the original Nezha market and Peach inspector QA bundles both failed before the first game frame: the Han word-break regex literal containing `\p{Script=Han}` was rejected with “Invalid property name in character class”. Neither failure establishes UI behavior. The fix belongs in the application build, not in the game source, the rendering runtime or an enlarged V8 binary.

## Build contract

The ordinary Android exporter examines the bundled `game.js` when the selected V8 profile is trimmed. It uses Acorn to find actual Unicode regex literals and regexpu-core to lower their property escapes to explicit compatible ranges. It preserves matching behavior under the pinned Unicode data tables, including astral code points, negated properties and supported Unicode sets. The generated literal's textual `.source` naturally changes, and a lowered Unicode-set literal may change its observable `.flags` from `v` to `u`; the original authored source does not. Other Unicode table versions and property differences are not inferred. A plain backslash escape, string, comment, non-Unicode regex or dynamic `RegExp` constructor is not rewritten.

Both input and prepared scripts are bounded to 16 MiB of UTF-8 before parsing and after preparation. No runtime dependency, ICU data upload, global regex polyfill or APK code module is added. The standard V8 and WebView paths are not modified by this build step. Separately authored classic scripts and runtime-created patterns remain outside this transform; a project that needs the unsupported behavior must migrate those specific sources or explicitly select an appropriate standard host.

## Source and offline delivery

[Acorn](https://github.com/acornjs/acorn) 8.19.0 (MIT) and [regexpu-core](https://github.com/mathiasbynens/regexpu-core) 6.5.3 (MIT) are external, unmodified build tools, pinned in the workspace manifest and PNPM lock. The following exact installed dependency closure is copied to the offline receiver kit, including the original package manifest, license and Unicode data files. The table records the install used by the detached validation; future builds use the exact admitted lock and actual resolved regular files.

| Package | Version | Declared license |
| --- | --- | --- |
| acorn | 8.19.0 | MIT |
| regexpu-core | 6.5.3 | MIT |
| jsesc | 3.1.0 | MIT |
| regenerate | 1.5.0 | MIT |
| regenerate-unicode-properties | 10.3.0 | MIT |
| regjsgen | 0.8.0 | MIT |
| regjsparser | 0.13.4 | BSD-2-Clause |
| unicode-canonical-property-names-ecmascript | 2.0.1 | MIT |
| unicode-match-property-ecmascript | 2.0.0 | MIT |
| unicode-match-property-value-ecmascript | 2.2.1 | MIT |
| unicode-property-aliases-ecmascript | 2.2.0 | MIT |

The [Android build kit](android-migration-build-kit.md) copies each resolved package from its declaring owner's installation. It does not copy PNPM caches, traverse unrelated symbolic filesystem entries or flatten incompatible duplicate package identities. The source-only Android RSDK kit includes the preparation and receiver-kit tools, both guides, and the pinned dependency manifest/lock; the receiver performs its normal dependency installation before preparing a fresh detached offline kit. The offline kit recipient needs no npm installation or network for the exporter.

## Verification

Run the focused tests in the engine workspace, with the pinned dependencies installed. Set EGRET_PLAYER_ESBUILD to the installed esbuild 0.28.2 module directory to execute the actual exporter cases:

```sh
node --test runtime-sdk/project/trimmed-unicode-regex.test.mjs runtime-sdk/android/player/build-kit-dependencies.test.mjs runtime-sdk/android/player/export-project.test.mjs
```

The detached validation also prepared a customer-style kit with the optional legacy and Spine paths, verified its complete hashed inventory, and ran its own exporter and bundled esbuild from the detached directory. Three emitted regex literals contained no remaining property syntax. Execution matched Han, astral Han, mixed letters and negation and rejected ASCII as Han. See the [offline build evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/releases/rsdk-trimmed-unicode-offline-20261130.json).

This is build-tool and detached semantic evidence. The original Nezha and Peach physical failures remain historical evidence. The subsequent signed rebuilt APKs independently passed their first frame and scoped UI routes on physical Fold7: 15 Nezha states and five Peach states, with original source module hashes unchanged and no property regex literals remaining. See the [separate device receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-ui-fold7-20261130.json). No broader Unicode runtime or platform compatibility is inferred.
