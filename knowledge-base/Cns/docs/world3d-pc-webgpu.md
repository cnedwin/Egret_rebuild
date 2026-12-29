# 在桌面宿主里运行浏览器版 World3D 渲染器

[English](../../en/docs/world3d-pc-webgpu.md) | 简体中文

[桌面宿主](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/desktop/README.zh-CN.md)自带一套 World3D 渲染器，画的是 Play 交给它的帧，每个模型最多 56 根骨头。写实的大型开放世界可以改用引擎的 `WebGPURenderer3D`：宿主给脚本提供 WebGPU，以及渲染器需要的那部分网页环境。浏览器版能画的，宿主就能画；以后给它加材质、后期或灯光，不必再写第二份。

这是原型，默认关闭。没有要求它的场景照旧运行。

## 编写、打包和运行

场景是一个导出 `start(canvas)` 的模块，返回值可以带 `dispose()`。

```js
import { createBoxGeometry3D, createDirectionalLight3D, createHemisphereLight3D, createPerspectiveCamera3D, createStandardMaterial3D, Mesh3D, Scene3D } from '@egret/engine/world3d';
import { createWorld3DApp } from '@egret/engine/webgpu/world3d';

export async function start(canvas) {
  const app = await createWorld3DApp(canvas, { backend: 'webgpu', quality: 'high' });
  const scene = new Scene3D();
  const camera = createPerspectiveCamera3D({ fov: 45, near: 0.1, far: 100 });
  camera.setPosition(0, 1.5, 5).lookAt(0, 0, 0);
  const sun = createDirectionalLight3D({ intensity: 3 });
  sun.setPosition(3, 6, 4).lookAt(0, 0, 0);
  const box = new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({ color: 0xc86432 }));
  scene.addChild(sun);
  scene.addChild(createHemisphereLight3D({ intensity: 1 }));
  scene.addChild(box);
  let turn = 0;
  app.show(scene, camera, { onUpdate(delta) { box.setRotation(0.4, (turn += delta), 0); } });
  return app;
}
```

先构建引擎和宿主。`--esbuild` 填已安装的 esbuild 0.28 模块目录。

```text
node runtime-sdk/desktop/webgpu/prepare.mjs --esbuild <esbuild> --entry game.mjs --assets files --title "My game" --id org.example.game --out packed
egret-desktop --scene packed
egret-desktop --scene packed --headless --frames 60 --fixed-step --screenshot frame.png --report frame.json
node runtime-sdk/desktop/package.mjs --scene packed --host egret-desktop --notices <notices> --name Game --out Game
```

把 `--entry` 换成 `--example examples/open-world/courtyard.mjs`，就能打包开放世界示例里的场景。

| 设置 | 写在哪里 | 含义 |
| --- | --- | --- |
| `"renderer": "webgpu"` | `desktop-scene.json` | 给脚本提供 WebGPU，由 `webgpu/prepare.mjs` 写入。 |
| `--renderer webgpu` | 命令行 | 对没有写明的场景也这样做。默认是 `auto`。 |
| `"search"`、`--search "?name=value"` | 两处都可以 | 场景从 `location.search` 读到的内容，以命令行为准。 |
| `--lose-device FRAME` | 命令行，仅无头 | 在该帧之前拿走 GPU 设备，用来测试恢复。 |

## 脚本能用什么

- **WebGPU**：引擎渲染器用到的调用。包括缓冲、纹理（含 BC、ETC2 和 ASTC 4x4）、采样器、立即或异步创建的渲染管线、渲染通道、复制、时间戳查询、用于读取的 `mapAsync`、错误作用域、`uncapturederror` 和 `device.lost`。
- **一块画布**：与窗口一样大，支持 `getContext('webgpu')`。无头运行时画到离屏图片。
- **网页环境**：`requestAnimationFrame`、定时器、`performance`、读取 `--assets` 文件的 `fetch`、支持 PNG 和 JPEG 的 `createImageBitmap`、`URL`、`Blob`、指针、鼠标、滚轮和按键事件、`navigator.getGamepads()`、`matchMedia`，以及存在游戏存档目录里的 `localStorage`。

