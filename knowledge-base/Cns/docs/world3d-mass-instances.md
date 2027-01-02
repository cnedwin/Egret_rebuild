# World3D 里的几十万棵树：海量物件与替身图

[English](../../en/docs/world3d-mass-instances.md) | 简体中文

`createMassInstances3D` 在 [World3D](world3d.md) 里画同一个模型的许许多多份、站着不动的拷贝：森林里的树、石头、栅栏、房子。每一份按自己的距离来画：近的用完整模型，远一些的用更粗的模型，最远的用一张平面图，是 `bakeImpostor3D` 事先从四面八方给模型拍下来的。只画看得见的部分，每张影子图也各自剔除。没有用到它的场景，画法和以前一样。

## 跨地块保持植被位置一致

用 `createGrovePlan3D` 可以在地块加载前后查到相同的植株。下例只准备一块平地，用方盒代表植株。首次调用会启动一次请求。此后每帧调用 `stream.pump()` 接收结果，即使同步准备数据也要等后续帧才能挂载。WebGL2 入口也导出 `createRegionHandoff3D`。

```js
import {
  Scene3D, createBoxGeometry3D, createGroveInstances3D, createGrovePlan3D, createStandardMaterial3D
} from '@egret/engine/world3d';
import { createRegionHandoff3D } from '@egret/engine/webgpu/world3d';

const plan = createGrovePlan3D({
  seed: 161, version: 'v1', layer: 'wood', cellCm: 400,
  species: [{ kind: 'tree', weight: 1, spacingCm: 150, ages: [{ age: 15, weight: 1 }] }],
  sample: (xCm, zCm) => ({ heightCm: 0, density: 850 })
});
const scene = new Scene3D();
const geometry = createBoxGeometry3D({ width: 0.5, height: 2, depth: 0.5 });
const material = createStandardMaterial3D();
const models = new Map([['tree', { levels: [{ geometry, material }] }]]);
const hidden = new Set();
const stream = createRegionHandoff3D({
  radius: 80,
  prepare: () => plan.tile(-1, -1, 16),
  attach(id, points) {
    const group = createGroveInstances3D({ points, models, visible: p => !hidden.has(p.id) });
    scene.addChild(group.root);
    return group;
  },
  detach(id, group) { group.root.removeFromParent(); }
});
stream.focus([{ id: 'west', x: -8, z: -8 }], { x: -8, z: -8 });
stream.pump({ maxStarts: 1, maxCommits: 1, budgetMs: 2 });
```

### 不绘制也能查询

- 采样器接收整数厘米的世界坐标，返回整数 `heightCm`、0 到 1000 的整数 `density` 及整数环境通道。物种可在 `habitat` 中用 `[下限, 峰值, 上限]` 为通道加权。年龄权重和物种权重均为正整数。地表数据、物种配方和模型由游戏提供。
- `null` 表示空地。`undefined` 会抛出带缺失坐标的 `GroveTerrainUnavailable3D`，即便缺少的样本在相邻地块。查询未加载区域需要有独立的地表数据。仅靠地形流无法取得未加载地块的高度。回放存档时，若 `at` 抛出 `GroveTerrainUnavailable3D`，暂存该编号，等地表数据就绪后再核验。其他错误照常抛出。`at` 正常返回 `undefined` 表示没有匹配的植株。
- `plan.tile(i, j, size)` 接收地块索引和以米为单位的边长，默认 128 米。`plan.region(x, z, width, depth)` 不含坐标较大的两条边。`plan.query(x, z, radius)` 包含圆周。米数四舍五入到厘米。`plan.at(id)` 返回对应落点或 undefined。`GROVE3D_LIMITS` 将每次查询限制在含邻域的 262144 个格子内，更大区域要拆分。
- 地块边长上限为 200,000 米，圆形查询半径上限为 100,000 米。相机所在块和周围各圈完整驻留时，相机到外边缘的最小距离为地块边长乘以向外扩展的圈数。这个距离应覆盖最远可见距离、最大树冠水平半径和准备下一批地块期间的移动距离。例如每块 96 米，外扩两圈，最少覆盖 192 米。可见距离为 158 米时，树冠和移动共剩 34 米余量。要给全部地块留足名额。按距离筛选时，区域半径应覆盖方块对角线的一半，另需检查尚未就绪或缺失的块。
- 每格最多一个候选。两株过近时，优先级高的保留，优先级相同则先比较行号、再比较列号，编号小的优先。即使某株稍后会淘汰，它仍参与相邻格比较。编号由种子、版本、层名、格坐标和槽位组成。修改网格、地表或规则时请升级版本。游戏保存已移除的编号，在落点确定后再过滤，避免其余植株移位。

