# Egret game creation and offline guide

English | [简体中文](README.zh-CN.md)

This distribution uses the engine release version as its reference. Check which package you installed.

- `create-egret` creates a playable game in an empty directory. Run `create-egret sample` for a paddle game or `create-egret sample --3d` for a rolling ball. In the game directory run `npm install`, then `npm start`. Use the arrow keys or a pointer. In 3D, press Space to jump. Play again from the end screen.
- `@egret/guide` provides `egret-guide`. Ask `egret-guide "game.touchButton" --budget 800`, list areas with `egret-guide --list`, or find a game with `egret-guide --case "云灯守望"`. The catalog and cards work offline. Following a source link requires a network connection.
- Both bring a tool for 2D shaders. `.egret/tools/shader-2d/check.mjs <file>` checks a shader and `--preview <folder>` draws it; the skill beside it leads an agent through the work, from thirteen finished effects in `.egret/examples/shader-effects`.
- To add the guide to an existing game run `egret-guide init` in its root. This explicit command adds a private project copy under `.egret` and fills missing `AGENTS.md`, `CLAUDE.md` and `llms.txt`. It preserves existing files and refuses an existing `.egret`. If you have your own instructions, add the command below there. Reopen your agent from the game root.

Inside either game, run `node .egret/tools/guide-cli.mjs --card first-playable-world`. Ask the agent to try a visible first action and a restart. Check the installed API if the local guide reports a mismatch. An installed guide can also be used directly without copying it. No install hook changes your project.
