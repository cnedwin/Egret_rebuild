# 2D 压缩纹理（KTX2）

[English](../../en/docs/compressed-textures-2d.md) | 简体中文

从 KTX2 文件加载的 2D 页面在设备上保持块压缩格式：ASTC 4x4、BC7 或 ETC2 RGBA8，每像素一字节，是 RGBA8 页面四字节的四分之一。一张 2048×2048 的图占 4 MiB 而不是 16 MiB，同样的帧预算和驻留预算能放下四倍的页面。文件里存的是 [Basis Universal](https://github.com/BinomialLLC/basis_universal) 2.50 的 UASTC 4x4，图片加载时由转码器转成设备能采样的格式。三种格式都不支持的设备，从同一个文件得到 RGBA8，游戏照常运行，与使用 PNG 时一样。

省下的是显存，不是下载体积。KTX2 文件通常比它替换的 PNG 小，但比同一张图的 WebP 或 JPEG 大；转码器还会让首次加载多出约 1.1 MB（gzip 后 465 KB）。

引擎不附带转码器。游戏自己提供官方的 `basis_transcoder.js` 和 `basis_transcoder.wasm` 并给出地址；`tools/vendor-game.mjs` 生成带 `@egret/engine/web/ktx2` 的引擎副本时，会把它们连同 LICENSE 和 NOTICE 放进 `vendor/basis/`。

## 公开用法

`play`、`createBrowserGame` 以及 World3D 的 `play3d` 和 `play3dAttached` 接受 `ktx2` 选项，类型是 `BrowserKtx2Options`。有了它，`game.image(url)` 和 `game.browser.loadTexture(url)` 加载 KTX2 文件的方式与加载 PNG 相同：

```js
import { play } from '@egret/engine/play';

await play({
  width: 960, height: 540,
  ktx2: {
    transcoderUrl: new URL('vendor/basis/basis_transcoder.js', import.meta.url).href,
    wasmUrl: new URL('vendor/basis/basis_transcoder.wasm', import.meta.url).href
  },
  async setup(game) {
    await game.image(new URL('assets/hall.ktx2', import.meta.url).href, { layer: 'world' });
  }
});
```

文件按开头 12 个字节识别，不看文件名。给出 `transcoderUrl` 和 `wasmUrl` 时，游戏在加载第一个 KTX2 文件时创建转码器，这时才相对页面解析两个地址，游戏结束时关闭它；一个 KTX2 文件都不加载的游戏不会加载转码器。地址解析不了时，这次加载以 `ASSET_LOAD_FAILED` 失败，原因是 `KTX2_INVALID`；转码器创建失败时，下一个 KTX2 文件会重新创建。也可以用 `ktx2: { transcoder }` 借给游戏一个用 `@egret/engine/web/ktx2` 创建的转码器，游戏不会关闭它：

| 名称 | 作用 |
| --- | --- |
| `createBasisWorkerTranscoder2D({ transcoderUrl, wasmUrl, workers })` | 在 1 到 4 个 Worker 中转码，不写 `workers` 时为 1 个。两个地址相对页面解析。 |
| `createBasisTranscoder2D(module)` | 用游戏自己加载并初始化的 Basis 模块，在调用线程上转码。 |
| `decodeKtx2Image2D(bytes, { transcoder, formats }, signal)` | 检查文件，按 ASTC 4×4、BC7、ETC2 RGBA8 的顺序选择 `formats` 中第一个受支持的格式；`formats` 为空时转成直通透明的 RGBA8。返回 `{ image, width, height }`。 |
| `inspectKtx2Image2D(bytes)` | 只检查文件、不转码，返回它的 `width`、`height` 和 `hasAlpha`。 |

`play` 和 `createBrowserGame` 在解码每张图的那一刻读取自己 Host 列出的 `compressedPageFormats`，按 ASTC 4x4、BC7、ETC2 RGBA8 的顺序取第一个：上下文或设备丢失期间解码的图片是 RGBA8，已经解码的图片保持原格式。其他加载器接受 `Ktx2TextureOptions2D`，即 `{ transcoder, formats }`，转码器是借来的，加载器从不关闭它：kit 的 `decodeBrowserImage(bytes, { ktx2 })` 和 `createBrowserImageTextureProvider({ readBytes, ktx2 })`，以及 `createManifestContentLoader(engine, manifest, options)`，它的 `ManifestContentLoaderOptions` 在字节源选项之外加了 `ktx2`。`formats` 可以是列表，在每张图解码时读取；也可以是函数，在那时调用。自己用 `createSharedWebGL2Host` 或 `createSharedWebGPUHost` 创建 Host 的游戏，传 `() => host.compressedPageFormats ?? []`。形状不对的选项在加载器接收时以 `KTX2_INVALID` 拒绝。

内容构建为 KTX2 图片生成的清单条目是 `image` 条目，导入器为 `egret.ktx2-uastc` 1.0.0，产物格式为 `ktx2-uastc/1`，媒体类型为 `image/ktx2`；图集和序列帧依赖它的方式与依赖 PNG 条目相同。含有这种条目的清单，创建加载器时必须给出 `ktx2` 选项，否则在任何内容加载之前就以 `CONTENT_KTX2_TRANSCODER_REQUIRED` 拒绝。KTX2 条目与 PNG 条目一样检查长度和 SHA-256，并与它们共用两个解码许可和截止时间；`getStatus().ktx2` 统计它们的任务和字节。关闭加载器会取消这些任务，并等待已经开始的转码结束。

内置加载器始终提供这组计数，没有 KTX2 图片时各项均为零。旧版自定义加载器可以省略该字段。要兼容两种实现，可用 `loader.getStatus().ktx2?.current.jobs ?? 0` 读取任务数。

Worker 运行的是引擎以 `blob:` 地址生成的脚本。设置了内容安全策略的页面要允许 `worker-src blob:`，在 `script-src` 和 `connect-src` 中允许转码器的地址，浏览器要求时还要允许 `'wasm-unsafe-eval'`。

## 2D 页面接受的文件

| 字段 | 取值 |
| --- | --- |
| 载荷 | UASTC LDR 4x4：vkFormat 0，颜色模型 166，一个 RGB 或 RGBA 样本 |
| 传递函数 | sRGB |
| 透明 | 文件存有透明时，按[页面规则](shared-render-profile-contract.md)预乘，并设置预乘标志 |
| 超压缩 | Zstandard 或不压缩 |
| 层级、层、面、深度 | 一张 2D 图片的一个层级 |
| 尺寸 | 每边不超过 4096，按整块补齐后不超过 4,194,304 像素；文件不超过 8 MiB |

任何一项不符合的文件都以 `KTX2_INVALID` 拒绝，cause 会指出是哪一项检查。引擎不做猜测：直通透明的文件，或 ETC1S 等其他 Basis 载荷，不会以错误的颜色显示。World3D 用自己的 [KTX2 读取器](world3d.md)读取这类文件。

宽高不必是 4 的倍数。文件存的是完整的 4×4 块，最后一行和一列块由编码器补齐，文件头记录图片本身的尺寸。压缩页按补齐后的尺寸上传，纹理是块左上角、图片原尺寸的裁剪：它的 `width`、`height` 和 `sourceRect`、点击区域和重复周期都与图片一致，精灵表、图集和序列帧也在图片范围内读取帧。编码器补齐时重复边缘像素，所以线性过滤不会在右边和下边带进色边。补齐后超过 4,194,304 像素的图片会被拒绝，例如 2047×2049。

## 设备上

| Host | ASTC 4x4 | BC7 | ETC2 RGBA8 |
| --- | --- | --- | --- |
| WebGL2，`sampling: 'exact'` | `WEBGL_compressed_texture_astc`，需要 `ldr` 配置，UNORM | `EXT_texture_compression_bptc`，UNORM | `WEBGL_compressed_texture_etc`，UNORM |
| WebGL2，`sampling: 'hardware'` | 同一扩展，sRGB | 同一扩展，sRGB | 同一扩展，sRGB |
| WebGPU | `texture-compression-astc`，`astc-4x4-unorm-srgb` | `texture-compression-bc`，`bc7-rgba-unorm-srgb` | `texture-compression-etc2`，`etc2-rgba8unorm-srgb` |

WebGL2 Host 为每一代上下文查询这三个扩展，上下文恢复后会再查一次，并且只在 active 状态时列出格式，见 [WebGL2 执行器](webgl2-executor-contract.md)。自己申请设备的 WebGPU Host 会向适配器申请它提供的特性，`createBrowserGame` 选择后端时也是这样；借来的设备保留它原有的特性。`host.compressedPageFormats` 列出 Host 当前能采样的格式；就绪之前、丢失或恢复期间、stop 或 close 之后都为空。着色器与 RGBA8 页面相同：exact 模式下由着色器读取 sRGB 码值后解码，hardware 模式和 WebGPU 由采样器解码。

如果一帧绘制的压缩页格式不在 Host 列出的格式里，这一帧会以 `WEBGL2_FRAME_PROFILE_UNSUPPORTED` 或 `WEBGPU_FRAME_PROFILE_UNSUPPORTED` 拒绝。压缩页在一帧里和在[页纹理的预算](shared-render-profile-contract.md#页纹理)里，都按块数据的字节计费。上下文或设备丢失后，Host 用 Engine 保留的块数据重新上传。

## 限制

- **只有一层。** `play` 从唯一的一层以线性过滤绘制压缩图片，而 PNG 还会用缩小的副本，所以远小于原尺寸绘制的图片可能闪烁。设置 `mipmapFilter: 'linear'` 的材质绘制压缩页时，这一帧会以 profile 错误码拒绝。这类图片请保留 PNG。
- **自定义宿主。** 用 `page.compressedSource ?? page.source` 读取图像。压缩页没有普通 RGBA 像素，直接读取它的 `source` 或 `sourceRepresentation` 会抛出 `TEXTURE_IMAGE_COMPRESSED`。旧游戏使用的这两个字段保留原类型。
- **CPU 上没有像素。** 压缩纹理的 `texture.imageData` 会抛出 `TEXTURE_IMAGE_COMPRESSED`；`texture.compressedImageData` 给出块数据。按像素的遮罩和点击测试需要 PNG。kit 的 `maxPixels` 和 `maxEdge` 不作用于 KTX2：KTX2 图片从不缩放。
- **Spine 页面和原生回放仍用 PNG。** Spine 加载器在创建时以 `SPINE_PAGE_PROFILE_FAILED` 拒绝 KTX2 页面。运行时 SDK 的原生播放器回放 RGBA 页面：它们的项目帧拒绝压缩页，它们的 play 会话检查 `ktx2` 选项但不使用它。
- **字体和像素画。** 字形边缘和像素画的硬边会显出 4×4 块；这些请保留 PNG。
- **相邻区域。** 同一图集里落在同一个 4×4 块内的两个区域会共享这个块的误差。区域的尺寸和间距请取 4 的倍数。
- **WebGPU 换了设备。** 图片按加载时所在设备的格式转码。如果 WebGPU 用缺少该格式的新设备替换丢失的设备，绘制这张图的帧会被拒绝，直到重新加载它。

## 没有压缩格式时

`formats` 为空时，转码器把文件解成 RGBA8，加载器把图片还原成直通透明，于是页面的生成和绘制都与 PNG 页面相同。符合页面规则的颜色预乘后会回到原值，所以这个页面的字节与转码器返回的完全一样。游戏没有 `ktx2` 选项却加载 KTX2 文件时，以 `KTX2_TRANSCODER_REQUIRED` 拒绝。Worker 无法启动或无法加载转码器时，正在等待的加载以 `KTX2_TRANSCODE_FAILED` 拒绝并附上原因，下一次加载会启动新的 Worker；已关闭的转码器以 `KTX2_TRANSCODER_CLOSED` 拒绝。

在等待 Worker 时被取消的加载会移出队列。Worker 已经开始处理的加载会在 Worker 里做完，结果丢弃。

## 生成 KTX2 文件

内容构建用导入器 `egret.ktx2-uastc` 编码图片（见[内容构建](content-build-pipeline.md)）。它先用 `premultiplyImageData2D`（引擎处理 PNG 页面用的同一个函数）预乘图片，再以质量 100、不开率失真优化的设置编码成 UASTC 4x4，用 Zstandard 压缩，并设置预乘标志。编码后它会再解码一次，报告颜色、透明以及最差 32×32 小块的 PSNR；低于 34 dB 时以 `KTX2_LOW_PSNR` 告警，建议保留 PNG。编码器是 `third-party/basis-universal-2.50` 下的 Basis Universal 2.50，在 Node 中运行，永远不会进入游戏。

2026-12-19 用这套设置对游戏仓库中的 16 张图片实测：8 张 PNG 原图共 3,739 KB，转换后为 1,353 KB；其中 6 张是原 PNG 的 33% 到 54%，一张柔和的雾气图是 6%，一张光束图是 77%。它们在 ASTC 上的画质为 34 到 57 dB，位图字体和像素画约 34 dB。另外 8 张以 WebP 或 JPEG 存储的图片，转成 KTX2 后变大到原来的 1.0 到 2.9 倍。在 Apple M4 Pro 上，Node 中转码一张 160 万像素的图片需要 8 到 14 ms。

## 迁移 7.x 游戏

`tools/migrate-ktx2.mjs` 把用 7.x 制作的游戏中的 PNG 图片迁移到 KTX2：

```bash
node tools/migrate-ktx2.mjs ../MyGame
```

```bash
node tools/migrate-ktx2.mjs ../MyGame --write
```

不加 `--write` 时只打印将要做的事，不写任何文件。对每张 PNG，它做出三种判断之一：

- **迁移。** 游戏代码中这张图的每个地址，都直接或经由常量、经由 `art('hero.png')` 这样的单参数辅助函数交给 `loadTexture` 或 `image`，并且编码后的画质至少 34 dB（`--min-psnr`）。加上 `--write` 时，工具在 PNG 旁边写出 `<名称>.ktx2`，并修改这些地址。
- **手动修改。** 地址在运行时拼接、存在列表里，或写在数据文件中。工具会指出文件和行号。`--convert-manual` 也会为这类图片写出 KTX2 文件。
- **保留 PNG。** Spine 图集或字体引用了它、World3D 加载器读取它、只有页面和样式表引用它、文件名表明它是字体或像素画、尺寸超出限制、编码后画质低于阈值，或者没有找到它的地址。

加上 `--write` 时，工具还会给传给 `play`、`createBrowserGame`、`play3d` 或 `play3dAttached` 的对象加上 `ktx2` 选项，并用当前检出的引擎刷新引擎副本，保留原有入口并加上 `@egret/engine/web/ktx2`。工具保留原始 PNG。删除报告中标出的文件前，请检查动态路径是否仍在使用它们。若引擎副本刷新失败，游戏仍使用原图路径。目标 KTX2 文件内容一致时直接复用。若目标位置已有不同内容的文件、链接或目录，工具会在写入图片和修改地址前停止。`--skip <路径>` 让某张图保留 PNG，`--json <文件>` 写出完整报告。

刷新带来的是当前检出的引擎。如果副本是在 7.3.0 之前生成的，工具会提示：刷新后阅读 `node vendor/egret.mjs guide changed-in-7-3`，并检查界面栈。发布之前，请运行游戏自己的检查，并查看迁移后的图片。

## 已检查的内容

2026-12-19，在 Apple M4 Pro 上用 Node 26.7.0：

- 在 Node 中、不用 GPU：文件的读取和检查（`tests/web/ktx2-images.test.mjs`）；Worker，其中 `self`、`importScripts` 和 `fetch` 都是测试自己的替身（`tests/rendering/ktx2-basis-worker-unit.test.mjs`）；WebGL2 和 WebGPU Host 配合测试自己的 GL 和 GPU 端口，检查扩展和特性、按整行块上传、预算、拒绝，以及上下文丢失后重新上传（`tests/rendering/shared-webgl2-compressed.test.mjs`、`tests/rendering/shared-webgpu-compressed.test.mjs`）；引擎的页面预乘与 `premultiplyImageData2D` 在全部 65,536 种颜色和透明度组合上一致（`tests/rendering/shared-page-premultiply.test.mjs`）。
- 在 Node 中用官方编码器和转码器 2.50：内容构建的导入器及其 PSNR（`tests/content/content-ktx2-encoder.test.mjs`、`tests/content/content-ktx2-build.test.mjs`）；从本地 HTTP 服务器用 Node 的 `fetch` 加载构建好的清单，并转码成 ASTC 4x4、BC7、ETC2 RGBA8 和 RGBA8（`tests/resources/manifest-ktx2-content.test.mjs`）；迁移写出的文件在补齐的块上按原尺寸解码（`tests/repository/migrate-ktx2.test.mjs`）。
- 游戏、`play` 和 kit 配合替身页面和替身转码器（`tests/web/ktx2-loading.test.mjs`），以及原生项目帧拒绝压缩页、Spine 加载器拒绝 KTX2 页面。
- 在无窗口的 Edge 159 中用 Playwright 1.63.0，`shared-webgl2` 和 `shared-webgpu` 两个浏览器门禁在改动后的 Host 上通过。它们的用例绘制的是 RGBA 页面：说明 PNG 路径没有变化，没有检查压缩页。
- 对游戏仓库里一个 7.x 卡牌游戏的副本空跑迁移，共 41 张 PNG：1 张迁移（768×512，365 KiB 变为 144 KiB，38.0 dB，显存从 1,536 KiB 降到 384 KiB）；5 张需要手动修改，它们的地址由界面在运行时拼出；35 张保留 PNG，因为 Spine 图集引用了它们。
- 在另一份副本上用 `--write` 迁移后，游戏在无窗口的 Edge 159 中运行：加载了 `tiles.ktx2`、官方转码器和它的 WebAssembly，控制台没有任何输出。WebGL2（`sampling: 'exact'`）下，Host 把 768×512 的页面建成 ASTC 4x4（`0x93B0`），并用 `compressedTexSubImage2D` 写入；屏幕上相同的棋子与 PNG 版相比为 45.0 和 45.6 dB。把游戏的后端改成 WebGPU 后，设备具备三种压缩特性，页面格式是 `astc-4x4-unorm-srgb`。

尚未检查：浏览器中的 BC7、ETC2 RGBA8 和 RGBA8 回退、手机、Safari 和 Firefox。

## 尚未完成

- 没有测量 ETC2 RGBA8 的画质；这是不支持 ASTC 的老手机所用的格式。
- 没有测量手机上的转码耗时。
- 读取文件中的 mipmap、Spine 页面以及 Wing 的图集烘焙，计划在后续版本中提供。
