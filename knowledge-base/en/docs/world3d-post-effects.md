# Reflections, automatic exposure, color tables and motion blur

English | [简体中文](../../Cns/docs/world3d-post-effects.md)

Four settings of `renderer.postProcess` for large, realistic worlds, beside the built-in effects of [World3D](world3d.md) and the [passes of your own](world3d-post-passes.md). All four are off until they are given something, and then cost and change nothing. This page also covers the block of numbers a pass of your own may read.

```js
import {
  bakeColorLut3D, createAutoExposure3D, createColorGrade3D, createMotionBlur3D, createScreenReflections3D
} from '@egret/engine/webgpu/world3d';

const post = renderer.postProcess;
post.enabled = true;
post.reflections = createScreenReflections3D({ maxRoughness: 0.5 });
post.autoExposure = createAutoExposure3D({ min: 0.4, max: 3 });
post.lut = createColorGrade3D({ lut: bakeColorLut3D((out, r, g, b) => { out[0] = r * 1.05; out[1] = g; out[2] = b * 0.95; }) });
post.motionBlur = createMotionBlur3D();

post.motionBlur.enabled = false; // skipped until it is true again
```

| Setting | WebGPU | WebGL2 | Reads |
| --- | --- | --- | --- |
| `reflections` | Yes | No | Depth, normals |
| `autoExposure` | Yes | With render targets of floating-point numbers | The picture |
| `lut` | Yes | Yes | The picture |
| `motionBlur` | Yes | No | Depth, movement |

The same names are in `@egret/engine/webgl2/world3d`, so a game sets them once. `renderer.info.features` tells of each one whether the last frame was drawn with it: `active` or `unavailable`. A frame is drawn without what is not there.

Settings may be changed in any frame. Switching them builds no renderer. On WebGPU, `await renderer.preparePipelines(scene, camera)` with an effect on and once more with it off compiles what both states draw with ahead of time. On WebGL2 the same calls link the programs of the scene, and an effect's own programs link in its first frame.

## Reflections from the picture

`createScreenReflections3D` follows the reflected ray of each smooth surface through the depth of the picture, at half its width and height, and takes the color it meets. That color replaces the reflection of the environment there; where nothing is found, the environment's stays. In a scene with [indirect light](world3d-indirect-light.md) it is the reflection from the probes that is replaced or stays.

| Option | Default | Meaning |
| --- | --- | --- |
| `intensity` | 1 | How much of what is found takes the environment's place |
| `maxRoughness` | 0.6 | From here on only the environment is reflected; it fades before |
| `maxDistance` | 60 | How far a ray looks, in world units |
| `thickness` | 0.4 | How deep things are taken to be behind their visible side |

Only what is in the picture can be reflected: nothing behind the camera, beyond the picture's edge or behind something else. Reflections fade towards those places. They need a perspective camera and materials lit by the scene; with an orthographic camera `features.reflections` says `unavailable` and the picture is as without them. [water](world3d.md) draws its own reflections and gets none here, nor does glass that writes depth. Surfaces with a light map take nothing from the probes of an indirect light and may come out a little dark.

Smoke, soft particles and other transparent things that write no depth are not seen by this effect: the reflection of a smooth floor behind them is drawn over them, as strong as if they were not there. Keep thick smoke away from wet ground and mirrors, or lower `intensity` while it covers them.

A material with a lower `environmentIntensity`, or dark in its `occlusionMap`, gives back only the part of the environment's reflection it drew, in steps of 1/15; what is found in the picture it shows whole. It has its share in the same number as `sceneRoughness`, which is right to within 1/64.

## Automatic exposure

`createAutoExposure3D` measures the average brightness of the picture on a logarithmic scale and multiplies it so that a middle grey comes out as one. Bloom and the tone curve then work with the result, and `postProcess.brightness` still multiplies on top. `renderer.exposure` counts only while `postProcess` is off.

| Option | Default | Meaning |
| --- | --- | --- |
| `min`, `max` | 0.25, 4 | The least and most it multiplies by |
| `compensation` | 0 | Stops added: 1 is twice as bright |
| `brightTime`, `darkTime` | 0.35, 1.2 | Seconds until most of the change is made, into light and into the dark |
| `centerWeight` | 0.5 | How much more the middle counts than the corners |
| `fixed` | none | Multiplies by this and measures nothing |

