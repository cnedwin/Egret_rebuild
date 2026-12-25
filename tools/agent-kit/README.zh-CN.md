# 白鹭游戏建项与离线指南

[English](README.md) | 简体中文

指南以同批引擎发行版为参考。请先确认安装的包名。

- `create-egret` 在空目录创建可玩的游戏。执行 `create-egret sample` 创建弹板游戏，或执行 `create-egret sample --3d` 创建滚球游戏。进入目录，运行 `npm install` 和 `npm start`。用方向键或指针移动，3D 关卡按空格跳跃，结算后点击重开。
- `@egret/guide` 提供 `egret-guide` 命令。运行 `egret-guide "game.touchButton" --budget 800` 查询用法，`egret-guide --list` 列出领域，`egret-guide --case "云灯守望"` 查找游戏案例。索引与卡片可离线读取，访问案例源码链接需要联网。
- 两个包都带有 2D 着色器工具。`.egret/tools/shader-2d/check.mjs <文件>` 检查着色器，加 `--preview <目录>` 画出来；旁边的 skill 带着 Agent 走完整个过程，从 `.egret/examples/shader-effects` 里十三个现成效果开始。
- 在已有项目的根目录主动执行 `egret-guide init`，会在 `.egret` 下添加项目专用副本，补齐缺失的 `AGENTS.md`、`CLAUDE.md` 和 `llms.txt`。已有文件会保留，若已存在 `.egret` 则拒绝写入。已有自定义指令时，请将下方命令加入原指令，并从项目根目录重新打开智能体。

两种项目都可以运行 `node .egret/tools/guide-cli.mjs --card first-playable-world`。请智能体实际核对首次操作带来的画面变化和重开。若提示版本不匹配，以实际安装的 API 为准。也可直接查询已安装的指南，无须复制。安装过程不会通过钩子改写项目。
