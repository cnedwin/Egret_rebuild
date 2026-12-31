# Character atelier

English | [简体中文](README.zh-CN.md)

Build a playable adult character from code. The sample combines a procedural body, a portrait with a continuous jaw and neck, clothing and props. It uses [public World3D APIs](../../../knowledge-base/en/docs/world3d-assembly.md). All atelier imports below are relative to this sample directory. The helpers belong to the example and do not add an npm entry.

## Run the offline player

From a prepared Egret checkout, run these commands at the repository root. Replace `./node_modules/esbuild` with an existing esbuild package directory on your machine and choose an unused output file.

```sh
node tools/build.mjs
node examples/open-world/atelier/pack.mjs ./node_modules/esbuild ./atelier.html
```

Open the generated HTML in a browser with graphics acceleration. The player tries WebGPU and falls back to WebGL2. Append `?gl2` to request WebGL2. [index.html](index.html) is the template. [pack.mjs](pack.mjs) bundles [app.mjs](app.mjs) and embeds [worker.mjs](worker.mjs) as a classic worker. The page creates a Blob URL for it. A host with a restrictive worker policy can supply its own worker factory or omit the factory and run preparation on the calling thread.

1. Choose a study and adjust **五官选配与微调**. Lock a feature, enter a seed and press **同系生成** to vary the rest. Hold **按住看改前** to compare, or use **撤销** and **重做**. Check **保存配方** and **读取** after changing the body proportions.
2. Switch between body, bust and face views. Drag to rotate and scroll to zoom. Pause and step through a pose. Check both three-quarter views, with and without ornaments, in soft light and backlight.
3. Try walking, running, bowing, swinging a sword or hammer and holding a spear. Switch the brocade coat while walking. For speech, choose the sample line or import a mouth track.

## Save an appearance

```js
import { castIdentity, castKey, makeIdentity, readIdentity, writeIdentity } from './identity.mjs';

const key = castKey('柳岸', 42);
const original = castIdentity('柳岸', 42);
const edited = makeIdentity({
  ...original,
  face: { ...original.face, jaw: -0.18 },
  shape: { ...original.shape, height: 1.74 }
});
const save = new Map([[key, writeIdentity(edited, { pinRevision: true })]]);
const recipe = readIdentity(save.get(key));
```

The seed and nonnegative index identify a cast member independently of generation order. An integer seed and a text seed are distinct. Keep this game key separate from portrait `id` (0–3). Save the edited recipe separately from equipment, action and story state. `writeIdentity` omits defaults and keeps version 1 for legacy edits. A nonzero new face control, a nonzero `shape.lumbar` or `pinRevision: true` writes version 2 with `revision: "atelier-2"`. Use `readIdentity` for all saves, including version 0 face-only imports. It validates the revision, fields and ranges, then returns an immutable in-memory recipe. Pin again when resaving a legacy-compatible recipe.

| Section | Fields and ranges |
| --- | --- |
| Face | All keys in `faceControls` range from −1 to 1. Zero preserves the study. |
| Lower back | `shape.lumbar` from −1 to 1, omitted at zero |
| Height | `shape.height` in metres, 1.48–2.08, excluding hair, shoes and ornaments |
| Body multipliers | `shoulders` 0.82–1.22, `chest` 0.80–1.28, `waist` 0.76–1.30, `hips` 0.82–1.22, `legs` 0.90–1.10, `build` 0.80–1.25 |

## Keep an authored build

For a named role, choose one of the four adult studies before generating details. In `identity.mjs`, use `castFromStudy(seed, index, 3, { height: 1.84 })` to keep study 3's head, shoulders, chest, waist and hips together. Only the face controls vary with the seed and index. Set any explicit body edits in the last argument. Keep the result for all distances, outfits and workers. Replacing just the id on an unrestricted `castIdentity` result retains the old random measurements.

For a family of related characters, [profile.mjs](profile.mjs) provides `choose(seed, index, 3, "male").recipe`. It varies proportions within the study limits. Match `female` to 0–1 and `male` to 2–3. [features.mjs](features.mjs) offers `withFeature(recipe, "jaw", 2)` for one preset. Choose index 0 to reset only that group. The five keys are `nose`, `lips`, `brows`, `ears` and `jaw`.

Use [history.mjs](history.mjs) to apply `retainParts(current, generated, new Set(["jaw"]))` after generation. This keeps even the preset’s hidden controls. `createRecipeHistory(initial, present)` records up to 50 undo steps for accepted edits. Locks, camera, quality and clothes stay outside the saved appearance and history.

## Choose texture dimensions

