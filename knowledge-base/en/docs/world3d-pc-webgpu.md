# Running the browser's World3D renderer in the desktop host

English | [简体中文](../../Cns/docs/world3d-pc-webgpu.md)

The [desktop host](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/desktop/README.md) has a World3D renderer of its own. It draws the frames that Play sends it, with at most 56 bones in a model. A scene for large, realistic open worlds can bring the engine's `WebGPURenderer3D` instead: the host then gives its script WebGPU and the parts of a page that the renderer needs. What the browser renderer can draw, the host draws too, and a material, a post pass or a light added to it needs no second version.

This is a prototype and it is off by default. A scene that does not ask for it runs as before.

## Write, pack and run a scene

A scene is a module that exports `start(canvas)`. What it returns may have a `dispose()`.

```js
import { createBoxGeometry3D, createDirectionalLight3D, createHemisphereLight3D, createPerspectiveCamera3D, createStandardMaterial3D, Mesh3D, Scene3D } from '@egret/engine/world3d';
import { createWorld3DApp } from '@egret/engine/webgpu/world3d';

export async function start(canvas) {
  const app = await createWorld3DApp(canvas, { backend: 'webgpu', quality: 'high' });
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 45, near: 0.1, far: 100 });
  camera.setPosition(0, 1.5, 5).lookAt(0, 0, 0);
  const sun = createDirectionalLight3D({ intensity: 3 });
  sun.setPosition(3, 6, 4).lookAt(0, 0, 0);
  const box = new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({ color: 0xc86432 }));
  scene.addChild(sun);
  scene.addChild(createHemisphereLight3D({ intensity: 1 }));
  scene.addChild(box);
  let turn = 0;
  app.show(scene, camera, { onUpdate(delta) { box.setRotation(0.4, (turn += delta), 0); } });
  return app;
}
```

Build the engine and the host first. `--esbuild` names the folder of an installed esbuild 0.28 module.

```text
node runtime-sdk/desktop/webgpu/prepare.mjs --esbuild <esbuild> --entry game.mjs --assets files --title "My game" --id org.example.game --out packed
egret-desktop --scene packed
egret-desktop --scene packed --headless --frames 60 --fixed-step --screenshot frame.png --report frame.json
node runtime-sdk/desktop/package.mjs --scene packed --host egret-desktop --notices <notices> --name Game --out Game
```

`--example examples/open-world/courtyard.mjs` packs a scene of the open world examples in place of `--entry`.

| Setting | Where | Meaning |
| --- | --- | --- |
| `"renderer": "webgpu"` | `desktop-scene.json` | Give the script WebGPU. `webgpu/prepare.mjs` writes it. |
| `--renderer webgpu` | command line | The same for a scene that does not say so. `auto` is the default. |
| `"search"`, `--search "?name=value"` | both | What the scene reads from `location.search`. The command line wins. |
| `--lose-device FRAME` | command line, headless | Take the GPU device away before that frame, to test recovery. |

## What the script has

- **WebGPU**: the calls of the engine's renderer. Buffers, textures (also BC, ETC2 and ASTC 4x4), samplers, render pipelines made at once or asynchronously, render passes, copies, timestamp queries, `mapAsync` for reading, error scopes, `uncapturederror`, `device.lost`.
- **One canvas** the size of the window, with `getContext('webgpu')`. In a headless run it is an offscreen picture.
- **A page**: `requestAnimationFrame`, timers, `performance`, `fetch` for the files of `--assets`, `createImageBitmap` for PNG and JPEG, `URL`, `Blob`, pointer, mouse, wheel and key events, `navigator.getGamepads()`, `matchMedia`, `localStorage` in the save folder of the game.

A call that is missing throws `NotSupportedError` and names itself. Nothing is skipped silently. A lost device settles its open promises, and `WebGPURenderer3D.restoreDevice()` draws on with a new one.

## Limits

- No compute, storage textures, indirect draws, render bundles, occlusion queries or stencil operations: the engine does not use them yet. `mapAsync` reads and does not write.
- No 2D canvas context, HTML elements, sound, pointer lock, full screen, Workers or text input. Text and menus have to be drawn with World3D.
- Pictures are PNG or JPEG with sides up to 4096. KTX2 files that need a transcoder do not load, because transcoders run in a Worker.
- Only the D3D12, Vulkan and Metal tiers. The GL tier refuses such a scene.
- `play3d` draws with WebGL2, so Play games keep the built-in renderer.
- Modules cannot use `await` outside a function; put it in `start`.
- Timestamp queries are offered only where the GPU counts in nanoseconds.
- The host keeps no compiled pipelines between runs. On Metal the system does. On D3D12 each start may compile again.

## Check it

```text
node --test runtime-sdk/desktop/webgpu/webgpu.test.mjs
node runtime-sdk/desktop/webgpu/verify.mjs --host <egret-desktop> --esbuild <esbuild> --backends metal --out checks
node runtime-sdk/desktop/webgpu/compare.mjs --host <egret-desktop> --scene packed --playwright <playwright> --browser <Edge or Chrome> --time-frames 400 --out compared
```

`verify.mjs` runs without a window. It checks the answers of WebGPU and the page, input, the same picture twice, a lost device, a change of size, and that a long run keeps its number of GPU objects. `compare.mjs` draws the same bundle in the host and in a headless browser. It writes both pictures, their difference eightfold, and timings.

## What was measured

On 2026-12-30, on an Apple M4 Pro with other work on the machine, against headless Edge 159. Each frame timing was taken twice, and the table gives both. Memory was read once.

| | Host | Edge |
| --- | --- | --- |
| Courtyard, 1280 × 720: script time of a frame | 1.4 and 2.0 ms | 0.9 and 0.7 ms |
| of which native WebGPU work | 0.8 and 1.1 ms | in another process |
| 2,000 separate draws: script time | 4.5 and 4.6 ms | 3.6 and 3.2 ms |
| 10,000 separate draws: script time | 15.7 and 16.3 ms | 10.3 and 11.0 ms |
| of which native WebGPU work | 6.4 and 6.3 ms | in another process |
| First frame, shaders never compiled before | 1.05 to 1.13 s | 3.07 to 3.26 s |
| First frame, shaders known to the system | 0.39 s | 0.40 s |
| Memory with the courtyard, GPU included | 569 MB | 733 MB |

The draws of a pass cross from the script to the host in one block of words, so 10,000 draws take 116 native calls. The script itself runs as fast as in Edge; the rest is wgpu checking and encoding the commands, which Edge does in its GPU process.

Of the 921,600 pixels of the courtyard, 54 differ, by at most 5 of 255. With shadows, post chain, fog, people and things switched off, none do. With only the shadows off, the largest difference is 1. The likely cause is that the two sides translate WGSL with different compilers, naga and Tint, which can round differently; this was inferred, not traced to an instruction.

D3D12, Vulkan, a window with a person at it, and a Windows graphics card were not run.
