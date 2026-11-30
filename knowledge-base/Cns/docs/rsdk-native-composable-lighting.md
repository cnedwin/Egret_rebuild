# 原生可组合光照（R2 第一批）

[English](../../en/docs/rsdk-native-composable-lighting.md)

高频光照与材质组合基于 [R1](rsdk-native-full-runtime.md)。E3DB 保留驻留几何、实例、调色板、材质及 HUD 段；版本 2 独立启用现有有界 LIT1 段：

```js
createPortableWorld3D(view, {
  composableWorld3D: true,
  composableLighting: true,
  residentGeometry: true,
  streamGeometry: true
});
```

共享游戏同时声明 `world3d.composable` 和 `world3d.composableLighting`。后者要求实际协商的可组合原生版本 2；不能凭平台名称猜测能力，也不能在版本 1 宿主静默降级。本段新增第二方向补光、最多八个点光、按材质启用的指数雾。GLES3 与 Metal 使用相同 Standard GGX／Schlick 及距离衰减公式。Unlit 材质仍可选择雾。现有着色器、材质、纹理与几何限制保持。

E3DB 字节布局、132 字节绘制记录、有界几何分包和不可变同游戏时刻恢复保持。仅增加现有 LIT1 数据（在绘制表与 HUD 之间）；非零阴影大小、阴影专用策略、反射及任意 FX 拒绝。已有独立协商的 Android 高级配置不受影响。本批不是完整 R2：剪裁透明阴影、单个／级联／点光阴影、更多 PBR 贴图、采样及纹理管线仍属后续工作。

原生帧解码器返回有界 C 光照描述符，仅当前解码有效。Metal 构建对齐的 GPU 光照块，每帧重置，按材质选择雾标记。Android 页访问同样在复制纹理页前验证准入 LIT1 布局。几何与实例更新生命周期不变。

```sh
node --test runtime-sdk/project/world3d-composable.test.mjs runtime-sdk/project/shared-game.test.mjs
node runtime-sdk/examples/mixed-fps/prepare.mjs <固定-FPS-目录> <新工程> --lighting
```

原模型 FPS 样例为 R1 材质场景增加光照／雾开关。验证记录与源码准入、构建及设备可用性分别保存；短功能检查不推断原生性能优势。

### 限定实测 — 2026 年 11 月 30 日

[设备记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-lighting-20261130.json)。Windows RTX 5090 ANGLE GLES3 实际渲染：四状态八个独立分析像素探针最大通道误差为 1；实例化受光面响应点光、补光与指数雾，关闭雾的 Unlit 面不变，清除光照及恢复雾帧均逐像素一致。初始几何批 640 字节、实例上传 64 字节；之后仅光照变化均为零。几何驻留 592 字节。

原模型 FPS 固定六次世界绘制与 189,652 个三角形。Fold7 Android 17 裁剪 V8 Release APK：开关改变 1,616,240 个比较像素中的 147,797 个，未重复上传几何或实例行；自动与显式分组、前台恢复、清除光照画面均逐像素一致。短时提交间隔 p95 8.872–9.671 ms（预热后 180 样本）。Windows 硬件 WebGL2 和 WebGPU 清除后均与初始画面一致；初次 WebGL2 超时来自实际页面后台化，仅复跑该后端并通过。不推断长期对比性能或实体 Apple／鸿蒙结果。

商用 DevEco ARM64 Release HAP 同样构建通过（9,377,494 字节，未签名）；独立测试包签名边界保持。

## R2 后续批次：可组合方向阴影

版本 3 在 composableWorld3D、composableLighting 之外独立启用 composableShadows: true，共享游戏声明 world3d.composableShadows。版本 1／2 宿主拒绝实际阴影内容。复用 LIT1 单方向深度目标（64–2048 的二次幂，半径至多图块一半）。原生深度遍复用实际网格、实例、调色板以及颜色纹理与顶点 Alpha 剪裁；被剪裁的纹素不写阴影深度。阴影专用绘制参与资源所有权、不进入主色遍。既有 64 MiB 附件预算计入阴影深度和 HUD 目标；普通透明可受光而不投射阴影。不准入级联、点光或聚光阴影图。

复跑：node runtime-sdk/examples/mixed-fps/prepare.mjs <固定-FPS-目录> <新工程> --shadow。

