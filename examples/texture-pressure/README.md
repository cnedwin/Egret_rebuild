# Texture pressure: the same scenes on two builds of the engine

English | [简体中文](README.zh-CN.md)

This page loads the 2D renderer with pictures, and a script runs it on one or two builds of the engine, on WebGL2 and WebGPU. It writes the numbers of each run and one table that sets the two side by side. Every picture is painted from a fixed seed when it is asked for, so the repository holds no large file and both engines are given the same bytes.

## Run it

Build each engine first with `node tools/build.mjs`. A checkout that others still work in changes under a run: compare the digest of the engine code in the table, or measure a copy of its `packages` folder. Then, on a computer with nothing else to do:

```text
node examples/texture-pressure/measure.mjs --playwright <playwright-core folder> --output <new folder> --before <packages folder> --after <packages folder>
```

`--before` and `--after` are the `packages` folders of two checkouts. With one of them only that engine runs; with neither, this checkout does. The other options:

| Option | Unless given | Meaning |
| --- | --- | --- |
| `--backend` | `webgl2,webgpu` | Which backends run |
| `--scenes` | all | Names from the table below, with commas |
| `--seconds` | `3` | Length of a scene: 60 steps a second |
| `--long-seconds` | `20` | Each unit runs 60 steps of `long`. Wall time depends on the frame rate |
| `--repeat` | `1` | Runs of each scene; the middle one by CPU time is shown, and the engines take turns at going first |
| `--channel` | `msedge` | The installed browser |
| `--cold` | off | Vary WebGL2 fragment source without changing a pixel inside the viewport. Drivers may still reuse compiled programs |
| `--headed` | off | Shows the browser |

The whole set takes about six minutes for one engine. The output folder holds `report.json`, the table `对照表.md` (in Chinese), the pictures of fixed steps in `shots/` and the time of every frame in `frames/`. The script ends with code 1 when a count was wrong, a page failed, or the two engines drew different pictures.

## The scenes

| Name | What it holds |
| --- | --- |
| `one-pixel-each` | One texel of each of four 2048² atlases and a 1×1 picture, on a canvas of 64×48 |
| `atlas-4`, `atlas-8`, `atlas-16` | That many atlases of 2048² on the screen at once |
| `icons-atlas`, `icons-loose` | 1,200 icons, from three sheets, or each a picture of its own |
| `battle` | 60 characters, each a mesh bent by 17 bones on every step |
| `map` | A map of 24 zones of 1024², loaded ahead of a moving view and released behind it |
| `churn` | A picture loaded and one released every six steps |
| `reuse` | 3,000 objects drawn from four pictures |
| `view-whole`, `view-pieces` | A background of 4096×2304 in one picture, or in four pieces with two layers |
| `patch` | A part of 64×64 of a 1024² picture changed on every step |
| `ktx2` | Four KTX2 pages, encoded from the seed by the content build's encoder |
| `long` | The map, a battle and the churn together |
| `lost` | The device taken away and given back |
| `pressure` | 4 atlases of 2048², then 20, then the 4 again; the page reports critical memory pressure twice, with 130 more drawn frames after the first check |
| `effects-off`, `effects` | 104 figures, and the same with the 13 effects of `examples/shader-effects`, compiled before the first frame |
| `hidden` | Another tab in front for a second and a half |

A scene is a function of its step, so both engines show the same picture at the same step however fast they are. A scene that an engine refuses is reported as refused, with the engine's code; it is not made smaller. When the computer says it is short of memory, `atlas-8` and `atlas-16` are left out and a run in progress ends.

`effects` holds shader time at zero for the startup picture. The measured loop runs at its normal pace. A fresh page with the same engine files then advances by 1/60 second per step to capture steps 0 and 45. Counters are calibrated once per build and backend before the runs. Every round is checked, including pictures paired by round. A missing picture, no measured draw, a changed picture after recovery or a missed background transition fails the run. The middle run only supplies the summary.

`patch` writes only the changed part when the engine has a texture whose parts can be written. An engine without one makes the whole picture anew, and the table says so. `writable.mjs` is the one place that knows the call.

Pictures are asked for 128 at a time, because `loadTexture` lets 256 wait and refuses more with `WEB_PNG_JOB_LIMIT`.

## What is counted, and how