### 挂载和替换

- 向 `createGroveInstances3D` 传入模型表。默认按 `kind` 选模型，也可用 `modelKey` 区分年龄或其他变体。模型包含网格级别 `levels`，可选投影专用的几何与材质 `shadow`、远景替身 `impostor`。设置 `shadowFrom` 后，从近景模型切换到仅供投影的简化模型，`shadowDistance` 限制投影距离。省略 `shadowFrom` 则保留原有的阴影分级。所有档位合计最多八个。
- 实例组借用模型，自行维护实例槽位。射线命中后用 `group.idAt(hit.object, hit.instanceId)` 取回稳定编号。用 `group.setVisible(id, false)` 隐藏一株，同时由游戏更新隐藏集合。请勿把槽位号写入存档。卸载时摘下根节点，最后一组退出后关闭分块流，由资源持有者释放材质、几何和替身。
- `focus` 使用稳定的区域编号。多块场景要按编号分别准备数据。将取消信号传给异步生产者。`invalidate(id)` 请求更新，旧实例在同步 `attach` 成功前继续可用。挂载失败时，`attach` 应保留旧实例并抛出错误。队列通过 `onError` 和 `stats()` 报告失败，`pump()` 不再向外抛出这个错误。再次 `invalidate` 可重试。准备任务默认在 30 秒后超时，推进队列或收到结果时才检查。`discard` 释放未被接收的数据，`detach` 释放已挂载的实例。
- `maxPending` 限制正在准备和等待挂载的总数。`maxStarts` 与 `maxCommits` 分别限制每次调度的启动和挂载尝试次数。时间预算在回调之间检查，不能中断已开始的同步构建。忽略取消信号的外部线程仍可能运行。需要按字节预留内存时请直接使用 `createRegionStream3D`。请分开测量生成、传输、挂载、上传和绘制成本。

## 一片森林

```js
import { Mesh3D, createImpostor3D, createMassInstances3D } from '@egret/engine/world3d';
import { bakeImpostor3D } from '@egret/engine/webgpu/world3d'; // also in '@egret/engine/webgl2/world3d'

const model = new Mesh3D(near, [bark, leaves]);
const impostor = createImpostor3D(await bakeImpostor3D(renderer, model));

const forest = createMassInstances3D({
  capacity: 200000,
  levels: [
    { geometry: near, material: [bark, leaves], distance: 40 },
    { geometry: middle, material: [bark, leaves], distance: 100 },
    { geometry: far, material: [bark, leaves], distance: 190 },
    { impostor } // from 190 units to the horizon
  ]
});
places.forEach(({ position, rotation, scale }, index) => forest.setInstance(index, position, rotation, scale));
forest.receiveShadow = true;
scene.addChild(forest);
await renderer.preparePipelines(scene, camera); // on a loading screen
```

- **摆放。** `setInstance(index, position, rotation, scale, tint)` 的旋转是四元数，大小是一个数，染色是三个 0 到 1 的线性份额，会和材质颜色相乘。一片最多 1,048,576 个位置，每个 32 字节。
- **级别。** 一到八级，最近的在前。每级有几何体和材质，也可以给几何体的每个分组各配一个材质。各级模型由你提供，[模型工具](world3d-offline-lod.md)能从一个文件做出几级。材质只能不透明或按透明度裁切（`alphaMode: 'mask'`），不能半透明。
- **改动。** `setInstance` 可以挪动已经放好的一份，`setVisible(index, false)` 可以藏起一份，比如被砍倒的树。两帧之间改 64 份以内，每份只上传 32 字节；再多就整片重传。新放一些，或把许多份挪得很远，会把全部重新排一遍：找个等一下也没关系的时候调 `build()`。200,000 份在 Apple M4 Pro 上约 10 毫秒，一百万份按比例更久。
- **开关。** `visible`、`castShadow`、`receiveShadow`、`fade`、`distanceScale` 和下面的影子距离随时能改，什么都不用重建。
- **射线。** `Raycaster3D` 用最近一级的模型去碰每一份，`instanceId` 就是你给的编号。没人会点的东西，把 `pickable` 设成 `false`。

