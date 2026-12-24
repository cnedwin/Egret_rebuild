# Custom 2D shaders in native players

English | [简体中文](../../Cns/docs/rsdk-native-custom-shaders.md)

A game that is made with `@egret/engine/shader2d` runs in a native player with the same functions and the same numbers as in a page. This page says how a player gets them, and what the renderers of all systems have to agree on. How to write a shader is in the guide of the engine.

A player that draws custom shaders gives its games the capability `ui.customShader2D`. A game that requires it is refused at its start by a player without it. A game that does not require it is drawn without its shaders there. The PC host draws them with wgpu, the iOS host with Metal, and the hosts for Android and HarmonyOS with OpenGL ES 3.

A player says with `projectShaderVersion()` that it draws custom shaders: 1 or more. `projectFrameVersion()` tells only the frames that it can read, and is 9 wherever EGR9 is read.

## From a source to a pipeline

The engine reads the source once and prints it for the language of the player: WGSL, GLSL ES 3.00 or Metal. `runtime-sdk/project/portable-shaders.mjs` gives the player each program once, under a number from 1 to 65535.

| Function of the player | What it does |
| --- | --- |
| `projectShaderVersion()` | 1 or more: the player decodes and draws EGR9. |
| `shader2dLanguage()` | `wgsl`, `glsl` or `msl`. |
| `shader2d(number, description)` | Registers a program. The description is JSON: `name`, `drawing` (`direct` or `offscreen`), `alpha` (`straight` or `premultiplied`), `appliesTint`, `rowVectors`, `usesTime`, `usesLocal`, `usesScreen`, `reach`, `grid`, `textures` (`kind`, `wrap`, `filter` of each), `fragment` with the names in `bridge` that the template has to define for it, and `vertex` with `vertexBridge`. |
| `shader2dState(number, blend)` | 0 while it is built, 1 when it is ready, 2 when it failed. The first question about a blend starts its build beside the frames. PC and iOS start that of the usual blend, 0 or 5, with the registration. |
| `shader2dLog(number)` | JSON of why it failed: `stage` (`compile`, `link` or `device`), `log`, and where they are known `part` and `line`, counted from 1 in the text of the function. A driver that refuses both functions together often does not say which is wrong: then there is no `part`. |
| `releaseShader2d(number)` | Gives it back. |

Blends are 0 normal, 1 add, 2 multiply, 3 screen, 4 erase, and 5 for a filter, which replaces a plane.

No frame waits for a driver. The scene writes a program into a frame only when the player has said that it is ready for that blend. Until then the object is drawn without it, as also when it failed. A packet can name a program that is not ready only after the graphics card was lost: the player keeps the descriptions, builds them again, and waits in that one frame. A draw whose program failed there is left out, and the rest of the frame is drawn.

Wing puts custom shaders into a package only where a module of the game has one of their names, such as `createShader2D` or `CustomFilter`. A game that puts the name together as it runs is told so by an error.

Wing translates the shaders when it writes the project. When that was possible for each of them, `project.json` says `shadersTranslated: true`, and the packers of all four players leave out the reader and the printers of the language. Custom shaders then add about 22 KB to the script (8.5 KB after gzip) instead of 87 KB (33 KB). A game with a shader whose options only the running game knows, or that uses `CustomFilter`, `compileShader2D` or `replaceSource`, keeps them and translates as it runs.

## The packet

A frame with shaders is EGR9. A frame in which none is ready has the bytes that it always had. All values are little-endian.

| Place | Content |
| --- | --- |
| Clip table | Always there, as in EGR7: `0, 8` where the frame has no clips. |
| A draw | Bit 8192 in its flags, and 12 bytes at the end of its record: u16 number, u16 first vector of its row, four u8 pages of extra pictures, u32 flags. |
| An effect | Bit 32 in its flags, and after its mask and clip a u32 count from 1 to 4, then for each filter the 12 bytes of a draw and four f32: left, top, width and height of what its uv run over, in units of the stage. The box holds the padding of the filters up to this one. |
| End, vectors | 16 bytes each, at most 4096. A row never crosses a multiple of 1024 vectors, so it is always in one window of 16 KiB. |
| End, programs | 8 bytes each: u16 number, u8 vectors in a row, u8 flags, u8 extra pictures, u8 columns, u8 rows, u8 0. |
| End, last 16 bytes | f32 time in seconds, u16 vectors, u16 programs, u32 bytes of the whole end, u32 0. |

