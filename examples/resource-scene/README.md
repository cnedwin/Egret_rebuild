# Resource scene

English | [简体中文](README.zh-CN.md)

Two pilots share a real PNG animation atlas while keeping independent clothing, playback and resource ownership. The scene combines display transforms, explicit hit areas, mouse selection, text, asynchronous loading and frame presentation through public Egret APIs. The example adds no SDK interface or dependency.

Serve the repository after its normal build and open this directory's `index.html`. The scene is presented by Canvas 2D. Another profile in the address fails visibly. The logical surface is 192×128; ordinary CSS enlargement preserves logical input coordinates.

Select a pilot by clicking its image or using the selector. Change clothing, step time by 0.125 seconds, pause one pilot, change its atlas, clip or rotate it, and remove or re-enter it. The white surround identifies the selected business ID. Removing a selected pilot retains that identity; re-entry creates a fresh display generation. Each atlas change starts only the affected pilot's animation at its first frame.

The diagnostics panel can hold delivery of the next image's verified bytes. Release those bytes or reject delivery with an Error or `undefined`. Clothing already committed remains visible while a newer request is pending, fails, is cancelled or becomes obsolete. Cancelling SDK demand does not promise interruption of native fetch or decoding. The scene admits at most two held deliveries, the existing four PNG source jobs, one external warm lease and 256 activity rows. Closing remains available after activity admission is exhausted.

The pilots acquire distinct leases to the same atlas Texture. Each body borrows its own current atlas lease and has its own sequence playback. Clothing uses a separate Bitmap resource slot: the application owns the initial borrow and the slot owns fresh replacement leases. A successful atlas switch explicitly replaces the full lease and playback before retiring old owners. It leaves the other pilot's live resources intact. These rules follow the existing [replacement contract](../../knowledge-base/en/docs/bitmap-resource-slot-spec.md) and [playback contract](../../knowledge-base/en/docs/sequence-playback-contract.md).

Resource readiness, completed frame presentation and interactive readiness are separate milestones. The frozen example-local `globalThis.egretResourceScene` facade exposes them alongside finite controls, the current genuine scene view, bounded observations and the last complete original RGBA readback. Outfit and atlas operations return their genuine request promises; logical commitment does not stand for a completed presentation. Canvas reads pixels after its synchronous draw.

**Replay saved baseline** requires a quiescent scene. It closes the original Session, provider, fonts and Host, then renders the retained genuine frame and scene on a fresh raw Host in the same browser realm. It closes that Host and leaves the example suspended. **Rebuild scene** creates a further canvas, Host, Engine, provider, fonts, cache and display generation. The closed version-1 business snapshot retains selection, presence, committed clothing, atlas and pause policy; playback phase restarts at zero. This is explicit reconstruction. It provides no device-loss recovery or independent-process save-file format.

The red/green badge and six PNG images have recorded original bytes and provenance. Ahem serves the selected `X X`/`XX` case. The locally served Noto Sans SC normal-400 publisher subset serves only `左侧 已选择` and `右侧 已选择`. Original font and license bytes remain unchanged. Separate direct-Canvas references in `tools/resource-scene/reference/` were prepared without the application or Egret text provider. Their finite acceptance belongs to the exact recorded font, browser and Windows profile. General Chinese typography, fallback, IME, mobile behavior and performance remain open.

The source collector validates the twelve original import-map aliases before serving the original HTML unchanged. It pins the finite application, public SDK source/emission/declaration closure, and fixed assets and references. The scene loads no module on demand, and its dependencies include no GPU Host. Wrong mappings, asset identities and module authority are refused rather than repaired.

Focused CPU and encoding checks cover ownership, cancellation, latest-request behavior, animation and genuine scene composition. Actual browser rendering, fixed-font comparison, negative controls and final delivery are separate obligations. The [integration record](../../knowledge-base/en/docs/resource-scene-integration.md) carries the accepted environment and results. Complete UI, imported or animated 3D characters, full Spine support, target-device performance and production hosts retain their own acceptance requirements.

## Retry a chapter and replace a card

The following two independent modules use the public engine. They are separate from the two-pilot page. Run their controlled tests after a build.

```sh
node --test tests/resources/resource-scene-download.test.mjs tests/resources/resource-scene-panel.test.mjs
```

### A custom chapter archive

For ordinary manifest assets use the engine's manifest loader. [chapter-download.mjs](chapter-download.mjs) demonstrates a browser-only archive that needs byte progress. Register one download per versioned URL from a trusted catalog. Give it the exact size and lowercase SHA-256 of the bytes exposed to JavaScript, up to 8 MiB in this example. Serve the archive as a file without HTTP content coding. Web Crypto needs a secure context such as HTTPS or localhost.

```js
import { createChapterDownload } from './chapter-download.mjs';

const chapter = createChapterDownload(game.engine, catalog.chapter1, { idleMs: 20000 });
const scene = game.engine.createScope();
try {
  const lease = await chapter.acquire(scene);
  if (!scene.signal.aborted) await openChapter(lease.value, scene.signal);
} finally {
  scene.dispose();
}
```

The catalog entry supplies `{ url, byteLength, sha256 }`. The game supplies `openChapter` and checks the signal again before committing any asynchronous decoding. Call `scene.dispose()` on exit, even during download. Multiple readers share one request but hold distinct leases. The last cancellation aborts the request. Call `chapter.dispose()` when retiring the catalog, after retiring readers.

Read `chapter.status` for the latest transfer's `received`, `expected` and `phase`. Only increasing byte counts extend the idle deadline. A full meter still waits for `checking` to become `verified`. Use a live lease for access.

If the scene closes while the reader is still waiting for a lease, `acquire` rejects with `ASSET_ACQUIRE_CANCELLED`. A cache hit can deliver the lease before the async function resumes. If the scene closes in that gap, `scope.use` releases the late lease and `acquire` rejects with `SCOPE_CLOSED`. Neither outcome invalidates another reader's lease.

For `ASSET_LOAD_FAILED`, examine `error.cause.phase`. A retry button can call `acquire` again after `network`, `stalled` or a temporary `http` failure such as 503. Skip retries on a closed scene. Investigate `corrupt` and other failures before retrying. Do not race a second preload or silently serve a different generation. Version the offline manifest and worker cache together with the chapter and shared engine.

### A caption above a late image

[portrait-panel.mjs](portrait-panel.mjs) uses `@egret/engine` and `@egret/engine/display`. Supply a browser game, a live parent sprite and an asset reference from a registered texture provider.

```js
import { createPortraitPanel } from './portrait-panel.mjs';

const panel = game.scope.use(createPortraitPanel(game, parent));
const result = await panel.show(portraitRef, 'Pilot');
if (result.state === 'partial') reportFailures(result.image, result.label);
```

The game supplies `reportFailures`. Inspect each settled result for a rejected operation. The caption can appear before the image and remains readable if the image fails. The image layer is always below the caption. Call `show` for the next selection or a retry, `hide` to clear a reusable card and `dispose` to retire it permanently. An older request returns `obsolete` when it settles. Its late work cannot attach to a newer selection. Disposing the parent retires the panel. Keep independent leases for other cards that still need the same texture.
