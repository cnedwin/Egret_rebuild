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
| `--audio-out mix.wav` | 命令行，仅无头 | 逐帧录制原生混音。 |
| `--lose-device FRAME` | 命令行，仅无头 | 在该帧之前拿走 GPU 设备，用来测试恢复。 |

## 脚本能用什么

- **WebGPU**：引擎渲染器用到的调用。包括缓冲、纹理（含 BC、ETC2 和 ASTC 4x4）、采样器、立即或异步创建的渲染管线、渲染通道、复制、时间戳查询、用于读取的 `mapAsync`、错误作用域、`uncapturederror` 和 `device.lost`。
- **一块主画布**支持 `getContext('webgpu')`。画布像素尺寸和窗口尺寸分开设置，无头运行时截取画布。
- **网页环境**：`requestAnimationFrame`、定时器、`performance`、读取 `--assets` 文件的 `fetch`、支持 PNG 和 JPEG 的 `createImageBitmap`、`URL`、`Blob`、指针、鼠标、滚轮和按键事件、`navigator.getGamepads()`、`matchMedia`，以及存在游戏存档目录里的 `localStorage`。

没有实现的调用会抛出 `NotSupportedError` 并写明名字，不会悄悄跳过。设备丢失时，还没完成的 Promise 都会有结果，`WebGPURenderer3D.restoreDevice()` 可以换新设备继续画。

## 按段读取打包文件

在 `start` 里调用 `const r = await fetch('tiles.bin', { headers: { Range: 'bytes=0-79' } })`。如果 `--assets` 下的文件至少有 80 字节，应收到 `r.status === 206`，且 `r.headers.get('Content-Range')` 为 `bytes 0-79/` 后接文件总字节数。宿主只把这一段交给脚本，用 `await r.arrayBuffer()` 读取。

每次只能请求一个字节范围，也支持 `bytes=80-` 和 `bytes=-4`。结束位置超出文件时截到末尾。范围无效、没有可读字节或一次请求多段返回 416，文件不存在返回 404，未传 `Range` 时成功读取返回 200。宿主不联网。中止请求会停止脚本等待，磁盘读取可能仍在进行。

## 在 Worker 中运行导航

入口从 `@egret/engine/world3d` 导入 `serveNavigation3D`，调用 `serveNavigation3D(self)`。把入口和依赖打成一个经典脚本（IIFE），以 `navigation.js` 放到 `--assets` 下。浏览器示例里的模块地址不能直接使用。

```js
import { createTiledNavMesh3D } from '@egret/engine/world3d';

async function openNavigation() {
  const response = await fetch('navigation.js');
  if (!response.ok) throw new Error('Cannot load navigation.js');
  const url = URL.createObjectURL(new Blob([await response.text()], { type: 'text/javascript' }));
  let worker;
  try {
    worker = new Worker(url);
    const mesh = createTiledNavMesh3D({ port: worker });
    return { mesh, dispose() { mesh.dispose(); worker.terminate(); } };
  } catch (error) {
    worker?.terminate();
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}
```

在 `start` 里调用 `await openNavigation()`。添加地形后，先用 `mesh.update(focus)` 设置关注位置，再通过 `mesh.whenLoaded().then(() => mesh.requestPath(a, b))` 发起寻路。等待加载和寻路期间，每个动画帧都要继续更新网格。过早请求可能只得到部分路径。固定步长下，用短间隔定时器紧密轮询可能在 Worker 应答前就超时。寻路完成后检查 `mesh.stats.mode === 'worker'`，确认没有退回主线程。

退出场景时调用返回对象的 `dispose()`。释放导航网格不会自动终止 Worker。

最多同时运行八个使用 Blob 的经典 Worker。可以用 `postMessage` 传递类型化数组。转移 `ArrayBuffer` 成功后，发送方的缓冲区会分离。Worker 里没有页面、GPU、`fetch` 和 `importScripts`。

## 用鼠标转动相机

启动时先读 `document.hasFocus()`，随后监听窗口的 `focus` 和 `blur`。窗口可见时也可能在后台，`canvas.focus()` 只能选择输入目标。无头脚本从有焦点的状态开始，不能用它验证真实窗口是否在前台。

窗口有焦点时，在按下鼠标时调用 `await canvas.requestPointerLock()`，处理请求被拒和 `pointerlockerror`，无头运行也会失败。仅当 `document.pointerLockElement === canvas` 时，从一种移动事件读取 `movementX` 和 `movementY`。宿主会累加两次派发之间的相对位移。在 `document` 上监听 `pointerlockchange`。窗口失焦、按 Escape 或调用 `document.exitPointerLock()` 都会解除锁定。按 Escape 后要等下一次按下鼠标才能重新锁定。

