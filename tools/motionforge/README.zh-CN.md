# MotionForge

[English](README.md) | 简体中文

MotionForge 把一张角色原画和游戏需要的动作，做成带加权网格的 Spine 4.3（或 4.1）骨架、关键帧动作、离线预览和验收材料，服务于使用 Spine 制作动画的团队。每次构建都要先用对应版本的官方 Spine 运行时加载并播放，通过后才能发布。MotionForge 需要 Node 20 或更新版本；没有安装目标版本 spine-core 时，用 `--spine-runtime` 提供官方运行时。设计与验证见 [MotionForge](../../knowledge-base/Cns/docs/motionforge.md)，制作流程见 [Skill](skill/SKILL.zh-CN.md)。

```sh
node tools/motionforge/bin/motionforge.mjs new --name hero --art art.png --brief brief.md --output job
# 编写 job/cut-plan.json（或部件清单）和 job/motion-brief.json，然后：
node tools/motionforge/bin/motionforge.mjs build job
node tools/motionforge/bin/motionforge.mjs release-check job/build
```

| 文件 | 作用 |
| --- | --- |
| `bin/motionforge.mjs` | 命令行：`new`、`build`、`release-check`、`presets`。 |
| `lib/` | 拆图、绑定、动作、检查、官方 Spine 运行时检查（`official.mjs`）、预览及其自带的姿势求值器、PNG 与 ZIP 编解码，以及程序化示例角色。 |
| `presets/` | 可作为动作起点的关键姿势示例。 |
| `player.mjs` | 在没有安装 Spine 运行时的 Egret Engine 7 页面中，通过 `Mesh2D` 预览骨架。 |
| `skill/` | Skill 的说明和参考资料。 |
| `export.mjs` | 打包 Codex 插件和 WorkBuddy Skill。 |
| `sync-wing.mjs` | 把库和播放器复制到 Egret Wing。 |
| `verify-browser.mjs` | 在已安装的 Edge 中通过 WebGL2 和 WebGPU 播放示例角色并检查像素。 |

修改 `lib/`、`presets/` 或 `player.mjs` 后，运行 `node tools/motionforge/sync-wing.mjs`；测试要求 Wing 中的副本与源码一致。