`fade` 是每级距离里拿来抖动过渡到下一级的份额：默认 0.1，0 是立刻切换。两级各占互补的像素，所以不是半透明，也没有哪个像素漏画或画两次。

## 用更简单的模型投影

一棵树落在几级影子里，影子图就把它画几遍，所以影子很快就比画面还贵。替身图从不投影，由最粗的模型代它投。还有三个字段可以管得更细，每一片各有自己的一份：

| 字段 | 意思 |
| --- | --- |
| `shadowDistances` | 除最后一级外，每级模型投影到多远，可以和它显示到多远不同。三级模型时，`[25, 25]` 是 25 以内用第一级投影，再远用第三级 |
| `shadowLevelBias` | 比画面粗几级 |
| `shadowDistance` | 离相机超过这个距离就没有影子，之前会抖动着淡掉 |

一级的结束距离和前一级相同时，它不会出现在画面里。可以在那里放一个实心模型，树叶的位置只用几团粗块，专门给影子图用：

```js
levels: [
  { geometry: near, material, distance: 40 },
  { geometry: far, material, distance: 190 },
  { geometry: lumps, material: plain, distance: 190 }, // for shadow maps alone
  { impostor }
],
shadowDistances: [25, 25]
```

下面的例子有四级影子，覆盖 260 个单位。在 Apple M4 Pro 上用 WebGPU 画 2560 × 1440，镜头不动：

| 怎样投影 | 影子图里的三角形 | 整帧中位 |
| --- | --- | --- |
| 和画面用同样的模型 | 1900 万 | 25.5 ms |
| `shadowLevelBias: 1` | 630 万 | 16.5 ms |
| `shadowLevelBias: 2` | 300 万 | 11.5 ms |
| 25 个单位内用枝叶，再远用实心团块 | 510 万 | 9.7 ms |
| 不投影 | 0 | 5.8 ms |

镂空的树叶在影子图里比三角形数看上去更贵。把 25 到 50 个单位之间的团块换成最粗的枝叶，只多了 70 万个三角形，一帧却从 10.4 ms 变成 16.2 ms。用团块的代价在树冠的明暗上：25 个单位以外，树冠中间背光的部分会平滑一些。

想靠关影子省时间，先量一量。同一片树林深处有一个位置，枝叶铺满屏幕，有影子一帧 13.7 ms，没有影子反而 16.6 ms，而画面里画的三角形一样多。原因还不清楚；把太阳调暗，耗时也不变。

