# Egret Wing

[简体中文](README.zh-CN.md)

Use Node.js 26.7.0 with npm. From a project folder, install one distribution. Both carry the workbench, its offline engine, twelve editable game templates and the gameplay gene library.

When starting a game in the editor, you can ask the AI for a one-page brief and approve it before work begins. Try the first playable build before choosing the next step. Preview and refine 3D models in the art and sound panel. Automatic cloud generation of 3D models is off by default, even with a provider key.

Bring a game made with Egret 5 in with **更多 → 导入白鹭 5 项目**. It becomes an Egret 7 project that your agent rewrites, and Wing compares the result with the original screen by screen. Menus, lists and pop-ups made from your own pictures can be edited on the stage.

The commands below select Wing 1.8.1. Check that your registry offers it first. If it does not, replace `@1.8.1` with `@1.8.0` to install [Wing 1.8.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.8.0). Importing an Egret 5 project with Wing 1.8.1 requires `@egret/migrate@1.5.0` and TypeScript 5.9.3 from npm on first use.

**Public npm**

```sh
npm install --ignore-scripts @egret/wing@1.8.1
```

**GitHub Packages**

Set `@cnedwin:registry=https://npm.pkg.github.com` in the consumer project's `.npmrc`. Use an account or workflow with read access to the package.

```sh
npm install --ignore-scripts @cnedwin/egret-wing@1.8.1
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

Run `npx --no-install egret-wing mobile --help` to check mobile export options. Native export is the default. Wing 1.8.1 bundles Engine 7.5.0 for use with RSDK 1.3.0. Use a target RSDK kit that matches the project engine version exactly and set `EGRET_RSDK_ROOT` to the absolute path of its extracted root. Choose `--runtime h5` for offline web games. The [mobile guide](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/wing-mobile-builds.md) covers local builds, signing and synchronizing Android Studio, Xcode and DevEco Studio projects.

**PC export prototype.** Use **发布与测试 → PC 版** in the desktop app or the CLI to build an unsigned game for the current system. Set `EGRET_RSDK_ROOT` to a matching full engine checkout that contains `runtime-sdk/desktop`. Mobile kits omit the desktop tools. The Steam tool stages files locally. Upload them separately with SteamCMD.

**Local multiplayer.** Both npm and GitHub Packages omit the prebuilt EGS host. Open **More → Multiplayer service**. Wing can reuse an existing EGS 0.6.x, 0.7.x or 0.8.x host. If needed, it downloads the `@egret/egs` CLI and verifies the archive’s SHA-512 digest before building. The first build needs Rust 1.100.0, Cargo, a linker and network access. The full Wing 1.8.1 Windows installer includes EGS 0.8.3 for offline quiz playtests. Set public endpoints in **Publish and Test** before export.

Updating the host leaves your project’s engine version and client dependencies unchanged. Use `@egret/egs-client` 0.8.3 with Engine 7.5.0 and keep 0.8.2 with Engine 7.4.0.