## 切换全屏

先检查 `document.fullscreenEnabled`。窗口可见且有焦点时，`await canvas.requestFullscreen()` 会让主画布在当前显示器上进入无边框全屏。在 `fullscreenchange` 事件中检查 `document.fullscreenElement === canvas`，同时处理请求被拒和 `fullscreenerror`。无头运行不能进入全屏。

调用 `await document.exitFullscreen()` 退出。按 Escape 会退出全屏并解除指针锁定。失焦时解除指针锁定，窗口模式由系统决定。其他快捷键由游戏绑定。

## 排查启动长帧

Windows 上的 DX12 和 Vulkan 实窗可以在选设备时显示带游戏标题的临时加载画面。脚本仍在页面线程解析和运行。画布就绪后，播放器可在加载期间提前配置窗口表面。临时画面不接收游戏输入，不额外推进游戏，也不计作游戏帧。原有的加载回调和计时照常运行。主画布写入并首次提交到窗口后撤下临时画面。如果游戏就绪三秒后主画布仍未成功提交到窗口，播放器会让出窗口以便等待输入的游戏继续。使用控制通道时保留原有的后台窗口策略。

离屏没有显窗开销。Windows 显式选择 DX12 或 Vulkan 时，选设备和解析脚本可并行。自动选择仍按原顺序尝试各后端。跳过加载界面的游戏仍要[主动预绘首帧](world3d-app.md)，才能提前上传自己的场景资源。请单列从进程启动到第一张实景、允许输入和声画就绪的时间。只看就绪后的帧间隔会漏掉这笔开销。

用同一份场景、相同的输入、后端和窗口尺寸交错比较，分别记录首次运行和重复运行。不要在对照中途更换程序目录或清空缓存。WebGPU 播放器的 `--report` 报告包含以下信息。

- `startupMs` 下的 `beforeReveal`、`afterReveal`、`loadingCard`、`firstPresent` 和 `loadingCardEnd` 是进程启动后的毫秒时点。没有执行的阶段可以缺省。显窗返回和窗口提交都不能证明屏幕已经显示该帧。
- `parallelParse`、`gpuOpen`、`prepareSurface`、`preparePipeline`、`readyToDraw` 是各段耗时。选设备和解析可能重叠，不可相加。`readyToDraw` 从宿主就绪算到首次就绪回调开始。
- `frameIntervalsMs` 按原顺序保留前 8192 个间隔，`intervalMs` 汇总整个运行。窗口在就绪前有过回调时，首项会跨过就绪边界。离屏第 i 项从第 i 帧起点算到下一帧起点，索引从零开始。
- 设置 `--report` 且没有交互控制通道时，`webgpu.beforeFrame` 给出就绪后首帧、最大帧前提交、跨显窗间隔及最慢的 16 个回调间隔。用 `intervalIndex` 与原始间隔关联，`frame` 为结束端帧号。`crossedShowWindow` 只记录宿主显窗调用，不确认物理呈现。`pacedSleepMs` 只含离屏主动等待。`timerMs` 含回调及其微任务，计入 `pumpMs`。`timerSamples` 保留前八次，最长值覆盖全部回调。`pageTurnMs` 也可能含异步回包。原生调用与计时器可能重叠。`writtenBytes` 是桥收到的数据大小，可能含填充。 帧号从 0 开始，窗口的 `windowPresents.recent.frame` 则从 1 开始。
- 离屏固定步的 `fixedStepWaitMs` 汇总每帧推进虚拟时钟前等待后台结果的耗时。第 i 帧的等待仍包含在前一个真实间隔里。不要扣掉它，也不要把固定步的耗时当成交互帧率。

普通时钟、限速、无控制会话的 WebGPU 离屏播放器在上一帧结束后，若离下个截止时间还剩至少 1 毫秒，会先处理至多一个已经到期的定时器，再等待剩余时间。`beforeSleepTimerId` 记录该次调用，耗时已计入 `timerMs` 与帧间隔。原有的到期检查仍会执行。回调若安排了新的短延迟任务，且在截止时已到期，两者可能在同一次动画回调前执行。实窗、固定步和不限速回放沿用原有调度。

在可交互的 Windows 桌面上，为 `runtime-sdk/desktop/webgpu/verify.mjs` 增加 `--startup-window` 可检查窗口交接。该选项会显示真实窗口。默认离屏用例检查静态预绘、后续按键、计数及原始间隔和汇总是否一致。

### 按键耗时与后台存档

