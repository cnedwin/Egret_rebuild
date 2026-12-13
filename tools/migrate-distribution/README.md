# Egret Migrate CLI & AI Agent Skill

English | [简体中文](README.zh-CN.md)

`egret-migrate` is the unified command-line tool, AI coding-agent skill (`SKILL.md` / `SKILL.zh-CN.md`), and runtime compatibility toolkit for migrating supported classic Egret 5 games to **Egret Engine 7** while preserving gameplay, EUI skins, skeletal animations, saves, and multiplayer protocols.

## Quick start for AI coding agents (Codex / Claude Code / WorkBuddy)

The release page provides the CLI archive and portable skill ZIP. Use the following registry commands once the chosen registry lists the version. [Migrate 1.0.4 release](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.0.4)

```sh
npm install --save-exact @egret/migrate@1.0.4
```

Or install from GitHub Packages (with `@cnedwin:registry=https://npm.pkg.github.com` in `.npmrc`):

```sh
npm install --save-exact @cnedwin/egret-migrate@1.0.4
```

Export the built-in agent skill directly into your agent's `skills/` directory (such as `~/.codex/skills`, `./.claude/skills`, or your WorkBuddy workspace skills folder):

```sh
npx --no-install egret-migrate skill --out ./.claude/skills
```

Your coding agent can then follow `egret-migrate/SKILL.md` to drive `inspect`, `convert`, `rebuild`, `compile-classic`, `compile-theme`, `verify`, and `preview` end to end.

## Reviewing a 7.2.4 migration

Check `egret-migrate --help` for these development options added after 1.0.4. Use `egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput` to look up a binding and its requirements. Replace the version and symbol with those of your game. For alias-aware analysis, pass `--typescript <trusted typescript@5.9.3 lib/typescript.js>` to gap-report, inspect and convert. Repeat the flag on rebuild and upgrade. The compiler is supplied separately. With `--strict-api`, resolve diagnostics and missing features before compiling. Test the actual 7.2.4 bundle, including text input, tab clicks and page changes.

## Core CLI commands

```sh
egret-migrate --version
egret-migrate doctor
egret-migrate gap-report --source <Egret-5-project> --merge-manifests --auto-bones
egret-migrate inspect --source <Egret-5-project> --merge-manifests --auto-bones
egret-migrate convert --source <Egret-5-project> --out <Egret-7-project> [--engine <egret2d.mjs> --engine-version <7.x.y> --esbuild <esbuild-module>] --merge-manifests --auto-bones
egret-migrate rebuild --source <editable-conversion> --out <new-build-dir> [--esbuild <esbuild-module>]
egret-migrate verify [--old <old-index.html>] --converted <Egret-7-project> --scenario <scenario.mjs> [--playwright <playwright-module>] --out <evidence-dir>
egret-migrate upgrade --source <Egret-7-project> --out <upgraded-project> --preset hd-smooth
```

Converted projects already bundle the required classic compatibility bridges locally and run without extra runtime dependencies. Advanced projects that wire custom assemblies manually may also import `@egret/migrate/web`, `@egret/migrate/protocol`, `@egret/migrate/theme-factories`, `@egret/migrate/android`, or `@egret/migrate/scene`.

Full workflow documentation and scope boundaries: [Egret Migrate guide](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.md).
