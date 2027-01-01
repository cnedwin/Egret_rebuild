# 一次调用启动 World3D 游戏

[English](../../en/docs/world3d-app.md) | 简体中文

本页介绍大多数 3D 游戏原本各自实现的部分：启动、用代码拼模型、画面上的标签，以及性能读数。

`createWorld3DApp` 在一个画布上启动 3D 游戏：选择后端，在 World3D 宿主上创建 Engine，按画质创建渲染器，运行帧循环，并在帧率偏低时降低绘制分辨率。`@egret/engine/webgl2/world3d` 和 `@egret/engine/webgpu/world3d` 都导出它。

使用自己创建的渲染器并只保留一个 Play 时钟时，可以使用 [play3dAttached](play3d.md)，而不是再创建一个 World3DApp 循环。它借用画布、场景和相机，保留游戏的渲染器配置。

**验证记录。** Node 检查覆盖后端选择、画质预设和分辨率控制。早期软件 WebGL2 验证覆盖了后端回退、几何合并、标记、统计读数和覆盖层合成。随后在 Windows Edge 157（RTX 5090 Laptop GPU）和 Fold7 Chrome（Adreno 830）上，使用 WebGPU 与 WebGL2 验证了应用启动、暂停、尺寸调整、销毁、屏幕标记、蒙皮重定向和实例范围变化。

基线 `c049bc38` 的真机测试发现，WebGPU 在 128 × 65 渲染目标上选中了第九盏点光源，画面中却缺失这盏灯。Windows 同机全目标像素对照确认，同一光源走直接照明时可以正常照亮。128 × 64 对照与 WebGL2 两种尺寸均正常。按片元坐标计算分块行后，两台设备 128 × 65 画面的 33,280 个 RGBA8 字节全部与直接照明一致。结论覆盖本次采样场景的像素与生命周期。

## 用法

```js
import { createWorld3DApp } from '@egret/engine/webgl2/world3d';
import { Scene3D, createPerspectiveCamera3D } from '@egret/engine/world3d';

const app = await createWorld3DApp(canvas, {
  storedQuality: save.quality,
  onError: error => showTrouble(error),
  onDeviceLost: () => showNotice('正在重新启动显卡设备。'),
});
const scene = new Scene3D();
const camera = createPerspectiveCamera3D({ fov: 60 });
scene.addChild(camera);
app.show(scene, camera, { onUpdate: (seconds) => game.update(seconds) });
```

