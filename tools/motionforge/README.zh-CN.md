# MotionForge

[English](README.md) | 简体中文

Wing 使用 MotionForge 库制作可编辑的白鹭龙骨角色。在「复古 → 骨骼动画 → 新建 / 导入 → 导入分层原画」选择包含 `source/character.png` 的文件夹，提供 `parts/manifest.json` 和各层 PNG，或一份 `cut-plan.json`。浏览器导入只读取标准路径，最多 96 个文件，合计不超过 14 MiB。可在 `motion-brief.json` 中提供关键姿态，导入用的副本中请移除 `motion-plan.json`。Wing 服务端的 `generateAgentBonesCharacter` 也可以读取本地 `artworkDir`。白鹭龙骨在游戏和编辑器中共用同一个求值器。

正面站姿角色的颈部可辨、双脚分开时，可在 Wing 选「单张原画」，绑定前拖动估算出的关节点。本地自动化调用 Wing 时，`artworkDir` 中只放 `source/character.png`，可再放一份 `joints.json`，其中的 `joints` 字段取自 `previewArtwork` 返回的关节点并按需修正。坐标以原图左上角为原点，单位为像素。若工作线程给出了衣袖或衣摆分界，请核对后将 `guides` 与 `joints` 一并提供。Wing 会用邻近纹理补绘不透明部件下的区域。单图识别由 Wing 提供，MotionForge 命令行继续使用切图计划或分层输入。

MotionForge 命令行工具把一张角色原画和游戏需要的动作，做成带加权网格的 Spine 4.3（或 4.1）骨架、关键帧动作、离线预览和验收材料，服务于使用 Spine 制作动画的团队。每次构建都要先用对应版本的官方 Spine 运行时加载并播放，通过后才能发布。MotionForge 需要 Node 20 或更新版本；没有安装目标版本 spine-core 时，用 `--spine-runtime` 提供官方运行时。设计与验证见 [MotionForge](../../knowledge-base/Cns/docs/motionforge.md)，制作流程见 [Skill](skill/SKILL.zh-CN.md)。

```sh
node tools/motionforge/bin/motionforge.mjs new --name hero --art art.png --brief brief.md --output job
# 编写 job/cut-plan.json（或部件清单）和 job/motion-brief.json，然后：
node tools/motionforge/bin/motionforge.mjs build job
node tools/motionforge/bin/motionforge.mjs release-check job/build
```

| 文件 | 作用 |
| --- | --- |
| `bin/motionforge.mjs` | 命令行：`new`、`cut`、`build`、`runtime-check`、`frames`、`release-check`、`presets`。 |
| `lib/` | 拆图、绑定、动作、检查、官方 Spine 运行时检查（`official.mjs`）及其审查页（`official-viewer.mjs`）、预览及其自带的姿势求值器、无需浏览器的帧图和拆图叠加图（`inspect.mjs`）、PNG 与 ZIP 编解码，以及程序化示例角色。 |
| `presets/` | 可作为动作起点的关键姿势示例。 |
| `skill/` | Skill 的说明和参考资料。 |
| `export.mjs` | 打包 Codex 插件和 WorkBuddy Skill，各附一份 README。 |
| `demos.mjs` | 客户交付包中的演示角色，以及为它们编写的动作需求。 |
| `deliver.mjs` | 制作客户交付包：演示角色经官方运行时检查、录制、审查并通过发布检查，连同安装包、首页和说明文档打成一个压缩包。 |
| `sync-wing.mjs` | 把库复制到 Egret Wing，并复制 Wing 游戏播放 Spine 角色所用的官方 Spine Core 4.3.13。 |
| `verify-browser.mjs` | 在已安装的 Edge 中通过 WebGL2 和 WebGPU，用基于官方 Spine 运行时的 Wing 播放器播放示例角色并检查像素。 |

游戏使用对应版本的官方 Spine 运行时播放命令行工具导出的 Spine 文件。修改 `lib/` 或 `presets/` 后，运行 `node tools/motionforge/sync-wing.mjs`；测试要求 Wing 中的副本与来源一致。
