# 2D upgrade: what was accepted, and on what

English | [简体中文](../../Cns/docs/2d-upgrade-acceptance.md)

Egret 7.5.0 changes how 2D games use textures and lets them have shaders of their own. This page says how the result was checked: the kinds of scenes and effects that the upgrade was asked to cover, finished games played on the engine before and after, and the platforms where it has run. The parts themselves are described in [2D textures](2d-textures.md), [Custom 2D shaders](custom-shaders-2d.md) and [2D shader effects](shader-effects-2d.md).

The Mac measurements in `verification/devices/2d-upgrade-acceptance-mac-20261225.json` use `06247a3d7` as the baseline. The scene tests compare it with `826c0bebf`, and the finished games with `995dcb460`. Both back ends used the Apple M4 Pro GPU in headless Edge 159. **Other work ran throughout the tests.** Load per core ranged from 2.27 to 3.17 for the scenes and from 1.79 to 32.16 for the games. Use the timings only to identify large differences. The 60 Hz display also limits the observed frame rate. The platform checks below have separate records.

## Kinds of scenes

`examples/texture-pressure` draws each scene as a function of the step, so both engines draw the same picture at the same step. The cells hold the CPU time of a frame in milliseconds: mean / P95 / P99. A scene the engine refuses is written as refused, with its code, and is never made smaller to pass.

| Kind of scene | Scene of the comparison | WebGL2, before → after | WebGPU, before → after | Textures, peak MiB |
| --- | --- | --- | --- | --- |
| 4, 8 and 16 atlases of 2048² | `atlas-4` | stopped (`WEBGL2_BACKPRESSURE`) → 0.65 / 0.9 / 1.5 | 0.93 / 1.7 / 2.0 → 0.91 / 1.7 / 2.2 | – → 71; WebGPU 71 → 71 |
|  | `atlas-8` | refused (`FRAME_IMAGE_BUDGET`) → 0.68 / 0.9 / 1.8 | refused (`FRAME_IMAGE_BUDGET`) → 0.91 / 1.9 / 2.6 | – → 135 |
|  | `atlas-16` | refused (`FRAME_IMAGE_BUDGET`) → 0.77 / 1.0 / 1.9 | refused (`FRAME_IMAGE_BUDGET`) → 1.03 / 2.0 / 2.4 | – → 263 |
|  | `one-pixel-each` | refused (`FRAME_IMAGE_BUDGET`) → 0.30 / 0.4 / 0.5 | refused (`FRAME_IMAGE_BUDGET`) → 0.44 / 1.0 / 1.2 | – → 64 |
| Many small pictures and UI icons | `icons-atlas` | 2.51 / 2.9 / 4.8 → 2.05 / 2.6 / 4.4 | 2.45 / 3.1 / 5.1 → 2.42 / 3.0 / 5.2 | 19 → 19 |
|  | `icons-loose` | refused (`FRAME_IMAGE_BUDGET`) → 3.30 / 3.9 / 5.8 | refused (`FRAME_IMAGE_BUDGET`) → 2.85 / 3.8 / 7.1 | – → 18 |
| A battle of many animated characters | `battle` | 2.73 / 3.4 / 6.4 → 2.11 / 2.9 / 6.3 | 2.59 / 3.1 / 5.3 → 2.55 / 3.1 / 5.9 | 39 → 39 |
| A large map loaded in parts | `map` | 1.10 / 1.7 / 10.3 → 0.43 / 0.9 / 1.4 | 0.73 / 0.9 / 12.4 → 0.55 / 1.3 / 1.7 | 55 → 59; WebGPU 55 → 56 |
| Pictures loaded and let go all the time | `churn` | 1.10 / 2.5 / 3.9 → 0.64 / 2.2 / 2.8 | 0.79 / 2.2 / 2.6 → 0.75 / 2.1 / 2.3 | 44 → 40; WebGPU 44 → 44 |
| The same pictures used many times | `reuse` | 4.13 / 4.9 / 9.4 → 3.95 / 4.6 / 9.1 | 4.19 / 4.9 / 9.0 → 4.12 / 4.9 / 8.3 | 23 → 23 |
| A background of high resolution | `view-whole` | refused (`WEB_PNG_INPUT_LIMIT`) → 0.44 / 1.2 / 1.4 | refused (`WEB_PNG_INPUT_LIMIT`) → 0.56 / 1.2 / 1.5 | – → 43 |
|  | `view-pieces` | 0.86 / 1.1 / 3.5 → 0.38 / 0.5 / 0.8 | 0.52 / 0.8 / 1.2 → 0.59 / 1.3 / 1.5 | 59 → 59 |
| Part of a picture changed every step | `patch` | 4.31 / 4.9 / 5.1 → 0.45 / 1.2 / 1.4 | 3.74 / 4.1 / 4.5 → 0.63 / 0.9 / 0.9 | 136 → 8; WebGPU 135 → 8 |
| Compressed pictures (KTX2) | `ktx2` | 1.80 / 2.5 / 3.0 → 0.89 / 1.3 / 1.4 | 0.58 / 0.8 / 1.1 → 0.61 / 0.8 / 1.3 | 11 → 11 |
| A long run | `long` | 2.39 / 4.2 / 9.4 → 1.77 / 3.8 / 4.4 | 1.93 / 3.8 / 7.4 → 1.71 / 3.0 / 3.8 | 166 → 263; WebGPU 135 → 263 |
| Recovery: the device taken away, and memory pressure | `lost` | 2.86 / 4.6 / 4.9 → 1.76 / 2.7 / 3.0 | 0.87 / 2.0 / 2.7 → 0.81 / 1.3 / 2.2 | 23 → 23 |
|  | `pressure` | stopped (`WEBGL2_BACKPRESSURE`) → 1.94 / 9.3 / 9.9 | some frames refused (`FRAME_IMAGE_BUDGET`) → 1.36 / 7.3 / 8.2 | – → 327 |
| Background and return | `hidden` | 2.85 / 4.9 / 5.2 → 1.73 / 2.8 / 2.9 | 0.69 / 0.9 / 1.7 → 1.01 / 2.3 / 2.6 | 23 → 23 |