没有实现的调用会抛出 `NotSupportedError` 并写明名字，不会悄悄跳过。设备丢失时，还没完成的 Promise 都会有结果，`WebGPURenderer3D.restoreDevice()` 可以换新设备继续画。

## 限制

- 没有计算着色器、存储纹理、间接绘制、渲染包、遮挡查询和模板操作，引擎目前不用它们。`mapAsync` 只能读，不能写。
- 没有 2D 画布上下文、HTML 元素、声音、指针锁定、全屏、Worker 和文字输入。文字和菜单需要用 World3D 画。
- 图片支持 PNG 和 JPEG，边长不超过 4096。需要转码的 KTX2 文件无法加载，因为转码器运行在 Worker 里。
- 只支持 D3D12、Vulkan 和 Metal，GL 层会拒绝这样的场景。
- `play3d` 用 WebGL2 绘制，所以 Play 游戏仍用宿主自带的渲染器。
- 模块里不能在函数外使用 `await`，请放进 `start`。
- 只有 GPU 以纳秒计时的设备才提供时间戳查询。
- 宿主不保存编译好的管线。Metal 由系统保存；D3D12 每次启动可能都要重新编译。

## 检查

```text
node --test runtime-sdk/desktop/webgpu/webgpu.test.mjs
node runtime-sdk/desktop/webgpu/verify.mjs --host <egret-desktop> --esbuild <esbuild> --backends metal --out checks
node runtime-sdk/desktop/webgpu/compare.mjs --host <egret-desktop> --scene packed --playwright <playwright> --browser <Edge or Chrome> --time-frames 400 --out compared
```

`verify.mjs` 不开窗口，检查 WebGPU 与网页环境的返回值、输入、两次画面是否一致、设备丢失、改变大小，以及长时间运行后 GPU 对象数量是否不变。`compare.mjs` 让宿主和无头浏览器画同一个包，写出两张图、放大八倍的差异图和耗时。

## 测得的结果

2026-12-30 在 Apple M4 Pro 上测量，当时机器上还有其他工作；对照为无头 Edge 159。每帧耗时量两遍，表中两次都列出；内存只读了一次。

| | 宿主 | Edge |
| --- | --- | --- |
| 庭院场景，1280 × 720：一帧的脚本时间 | 1.4 和 2.0 毫秒 | 0.9 和 0.7 毫秒 |
| 其中本机 WebGPU 工作 | 0.8 和 1.1 毫秒 | 在另一个进程 |
| 2,000 次独立绘制：脚本时间 | 4.5 和 4.6 毫秒 | 3.6 和 3.2 毫秒 |
| 10,000 次独立绘制：脚本时间 | 15.7 和 16.3 毫秒 | 10.3 和 11.0 毫秒 |
| 其中本机 WebGPU 工作 | 6.4 和 6.3 毫秒 | 在另一个进程 |
| 首帧，着色器从未编译过 | 1.05 至 1.13 秒 | 3.07 至 3.26 秒 |
| 首帧，系统已有着色器缓存 | 0.39 秒 | 0.40 秒 |
| 庭院场景的内存，含 GPU | 569 MB | 733 MB |

一个通道里的绘制打成一整块数据交给宿主，所以 10,000 次绘制只需 116 次本机调用。脚本本身与 Edge 一样快，其余时间是 wgpu 在检查和编码命令，Edge 把这部分放在 GPU 进程里。

庭院画面共 921,600 个像素，其中 54 个不同，最大相差 5（满值 255）。关掉阴影、后期、雾、人物和物体后，没有一个像素不同。只关掉阴影时，最大相差 1。原因很可能是两边用不同的编译器（naga 和 Tint）翻译 WGSL，舍入会有出入；这是推断，没有追到具体指令。

没有运行过 D3D12、Vulkan、有人操作的窗口，以及 Windows 显卡。
