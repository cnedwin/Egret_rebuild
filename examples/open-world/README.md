# Open world examples

English | [简体中文](README.zh-CN.md)

Scenes for large, realistic open worlds. Everything in them is made in code, and each runs on WebGPU and on WebGL2. Build the engine, start `node tools/serve-example.mjs`, and open `/examples/open-world/index.html`.

## Scenes

| Name | What it shows |
| --- | --- |
| `camera-fit` | Keep a workpiece and an open case beside a panel. Switch sides or limit the camera distance. |
| `loft` | Shape a sack, jar and hull from cross-sections in a single mesh. |
| `contact` | Check a grip and a cuff at 30 poses per second. Compare `time=2.56667` with and without `on=inset`. |
| `figures` | Twelve people of 160 bones between houses, under every kind of shadow: the yardstick for a frame |
| `courtyard` | Most of the renderer in one place, to compare two hosts |
| `together` | A village in a valley after rain with every ability at once, a switch for each |
| `characters` | Skin, hair, eyes and silk, from lifelike to painted |
| `faces` | A face with 52 shapes that blends 32 at once |
| `motion` | Root motion, layers, hands, looking and springs of one walker |
| `wardrobe` | Swap brocade, a crown and bracers while the same character walks and grips a spear |
| `film` | A cutscene played from a JSON file, with mouths that follow speech |
| `ground` | Twelve ground materials that blend by height, with rain, snow and cliffs |
| `forest` | 200,000 trees on four square kilometres |
| `textures` | Forty 4K maps that sharpen level by level |
| `indirect-light` | Light and reflection probes in a small house |
| `reflections` | Screen space reflections on a wet street |
| `exposure` | The eye adapts from a dark house to the day; a color table |
| `motion-blur` | Fast things before a still background |
| `temporal` | Hair, grass and wire smoothed over time, drawn at the full size or smaller |
| `post-passes` | Full-screen passes of your own, in an order you set |
| `outline` | Lines from depth and normals, with a table in `data` |
| `post-outline` | Lines in the scene stage and in the display stage |
| `navigation` | People who find their way through a village, with links and barriers |
| `navigation-world` | Navigation tiles across two kilometres |
| `navigation-replay` | One crowd played twice, step for step |
| `draw-calls` | What one draw costs the processor |

See the [workbench examples](../../knowledge-base/en/docs/world3d-workbench.md) for camera settings, cross-section order and contact measurements.

## Add a scene

Copy `empty.mjs` to `<name>.mjs` in this folder. The list finds it by itself.

```js
export default {
  title: 'My scene',
  toggles: [{ key: 'effect', label: 'Effect', on: true }],
  setup(lab) {
    const { createThing3D } = lab.need('createThing3D');
    lab.kit.addSky();
    lab.kit.addGround();
    lab.kit.addSun();
    lab.look([3, 2, 4], [0, 1, 0]);
    lab.onFrame((dt, time) => {});
    lab.onToggle((key, on) => {});
  }
};
```

`need()` takes names from the World3D entry and from the backend's entry. When the build lacks one, the page says which.

## The address of `lab.html`

| Parameter | Meaning |
| --- | --- |
| `name` | The scene |
| `backend` | `webgpu`, which is the default, or `webgl2` |
| `on`, `off` | Switches by key, separated by commas |
| `width`, `height` | The canvas in real pixels |
| `time` | Stop at this second. Equal addresses then draw equal pixels |
| `hud=0` | Hide the panel |

Scripts use `window.lab`: await `ready`, read `error`, then call `set({ key: true })`, `step(count)`, `shot()` and `measure({ frames })`.

## Pictures and timings

```text
node tools/open-world-lab.mjs --playwright <module folder> --browser <executable> --name figures --backend webgpu --size 1920x1080 --sets "none;shadows,figures" --output <empty folder>
```

It opens the scene headless and writes one picture for each set of switches and `report.json`. `frame` is the time from one frame to the next, with two frames in flight and no wait for the display. `render` is the CPU inside `render()`. `gpu` is the GPU's own clock from the first pass to the last, with one frame at a time in flight. A mirror is handed over before the rest of its frame, so where there is water `gpu` also holds the time the GPU then waits for the CPU, a few milliseconds that frames following one another do not lose. It is null where passes overlap, as on tile-based GPUs. `gpuPasses` adds the passes up, without such waits. Where passes overlap it counts that time more than once: there, use it to compare sets, not as a frame time. `passes` lists every pass with the median of its times. `opening` splits the time before the first picture into building the scene, compiling its shaders and drawing the first frames. The report also names the GPU and says when the browser drew in software.
