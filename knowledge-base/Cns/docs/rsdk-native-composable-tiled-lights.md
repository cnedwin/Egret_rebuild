# 原生 World3D 分块点光源（可组合 v10）

[English](../../en/docs/rsdk-native-composable-tiled-lights.md)

前八个点光源保留原有 LIT1 直接光照路径。World3D 场景可独立启用渲染中立绘制列表选出的其余有范围点光源，并保留启用的平面反射相机自己的光源排序。透明几何、阴影接收、普通材质、贴图采样、后处理和驻留几何沿用已有契约。方向光阴影不扩展为点光源阴影，不接纳聚光灯或已丢弃场景光源的列表。

```js
const world = createPortableWorld3D(() => ({ scene, camera }), {
  composableWorld3D: true,
  composableLighting: true,
  composableTiledLights: true,
  residentGeometry: true,
  streamGeometry: true
});
// declare world3d, world3d.composable, world3d.composableLighting
// and world3d.composableTiledLights in defineSharedGame.
```

原生桥必须实际报告 worldComposableVersion() >= 10；仅声明功能不能接纳 TIL1 数据包。Android、iOS 与 HarmonyOS 使用同一能力配置，但分别验证。Unlit 材质仍忽略光照。若八个或更少已选择点光源且反射相机选择未变，原游戏保持原 LIT1 数据字节。

## 数据协议与有界执行

TIL1 是 WFX1 类型段，顺序值 10，位于现有材质、后处理、采样和可信着色器钩子之后。20 字节头依次为 magic、主视图分块点光源数量、镜像存在标记（0/1）、镜像直接光源数量、镜像分块光源数量。每个后续行是七个有限 float32：位置 xyz、分块光源正范围（直接光源仍允许范围 0）和线性 RGB 辐射值。数据行依次为主视图分块、镜像直接及镜像分块；每个视图最多 256 个额外点光源和八个直接光源。激活镜像且需要 TIL1 时，镜像的直接与额外列表均须显式记录。原 LIT1 头及 C 光照描述布局不变；帧、几何与辅助段字节上限不变。恢复保留原采集时刻光源列表。

两个后端从同一经过原生校验的数据生成各自实际物理视口的分块表，保守投影光源范围立方体。若立方体跨越视点平面则覆盖整个视图，完全处于背后则排除。分块尺寸从 32 像素开始，需要时倍增，最多 4096 个分块。每块保留排序后前 32 个光源，全部分块最多 16384 个索引，与浏览器现有有界光照策略保持一致；过密局部光源可能被预算丢弃。每个像素只遍历原有直接八灯及至多 32 个分块候选，沿用光照、距离衰减、法线和材质计算。先选择坐标原点再量化分块，正确处理不满尺寸的边缘分块。反射视口和相机拥有独立光源选择与分块表；方向光阴影行为不变。

固定 512 × 17 RGBA32F 表每视图 139264 字节，最多两个受作用域管理的表。原生缓存保留精确的光源行、投影及物理尺寸。GLES3 分配上下文拥有的纹理，仅对新或未确认表更新子图像存储，复用未变的已确认数据并在 World 释放时回收资源。Metal 通过可借用的 EgretTiledLights3D 描述（egret_world3d_get_tiled_lights，主=0／镜像=1）使用同一 Rust 表布局，按版本复用不可变视图缓冲；变化时绝不覆写已排队数据。目前没有真实设备性能测量，这些上限不构成帧时保证。

## 验证（2026-11-30）

Windows NVIDIA GeForce RTX 5090 Laptop GPU（ANGLE GLES 3.0 / D3D11）实体显卡运行原创夹具 runtime-sdk/ios/tiled-light-metal-fixtures.mjs，主视口 145 × 97、独立反射器 81 × 65，共十种状态。单个有效直接点光源与其转至第九个分块光源后的整图逐字节相同。移动分块光源改变 2916 像素，对应直接光源及重返场景后画面完全相同。增加 16 个仅在相机附近的无关光源，使主视图及镜像产生不同的选择，各有九个额外光源，整图仍与原单有效直接光源逐字节相同。移除有效光源改变主视图及反射 5805 像素，重返后恢复原图。五次独立上下文恢复整图逐字节相同。两场景几何驻留有效载荷为 296 / 2072 字节，后续几何批次零字节，切换至独立 HUD 后全部回收。见[测量记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-tiled-lights-20261130.json)。

共享夹具也接入 Metal 工程检查。Windows GLES 结果、Java 测试和 Android／Harmony ARM64 交叉检查均不替代 Apple、Android 或 Harmony 实体设备性能及完整游戏验收。