Add `?pot` to the offline player or use `?gl2&pot` for WebGL2. The built-in sample loader accepts independent options.

```js
const worker = () => new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
const loader = createActorLoader(W, { worker, powerOfTwo: true, prepareBody: true, prepareOutfit: true });
```

All three options default to false and skip the `far` stand-in. `powerOfTwo` selects each sampling grid before generating pixels. `prepareBody` sends body mesh generation to the supplied worker. `prepareOutfit` generates the brocade atlas during portrait preparation, even if the coat is never worn. Enabling both options with a worker also transfers the sewn garment in bind pose. This uses additional memory. Without a worker, the calling thread generates the atlas. Equipping still requires `outfit(true)`. The table gives square edges in pixels.

| Map | play default | play optional | hero default | hero optional |
| --- | ---: | ---: | ---: | ---: |
| Thickness / face shadow | 48 / 72 | 64 / 64 | 128 / 192 | 128 / 256 |
| Metallic and roughness / weave | 192 | 128 | 512 | 512 |
| Threads / strands | 288 / 192 | 256 / 256 | 768 / 512 | 512 / 512 |
| Sparkle / eye | 96 / 192 | 128 / 256 | 256 / 512 | 256 / 512 |
| Pigment / outer coat | 384 / 768 | 512 / 512 | 1024 / 768 | 1024 / 1024 |
| Skin normal | None | None | 1024 | 1024 |
| Cloth tile | 128 | 128 | 256 | 256 |

This factory creates a fresh module worker for each request. The offline page embeds a worker script and opts into body preparation when workers are available. It weaves on demand. If a custom worker returns a body and atlas without `garment`, equipping still sews on the scene thread.

Custom workers should call `preparePortrait(recipe, quality, { powerOfTwo, prepareBody, prepareOutfit })` and transfer the result once with `self.postMessage({ job, atelierRevision }, buffers(job))`. Import the worker’s own `atelierRevision` from [identity.mjs](identity.mjs). With `strictWorker: true`, a missing or incompatible revision or a missing requested body or atlas rejects the reply. The single loader defaults to compatibility mode. Original dimensions already support mipmaps. Check memory on target devices, especially for the larger hero atlas.

## Check body shape and movement

Use `studyIdentity(0)` through `studyIdentity(3)` for the four adult studies. Calling `makeIdentity({ id })` uses the character's default height and unit body multipliers. The female studies measure 7.5–7.75 heads and the male studies 7.75–8 heads. Measure from the crown to the chin, excluding buns and ornaments. The skull, eyes, ears, expression targets and hair scale uniformly. The lower neck joins the collar. The scale factor stays between 0.95 and 1.09 so extreme height settings can fall outside the study range.

1. Keep the front, three-quarter, side and rear camera positions fixed. Disable brocade and accessories to inspect shoulders, sleeves, waist and wrists. Restore the outfit and check shoulder lines, sash and hair ornaments for jumps.
2. Bow, run and hold a spear. Pause and step to inspect elbows, knees, skirt panels and grips. Shoulder and leg weights follow whole rings. The two sides of the front slit follow their respective legs independently.
3. Run `node --test "tests/world3d/atelier-*.test.mjs"` from the repository root. Checks cover torso sections, anchors while changing clothes, local deformation, grips, expressions, speech, progressive loading and disposal. Inspect extreme combinations, game cameras and garment contact separately.

## Use the actor in a scene

Call `tick` once per frame before rendering, including while `ready` is pending. Both arguments use seconds. Observe the promise immediately for errors and call `dispose` on exit. [studio.mjs](studio.mjs) shows a smaller list of named imports and a camera setup.

```js
import * as W from '@egret/engine/world3d';
import { createActorLoader } from './actor.mjs';
import { createSpeech, sampleLine } from './speech.mjs';

export function spawn(scene, recipe, worker) {
  const loader = createActorLoader(W, { worker });
  const speak = createSpeech(sampleLine);
  const ready = loader.load(recipe, 'hero');
  let attached;
  return {
    ready,
    tick(dt, seconds) {
      const a = loader.current;
      if (!a) return;
      if (a !== attached) {
        scene.addChild(a.object);
        attached = a;
        a.actions?.set('spear');
      }
      if (a.options) a.options.speech = speak(seconds);
      a.update(dt);
    },
    dispose() {
      loader.dispose();
      attached = undefined;
    }
  };
}
```

