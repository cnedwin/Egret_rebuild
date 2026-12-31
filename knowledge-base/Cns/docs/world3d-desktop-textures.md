# World3D 的电脑显卡贴图

[English](../../en/docs/world3d-desktop-textures.md) | 简体中文

大型写实开放世界需要的贴图细节，比显存放得下的多。World3D 为此提供三样东西：BC5 法线贴图、BC6H 光照数据，以及边玩边读取大级别的贴图。一样都不用的游戏没有任何变化。

`parseKtx23D` 和 `parseKtx2Cube3D` 仍返回 RGBA8 或原来六种 `CompressedFormat3D` 块格式。已有游戏的六项格式表可继续使用。读电脑端新增格式时，请选用下文的电脑端读取器。二维贴图也可以向原读取器传入转码器，将数据转换为原有格式。

对原表 `COMPRESSED_BLOCK_BYTES_3D` 枚举、用展开语法复制或序列化为 JSON 时，仍只得到原来的六个键。新增的只读成员 `bc5` 和 `bc6h` 不可枚举，展开复制时会丢失，类型上均为可选。它们扩展了 `keyof typeof COMPRESSED_BLOCK_BYTES_3D`，将该类型赋给 `CompressedFormat3D` 的旧代码可能无法编译。穷举六种格式时，请把表声明为 `Record<CompressedFormat3D, number>`，键的类型直接用 `CompressedFormat3D`。需要全部八种格式时使用 `BLOCK_BYTES_3D` 和 `BlockFormat3D`。

即使传入内置 Basis 适配器，电脑端读取器也会直接解包 BC5、BC6H 和半精度浮点层级。遇到二次压缩文件时，自定义解码器仍有优先权。请只返回一种数据表示，选择压缩块链或像素数据。

同时使用含 BC5 和 BC6H 在内的全部八种块格式时，选用 `BlockFormat3D`、`BlockPixels3D` 和 `isBlockPixels3D`。电脑端读取器返回 `DesktopKtx2Result3D` 和 `DesktopKtx2CubeResult3D`。把未压缩数据作为字节使用前，先用 `isHalfFloatPixels3D` 检查是否为半精度。`loadTexture3D` 和 glTF 加载器已自动选用电脑端读取器。

## BC5 法线贴图

BC5 文件只存法线贴图的两个斜度，第三个方向由着色器算出，显存是 RGBA8 的四分之一。用法和普通法线贴图一样：

```js
import { createStandardMaterial3D } from '@egret/engine/world3d';
import { loadTexture3D } from '@egret/engine/webgpu/world3d';

const normalMap = await loadTexture3D('/stone-normal.ktx2', { colorSpace: 'linear' });
const stone = createStandardMaterial3D({ normalMap, normalScale: 0.8 });
```

`normalScale` 和 `invertNormalMapY` 的作用不变。glTF 文件可以通过 `KHR_texture_basisu` 把 BC5 文件用作 `normalTexture`。Basis Universal 法线贴图仍按原来的方式转码，在电脑显卡上转成 BC7，因为项目自带的转码器不能把红、绿两个通道分别放进 BC5 块的两半。

## BC6H 光照数据

BC6H 能存大于 1 的亮度，每个像素一字节。`parseKtx2Desktop3D` 读取这种文件；`parseKtx2DesktopCube3D` 读取六个面，交给 `CubeTexture3D`，再用作 `scene.background` 和 `scene.environment`。材质可以把它用作 `map`、`emissiveMap` 或 `lightMap`。贴图也接受半精度浮点数据 `{ width, height, data: Uint16Array }`，每个像素四个值，以及存有这种数据的 KTX2 文件。

BC5、BC6H 和半精度浮点存的都是线性数据。`colorSpace` 不写或写 `'linear'`；写 `'srgb'` 会被拒绝。

显卡两种格式都没有时，渲染器会把块解码：BC5 解成 RGBA8，BC6H 解成半精度浮点，大于 1 的亮度仍然保留。解码从 1024 像素宽的那一级开始，所以贴图会软一些，但不会缺失。`renderer.supportsBlockFormat?.('bc5')` 说明走哪条路，`decodeBlockTexture3D` 可以主动做同样的解码。

原六种格式仍可用 `supportsCompressedFormat`。两种内置渲染器均提供 `supportsBlockFormat` 查询八种格式。自定义渲染器可以省略新方法，此时不能假定显卡原生支持 BC5 或 BC6H。

## 编码文件

```text
node tools/encode-textures3d.mjs stone-normal.png --format bc5 --flip-y --check
node tools/encode-textures3d.mjs stone.png --format bc7 --flip-y
node tools/encode-textures3d.mjs sky.hdr --format bc6h --cube 512
```

每个文件都带有全部较小的级别。法线贴图按方向求平均再恢复到单位长度，颜色在线性亮度下求平均。`--check` 会读回文件，输出它和原图的差距。

`loadTexture3D` 会把 PNG 上下翻转，而压缩块无法翻转。用在引擎自带形状上的贴图要加 `--flip-y`，用在 glTF 模型上的不加。

## 逐级加载的贴图

```js
import { createStandardMaterial3D } from '@egret/engine/world3d';
import { loadStreamedTexture3D } from '@egret/engine/webgpu/world3d';

renderer.textureStreaming.budgetBytes = 512 * 1024 * 1024;
const map = await loadStreamedTexture3D('/stone.ktx2', { wrapS: 'repeat', wrapT: 'repeat' });
const wall = createStandardMaterial3D({ map });
```

贴图打开时只有 128 像素及更小的级别。之后每帧算出最近处一个屏幕像素上落了多少个贴图像素，读取缺少的级别，一次两级；别处需要预算时再把级别还回去。新级别在 `fadeSeconds` 内渐变进来。

