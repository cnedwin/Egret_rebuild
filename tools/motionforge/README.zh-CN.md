# MotionForge

[English](README.md) | 简体中文

MotionForge 把一张角色原画和游戏需要的动作，做成带加权网格的 Spine 4.3（或 4.1）骨架、关键帧动作、离线预览和验收材料，只需要 Node 20 或更新版本。设计与验证见 [MotionForge](../../knowledge-base/Cns/docs/motionforge.md)，制作流程见 [Skill](skill/SKILL.zh-CN.md)。

```sh
node tools/motionforge/bin/motionforge.mjs new --name hero --art art.png --brief brief.md --output job
# 编写 job/cut-plan.json（或部件清单）和 job/motion-brief.json，然后：
node tools/motionforge/bin/motionforge.mjs build job
node tools/motionforge/bin/motionforge.mjs release-check job/build
```

| 文件 | 作用 |
| --- | --- |
| `bin/motionforge.mjs` | 命令行：`new`、`build`、`release-check`、`presets`。 |
| `lib/` | 拆图、绑定、动作、检查、预览、自研姿势求值器、PNG 与 ZIP 编解码，以及程序化示例角色。 |
| `presets/` | 可作为动作起点的关键姿势示例。 |
| `player.mjs` | 在 Egret Engine 7 游戏中通过 `Mesh2D` 播放骨架，不需要 Spine 运行时。 |
| `skill/` | Skill 的说明和参考资料。 |
| `export.mjs` | 打包 Codex 插件和 WorkBuddy Skill。 |
| `sync-wing.mjs` | 把库和播放器复制到 Egret Wing。 |
| `verify-browser.mjs` | 在已安装的 Edge 中通过 WebGL2 和 WebGPU 播放示例角色并检查像素。 |

修改 `lib/`、`presets/` 或 `player.mjs` 后，运行 `node tools/motionforge/sync-wing.mjs`；测试要求 Wing 中的副本与源码一致。
