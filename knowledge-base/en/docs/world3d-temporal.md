# Temporal anti-aliasing, and a scene drawn at two thirds

English | [简体中文](../../Cns/docs/world3d-temporal.md)

`renderer.postProcess.temporal` of a [World3D renderer](world3d.md) gathers the frames of a view into one steady picture. Hair, grass, wire and distant railings stop flickering, and the scene may be drawn at 50% to 67% of the output's width and height while the picture keeps the output's size. It works on WebGPU. It is off until it is set, and a renderer without it draws exactly what it drew before.

## Turn it on

```js
import { createTemporalAA3D } from '@egret/engine/webgpu/world3d'; // also in webgl2/world3d

const temporal = createTemporalAA3D({ sharpness: 0.5 });
renderer.postProcess.enabled = true;
renderer.postProcess.temporal = temporal;
renderer.postProcess.renderScale = 0.67;
```

`renderScale` 1 gives the steadiest picture, 0.67 shades 45% of the pixels, and 0.5 shades a quarter. Change it at any time: the frames gathered so far are kept. `temporal.enabled = false` or `postProcess.temporal = undefined` stops it, and it starts anew when it is set again. It takes the place of `msaa` and `fxaa`, which rest while it runs and need not be turned off. `renderer.info.features.temporal` says what became of it, and `renderer.info.internalWidth` the size drawn.

With `preparePipelines` the first frame after a switch needs no new pipeline. Prepare each state with the settings it will have:

```js
await renderer.preparePipelines(scene, camera);
await renderer.preparePipelines(scene, camera, undefined, { ...renderer.postProcess, temporal: undefined, renderScale: 1 });
```

## When the view jumps

```js
camera.setPosition(12, 1.7, -40);
temporal.reset(); // the next frame starts a new picture
```

Call `reset()` at every cut: a new shot, a teleport, a door into another place. Without it the last shot shows through for a few frames. A second camera needs no call, because every pair of camera and output has a history of its own. For the same reason keep one camera object for one view; a camera made anew each frame never gathers anything. After a pause of many frames, a new canvas size or a lost device the picture starts anew by itself.

What is taken away while the camera rests needs no call either. It is gone in the next frame, but for a faint outline about a pixel wide and its shadow, which fade over about a second. In four of the examples, drawn at 67%, a ball that filled 3% to 8% of the picture was taken away: 1% to 5% of the difference it had made was left after one frame, and 0.2% to 1% after eighteen.

Keep the same `TemporalAA3D` instance while a shot continues. Assigning a different instance starts a fresh history for each view, even if both instances have the same `resets` count.

## How sharp

`sharpness`, 0 to 1, is how much the finished picture is sharpened, 0.5 at first. Set it at any time. A still picture at 0.67 comes close to one with 4x multisampling at full size. While the camera moves it is softer, because each frame brings fewer samples than the picture has pixels. When that shows, raise `sharpness`, up to 1. A sharpened pixel stays between the colors around it, so no bright rim appears, and `sharpness` can bring back only part of what is missing. `renderScale` brings back more.

This is the example at 1920 × 1080, beside a reference that takes 16 samples for every pixel. Error, flicker and trail are in steps of brightness from 0 to 255, and less is better. Detail is the share of the reference's fine contrast that is there; 1 is all of it.

| Measured | 4x multisampling | All pixels | 67% | 50% | 67% without `temporal` |
| --- | --- | --- | --- | --- | --- |
| Still: error | 7.8 | 5.2 | 6.5 | 7.5 | 17.9 |
| Still: detail | 0.97 | 0.83 | 0.77 | 0.71 | 0.55 |
| Still: flicker | 0 | 0.25 | 0.23 | 0.26 | 0 |
| Camera moving slowly: error | 7.8 | 9.0 | 12.1 | 14.0 | 17.8 |
| Camera moving slowly: detail | 0.97 | 0.67 | 0.48 | 0.36 | 0.55 |
| Camera moving slowly: flicker | 3.0 | 3.7 | 4.4 | 4.9 | 8.0 |
| Everything moving: error | 7.9 | 10.2 | 12.8 | 14.4 | 18.4 |
| Everything moving: detail | 0.97 | 0.61 | 0.49 | 0.41 | 0.55 |
| Everything moving: flicker | 1.6 | 1.3 | 1.4 | 1.6 | 2.5 |
| Trail behind a running person | 4.5 | 4.8 | 7.3 | 10.0 | 11.9 |

