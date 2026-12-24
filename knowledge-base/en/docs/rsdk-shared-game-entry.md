# Shared RSDK game entry and capability preflight

English | [简体中文](../../Cns/docs/rsdk-shared-game-entry.md)

[Issue #640](https://github.com/cnedwin/Egret_rebuild/issues/640) introduces an explicit shared game entry in the post-7.0.4 source. It does not change the browser `play` or `play3d` exports, reproduce the DOM in a native VM, or make the released RSDK 1.0.1 source kits retroactively provide this API.

## One definition, explicit hosts

Use the SDK source-kit module `@egret/native-game` from a game project. The packagers resolve it; copy the matching `shared-game.d.ts` alongside the other SDK declarations. Each open owns a new Engine, Scope, resources, clock, input session and cleanup. Reusing a definition never shares a live game object.

```js
import { Sprite } from '@egret/engine';
import { defineSharedGame, openSharedGame } from '@egret/native-game';

export const game = defineSharedGame({
  width: 960, height: 540,
  requires: ['ui', 'input.touch'],
  create({ engine, scope }) {
    const marker = engine.stage.addChild(scope.use(new Sprite()));
    marker.graphics.beginFill(0xffdc70).drawCircle(0, 0, 24).endFill();
    marker.x = 480; marker.y = 270;
    return { input(event) {
      if (event.type === 'down') { marker.x = event.x; marker.y = event.y; }
    } };
  }
});

export const openGame = host => openSharedGame(game, host);
```

The native host calls the portable `openGame` entry. Android's existing install entry calls `installAndroidPortableProject({ width, height, openGame })`; iOS and HarmonyOS consume the manifest's `portableEntry`. The browser adapter explicitly supplies its supported services and presents the shared 2D frame. For a World3D definition, include `world3d` and return a live `world3D()` scene/camera and, when needed, immutable `worldPages()` from the game. Browser presentation uses `world3D: {kind:'browser'}`; native presentation passes `{kind:'native', compose: view => createPortableWorld3D(view, options)}`. The reference browser presenter sets the current camera aspect from the same logical manifest width and height as native encoding before every draw, including camera changes. CSS display size and device pixel density do not alter that projection contract. A browser adapter that draws the frames with a render host of the engine passes `present` to `openSharedGame` and gives that host the frames of `game.present(id)`. A game with `blendSpace: 'srgb'` is then captured for a host with the same `blendSpace`. Do not add 3D to a 2D-only game's bundle implicitly.

The common factory has `update(elapsedMs)`, `input(event)`, `pause()`, `resume()`, and asynchronous `close()` hooks. On a host that measures its surface, `resize(viewport)` is told of each new measure, and the game answers it with `resizeStage({ width, height, scale, safe })`, a service of `create`, for a stage of at most 4,096 units a side. The game owns gameplay state; the adapter owns platform I/O and presentation. Repeating the latest capture ID does not update gameplay again. A closed session refuses new captures, and native recovery handles expire rather than retaining GPU/packet ownership. An aborted open retires its pending scope; a new open creates its own state.

| Service | Ownership and limits |
| --- | --- |
| Assets | Manifest-declared UTF-8, bytes and bounded chunks through the existing resource interface; the game's Scope retires its leases. |
| Input/UI | Host maps contacts into logical stage coordinates and cancels them on pause/close. Game owns its Engine UI. Whole-run text raster (`ui.text`) is not interchangeable with scalar glyph raster (`ui.glyphs`); an explicitly prepared finite raster catalog is not unrestricted font support. |
| Audio/storage | Host supplies actual voice and app-private storage providers. Declare them when used; no implicit replacement of unavailable providers. |
| Network | Explicit, configured host provider; the runtime probes its capability operation before setup, not a remote server. |
| 3D | Scene/model ownership remains in the same Scope. Native composer opt-ins must match the installed renderer profile; a browser renderer is not native protocol evidence. |

The iOS source player now offers the same portable whole-run raster operations through CoreText/JavaScriptCore. Declare `ui.text` only for games using the full run interface; at runtime all five low-level operations must be present (including native image loading and the manifest chunk-reading bridge). The shared project uses its existing text-page leases. CoreText supplies shaped metrics, Unicode graphemes, styled pixels and native font fallback; the game continues to own line breaking. Source export, native Mac checks, simulator and physical iPhone coverage are separate. The UIKit editor now offers the separate host.textEditor capability for native text input. Human IME qualification and the full optional paragraph geometry/font-set provider remain separate. See the [iOS whole-run text guide](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.md#whole-run-text-and-shared-ui-pages).

## Export before packaging

In `project.json`, retain the normal asset list and entry, then add:

```json
{
  "script": "main.mjs",
  "portableEntry": "shared.mjs",
  "nativeCapabilities": { "required": ["ui", "input.touch", "world3d", "world3d.advanced"] }
}
```

Use only capabilities the game and chosen native adapter genuinely require. Keep the definition's requirements and the manifest's requirements aligned; the manifest may additionally require a native wire-format option that a browser adapter does not use. A strict Android build checks that the declared portable entry actually appears in the selected bundle's module graph. iOS/HarmonyOS resolve the portable entry directly.

All three exporters emit `native-capabilities.json` for opted-in manifests. Legacy projects keep their original default behavior and can ask for `--capability-report` without strict admission. The report records the selected source profile, declared requirements, missing capabilities, known browser-only import edges, potentially opaque browser bundles and migration actions. It is **not** a proof that no code touches globals, dynamic/classic scripts or platform-specific APIs, nor a measurement of an installed archive or actual hardware. The runtime rechecks the real bridge and negotiated renderer profile. A known missing requirement or incompatible import in strict mode refuses before the destination is published.

Use the platform build commands in the [Runtime SDK guide](runtime-sdk.md) and [portable project guide](native-portable-project.md). In a full source checkout, `runtime-sdk/examples/roll3d/prepare.mjs <new-project>` prepares the byte-pinned original Play3D rules, while `runtime-sdk/examples/lantern-shadows/prepare-portable.mjs` prepares the licensed game source and catalog; the latter requires its pinned game source and font/notice inputs. `runtime-sdk/examples/shared-game/prepare-browser.mjs --project <prepared-game> --esbuild <0.28.2-module> --out <new-directory>` builds a browser reference presentation from that same portable entry. Its browser-only audio, raster, asset and input adapters are not bundled as native services.

## Evidence

The two representative games preserve original gameplay rather than translating each game into a second set of rules. The exact source and platform results, including refusals and untested physical targets, are in the [verification record](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-shared-game-20261130.json). This is a bounded reference path, not proof that every game in the public showcase can export unchanged. Existing browser games that use DOM, browser-specific graphics or unsupported services need explicit migration; the separate [native-instancing profile (#641)](rsdk-native-instancing.md) documents additional opt-in requirements and its own evidence.
