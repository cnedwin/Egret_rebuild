# 引擎与版本

## 选择 Spine 版本

默认输出 Spine JSON 4.3；需要 4.1 的运行时可用 `--spine 4.1`（或在 `job.json` 中写 `"spine": "4.1"`）。版本头写的是检查格式时所用的 Spine Core 版本（4.3.13 或 4.1.24），不是 Editor 版本。MotionForge 只写两个版本读法相同的子集：骨骼、插槽、区域和加权网格附件、旋转/平移/缩放/切变时间轴、附件和颜色切换、网格变形关键帧、绘制顺序和事件；不包含约束和物理。

## 官方 Spine 运行时是基准

MotionForge 为 Spine 制作流程生产资源；它不是 Spine 运行时，也不取代 Spine。每次构建都会用对应版本的官方 Spine 运行时加载并播放输出，只有通过后候选才能发布。它自己的求值器只用于离线预览和快速几何检查，且必须与官方运行时一致。发布 Spine 动画的游戏在 Spine 许可下使用官方运行时，该许可要求基于这些运行时的产品的每位用户都持有 Spine Editor 许可：<https://esotericsoftware.com/spine-runtimes-license>。MotionForge 采用 Apache-2.0，它写出的数据归你所有。

## Egret Engine 7

- 持有 Spine 许可时，通过 `@egret/spine` 加载 4.3 输出（`createSpineContentLoader` / `createManifestSpineContentLoader`，再用 `createSpineInstance` 和 `createSpineDisplay`）。它的加载器只接受 4.3 导出。
- Egret Wing 游戏用官方 Spine Core 4.3.13 播放 Spine 4.3 角色，包括 MotionForge 生成的角色；带有该运行时的游戏发布时须遵守 Spine 的授权条件。MotionForge 自己的播放器只在 Wing 工作台中预览主角。

## 其他引擎

任何 Spine 4.3 或 4.1 运行时都能读取输出。先确认引擎自身的 Spine 版本；4.2 运行时需要单独检查。在称其为在目标引擎上通过验收之前，请在该引擎及其设备上验证角色。
