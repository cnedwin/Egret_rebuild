# 可组合原生纹理采样器

[English](../../en/docs/rsdk-native-composable-samplers.md)

E3DB 第 8 版能力 `world3d.composableSamplers` 允许在驻留渲染器中为每个纹理用途独立采样，包括基础颜色、金属粗糙度、法线、自发光和环境遮蔽。同一个图片可供两个不同材质槽或绘制项使用，不需修改全局纹理状态。颜色与线性数据视图继续分开准入。

```js
const atlas = new Texture3D(image, {
  wrapS: 'clamp', wrapT: 'clamp', anisotropy: 2
});
const material = createStandardMaterial3D({map:atlas});
createPortableWorld3D(currentView, {
  composableWorld3D: true,
  composableSamplers: true,
  residentGeometry: true,
  streamGeometry: true
});
```

共享游戏同时声明 `world3d.composable` 与 `world3d.composableSamplers`。旧宿主拒绝此能力；默认重复、线性放大／缩小、启用 mipmap、各向异性 1 不需额外记录。自发光和 AO 可另启用既有 `composablePbrMaps`。公共 `Texture3D` 参数沿用 `'repeat' | 'clamp' | 'mirror'` 以及最近邻／线性过滤；mipmap 路径按引擎纹理契约在 mip 层间线性插值。禁用 mip 采样时使用第 0 层，驻留图页的既有分配与预算仍包含生成的 mip 链。各向异性限定整数 1–16，大于 1 时要求线性过滤与 mipmap，GLES3 在创建采样器前核查实际扩展与设备上限；显式请求超出硬件能力时拒绝。Metal 创建相应的不可变采样器描述符。

当 Android 或 HarmonyOS 的 GLES 播放器报告自适应采样器版本 2 时，Wing 原生导出会自动适配。只有这条路径会用 SMP1 的第 13 位标记大于 1 的合法各向异性请求，允许渲染器按当前图形上下文的上限取值。设备没有此扩展时采用常规三线性过滤。游戏纹理、UV 寻址和图像保持原样。此标记不能与指定最低 mip 层级、禁用 mipmap 或最近邻过滤同时使用。普通 RSDK 游戏仍严格按显式请求执行。Wing 在 Metal 和旧版播放器上不会发送此标记，这些播放器若收到该标记则拒绝。请同时重新构建播放器并导出游戏以启用适配。

当 Android 播放器报告的 `worldAdaptiveSamplerVersion()` 为 1 或 2，或 iOS 播放器报告版本 1 时，[自动画质](rsdk-native-full-runtime.md)也可为默认材质生成记录。第 11–12 位指定最小 mip 层级 0、1 或 2。正值要求线性 mip 过滤且各向异性为 1。仅使用默认采样的游戏只能携带该层级，定制寻址或过滤仍需游戏声明。可见近景材质保留原采样。主视图和镜面共用同一绘制项时，以更精细的需求为准，自动合批时也遵循此规则。符合条件的不透明材质所用的非压缩图页短边至少为 512 才能跳过一层，至少 1024 才能跳过两层。额外记录超出状态数、行数、辅助区或完整恢复帧预算时，整帧沿用原采样。非法的原始设置仍会报错。

SMP1 复用现有 WFX1 数据段顺序（7）。有序稀疏记录每条 12 字节：绘制序号、材质用途（0 基础色，1 金属粗糙度，2 法线，3 自发光，4 遮蔽）、打包采样器状态。默认编码零省略。最多 1,024 条记录、64 个不同的非默认状态。非法位、重复／乱序、缺少对应纹理和能力不符均拒绝。原生预创建当前有界状态集合，剪裁阴影使用同一基础色采样器，GLES 在呈现 HUD 前清除采样器绑定。仅修改采样器不会重传几何或改变图片所有权，恢复保存原时刻状态。

仍要求 UV0、无 UV 变换、不翻转行及已有 RGBA 图页格式。可选的便携 GLB 读取支持相应 glTF 采样器描述，不改变默认导入规则：

```sh
node runtime-sdk/project/prepare-portable-glb.mjs --input model.glb --out new.egret-model --composable-samplers
```

非默认采样器使用 `loadPortableGlb(assets, path, {composableSamplers:true})` 并启用 v8 渲染器。glTF 沿用既有 Egret Texture3D 过滤和寻址转换；未准入的 glTF 扩展、UV 变换、压缩图像及其他通道另行推进。

## 验证范围

[Windows 记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-samplers-20261130.json)：RTX 5090 Laptop、ANGLE D3D11 GLES3 实际三状态、九个解析像素完全一致。单个图页同时为 Standard 材质基础色／自发光／线性 AO 提供独立采样器，并用于相邻绘制。Clamp/clamp 各向异性 2、镜像＋最近邻＋无 mip 和恢复默认均得到预期像素。初始几何包 948 字节，后续只改采样器为零；驻留 888 字节，三次绘制和六个三角形。两次同刻恢复画面一致，回到 2D 释放几何。Node 265 项通过（2 项可选跳过），Rust 88 项通过，Java 录像／传输通过。托管 Metal 夹具已定义，但本文桌面记录未执行；实体手机与长时性能仍须单独验收。

受保护的 [Apple CI #651](https://github.com/cnedwin/Egret_rebuild/actions/runs/46401430184/job/141788606010) 另实际通过三个 Metal 采样器状态、九个探针，覆盖逐用途寻址／过滤、各向异性、默认状态、驻留和恢复；实体设备采样性能仍待测。
