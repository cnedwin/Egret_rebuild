# 开放世界示例

[English](README.md) | 简体中文

面向大型写实开放世界的场景。内容全部由代码生成，WebGPU 和 WebGL2 都能运行。先构建引擎，运行 `node tools/serve-example.mjs`，再打开 `/examples/open-world/index.html`。

## 添加场景

把本目录的 `empty.mjs` 复制为 `<名字>.mjs`，列表会自动找到它。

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

`need()` 从 World3D 入口和当前后端的入口取名字。构建里缺少某个名字时，页面会说明缺的是哪一个。

## `lab.html` 的网址参数

| 参数 | 含义 |
| --- | --- |
| `name` | 场景 |
| `backend` | `webgpu`（默认）或 `webgl2` |
| `on`、`off` | 开关的 key，用逗号分开 |
| `width`、`height` | 画布的真实像素 |
| `time` | 停在这一秒。网址相同，画出的像素就相同 |
| `hud=0` | 隐藏面板 |

脚本使用 `window.lab`：先等待 `ready`，查看 `error`，再调用 `set({ key: true })`、`step(count)`、`shot()` 和 `measure({ frames })`。

## 截图和计时

```text
node tools/open-world-lab.mjs --playwright <模块目录> --browser <可执行文件> --name figures --backend webgpu --size 1920x1080 --sets "none;shadows,figures" --output <空目录>
```

它无头打开场景，为每组开关写出一张图片，并写出 `report.json`。`frame` 是相邻两帧的间隔，最多两帧同时在途，不等待显示器刷新。`render` 是 `render()` 内的 CPU 时间。`gpu` 是 GPU 自己对整帧的计时；各通道互相重叠时（例如分块渲染的 GPU）为 null。这时 `gpuPasses` 给出各通道之和，重叠的时间会被多次计入，只能用来比较各组开关，不能当作一帧的时间。报告还写明使用的显卡，以及浏览器是否在用软件绘制。
