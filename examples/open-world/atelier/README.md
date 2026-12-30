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

1. Choose a portrait or enter a seed and press **下一位** for the next member of the cast. Adjust **五官与轮廓** for facial features or **身材与比例** for body proportions. Use **保存配方** and **读取** to save and reload the selected appearance.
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
const save = new Map([[key, writeIdentity(edited)]]);
const recipe = readIdentity(save.get(key));
```

The seed and nonnegative index identify a cast member independently of generation order. An integer seed and a text seed are distinct. Keep this game key separate from portrait `id` (0–3). Store the edited recipe and pin the generator version in the game. Recipe version 1 omits defaults. The reader accepts a version 0 face-only recipe and rejects unknown fields, unsupported versions and out-of-range values. Recipes are immutable. Save equipment, action and story state separately.

| Section | Fields and ranges |
| --- | --- |
| Face | `width`, `jaw`, `cheek`, `eyes`, `spacing`, `nose`, `mouth` from −1 to 1. Zero preserves the chosen base. |
| Height | `shape.height` in metres, 1.48–2.08, excluding hair, shoes and ornaments |
| Body multipliers | `shoulders` 0.82–1.22, `chest` 0.80–1.28, `waist` 0.76–1.30, `hips` 0.82–1.22, `legs` 0.90–1.10, `build` 0.80–1.25 |

## Keep an authored build

For a named role, choose one of the four adult studies before generating details. In `identity.mjs`, use `castFromStudy(seed, index, 3, { height: 1.84 })` to keep study 3's head, shoulders, chest, waist and hips together. Only the face controls vary with the seed and index. Set any explicit body edits in the last argument. Keep the result for all distances, outfits and workers. Replacing just the id on an unrestricted `castIdentity` result retains the old random measurements.

Save the resolved recipe with `writeIdentity` and keep the game key separate. Loaded saves and the two-argument `castIdentity` are unchanged. Check the silhouette without the brocade coat and ornaments first, then with the final clothing in a deep bow. A costume can change how the same body reads.

## Choose texture dimensions

Add `?pot` to the offline player or use `?gl2&pot` for WebGL2. The built-in sample loader accepts independent options.

```js
const loader = createActorLoader(W, { worker, powerOfTwo: true, prepareBody: true })
```

Both flags default to false. The first chooses each sampling grid before generating pixels. The second moves body preparation to the supplied worker. The distant stand-in uses neither. Original dimensions, recipes and image bytes remain the default. Values below are square edge lengths in pixels.

| Map | play default | play optional | hero default | hero optional |
| --- | ---: | ---: | ---: | ---: |
| Thickness / face shadow | 48 / 72 | 64 / 64 | 128 / 192 | 128 / 256 |
| Metallic and roughness / weave | 192 | 128 | 512 | 512 |
| Threads / strands | 288 / 192 | 256 / 256 | 768 / 512 | 512 / 512 |
| Sparkle / eye | 96 / 192 | 128 / 256 | 256 / 512 | 256 / 512 |
| Pigment / outer coat | 384 / 768 | 512 / 512 | 1024 / 768 | 1024 / 1024 |

Custom workers should forward both flags to `preparePortrait(recipe, quality, { powerOfTwo, prepareBody })`. If you also weave the coat in advance, pass the same atlas edge to `weave(palette, size)` and `tailor(W, source, fullness, size)`. Both use the same rounded boundaries. `tailor` insets the UVs by two pixels on each side. A missing or mismatched requested texture profile fails the load and keeps the visible actor. Normal mip generation already works at the original dimensions. This option does not stream textures. Check close-up detail and memory on target devices, especially the larger hero coat.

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
- When the game can prefetch, use `createActorLoader(W, { worker, prepareBody: true })` to build the body mesh, indices, joints and skin weights in the sample worker. In a custom worker, use `const job = preparePortrait(recipe, quality, { prepareBody: true })` and transfer all buffers once with `self.postMessage({ job }, buffers(job))`. Do not reuse the detached buffers. Cancellation and replacement stop the previous worker. The option defaults to off. Without a worker or when receiving an older job, the scene thread still builds the body.
- The body adds about 2 MiB to the transfer. The scene thread still binds the skeleton, creates render resources and handles outfit changes. Brocade generation remains separate. Measure main-thread stalls and request-to-visible time separately. The latter may increase.
- `load` resolves to true when the request takes effect and false when superseded or cancelled. Preparation errors reject the active request. On a detail change, reapply the game transform, motion and equipment to the new object. No distance policy runs automatically.
- On a detailed actor, await `a.outfit(true)` to equip the coat and `a.outfit(false)` to remove it. This keeps the skeleton. Use `a.ornaments(false)` to hide accessories and `a.head.style(0.35)` to adjust stylization. `a.actions.set` accepts `idle`, `walk`, `run`, `bow`, `slash`, `work` or `spear`. The game moves the actor using its own motor and `a.actions.speed`. The spear uses a second-hand IK target. `handGap` measures wrist-to-target distance in world units while equipped.
- [speech.mjs](speech.mjs) accepts one JSON face track from `node tools/lip-sync.mjs line.json --face actor --out mouth.json`. Sample at absolute cutscene seconds, including any track offset. Speech overrides the jaw, rounding and smile channels. Set `a.options.speech = null` to restore the expression. The 2.4-second sample contains timed mouth movement only. The game supplies narration audio and its clock.

The coat uses bones and the hair uses secondary motion. Inspect contact and clipping in each outfit and action. Symmetric mouth controls approximate lip roll and asymmetric stretch. Measure package size, first detailed frame, swap cost and resident memory separately on target hardware.

First-party example and documentation developed with AI assistance under Apache-2.0.