文件是没有再压缩的普通 KTX2，所以服务器只需支持范围请求。只会发送整个文件的服务器也能用，但整个文件会留在内存里。`createStreamedTexture3D` 接受一个函数代替地址，可用于资源包和代码生成的图片。

| `renderer.textureStreaming` | 含义 | 默认值 |
| --- | --- | --- |
| `budgetBytes` | 全部逐级加载贴图的显存，包括正在替换的 | 256 MiB |
| `uploadBytesPerFrame` | 一帧最多交给显卡的字节数，但至少交一行 4 x 4 的块 | 4 MiB |
| `uploadMsPerFrame` | 一帧内上传超过这个时间就停下 | 1 |
| `maxReads` | 同时读取更细级别或等待上传的贴图数量 | 4 |
| `readTimeoutMs` | 读取一组级别允许用的流式更新时间，单位为毫秒。设为 0 可禁用 | 30000 |
| `fadeSeconds` | 新级别渐变进来的时间 | 0.3 |
| `detailBias` | 粗几级；小于 0 时更细 | 0 |

贴图自己的 `detailScale` 只为它要更多或更少的细节。

渲染器只在推进流式加载时检查 `readTimeoutMs`。每次更新最多计入 100 毫秒，长时间暂停后恢复也一样。这个时限只用于贴图打开后由渲染器发起的读取。首次加载、直接调用 `readLevels`、等待上传和等待 GPU 完成都不计入。请在读取器里另设网络超时，并响应取消信号。

达到时限后，渲染器会请求停止读取，保留现有级别，归还替换贴图预留的显存额度。画面仍需这些数据时，最快一秒后可重试。迟到的回包不会覆盖新结果。忽略取消的读取在结束前仍计入并发数。同一张贴图已有两次读取未结束时，需要先等其中一次结束。所有贴图读取更细级别的未结束调用达到 `maxReads + 2` 次时，渲染器会暂停发起此类读取，已请求取消的调用也计在内。

`renderer.info.textureStreaming` 说明当前情况。`residentBytes` 和 `pendingBytes` 是已占用和正在加载的显存。预算不够当前画面用时 `budgetBias` 大于 0，所有贴图都粗这么多级。`unsupported` 是显卡读不了的 BC 贴图数量：它们的小级别会被解码，并一直停在这些级别。显卡没有 ETC2 或 ASTC 格式时，这两种文件会让渲染报错，和普通贴图一样。传入 `supports: renderer.supportsCompressedFormat.bind(renderer)`，两种情况都会在加载时直接拒绝。`failures` 和 `lastError` 说明失败的读取；失败后隔一段时间重试，间隔最长增加到 30 秒。每次都要从 `renderer.info` 读取这些数，因为 WebGL2 上下文恢复后会换成新的一份。

`readLevels(first, end, signal)` 读取从 `first` 开始、到 `end` 之前的完整 mip 层级。读取完成前取消请求或释放贴图，即使读取器仍返回了数据，调用方收到的 Promise 也会被拒绝。

## 限制

- 小级别永远不会收回。贴图进入画面时立刻带上小级别，所以同时进来很多张时，会有几帧超出预算。
- WebGPU 把已有的级别复制进更大的贴图。WebGL2 不能复制压缩块，会重新读取并上传新贴图的每一级。
- 只有画了帧，加载才会推进。
- GPU 粒子和设了 `screenSpace` 的材质无法说明自己的大小，它们的贴图会在预算允许时完整读取。被自定义着色器移动的网格，按几何体和矩阵给出的位置计算；着色器让它离得更近时，请调高 `detailScale`。
- 一帧最多计算 8192 个实例，由画面里的实例化网格分用。实例更多时要分几帧算完，贴图会稍晚一点才开始读取。
- 逐级加载的贴图只能按键存进场景：给 `serializeScene3D` 传 `textureKey`。它的像素不能替换，`flipY` 会被拒绝。
- 边长为 2 的幂的文件才能逐级加载，其他边长只有文件很小时才能打开。
- 有符号的 BC5 和 BC6H 文件会被拒绝。
- 原生播放器只接受每色 8 位、像素可读的贴图。块压缩贴图、半浮点贴图和 `loadStreamedTexture3D` 的贴图在那里不画：表面只剩自己的颜色，`game.adaptations` 里有 `image-left-out`。做原生包时，请在加载处改用 PNG 或 JPEG。`renderer.textureStreaming` 在那里可以设置，但没有作用。

## 实测

机器是 Apple M4 Pro，浏览器是无界面的 Microsoft Edge 159，画面 1920 x 1080，日期 2026-12-30，测试时机器上还有别的工作。场景 `examples/open-world/textures.mjs` 走动 45 秒，经过四十张 4096 x 4096 贴图，完整大小共 640 MiB，预算 512 MiB。每个后端测两遍，结果一致。

| | WebGPU | WebGL2 |
| --- | --- | --- |
| 显存最高，包括正在替换的 | 510 MiB | 510 MiB |
| 一帧上传占用 CPU 最长 | 1.1 ms | 0.8 ms |
| 一帧上传最多 | 4 MiB | 4 MiB |
| 两帧之间最长 | 16.8 ms | 16.8 ms |

这些时间以显示器控制帧率为前提。关掉浏览器的帧率限制后，上传要等显卡，有一次最长到 99 ms。

一张 1024 x 1024 的石块法线贴图分别用 RGBA8 和 BC5 以 1280 x 720 画出，平均相差 0.65（满值 255）。1.9% 的数值相差超过 8，都在石块边缘。两者分别占 5,592,404 和 1,398,128 字节。

没有试过带独立显卡的 Windows、Safari 和 Firefox。
