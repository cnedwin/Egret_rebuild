# 原生 UI Alpha 遮罩

[English](../../en/docs/rsdk-native-alpha-mask.md)

独立 `ui.alphaMask` 能力扩展现有 EGR6 隔离效果，不改变基础包身份或旧 SDK API。原生宿主实际公布 `projectMaskVersion() >= 1`；旧宿主拒绝遮罩请求。游戏清单声明能力，仍使用原有 Sprite 效果：

```js
panel.renderEffect = {
  alphaMask: bitmap,
  maskRect: { x: 0, y: 0, width: 272, height: 320 },
  blurRadius: 1
};
```

开发者将遮罩 Bitmap 的自有图片发布为驻留纹理页。可选 EGR6 效果进入标记 8 恰加 44 字节：页槽号、舞台到局部的六个 float32 仿射系数和矩形四个 float32 字段。最终预乘 Alpha 滤镜结果乘以半开遮罩矩形内最近纹素的 Alpha。支持变换后的效果组、颜色矩阵、模糊及既有发光路径，包括 3D HUD。缺失或释放的遮罩页拒绝而非忽略；替换沿用现有页所有权和设备代际恢复，不增加超过既有限制的效果目标。

样例为 `runtime-sdk/examples/alpha-mask-ui`。使用既有原生导出器与共享浏览器参考。左控件替换遮罩；右控件切换旋转、缩放与模糊。旧页句柄不得释放同槽新所有者。

## 证据

[设备记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-alpha-mask-20261130.json)。Windows RTX 5090 ANGLE GLES3 实际五夹具含 3D HUD，30 个分析像素探针最大通道误差 1；缺失／释放页拒绝，零 Alpha 替换清除，恢复完全一致、世界几何退休。Fold7 裁剪 V8 Release APK：更换遮罩改变 1,270,080 个比较面板像素中的 274,428 个，仿射／模糊改变 372,979 个；后台恢复、返回原遮罩及重开完全一致。浏览器 WebGL2 与 WebGPU 换页、倾斜及返回比较计数一致、恢复准确。参考入口最初错误禁用了效果，修正共享 Host 的 enableEffects 参数后双后端通过。商用 HarmonyOS ARM64 HAP 未签名构建成功（3,255,008 字节）。托管 Metal 夹具由 CI 运行，实体 iPhone／鸿蒙尚未验收。

本项是有界 Alpha 遮罩，不代表任意旋转裁剪、所有 UI 行为、完整 R3 或已证明原生性能优势。

最终 [#650 Apple 门禁](https://github.com/cnedwin/Egret_rebuild/actions/runs/46392485109/job/141758127143) 在 2bad20ce 的 Apple Paravirtual Metal 上通过 22 个基线帧／4,196 个探针，以及五个 Alpha 遮罩帧（最近邻采样、变换遮罩、滤镜后覆盖、驻留几何及恢复）。托管模拟器门禁通过，不据此推断实体 iPhone 或鸿蒙验收。
