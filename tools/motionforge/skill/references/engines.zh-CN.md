# 引擎与版本

## 选择 Spine 版本

默认输出 Spine JSON 4.3；需要 4.1 的运行时可用 `--spine 4.1`（或在 `job.json` 中写 `"spine": "4.1"`）。版本头写的是检查格式时所用的 Spine Core 版本（4.3.13 或 4.1.24），不是 Editor 版本。MotionForge 只写两个版本读法相同的子集：骨骼、插槽、区域和加权网格附件、旋转/平移/缩放/切变时间轴、附件和颜色切换、网格变形关键帧、绘制顺序和事件；不包含约束和物理。

## 许可

MotionForge 采用 Apache-2.0，它的预览和检查也是，因为两者使用它自己的求值器。用官方 Spine 运行时播放输出受 Spine 运行时许可约束，该许可要求基于这些运行时的产品的每位用户都持有 Spine Editor 许可。在用官方运行时发布游戏之前请阅读：<https://esotericsoftware.com/spine-runtimes-license>。MotionForge 写出的数据归你所有。

## Egret Engine 7

- 持有 Spine 许可时，通过 `@egret/spine` 加载 4.3 输出（`createSpineContentLoader` / `createManifestSpineContentLoader`，再用 `createSpineInstance` 和 `createSpineDisplay`）。它的加载器只接受 4.3 导出。
- Egret Wing 在游戏中用 MotionForge 自己的播放器播放 MotionForge 角色，该播放器通过 Egret 的 `Mesh2D` 绘制，不需要 Spine 运行时。

## 其他引擎

任何 Spine 4.3 或 4.1 运行时都能读取输出。先确认引擎自身的 Spine 版本；4.2 运行时需要单独检查。在称其为在目标引擎上通过验收之前，请在该引擎及其设备上验证角色。
