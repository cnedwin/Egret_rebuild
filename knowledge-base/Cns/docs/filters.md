# 滤镜

[English](../../en/docs/filters.md) | 简体中文

渲染效果现在可以像 Egret 的滤镜一样改变子树的绘制结果：颜色矩阵、发光、投影和内发光，以及描边。它们在现有的效果组中执行——子树先被绘制到自己的目标中——位于模糊之后、遮罩和裁剪之前，两个共享宿主（WebGL2 和 WebGPU）都支持。与模糊一样，宿主需要以 `enableEffects: true` 创建。

早期检查使用 Node 和无头 Chromium 软件 WebGL2。后续 Windows 与 Android 真机结果及负载范围见[共享二维真机结果](shared-2d-hardware-results.md)。

## 用内置效果还是着色器

子树置灰或染色、模糊，以及颜色不变的发光、投影和描边，用这里的效果，不用写源码。效果要在画面上移动、把画面吃掉、让画面弯曲，或从中露出别的东西时，用[自定义 2D 着色器](custom-shaders-2d.md)。闪白、流光、溶解、冰冻做成材质，随对象一起画，不开效果组。逐项怎么选见[判断表](shader-effects-2d.md#该不该用着色器)。

## 用法

```js
const host = createSharedWebGL2Host({ canvas, enableEffects: true });

icon.renderEffect = { colorMatrix: GREY };                                    // Egret 的 ColorMatrixFilter
title.renderEffect = { glow: { color: 0xffc040, blur: 6, strength: 2 } };      // GlowFilter
card.renderEffect = { glow: { color: 0, alpha: 0.7, blur: 3, strength: 1, offsetX: 6, offsetY: 6 } }; // DropShadowFilter
button.renderEffect = { outline: { color: 0xe04040, width: 3 } };
gem.renderEffect = { glow: { color: 0xffffff, blur: 4, inner: true } };
ghost.renderEffect = { glow: { color: 0x40ff80, knockout: true } };
```

| 部分 | 字段 | 默认值与范围 |
| --- | --- | --- |
| `colorMatrix` | 二十个数：红、绿、蓝、alpha 四行，每行四个系数和一个 0 到 255 的偏移，与 Egret 相同 | 作用于未乘 alpha 的所见颜色，因此 Egret 项目中的矩阵得到相同的颜色 |
| `glow` | `color`、`alpha`、`blur`、`strength`、`inner`、`knockout`、`offsetX`、`offsetY` | alpha 1，blur 6（0–16 逻辑像素），strength 2（0–255），偏移 0（±256 逻辑像素）：与 Egret 默认值相同 |
| `outline` | `color`、`width`、`alpha` | width 1–8 逻辑像素；alpha 1 |

一个效果只能有发光或描边之一，不能同时有：需要两者时嵌套两个效果。投影就是带偏移的发光；Egret 的 distance 和 angle 对应 `offsetX = distance·cos(angle)`、`offsetY = distance·sin(angle)`。偏移和扩散以表面像素计，乘以宿主的像素比，不随对象旋转或缩放。

## 形状遮罩

`renderEffect = { shapeMask: sprite }` 用一个形状遮罩节点，与 Egret 的 `mask = displayObject` 相同：节点及其子对象只在该 sprite 的 Graphics 覆盖的地方显示，填充半透明的地方部分透出。

```js
const window = scope.use(new Sprite());
window.graphics.beginFill(0xffffff).drawCircle(80, 80, 60).endFill();
picture.renderEffect = { shapeMask: window };     // 图片从圆里透出
window.x = 40;                                    // 遮罩移动，下一帧就生效
```

- 遮罩与被遮罩节点都在舞台上时，按它在舞台上的位置遮罩，与 Egret 对显示列表上遮罩的处理一致；不在舞台上的遮罩按它是被遮罩节点的子对象计算。两种情况下它的 `x`、`y`、缩放、旋转和斜切都生效，alpha 和可见性不生效。只算它自己的绘制，不算它的子对象。
- 按 Egret 5 的写法 `node.mask = sprite` 会设置这一效果并保留节点效果的其余部分；`node.mask = { x, y, width, height }` 改为设置 `clipRect`，`node.mask = null` 两者都去掉。`play` 游戏默认开启效果。
- 它不必在舞台上。如果在舞台上，它作为遮罩期间不会被画出来，与 Egret 一样；不再被任何节点用作遮罩时会重新画出来。节点被销毁后就不再使用它的遮罩。
- 遮罩被销毁后就不再遮罩。它会从所有持有它的效果中移除，如同遮罩被去掉：这些效果各自保留其余部分，除遮罩外别无内容的效果整体去掉。它遮罩过的节点按无遮罩绘制，帧照常捕获。已销毁的遮罩不能再次设置。7.0.8 之前，销毁被遮罩的节点会让遮罩一直不再画出，销毁仍在使用的遮罩会使之后的每一帧都被拒绝。
- `alphaMask` 的 Bitmap 不同：它借用纹理租约，销毁它或释放租约后仍然不能进行新的捕获，见[共享 UI 遮罩与模糊](shared-ui-effects.md)。
- 它在 CPU 上画成一张 alpha 图，大小是被遮罩节点在屏幕上大小的两倍，每边最多 2048 像素，再像 `alphaMask` 一样遮罩。遮罩的绘制改变、遮罩被旋转或单向拉伸、均匀放大或缩小超过八分之一个倍频（约 9%），或者节点在屏幕上的大小变化超过约五分之一时，重新绘制；只移动的遮罩沿用原图并放到新位置，均匀小幅缩放的遮罩沿用原图并拉伸。
- **遮罩的代价。** 画遮罩图是 CPU 工作，与像素数成正比：全屏遮罩有几百万个采样，在软件渲染下、尚未在移动和小幅缩放间沿用图片之前，单帧要好几秒。一个从一点放大到全屏的遮罩，现在每放大一倍大约重画 8 次，而不是每帧都画，但每一次仍是完整的一次绘制。每帧重画绘制内容的遮罩，每帧都要生成新图。做转场时，淡入淡出的纯色幕布没有这种代价；矩形遮罩请用 `node.mask = { x, y, width, height }`，它是裁剪，不画图。
- 一个效果只能有 `alphaMask` 或 `shapeMask` 之一，可以与模糊、颜色矩阵、发光或描边共用一个效果。什么都没画的遮罩会遮住一切。
- `createBrowserGame({ effects: true })` 创建开启效果的游戏 host。

## 一帧能画多少组

带有 `renderEffect`（遮罩、模糊、颜色矩阵、发光或描边）或[自定义滤镜 `filters`](custom-shaders-2d.md) 的节点就是一个效果组。每帧最多 32 组，嵌套最多 4 层。屏幕外的节点也算，隐藏的不算。

- **超出时这一帧不画，游戏继续运行。** `play` 和 `createBrowserGame` 在开始超出时用 `FRAME_EFFECT_BUDGET` 告知 `onWarning`，屏幕上保留上一帧，等一帧放得下时恢复绘制。`engine.captureSharedFrame` 抛出带这个代码的 `EgretError`，自己写循环时可以捕获它。
- **效果相同的节点可以共用一组。** 把置灰的图标放进一个容器，给容器设置颜色矩阵。把一排圆形图片放进一个容器，用一个给每张图画一个圆的 sprite 来遮罩。
- **形状遮罩的开销不止一组。** 它第一次出现时要在 CPU 上画出来：在 M4 Pro 的 Mac 上，32 个 96 单位的圆共用了 0.6 秒。它本身也是一张图，要占显存。用图片填充一个圆，即 `graphics.beginBitmapFill(lease, …).drawCircle(…)`，既不占组，也不需要遮罩，只是边缘有锯齿。
- 7.4.0 及以前每帧最多 8 组，第 9 组会让帧循环停止。Runtime SDK 的原生播放器仍是 8 组。

## 绘制方式

在线性预乘颜色中，设组的颜色为 `c`，alpha 场为 `A`：

- **扩散。** 一个通道把 `A`（从偏移移来的位置读取）横向扩散到组的临时目标中，发光取平均值，描边取最大值；合成时再以同样方式纵向扩散。发光的半径为 `ceil(blur × 像素比)`，描边为 `round(width × 像素比)`，与模糊一样最多 16 个后备像素。描边在拐角处是方形的。
- **颜色矩阵。** `v = (encode(c.rgb / c.a), c.a)`；输出为 `clamp(M·v + offset/255)`，再解码并重新预乘。
- **发光。** `k = min(1, g·strength)·alpha`（描边为 `k = g·alpha`）；发光 `(colour·k, k)` 绘制在组的下方：`c + glow·(1 − c.a)`，knockout 时为 `glow·(1 − c.a)`。
- **内发光。** 在组内 `k = min(1, (1 − g)·strength)·alpha`：`c.rgb·(1 − k) + colour·k·c.a`，alpha 保持不变；knockout 时只有内发光。

之后组像以前一样应用遮罩和裁剪，并以普通 source-over 绘制到父级上。每组 uniform 从 448 字节增至 576 字节；4 层、每层 2 个目标的上限不变。并排的组共用所在层的两个目标，大小取这些组里最大的宽和最大的高，所以增加组数不会增加目标。WebGPU 设备每个阶段需要 3 个采样纹理才能使用效果。

## 错误

| 代码 | 触发时机 |
| --- | --- |
| `DISPLAY_EFFECT_INVALID` | 矩阵不是二十个有限数、发光或描边超出范围，或一个效果同时有两者 |
| `FRAME_EFFECT_BUDGET` | 一帧超过 32 个效果组，或嵌套超过 4 层 |

## 实际运行了什么

| 内容 | 环境 | 结果 |
| --- | --- | --- |
| 描述符按 Egret 默认值复制并冻结、逐个拒绝每项超限、每种效果在帧中携带的内容、每组 uniform（矩阵行与偏移、以后备像素计的扩散、线性光照中的颜色、取整后的偏移、16 像素上限），以及两个宿主的着色器源码 | Node，[`tests/rendering/filters.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/rendering/filters.test.mjs) | 4 个用例 |
| 仓库中已有的效果测试，使用更大的 uniform | Node | 323 个用例 |
| 示例：六个方块周围各十六处位置——内部、每一侧、拐角和更远处——与按公式独立算出的值比较，误差不超过 2/255；以及去掉效果后的同样位置 | 无头 Chromium 153，软件 WebGL2 | 2 个场景 |
| 真机 WebGPU 和 WebGL2，包括多组滤镜与原生设备恢复 | Windows 与 Android 证据 | [共享二维真机结果](shared-2d-hardware-results.md) |
| 一帧 32 组各用自己的参数；第 33 组被拒绝，去掉一组后恢复 | Node，测试自备的 GPU 端口，[`tests/rendering/shared-effect-groups.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/rendering/shared-effect-groups.test.mjs) | 2 个用例 |
| 一帧里 32 个不同的圆形遮罩、颜色矩阵、模糊、发光和描边，并排或嵌套四层，逐个与单独绘制的画面比较，每个后端 16 个场景 | Mac（Apple M4 Pro）上的无头 Edge 159，2026-12-24 | WebGPU 逐字节相同。WebGL2 有两个场景里一个描边的一行像素不同，那一行的采样点恰好落在两个纹素之间，只画两个效果时也会出现 |
| 40 个移动的 96 × 96 图标里有 0、8、16、32 组时一帧的耗时，画布 1440 × 2560 | 同一台 Mac，同时有其他程序在运行 | WebGPU：主线程 0.2、0.4、0.5、0.7 毫秒，GPU 0.5、1.1、1.6、2.8 毫秒。WebGL2：主线程 0.6、2.7、4.8、8.2 毫秒，GPU 0.9、1.8、2.6、5.5 毫秒。没有测手机 |

## 不在本次范围内

- 自己写的着色器，见[自定义 2D 着色器](custom-shaders-2d.md)；背景模糊；横向与纵向宽度不同的模糊（Egret 的 `blurX` 和 `blurY` 在这里合为一个 `blur`）；质量等级；随对象旋转的发光。
