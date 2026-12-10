# 引擎命令行

[English](../../en/docs/engine-command-line.md) | 简体中文

`egret` 是围绕游戏开发工作的统一命令。在引擎仓库中，它启动示例服务、构建引擎包、把游戏导出到各平台，并检查工具链。在游戏的引擎副本中，它是面向智能体的指南：`guide`、`card`、`list`、`explain`、`notes`、`check`、`verify` 和 `new`，详见[面向智能体的指南](agent-guide.md)。

每个命令都把工作交给本仓库中已经完成这项工作的脚本。命令行本身不新增任何导出器。没有脚本实现的请求，例如把普通浏览器游戏打包为抖音小游戏，会以“不可用”失败并说明原因，绝不会转交给其他导出器。加上 `--json` 后，每个命令都只输出一个结果对象，工具或智能体可以从中读到写出了什么、写在哪里，以及失败的原因。

## 运行方式

| 位置 | 方式 |
| --- | --- |
| 引擎仓库 | `node tools/egret.mjs <command>`，或 `pnpm egret <command>` |
| 链接仓库后的任意位置 | `egret <command>` |
| 用 `egret new` 创建的游戏 | `node vendor/egret.mjs <command>` |

仓库自身的清单，即根目录的 `package.json`，把 `egret` 声明为 bin。在仓库中运行 `npm link` 或 `pnpm link --global`，即可把 `egret` 加入命令路径。之后命令通过链接从仓库运行，相对路径按运行时所在的文件夹解析。

在游戏的引擎副本中，`serve`、`build`、`export` 和 `doctor` 以退出码 3 和 `EGRET_CLI_CHECKOUT_REQUIRED` 结束：它们所委托的脚本不在副本中。

## 命令

| 命令 | 作用 | 委托对象 |
| --- | --- | --- |
| `serve [--port <n>]` | 在 `http://127.0.0.1:4173/examples/mobile/index.html` 提供本仓库的示例；`--port 0` 使用任一空闲端口。按 Ctrl+C 结束。 | `tools/serve-example.mjs` 的 `createExampleServer` |
| `build` | 与 `pnpm build` 相同，构建五个引擎包。 | `tools/build.mjs` |
| `doctor [--strict] [--preinstall]` | 逐项检查工具链与安装，并为每个未通过的检查给出修复方法。 | `tools/doctor.mjs` 的 `inspectEnvironment` |
| `export <target> [<folder>] --out <path>` | 把指定文件夹（默认为当前文件夹）中的游戏导出为 `web`、`wechat`、`douyin`、`android`、`ios` 或 `harmonyos`。 | 按目标和文件夹类型决定，见下文 |

`serve` 只监听回环地址，并要求引擎已经构建。它提供的是仓库的示例，而不是游戏文件夹；给它指定文件夹会得到“不可用”。给 `build` 或 `doctor` 指定文件夹也一样：检查游戏文件请用 `egret check`。

`--out` 指定一个新路径；该路径已存在时，`export` 拒绝执行。不加 `--json` 时，委托脚本边运行边输出。加上 `--json` 时，输出被收集起来，其中每个输出流最后至多 16 KiB 写入结果的 `details`。

## `export` 把各目标交给谁

文件夹的类型决定委托对象。文件夹中的标记文件表明类型：`wing.project.json` 为 Egret Wing 工程，`project.json` 为可移植原生工程，`index.html` 为浏览器游戏文件夹。在目标接受的类型中，按此顺序取文件夹具有的第一种。

| 目标 | Egret Wing 工程 | 可移植原生工程 | 浏览器游戏文件夹 |
| --- | --- | --- | --- |
| `web` | `Wing/server/exporter.mjs` 的 `exportPlayableHtml`：单个可玩 HTML 文件 | 不可用 | 不可用：该文件夹本身就是网页版本 |
| `wechat` | `Wing/server/exporter.mjs` 的 `exportWechatMiniGameZip`：小游戏 zip | 不可用 | `tools/wechat/export-wechat.mjs` 的 `exportWechat`：小游戏文件夹 |
| `douyin` | `Wing/server/exporter.mjs` 的 `exportWechatMiniGameZip`（抖音）：小游戏 zip | 不可用 | 不可用：本仓库没有面向它的抖音导出器 |
| `android` | 不可用 | `runtime-sdk/android/player/export-project.mjs`：放入应用 assets 的游戏文件夹 | 不可用 |
| `ios` | 不可用 | `runtime-sdk/ios/prepare.mjs`：供 `runtime-sdk/ios/build.sh` 构建的预备场景 | 不可用 |
| `harmonyos` | 不可用 | `runtime-sdk/harmonyos/prepare.mjs`：HarmonyOS Stage 工程 | 不可用 |

