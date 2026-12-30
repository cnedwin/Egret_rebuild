# World3D 水面、河流与船舶航迹

[English](../../en/docs/world3d-water.md) | 简体中文

用 `createWater3D` 创建有波浪的矩形水面，用 `createRiver3D` 创建有水流的河道。要画出船后的泡沫，再加上 `createWake3D`。三者都从 [World3D](world3d.md) 入口导入。距离以米计，时间以秒计。

## 按波长选择网格密度

一片 40 × 512 米的水面，取 `segments: 96` 时，横向顶点间距约 0.42 米，纵向却有 5.33 米。要表现沿长轴传播的波，可以单独增加 `segmentsZ`。每个轴可划分 1 到 1024 格，未指定的轴沿用 `segments`，默认 96 格。横向 X 格、纵向 Z 格的网格共有 (X + 1) × (Z + 1) 个顶点和 2 × X × Z 个三角形。

显式设置任一轴的格数时，`filterWaves` 默认开启。只用 `segments` 时默认关闭，保留原有表现。四组波分别按传播方向计算两个轴的采样密度，取较稀的一轴。每个波长至少有四个采样点时保留全部位移，四点到两点之间逐渐减弱，只有两点或更少时不再移动顶点。细纹仍由着色时的表面法线表现。

```js
import { Scene3D, createWater3D, createWake3D } from '@egret/engine/world3d';

const scene = new Scene3D();
const water = scene.addChild(createWater3D({
  width: 52, depth: 34, segmentsX: 128, segmentsZ: 88, filterWaves: true,
  wavelength: 3.6, amplitude: 0.037, reflectionSize: 256,
  reflectionMask: true, reflectionBlur: true, refractionDepthTest: true
}));
water.setPosition(0, -1.65, 0).updateWorldMatrix();

const wake = scene.addChild(createWake3D({
  width: 1.35, capacity: 52, lifetime: 5, heightAt: (x, z) => water.heightAt(x, z)
}));
function advance(dt, x, z, velocityX, velocityZ, immersion) {
  water.update(dt);
  wake.update(dt, { x, z, velocityX, velocityZ, immersion }, -0.5, 0);
}
function draw(renderer, camera) {
  water.renderReflection(renderer, scene, camera);
  renderer.render(scene, camera);
}
```

保持水面水平，不旋转、不缩放。移动水面后，先调用 `updateWorldMatrix()` 再查询。在世界坐标 (x, z) 处，`heightAt(x, z)` 返回世界坐标系的 Y 值。判断浪尖是否超过相对静水面的阈值，用 `waveHeightAt(x, z)`。这样，即使港口水位在 −1.65 米，阈值也不用跟着改。

开启过滤后，CPU 会重建位移后的三角形来查询高度。查询点位于网格外，或在限定次数内找不到折叠的三角形时，直接计算过滤后的波形。原来的未过滤查询忽略波浪的横向位移。只查询实际需要的位置即可。

## 选择倒影与折射效果

在绘制主视图前调用 `renderReflection`。平面倒影可能需要再绘制一遍场景，设 `reflectionSize: 0` 可以省去这次绘制。下面三个开关默认关闭，启用时可能用到新的着色器变体。

| 开关 | 效果与开销 |
| --- | --- |
| `reflectionMask` | 用片元钩子返回的透明度乘以最终的平面倒影颜色。泡沫会减弱倒影，无需额外读取纹理。 |
| `reflectionBlur` | 按粗糙度调整倒影的采样范围。开启后取五个样本，默认只取一个。 |
| `refractionDepthTest` | 有透射和场景深度时，对 12 个偏移后的颜色采样点分别检查相邻的四个深度值。若采到桥墩等前景物体，该点改取原位置的颜色。 |

## 让航迹留在水中

把航迹直接挂在场景根下，不做平移、旋转或缩放。每个模拟步调用一次 `advance`，传入船首的世界位置、相对世界的速度（米/秒）和 0 到 1 的浸水程度。`wake.update` 的最后两个参数表示水流速度。上例中水以每秒 0.5 米向西流动。

船随水漂、与水流同速时不会添加新泡沫。船停在流动的水中时仍可能产生泡沫。船掉头后，先前的泡沫继续随水漂移。船离水后，调用 `wake.update(dt, undefined, -0.5, 0)` 让已有航迹自然消散。用 `wake.ripple(x, z)` 模拟落水涟漪，瞬移后用 `wake.clear()` 清空历史。

整条航迹共用一个均匀流速。泡沫单独绘制在透明层上，不改变浮力。没有航迹时不提交绘制。默认可保留 96 道波纹，包括单独添加的涟漪。降低容量可减少缓冲区占用和高度查询次数。容量满时优先淘汰最早的波纹。用完后把航迹和水面移出场景，分别调用 `dispose()`。

## 沿河湾漂流

按从上游到下游的顺序向 `createRiver3D` 提供中心线点，在弯道给两岸留够空间，避免相交。保持 `river.root` 的初始变换。河床及可见的石块、桥墩由游戏提供。

