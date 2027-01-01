# Egret Wing

[简体中文](README.zh-CN.md)

Use Node.js 26.7.0 with npm. From a project folder, install one distribution. Both carry the workbench, its offline Engine 7.7.0 (standard Studio preset, without the optional `@egret/engine/display` module), twelve editable game templates and the gameplay gene library.

When starting a game in the editor, you can ask the AI for a one-page brief and approve it before work begins. Try the first playable build before choosing the next step. Preview and refine 3D models in the art and sound panel. Automatic cloud generation of 3D models is off by default, even with a provider key.

Bring a game made with Egret 5 in with **更多 → 导入白鹭 5 项目**. It becomes an Egret 7 project that your agent rewrites, and Wing compares the result with the original screen by screen. Menus, lists and pop-ups made from your own pictures can be edited on the stage.

The commands below select Wing 1.10.0. Check that your registry offers it first. If it does not, replace `@1.10.0` with `@1.9.0` to install [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0). Its Engine 7.6.0 pairs with RSDK 1.3.1 and Desktop Player 0.2.1. Wing 1.10.0 downloads `@egret/migrate@1.7.1` and TypeScript 5.9.3 from npm on the first Egret 5 import.

**Public npm**

```sh
npm install --ignore-scripts @egret/wing@1.10.0
```

**GitHub Packages**

Set `@cnedwin:registry=https://npm.pkg.github.com` in the consumer project's `.npmrc`. Use an account or workflow with read access to the package.

```sh
npm install --ignore-scripts @cnedwin/egret-wing@1.10.0
```

Keep npm's optional dependencies enabled so esbuild and TypeScript install the binaries for your system. Wing uses the installed Node runtime. Start the studio and open the local URL it prints.

```sh
npx --no-install egret-wing --no-open
```

To save a local version, install Git and configure your commit name and email. In a trusted game project, click **保存为版本**. Use **历史** to try an older version or restore a separate copy. Ordinary saves do not create commits, and Wing does not push them. For a personal game already saved to disk, run `npx --no-install egret-wing git save --project ./my-game` or `npx --no-install egret-wing git history --project ./my-game`. Replace the example path with your game folder.

With the studio running, list the saved games through either mini-game host or check a project's export locally.

```sh
npx --no-install wing-wechat --list
npx --no-install wing-douyin --list
npx --no-install wing-wechat five-lanterns
npx --no-install wing-douyin five-lanterns
```

For MCP, connect to the running workbench at `http://127.0.0.1:4777/mcp`, or start the separate stdio command `egret-wing-mcp` from the project's npm bin directory. Open a game in the workbench to inspect its gameplay suggestions. Editing through a coding agent requires configuring an agent. Browser playtests use a local supported browser. Node dependencies retain their own licenses. The package includes Egret's license and notice, licenses for the bundled UI libraries, and the Spine runtime license in `dist/vendor/spine/LICENSE`.

Run `npx --no-install egret-wing mobile --help` to check mobile export options. Native export is the default. Choose `--runtime h5` for offline web games. The [mobile guide](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/wing-mobile-builds.md) covers local builds, signing and synchronizing Android Studio, Xcode and DevEco Studio projects.

For native mobile builds, match the target platform and the project’s engine. For Engine 7.7.0, check that `kit.json` lists `version` as `1.4.1` and `engineVersion` as `7.7.0`. Set `EGRET_RSDK_ROOT` to the absolute path of the extracted kit root and restart Wing. An explicit path is the only location Wing checks.

**Upgrading from the official RSDK 1.4.0 kits.** These kits also list Engine 7.7.0, but strict native preparation rejects Wing exports, including 2D games. Each export has its own copy of `wing-session.mjs`. Keep the old export and use RSDK 1.4.1 to export the original Wing project to a new directory.

An in-app update leaves the installed CLI in place. If its version differs from the running workbench, the mobile panel hides the copyable command to avoid packaging with the wrong engine. Use **本机构建** in the panel or install the full matching version of Wing before using the CLI.

**PC export prototype.** In the desktop app, choose **发布与测试 → PC 版** or use the CLI to build an unsigned game for the current system. For Desktop Player 0.3.0, set `EGRET_RSDK_ROOT` to a full checkout with Studio 7.7.0 and `runtime-sdk/desktop`. Run `node runtime-sdk/desktop/release.mjs source` from its root and compare the version and source digest with `desktop-host.json`. The player tag alone still bundles Studio 7.6.0. Mobile kits omit the desktop tools.

For 3D, build from your Wing project with the desktop tools to produce composable World3D packets (`E3DB`). A mobile `game.mjs` may use a different packet format and fail at startup. GL compatibility mode supports 2D only. The Steam tool stages files locally. Upload them separately with SteamCMD.

**Local multiplayer.** Both npm and GitHub Packages omit the prebuilt EGS host. Open **More → Multiplayer service**. Wing can reuse an existing EGS 0.6.x, 0.7.x or 0.8.x host. If needed, it downloads the `@egret/egs` CLI and verifies the archive’s SHA-512 digest before building. The first build needs Rust 1.100.0, Cargo, a linker and network access. The full Wing 1.10.0 Windows installer includes EGS 0.8.5 for offline quiz playtests. Set public endpoints in **Publish and Test** before export.

In the desktop app, an update from the full npm package refreshes the engine and templates. A lightweight signed ZIP reuses those from the base installation. Both keep your existing EGS host. EGS 0.8.4 from Wing 1.9.0 and EGS 0.8.3 from Wing 1.8.1 still work offline. To upgrade a host managed by Wing, finish the match, choose **检查更新 → 更新 EGS** and confirm. If the download fails verification, the current room stays open. A successful upgrade starts a new room.

Updating the host leaves the project’s engine and client dependencies unchanged. Pair `@egret/egs-client` 0.8.5 with Engine 7.7.0, 0.8.4 with 7.6.0, 0.8.3 with 7.5.0 and 0.8.2 with 7.4.0.

Usage statistics are off by default. Use **More → Privacy and usage statistics** to opt in for this channel or withdraw and delete its random ID. Desktop and npm use separate settings. Set `EGRET_WING_TELEMETRY=0` before launch to block both. See [usage statistics](https://github.com/cnedwin/Egret_rebuild/blob/main/Wing/docs/TELEMETRY_SERVER.md).
