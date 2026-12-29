# Open world examples

English | [简体中文](README.zh-CN.md)

Scenes for large, realistic open worlds. Everything in them is made in code, and each runs on WebGPU and on WebGL2. Build the engine, start `node tools/serve-example.mjs`, and open `/examples/open-world/index.html`.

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

It opens the scene headless and writes one picture for each set of switches and `report.json`. `frame` is the time from one frame to the next, with two frames in flight and no wait for the display. `render` is the CPU inside `render()`. `gpu` is the GPU's own clock over the whole frame. It is null where passes overlap, as on tile-based GPUs. `gpuPasses` then adds the passes up, which counts overlapped time more than once: use it to compare sets, not as a frame time. The report also names the GPU and says when the browser drew in software.