同时含有 `index.html` 的可移植原生工程，会作为浏览器游戏文件夹导出到微信。每次导出成功都会附带一条 `info` 诊断 `EGRET_CLI_NEXT_STEP`，说明下一步：要打开的开发者工具、构建脚本或检查工具。

导出的选项就是委托对象的选项：

- 原生目标：`--esbuild <esbuild 包所在文件夹>`、`--sourcemap` 和 `--capability-report`。三个脚本都要求 esbuild 0.28.2。
- 从浏览器游戏文件夹导出微信小游戏：`--esbuild`、`--entry <file>`、`--appid <id>`、`--orientation portrait|landscape`、`--name <工程名>`、`--no-minify`、`--subpackage <name>=<folder>`（可重复）和 `--playwright <Playwright index.mjs>`，后者把 WebP 图片重新编码为 JPEG 或 PNG。导出细节见[微信小游戏指南](wechat-minigame.md)。
- Egret Wing 工程不接受选项。导出使用该工程在 Wing 中运行的引擎，并需要 Wing 自身的依赖：在 `Wing/` 中运行 `npm ci --ignore-scripts`。

路线不接受的选项属于用法错误，因此不会被悄悄忽略。不加 `--esbuild` 时，命令在工程文件夹或仓库能导入的位置查找 esbuild。仓库不安装 esbuild，请装在仓库之外，例如 `npm install --prefix <folder> --no-save --ignore-scripts esbuild@0.28.2`。找不到时，结果为 `EGRET_CLI_PREREQUISITE_MISSING`，并给出这句说明。

原生目标所接受的工程见[可移植原生工程](native-portable-project.md)和[Android 工程播放器](android-project-player.md)。

## 结果对象

命令行任意位置带有 `--json` 时，标准输出只有一个 JSON 对象：

| 字段 | 含义 |
| --- | --- |
| `schemaVersion` | `1`。同一版本内可以新增字段，但不删除字段，也不改变字段含义。 |
| `command` | 运行的命令：`serve`、`export`、`guide` 等；用法说明为 `help`。 |
| `target` | `export` 所指定的目标。 |
| `ok` | `exitCode` 为 0 时为 `true`。 |
| `exitCode` | 进程退出码，见下文。 |
| `summary` | 一句话说明结果。 |
| `outputs` | 写出或启动的内容：文件或文件夹为 `{ kind, path, description }`，`serve` 为 `{ kind: "url", url, description }`。路径均为绝对路径。 |
| `diagnostics` | `{ severity, code, message }`，`severity` 为 `error`、`warning` 或 `info`。部分诊断带有更多字段，例如 doctor 的 `check`，或 check 的 `file` 与 `line`。 |
| `delegate` | 运行的脚本及参数（`{ script, args }`），或调用的模块及函数（`{ module, function }`）。 |
| `details` | 委托对象自己的报告：doctor 报告、微信导出报告，或收集到的脚本输出末尾。 |
| `text` | 指南类命令不加 `--json` 时输出的文字。 |

`check --json` 在这些字段之外，保留它以前输出的字段（`findings`、`files` 等）。带 `--json` 的 `serve` 在服务器开始监听后输出结果对象，并继续提供服务。

## 退出码

| 退出码 | 含义 |
| --- | --- |
| 0 | 完成。 |
| 1 | 失败：委托对象失败、缺少前置条件、doctor 检查未通过，或微信包超过 30 MB。指南类命令保留各自的失败方式，例如 `check` 发现问题。 |
| 2 | 用法错误：未知的命令、目标或选项，缺少 `--out`，或输出路径已存在。 |
| 3 | 此处不可用：本仓库没有脚本能完成该请求，或该命令需要引擎仓库。 |

## 诊断代码