不是成片实例的物体，可以另用一个低面数的网格替它投影，见[用较简单的模型投影](world3d.md#用较简单的模型投影)。这时有三件事容易漏掉：反射探针和倒影镜头默认看得见所有图层，它们的 `layerMask` 也要去掉那一位；投影用的网格会被射线碰到，要把 `pickable` 设成 false；超出 `cullDistance` 之后它既不画，也不再投影。

## 替身图

`bakeImpostor3D(renderer, model, options)` 从上半球的 `grid` × `grid` 个方向给模型拍照，默认 8 × 8，存成两张边长 `grid` × `tile` 的图：一张是颜色和遮盖，一张是法线和高度。拍一个模型约半秒。图就是普通的字节：可以存成 PNG，以后直接交给 `createImpostor3D`，不必每次启动都重拍。

- 图里有法线和高度，所以场景的光、影子和雾落在它上面，和落在模型上一样。
- `tile` 要配得上切换处模型在屏幕上的大小。7 个单位高的树，在 170 个单位外、竖向 1440 行、视角 50 度时约占 63 个像素；`tile: 128` 给大一倍的树留了余地。再近，图就显得软：把切换距离推远，或拍 256 的。
- 颜色来自 `color`、`map` 和顶点色，法线来自几何体。法线贴图、自定义着色、金属和自发光不会进图里。带骨骼的、变形的、半透明的和实例化的模型会被拒绝，并说明原因。
- 从下往上看时，替身图显示的是地平线方向的那一张。

## 花多少时间

例子在四平方公里上画 200,000 棵树和九座房子，约 58,000 份在画面里，25,000 份在影子图里。下表是 Apple M4 Pro 上相邻两帧之间的毫秒数，中位 / 95%，镜头在走，按画布大小绘制，没有后期：

| | WebGPU，2560 × 1440 | WebGL2，2560 × 1440 | WebGPU，1920 × 1080 | WebGL2，1920 × 1080 |
| --- | --- | --- | --- | --- |
| 全部打开 | 9.5 / 11.5 | 12.8 / 14.2 | 7.9 / 10.7 | 10.6 / 12.8 |
| 不投影 | 6.4 / 8.1 | 6.8 / 9.4 | 3.7 / 6.2 | 3.5 / 6.1 |
| 不画树 | 0.9 / 2.3 | 1.5 / 2.9 | 1.0 / 2.1 | 1.5 / 2.7 |
| 树改用最粗模型的 `InstancedMesh3D` | 191.8 / 229.1 | 189.7 / 192.8 | 182.0 / 185.7 | 186.1 / 188.5 |

当时机器上还有别的程序在跑，所以只适合上下比较，不要当成保证。镜头在走时，`render()` 在 WebGPU 上占用 CPU 1.1 ms，WebGL2 上 0.8 ms；站着不动时都是 0.3 ms。

`mass.stats` 说明最后一幅画面和它的影子图画了多少份、用了多少次绘制。它们在画面里时，`renderer.info.features` 里的 `mass` 和 `impostor` 是 `active`。

## 其他后端

- **WebGL2** 画出一样的画面。WebGL2 的绘制没有“从第几份开始”，所以每一段多几次调用。只想提前编译这一片的着色程序，用 `preparePrograms([{ mesh: forest, material }])`，一条请求包括所有级别。
- **启用普通实例回退的宿主**按普通实例绘制模型。桌面 WebGPU 直接绘制海量实例。回退路径只绘制相机看得见的部分，每级最近的 4,096 份，没有抖动过渡，原来画替身图的远处用最粗的模型。播放器会说一次 `mass-as-plain-instances`。别的不会画海量物件的宿主可以用 `createPlainMass3D(mass)` 做同样的事：调它的 `update(camera)`，再把它的 `meshes` 放到这片物件所在的位置。
- 需要运动信息的渲染环节，例如随时间累积的抗锯齿，在 WebGPU 上拿得到：一片物件会写出它的节点和相机动了多少。被 `setInstance` 挪动的一份，下一帧直接出现在别处。抖动的花纹固定在屏幕上，这样的环节会把它抹平。

## 限制

- 单独一份没有自己的动作和骨骼；会动的用 `InstancedMesh3D` 或 `SkinnedInstancedMesh3D`。材质的顶点钩子，比如风，会在每一份自己的位置上各跑一遍。
- 三个轴共用一个大小，这样法线和影子的尺寸才对。最远一级是替身图时，整片的节点也要三个轴放大得一样多：节点拉长或压扁，模型会跟着变，替身图不会。
- 位置和大小最大到 1e12；32 位数放不下的，`setInstance` 会拒绝。
- `overrideMaterial` 只画模型，本来画替身图的地方用最粗的模型。
- 导航、物理和导出 `.glb` 不包括它。场景文件把它列在 `skipped` 里。[光照探针的烘焙](world3d-indirect-light.md)会算上探针附近的每一份，用最粗的模型；用 `filter` 可以把整片排除。

例子[森林](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/forest.mjs)在四平方公里上种了 200,000 棵树，每个部分都有开关，和[开放世界的例子](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.md)一起运行。

## 在打开画面前准备模型和贴图

以下五项都按需启用。准备期间保留原画面，把加载时间、首绘和后续帧分开记。

### 分批上传材质贴图

在具体的 WebGPU 或 WebGL2 渲染器上，先完成文件读取与解码，准备过程中保持相机、物体层级、材质和贴图版本稳定。

```ts
await renderer.preparePipelines(scene, camera);
await renderer.prepareSceneTextures(scene, camera, {
  signal, budgetMs: 2, maxBytesPerSlice: 2 * 1024 * 1024, maxPerSlice: 16
});
if (!signal.aborted) renderer.render(scene, camera);
```

成功后返回的 Promise 不带值。请求失效并被拒绝时，丢弃过期任务。尚未传完的贴图不会对外可见，已完成的资源可能留在缓存。每批至少允许一行像素或一行压缩块。分配、生成多级贴图和驱动工作可能超过 CPU 时间目标。自行提供的 `yieldFrame` 要真正让帧并结束。普通贴图路径处理支持的 CPU 像素数据和压缩块链。`StreamedTexture3D` 已读入的尾链也能分批上传。文件读取和升档另行安排。图片与视频源、立方贴图和渲染目标沿用原绘制路径。切换视角或更换设备后可能要重新准备。

符合条件且显式预备过的静态压缩链超过 8 MiB 也能在压力下调整精度。替换完成前继续使用旧版本。沿用逻辑材质分配量的 64/48 MiB 压力阈值和 96 MiB 临时共存上限，空间不够时等待。这些数值不能用于推断物理显存余量。

### 实时骨架和群体实例共用时钟

每个角色提供独立的静止姿态骨架，绑定空间、骨骼顺序和动作顺序要与烘焙时一致。根节点决定位置，放在群体之外。交接控制器只创建一次。

```ts
const actor = createCrowdHandoff3D({ crowd, index, root, mesh, clips, keepLiveWhileBlending: true });
// 群体每步统一推进一次，然后在所有视图绘制前逐人同步。
crowd.update(dt);
const actual = actor.sync(near ? 'live' : 'baked');
actor.boneWorld(gripBone, matrix);
```

独立道具可用返回的世界矩阵定位。请求烘焙却继续使用实时骨架时，查 `actor.reason`。常见原因包括根位移动画、材质要求顶点色、第二套 UV 或显式切线。烘焙使用采样矩阵插值。两个动作同时有贡献且要求精确混合旋转时，启用上例的混合选项，并为实时绘制留预算。游戏决定切换距离，管理碰撞、道具和资源。复用该行之前调用 `actor.dispose()`。

### 不连续层号与离线检查

向 `SparseLod3D` 传入固定的 `{source, object, distance, ready}` 根节点。层号和距离都从零开始严格递增，至少有一层可绘制。对 0/2/4/5，`sourceFor(3)` 返回 2。`currentSource` 是正在显示的原始层号，`currentLevel` 是紧凑数组下标。首次选择前二者均为 -1。主视图请求缺失层时保留 `pending` 原对象。在场景外准备好资源，若请求仍有效，同步挂到对应根节点并调用 `commit(ticket)`。接受后在下次选择时生效。自行释放过期结果。失败时调用 `cancel(ticket)`。只有 `evict(source)` 返回 true 时才释放该层资源。当前层或唯一可绘制层会保留。应用重建场景时保留原层号表。

对静态、无分组的索引三角网格，`tools/adaptive-lod.mjs` 的 `simplifyStaticLod` 从原网格尝试目标面数，最多再试四次更密的目标。在 `attempts` 中检查三张 128 × 128 投影的交并比、连通区域、孔洞和可选的模型空间测点。失败时借用原网格，仅在接受新网格后由调用方释放新资源。斜视、接缝、阴影和小型活动件还要单独看。

### 绘制次数与材质选择

- 实例组从 `maxRepackRows: 0` 开始。正值允许每个视图在能省绘制时按原序收集静态行。分别记录各相机和投影增加的传输量与节省的绘制次数。
- 裁切材质使用 `node tools/encode-textures3d.mjs leaves.png --format bc7 --alpha-cutoff 0.5`，正阈值与材质一致。覆盖率在压缩前近似保持，压缩后逐级检查。线性 glTF 遮蔽、粗糙度、金属度合图改用 `--format bc7 --orm`，红蓝取均值，绿色取均方根。其他通道排列需另选滤波方式。

### 四个长期回归场景

构建后执行 `node --test tests/world3d/world3d-detail-scenes.test.mjs`。T1 使用一条普通 4K 压缩链与八条流式链。T2 用 100 匹各 32 骨的自制模型切换姿态。T3 让不连续的模型层延迟就绪。T4 在含 214 个实例的场景中移动相机，观察门前的物体。另有 `mask` 查看叶片。离屏设备对照先用 `node tools/world3d/detail-assets.mjs <新目录>` 生成素材，将这些素材和 `tools/world3d/detail-player.mjs` 交给桌面 WebGPU 打包器。播放器加 `--headless --no-dialog --frames 216 --search "?case=T2&mode=new&length=120"`，同后端换 `mode=base` 重复。先核对 120 条 DETAIL_FRAME 与 DETAIL_SUMMARY，再比末帧图。若准备时间更长，增加宿主总帧数。这里比较不同的工作负载。提交用时和 GPU 绘制用时都不能代表显示器呈现延迟。