The flags of a program are 1 the row begins with a matrix, 2 it reads the time, 4 it reads the screen, 8 it has a vertex function, 16 it is a filter. With flag 1 the first two vectors of a row are `a b c d` and `tx ty 0 0`, which take a place on the stage to the units of the object: `x' = a x + c y + tx`, `y' = b x + d y + ty`. The parameters follow, as `s2d_param(0)` and on. A filter has no vertex function.

The flags of a use are 1 the four texels of a smooth read are mixed by their sRGB codes, 2 the opacities of the picture are those for linear light, 4 the result is to be mixed with such an opacity, 8 what is drawn so far is copied before it. A filter does not have the first, and always mixes by code. Only a program that reads the screen has flag 8, and the first one of a frame has to have it.

`runtime-sdk/native/src/frame_shader.rs` decodes all this for every host, joins the draws of one program that differ only in their rows, and cuts the pictures of a vertex function into cells. `egret_frame2d.h` describes what it gives. Draws whose program reads the screen are joined until one of them needs another copy of it.

## What all renderers have to agree on

`runtime-sdk/desktop/host/src/shaders/custom.wgsl` is the template in WGSL and the reference for the others.

- **Colours in.** A player samples and mixes linear light. A function gets what a page gives it: sRGB codes from 0 to 1, straight, `display(linear.rgb / a)`. A source with `alpha: 'premultiplied'`, which those of Egret 5 are, gets the codes multiplied by alpha.
- **Colours out.** For a straight source `linear(saturate(rgb)) * saturate(a)`. For a premultiplied one `linear(min(rgb / a, 1)) * a + linear(max(rgb - a, 0))`: what it has beyond its alpha is light that is added.
- **Order.** Picture, then the two tint colours in linear light, then the function, then the opacity of the object. A source with `appliesTint` gets neither: it multiplies by `s2d_tint()`, which is the tint in codes times the opacity.
- **`s2d_source(uv)`** has the tints too. Outside of 0 to 1 it is transparent. Inside, a smooth read never takes texels of a neighbour in the atlas. Trimmed and turned pictures are read by their logical size.
- **A source of Egret 5**, one with `appliesTint`, reads the last texels where another reads nothing: past the edge of its picture, or half a pixel inside the box of a filter. Its coordinates run over the whole image that a picture is cut from, so it reads the neighbours there, and it gets codes that are mixed as they are. `asEgret5Drew` in `runtime-sdk/scene/project-shaders.mjs` writes such a cut picture as a mesh of four corners over all of the image.
- **Extra pictures.** One of `kind: 'color'` is read like the picture, and its texels are mixed as light. One of `kind: 'data'` gives its bytes as they are, `round(code * 255) / 255`, mixed as numbers. Repeating is done with the size of the picture, for any size.
- **`s2d_pixelSize`** is one texel of the picture, or for a filter one pixel of the plane in its uv. **`s2d_screenUv`** runs over the target from its top left. **`s2d_localPosition`** is the place on the stage by the matrix of the row.
- **`s2d_screen(uv)`** is a copy of the current target. A filter sees what is behind its group. The scripts decide where a copy is made, by the rule of a page: what reads the screen one after another shares a copy and does not see each other, and once something else was drawn it is copied again, 16 times a frame at most. Past that the last copy serves, and the game hears `2d-custom-shader-copies` once. A page has a copy for each group. A player has one for the whole frame, so it copies again where that one is of another group. The budget of planes counts one more for the copy on the PC and on iOS. The hosts for Android and HarmonyOS do not count it, so that a phone with a large screen is not refused the whole frame.
- **A vertex function** gets a corner in units of the object, and what it returns goes back through the inverse of the matrix.
- **Filters** of a group run in their order on its finished plane, before blur, glow, colour matrix and mask.
- **Opacities for linear light.** A player corrects the opacity of soft pictures so that they look as in a page, which mixes codes. Flags 2 and 4 undo this for the function and do it for its result: `s2d_page_alpha` and `s2d_light_alpha` in the template, the same formula as in `wing-glow.mjs`.

