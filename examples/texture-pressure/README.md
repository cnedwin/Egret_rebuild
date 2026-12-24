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
| `--long-seconds` | `20` | Length of `long`; give `600` for ten minutes |
| `--repeat` | `1` | Runs of each scene; the middle one by CPU time is shown, and the engines take turns at going first |
| `--channel` | `msedge` | The installed browser |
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
| `hidden` | Another tab in front for a second and a half |

A scene is a function of its step, so both engines show the same picture at the same step however fast they are. A scene that an engine refuses is reported as refused, with the engine's code; it is not made smaller. When the computer says it is short of memory, `atlas-8` and `atlas-16` are left out and a run in progress ends.

`patch` writes only the changed part when the engine has a texture whose parts can be written. An engine without one makes the whole picture anew, and the table says so. `writable.mjs` is the one place that knows the call.

Pictures are asked for 128 at a time, because `loadTexture` lets 256 wait and refuses more with `WEB_PNG_JOB_LIMIT`.

## What is counted, and how

The page uses public entries only. An engine need not tell how much it uploads, so the page counts the calls: its own canvas, WebGL2 context, WebGPU adapter, device, encoders and textures are given counting methods as properties of those objects, which hand each call on unchanged. No prototype is touched, and nothing outside this page counts. Before the scenes, each run checks the counts against calls made by hand and against the bytes the engine itself reports for a frame.

- **Frame time** is the time between two turns of the game's loop. A frame that comes more than 25 ms after the last, one and a half frames of 60 Hz, is a stutter, and more than 50 ms a long one; the bounds are the same on every display. A display of 60 Hz hides anything faster than 16.7 ms: compare the CPU time then.
- **Texture memory** is worked out from the calls that make and end textures, with smaller copies and compressed blocks. What a driver adds, and the canvas itself, cannot be seen.
- **Hit rate** is the share of the pictures a drawn frame used that were not written on it.
- **CPU memory** is the script heap and its buffers after a collection.
- **Engine code** is every module the page fetched, plain and compressed one by one. A bundled game is smaller.

Times, rates and memory mean nothing on a busy computer; the table says so when the load was high. Pictures, draws and batches hold all the same. The bytes uploaded in a run can vary a little with when pictures arrive, and on engines that write a picture again while an earlier frame is unfinished. Headless Edge draws with the computer's GPU on a Mac; the table warns when it was software. Phones, Safari, Firefox and native players are not measured here.