普通时钟桌面 WebGPU 提供可选的 `EgretDesktop.saveCommitAsync(key, value, expected)`。旧版、固定步和其他宿主须先检测方法是否存在。旧同步读写接口继续可用。一个存档会话有未完成的后台提交时，不要混用同步接口。此时同步读取返回 `save-pending` 错误，写入和删除返回 false，避免主线程等待同一把锁。

`expected` 是 1 至 8 对不重复的 `[槽名, 旧字符串或 null]`，必须包含目标。null 表示该槽必须不存在，空字符串表示已存在空值。键名为 1 至 256 个 UTF-16 码元，值为不超过 1 MiB 的 UTF-8 文本。仅使用有效 Unicode。单会话最多 8 份在途请求，合计最多 8 MiB，含序列化后的条件。优先串行提交并保留上一份已确认的版本。

```js
const result = await EgretDesktop.saveCommitAsync("next", snapshot, [
  ["current", previous], ["next", oldNext]
]);
if (result === "saved") markDurable();
```

后台线程在同一把锁内核对旧值、写入临时文件、同步文件、原子替换并重开读回。只有 `saved` 确认成功。遇到 `conflict` 应重新读取槽位并处理并发修改。遇到 `failed` 时替换可能已发生，请保留最后确认的状态，重试前先核对磁盘内容。等锁争用消失后再同步恢复，例如在下次加载时处理。不要在回执回调里同步读档。`invalid` 表示输入无效，`busy` 表示队列容量不足。禁止提前显示成功。停止依赖失败快照的后续提交。正常退出前，请等待游戏自己的提交链完成。宿主关闭会等已接收的请求结束。队列关闭后，末笔回执中新发起的提交返回 `failed`。每笔后台请求从提交起有三秒时间获取所需的文件锁，包含排队时间。超时会在写入前返回 `failed`。一旦获得事务锁，即使关闭时需要等待，也会完成写入核验。末笔回执显式调用 `EgretDesktop.fail` 也会使本次运行报告失败。进程被强行终止时仍可能丢失尚未确认的进度。

离屏 `--report` 无交互控制时，`webgpu.beforeFrame.keyFrames` 保留前 256 个有脚本按键的帧，另记总数 `keyFrameCount` 与分派累计时间最高的帧 `longestKey`。用结束帧 `frame` 和原始数组下标 `intervalIndex` 对齐。`dispatch.inputMs` 包含按键分派和日志，`audioAdvanceMs` 单列。同步存储读写删和微任务可能嵌套在 `keyDispatchMs` 中。文件阶段也属于存储调用，不要重复求和。`webgpu.saveCommits` 汇总后台回执与耗时，`maxReplyMs` 包含排队和等待主线程轮询，`shutdownWaitMs` 单列退出等待。

## 检查窗口呈现和声音

仅窗口模式的报告包含 `webgpu.windowPresents`。它统计 `queue.present` 调用总数（`calls`）、画布更新后首次呈现次数（`fresh`）、重复呈现次数（`repeats`）和就绪前调用次数（`beforeReady`）。更换或清空画布纹理，或向当前画布纹理渲染、写入或复制数据，即使像素相同也算更新。获取窗口表面失败时不计呈现。

`recent` 最多保留最近 256 次调用的编号（`call`）、循环帧（`frame`）、最近一次画布更新对应的帧（`sourceFrame`）和是否重复（`repeated`）。场景就绪前的帧号为 `null`。这些计数无法确定 GPU 完成或显示器实际显示的时刻。

把 WAV 文件放到 `--assets` 下，在桌面脚本中调用 `EgretDesktop.audioPlay('signal.wav', 0, 0, true, 1, 0)` 即可循环播放。返回的正数是这一路声音的编号。窗口最小化或系统报告窗口被遮挡时，宿主暂停声音。

```text
egret-desktop --scene packed --headless --fixed-step --frames 60 --audio-out mix.wav --report mix.json
```

宿主每帧录制一个帧间隔的游戏原生混音，最多 20 分钟，格式为 48 kHz、双声道、16 位 PCM。场景每秒 60 帧时，上述命令录制 1 秒。在报告中确认 `audio.output` 为 `capture`，再检查 `audio.capture` 的 `frames`、`audibleFrames` 和 `truncated`。

## 控制开发版播放器

自动回放输入、检查帧和采集画面时，请使用可信源码目录和配套的开发版宿主。在仓库根目录执行 `node runtime-sdk/desktop/control.mjs --host <player> --scene <prepared-dir> --out <new-dir> --fixed-step --audio`。输出目录须为场景外的新目录。`node Wing/bin/egret-wing.mjs player` 接受相同的参数和命令。播放器完成第 1 帧后暂停，每行发送一个 JSON 对象。