```js
import { Scene3D, createRiver3D } from '@egret/engine/world3d';

const scene = new Scene3D();
const river = createRiver3D({
  points: [
    { x: 0, z: -24, width: 6, speed: 1.2 },
    { x: 3, z: 0, width: 8, depth: 1.5 },
    { x: 0, z: 24, width: 6, speed: 0.8 }
  ],
  step: 0.25, across: 32, chunkRows: 64,
  obstacles: [{ x: 4, z: 0, radius: 0.75 }]
});
scene.addChild(river.root);
const leaf = { x: 1, z: -18 };
const scratch = river.sample(leaf.x, leaf.z);
function advance(dt) {
  river.update(dt);
  const s = river.sample(leaf.x, leaf.z, scratch);
  if (!s || s.depth <= 0) return;
  leaf.x += s.vx * dt;
  leaf.z += s.vz * dt;
}
```

`step` 指定沿中心线的目标间距，`across` 指定两岸之间的格数。网格要细到能表现最小的障碍物。`chunkRows` 把河带拆成若干网格，相邻块的边界行相互吻合。改变分块大小不影响流速查询。各块共用一个材质和一张流场纹理。要让各块共享平面倒影，把 `water.reflectionSize` 设为正数，在绘制主视图前调用一次 `river.renderReflection(renderer, scene, camera)`。

在河带之外，`river.sample` 返回 `undefined`。在河带内，可以查到流速、静水面高度、水深、从上游起点算起的沿程距离、沿横截面到较近一岸的距离，以及泡沫覆盖率。障碍物内部的水深为零。用较小的时间步长按流速移动漂叶。交替显示的两组水纹只影响着色。GPU 会对量化后的流场纹理做插值。用完后调用 `river.dispose()`，把河道移出场景并释放资源。

## 转风时保持涌浪方向

`waterPreset3D(kind)` 为溪流、江河、湖泊、近海和远洋分别返回一份新配置。依次传入 `creek`、`river`、`lake`、`coast` 或 `ocean`，再按场景调整尺寸。前两个预设也使用矩形水面。河宽变化或有弯道时用 `createRiver3D`。

```js
import { createWater3D, waterPreset3D } from '@egret/engine/world3d';

const sea = createWater3D({ ...waterPreset3D('ocean'), windDirection: [1, -0.017455] });
sea.turnWind([1, 0], 2);
sea.update(1);
```

创建时提供非零向量 `windDirection`，启用八个固定方向的细浪。转风按模拟秒数沿短弧改变各个方向的权重。中途重新调用 `turnWind` 会从当前风向开始，传入零秒立即生效。四组长波及浮标高度不随风向旋转。像素覆盖不足时，细浪法线逐渐减弱。转风着色器可用于浏览器 WebGL2、WebGPU 和桌面 WebGPU 宿主，超出旧版原生 WAT1 的范围。解析波路径无需傅里叶变换或从 GPU 回读模拟数据。

在 `wind-sea.mjs` 中固定机位，观察第 2、4.5、6.5、8.5 和 10 秒。风向从 359° 转到 0°，再转到 90°。切到高机位观察同一组浮标。

## 复跑样例

在已装好依赖的仓库根目录运行 `node tools/build.mjs`，再运行 `node tools/serve-example.mjs`。在本地服务上打开下面任一路径。固定模拟时刻和分辨率，分别用 `backend=webgpu` 和 `backend=webgl2` 复跑。

```text
/examples/open-world/lab.html?name=river-bend&backend=webgpu&time=3&on=above
/examples/open-world/lab.html?name=harbor-wake&backend=webgl2&time=4.5
/examples/open-world/lab.html?name=wind-sea&backend=webgpu&time=8.5
```

河湾样例可切换 `above`、`flow` 和 `mirror`，对比岸边表现和漂叶位置。港口样例可对比 4.5 秒时的掉头、8.5 秒时的急停和 10 秒时的随流漂移。分别试试 `on=high` 和 `off=wake`。

桌面 WebGPU 宿主使用引擎的 WebGPU 渲染器。准备好 esbuild 0.28.2 和兼容的 Windows 播放器，为每个场景指定一个新目录。把 `harbor-wake.mjs` 换成 `river-bend.mjs` 即可复跑河湾。若两种后端都可用，把 `dx12` 改成 `vulkan` 进行对照。

```text
node runtime-sdk/desktop/webgpu/prepare.mjs --esbuild <esbuild-dir> --example examples/open-world/harbor-wake.mjs --out <new-dir>
<player> --scene <new-dir> --backend dx12 --headless --fixed-step --frames 270 --screenshot harbor.png
```

旧版[原生 WAT1 接口](rsdk-native-composable-water.md)按自身的材质和宿主要求接收原有内置水面着色器。网格波形过滤、三个光学开关和河道着色器超出该接口的范围。各宿主需要单独验证。

## 看清浅滩水底和多道浪花

打开 `/examples/open-world/lab.html?name=tidal-surf&backend=webgpu&time=2&on=near`。固定时刻和机位，切换 `clear` 观察水下碎石和水草，再切换 `breakers` 看浪线的变化。关闭 `near` 并开启 `high` 可俯看多道浪花。切换为 `backend=webgl2` 在另一后端对照。

这个示例将水面位移、折射和程序化泡沫组合起来。关闭浪线时仍能看见岸边白沫。泡沫和回流是示例材质的视觉效果，没有求解流体或改变浮力。桌面验证沿用上面的准备命令，将示例名改为 `tidal-surf.mjs`。

`tests/world3d/water-fft-probe.mjs` 单独比较解析波和快速傅里叶变换。它要求支持计算管线的 WebGPU 环境。该实验不参与任何水面预设，缺少支持时继续用解析波。
