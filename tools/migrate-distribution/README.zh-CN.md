# Egret Migrate 迁移 CLI 与 AI Agent 技能包

[English](README.md) | 简体中文

`egret-migrate` 是将受支持的经典白鹭 5（Egret 5）游戏迁移至**白鹭引擎 7** 的一体化命令行工具、AI 编码 Agent 技能包（`SKILL.md` / `SKILL.zh-CN.md`）与运行时兼容桥接套件，旨在配合 **Codex / Claude Code / WorkBuddy** 自动完成旧工程盘点、转换、重建与双端实机对照，保留原有玩法与交互体验。

## 面向 AI 编码 Agent（Codex / Claude Code / WorkBuddy）快速上手

发行页提供 CLI 归档和便携技能 ZIP。对应版本在注册表上可用后，可按以下命令安装。[Migrate 1.0.4 发行页](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.4)

```sh
npm install --save-exact @egret/migrate@1.0.4
```

或从 GitHub Packages 安装（在 `.npmrc` 中配置 `@cnedwin:registry=https://npm.pkg.github.com`）：

```sh
npm install --save-exact @cnedwin/egret-migrate@1.0.4
```

一键将内置 Agent 技能导出到 Agent 的 `skills/` 目录（例如 `~/.codex/skills`、`./.claude/skills` 或 WorkBuddy 技能目录）：

```sh
npx --no-install egret-migrate skill --out ./.claude/skills
```

导出后，AI Agent 即可读取 `egret-migrate/SKILL.md`（或中文版 `SKILL.zh-CN.md`），自动串联调用 `inspect`、`convert`、`rebuild`、`compile-classic`、`compile-theme`、`verify` 与 `preview`。

## 核查 7.2.4 迁移

以下为 1.0.4 之后的开发选项，先用 `egret-migrate --help` 确认是否可用。参照 `egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput` 查询游戏所用版本、接口及其要求。分析别名时，给 gap-report、inspect 和 convert 传入 `--typescript <可信的 typescript@5.9.3 lib/typescript.js>`。重建和升级时再次传入，编译器需单独提供。使用 `--strict-api` 时，应在编译前解决诊断和功能缺口。在实际的 7.2.4 引擎文件上验证文本输入、点击页签和切换页面。

## 常用 CLI 命令

```sh
egret-migrate --version
egret-migrate doctor
egret-migrate gap-report --source <白鹭5旧工程> --merge-manifests --auto-bones
egret-migrate inspect --source <白鹭5旧工程> --merge-manifests --auto-bones
egret-migrate convert --source <白鹭5旧工程> --out <白鹭7新工程> [--engine <egret2d.mjs> --engine-version <7.x.y> --esbuild <esbuild模块>] --merge-manifests --auto-bones
egret-migrate rebuild --source <可编辑转换工程> --out <新构建目录> [--esbuild <esbuild模块>]
egret-migrate verify [--old <旧版HTML入口>] --converted <白鹭7新工程> --scenario <对照脚本.mjs> [--playwright <playwright模块>] --out <证据目录>
egret-migrate upgrade --source <白鹭7新工程> --out <体验升级工程> --preset hd-smooth
```

通过 `convert` 生成的白鹭 7 工程已自动内置所需兼容桥接模块，无需额外安装其他兼容包即可独立运行。高阶手工组装场景也可按需从本包直接导入 `@egret/migrate/web`、`@egret/migrate/protocol`、`@egret/migrate/theme-factories`、`@egret/migrate/android` 或 `@egret/migrate/scene`。

完整命令参数与适用边界详见：[Egret Migrate 中文说明](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.zh-CN.md)。