在窗口模式验证前台按键时用 `keyFocused`，推进后按 `keyId` 查 `report.controlKeys.recent`。失焦可能使已排队的按键失效。还要核对游戏状态，后台和无头回放继续用 `key`。在计时区间外读取最终报告。

```jsonl
{"op":"input","action":"tap","value":"200:120"}
{"op":"advance","frames":4}
{"op":"screenshot"}
{"op":"check","expect":{"frame":5}}
{"op":"inspect"}
{"op":"stop"}
```

如需显示窗口，将 `--fixed-step --audio` 替换为 `--mode window`。可见的后台窗口可以接收输入，无人值守建议使用无头模式。`record` 和 `endRecord` 生成 AVI 和 PNG，无头混音单独保存为 WAV。检查 `ok`、截断标记和退出码。无法取得的计数为 null，暂停和采集开销会影响运行速度。实际送显时间与扬声器输出需另验。

## 在 World3D 上显示 Play 界面

等主画布的 WebGPU 渲染器创建成功，再调用 `const menu = await showMenu(onContinue)`。窗口里同时可以有一层透明 Play 界面。它借用世界的设备，界面静止时仍能保留上一次提交的画面。宿主在呈现和截图时合成两层，不需要把界面画回场景。

```js
import { play } from '@egret/engine/play';
import { createSkinUi } from '@egret/engine/web/skin';

export async function showMenu(onContinue) {
  return play({
    width: 800, height: 480, fit: 'expand',
    transparent: true, backend: 'webgpu', audio: false,
    renderMode: 'on-demand',
    setup(game) {
      const ui = createSkinUi(game);
      const root = ui.screen();
      ui.button({ in: root, centerX: 0, centerY: 0, width: 260, height: 72,
        text: '继续 / Continue', onTap: onContinue });
      ui.input({ in: root, centerX: 0, centerY: 100, width: 280, height: 60, maxLength: 20 });
    }
  });
}
```

- 使用 `transparent: true`，省略 `parent` 和 `canvas`。原生叠层铺满窗口，省略适配方式时也采用 `expand`。保持窗口本身的方向，不用 `wholeScale`。启动时按屏幕密度和约 550 万像素的界面预算选择倍率，手动指定的 `pixelRatio` 优先。窗口变大时重新布局，倍率维持启动值。
- 先解锁鼠标再打开菜单。按下时命中的控件接收这次操作，空白区留给世界。文本框在界面上显示预编辑内容，确认后一次写入。编辑时按键由输入框处理。原生编辑支持在末尾输入和退格，系统候选窗位置用窗口实测。
- 用 `await menu.dispose()` 关闭界面后再开下一层，最后释放三维场景。主设备丢失后，关闭旧界面并在新设备就绪后重新打开。文字需要配套宿主和重新打包的引擎。使用验证脚本 `runtime-sdk/desktop/webgpu/verify.mjs` 的 `--overlay-only` 单独测试重开、点按、中文、静止底图和关闭后的像素。

## 绘制文字标签

主画布继续使用 WebGPU。在场景脚本里，用 `new OffscreenCanvas(width, height)` 或独立的 `document.createElement('canvas')` 创建小型 2D 文字层。

```js
function makeLabel() {
  const label = new OffscreenCanvas(256, 64);
  const ctx = label.getContext('2d');
  ctx.font = 'bold 34px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f0a830';
  ctx.fillText('白鹭 Egret', 128, 32);
  return label;
}
```

将 `makeLabel()` 返回的画布记作 `label`，用 `device.queue.copyExternalImageToTexture({ source: label }, { texture }, [256, 64])` 上传到 256 × 64 的 RGBA8 纹理。文字使用直通 RGBA，字形边缘有半透明像素。直接复制到不透明画布而不做混合，边缘可能出现锯齿。请使用开启透明混合的材质，或先在文字层填上不透明底色。

- 单边不超过 4096，面积不超过 1,048,576 像素。给宽或高赋值会重置像素和绘制状态。将一边设为零可以释放像素缓冲。
- 使用已安装的字体，字号为 1 到 512 px，可设置字重和斜体。每行最多 4096 个 UTF-16 码元。`measureText` 和 `fillText` 复用宿主的字体回退。基线支持 top、middle、alphabetic 和 bottom。
- 支持纯色填充（十六进制、数值形式的 `rgb()` 或 `rgba()`）、`globalAlpha`、`save`、`restore`，以及使用整数像素矩形的 `fillRect`、`clearRect` 和 `getImageData`。文字支持 `setTransform(d, 0, 0, d, x, y)` 正等比缩放和平移。路径、旋转、错切、描边和 `drawImage` 不可用。
- `await createImageBitmap(label)` 复制像素。`label.transferToImageBitmap()` 从 OffscreenCanvas 转移像素，留下空白图层。位图用完后调用 `close()`。