What still differs from a page:

- `add`, `screen` and `multiply` work on light, so what a shader adds over a bright ground is fainter than in a page, and what it adds with a low opacity over a dark one is brighter. A picture without a shader is fitted to its ground by the scripts.
- A group is as large as the canvas. A filter that reads beside itself finds nothing beyond the edge of the canvas, where a page keeps as much as its padding.
- Something with a shader that erases from the stage itself puts what lies under it into one of the eight groups of a frame. Where none is free, it cuts the shape of its picture without the shader.
- Eight groups of a frame have effects. A page has room for 32.

## The Android and HarmonyOS hosts

`runtime-sdk/native/src/project_shader.glsl` is the template in GLSL ES 3.00. A program has only the parts that its functions call. The blend is a state of OpenGL, so one program serves all six blends.

`project_shader_store.rs` keeps the descriptions of a game, and a context has only what was built from them. The scripts register a program and ask for it on their own thread. The thread of the context calls `egret_renderer_build_shaders` between frames: it gives the driver one program in a step, and four at most are on their way. A driver with `GL_KHR_parallel_shader_compile` is asked which are done. One without is not asked before the fourth step, since many of those build beside the frames all the same. Many drivers compile once more when a program first draws, so each one draws a small picture that nobody sees, in a step of its own, before the scripts hear that it is ready. On a Mac with ANGLE that took the first frame of the simple cases from about 2 ms to 0.6 ms, and the longest step with four programs from 14 ms to 5 ms. After a context was lost, a frame builds the programs that it names before it is drawn. A program that the new context cannot build leaves out its objects alone.

On Android the frames of a recording may have custom shaders. The recording then holds their descriptions, and its version has 16 added.

An extra picture of `kind: 'data'` is read as it is where all of its pixels are opaque. A page on the graphics card has its colours multiplied by its opacity, so where a picture of data has low opacities its colours lose precision, and where the opacity is 0 they are 0.

## The iOS host

`runtime-sdk/ios/app/Shader2D.metal` is the template in Metal. Metal has no variables of a module, so the text of the functions goes into a struct whose members are the bridge functions and what they read. `MetalShaders2D.m` keeps the programs of a game and builds them on other threads, up to three at once. A compiler that the system ended, as when the game goes to the background, is asked again, and only a mistake in the source makes a program fail for good.

The host keeps the programs, not the renderer. A game that comes back from the background draws with the pipelines that it had. A memory warning lets go of what is needed only to build more of them, which is made again from the texts.

A package can hold the programs built ahead. `nativeMetal.shaders2D` in `project.json` is a list of the descriptions that the scene gives to `shader2d`, as objects. `metal-libraries.mjs` compiles each on the Mac that makes the package, and stops there at a mistake. The player finds such a library by the hash of the whole source, and compiles on the phone what has none.

A surface of iOS allows no copies of its pictures until it is told to. The host tells it when a program that reads the screen is registered.

## Limits

A frame has at most 64 programs, 4096 vectors, 4 filters in a group and 65,536 corners of cells. What has no room is drawn without its shader, and the game is warned. The limit of eight groups with effects in a frame counts for filters as well. A static layer that a player keeps has no custom shaders: one that has a shader in it is refused, because it is drawn once and would stay without it.

## Checks

`prepareShaders2D` settles when each program can draw with the usual blend. An object with another blend is drawn without its shader for the few frames in which that pipeline is built.

`runtime-sdk/scene/project-shader-fixtures.mjs` writes frames with their expected colours, computed from the formulas above, and with the programs in all three languages. The PC host draws them with:

```sh
node runtime-sdk/desktop/check-wgpu-project.mjs --host <egret-desktop>
```

