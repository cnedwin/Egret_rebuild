# 引擎与版本

## 选择 Spine 版本

默认输出 Spine JSON 4.3，这也是正式发布的工具所支持的版本；`--spine 4.1`（或在 `job.json` 中写 `"spine": "4.1"`）为运行时需要 4.1 的团队输出 4.1，由团队用自备的 4.1 运行时检查。版本头写的是格式所对照检查的 Spine Core 版本（4.3.13 或 4.1.24），不是 Editor 版本。MotionForge 只写两个版本读法相同的子集：骨骼、插槽、区域和加权网格附件、旋转/平移/缩放/切变时间轴、附件和颜色切换、网格变形关键帧、绘制顺序和事件。不含约束和物理。

## 官方 Spine 运行时是基准

MotionForge 为 Spine 制作流程制作素材；它不是 Spine 运行时，也不取代 Spine。每次构建都会用对应版本的官方 Spine 运行时加载并播放输出，只有通过后候选才能发布。它自己的求值器只用于离线预览和快速几何检查，并且必须与官方运行时一致。使用官方运行时进行开发的团队需要 Spine Editor 授权，具体见 Spine Runtimes 许可协议：<https://esotericsoftware.com/spine-runtimes-license>。MotionForge 以 Apache-2.0 发布，它写出的数据归你所有。

## 获取官方运行时

- **4.3：** 在项目或任务目录运行 `npm install @esotericsoftware/spine-core@4.3.13`。构建会依次在任务目录、运行命令的目录和工具旁边查找它。`--spine-runtime <目录>` 可指定任意位置的 spine-core 包目录。
- **4.1：** 用 `--spine-runtime` 指向正版 Spine 发行包中的 Spine Web Player 脚本。文件名必须带版本号，MotionForge 靠它识别版本：例如把 `spine-player.min.js` 改名为 `spine-player-4.1.56.min.js`。把它的样式表放在旁边，文件名相同、扩展名为 `.css`，官方运行时播放页才能使用。
- `MOTIONFORGE_SPINE_RUNTIME` 可为一次会话中的所有构建指定运行时。

## Spine Editor

`editor/` 中是供 Spine Editor 使用的骨架 JSON 和部件图片：在不低于输出版本的 Editor 中使用 **Import Data**，选择 `editor/<名称>.json`，并让 `images/` 保持在它旁边。在 Editor 中所做的修改只保存在 Editor 的项目里。下一次 MotionForge 构建会根据任务重新写出文件，不会读取这些修改；因此要么把 Editor 中的改动同步回动作需求或计划文件，要么从此在 Editor 中继续制作。

## Egret Engine 7

- 持有 Spine 授权时，通过 `@egret/spine` 加载 4.3 输出（`createSpineContentLoader` / `createManifestSpineContentLoader`，再用 `createSpineInstance` 和 `createSpineDisplay`）。它的加载器只接受 4.3 导出。
- Egret Wing 游戏用官方 Spine Core 4.3.13 播放 Spine 4.3 角色。

## 其他引擎和版本

任何 Spine 4.3 或 4.1 运行时都能读取输出。先确认引擎自身的 Spine 版本。4.2 运行时：把 4.1 的 `editor/` 输出导入 Spine Editor 4.2，再从中导出；3.8 等更早的运行时不在支持范围内。在称其为在目标引擎上通过验收之前，请在该引擎及其设备上验证角色。