`app.show` 替换当前显示的内容并启动循环，屏幕每显示一帧就画一次：和 [`play`](play.md#限制帧率) 不同，它没有 `frameRate`。`app.stop()` 和 `app.start()` 暂停和恢复。`app.dispose()` 结束循环、视图、渲染器和 Engine。

## 在加载时绘制一张静态画面

如果第一次交互因资源上传而卡顿，可以在启动循环前先画一次开场画面。`@egret/engine/webgpu/world3d` 和 `@egret/engine/webgl2/world3d` 都导出 `prepareFirstFrame3D(renderer, scene, camera, signal?)`，返回 `Promise<boolean>`。未调用它的游戏沿用原有启动流程。

应用负责加载资源、摆好角色姿势，并设置灯光、相机和效果。下面的例子使用透视相机，传入开场时要用的像素比。用这个函数替代上面的首次 `app.show` 调用。在它执行完毕前，保持渲染器、场景和相机由它独占。

```js
import { prepareFirstFrame3D } from '@egret/engine/webgpu/world3d';

async function openScene(app, scene, camera, pixelRatio, onUpdate, signal) {
  if (signal?.aborted) return false;
  const renderer = app.renderer;
  renderer.resizeToDisplaySize(pixelRatio);
  const { width, height } = renderer.renderSize ?? renderer.canvas;
  if (!width || !height) return false;
  camera.aspect = width / height;
  const drawn = await prepareFirstFrame3D(renderer, scene, camera, signal);
  if (!drawn || signal?.aborted) return false;
  app.show(scene, camera, { onUpdate });
  return true;
}
```

- 只需预热着色器时，直接调用 [`renderer.preparePipelines(scene, camera)`](world3d-webgpu-pipeline-warmup.md)，不会绘制画面。预绘函数会先等待这一步完成。即使设备不支持预热而返回 `false`，函数仍会尝试向画布绘制一次。
- 这次实际绘制可能上传几何体和纹理、改变画布与时序效果的历史数据、调用渲染钩子并更新计数器。预绘函数不启动游戏循环，也不推进游戏时钟。渲染钩子中不要执行模拟、消费输入或改变游戏进度。
- WebGL2 只确认绘制已提交。WebGPU 还会等待 `device.queue.onSubmittedWorkDone()`，其中可能包含同一队列之前提交的工作。两者都无法确认玩家何时看到了画面。
- 可传入 `AbortSignal` 取消。绘制前若已取消或设备已更换，函数跳过绘制并返回 `false`。渲染器拒绝绘制时也返回 `false`。等待队列完成后，只有请求仍有效且设备没有更换，函数才返回 `true`。取消无法撤销已提交的工作。预热、绘制或队列报告的错误会使 Promise 拒绝，由调用方处理。

失败时可以保留加载界面或提供重试。应对照从启动到首次响应输入的用时，并检查后续帧。额外绘制可能延长加载时间，后续资源或配置变化也可能再次引起卡顿。

## 分帧准备首个视角

需要显示加载动画时，可以在小块 CPU 工作之间调用 `await yieldPreparationFrame3D(signal)`。两个 World3D 网页入口都导出此函数。它等待下一次动画回调，再排入一个任务，避免多个零延时定时器在桌面端同一轮执行。它不会抢占正在运行的函数，也不保证画面已经送显。动画被暂停时它会等待。退出场景时请中止请求并处理拒绝。

WebGPU 的 `WebGPURenderer3D.prepareSceneGeometry` 可以在首次绘制前分批填充顶点及索引缓冲。用首个视角的真实几何体，保持场景、相机、姿势及布局稳定，保留原先的管线预热和实际预绘。

WebGPU 的 `preparePipelines` 也会为需要生成多级纹理的普通二维材质贴图，按实际格式预编译生成管线。编译成功后仍需分帧采样真实贴图，并在加载结束前确认预览完成。只有准备次数，没有成功采样数时，不能认定贴图已经上传。

```ts
// renderer 为 WebGPURenderer3D。让加载动画独立绘制。
await renderer.prepareSceneGeometry(scene, camera, {
  budgetMs: 2, maxBytesPerSlice: 2 * 1024 * 1024, maxPerSlice: 16, signal
})
```

- 上例是默认软预算。每片可用 0.25 至 16 毫秒、正整数个字节和 1 至 64 个布局。超出任一预算后在下一片继续。单个几何体或布局仍可能超过预算。可用 `yieldFrame` 注入返回 Promise 的帧边界，必须保证可取消且不会一直阻塞。
- 准备过程可以刷新矩阵和包围体，会考虑潜在投影和实例布局，可能准备多于最终可见的几何。不会推进游戏、绘制画面、运行绘制钩子或预热材质贴图、实例数据及附加视图。完成时不等待 GPU 空闲。
- 取消、设备变更或准备失败会拒绝 Promise。已准备的缓冲仍由原几何体管理，按正常生命周期释放。设备恢复后重新准备。保留 WebGL2 的 `prepareGeometries` 显式清单路径。
- 应同时比较加载时间、累计上传字节、最慢帧、入场后第一次操作和显存。若额外开销超过收益，缩小预热范围或跳过此步骤。

## 后端

`backend` 为 `webgl2` 或 `webgpu`。不传时由地址决定：`?backend=webgpu` 请求 WebGPU，其他情况用 WebGL2。请求了 WebGPU 但浏览器没有提供适配器时，改用 WebGL2 绘制，`app.fellBack` 为 true。读取 `navigator.gpu` 抛错、适配器或渲染器的设备各自在三秒内没有给出，或者 WebGPU 渲染器在取得画布之前失败（设备被拒绝，或画布没有给它上下文）时也是如此。渲染器取得画布之后的失败就是这次调用的失败，因为那个画布已经不能再交给 WebGL2。自己创建渲染器的页面可用 `pickWorld3DBackend(query, fallback)` 得到相同的选择。

## 画质

`quality` 为 `low`、`medium`、`high` 或 `auto`（默认）。`auto` 依次读取：

1. 地址中的 `?quality=`；
2. `storedQuality`，玩家之前的选择；
3. 软件渲染或粗指针设备从 `low` 起步。其余设备报告的内存不超过 4 GB 时从 `medium` 起步，否则从 `high` 起步。画布和视口尺寸都不参与选择档位。兼容保留 `shortSide` 参数并忽略其值。

把 `softwareRenderer` 提示设为 `isSoftwareRendered3D()` 时，`pickWorld3DQuality(hints)` 给出同样的结果；应用会替你查询。

| 画质 | 像素比 | 画布抗锯齿 | 阴影 | 后期处理 | 场景边缘 |
| --- | --- | --- | --- | --- | --- |
| `low` | 1 | 关 | 关 | 关 | 无 |
| `medium` | 1.5 | 开 | 开，2048 图集 | 泛光 | FXAA |
| `high` | 2 | 开 | 开，4096 图集 | 泛光和环境光遮蔽 | 多重采样，最多 4 个采样 |

`WORLD3D_QUALITY_PRESETS` 是这张表；其中的 `msaa` 和 `fxaa` 字段决定最后一列。`app.setQuality(quality)` 应用另一行的阴影、后期处理、场景边缘和像素比。画布抗锯齿和阴影图集尺寸在创建渲染器时确定；画布多重采样只在后期处理关闭时生效。`high` 对后期处理的场景做多重采样，几何边缘保持清晰，而 FXAA 会让边缘变糊，因此 `high` 关闭 FXAA。`medium` 保留 FXAA：4 采样的半浮点场景约占单采样场景四倍的显存，而 `medium` 面向内存不超过 4 GB 的电脑。设备不提供多重采样格式时，`high` 按单采样绘制并改用 FXAA，`renderer.info.postSamples` 保持为 1。启动后游戏仍可自行设置 `renderer.postProcess` 的其他字段。

### 运行中自动调档

标准 `createWorld3DApp` 与浏览器 `play3d` 循环默认生效，无需配置。设备信息决定起始档，`app.quality` 返回当前档位。应用用实际绘制帧之间的显示时间间隔采样，游戏倍速不影响判断。暂停、页面隐藏、时钟重新计时、切换场景或设备丢失导致无法绘制时，中断本次统计。手动推进游戏时间不会切换档位。

| 浏览器环境 | 绘制压力持续使帧率低于 45 帧/秒后降一档 | 分辨率比例恢复到 1 且持续达到 57 帧/秒后升一档 |
| --- | --- | --- |
| 桌面浏览器及使用网页渲染的桌面客户端 | 3 秒 | 8 秒 |
| 粗指针设备或移动 Apple WebKit | 2 秒 | 10 秒 |

按完整时间窗口判断，表中阈值不代表帧率承诺。自动分辨率与细节轮流调整。应用把 `play3d` 独立时钟中的输入处理和模拟耗时计入更新成本。大多数帧仅更新就已用完 60 Hz 的帧预算时，两者保持不变，除非另有独立 GPU 超时证据。单独记录 CPU 提交时间。压力期间，应用可通过已有渲染器每秒最多请求两次异步 GPU 采样。缺失、过期或计时中断的结果不作为 GPU 证据。

负载混合、计时不确定或帧率持续达到 45 但低于 54 帧/秒时，应用可单独将场景绘制比例试降 0.1。后续两个窗口的平均帧耗时至少改善 5% 才保留调整，否则恢复原比例并暂停试调 30 个窗口。此后持续严重的绘制压力仍可触发调档。切换相机或改变显示尺寸时重新统计。升档后六个窗口内又降档，会推迟 30 个窗口再尝试。软件渲染维持 `low`。设备报告的内存不超过 4 GB 时，自动选择最高为 `medium`。显示尺寸按引擎与图形设备的上限等比约束，设备恢复后重新计算上限。

在启动选项、网址或存档中指定档位会锁定画质档。`app.setQuality` 即使传入当前值也会锁档。锁档后仍可动态调整分辨率。关闭或自定义 `dynamicResolution` 时，档位交由游戏控制。自动模式下，游戏写入的阴影与后处理开关优先于预设，包括写入与当前值相同的情况。单独设置强度不会启动效果。移动原生游戏见 [RSDK](rsdk-native-full-runtime.md)。

### 查看自动调整

当后处理占完整 GPU 时间的比例超过 60%，且这类超时样本在窗口内全部 GPU 读数中过半时，应用优先把后处理试降一档。模型细节、基础预设和场景绘制比例保持不变。仍需在两个窗口内取得至少 5% 的改善。缺少分项耗时或计时失效时不会据此调整。显式设置继续优先。

在 Wing 舞台性能面板可查看基础档、绘制比例、自动后处理档和最近的调整原因。完成一个前台窗口后，应用按需提供 `qualityStats`，含平均帧间隔、CPU 更新与提交的平均耗时、可用 GPU 稀疏样本的平均耗时，以及最近一次试调的结果和前后耗时，单位为毫秒。这些时间可能重叠，不能相加。横线表示缺少读数。固定画质或中断窗口会清空快照。内置旧引擎的 Wing 只能显示已有的档位和绘制比例。预览和导出均无需修改游戏代码。

### 浏览器自动循环中的细节调整

标准 WebGL2 和 WebGPU 应用沿用上述计时窗口调整场景细节，新档位在下一次绘制时生效。无需添加循环、转换资源或配置画质。

| 已有绘制内容 | 高 | 中 | 低 |
| --- | --- | --- | --- |
| 内置模型与地形 LOD 的距离倍率 | 1 | 1.25 | 1.6 |
| 最多跳过的高精度 mip 层数 | 0 | 1 | 2 |
| 小面积静止平面反射每隔多少次调用刷新 | 1 | 2 | 4 |
| 保护区域之外的默认阴影图块边长 | 占满四分之一区域 | 最多 512 | 最多 256 |
| 泛光开启时默认层数 | 5 | 3 | 2 |

- 引擎估算模型或地形分块在视图高度中所占的比例。占比达到一半时，沿用原有细节，降到 45% 以下才解除保护。每台相机独立记录，降低绘制像素数不会缩小估算值。在 `play3d` 中，注册了 `onTap` 的对象和相机跟随的对象连同子树也会受到保护。
- 受保护的对象沿用 `Lod3D` 原有阈值和迟滞设置。其他符合条件的模型按倍率调整距离，或按其倒数调整投影尺寸。按距离选级时，首级不是简单网格的组沿用原有阈值。次视图独立选级，主视图的选择保持不变。地形沿用已有分块层级和作者指定的偏移量。
- 采用线性 mip 采样的材质贴图只跳过已有层级，跳过后短边至少保留 256 纹素。保留原图，仅在内存压力下为[可恢复的压缩纹理链](world3d-residency.md#自动管理纹理驻留)切换到更小的 GPU 分配。在自动合批前，受保护的可见网格会让其材质在本视图内保持完整采样。画布和视频贴图也保留原采样。无光照、透明、裁切、公告板、屏幕空间、透射及自定义着色材质保留原采样，最近邻过滤和大于 1 的各向异性采样也保持不变。
- 自动复用镜面要求视图与投影不变。非空场景中，只有 `hidden` 中单个可识别的 Standard 接收面且其投影包围框面积小于视图的四分之一时，才可能复用。镜面构建常规列表时最多记录 64 个节点。检测到移动、可见材质或光照变化，以及使用覆盖材质、存在无法追踪的动画内容或场景超出上限时，都要重绘。检查涵盖内置顶点属性和索引的版本、标量与颜色变化，以及背景立方体纹理的版本。修改属性数据后应调用该属性的 `touch()`，索引数据也一样。镜面只读取版本，无需扫描顶点或像素。若镜中材质采样了渲染目标，则每次重绘。可用 `mirror.invalidate()` 主动刷新观测范围之外的变化。显式写入 `mirror.interval` 后沿用指定间隔，写入 1 也生效。
- 浏览器保留初始阴影图集分配。阴影开启时，主视图从近处到受保护的可见投影物深度范围内保留原有图块精度，更远的级联仍可缩小图块。视口和级联稳定计算使用相同的图块边长。正值 `light.shadow.mapSize` 沿用原有上限，较宽的滤波范围可以保留更大的图块。显式写入 `postProcess.bloomLevels` 优先，即使与当前值相同也生效。关闭的效果保持关闭。
- 固定画质（包括调用 `app.setQuality(app.quality)`）和独立渲染器沿用原细节规则。固定低档仍可关闭阴影和后处理。界面、玩法和源资源不变。

本地构建后，可运行 `node tests/world3d/world3d-priority-browser.mjs <absolute-Playwright-index.mjs> <new-absolute-output-directory>`。脚本在无头 Edge 上读取 WebGL2 和 WebGPU 像素，检查模型、材质与镜面选择，并在桌面 `play3d` 中单独运行每次更新 38 毫秒、持续七秒的负载。需要硬件渲染且桌面配置起始档为 `high`。结果仅覆盖受测视图和更新负载。

## 绘制分辨率

固定档位和独立分辨率控制器使用以下独立策略。传入 `dynamicResolution: false` 会关闭分辨率调整。平滑后的帧率持续 1.5 秒低于每秒 45 帧时，像素比的比例下降 0.15，最低 0.6；持续 6 秒高于 57 帧时逐步回升。`app.resolutionScale` 给出当前比例，阈值是 `dynamicResolution` 的选项。自己驱动循环的页面可用 `createDynamicResolution3D(options)` 得到同样的控制器：每帧调用 `update(seconds)`，把像素比乘以返回的比例。

在移动 Apple WebKit 页面画布上，默认的 `presentationResize: 'auto'` 启用稳定的 WebGL2 画布呈现策略；自适应绘制分辨率仍然生效，并改变 `app.renderer.renderSize`，而不是强制固定场景分辨率。应用使用这个尺寸计算摄像机宽高比，包括屏幕方向变化。其他宿主可用 `presentationResize: 'stable'` 明确启用；要继续调整画布 backing 可设为 `presentationResize: 'direct'`。WebGPU 与 auto 模式的 OffscreenCanvas 不变。实际限制以及绘制尺寸不同时的额外 GPU 通道见 [World3D 渲染器](world3d.md#稳定的-webgl2-画布呈现)。


## 用代码拼模型

`createGeometryBuilder3D()` 把许多摆好位置、上了颜色的零件合成一个几何体，所以用方块拼成的卡车、一片石头都只需一次绘制。

```js
import { createBoxGeometry3D, createCylinderGeometry3D, createGeometryBuilder3D, createStandardMaterial3D, Mesh3D } from '@egret/engine/world3d';

const truck = createGeometryBuilder3D()
  .add(createBoxGeometry3D({ width: 2, height: 1, depth: 1.6 }), { position: [0, 1, 0], color: 0x4b5d3a })
  .add(createCylinderGeometry3D({ radiusTop: 0.4, radiusBottom: 0.4, height: 0.3 }), { position: [0.7, 0.4, 0.85], rotation: [Math.PI / 2, 0, 0], color: 0x1a1a1a })
  .build();
scene.addChild(new Mesh3D(truck, createStandardMaterial3D({ vertexColors: true })));
```

零件用 `position`、`rotation`（欧拉角，弧度）或 `quaternion`、`scale` 摆放，也可以直接给 `matrix`。`color` 是屏幕上看到的十六进制颜色或线性 RGB，以线性值写入顶点颜色，所以材质要设 `vertexColors: true`。`keepColors` 会乘上零件原有的顶点颜色。镜像摆放的零件，三角形仍然朝外。合成的几何体有位置、法线、颜色，所有零件都有纹理坐标时也保留纹理坐标。手写顶点颜色时，`linearColor3D(hex)` 给出十六进制颜色的线性值。

## 用距离场塑形的模型

方块互相穿插，看上去就是方块。做动物、道具、房子、植物时，可以把形状描述成平滑相连的圆润零件，由引擎生成网格：`createSdfGeometry3D(shape, options)` 把用 `sdf*` 调用搭出的形状变成一个带颜色的网格，法线平滑，零件相接处颜色自然过渡，褶皱和凹处的阴影烘焙进顶点颜色。

```js
import { createSdfGeometry3D, createStandardMaterial3D, Mesh3D, sdfCapsule, sdfEllipsoid, sdfMirror, sdfSphere, sdfSubtract, sdfUnion } from '@egret/engine/world3d';

const fur = 0xf0a040;
const body = sdfUnion([
  sdfEllipsoid([0.6, 0.5, 0.72], { color: fur }),
  sdfSphere(0.42, { at: [0, 0.55, 0.55], color: fur }),
  sdfMirror(sdfEllipsoid([0.1, 0.22, 0.06], { at: [0.25, 0.98, 0.45], rotation: [0, 0, -0.4], color: fur })), // 耳朵
  sdfMirror(sdfCapsule([0.3, -0.2, 0.3], [0.33, -0.62, 0.36], 0.14, { radiusEnd: 0.11, color: fur })), // 前腿
  sdfEllipsoid([0.2, 0.14, 0.14], { at: [0, 0.45, 0.9], color: 0xfff0dd }) // 口鼻
], { smooth: 0.1 });
const mouth = sdfSubtract(body, sdfEllipsoid([0.1, 0.03, 0.1], { at: [0, 0.37, 1.0], color: 0x6a1a1a }), { smooth: 0.02 });
const face = sdfUnion([mouth, sdfMirror(sdfSphere(0.07, { at: [0.17, 0.68, 0.9], color: 0x111111 }))], { smooth: 0.01 }); // 眼睛保持清晰
const critter = new Mesh3D(createSdfGeometry3D(face, { variation: { amount: 0.06 } }), createStandardMaterial3D({ vertexColors: true, roughness: 0.75 }));
```

零件：`sdfSphere(radius)`、`sdfBox([w, h, d], { round })`、`sdfEllipsoid([rx, ry, rz])`、用于直的肢体的 `sdfCapsule(from, to, radius, { radiusEnd })`、用于尾巴、角和头发的 `sdfSweep(points, radius, { aspect, facing, colors })`、`sdfCylinder(radius, height, { round })`、`sdfCone(bottom, top, height)` 和 `sdfTorus(radius, tube)`；`sdfField(distance, bounds, { slope, clip })` 用自己写的公式做零件（参见[角色的形状](world3d-character-shapes.md)；7.3.2 及更早的引擎没有 `sdfSweep` 和 `sdfField`）。每个零件都接受 `at`、`rotation`（欧拉角，弧度）、单一的 `scale` 和 `color`；没给颜色的零件取所在组的颜色。组合：`sdfUnion(parts, { smooth })` 在 `smooth` 的范围内把零件融成一体；`sdfSubtract(base, cuts, { smooth })` 挖掉一部分（带颜色的挖切会给挖出的面上色，比如嘴里）；`sdfIntersect(parts)` 只留共有部分（有颜色的零件给它上色，切出的面也一样；没有颜色的零件只负责切）；`sdfMirror(part, { axis })` 生成成对的眼睛、耳朵、腿。`sdfRound(shape, r)` 加厚并倒圆，`sdfShell(shape, t)` 掏空，`sdfDisplace(shape, { amount, frequency, seed })` 让石头、树皮、泥土表面起伏。组也接受同样的 `at`、`rotation`、`scale` 和 `color`，所以由几个零件组成的一条腿可以整体摆放。游戏运行时 `shape.distance(x, y, z)` 也有用，可以拿来对模型做命中判断。

网格选项：`resolution`（最长边上的格数，默认 64，范围 8 到 192）、`triangles`（三角形上限，默认 8000；0 表示全部保留）、`occlusion`（褶皱变暗的程度，默认 0.7）、`occlusionRadius`、`variation`（{ `amount`, `frequency`, `seed` }，亮度的起伏，让大块零件不是一整片纯色），以及给没有颜色的零件用的 `color`。`sharp: true` 让硬表面保持硬朗：每个顶点放在周围表面的平面交汇处（对偶轮廓法），面与面夹角超过 40 度（或给定角度）处拆分法线，所以木箱、墙、屋顶、武器和机械保留棱角，边缘的明暗也像边；动物和植物不要打开。模型在初始化时生成一次：默认设置下一个模型要几百毫秒。眼睛、纽扣这类不能融进底下的细节，单独放进一个 `smooth` 很小的组。

`simplifyGeometry3D(geometry, { triangles | ratio, maxError })` 把任何带索引的三角形几何体减到给定的面数，适用于生成或扫描的模型，以及远处的细节层级。它按二次误差度量先折叠代价最小的边，拒绝会让三角形翻面或让表面捏合的折叠，开放边和纹理接缝上的顶点保持原位，每个顶点保留自己的属性，几何体的材质分组也保留，返回 `{ geometry, before, after, error }`。带变形目标的几何体会被拒绝。

另外两种零件来自轮廓。`sdfLathe(profile, { round })` 把由 [半径, 高度] 点组成的闭合轮廓绕 y 轴旋转：花瓶、瓶子、柱子、钟、路灯杆。`sdfExtrude(outline, depth, { round })` 把由 [x, y] 点组成的闭合轮廓沿 z 方向挤出 `depth` 的厚度：路牌、山墙、刀刃、星星、剪影形状。

`sdfPattern(shape, { kind, color, frequency, amount, axis, size, from, to, seed })` 在形状的颜色上画图案，不改变表面：`'spots'` 斑点（皮毛、毒蘑菇）、横跨 `axis` 的 `'stripes'` 条纹（老虎、木板、岩层）、`'noise'` 斑块（苔藓、泥土、斑驳的皮肤），以及沿 `axis` 从 `from` 到 `to` 的 `'gradient'` 渐变（颜色更深的脚、爬上墙的苔藓）。图案写在顶点颜色里，所以 `frequency` 保持在每单位几个以内。网格选项 `edges: { amount, color }` 让外侧边缘变亮，像磨旧的木头、掉漆的边；不给 `color` 时，每个零件的边缘取它自己颜色的浅色。减面时会考虑顶点颜色，所以减掉三角形后画出的色块边界依然整齐。

`exportGlb3D(geometryOrObject)` 把模型写成 .glb 的字节：几何、材质及其贴图、蒙皮、变形目标、实例、相机、灯光和节点树，以及通过 `animations` 传入的动画片段。.glb 无法保存的内容（例如自定义着色器、线和粒子）会逐条告知 `onLoss`，参见[写出 .glb](world3d.md#写出-glb)。用代码做的模型可以存一次，之后用 `loadGltf3D` 加载，也可以在 Blender 里打开。

在代码仓库里，`node tools/model-preview.mjs <Playwright index.mjs 的绝对路径> <model.mjs> <picture.png> [--glb <model.glb>]` 在无头浏览器里从四个方向画出模型，写成一张图，并给出三角形数、顶点数、尺寸和生成用时。模块的默认导出接收 `@egret/engine/world3d` 的导出，返回形状、几何体或对象；`export const meshOptions` 给出形状的网格选项。每次改完模型都看一下这张图：比例不对、某个零件颜色画错、细节融掉了，这些在图上一眼可见，在代码里看不出来。

引擎源码仓库的 `examples/models` 里有模型范例库，共二十四个这样的模型：动物、人物、建筑、植物和道具，每个都从四个方向检查过，并附有做它们时学到的经验。新模型从最接近的那个开始改。

`createSdfLod3D(shape, options)` 生成多级细节的模型：一个 `Lod3D`，镜头近时显示完整网格，远处显示更简单的网格，每一级由上一级减面而来。除非用 `levels`（[三角形数, 距离] 对）指定，否则超过模型尺寸 12 倍距离时用四分之一的三角形，超过 30 倍时用十六分之一。场景里有很多树或石头时，绘制的三角形会少得多。

生成一个模型要几百毫秒。`node tools/bake-models.mjs <模型文件夹或 model.mjs ...> <新的输出文件夹>` 在 Node 里提前生成（不需要浏览器），每个模型写成一个 .glb：范例库的 24 个模型约 16 秒烘焙完，之后用 `loadGltf3D` 一共约 50 毫秒就能全部加载。导出了 `rig` 的模块会连同骨骼、蒙皮和动画片段一起写出：在 `asset.scene` 上用 `AnimationMixer3D` 播放 `asset.animations`。

`createSurfaceMaterial3D({ surface, scale, strength, bump, space, ...标准材质选项 })` 在顶点之间画出表面的颜色和起伏：`'wood'`（木纹）、`'stone'`（石头）、`'brick'`（砖）、`'plaster'`（灰泥）、`'metal'`（拉丝金属）、`'cloth'`（布料）或 `'bark'`（树皮）。它是一个标准材质（默认开启顶点颜色，除非 `vertexColors: false`），着色器按位置从三个轴向投影计算图案，所以不需要贴图和纹理坐标，细节精度取决于像素而不是三角形。`scale` 是每个世界单位里的图案单位数（每种表面各有默认值），`strength` 是明暗变化的强度（0.5），`bump` 是起伏看上去的深度（0.5）。图案默认固定在世界里；写上 `space: 'object'`，图案就[固定在会移动的模型上](world3d-character-shapes.md#固定在模型上的表面space-object)，7.3.2 及更早的引擎会忽略这个选项。WebGL2 和 WebGPU 都能绘制。导出了 `surface` 的范例库模型（木箱、木桶、宝箱、路牌用木纹，小屋用灰泥，水井和瞭望塔用石头）在画廊和预览里会用它绘制。

模型预览还会列出 `notes`：网格分成了几块（某个零件悬空、太细连不上，或里面封住了一个空腔）、比网格还细的零件和能容纳它们的 `resolution`、模型陷到 y = 0 以下或浮在上面，以及生成太慢。范例库的每个模型都是一整块；这项检查发现过悬空的狗尾巴、门洞里松脱的门板，以及被一层盖子封住的水井。

## 会动的模型

`createSdfRig3D(shape, bones, options)` 让距离场模型动起来。每根骨骼写明它转动的关节（`at`）、它挂在哪根骨骼下（`parent`），以及它带动的零件；网格的每个顶点跟随零件离它最近的骨骼（最多四根），所以关节处的皮肤是弯曲而不是撕开。`mirror: 'x'` 由一侧生成一对骨骼：+x 一侧的 `name.L` 和另一侧的 `name.R`。零件只用来引导权重：可以是搭模型用的形状，也可以是位置相近的更简单的形状。选项与 `createSdfGeometry3D` 相同，另有 `material` 和 `blend`（关节处的皮肤在相邻骨骼间分担的范围，默认是模型尺寸的五十分之一）。

```js
const leg = sdfCapsule([0.08, 0.3, 0], [0.09, 0.08, 0.01], 0.06);
const rig = createSdfRig3D(villagerShape, [
  { name: 'body', at: [0, 0.34, 0], parts: torso },
  { name: 'head', parent: 'body', at: [0, 0.74, 0], parts: head },
  { name: 'leg', parent: 'body', at: [0.08, 0.3, 0], parts: leg, mirror: 'x' }
]);
const walk = rig.clip('walk', 0.8, {
  'leg.L': [[0, [0.5, 0, 0]], [0.4, [-0.5, 0, 0]], [0.8, [0.5, 0, 0]]],
  'leg.R': [[0, [-0.5, 0, 0]], [0.4, [0.5, 0, 0]], [0.8, [-0.5, 0, 0]]],
  body: [[0, [0, 0, 0]], [0.2, [0, 0, 0], [0, 0.025, 0]], [0.4, [0, 0, 0]]]
});
scene.addChild(rig.root);
rig.play(walk);
// 每帧：rig.update(seconds)
```

`rig.clip(name, duration, poses)` 把命名骨骼的姿势变成动画片段：每个关键帧是一个时间、相对骨骼静止姿势的欧拉角（弧度），以及可选的相对静止位置的偏移。每根骨骼的最后一个关键帧与第一个相同时，片段可以无缝循环。`rig.play(clip, fade)` 从正在播放的片段淡入（默认 0.2 秒）；`rig.update(seconds)` 推进动画。`rig.root` 包含骨骼和蒙皮网格 `rig.mesh`；移动它就是移动模型。`rig.bones` 按名字给出每根骨骼，可以让手握剑、让头转向玩家。模型范例库里的村民和狐狸带有骨骼：`rig(W)` 返回一个带 `clips` 的骨骼动画模型。

## 画面上的标签和标记

3D 游戏的界面通常是叠在画布上的网页元素。`createScreenMarkers3D({ container, camera })` 让这些元素跟着场景中的点。

```js
const markers = createScreenMarkers3D({ container: hud, camera });
markers.add(nameTag, { target: enemy, offset: [0, 2.1, 0], maxDistance: 40 });
markers.add(objective, { target: [120, 0, -40], clampToEdge: true, margin: 32 });
// 每帧，相机移动之后
markers.update();
```

元素用 CSS 变换移动，所以给它设 `position: absolute; left: 0; top: 0`。目标在相机后方或超过 `maxDistance` 时，标记隐藏。设了 `clampToEdge` 的标记则停在屏幕边缘，带上 `data-on-edge`，`marker.angle` 给出箭头应指的方向。自己画标记的代码可用 `projectToViewport3D(camera, point, width, height)` 得到同样的投影。

### World3D 叠加层里的原生标记

已有 `World3DOverlay` 的游戏，可以用同一套投影摆放原生显示对象。除叠加层之外，还需要传入实际的 3D 画布：场景的 CSS 视口坐标不一定等于叠加层的逻辑舞台坐标（例如使用 `contain`、`cover` 或独立的 `uiScale` 时）。

```js
import { Sprite } from '@egret/engine';
import { createOverlayScreenMarkers3D } from '@egret/engine/webgl2/world3d';

const marks = createOverlayScreenMarkers3D({ overlay: ui, sceneCanvas: canvas, camera });
const icon = new Sprite();
icon.graphics.beginFill(0xe8b65a).drawCircle(0, 0, 14).endFill();
const goal = marks.add(icon, {
  target: enemy, offset: [0, 2.1, 0],
  area: 'safe', clampToEdge: true,
  margin: { left: 12, top: 8, right: 16, bottom: 16 },
  anchor: { x: 0.5, y: 0.5 }, extent: { width: 32, height: 32 }
});
// 更新相机之后、绘制叠加层之前：
marks.update();
goal.setVisible(false);         // 标记池中的对象可等待，不再分配显示对象
goal.retarget([120, 0, -40]);
goal.setVisible(true);          // 下一次更新会摆放它
```

- 默认区域为 `'safe'`：实时安全矩形与实际场景、叠加层画布共同可见区域的交集。`'screen'` 使用这个共同可见区域而不扣安全区内缩。`margin` 是一个统一数值或分边的 CSS 像素值，默认零；`extent` 是预留的最小占用范围，单位是**舞台单位**。实际显示对象的测量边界（包括自身的缩放、旋转和子对象）大于预留范围时，取实际边界。
- 归一化锚点（默认中心）是世界点所对应的美术边界中的位置。不开启贴边时，标记占用范围不能全部放入指定区域就隐藏；开启贴边时，从场景中心沿方向射线摆到允许的边缘，相机背后的目标也可贴边。标记太大放不下或超过 `maxDistance` 时，即使贴边也隐藏。正对相机后方的目标使用下缘。`marker.point.x/y` 是叠加层舞台坐标；`onScreen`、`inFront` 和深度仍描述原始场景投影。`angle` 是场景画布坐标系中的角度，单位是弧度。
- 加入时显示对象必须存活且没有父节点。标记层通过引擎显示容器借用它，保留它自身的变换、子节点、可见状态及清理所有权；`marker.visible` 指标记层的可摆放状态，不代表调用方美术的其他可见性规则。默认标记不接受指针输入，即使美术子节点本来可交互。若 HUD 应绘制在标记上方，请先创建标记层，再创建 HUD。无须另设 DOM 标记层或再算一次投影。
- 相机或屏幕变化后调用 `update()`，标记层不启动额外时钟。`marker.dispose()` 和 `marks.dispose()` 会摘下借用的美术，不销毁它；关闭叠加层也会自动结束标记层（随后叠加层自己的 scope 会销毁由它持有的显示对象）。改目标和切换显示复用同一容器；调用方收回或销毁显示对象后，下一次更新会把它从标记层移出。原有 HTMLElement 辅助接口及其边距默认值不变。

公开行为测试见 `tests/world3d/world3d-native-markers.test.mjs`；实际浏览器测试命令为 `node tests/world3d/world3d-native-markers-browser.mjs <Playwright index.mjs 绝对路径> [webgl2|webgpu|both]`。该测试使用真正的叠加层、相机、原生绘制目标、指针派发和实时视口变化，不是 3D GPU 耗时或实体手机验收。


### 叠加层与 attached Play 的可交互原生标记

`createNativeScreenMarkers3D` 使用已有的原生宿主：在 `play3dAttached` 中传入 `game: play.browser, canvas: play.canvas, parent: play.ui`；已有独立叠加层仍可用 `createOverlayScreenMarkers3D({ overlay, sceneCanvas, camera, semantics })`。标记层必须在后续 HUD 前创建。可选 `parent` 必须已挂载原生舞台且世界变换只有平移（Play 的 UI 层符合）；每次更新补偿该平移。坐标仍是**原生舞台单位**。后创建的前景控件优先获得真实命中，标记升到本层最上面也不会把整个层移到前景 UI 上。父层若被移除或出现不支持的变换，更新时隐藏标记。

```js
import { createNativeScreenMarkers3D } from '@egret/engine/webgl2/world3d';
const marks = createNativeScreenMarkers3D({
  game: play.browser, canvas: play.canvas, parent: play.ui, sceneCanvas, camera, semantics
});
const town = marks.add(townArt, {
  target: townPosition, // 也接受三个元素的 Float32Array / Float64Array
  interaction: {
    id: 'town-slot-1', name: () => selectedTown.name,
    minHitSize: 44, onActivate: () => openTown(selectedTown),
    // Attached Play 的 Tab/键盘焦点仍由原生数据视图管理。
    onFocus: () => roster.focus('town-row-1')
  }
});
marks.update((candidates, frame) => {
  for (const c of candidates) {
    if (overlapsHud(c.rect)) c.hide();
    else if (c.marker === town) c.toFront();
  }
});
// 悬停用真实原生命中，不另做一套矩形检测：
const hovered = marks.hitTest(stageX, stageY);
```

- 只有设置 `interaction` 才接收指针；默认连可交互的美术子节点也是透传。原生按下、移动、松手采用同一套 `createActionControl` 点击规则，取消、拖动或松手时已有前景控件遮挡，都不会激活。默认物理点击范围至少 44×44 CSS 像素，`minHitSize` 可自定义（单值或宽高，单位为 CSS 像素）；此范围也计入安全区域及贴边计算。`marker.setInteractive(false)` 保留美术但不截获输入，`setVisible(false)` 隐藏，`retarget` 复用，都会取消尚未完成的激活。结束调用方父层之前应先释放标记层；标记层只借用而不销毁美术。
- 提供与其余界面相同的 `UiSemantics` 树，标记会发布有名称的按钮、真实舞台点击框和同一激活路径；ID 在对应语义树内必须唯一，名称可随池中对象变化。独立叠加层复用已有原生键盘输入及标准 Enter/Space 控件键。Attached Play 不另建键盘输入，`onFocus` 委托已有数据视图的真实焦点（如上）。它的原始标记并非独立 Tab 停靠点。如果应用的模态层未覆盖标记点击区，请在应用模态状态下隐藏或禁用底层标记动作；语义模态已将外部语义动作设为 inert。
- 对大量逻辑记录，在分配或复用可见池前调用一次 `const frame = marks.projectFrame()`。画布宽高尚不可用时返回 undefined。读取 `frame.screen`、`frame.safe`、`frame.unitsPerCssPixel.{x,y}`；逐候选调用 `frame.project(target, offset?, reusableOutput?)`。结果包括舞台 x/y、深度、onScreen、inFront 及相机世界距离。仅在需要 Play 设计单位时调用 `play.fromStage`。快照仅供同一帧同步投影使用。
- 可选 `update(resolve)` 在标准投影后提供可行显示候选，含 `marker`、`rawPoint`、预留范围 `rect`、`place(stageX,stageY)`（超出有效区域返回 false）、`hide()`、`toFront()`。调用方可自行确定优先级、HUD 躲避与有限可见池，无额外时钟或 DOM 输入。落点覆盖仅持续到下次更新，候选操作仅在当前回调内有效。`hitTest` 查询**实际**舞台命中，不另行猜测，遵守前景顺序。

如果解析器每帧都会重定向、隐藏或提升标记，可用 `marks.update(resolve, { deferredPlacement: true })` 选择延迟放置。候选的 `rawPoint`、`rect` 表示本帧投影及计划锚点，而 `marker.point`、`marker.visible` 与真实舞台命中仍以已提交的显示状态为准，直到本次调用返回。可行的 `place` 修改计划，不可行时不改变计划；`hide` 和 `toFront` 也只计划最终结果。同步解析器成功返回且动态动作名称通过校验后，才提交最终位置、可见性、命中范围、动作和顺序。相同默认投影每帧被重定向到相同最终落点时，不再无谓地弄脏按需绘制的舞台。解析器抛错时丢弃本次放置计划并传递异常；显式标记生命周期方法仍立即生效：释放、重定目标或改变可见性会使该标记的旧计划失效，下次更新才放置新目标。延迟放置期间不接受嵌套更新，逃逸的候选在解析器返回后不能操作。不传此选项仍为原先的即时模式。其他显示内容也变化时，应实测保留帧与提交帧结果。

实浏览器交互测试 `node tests/world3d/world3d-marker-interaction-browser.mjs <Playwright index.mjs 绝对路径>` 验证独立 overlay 和实际 attached Play：触屏命中、语义投影、已有键盘/管理焦点、前景命中、转屏、池化名称及释放。浏览器触屏模拟不是实体手机实测。

## 引擎的 2D 界面叠在场景上

网页里的 `createWorld3DOverlay` 在启动时按界面实际显示尺寸与设备像素比选取清晰度，向上取整，画布约以 550 万像素为限。拉伸时取两个方向较大的倍率，扩展舞台时按实际舞台与 `uiScale` 计算。显式 `pixelRatio` 优先。启动时需能量出宽高，自动预算会考虑横竖屏互换。之后改窗口只更新布局，倍率保持不变。三维画质、输入和舞台坐标保持原有规则。

```js
import { createWorld3DApp, createWorld3DOverlay } from '@egret/engine/webgl2/world3d';
import { Sprite } from '@egret/engine';

const app = await createWorld3DApp(canvas);
const ui = await createWorld3DOverlay(canvas, { width: 1280, height: 720 });
const pause = new Sprite();
pause.graphics.beginFill(0x203040).drawRect(0, 0, 120, 48).endFill();
pause.touchEnabled = true;
ui.game.stage.addChild(pause);
```

`createWorld3DOverlay` 在 3D 画布正上方放一块透明画布（3D 画布须放在定位的父元素里），并用 `createBrowserGame` 在上面启动一个 2D 游戏。菜单、血条、文字、位图按钮和 `ui` 控件随后用引擎的 2D 舞台画在场景之上。页面尺寸变化时，叠加层跟随 3D 画布的位置和大小。默认情况下舞台被拉伸铺满这个框，手机一转界面就被压扁；`fit: 'contain'` 保持舞台的宽高比，在框内尽量放大并居中；`fit: 'cover'` 保持宽高比并铺满框，超出部分由父元素裁掉。`overlay.box` 给出舞台当前的位置和缩放（每单位多少 CSS 像素）。用这三种方式时，舞台自己的 `width`、`height` 保持创建时的值。

界面要在任何宽高比下都贴到每条边时，用 `fit: 'expand'`，或白鹭 5 的固定模式（`fixedWidth`、`fixedHeight`、`fixedNarrow`、`fixedWide`）。这时 2D 游戏像 `createBrowserGame` 用这些适配方式时一样规划舞台：

- **舞台跟随 3D 画布。** 设计尺寸按自己的比例完整保留，舞台扩展到铺满画布。
- **画布高大于宽时用竖屏尺寸。** 由 `portrait: { width, height }` 给出。
- **安全区避开刘海。** `game.screen.safe` 去掉页面的 safe-area insets，或给出的 `insets`。
- **每次变化都会告知。** `game.onScreenChange` 会通知，游戏重新摆放界面即可，不必重建叠加层：

```js
const ui = await createWorld3DOverlay(canvas, { width: 1280, height: 720, portrait: { width: 720, height: 1280 }, fit: 'expand' });
const place = () => {
  const safe = ui.game.screen.safe;
  pause.x = safe.x + safe.width - 16 - pause.width;
  pause.y = safe.y + 16;
};
place();
ui.game.onScreenChange(place);
```

`portrait` 和 `insets` 与 `stretch`、`contain`、`cover` 一起给出时，以 `WORLD3D_OVERLAY_OPTIONS_INVALID` 拒绝。`orientation` 也以这个错误码拒绝：2D 游戏的[转 90 度显示](screen-fit.md#只为一个方向做的游戏)不适用于 3D。`createWorld3DApp` 以 `WORLD3D_INPUT_INVALID` 拒绝它。

`examples/world3d/verify-overlay.mjs` 在无头 Chromium（SwiftShader WebGL2）里检查这些，刘海的 insets 通过 `__egretAgent.insets` 给出：

- **横屏 852 × 393。** 舞台为 1560 × 720，叠加层盖满 3D 画布。安全区两侧各让出 59 CSS 像素，暂停按钮在安全区右上角。点按钮由界面接住，点界面空白处传到了 3D 画布。
- **转成竖屏 393 × 852。** 舞台为 720 × 1560，`onScreenChange` 发出了通知，按钮移到了刘海下方。

没有在手机、Safari、Firefox 或 WebGPU 叠加层上运行。

按压或滚轮落在开启 `touchEnabled` 的 2D 节点上时，由覆盖层接收。起点在空白处的按压及后续拖动交给 3D 画布。浏览器原生主指针点击只有在按下已归属场景且释放仍在空白处时，才会将 DOM 事件副本交给场景。从 2D 控件拖到空白处会保留原手势归属。空白处转发悬停移动。设置 `passThrough: false` 可让所有事件留在覆盖层。`ui.dispose()` 结束 2D 游戏并移除覆盖层。`onWarning` 会收到 [2D 游戏](browser-game.md)的告警：界面的一帧内容超限时不画，场景继续，上面保留最后画出的那一帧界面。Windows 鼠标和 Fold7 触摸自动化在双后端都验证了点击和拖动路由。

2D 舞台默认用 WebGL2，这样 3D 渲染器使用 WebGPU 时不必共用。两块画布由页面合成，彼此之间不复制任何内容。

### 保留静止界面并量启动

```js
const ui = await createWorld3DOverlay(canvas, {
  width: 800, height: 420, portrait: { width: 380, height: 680 },
  fit: 'expand', uiScale: { min: 44 / 48, max: 1.35 },
  renderMode: 'on-demand', webgl2PageBatching: 'single-page'
});
console.log(ui.getStartupTiming());
```

- 默认仍持续绘制。按需模式的 2D 时钟、更新、输入和文字维护每个显示步照常运行；显示版本、屏幕方案、缓存图层和宿主原生代未变时保留上次提交的帧。改变 3D 投影标记的显示节点会重绘；显示树外的数据用 `ui.game.invalidate()` 请求重绘。被拒绝的帧仍保留待绘请求，不影响 3D 绘制。
- `uiScale` 限定铺满模式的 CSS 像素/逻辑单位，安全区、输入和语义都走同一套原生方案，不改变 3D 场景，见[屏幕适配](screen-fit.md)。多屏验证可采集实际命中矩形和语义名称，但轴对齐包围框不代表逐像素遮挡验证。
- `webgl2PageBatching: 'single-page'` 仍合并同一纹理页、相邻的兼容绘制，遇到另一页才拆批。启动不编译多页着色程序，此宿主后来也不会编译它，不把等待搬到首次操作。默认仍是 `'multi-page'`，仅 WebGL2 使用此选项。分辨率、合成、混合顺序和效果不变；频繁交错纹理页可能增加绘制调用。没有效果时可另设 `effects: false`；叠加层默认开启效果。
- `ui.getStartupTiming()` 给出放置、就绪及 `game` 的后端选择、模块加载、宿主创建、引擎打开、游戏准备等毫秒耗时。首次被 SDK 接受的提交发生后，`ui.game.getStartupTiming()` 还会报告该时点，这不是 GPU 完成或屏幕呈现。WebGL2 诊断区分当前已成功启动原生代的上下文/能力检查、共同程序准备、采样、纯色、输出、效果、多页和收尾耗时。parallelPrograms 为 true 时，programPreparationMs 是共同编译及链接等待，后续逐程序耗时仅是取回及绑定，不能当作各程序独立编译时间；无扩展时逐程序阶段包含主线的协作让步。冷缓存与热缓存是不同实验。分别看 `game.loop.snapshot().steps` 与 `.frames` 区分更新和帧提交。

`node examples/world3d/verify-overlay.mjs <Playwright index.mjs 的绝对路径>` 验证按需时钟、首帧、显示变更、显式重绘、转屏和原生触控归属，以及两页交错半透明图形在两种批处理策略下的真实 WebGL2 读回。软件 Chromium 中 768 个 RGBA 字节完全一致，该交错样例分别两次和五次绘制调用。属于功能和像素验证，不是假定设备帧率。

## 性能读数

`createWorld3DStats(renderer, { container })` 显示帧时间、游戏自己各部分的耗时，以及渲染器画了什么：绘制次数、三角形数、被舍去的灯、程序、几何体和纹理。每帧开始时调用 `begin()`，每部分之后调用 `lap(name)`，绘制之后调用 `end()`。不传 `container` 时仍会收集数字，供自动检查使用。

## 限制

应用同一时间只用一个相机绘制一个场景。需要第二个视图或画中画的游戏，自行驱动 `World3DView`。每次设备丢失都会报告给 `onDeviceLost`，应用会自行继续绘制，帧循环保持运行，期间的帧被拒绝。在 WebGL2 上，它等待浏览器恢复上下文。在 WebGPU 上，它向浏览器申请另一个设备，每次丢失最多尝试三次，两次重试之间依次等待 250 毫秒和 1 秒，并根据场景重新创建所有 GPU 对象；渲染目标从空白开始。申请不到设备，或一分钟内第四次丢失设备时，以 `WORLD3D_CONTEXT_LOST` 通知 `onError`，应用不再申请；在应用销毁前，帧循环继续拒绝绘制。

### 原生悬停、场景捕获和相对位移

在 `createWorld3DOverlay` 传入 `hover: true` 启用与 BrowserGame 相同的原生悬停及滚轮适配器，默认关闭。一次接触仍只归属 UI 或场景。移动到空白处清理先前 UI 悬停。转发的指针副本保留源事件的 `movementX/Y`、按钮与坐标，但仍是 DOM 副本，不伪称可信事件。场景原生指针捕获可能让释放直接到达场景；可信的结束事件、新按压、失焦、离页及指针锁定变化都会退役旧的场景归属。指针锁定后的原生浏览器事件直接送达场景。

### 分别观测两层循环

使用简短同步计时回调，保存有限历史。例如：

```js
const worldRaf = [], viewCpu = [], uiCpu = [];
const keep = (rows, sample) => { if (rows.length === 120) rows.shift(); rows.push(sample); };
const app = await createWorld3DApp(sceneCanvas, {
  dynamicResolution: false, onLoopTiming: sample => keep(worldRaf, sample)
});
app.show(scene, camera, { onFrameTiming: sample => keep(viewCpu, sample) });
const ui = await createWorld3DOverlay(sceneCanvas, {
  width: 960, height: 540, fit: 'expand', hover: true, renderMode: 'on-demand',
  onFrameTiming: sample => keep(uiCpu, sample), measureSharedFrames: true
});
```

亦可直接给 view 设置 `onFrameTiming`，暂停的 view 不报告活动步。底层 `startWorld3DLoop(engine, onError, { onFrameTiming })` 报告实际 RAF 时间戳、CPU 时钟推进和重锚。用同一浏览器时间原点的 `rafTimestampMs` 对齐 2D 与 3D 循环，按 3D 回调的起止包络配对 view CPU 样本；各循环 id 不等于跨循环全局帧编号。3D view 分开更新和绘制调用，绘制返回 false 标为 refused。2D 样本区分保留、提交、拒绝、背压、重试、失败或中断。`measureSharedFrames` 另外启用已有 WebGL2 Host 的有界时序环（将 `ui.game.host` 缩窄到 WebGL2 后读取）。上述区间不是 GPU 栅栏或显示呈现；WebGL2 需要 GPU 时间时可用已有 renderer 的 `measureFrame(draw, { gpuTiming: true })`，随后 `pollFrameTimings()`，只有 ready 样本代表可用 GPU 计时结果。浏览器合成需独立浏览器追踪。

`node tests/world3d/world3d-overlay-timing-browser.mjs <Playwright index.mjs 的绝对路径>` 对照固定 3D 场景、保留原生 UI 和变化的固定字形计数器，计时窗口内不截图。比较同屏幕、画质、后端及硬件；不能仅凭 CPU 样本认定长帧原因。

### 分区加载与帧时间报告

两种浏览器渲染后端共用加载队列和记录器。示例中的 `drawPass` 由应用提供，`metrics` 可传入渲染器的单帧测量结果。等待分区就绪而暂停模拟时，仍需逐帧推进队列。

```js
import { createRegionStream3D, loadGltfFromUrl3D, createFrameTrace3D } from '@egret/engine/webgl2/world3d';

const trace = createFrameTrace3D({ capacity: 600, slowMs: 1000 / 30 });
const stream = createRegionStream3D({
  radius: 28, aheadSeconds: 0.75, maxRegions: 12, concurrency: 3,
  stepsPerFrame: 2, frameBudgetMs: 2, retries: 1, retryDelayMs: 250,
  load: (id, context) => loadGltfFromUrl3D(id, context),
  dispose: asset => asset.dispose()
});
const cells = [{ id: 'pass.glb', x: 12, z: 0, radius: 5 }];
function update(player, frameMs, metrics, uiSample) {
  stream.focus(cells, player);
  stream.pump();
  trace.record({ frameMs, resources: stream.size, ...uiSample?.preparation }, metrics);
  if (stream.blocked) return;
  const pass = stream.get('pass.glb');
  if (pass) drawPass(pass.scene);
}
function finish() {
  stream.dispose();
  return trace.report({ p95Ms: 24, p99Ms: 40, consecutiveSlow: 2 });
}
```

- 传入当前 XZ 位置，可选速度 `vx, vz`，单位为世界单位每秒。每个资源使用唯一标识，换资源时更换标识。优先加载玩家所在的圆形分区，再按离预测移动线段的距离排序。所在分区数超过上限时抛出错误，保留原选择。可在转向或跨区时重新计算选择范围。
- 资源由队列持有，离开分区前应移除场景实例。即使同名分区重新入队，迟到的旧结果仍会释放。所在分区加载失败时继续等待。`status(id) === 'failed'` 时可以显示重试按钮，调用 `retry(id)`，用 `onError` 记录失败。
- 设置 `retryDelayMs` 可以拉开主资源重试的时间，等待期间不占用加载名额。重试耗尽后，可选的 `fallback(id, context, cause)` 有一次机会加载备用资源，例如碰撞布局相同的本地模型。取消、调度和释放规则与主资源相同。可读取从 1 开始的 `context.attempt`，加载完成后用 `usingFallback(id)` 查询。备用资源必须满足玩法需要。若它也失败，玩家所在分区继续阻塞，手动重试从主资源开始。
- 将上下文交给 URL 加载器，支持取消及按帧调度解析和普通图片解码的启动时机。应用可在返回资源前等待 `context.schedule('upload', prepare)`，准备失败时应释放中间资源。时间预算限制各阶段启动的同步耗时，无法中断已运行的解码、KTX2 转码、异步后续工作或 GPU 操作。可通过 `onStep` 观察启动耗时。
- 先按 `rafTimestampMs` 将叠加层的 `onFrameTiming` 样本与 3D 回调配对，作为 `uiSample` 传入。启用 `measureSharedFrames: true` 后，报告会把 [2D 缓存命中、未命中原因、重建顶点数和批次数](browser-game.md) 与 3D 指标放在同一帧。叠加层保留上一帧或未观察到对应的提交时，这些字段留空。
- 记录真实帧间隔。仅在有实测数据时传入更新、叠加层、内存和分阶段耗时。报告保留最近的样本、序号和丢弃数，按最近秩计算百分位数。超过阈值才算慢帧。空报告无法通过检查。导出 JSON 前先轮询渲染器，获取已完成的 GPU 查询。`gpuMs` 记录各绘制阶段的 GPU 耗时合计，任何阶段缺少结果时返回 null。提交耗时可能包含等待。
- `egret verify` 在自动操作期间记录动画帧间隔。使用真实时钟的试玩脚本可导出 `const frameBudget = { p95Ms: 40, maxMs: 150, consecutiveSlow: 3 }`。超出预算、没有样本或记录超过 4096 个间隔会导致脚本检查失败。同一帧时间戳的多次回调只计一次。数据包含测试开销，应在目标硬件上选择阈值。固定时钟回放单独验证行为。
