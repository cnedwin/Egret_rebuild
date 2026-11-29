# Packaging textured and skinned models

[中文](../../Cns/docs/native-portable-model.md) · [Portable project](native-portable-project.md)

Use one prepared model file for Android GLES3, iOS Metal and HarmonyOS GLES3. The build tool reads a local GLB 2.0 with indexed mesh geometry and embedded base-color PNGs. It decodes the PNGs at build time and writes a new private runtime asset. The original model stays available for editing and browser use.

```sh
node runtime-sdk/project/prepare-portable-glb.mjs --input art/gate.glb --out game/gate.egret-model
```

The receipt contains the input and output SHA-256 digests and the output filename. Put the new file in the game's project directory and declare its relative name in `project.json` under `assets`. The geometry, materials, UVs and prepared pixels travel in one file. The same command runs inside the standalone Android build kit with Node 26.7.0.

```js
import { loadPortableGlb, createPortableWorld3D } from '@egret/native-world3d';

const model = scope.use(await loadPortableGlb(host.assets, 'gate.egret-model', {
  firstPage: 1, signal, onProgress(bytesRead, totalBytes) { /* update loading UI */ }
}));
scene.addChild(model.scene);
// Return these fields from openGame alongside capture(), dimensions and close().
const pages = model.pages;
const world3D = createPortableWorld3D(() => ({ scene, camera }));
```

Reserve consecutive page slots starting at `firstPage` (1–255). Combine the model's fixed pages with the other pages returned by the game. Keep the scoped model alive through rendering and reconstruction. Closing the game releases the scope. A canceled load returns the abort reason, publishes no pages and can be retried. Native streams request at most 64 KiB at a time. The progress callback reports completed input bytes.

The compiler accepts one internal binary buffer, uncompressed geometry, no glTF extensions and embedded noninterlaced RGB/RGBA8 PNGs within the existing content decoder's color profile. JPEG, external images and advanced material rendering have separate support requirements. Both the input and the prepared container must fit in 8 MiB. Raw pixels replace compressed PNG views, so check the output byte count before packaging. The existing 2 MiB textured draw-packet limit applies independently.

## Playing a skeletal animation

Package a skinned GLB with the same command. Add its scene to World3D and select the first imported clip. Advance the mixer once per game update using elapsed seconds. The returned view accepts both rigid and skinned meshes.

```js
import { AnimationMixer3D } from '@egret/engine/world3d';

const mixer = new AnimationMixer3D(model.scene);
const action = mixer.clipAction(model.animations[0]).play();
const world3D = createPortableWorld3D(() => ({ scene, camera }), { skinning: true, residentGeometry: true });
// In the game update: mixer.update(elapsedSeconds).
// On close: action.stop() and release the model's scope.
```

Each skeleton supports up to 56 bones with four joint indices and weights per vertex. The portable profile draws opaque base-color materials with repeat wrapping, linear filtering and mipmaps, basic lighting and a transparent EGR2 HUD. Vertex colors, normal or metallic/roughness maps, emissive colors and extended lighting require a different renderer profile. Each E3D5 packet includes geometry, joint palettes and draw order so it can reconstruct the frame after a surface loss.

With `residentGeometry: true`, the first frame supplies all current meshes. After a successful draw, subsequent frames on that surface reference unchanged meshes by ID. The encoder checks attribute versions when deciding which definitions to send. Moving the camera or posing the skeleton still sends transforms, palettes and draw order. After editing vertices in place, call the attribute’s `touch()` to upload the changed mesh. A missing predecessor requests the complete frame for the same game tick. A new surface republishes its texture pages and starts from a complete frame. Closing releases the mesh buffers and texture pages.

For the two-bone pennant the full packet is 1,416 bytes, with 776 bytes of geometry definitions. Camera-only and pose-only updates each use 644 bytes with zero geometry. Editing the rigid backdrop sends one 308-byte definition in a 952-byte packet. These counts cover frame traffic across the host bridge. Texture publication and frame time are measured separately. [Fold7 full-frame comparison](https://github.com/cnedwin/Egret_rebuild/blob/main/docs/evidence/portable-resident-geometry-fold7.json) · [Desktop GLES and package evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-resident.json)

`node runtime-sdk/examples/portable-skin/prepare.mjs <new-project-directory>` creates a playable two-bone pennant. A tap raises or lowers the pennant using the original GLB clip. A fixed colored background exposes the pixels previously covered by the moving tip. Run `node --test runtime-sdk/project/portable-skin.test.mjs` to compare the poses on the wire.

## Validation of resident geometry

The same 2,468-byte pennant was used at implementation commit `909e97e7`.

| Environment | Observation |
| --- | --- |
| Physical Galaxy Z Fold7, trimmed V8 and GLES3 | The full-frame and resident APKs matched pixel for pixel on all six 1,099 × 824 surfaces, including after background recovery and close/reopen. Each close released its page. [Bridge trace and surface hashes](https://github.com/cnedwin/Egret_rebuild/blob/main/docs/evidence/portable-resident-geometry-fold7.json) |
| iPhone 16 simulator, iOS 26.2, Metal | Two launches matched the complete-frame renderer at every tested step. Camera and pose changes each uploaded zero mesh bytes to Metal. Editing the backdrop uploaded 296 bytes. A rejected delta recovered from the complete 1,416-byte packet at the same tick. Closing released the page with zero outstanding asset reads. [CI and both receipts](https://github.com/cnedwin/Egret_rebuild/actions/runs/46225244254) |
| Windows GPU, shared Harmony GLES3 renderer | Five offscreen images matched their complete-frame controls. A new EGL context refused the old delta and restored the image from a complete frame. Removing the world released its 752 bytes of mesh storage. [GPU evidence](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-resident.json) |
| Device builds | The unsigned arm64 pennant `.xcarchive.zip` download is 362,882 bytes. The public OpenHarmony API 20 build produced a 3,274,361-byte unsigned arm64 Release HAP. Signed installation, device GPU performance and OS lifecycle on a physical iPhone and a commercial HarmonyOS handset remain unverified. |

## Static model reference

Generate the reference project with the following command. Its original 9,409-vertex, 55,296-index gate uses one embedded PNG. The fixture cancels during opening, loads the same model again, draws a transparent HUD and moves the nearer gate on touch. The platform packagers accept the generated project directory.

```sh
node runtime-sdk/examples/portable-model/prepare.mjs <new-project-directory>
node --expose-gc --test runtime-sdk/project/portable-model.test.mjs
```

On a Galaxy Z Fold7 running Android 17, the trimmed V8 Release APK canceled at 131,072 bytes, then loaded all 413,028 bytes in seven chunks. Moving the front panel exposed the rear panel. The 1,099 × 824 game surface matched pixel for pixel after Android recreated its EGL context. Closing released the single texture page and reopening restored the initial view. [Physical device results](https://github.com/cnedwin/Egret_rebuild/blob/main/docs/evidence/portable-streamed-model-fold7.json)