The page uses public entries only. An engine need not tell how much it uploads, so the page counts the calls: its own canvas, WebGL2 context, WebGPU adapter, device, encoders and textures are given counting methods as properties of those objects, which hand each call on unchanged. No prototype is touched, and nothing outside this page counts. Before the scenes, each run checks the counts against calls made by hand and against the bytes the engine itself reports for a frame.

- **Frame time** is the time between two turns of the game's loop. A frame that comes more than 25 ms after the last, one and a half frames of 60 Hz, is a stutter, and more than 50 ms a long one; the bounds are the same on every display. A display of 60 Hz hides anything faster than 16.7 ms: compare the CPU time then.
- **Draw intervals** measure the gap between turns with draw calls in one continuous sample. Callbacks can continue while drawing stalls. Display presentation needs a separate measurement. Uploads in the first drawn frame and cumulative uploads through that frame are listed separately to include earlier transfers.
- **Texture memory** is worked out from the calls that make and end textures, with smaller copies and compressed blocks. What a driver adds, and the canvas itself, cannot be seen.
- **Hit rate** is the share of the pictures a drawn frame used that were not written on it.
- **Shader compiles** are programs on WebGL2 and render pipelines on WebGPU. The time waited runs from the first call that asks to the answer that the last one is done; the time the page stood still is what the calls themselves took.
- **CPU memory** is the script heap and its buffers after a collection. `long` stops six times to collect and measure, so that a leak shows as a slope.
- **Engine code** is every module the page fetched, plain and compressed one by one. A bundled game is smaller.

Times, rates and memory mean nothing on a busy computer; the table says so when the load was high. Pictures, draws and batches hold all the same. The bytes uploaded in a run can vary a little with when pictures arrive, and on engines that write a picture again while an earlier frame is unfinished. Headless Edge draws with the computer's GPU on a Mac; the table warns when it was software. Phones, Safari, Firefox and native players are not measured here.

## A finished game on two engines

`games.mjs` plays one game, with the same files, steps, random numbers and clock, on two builds of the engine. Nothing of the game changes: only the engine's files are answered from elsewhere.

```text
node examples/texture-pressure/games.mjs --playwright <playwright-core folder> --output <new folder> --game <web game> --steps <steps.mjs> --before <engine> --after <engine>
```

An engine is a checkout of this repository built with `node tools/build.mjs`, for a game that carries its engine as `tools/vendor-game.mjs` copies it, or a folder that `tools/pack-single-file.mjs` wrote with `--with studio`, for a game exported by Egret Wing. Love Elective of the [collection of ported games](https://github.com/cnedwin/PortedGamesEgret) is one of the first kind:

```text
git init games
git -C games remote add origin https://github.com/cnedwin/PortedGamesEgret
git -C games sparse-checkout set LoveElective
git -C games fetch --depth 1 --filter=blob:none origin d9c0c0099660da1456a4cfe8e8c078ab727b8934
git -C games checkout --detach FETCH_HEAD
git worktree add --detach ../engine-before 06247a3d7
node examples/texture-pressure/games.mjs --playwright <playwright-core folder> --output <new folder> --game games/LoveElective --steps examples/texture-pressure/steps/love-elective.mjs --view 1280x720 --before ../engine-before --after .
```

Install and build both checkouts first. `steps/autoplay.mjs` lets an exported game of Wing play itself. `--other` adds the same game in another form on the engine of `--after`, such as with shaders where `--game` has none. `--rounds 2` times the builds in order A, B, B, A. Use `--rounds 0` for pictures and counts alone. With `--soak 60`, the game continues for 3,600 steps in six parts. Memory is measured at the start and after each part. The commands are the same on Windows.

Each side first waits for files and the GPU within each step to compare pictures pixel by pixel and count draws, uploads and textures. Timed runs follow the display. Intervals include loading, timers and animation callbacks within each sample. Gaps introduced by the measurement between samples are excluded. The game folder size includes any tests shipped in it. Bytes fetched are reported separately.

Startup uses a separate, real clock. WebGL2 records the first draw to the default framebuffer. WebGPU records the first draw call and requires a queue submission. Neither timestamp measures presentation on the display. Each start checks the backend, draws, resource records and page errors. Failed starts are listed and excluded from medians. The browser reaches only the local machine. A failed step, missing pictures, unexpected backend, page error or pixel difference makes the command exit with code 1.
