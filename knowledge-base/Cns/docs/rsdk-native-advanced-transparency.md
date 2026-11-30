# 原生 World3D 高级透明材质（可组合 v9）

[English](../../en/docs/rsdk-native-advanced-transparency.md)

除了加色混合实例组，普通透明混合的刚性实例组也支持保留原始活跃行顺序。显式透明绘制标记允许材质与实例线性 RGB 取值 0–16，实例 alpha 和材质不透明度取值 0–1，并独立选择是否写入深度。Standard 与 Unlit 材质沿用现有表面规则。几何、实例行、数据包和贴图上限不变；同一帧按渲染中立绘制列表的可见顺序执行。普通透明绘制保留深度测试且不得投射方向光阴影。本版本不增加骨骼实例组、逐实例排序、任意材质着色器或软粒子。

```js
const world = createPortableWorld3D(() => ({ scene, camera }), {
  composableWorld3D: true,
  composableAdvancedTransparency: true,
  residentGeometry: true,
  streamGeometry: true
});
// defineSharedGame requirements include world3d, world3d.composable
// and world3d.composableAdvancedTransparency.
```

运行时必须协商实际 `worldComposableVersion() >= 9`。Android、iOS、HarmonyOS 使用同一功能声明。v5 仍由独立开关控制，仅支持归一化 RGBA 加色粒子，且不写深度。v9 适配器对其所有透明绘制使用高级标记，同时打开 v5 也如此。不透明和裁剪实例组仍要求归一化 RGB 及不透明 alpha。不透明材质可在渐变结束时保留接近 1 的不透明度：不透明绘制忽略此标量，保留原数据包字节。裁剪校验不变。

E3DB 保留 132 字节绘制记录及可变实例数据段。绘制标记位 6 代表高级透明，必须与混合位 2 同时启用；位 7 独立开启深度写入，必须有位 6。实例标记位 0 为颜色，位 1 为 v5 归一化加色，位 2 为高级透明；两种行模式互斥，实例组必须与对应绘制匹配。原生解码在增量合并后重新校验整个颜色段，不能通过修改标记把历史 HDR 或非不透明行混入旧版模式。不增加辅助表、第二几何资源池、排序阶段或完整帧复制。

C 接口 `egret_world3d_get_depth_write(world, drawIndex)` 返回 1 / 0，绘制不存在时返回 -1。原有混合与材质描述布局不变。GLES3 将深度写入掩码与混合方程独立切换，Metal 将原深度状态与混合管线独立选择。恢复沿用原始采集帧，保留精确标记及完整不可变驻留数据。

## 验证（2026-11-30）

Windows NVIDIA GeForce RTX 5090 Laptop GPU 实体显卡、ANGLE GLES 3.0 / D3D11 环境，原创程序化夹具 `runtime-sdk/ios/transparency-metal-fixtures.mjs` 验证实例写深度、普通绘制写深度、均不写深度、加色 HDR 和恢复不透明五种状态，共十个分析像素探点（最大通道误差 1）。首帧几何批次 332 字节，几何驻留 296 字节，活跃实例行 80 字节；后续几何批次为零。逐帧实例上传 80/0/0/16/16 字节。每个状态实际绘制三次，其中一次实例化。三次独立设备上下文重建后整图逐字节相同；切换到独立 HUD 后几何及行驻留均为零。见[测量记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-advanced-transparency-20261130.json)。

共享夹具也接入 Metal 工程测试；Apple 硬件与移动端玩法及性能是独立验收，不能由 Windows GLES3 推导。原生宿主单测与交叉构建验证对应协议行为，不等于完整游戏验收。
