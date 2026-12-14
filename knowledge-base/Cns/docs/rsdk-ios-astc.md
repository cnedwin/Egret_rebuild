# iOS 自动生成 ASTC 纹理

[English](../../en/docs/rsdk-ios-astc.md)

Wing 3D 游戏可继续使用普通 GLB 文件和现有图像 API。旧版工程用当前 Wing 适配器重新导出后即可自动生成模型声明。iOS 工程使用 Wing 世界适配器和原生世界纹理页注册表时，Mac 上的 `prepare.mjs --project` 会寻找不透明的基色贴图。打包工具调用 Apple SDK 的 `AppleTextureEncoder.h` 和 `libate`，生成 ASTC 4×4 sRGB 多级纹理链。无需配置游戏、下载压缩器或在手机上编码。

## 空间与画质

编辑、恢复和回退仍使用原有像素路径。附加缓存总量最多 10 MiB，其中为索引预留 128 KiB。预算按去重后扫描的 GLB 字节量的四分之一计算，限定在 1–10 MiB。准备阶段最多扫描 256 MiB 已暂存的 GLB 文件，每个文件上限 8 MiB，最多处理 128 张不同的内嵌图片。工具先核验暂存文件的摘要，再读取内部二进制缓冲区里的图片区间，全程不请求外部 URI。

只接收不透明材质基色槽中完全不透明的 PNG 和 JPEG。候选基础层的宽高都必须达到 128。优先处理多材质模型和编码后较小的输入。图片库超过八张时，每个单材质输入最多新增 1 MiB 的压缩块。单张超出预算时，较小的基础层仍可进入缓存。缓存不会主动降低画面分辨率。

Wing 在资源紧张时可以选取较小的基础层，每个基础层都按实际 RGBA 字节计算独立的 SHA-256。每条纹理链内部在线性光空间做平均，逐级缩小到 1×1。打包工具解码各级压缩块，按 0–255 色值计算整条链的 RGB 均方根误差。独立纹理链的误差上限为 5。只有误差不超过 4 时，较小的基础层才复用大图纹理链的尾部。黑白棋盘格能体现这种差异。Wing 按字节平均得到色值 128，线性光滤波得到约 188，两种基础层需要各自的数据。

## 上传与恢复

播放器检查设备是否支持 [Apple GPU 家族 2 或更新家族](https://developer.apple.com/metal/Metal-Feature-Set-Tables.pdf)。只有把世界纹理槽与 HUD 槽分开的 Wing 适配器在支持的宿主上启用这条路径。仅专供不透明基色的纹理页可以命中缓存，共用注册表保留普通 RGBA 页。HUD、文字、普通 2D 页、环境立方体各面、自发光贴图及材质数据贴图均沿用原路径。上传到 Metal 前，宽高和像素字节必须匹配缓存，选中压缩块区间的长度和 SHA-256 也必须完全一致。像素变化、缓存缺失、数据损坏、设备不支持或压缩纹理分配失败时，按现有限额回退到普通 RGBA 路径。Mac 编码器不可用时，游戏仍可使用原路径。

Metal 直接上传匹配的每一级纹理，按选中的压缩块字节量计入原有的 64 MiB 纹理驻留预算。CPU 图像和 JS 传输仍然存在。附加缓存以安装包空间换取更小的 GPU 纹理载荷，并省去每次上传时生成多级纹理的工作。[预制 ETC2 路径](rsdk-native-compressed-etc2.md)继续独立判断接入条件。

## 验证

在支持 Metal 的 Mac 上构建工作区，随后在仓库根目录执行以下命令。

```bash
node --test runtime-sdk/ios/astc.test.mjs
node runtime-sdk/ios/check-metal-project.mjs
python3 -B -m unittest discover -s runtime-sdk/ios -p test_package_game.py
```

在 Apple M4 Pro、macOS 27.2.1 和 Xcode 27.2 环境中，256×256 棋盘格使用 87,408 字节的 ASTC 载荷，原 RGBA 纹理链为 349,524 字节。144×96 的 Metal 渲染结果与 RGBA 参考图逐通道相差不超过两个色值。中心探针经过 ACES 和 sRGB 转换后为 206。验证还覆盖共享尾部、独立缩级、数据损坏、回退、拒绝 HUD 复用和释放。

本机用[固定版本的《山海·夺天》](https://github.com/cnedwin/PortedGamesEgret/tree/f35ed3d0a020043eade3468389523bcc8cb8e002/Shanhai)的 47 个原始 GLB 做资源准备，得到 27 条可用纹理链，共用 17 个压缩块文件。索引和载荷合计 10,342,945 字节。相比逐条独立存储，共用数据节省 2,742,048 字节。这些数字衡量一次资源准备和渲染器载荷。真机使用情况还取决于场景、选中尺寸和解码结果。可比较 `MetalFrame` 的 `astcUploads` 和 `astcCandidates` 统计命中情况，通过 `astcBytes` 和 `astcRgbaBytes` 对照累计命中的压缩与原始等价载荷。重建渲染器后重新计数。手机内存、温度和帧耗时需要单独测量。