The engine after the change draws all 40 pairs of a scene and a back end. The engine before drew 25, refused 12, stopped in 2 and refused some frames of 1. All 102 pictures that both drew are the same, dot for dot. The scenes ran on a build one hour older than `995dcb460`; what changed in between concerns new shaders and lost devices. A [second run on `995dcb460`](https://github.com/cnedwin/Egret_rebuild/pull/948) also drew all 40 pairs on the new engine, and all 102 comparable pictures matched pixel for pixel. The baseline on `06247a3d7` missed the picture at step 45 of `pressure` on WebGPU. The comparison command reported a failure for that run.

`pressure` goes from 4 to 20 atlases and back, and the page then says that memory is short with `reportMemoryPressure('critical')`: the engine after the change drew every frame, with 327 MiB of textures at the peak. The engine before stopped with `WEBGL2_BACKPRESSURE` on WebGL2 and refused some frames on WebGPU.

`long` ran for 90 seconds here. It was read six times on the way. After the change the textures stay between 247 and 263 MiB on both back ends, and before between 132 and 135, because the engine now keeps pictures that it may need again. The memory of the script does not grow: 71 MiB after 15 seconds and 69 to 72 at the end. No program was made on the way.

## Effects

The upgrade was asked for twelve effects; the library has thirteen. `node examples/shader-effects/verify.mjs` draws three moments of each on both back ends and checks that it compiles without a message, changes the picture, moves with time, stops with time, leaves the rest of the screen alone and looks the same on both. Whether an effect is pretty is for people to judge.

| Effect | File | How it is made | Web, both back ends | PC player | Phones |
| --- | --- | --- | --- | --- | --- |
| Hit flash | `hit-flash` | material | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Weapon shine | `weapon-shine` | material | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Burning | `burning` | filter | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Dissolve | `dissolve` | material | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Water | `water` | material that reads the screen | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Freeze | `freeze` | material | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Moving outline | `outline` | filter | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Energy shield | `energy-shield` | material | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Portal | `portal` | material | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| 2D normal light | `normal-light` | material | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Wind in plants | `wind` | material with a vertex function | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Shine over UI | `ui-shine` | material | run | run | Fold7, iPhone 15 Pro Max, HarmonyOS |
| Heat haze (extra) | `heat-haze` | material that reads the screen | run | run | HarmonyOS; the other two do not name it |

On the Fold7 and the iPhone, twelve effects on one screen ran at 60 frames a second, and their pictures agree with those of the PC player. Their records count thirteen programs of twelve effects and do not name heat haze. A HarmonyOS phone with a Maleoon 910 ran a small game with all thirteen at 59 frames a second. On WeChat and Douyin devices the effects have not run.

## Measures

Sixteen measures were asked for. Two of them cannot be read in a browser and are worked out:

| Metric | Where the number comes from |
| --- | --- |
| FPS; mean frame time; P95 and P99; stutters | The time between two turns of the game loop. More than 25 ms is a stutter, on every screen |
| Draw calls | Counted on the calls to WebGL2 and WebGPU |
| Batches | The engine reports batches through `getFrameUsage()` in the scene tests. Graphics API draw calls are counted separately and can include additional passes. |
| CPU memory | The heap of the page with its buffers, after a collection. Memory of the browser outside the page is not in it |
| Texture memory | **Worked out** from every texture made and let go, with levels and compressed blocks. What the driver adds is not seen |
| Uploads of a frame | Counted on the calls that write to textures |
| Shader compile time | From the first call that compiles a program until its outcome is known, and how long the page itself was held |
| Number of pipelines | WebGL2 programs or WebGPU pipelines made |
| Hit rate of textures | Pictures a frame needs that were already in graphics memory, of all it needs. Since 7.5.0 the engine reports its own as well |
| First load | From the address to the first picture drawn. The page and its files come from the same computer, so this has no network in it |
| Size of a game; extra files at run time | The files of the finished game; the transcoder that KTX2 pictures need |
| Memory over a long run | CPU and texture memory at six moments of `long`, and of 30 more seconds of each game |

## Finished games

Five games were played from the same files with only the engine exchanged: the same steps, seed, clock and screen size. One pass waits for the graphics unit at every frame; it gives the pictures, which are compared pixel by pixel, and the counts. The times are from passes at the pace of the screen, in the order before, after, after, before. Night Lantern and Wind Isle Postman were moved from Egret 5 by Egret Migrate, Love Elective is from a library of ported games, and the other two are templates of Egret Wing, here without their shaders. Wind Isle Postman had one paced pass of each engine instead of two.

Two pictures differ on WebGL2. That of Night Lantern back at its first page has 2,727 dots that differ by up to 13 steps, and nobody has looked for the reason. That of the sorting table in Wind Isle Postman has one dot that differs by one step. The pictures of Wind Isle Postman on WebGL2 were compared again after the comparison was repaired: before that, one side began a turn later.

**WebGL2**

| Before → after | Night Lantern | Wind Isle Postman | Love Elective | Fogharbor Lamplighter | Lantern Bay Market |
| --- | --- | --- | --- | --- | --- |
| Pictures the same | 21/22 | 22/23 | 29/29 | 15/15 | 15/15 |
| FPS | 60.0 | 59.9 → 60.0 | 60.0 | 59.8 → 59.9 | 59.6 → 59.9 |
| CPU a frame: mean / P95 / P99, ms | 1.51 / 2.3 / 2.8 → 1.10 / 2.2 / 2.8 | 2.16 / 3.9 / 7.5 → 1.67 / 3.7 / 7.5 | 2.27 / 3.2 / 3.9 → 1.60 / 2.5 / 3.6 | 1.89 / 3.8 / 7.8 → 1.39 / 3.8 / 7.4 | 3.10 / 5.7 / 7.9 → 2.86 / 5.9 / 7.4 |
| Stutters / frames | 0 / 8,586 → 0 / 8,588 | 4 / 5,846 → 1 / 5,846 | 6 / 7,830 → 5 / 7,830 | 12 / 5,400 → 6 / 5,400 | 27 / 5,400 → 5 / 5,400 |
| Draw calls a frame | 35.9 | 53.2 | 12.2 | 21.5 | 71.5 |
| Uploaded in all, MiB | 29.8 → 30.2 | 63.9 → 92.8 | 187.5 → 190.6 | 59.9 → 52.2 | 144.8 → 120.2 |
| Mean of per-run peak frame uploads, MiB | 10.7 → 9.8 | 16.7 → 23.8 | 12.1 | 5.9 → 22.3 | 8.1 → 15.4 |
| Textures, peak MiB | 40.4 → 40.9 | 19.0 → 42.0 | 139.9 → 210.6 | 37.4 → 47.6 | 67.9 → 105.0 |
| Hit rate of pictures | 99.6% | 99.8% → 99.7% | 99.5% | 97.3% → 99.1% | 98.7% → 98.8% |
| Programs or pipelines | 8 | 8 | 8 | 8 | 8 |
| Shader compile, ms waited at start | 10 → 11 | 10 → 11 | 9 | 9 | 9 |
| First picture on screen, ms (range of 8) | 651 (266–777) → 288 (272–718) | 352 (273–714) → 663 (271–740) | 190 (185–196) → 188 (184–199) | 371 (350–424) → 364 (338–378) | 366 (357–466) → 342 (328–366) |
| CPU memory after the run, MiB | 54.4 → 49.8 | 63.0 → 63.3 | 164.8 → 52.0 | 86.0 → 79.5 | 90.6 → 90.8 |
| 30 s more: CPU memory; textures, MiB | 49.5 → 50.0; 41.0 → 41.0 | 63.1 → 64.7; 41.3 → 41.5 | 51.9 → 52.0; 210.6 → 210.6 | 79.2 → 79.3; 47.6 → 47.6 | 91.0 → 92.1; 107.6 → 110.3 |

**WebGPU**

| Before → after | Night Lantern | Wind Isle Postman | Love Elective | Fogharbor Lamplighter | Lantern Bay Market |
| --- | --- | --- | --- | --- | --- |
| Pictures the same | 22/22 | 23/23 | 29/29 | 15/15 | 15/15 |
| FPS | 60.0 | 59.9 → 60.0 | 60.0 | 59.8 → 59.9 | 59.9 |
| CPU a frame: mean / P95 / P99, ms | 1.25 / 1.9 / 2.5 → 1.20 / 1.9 / 2.5 | 1.91 / 4.2 / 7.7 → 1.99 / 4.0 / 7.6 | 2.16 / 3.2 / 4.2 → 1.83 / 3.0 / 3.9 | 1.59 / 3.1 / 7.4 → 1.46 / 3.1 / 6.8 | 3.08 / 5.3 / 7.0 → 2.97 / 5.3 / 7.2 |
| Stutters / frames | 0 / 8,586 | 4 / 5,846 → 3 / 5,846 | 8 / 7,830 → 6 / 7,830 | 12 / 5,400 → 9 / 5,400 | 6 / 5,400 → 4 / 5,400 |
| Draw calls a frame | 35.9 | 53.2 | 12.2 | 21.5 | 71.5 |
| Uploaded in all, MiB | 29.8 → 30.2 | 63.9 → 92.8 | 187.5 → 190.6 | 37.8 → 50.3 | 103.6 → 110.3 |
| Mean of per-run peak frame uploads, MiB | 10.7 | 16.7 → 18.2 | 12.1 | 5.9 → 17.3 | 8.1 |
| Textures, peak MiB | 40.5 → 40.9 | 19.0 → 42.0 | 131.5 → 210.6 | 39.7 → 47.6 | 67.7 → 105.0 |
| Hit rate of pictures | 99.6% | 99.8% → 99.7% | 99.6% → 99.5% | 99.2% → 99.1% | 98.8% |
| Programs or pipelines | 23 | 23 | 23 | 23 | 23 |
| Shader compile, ms waited at start | 15 | 16 → 15 | 15 | 16 | 15 |
| First picture on screen, ms (range of 8) | 412 (268–759) → 310 (253–612) | 323 (263–337) → 634 (306–777) | 190 (189–199) → 192 (188–205) | 425 (379–492) → 426 (360–441) | 352 (346–359) → 325 (317–340) |
| CPU memory after the run, MiB | 48.8 → 49.3 | 62.2 → 62.8 | 50.8 → 51.5 | 76.8 → 78.4 | 86.8 → 89.6 |
| 30 s more: CPU memory; textures, MiB | 49.2 → 49.7; 40.6 → 40.6 | 62.7 → 64.1; 44.8 → 45.0 | 51.2 → 51.3; 213.2 → 213.2 | 78.2 → 78.5; 47.6 → 47.6 | 89.4 → 90.9; 107.6 → 111.7 |

**Size.** Every game carries the engine once. As one file it grew, mostly by the shader language and the new handling of pages; a game served as separate modules loads that part only when it uses a shader, one file always carries it, and native packages leave out what they do not need.

| | Before | After |
| --- | --- | --- |
| Engine in one file, KiB | 1,467 | 1,680 |
| The same, compressed, KiB | 487 | 564 |
| Night Lantern in all, MiB | 6.3 | 6.5 |

KTX2 pictures need the official transcoder at run time: 1,085 KiB, fetched only when the first such picture arrives. The games above use none.

**What shaders cost.** The two templates with their shaders against the same templates without, both on the engine after the change, and 104 characters that carry all thirteen effects at once:

| Added by the shaders of the game | WebGL2 | WebGPU |
| --- | --- | --- |
| Fogharbor Lamplighter, CPU a frame | 1.39 → 1.46 ms | 1.46 → 1.72 ms |
| Fogharbor Lamplighter, draw calls | 21.5 → 27.6 | 21.5 → 27.6 |
| Fogharbor Lamplighter, programs | 8 → 15 | 23 → 42 |
| Lantern Bay Market, CPU a frame | 2.86 → 2.83 ms | 2.97 → 3.10 ms |
| Lantern Bay Market, draw calls | 71.5 → 71.2 | 71.5 → 71.3 |
| Lantern Bay Market, programs | 8 → 15 | 23 → 42 |
| 104 characters with 13 effects, CPU a frame | 1.53 → 1.88 ms | 0.84 → 1.61 ms |

## Platforms

| Platform | State | What ran |
| --- | --- | --- |
| Web, WebGL2 | Run on real devices | The Mac measurements above. On `dcf33475f`, Windows 11 (RTX 5090 Laptop) ran the scene comparison, shader examples and rendering checks. The Huawei browser (Maleoon 910) ran the shader examples, large pictures and frame rate tests. These runs predate the final fixes. |
| Web, WebGPU | Run on real devices | The same on the Mac and on Windows. The browser of the Huawei phone offers no WebGPU. Chrome on Android and Safari: not tried |
| Windows player | Run on a real device | At `dcf33475f`, Direct3D 12 (NVIDIA and Intel) and Vulkan (NVIDIA) each passed 8,887 color checks. OpenGL through ANGLE passed 8,878 and skipped World3D. See `verification/devices/engine-750-final-checks-windows-20261225.json` and the [earlier checks](rsdk-native-custom-shaders.md). No installed game with shaders was played in a window. |
| macOS player | Run on a real device, off the screen | The same checks and both Wing templates. No window was opened |
| Android player | Run on a real device | Galaxy Z Fold7: thirteen programs, 1,000 characters, large pictures for three minutes, memory warnings and ten returns from the background. Debug packages |
| iOS player | Run on a real device | iPhone 15 Pro Max: the same without memory warnings and returns, which were checked in the simulator only |
| HarmonyOS player | Run on a real device | A phone with a Maleoon 910: the thirteen effects at 59 frames a second, and two Wing templates with their shaders. The moving scenes of Fogharbor Lamplighter run at about 30 to 34 frames a second, because the scripts of an app run there without a just-in-time compiler. Debug packages |
| WeChat mini games | Packed; run in a stand-in on a computer | Neither the tools of WeChat nor a phone were tried |
| Douyin mini games | Packed; the two moved games ran in a stand-in on a computer | Games with shaders, the tools of Douyin and phones were not tried |

The records are in `verification/devices/`: `shader2d-web-windows-20261224.json`, `large-pictures-performance-windows-20261224.json`, `shader2d-webgl2-maleoon-20261224.json`, `webgl2-warm-frame-errors-maleoon-20261224.json`, `desktop-host-shader2d-windows-20261224.json`, `native-custom-shaders-pictures-fold7-20261225.json`, `native-custom-shaders-pictures-iphone-20261225.json`, `harmonyos-players-shaders-maleoon-20261225.json`, `minigames-harmonyos-750-20261224.json`, `engine-750-final-checks-windows-20261225.json`, `engine-750-final-performance-windows-20261225.json` and `engine-750-final-maleoon-20261225.json`.

## Risks that remain

- **The last repair for lost contexts ran with WebGL2 on Windows and on this Mac only.** It has not run with WebGPU on Windows, in the desktop player or on a phone.
- **Times were taken on a busy computer.** A loss of a few percent would not show. A quiet run is still to be made.
- **More texture memory is kept than before.** The engine keeps pictures it may need again, up to 256 MiB on a computer. That saves uploads, and it lets go when memory is short, but a phone with little memory has not been tried.
- **The longest run is short.** `long` ran 90 seconds here, and phones ran three to twelve minutes. Hours of play have not been tried.
- **The two moved games show their first picture after about 0.3 or about 0.7 seconds**, with the engine before and after. The reason has not been looked for.
- **Every new shader costs time once.** `prepareShaders2D` moves that time before the scene; it does not remove it. A game that does not call it shows its objects without their shaders until they are ready.
- **Large Wing games are slow on a HarmonyOS phone**, about 30 frames a second in the player for Fogharbor Lamplighter.
- **Once, the HarmonyOS phone showed one plain color** after about ten minutes of Lantern Bay Market while the game went on. The cause that was found is repaired and it was not seen again, but the build from before was not run through the same check.
- **An iPhone got warm** after about 95 seconds with 1,000 characters whose shader values changed every frame, and the player went down to 30 frames a second, as it is made to.
- **A picture of 2048² or 4096² shown for the first time stops an iPhone for 80 to 100 ms**, because it is decoded at that moment.
- **Safari, Firefox and graphics units other than those named were not tried**, and neither was a person playing the games in a visible window: the passes above follow scripts.

## Run it again

The commands are in [the guide of the comparison](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/texture-pressure/README.md). They take all paths as arguments and run on Windows as they are.
