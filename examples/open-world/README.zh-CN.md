# 开放世界示例

[English](README.md) | 简体中文

面向大型写实开放世界的场景。内容全部由代码生成，WebGPU 和 WebGL2 都能运行。先构建引擎，运行 `node tools/serve-example.mjs`，再打开 `/examples/open-world/index.html`。

## 场景

| 名字 | 内容 |
| --- | --- |
| `camera-fit` | 把工件和打开的漆箧放在卷页旁，切换左右位置或限制相机距离 |
| `loft` | 用截面做出粮袋、陶罐和船身，合进同一网格 |
| `contact` | 每秒检查 30 个握持和袖口姿势，在 `time=2.56667` 对照启用与关闭 `on=inset` 的效果 |
| `figures` | 十二个 160 骨的人站在房屋之间，各种阴影都有：用来衡量一帧的场景 |
| `courtyard` | 一处用到大部分渲染功能的院子，用来比较两种宿主 |
| `together` | 雨后的山谷村口，所有能力同时打开，每项一个开关 |
| `characters` | 皮肤、头发、眼睛和丝绸，从写实到风格化 |
| `faces` | 有 52 个形状的脸，同时混合 32 个 |
| `motion` | 一个行走角色的根运动、动作叠层、手部、注视和弹簧骨 |
| `wardrobe` | 角色行走并双手握枪时，更换织金外袍、发冠与护腕 |
| `film` | 从 JSON 文件播放的过场，口型跟随语音 |
| `ground` | 十二种按高度混合的地面材质，带雨、雪和悬崖 |
| `forest` | 四平方公里上的 20 万棵树 |
| `textures` | 四十张逐级变清晰的 4K 贴图 |
| `indirect-light` | 小屋里的光照探针和反射探针 |
| `reflections` | 湿街道上的屏幕空间反射 |
| `exposure` | 从暗屋走到室外时的自动曝光，以及调色表 |
| `motion-blur` | 静止背景前快速移动的物体 |
| `temporal` | 随时间平滑头发、草和铁丝，按原尺寸或更小的尺寸绘制 |
| `post-passes` | 自己写的全屏处理，顺序由你决定 |
| `outline` | 由深度和法线画出的线条，参数表放在 `data` 里 |
| `post-outline` | 在场景阶段和显示阶段画的线条 |
| `navigation` | 在村子里寻路的人，有跳跃链接和路障 |
| `navigation-world` | 两公里范围的分块导航 |
| `navigation-replay` | 同一群人重放两次，每一步都相同 |
| `draw-calls` | 一次绘制占用处理器多少时间 |

机位设置、截面顺序和接触测量见[工台示例](../../knowledge-base/Cns/docs/world3d-workbench.md)。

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

它无头打开场景，为每组开关写出一张图片，并写出 `report.json`。`frame` 是相邻两帧的间隔，最多两帧同时在途，不等待显示器刷新。`render` 是 `render()` 内的 CPU 时间。`gpu` 是 GPU 自己从第一个通道到最后一个通道的计时，每次只有一帧在途。倒影比同一帧的其余部分先提交，所以有水面时，`gpu` 里还包含 GPU 接着等待 CPU 的几毫秒；连续画的时候不会白等这段时间。各通道互相重叠时（例如分块渲染的 GPU），`gpu` 为 null。`gpuPasses` 是各通道之和，不含这种等待；通道重叠时，重叠的时间会被多次计入，这时只能用来比较各组开关，不能当作一帧的时间。`passes` 列出每个通道，以及它多次计时的中位数。`opening` 把第一幅画面之前的时间分成三段：建场景、编译着色器、画最初几帧。报告还写明使用的显卡，以及浏览器是否在用软件绘制。
