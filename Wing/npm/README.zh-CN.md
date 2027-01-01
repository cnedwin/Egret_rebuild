# 白鹭创作工具 Egret Wing

[English](README.md)

使用 Node.js 26.7.0 和 npm，在工程目录任选一个渠道安装。两个包都包含工作台、离线引擎 7.7.0（标准 Studio 预设，不含可选的 `@egret/engine/display` 模块）、12 款可编辑的游戏模板和玩法基因库。

新建游戏时，可先让 AI 写一页说明，确认后再开工。选择「先做第一版给我试」，试玩后再决定下一步。可以在美术与音效面板预览和精修 3D 模型。即使已配置服务密钥，云端 3D 模型自动生成也默认关闭。

打开「更多 → 导入白鹭 5 项目」，可以把白鹭 5 的游戏变成白鹭 7 工程，由 Agent 重写后，Wing 把它和原作逐屏对照。用自己的图片做的菜单、列表和弹窗，可以直接在舞台上修改。

下方命令指定 Wing 1.10.0。请先确认所选渠道已提供该版本。尚未上架时，可将 `@1.10.0` 改为 `@1.9.0` 来安装 [Wing 1.9.0](https://github.com/cnedwin/Egret_rebuild/releases/tag/wing-v1.9.0)。该版内置引擎 7.6.0，配套 RSDK 1.3.1 和桌面播放器 0.2.1。Wing 1.10.0 首次导入白鹭 5 项目时会从 npm 下载 `@egret/migrate@1.7.1` 和 TypeScript 5.9.3。

**公共 npm**

```sh
npm install --ignore-scripts @egret/wing@1.10.0
```

**GitHub Packages**

在消费工程的 `.npmrc` 中设置 `@cnedwin:registry=https://npm.pkg.github.com`，并使用对这个包有读取权限的账号或工作流。

```sh
npm install --ignore-scripts @cnedwin/egret-wing@1.10.0
```

保留 npm 可选依赖，让 esbuild 和 TypeScript 安装适合当前系统的二进制。Wing 使用本机的 Node。运行下面的命令，然后在浏览器打开终端输出的本机地址。

```sh
npx --no-install egret-wing --no-open
```

如需保存本地版本，请先安装 Git 并设置提交姓名和邮箱。在可信的游戏工程中，点击「保存为版本」，以后可通过「历史」试玩旧版或恢复为独立副本。普通保存不会创建提交，Wing 不会自动推送。个人游戏工程保存到磁盘后，也可运行 `npx --no-install egret-wing git save --project ./my-game` 保存版本，或运行 `npx --no-install egret-wing git history --project ./my-game` 查看历史。请将示例路径替换为游戏目录。

工作台启动后，可从微信或抖音小游戏入口列出已保存游戏，或在本机检查某款游戏的导出结果。

```sh
npx --no-install wing-wechat --list
npx --no-install wing-douyin --list
npx --no-install wing-wechat five-lanterns
npx --no-install wing-douyin five-lanterns
```

MCP 客户端可以连接工作台的 `http://127.0.0.1:4777/mcp`，也可以从工程的 npm 命令目录启动独立的标准输入输出命令 `egret-wing-mcp`。在工作台打开游戏即可查看玩法基因建议。让编程 Agent 修改工程需要先配置 Agent，浏览器试玩需要本机安装受支持的浏览器。Node 依赖各自保留原许可。包内附白鹭许可与声明、前端依赖许可，以及 `dist/vendor/spine/LICENSE` 中的 Spine 运行时许可。

用 `npx --no-install egret-wing mobile --help` 查看移动导出选项。默认导出原生工程。离线网页游戏可选 `--runtime h5`。[移动打包指南](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/wing-mobile-builds.md)介绍本机构建、签名和 Android Studio、Xcode、DevEco Studio 工程同步。

导出原生移动应用时，请按目标平台和项目引擎选择套件。使用引擎 7.7.0 时，确认 `kit.json` 中的 `version` 为 `1.4.1`、`engineVersion` 为 `7.7.0`。将 `EGRET_RSDK_ROOT` 设为解压后的套件根目录绝对路径，再重启 Wing。指定路径后，Wing 只检查该目录。

**从官方 RSDK 1.4.0 套件升级。** 这批套件也标注引擎 7.7.0，但原生准备阶段的严格检查会拒绝 Wing 导出的工程，2D 游戏也受影响。每个导出工程都含有一份 `wing-session.mjs`。请保留原导出目录，改用 RSDK 1.4.1 从 Wing 源工程重新导出到新目录。

应用内更新会保留安装目录里的命令行工具。若它与工作台版本不同，移动发布面板会隐藏复制命令，避免打包时用错引擎。请直接选择「本机构建」，或完整安装当前版本的 Wing 后再用命令行。

**PC 导出原型。** 在桌面版「发布与测试 → PC 版」或命令行中为当前系统构建未签名游戏包。使用桌面播放器 0.3.0 时，请将 `EGRET_RSDK_ROOT` 指向包含 Studio 7.7.0 和 `runtime-sdk/desktop` 的完整源码目录。在根目录运行 `node runtime-sdk/desktop/release.mjs source`，将版本和源码摘要与 `desktop-host.json` 核对。播放器标签对应的源码仍内置 Studio 7.6.0。移动套件不含桌面工具。

桌面 3D 仅支持可组合的 World3D 数据包（`E3DB`），请使用桌面工具从 Wing 工程构建。直接使用移动端的 `game.mjs` 可能因数据格式不兼容而无法启动。GL 兼容档仅支持 2D。Steam 工具只在本地暂存文件，上传时需另行使用 SteamCMD。

**本机联机调试。** npm 和 GitHub Packages 均不含预编译的 EGS 宿主。打开「更多 → 联机服务」。Wing 可复用本机的 EGS 0.6.x、0.7.x 或 0.8.x，缺少程序时会下载 `@egret/egs` CLI，核对归档的 SHA-512 后再构建。首次构建需要 Rust 1.100.0、Cargo、系统链接器和网络。Wing 1.10.0 的 Windows 完整安装包内置 EGS 0.8.5，可离线试玩抢答。导出前请在「发布与测试」配置公开地址。

桌面版通过 npm 完整包进行应用内更新时，会同步更新引擎和模板。轻量签名 ZIP 则沿用基础安装中的引擎和模板。两种方式均保留原有的 EGS 服务端，Wing 1.9.0 随附的 EGS 0.8.4 和 Wing 1.8.1 随附的 EGS 0.8.3 仍可离线使用。如需升级 Wing 管理的服务，请先结束对局，再点「检查更新 → 更新 EGS」并确认。下载校验失败时保留原房间，升级成功后另开房间。

升级服务端会保留项目的引擎版本和客户端依赖。引擎 7.7.0 配套 `@egret/egs-client` 0.8.5，7.6.0 配套 0.8.4，7.5.0 配套 0.8.3，7.4.0 配套 0.8.2。

使用统计默认关闭。在「更多 → 隐私与使用统计」中可以同意当前渠道发送统计，或随时关闭并删除随机标识。桌面版和 npm 版分别设置。启动前设置 `EGRET_WING_TELEMETRY=0` 可同时禁止两个渠道。详见[统计说明](https://github.com/cnedwin/Egret_rebuild/blob/main/Wing/docs/TELEMETRY_SERVER.zh-CN.md)。