Under a moving camera 67% keeps half of the detail that 4x multisampling keeps, and flickers a little more than half as much as 67% without `temporal`. `sharpness` 0, 0.5, 0.8 and 1 gave a detail of 0.46, 0.48, 0.50 and 0.50 there. The flicker of the still picture comes from blades of grass thinner than a pixel.

## What it knows about movement

To find a pixel's place in the last frame, the scene pass writes how far each surface moved.

| Moved by | Followed |
| --- | --- |
| The camera, a node, an animation of nodes | Yes |
| Bones, any number of morph targets | Yes |
| `InstancedMesh3D`, also with bones, morph targets or a crowd's baked clips | Yes, from the second change of the instances on |
| A vertex hook of `createCustomShader3D` that reads its time from `uniforms` | Yes |
| A vertex hook that reads its time from a texture | Its last numbers are known, the last content of the texture is not |
| Vertices the program itself writes each frame, as those of cloth and ropes | By their node alone |
| Billboards and GPU particles | By the camera alone |
| Glass, smoke and other surfaces that are seen through | By what stands behind them |

A hook gets its last numbers without any change to its source: the renderer runs it a second time with the `uniforms` of the last frame. The material's own maps are read as finely as the output shows them, and half a level more. Textures a hook samples by itself are not; there, `textureSampleBias` with `log2(renderScale) - 0.5` gives the same detail.

## Beside other settings

- While frames are gathered the scene is not multisampled. `info.features.msaa` is `unavailable` if you ask for both.
- Materials with `toneMapped = false` are drawn after the whole chain, so signs and markers are neither gathered nor softened. Where something stands in front of them, that edge has the pixels of the scene.
- Small, fast sparks turn into short smears. `toneMapped = false` on their material keeps them crisp, and shows their color as it is given, without exposure or tone mapping.
- Depth of field blurs each frame before it is gathered, so thin things in front of a blurred distance stay steady.
- A scene without a background keeps its transparency, in a render target and on a canvas made with `alpha: true`.
- A second scene drawn over the first with `autoClear = false`, as a hand with a tool, is gathered with it. Leave its `background` undefined. Its camera may be the same or another. Its picture begins with an empty depth, so thin things in the first scene lose some detail while the camera moves; a tool that is a child of the camera, in one scene, costs none.
- A picture from `createScreenLayer3D` behind the scene stays in place while the camera moves, and is drawn at the size of the scene. One over the scene is not touched.
- Passes of your own run where they ran: `scene` before the frames are gathered, `hdr` and `display` after it. Put a pass that draws by depth or normals, such as fog or lines, in `scene`: those are of this frame alone, and a later stage would show them unsteady.
- `renderer.viewport` works: each view of a split screen gathers its own frames.
- A render target is gathered like the canvas while the chain is on. For a target that is drawn once, set `temporal.enabled = false` around that call, because a single shifted frame has no smooth edges.
- `createWorld3DApp` turns the chain on by itself with `quality: 'auto'`. When frames are slow it lowers the size of the scene and leaves the canvas alone.
- `captureCubeTexture3D` turns the chain off while it runs. Frames of the canvas drawn meanwhile are plain, and the picture then starts anew.
- WebGL2 does not gather frames. The scene is drawn at `renderScale` and enlarged as without `temporal`, `info.features.temporal` is `unavailable`, and multisampling and `fxaa` work there. Native players show each frame by itself and report `temporal-as-single-frames` once.

## Cost and scope

At 2560 × 1440 the two passes take 1.0 ms together over a still picture and 1.2 ms when everything moves; at 1920 × 1080 they take 0.6 and 0.7 ms. The size of the scene hardly changes that, since both work on the pixels of the output. What a smaller scene saves in its own pass pays for them, the more so the more each pixel costs.

| A whole frame of the example, each waited for | 4x multisampling | All pixels | 67% | 50% | Neither |
| --- | --- | --- | --- | --- | --- |
| 2560 × 1440 | 4.1 ms | 4.3 ms | 3.7 ms | 3.7 ms | 3.0 ms |
| 1920 × 1080 | 3.3 ms | 3.3 ms | 3.0 ms | 2.8 ms | 2.5 ms |

These are medians on a machine that had other work to do. Measure your own scene before you choose a size.

The example [`examples/open-world/temporal.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/temporal.mjs) switches between 4x multisampling, all pixels, two thirds and a half in one picture. Everything here was measured in headless Edge 159 on an Apple M4 Pro on 2026-12-30. Other browsers, Windows and other graphics cards were not run.