- [stream.mjs](stream.mjs) shows a 64-bone `far` stand-in on the first load. It has its own simple head and gait. Subsequent detailed loads keep the visible actor while [prepare.mjs](prepare.mjs) generates head geometry, five facial morphs and image data. Each worker request transfers its buffers, then terminates. The scene thread builds the rig and creates render resources. `hero` and `play` share 160 body bones. The play quality also samples a coarser surface grid. `play` lowers portrait texture resolution.
- `load` resolves to true on success and false on cancellation or replacement. A failed active load rejects. Switching quality replaces the actor. Restore its transform, action and equipment. Body preparation adds about 2 MiB of transfer. Measure request-to-visible time separately from scene-thread work.

## Fit clothes, grip a prop and follow the ground

On a detailed actor, `await a.outfit(true)` fits the brocade and robe together on the existing skeleton. Check the boolean before proceeding. `a.ornaments(false)` shows the simpler brocade without accessories. `await a.outfit(false)` removes both pieces. `a.head.style(0.35)` adjusts stylization.

Use `a.actions.set(name)` to blend between the 19 poses and movements in [app.mjs](app.mjs), including `guard`, `crawl` and `climb`. The game controls travel and collision. Use `a.actions.speed` for gait speed. Only `idle`, `walk` and `run` sample the ground. Supply actor-local height offsets in metres at local X/Z, within ±0.18. Nullish samples mean zero. Clear with `a.actions.setGround(null)`.

```js
a.actions.setGround((x, z, side) => side === 'L' ? 0.06 : -0.04);
a.actions.set('walk');
const mount = a.actions.hold(model, {
  position: [0, 1.12, 0.27],
  primary: { position: [-0.13, 0, 0], rotation: [-1.1, 0.23, -0.29] },
  secondary: { position: [0.13, 0, 0], rotation: [-1.02, -0.19, 0.25], radius: 0.02 }
});
```

Pass a detached model. Top-level `position` places the mount in actor space and lets both wrists follow it. Without it the primary hand drives the prop. Grip positions are in the mount frame, with the right hand primary by default. After updating, inspect `a.actions.handGap` for the largest IK miss. `a.actions.hold(null)` detaches the borrowed model. The caller owns its resources.

## Blend expression and speech

[Speech](speech.mjs) accepts one face track from `node tools/lip-sync.mjs line.json --face actor --out mouth.json`. Sample absolute cutscene seconds including the track offset. Set `a.options.expression = { smile: 0.8, blink: 0 }` and `a.options.gaze = [1, -0.2]` before updating. `speechWeight` on the same options object blends articulation from 0 to 1 (default 1). Speech shapes the jaw and rounding while retaining part of the smile. Set `a.options.speech = null` to stop. The 2.4-second sample is silent. Supply audio and its clock separately.

## Schedule several actors

```js
import { createActorRoster } from './roster.mjs';

const roster = createActorRoster(W, {
  worker, prepareBody: true, prepareOutfit: true,
  maxActive: 2, perFrame: 1, splitAssembly: true,
  async stage(key, next, cancelled) {
    if (next.quality !== 'far' && !cancelled()) return next.outfit(true);
  },
  commit(key, next, previous) {
    scene.addChild(next.object);
  }
});
roster.set(key, recipe, { quality: 'auto', distance: 12 });
roster.view(key, { distance: 3, focus: true, visible: true });
roster.update(dt);
```

Call `update(dt)` once per frame, including while work is pending. [The roster](roster.mjs) defaults to `play` and strict worker replies. In `auto`, approach within 16 m for `play` and 4 m for `hero`. Retreat to 5 m to leave `hero` and 20 m for `far`. Supply visibility and distance yourself. Visibility, focus and proximity determine priority. Visible focused or hero actors normally update every frame, play every two frames and far every four.

`maxActive` limits active requests. `perFrame` counts operations such as assembly and publication, without a time guarantee. Fit equipment in asynchronous `stage` and check cancellation after waits. Restore live game state in synchronous `commit` before the old actor retires. Inspect `roster.error(key)`, call `roster.retry(key)` after fixing a failure, and release with `roster.remove(key)` or `roster.dispose()`.

Opt into `splitAssembly` to spread the rig, face, hair, trim, then base outfit and actions across separate grants. The detailed actor’s `stage` also takes a grant. The old actor stays live until publication. Cancellation releases unfinished resources. This increases lead time and cannot cap a single upload or driver compilation. Request the next detail level ahead of a conversation. The option defaults to false.

A single `createActorLoader` also accepts `splitAssembly: true`. Call `loader.advance()` once per frame while continuing to update the current actor. It returns true for one granted step or false when idle. Grants do not accumulate. With a custom `createActorStream`, forward the schedule using `assemble: (job, schedule) => assembleActor(W, job, { schedule })`. Start the frame loop before awaiting `load`. A roster uses its own `update(dt)` loop and needs no separate `advance`.