## 处理中文输入

在主画布上自绘输入框时，让可见窗口和画布获得焦点，再调用 `canvas.setTextInput({ x, y, width, height })`。光标矩形以画布左上角为原点，单位为 CSS 像素，宽高须为正。再次调用可以移动候选窗锚点。

监听 `compositionstart`、`compositionupdate` 和 `compositionend` 显示预编辑文字。更新事件的 `selectionStart` 和 `selectionEnd` 按 UTF-16 码元计。仅在 `input` 事件中插入确认后的 `event.data`，避免重复插入。在 `beforeinput` 中调用 `preventDefault()` 可拒绝插入。按键事件的 `isComposing` 表示正在组字。普通按键仍由游戏处理。

切换输入框前调用 `canvas.setTextInput(null)`。失焦、隐藏和关闭窗口也会取消预编辑，回到输入框时重新开启。

## 限制

- 没有计算着色器、存储纹理、间接绘制、渲染包、遮挡查询和模板操作，引擎目前不用它们。`mapAsync` 只能读，不能写。
- 没有 HTML 表单和浏览器 Web Audio，控件由场景绘制。
- 图片支持 PNG 和 JPEG，边长不超过 4096。KTX2 的 Basis 转码器需要在 Worker 里调用 `importScripts` 和 `fetch`，这类文件仍需在打包前转换。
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

`verify.mjs` 默认不开窗口，检查 WebGPU 与网页环境的返回值、输入、两次画面是否一致、设备丢失、改变大小，以及长时间运行后 GPU 对象数量是否不变。`compare.mjs` 让宿主和无头浏览器画同一个包，写出两张图、放大八倍的差异图和耗时。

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

上表只涵盖 Metal。改进资源回收前，Windows 无头测试中 D3D12 和 Vulkan 都通过了单次设备丢失恢复，都未通过连续丢失 80 次的检查。D3D12 再申请设备时报内存不足。Vulkan 的进程私有内存从 1179 增至 1493 MiB。

宿主改为在设备丢失时释放相关视图和纹理后，在 NVIDIA GeForce RTX 5090 Laptop GPU（621.47）上用调试版复跑同一项 40 帧恢复检查。两种丢失次数分别运行，各自记录进程结束前的私有内存，要求增量小于 128 MiB。

| 后端 | 丢失 1 次 | 丢失 80 次 | 变化 |
| --- | --- | --- | --- |
| D3D12 | 1726.6 MiB | 1578.1 MiB | −148.5 MiB |
| Vulkan | 1279.2 MiB | 1193.5 MiB | −85.7 MiB |

两后端均通过。各后端两次截图逐字节一致，存活资源计数一致，没有仍在等待队列完成的设备。这一项不衡量内存峰值。运行 Windows 全套检查时给 `verify.mjs` 加上 `--backends dx12,vulkan`。

后续用相同显卡和最终调试构建运行完整脚本，D3D12 和 Vulkan 各通过 7 项。该轮连续 80 次和单次设备丢失的进程私有内存差值分别为 −11.63 MiB 和 +39.16 MiB，均低于 128 MiB。两后端在 60 帧和 1200 帧结束时记录的存活对象数均为 407 和 405。短期强制丢失测试不能代替游戏长时驻留观察。

另一次 12 帧无头测试中，两后端都从自制文件读取了 64 MiB 的单段数据，收到 206 并逐字节核对一致。越界请求返回 416。Worker 发回 16 个瓦片和一条完整路径。这次测试未解码或绘制 4K 纹理。

每秒 60 帧时，两后端各录制了 60 帧单频信号和 60 帧静音，生成的两组 1 秒 WAV 文件分别逐字节一致。指针锁定和全屏使用模拟窗口验证。

在同一块 Windows 显卡上，两后端直接上传 256 × 64 中文标签和上传快照后，各自读回的 65,536 字节都与原图一致。两张 300 × 150 的主画布截图也相同。另在 640 × 360 主画布使用深色实底合成，两个后端的截图一致。1,179 个半透明边缘像素产生 222 种中间色，逐通道数值符合预期。另一次无头输入回放中，两后端都收到 6 条预编辑和提交命令。输入框分别收到一次“你好”和“，”，取消的“ming”未插入。实体键盘、系统候选窗、鼠标、手柄、显示器和扬声器播放仍需在交互窗口里另测。
