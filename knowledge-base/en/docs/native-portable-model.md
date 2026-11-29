# Packaging a textured static model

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

The compiler accepts one internal binary buffer, uncompressed geometry, no glTF extensions and embedded noninterlaced RGB/RGBA8 PNGs within the existing content decoder's color profile. JPEG, external images, skins and advanced material rendering have separate support requirements. Both the input and the prepared container must fit in 8 MiB. Raw pixels replace compressed PNG views, so check the output byte count before packaging. The existing 2 MiB textured draw-packet limit applies independently.

Generate the reference project with the following command. Its original 9,409-vertex, 55,296-index gate uses one embedded PNG. The fixture cancels during opening, loads the same model again, draws a transparent HUD and moves the nearer gate on touch. The platform packagers accept the generated project directory.

```sh
node runtime-sdk/examples/portable-model/prepare.mjs <new-project-directory>
node --expose-gc --test runtime-sdk/project/portable-model.test.mjs
```

On a Galaxy Z Fold7 running Android 17, the trimmed V8 Release APK canceled at 131,072 bytes, then loaded all 413,028 bytes in seven chunks. Moving the front panel exposed the rear panel. The 1,099 × 824 game surface matched pixel for pixel after Android recreated its EGL context. Closing released the single texture page and reopening restored the initial view. [Physical device results](https://github.com/cnedwin/Egret_rebuild/blob/main/docs/evidence/portable-streamed-model-fold7.json)