For a first close-up, use an isolated staging scene with the target lights, shadows and materials. In `stage`, await `renderer.preparePipelines(scene, camera)` when available, then detach the actor before publication. Recheck cancellation after each wait. Compilation does not cover every first draw or resource upload. Give custom workers a timeout and cancel stalled requests by removing the key.

To spread texture uploads, import `prepareActorTextures` from `roster.mjs` and return `prepareActorTextures(W, renderer, next, cancelled, grant)` from the roster’s `stage(key, next, cancelled, grant)`. Enable `splitAssembly`. Each grant prepares up to three atelier textures by default. The sixth argument sets the batch size. This adds one draw per map to a private 8 × 8 target on the same renderer, plus any mip generation. The real geometry, lighting and material variants still need preparation. The helper releases its own material and target. The actor owns the maps.

The desktop player waits for asynchronous pipelines in `--fixed-step` mode for reproducible simulation. Keep both fixed-step and real-time measurements. Record request-to-visible latency separately from frame intervals.

The coat uses bones and the hair uses secondary motion. Inspect contact and clipping in each outfit and action. Symmetric mouth controls approximate lip roll and asymmetric stretch. Measure package size, first detailed frame, swap cost and resident memory separately on target hardware.

## Choose faces, warm clothes and follow the ground

Pass `{ faceVersion: 2 }` to `castIdentity(seed, index, options)` or `castFromStudy(seed, index, id, shape, options)`. The study selects one of six coordinated sets of nose, lip, brow, ear and jaw presets and varies features and cheek height. Body generation stays independent. Version 1 remains the default. Try a new draw with `?faces=2`. Save the resolved numbers and restore that recipe directly. Preserve the authored `materialUse` for skin, hair, eyes and silk when recoloring a descriptor. Earlier jobs without tags retain the palette fallback.

```js
import { createPortraitPool } from './stream.mjs';
import { createActorRoster, prepareActorTextures } from './roster.mjs';

const pool = createPortraitPool({ worker, maxWorkers: 1, maxQueued: 32, cacheBytes: 64 * 1024 * 1024 });
const roster = createActorRoster(W, {
  worker: pool.worker, prepareBody: true, prepareOutfit: true, splitAssembly: true,
  async stage(key, next, cancelled, grant) {
    if (next.quality === 'far') return true;
    if (!(await next.outfit(true)) || cancelled()) return false;
    if (!(await prepareActorTextures(W, renderer, next, cancelled, grant, 3, 'visible'))) return false;
    if (cancelled()) return false;
    if (!renderer.preparePipelines) return true;
    const preview = makePreviewScene(key);
    preview.addChild(next.object);
    try {
      await renderer.preparePipelines(preview, camera);
      return !cancelled();
    } finally {
      next.object.removeFromParent();
      W.disposeSubtree3D(preview);
    }
  },
  commit(key, next) { scene.addChild(next.object); }
});
```

Supply a factory that starts a fresh matching `worker.mjs` each time. Try `?pool` in the atelier. The pool defaults to one worker and zero cache bytes. Cache hits copy independent buffers from prepared CPU data. Budget temporary copies, objects and GPU storage separately from the cached buffer bytes. Inspect hits, evictions and bytes in `pool.stats`. Call `roster.update(dt)` each frame and dispose the roster before the pool.

Supply `makePreviewScene(key)` from the game. Return a separate, disposable scene per request with matching lights, shadows and environment. Keep shared resources outside its ownership. After staging the maps, wait for the full actor material pipelines during loading or while the previous actor is visible. Measure preparation time separately from the intervals after first display.

Dress before warming. The default selects visible clothes. Use `'atelierRobe'`, `'overcoat'` or `'both'` for specific layers you already assembled. Await grants in sequence. Discard a cancelled stage or a stage whose selected maps changed mid-upload.

For an upright, uniformly scaled detailed actor, import `createActorLocomotion` from `locomotion.mjs`. Move the root to the foot plane and let `driver = createActorLocomotion(W, actor, { sample, toe: true })` own the update. Call `driver.update(dt, { speed, grounded, verticalSpeed })` once per frame with actual forward speed relative to the support in metres per second. Return world `{ height, normal }` or `null` from `sample(x, z, side)`. The up-facing normal is optional. Each foot gets a separate sample and an optional toe probe. Airborne steps skip sampling. Keep local corrections within 18 cm and slopes within 60 degrees. Handle collisions, strafing and reverse motion separately. Call `driver.restore()` before handing control back. Run the [400-step study](locomotion-study.mjs) for ledges, a slope and a tap before landing.

First-party example and documentation developed with AI assistance under Apache-2.0.