Each view adapts by itself: a pair of a camera and what it draws into. Call `cut()` after a cut or a teleport, and the next frame takes its exposure at once. Use `fixed` for pictures that must always come out the same.

## Color tables

`parseCubeLut3D(text, { name })` reads a `.cube` file with 2 to 65 steps to an edge, `bakeColorLut3D` makes a table of a function, and `createColorLut3D({ size, data })` takes numbers with red running fastest. `createColorGrade3D({ lut, next, blend, intensity })` chooses what the picture goes through; `blend` moves from `lut` to `next`, as from day to dusk.

Tables work on the finished colors: after the tone curve and sRGB encoding, 0 to 1. A table made for logarithmic camera footage does not fit. Call `lut.touch()` after writing into `lut.data`, and `lut.dispose()` when it is no longer needed; the picture is not graded by a disposed table.

## Motion blur

`createMotionBlur3D` smears what moves by the way it went since the last frame, moving objects as well as the camera. It is meant for cutscenes and fast travel, and off unless a game asks for it. `shutter`, 0.5, is the share of the frame the shutter stays open; `maxLength`, 0.02, bounds the smear by a share of the picture's height. Call `cut()` after a cut or a teleport, and the next frame of every view stays sharp.

## A block of numbers for a pass of your own

`uniforms` of `createPostPass3D` holds 64 numbers. `data` holds up to 1,024, as a `Float32Array` whose length is fixed when the pass is made. Write into it at any time; the next frame draws with it. The shader reads four at a time with `postData(i)`, on both backends, and gets zeros past the end:

```js
const tints = new Float32Array(16 * 4);
const lines = createPostPass3D({
  key: 'tint', stage: 'scene', data: tints,
  wgsl: `fn postPass(color: vec3f, uv: vec2f) -> vec3f {
    let far = clamp(sceneDepth(uv) / 8.0, 0.0, 15.0);
    return color * mix(vec3f(1.0), postData(i32(far)).rgb, postData(i32(far)).w);
  }`
});
```

Numbers stay whole, where a texture would round them to 8 bits. A shader that calls `postData` without `data`, an empty block or another kind of array is refused with `WORLD3D_INPUT_INVALID`, more than 1,024 numbers with `WORLD3D_BUDGET`.

[The outline example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/outline.mjs) draws lines from depth and normals, with their color by distance in `data`. Put such a pass in the `scene` stage: temporal antialiasing and upscaling then smooth the lines with the rest. In the `display` stage lines are as fine as the output, but they move with every shift of the camera by part of a pixel.

## What it takes along

Reading normals or movement, for reflections, motion blur or `sceneNormal` and `sceneVelocity` in a pass, turns multisampling off, and `features.msaa` says `unavailable`. Use FXAA or temporal antialiasing with them. Native games packed from a project draw without the four effects and keep the other settings.

The surfaces of an effect are given back 60 frames after it is switched off, and what is kept for a view 240 frames after the view was last drawn. All of it is made anew after a lost device.

## Cost

Median time of a whole frame of `examples/open-world/reflections.mjs` in milliseconds, scene and output of the same size, with bloom and FXAA on, on an Apple M4 Pro in headless Edge on 2026-12-30:

| What is on | WebGPU 1920×1080 | WebGPU 2560×1440 | WebGL2 1920×1080 | WebGL2 2560×1440 |
| --- | --- | --- | --- | --- |
| None of the four | 1.0 | 1.5 | 2.6 | 4.9 |
| Reflections | 2.0 | 2.9 | none | none |
| Automatic exposure | 1.0 | 1.5 | 2.7 | 5.1 |
| Color table | 1.0 | 1.6 | 2.6 | 5.0 |
| These three | 2.2 | 3.2 | 2.7 | 5.1 |
| Motion blur alone | 1.4 | 2.7 | none | none |

Other work ran on the machine, and one setting varied by up to 1.3 between rounds; the table gives the middle of six rounds on WebGPU and of three on WebGL2. Discrete GPUs, Windows, phones and other browsers were not measured. The examples `reflections`, `exposure`, `motion-blur` and `outline` of `examples/open-world` show each effect with a switch.