On an Apple M4 Pro with Metal all 4103 colours were within one step of 255, or two in one case, and a renderer that was given the descriptions of another one drew the same bytes. A thousand objects with different parameters were one draw.

Pictures with a shader that changes nothing, and the same ones without it, are each held to every pixel that the formulas give, within one step. They are not held to each other: over a picture that is not opaque one graphics card may round the two to numbers that are 2 apart, and both are right. A pixel whose middle lies on a line between two texels is left out. World3D needs storage buffers in shaders. A card without them, as OpenGL through ANGLE on Direct3D 11, has that frame listed as `SKIPPED`, which is neither passed nor failed.

The check builds the programs beside frames, as a window does, and tells for each case how long the frames took meanwhile, and what the first frame with the shaders and the next one cost. `--shader-build inline` builds them in that first frame, as offscreen runs do so that they are the same on every computer. On the same Mac, with nothing in the cache of the system, building them there took 95 to 442 ms in all but one case, and 0.5 to 5.0 ms when they had been built beside the frames. A game that showed four new shaders after a second stood still for 543 ms one way, and drew no frame longer than 2.4 ms the other way. The report of a run has these times as `shaderPipelines`; `waits` counts the frames that stood still. With OpenGL the threads share one context, so a frame may wait there for a program that is just built: such a game does best with `prepareShaders2D` while it loads.

On 2026-12-25 the version of the check with 8882 colours was run on Windows 11: with Direct3D 12, compiled by DXC and by FXC, and with Vulkan on a GeForce RTX 5090 Laptop, and with Direct3D 12 on an Intel graphics card. All colours were right, and so were the 8873 with OpenGL through ANGLE, which draws no World3D there. Built beside the frames, the slowest first frame took 4.9, 3.4, 1.2 and 6.2 ms in that order. Built in that frame, it took 342, 536, 9.2 and 248 ms. With OpenGL the longest frame while programs were built took 198 ms.

`runtime-sdk/native/check-gles-project.mjs` draws the frames of all 2D corpora, these among them, with the renderer of the Android and HarmonyOS hosts, on a computer with ANGLE or inside an application on a phone. Each frame with shaders is drawn a second time in a new context that has built nothing. On an Apple M4 Pro with ANGLE and on a Galaxy Z Fold7 with Adreno 830 all 57 frames passed with 4919 colours. A 58th, in which a vertex function asks for the size of a texel, passed on the Mac later. Those of the shaders were at most one step off, the second context drew the same bytes, and a program with a mistake named its line. On the phone the longest step of building took 18 ms. The present check has 62 frames with 8882 colours. It passed on the Mac and was not run on a phone. Small games in the Android player drew twelve effects, a thousand objects with their own parameters and effects over a World3D scene, and drew them again after the background. The HarmonyOS package was built and its host tested without a phone: it was not run on a HarmonyOS device.

`node runtime-sdk/ios/check-metal-project.mjs` draws the same frames with the renderer of the iOS host on a Mac: once with programs that are compiled from their text and once with libraries that were built ahead. On the same Mac all 4103 colours passed both times, and a new renderer drew the same bytes after a purge. With programs that were ready no first frame took longer than 10 ms. In the iPhone simulator a game with twelve effects, one over a World3D scene and one whose shaders read the screen were drawn, also after the background; a wrong shader left its object plain.

On 2026-12-25 a Galaxy Z Fold7 and an iPhone 15 Pro Max ran the twelve effects, a thousand objects whose parameters change every frame, effects over a World3D scene and wrong shaders. The pictures agreed with the PC player at the same moment. Thirteen programs took 409 ms on the first launch of the Fold7 and 116 ms on a later one; on the iPhone 2347 and 68 ms. Android builds in steps between frames and the iPhone on threads of its own. With all twelve effects on the screen both phones held 60 frames a second. A thousand objects that alternate between two pictures ran at about 50 on the Fold7 and 39 on the iPhone, which was warm after about 95 seconds, and its player went down to 30 as designed. The numbers and what was not measured are in `verification/devices/native-custom-shaders-pictures-fold7-20261225.json` and `verification/devices/native-custom-shaders-pictures-iphone-20261225.json`.