[设备记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-shadow-20261130.json)。Windows RTX 5090 GLES3 实际五状态剪裁阴影：完全剪裁投射者与无投射者一致；可见投射者让 334 个受光像素降低至少 10 RGB 级，完整恢复与清除均一致。初始几何 640 字节、实例 64 字节；之后仅材质或阴影变化不重传。Fold7 实际 FPS Release APK：比较像素改变 35,855 个，恢复和清除一致；含阴影的世界绘制 7→10，三角形 189,654→379,300。无阴影短时提交间隔 p95 8.781 ms、有阴影 9.644 ms，不是成对性能验收。Windows WebGL2 与 WebGPU 阴影开关和清除通过；商用 ARM64 HAP 未签名构建成功（9,382,136 字节）。实体 Apple／鸿蒙未验收，不宣称完整 R2 或原生性能优势。

最终 [Apple v3 CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46386224881/job/141737124476) 在 84874023 的 Apple Paravirtual 设备上通过五个组合阴影状态及 334 个变暗的接收像素；基础检查亦通过 22 帧、4,196 个解析像素探针。iOS 26.2 iPhone 16 模拟器作业验证 JSC、Rust、Metal 像素、释放与重建。[#649](https://github.com/cnedwin/Egret_rebuild/pull/649) 已合入 main 的 87be9b95。此为该 v3 提交的托管 Metal 和模拟器结果，不是实体 iPhone 或累计 v4–v5 验收。

R2 v2 最终 [Apple CI](https://github.com/cnedwin/Egret_rebuild/actions/runs/46382434271/job/141724478149) 在 Apple Paravirtual Metal 通过四状态组合光照及 iOS 模拟器门禁。[#648](https://github.com/cnedwin/Egret_rebuild/pull/648) 已合入；实体 iPhone 未验收。

## 可组合材质贴图（第 4 版）

在 E3DB 驻留增量协议中启用 `composablePbrMaps: true` 并声明 `world3d.composablePbrMaps`。第 4 版在 WFX1 中接收有界 MAT1 绘制表，独立于 LIT1 直接光照及阴影。自发光贴图使用 sRGB 颜色视图，环境遮蔽使用线性数据视图；遮蔽强度 [0,1] 仅减弱环境／半球漫反射，不改变直接光照和自发光。缺失或类型错误的贴图在提交前拒绝，替换与同刻恢复延续现有驻留契约。不会扩大无光照材质、不支持的采样、自定义着色器和任意浏览器 API 的准入；旧 E3D8 拒绝新增块。

```sh
node --test runtime-sdk/project/world3d-composable-pbr-maps.test.mjs
node runtime-sdk/examples/mixed-fps/prepare.mjs <pinned-FPS-directory> <new-project> --maps
```

[11 月 30 日范围验收](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-composable-maps-20261130.json)：RTX 5090 ANGLE GLES3 六状态、八个解析像素完全一致；替换改变 1,470 像素，清除及直接光照遮蔽对照一致，几何和行稳态驻留、恢复精确。Fold7 裁剪 V8 原生 GLES3 切换贴图改变 44,192 像素，绘制、三角形和几何提交量不变，后台恢复及清除逐像素一致。短时提交间隔 p95 为关闭 9.104 ms、开启 9.636 ms，不作为吞吐优势。WebGL2 测试在切换着色变体时补齐公开的 `material.touch()` 后通过；WebGPU 在夹具修正前通过，之后两次截屏超时，保留独立记录，不声称修正后完整 WebGPU 或跨后端画面一致。商业 HAP 未签名构建成功，Apple Metal 等待 CI，实体 Apple／鸿蒙仍需验收。

最终 [#650 Apple 门禁](https://github.com/cnedwin/Egret_rebuild/actions/runs/46392485109/job/141758127143) 在 2bad20ce 的 Apple Paravirtual Metal 上通过 22 个基线帧／4,196 个探针，以及六个 PBR 材质图状态（sRGB 自发光、AO 与直接光照区别、用途拒绝、替换和恢复）。iOS 模拟器门禁也通过，实体 iPhone 尚未验收。主干合并为 6688b4c9003a245b8e3fecefd4c66709ff1dd1ea。