| 代码 | 出现时机 |
| --- | --- |
| `EGRET_CLI_USAGE` | 命令行不完整或无法理解。 |
| `EGRET_CLI_UNAVAILABLE` | 没有面向该目标和文件夹的导出器，给 `serve`、`build` 或 `doctor` 指定了文件夹，或仓库中缺少委托对象。 |
| `EGRET_CLI_CHECKOUT_REQUIRED` | 在游戏的引擎副本中运行 `serve`、`build`、`export` 或 `doctor`，或在没有引擎仓库时调用 Wing 的 MCP 工具。 |
| `EGRET_CLI_PREREQUISITE_MISSING` | 没有 esbuild、`serve` 所需的引擎尚未构建，或 Wing 的依赖尚未安装。 |
| `EGRET_CLI_DELEGATE_FAILED` | 委托对象以错误退出或抛出异常。消息给出脚本及其第一行错误；`details` 保存输出。 |
| `EGRET_CLI_DELEGATE_WARNING` | 委托对象报告的警告。 |
| `EGRET_CLI_DOCTOR_CHECK` | 一项未通过的 doctor 检查，附修复方法。 |
| `EGRET_CLI_WECHAT_TOTAL_LIMIT` | 微信包连同分包超过 30 MB，属于错误。 |
| `EGRET_CLI_WECHAT_MAIN_PACKAGE_LIMIT` | 微信主包超过 4 MB，属于警告。 |
| `EGRET_CLI_WECHAT_WEBP` | 部分手机上的微信无法解码的 WebP 图片。 |
| `EGRET_CLI_WECHAT_REFUSED_FILES` | 微信不允许上传的文件。 |
| `EGRET_CLI_NEXT_STEP` | 导出完成后的下一步，级别为 `info`。 |
| `EGRET_CLI_FAILED` | 其他失败，例如以 1 退出的指南类命令。 |

## 为什么 bin 声明在仓库清单中

引擎以五个包发布：`@egret/contracts`、`@egret/runtime`、`@egret/engine`、`@egret/project` 和 `@egret/spine`。它们运行在浏览器中，包边界检查不允许其中出现 Node 内置模块和 `process`。发布打包工具 `tools/pack-release.mjs` 只打包它们的 `dist` 文件夹，并去掉脚本和开发依赖。Node 命令行不属于这些包。若为它新建一个发布包，其中的命令会缺少全部委托对象：构建脚本、Wing 和运行时 SDK 导出器都只存在于仓库中。

因此 bin 声明在根目录的 `package.json` 中，该清单是私有的，从不发布。已发布的包及其清单保持不变，发布检查照常读取它们。游戏通过另一种方式获得命令：`tools/vendor-game.mjs` 把命令连同结果模块 `tools/egret-result.mjs` 写入游戏的引擎副本。副本不包含仓库专用的命令模块 `tools/egret-commands.mjs`。

## Wing 的 MCP 工具

从引擎仓库运行时，Wing 的 MCP 服务提供三个工具。它们调用与命令行相同的函数，并返回相同的结果对象：

| 工具 | 参数 | 函数 |
| --- | --- | --- |
| `wing_build_engine` | 无 | `build` |
| `wing_export_project` | `projectId`、`target`、`out`（新的绝对路径） | `exportProject`，传入 Wing 工程的文件夹 |
| `wing_doctor` | `strict`、`preinstall`（均可省略） | `doctor` |

`ok` 为 false 的结果作为工具错误（`isError`）返回，内容是同一个对象。Wing 工程可以导出为 `web`、`wechat` 和 `douyin`；原生目标返回“不可用”。用安装包安装的 Wing 只含 Wing 自身的文件夹，这三个工具会返回 JSON-RPC 错误，代码为 `EGRET_CLI_CHECKOUT_REQUIRED`。服务只会从包含该服务文件本身的仓库导入命令的函数。

## 验证情况

`tests/cli/egret-engine-commands.test.mjs` 用记录调用的替身委托对象运行命令行。它覆盖每个命令的参数解析、结果对象、每种用法错误、每条路线及其确切参数、每种“不可用”情形、缺失的前置条件和失败的委托对象。它还检查引擎副本、经符号链接运行的 bin，以及已发布的清单中没有 bin。`serve` 在空闲端口上真实运行。`Wing/tests/mcp-engine-commands.test.mjs` 对照相同的函数检查 MCP 工具。

2026 年 12 月 10 日，在 macOS 上使用 Node 26.7.0 和 esbuild 0.28.2，以下真实导出都写出了各自的文件夹：

- 从 `runtime-sdk/examples/portable-square` 导出 `android`；
- 从 `runtime-sdk/examples/portable-world3d` 导出 `ios` 和 `harmonyos`；
- 从用 `egret new` 创建的游戏导出 `wechat`。

Wing 导出没有运行，因为没有安装 Wing 的依赖。也没有尝试构建和运行导出结果：Android SDK、Xcode、DevEco Studio，以及微信和抖音开发者工具。
