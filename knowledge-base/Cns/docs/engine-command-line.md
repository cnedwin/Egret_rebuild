# 引擎命令行

[English](../../en/docs/engine-command-line.md) | 简体中文

`egret` 是围绕游戏开发工作的统一命令。在引擎仓库中，它可打开[本地游戏会话](egret-dev.md)、启动示例服务、构建引擎包、把游戏导出到各平台，并检查工具链。[egret api](egret-api.md) 可查询公开声明。命令清单列出符号和可选的模块、项目、版本参数。仅本地 CLI 接受此次查询的工程路径。

在游戏的引擎副本中，它是面向智能体的指南：`guide`、`card`、`list`、`explain`、`notes`、`check`、`verify` 和 `new`，详见[面向智能体的指南](agent-guide.md)。

每个命令都把工作交给本仓库中已经完成这项工作的脚本。命令行本身不新增任何导出器。没有脚本实现的请求，例如把普通浏览器游戏打包为抖音小游戏，会以“不可用”失败并说明原因，绝不会转交给其他导出器。加上 `--json` 后，每个命令都会先输出一个结果对象，工具或智能体可以从中读到写出了什么、写在哪里，以及失败的原因。智能体会反复读取每个工具结果，因此结果对象中的每项信息只出现一次；`--detail` 会附上委托对象自己的报告。

## 运行方式

| 位置 | 方式 |
| --- | --- |
| 引擎仓库 | `node tools/egret.mjs <command>`，或 `pnpm egret <command>` |
| 链接仓库后的任意位置 | `egret <command>` |
| 用 `egret new` 创建的游戏 | `node vendor/egret.mjs <command>` |

仓库自身的清单，即根目录的 `package.json`，把 `egret` 声明为 bin。在仓库中运行 `npm link` 或 `pnpm link --global`，即可把 `egret` 加入命令路径。之后命令通过链接从仓库运行，相对路径按运行时所在的文件夹解析。

在游戏的引擎副本中，`api`、`dev`、`serve`、`build`、`export` 和 `doctor` 以退出码 3 和 `EGRET_CLI_CHECKOUT_REQUIRED` 结束：它们所委托的脚本不在副本中。

## 导出前查询可用目标

```sh
node tools/egret.mjs help --json
node tools/egret.mjs help --json --project Wing/games/five-lanterns
node tools/egret.mjs help --json --project Wing/games/five-lanterns --target android
node tools/egret.mjs help --json --project runtime-sdk/examples/portable-square --target android
```

第一条命令在 `text` 中保留原有帮助。`globalOptions` 给出 `--json` 和 `--detail`。`tools` 列出引擎仓库的六条命令，每项包含操作 `operation`、命令行参数 `parameters` 和 Wing 的 `tools/list` 所用的 `mcp` 定义（`serve`、`dev` 和 `api` 为 `null`）。位置参数从命令名之后的 0 开始计数。导出路径的 `options` 列出适用的参数名，可在 `parameters` 中查看用法。表中列的是候选路径，要判断具体工程能用哪条路径，请按 `discovery` 给出的参数查询。

工程查询无需指定输出路径，`exports.allowed` 和 `exports.routes` 返回全部目标或指定目标的结果。内置工程 `five-lanterns` 的可用列表为 `["web","wechat","douyin"]`。只查 Android 时列表为空，退出码为 3。Wing 通过工作区的工程 ID 查询，不接受客户端传来的文件路径。可向运行中的 MCP 服务发送以下请求，也可在装好 Wing 依赖后，将这一行发给 `node Wing/bin/egret-wing-mcp.mjs`。

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"wing_describe_commands","arguments":{"projectId":"five-lanterns","target":"android"}}}
```

即使 `result.isError` 为真，也应读取 `result.content[0].text` 中的 JSON。两种查询的 `exports.routes.android` 都包含 `available: false`、`code: "EGRET_CLI_UNAVAILABLE"`、`detectedKind: "wing"`、`reason: "unsupported-project"`、`requiredMarkers: ["project.json"]` 和 `next: "use-portable-rsdk-project"`。`ios` 和 `harmonyos` 同理。请使用[可移植 RSDK 工程](native-portable-project.md)，如最后一条命令中的 `portable-square`。补一个空清单无法完成工程转换。

- 退出码 0 表示至少匹配一条路径，各目标仍需分别查看。退出码 3 表示全部不匹配。目标名或目录错误属于用法错误（2）。
- 查询和执行按同一顺序选择目标接受的第一个标记。标记必须是普通文件，JSON 标记须为 UTF-8 编码的对象。Android、iOS 和 HarmonyOS 严格要求文件名为 `project.json`，在 Windows 上也不接受 `PROJECT.JSON`。选择导出路径时，链接、目录或格式错误的清单会返回 `invalid-marker` 和 `repair-project-marker`，不会改用其他导出器。缺少委托文件会返回 `missing-delegate` 和 `restore-checkout`。
- `scope` 为 `checkout-route-only`。查询只检查相关文件，包括 `serve` 所需的引擎入口。它不运行游戏或委托，不写导出文件，也不验证完整清单、依赖、SDK、签名或设备支持。执行时会重新检查路径，实际产物以执行结果为准。
- 在游戏的引擎副本中，文本帮助与 JSON 目录的退出码均为 0，目录给出 `tools: []` 和 `checkoutRequired: true`。查询工程时退出码为 3，返回 `EGRET_CLI_CHECKOUT_REQUIRED`。

## 命令

| 命令 | 作用 | 委托对象 |
| --- | --- | --- |
| [`api [<module>] <symbol>`](egret-api.md) | 从当前构建或 `--project` 指定工程安装的包中读取公开签名。 | `tools/egret-api.mjs` |
| [`dev [<folder>] [--playwright <index.mjs>]`](egret-dev.md) | 以暂停的时钟打开本地游戏，从标准输入接收 JSONL 请求。 | `tools/egret-dev.mjs` |
| `serve [--port <n>]` | 在 `http://127.0.0.1:4173/examples/mobile/index.html` 提供本仓库的示例；`--port 0` 使用任一空闲端口。按 Ctrl+C 结束。 | `tools/serve-example.mjs` 的 `createExampleServer` |
| `build` | 与 `pnpm build` 相同，构建五个引擎包。 | `tools/build.mjs` |
| `doctor [--strict] [--preinstall]` | 逐项检查工具链与安装，并为每个未通过的检查给出修复方法。 | `tools/doctor.mjs` 的 `inspectEnvironment` |
| `export <target> [<folder>] --out <path>` | 把指定文件夹（默认为当前文件夹）中的游戏导出为 `web`、`wechat`、`douyin`、`android`、`ios` 或 `harmonyos`。 | 按目标和文件夹类型决定，见下文 |

`serve` 只监听回环地址，并要求引擎已经构建。它提供的是仓库的示例，而不是游戏文件夹；给它指定文件夹会得到“不可用”。给 `build` 或 `doctor` 指定文件夹也一样：检查游戏文件请用 `egret check`。

`--out` 指定一个新路径；该路径已存在时，`export` 拒绝执行。不加 `--json` 时，委托脚本边运行边输出。加上 `--json` 时，输出被收集起来，其中每个输出流最后至多 16 KiB 写入结果的 `details`。`--detail` 会输出这些内容；脚本失败时，不加它也会保留。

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

引擎仓库中的 `dev` 始终使用 JSONL，先输出启动结果，随后逐条响应请求。其他命令在命令行任意位置带有 `--json` 时，标准输出只有一个 JSON 对象。

| 字段 | 含义 |
| --- | --- |
| `schemaVersion` | `2`。同一版本内可以新增字段，但不删除字段，也不改变字段含义。 |
| `command` | 运行的命令：`serve`、`export`、`guide` 等；用法说明为 `help`。 |
| `target` | `export` 所指定的目标。 |
| `ok` | `exitCode` 为 0 时为 `true`。对 `verify` 而言即是否通过。 |
| `exitCode` | 进程退出码，见下文。 |
| `summary` | 用一句话说明 `serve`、`build`、`export` 和 `doctor` 的结果。 |
| `outputs` | 写出或启动的内容：文件或文件夹为 `{ kind, path, description }`，`serve` 为 `{ kind: "url", url, description }`。路径均为绝对路径。 |
| `diagnostics` | `{ severity, code, message }`，`severity` 为 `error`、`warning` 或 `info`。部分诊断带有更多字段，例如 doctor 和 verify 的 `check`，或 check 的 `file`、`line` 与 `card`。 |
| `counts` | `check` 或 `verify` 运行的各项数字，见下文。 |
| `delegate` | 运行的脚本及参数（`{ script, args }`），或调用的模块及函数（`{ module, function }`）。 |
| `details` | 加上 `--detail` 时，委托对象自己的报告：doctor 报告、微信导出报告、收集到的脚本输出末尾，或一次 `verify` 运行的完整报告。 |
| `omitted` | 结果省略了 `details` 时为 `{ fields: ["details"], flag: "--detail" }`。 |
| `text` | `guide`、`card`、`list`、`explain`、`notes` 和 `new` 不加 `--json` 时输出的文字。 |

带 `--json` 的 `serve` 在服务器开始监听后输出结果对象，并继续提供服务。

### `--detail` 增加什么

不加 `--detail` 时，结果省略 `details`，并由 `omitted` 注明。摘要、诊断和输出已经说明了其中的内容，`verify` 的报告也保存在磁盘上。唯一的例外是失败的委托对象（`EGRET_CLI_DELEGATE_FAILED`）：收集到的输出末尾别处没有保存，因此保留它的 `details`。不加 `--json` 时，`--detail` 不改变任何输出。

| 命令 | 不加 `--detail` | `--detail` 增加 |
| --- | --- | --- |
| `verify` | 每个未通过的检查一条诊断，附首要原因；报告和截图作为输出；以及 `counts` | 完整报告 `details.report`；浏览器运行写过 stderr 时还有 `details.stderr` |
| `check` | 每条诊断附文件、行号和卡片，另有 `counts` 和 `coverage` | `details.sources` 列出实际检查过的项目相对路径 |
| `doctor` | 每项未通过的检查一条诊断，附修复方法 | 全部检查，无论是否通过 |
| `build`、`export` | 输出和诊断 | 收集到的脚本输出、微信导出报告或 Wing 导出的大小 |

### `check` 与 `verify`

`check --json` 把每条发现只给出一次，作为一条诊断：`code` 是它的规则（`unknown-name`、`bare-storage` 等），`file`、`line` 和 `card` 指出位置与讲解卡片。`counts` 包含 `errors`、`warnings`、`files` 和 `engineImports`，即命令最后一行输出的那些数字。

`egret check <game> --strict --json --detail` 扫描游戏的 TypeScript、JavaScript 和 HTML，覆盖嵌套模块。`coverage.entry` 标出识别到的入口，例如 Wing 的 `src/main.ts`。`typeScriptFiles` 统计含测试在内的 TypeScript 源文件数量，`declarations` 记录检查 Wing 别名时使用的声明表。在 Wing 工程中，检查器依据 Wing 在本机选用的引擎核对 `@egret/2d`、`@egret/3d` 和 `@egret/engine` 各公开入口的声明与运行时导出。按名称导入的值必须在舞台与导出游戏使用的引擎包中都可用。对于 `@egret/wing/runtime` 和非 Wing 工程中的别名，检查器优先读取项目的声明文件，项目未提供时再从 Wing 安装目录查找。声明文件用于查找名称，不计入游戏源码。

检查器会扫描 Wing 工程中 `src/build/score.ts` 这样的手写模块，跳过工程根目录下的生成产物。Wing 在运行时导入 `./score.js` 时需要这个 JavaScript 文件，即使已有 `score.ts`。独立的 TypeScript 工程可以在构建时从源码生成该文件。检查器会检查 JavaScript 和 TypeScript 相对路径，包括省略扩展名的路径，定位文件时忽略查询字符串和片段。

如果 `index.html` 直接加载浏览器模块，`import './dep'` 会请求 `./dep`。仅找到 `dep.mjs` 或 `dep/index.js` 时，检查器会报 `native-module-url`。改为真实地址，例如 `./dep.mjs`。普通检查显示警告，`--strict` 返回 1。即使 `coverage.complete` 为真，也仅说明覆盖了源码。仅当服务器确实会重写这些地址时，才用 `--rewritten-urls` 关闭这条警告。缺失源码仍报 `incomplete-check`。

如果已核对的引擎包缺少指定的导出名称，检查器会报告 `entry-not-in-copy`。没有扫到源码、源码文件大于 2 MiB、未扫描到相对导入的模块，或无法读取检查所需的声明或运行时导出表时，检查器会发出 `incomplete-check` 警告，将 `coverage.complete` 设为 false，并让 `--strict` 检查失败。没有导入引擎的游戏也可以通过。显式的纯类型导入和转导出会检查名称，不要求浏览器导入映射中存在对应项。HTML 中只检查可执行的内联脚本所用的导入。模板表达式中使用字面量的动态导入也会被识别。运行时拼接的模块名仍需在游戏中验证。静态导入检查无需编译器。要验证类型和模块解析，还应运行项目自身的 TypeScript 构建，再试玩实际产物。

`verify --json` 读取这次运行的 `report.json`，输出：

```json
{
  "schemaVersion": 2,
  "command": "verify",
  "ok": false,
  "exitCode": 1,
  "outputs": [
    { "kind": "file", "path": "<out>/report.json", "description": "the whole report: every check, what decided it and engineWarnings" },
    { "kind": "file", "path": "<out>/1-start.png", "description": "picture" }
  ],
  "diagnostics": [
    { "severity": "error", "code": "EGRET_CLI_VERIFY_CHECK", "message": "makesSound: no sound started (1 audio contexts)", "check": "makesSound" }
  ],
  "counts": { "checks": 8, "failed": 1, "engineWarnings": 1 },
  "omitted": { "fields": ["details"], "flag": "--detail" }
}
```

输出列出报告和每张截图，包括盲测的三张和试玩脚本拍下的截图。使用 `--screens` 时，每条诊断用 `screen` 指出一个未通过的屏幕，附在其上发现的第一个错误，`counts` 中为 `screens`。`engineWarnings` 是报告所列引擎告警的条数，告警代码和消息在报告中。运行在写出报告之前就结束时，给出一条 `EGRET_CLI_DELEGATE_FAILED` 诊断，附 stderr 中说明原因的那一行，并在 `details` 中保留 stderr 的末尾。

### 第 2 版

第 1 版会把一些信息输出两次。`verify --json` 把报告作为 `text` 输出，又作为 `details.report` 输出一次，它唯一的诊断是那段 JSON 的第一行。`check --json` 把每条发现在 `findings` 下输出，又在 `diagnostics` 下输出一次。第 2 版每项信息只输出一次：

- `details` 只在加上 `--detail` 或委托对象失败时出现，省略时由 `omitted` 说明；
- `check` 不再有 `findings`、`files` 和 `engineImports`：发现就是诊断，数字在 `counts` 中；
- `verify` 不再有 `text`：每个未通过的检查是一条诊断，报告和截图是输出，加上 `--detail` 时报告为 `details.report`。

其余字段含义不变。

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
| `EGRET_CLI_UNAVAILABLE` | 没有面向该目标和文件夹的导出器，给 `serve`、`build` 或 `doctor` 指定了文件夹，仓库中缺少委托对象，Wing 命令组件无法加载，或 Wing 的指南类工具既没有指南也没有引擎仓库。 |
| `EGRET_CLI_CHECKOUT_REQUIRED` | 在游戏的引擎副本中运行 `api`、`dev`、`serve`、`build`、`export` 或 `doctor`，或在没有引擎仓库时调用 Wing 的查询、构建、导出和 doctor 工具。 |
| `EGRET_CLI_PREREQUISITE_MISSING` | 没有 esbuild、`serve` 所需的引擎尚未构建，或 Wing 的依赖尚未安装。 |
| `EGRET_CLI_DELEGATE_FAILED` | 委托对象以错误退出或抛出异常，或 `verify` 在写出报告之前结束。消息给出脚本及其第一行错误；`details` 保存输出，不加 `--detail` 也保留。 |
| `EGRET_CLI_DELEGATE_WARNING` | 委托对象报告的警告。 |
| `EGRET_CLI_DOCTOR_CHECK` | 一项未通过的 doctor 检查，附修复方法。 |
| `EGRET_CLI_VERIFY_CHECK` | `verify` 中一项未通过的检查，由 `check` 指出，附未通过的首要原因；使用 `--screens` 时为一个未通过的屏幕，由 `screen` 指出。 |
| `EGRET_CLI_WECHAT_TOTAL_LIMIT` | 微信包连同分包超过 30 MB，属于错误。 |
| `EGRET_CLI_WECHAT_MAIN_PACKAGE_LIMIT` | 微信主包超过 4 MB，属于警告。 |
| `EGRET_CLI_WECHAT_WEBP` | 部分手机上的微信无法解码的 WebP 图片。 |
| `EGRET_CLI_WECHAT_REFUSED_FILES` | 微信不允许上传的文件。 |
| `EGRET_CLI_NEXT_STEP` | 导出完成后的下一步，级别为 `info`。 |
| `EGRET_CLI_FAILED` | 其他失败，例如以 1 退出的指南类命令。 |

## 为什么 bin 声明在仓库清单中

引擎以五个包发布：`@egret/contracts`、`@egret/runtime`、`@egret/engine`、`@egret/project` 和 `@egret/spine`。它们运行在浏览器中，包边界检查不允许其中出现 Node 内置模块和 `process`。发布打包工具 `tools/pack-release.mjs` 只打包它们的 `dist` 文件夹，并去掉脚本和开发依赖。Node 命令行不属于这些包。若为它新建一个发布包，其中的命令会缺少全部委托对象：构建脚本、Wing 和运行时 SDK 导出器都只存在于仓库中。

因此 bin 声明在根目录的 `package.json` 中，该清单是私有的，从不发布。已发布的包及其清单保持不变，发布检查照常读取它们。游戏通过另一种方式获得命令：`tools/vendor-game.mjs` 把命令连同结果模块 `tools/egret-result.mjs` 以及路径身份辅助模块 `tools/lib/file-identity.mjs` 写入游戏的引擎副本；`new` 用后者判断某个文件夹是否位于副本之内，而不受路径写法影响。副本不包含仓库专用的命令模块 `tools/egret-commands.mjs`。

## Wing 的 MCP 工具

Wing 的 MCP 服务中有七个工具调用该命令自己的函数。与其他工具一样，每个工具的说明都先写英文，再写中文。

其中四个使用引擎仓库的结果对象。仅命令行在目录中附带帮助文本。

| 工具 | 参数 | 函数 |
| --- | --- | --- |
| `wing_describe_commands` | 可省略 `projectId`，指定工程时可加 `target` | `describeCommands` |
| `wing_build_engine` | `detail`（可省略） | `build` |
| `wing_export_project` | `projectId`、`target`、`out`（新的绝对路径）、`detail`（可省略） | `exportProject`，传入 Wing 工程的文件夹 |
| `wing_doctor` | `strict`、`preinstall`、`detail`（均可省略） | `doctor` |

`detail: true` 与 `--detail` 一样保留 `details`。`ok` 为 false 的结果作为工具错误（`isError`）返回，内容是同一个对象。缺少 `project.json` 的 Wing 工程无法直接导出到原生目标。没有引擎仓库的 Wing 安装包对这四个工具返回 JSON-RPC 错误码 `EGRET_CLI_CHECKOUT_REQUIRED`。服务只会从包含该服务文件本身的仓库导入命令的函数。

四个工具都先检查命令组件，再校验参数、访问工作区，传入空对象时也一样。如果模块存在但无法加载，或没有提供所需接口，`error.data.code` 会返回 `EGRET_CLI_UNAVAILABLE`。请恢复模块及其依赖，然后重启 Wing。`wing_list_projects` 等独立工具仍可使用。

查询和导出时，Wing 先检查工作区里的清单文件类型，再读取清单核对工程 ID。如果 `wing.project.json` 是目录、链接或特殊文件，`error.data.code` 会返回 `WING_INVALID_PROJECT_MARKER`。未注册的工作区工程目录若指向其他位置（包括 Windows 目录联接），也会触发该错误。外部工程请显式注册。无效的清单请换成包含正确工程 ID 的普通文件。该检查发生在选择导出路径之前。

另外三个是指南类命令，不需要引擎仓库：

| 工具 | 参数 | 回答 |
| --- | --- | --- |
| `wing_search_egret_guide` | `query`：词语、API 名称、错误码、提示 id 或卡片 id | `egret guide` 输出的文字：`search` 排在最前的两三张卡片，在默认的 2,500 token 预算之内。没有卡片匹配时如实说明，并列出卡片 id，不附其他内容。 |
| `wing_explain_error` | `code` | `egret explain` 输出的文字：运行时的英文和中文说明，然后是指名该错误码的卡片或最接近的卡片。不是大写形式的错误码返回 JSON-RPC 错误 `EGRET_CLI_USAGE`。 |
| `wing_check_project` | `projectId`，或 `folder`（绝对路径）；`strict`（可省略） | `egret check --json` 输出的结果对象。`ok` 为 false 的结果作为工具错误返回。 |

这三个工具导入 `tools/egret-guide.mjs` 和 `tools/egret.mjs`。从引擎仓库运行的 Wing 从包含该服务文件本身的仓库取得它们。桌面安装包自带一份：`Wing/scripts/build-desktop.mjs` 把引擎知识写入 `vendor/egret-knowledge/`，以前写入的是 AI 阅读的卡片，现在还加入指南的全部分区和卡片、`guide/resolved.json`、命令及其导入的模块、两份错误码参考和 API 参考。安装包中没有构建好的运行时，因此 `explain` 从两份参考读取错误码及其说明；参考由 `tools/error-codes.mjs` 根据运行时写出，测试保证两者一致。`check` 从 API 参考读取引擎导出的名称。两者都没有的 Wing 返回 `EGRET_CLI_UNAVAILABLE`。

此前的检索把 Wing 的 `llms.txt` 按 `## ` 标题切开，返回至多三个含有检索词的段落；一个都没有时，返回与问题无关的前两个段落。

## 验证情况

`tests/cli/egret-command-discovery.test.mjs` 对照六种目录组合在所有目标上的查询结果与导出判定，检查 MCP 工具目录、Wing 工程、异常标记、标记变化和不完整的仓库。匹配的请求会在遇到已存在的输出路径时停止，不运行导出器。原生目标用 RSDK 的 `inputFile` 对照文件名。`Wing/tests/mcp-workspace.test.mjs` 使用真实工作区。`Wing/tests/mcp-engine-commands.test.mjs` 在隔离目录中加载服务副本，覆盖无仓库、命令依赖缺失或损坏的情况。

`tests/cli/egret-engine-commands.test.mjs` 用记录调用的替身委托对象运行命令行。它覆盖每个命令的参数解析、结果对象、每种用法错误、每条路线及其确切参数、每种“不可用”情形、缺失的前置条件和失败的委托对象。它还检查引擎副本、经符号链接运行的 bin，以及已发布的清单中没有 bin。`serve` 在空闲端口上真实运行。ECL14 到 ECL16 检查 `--json` 省略什么、`--detail` 增加什么，并用写出报告的替身代替浏览器运行 `verify`：未通过的运行、通过的运行、没写出报告就结束的运行，以及 `--screens`。`tests/cli/egret-command.test.mjs` 的 EG02A 保证两份错误码参考与运行时的错误码和说明一致。`Wing/tests/mcp-engine-commands.test.mjs` 对照相同的函数检查构建、导出和 doctor 工具，包括带与不带 `detail`。`Wing/tests/mcp-guide.test.mjs` 对照 `egret guide`、`egret explain` 和 `egret check` 检查指南、解释和检查工具，既从本仓库运行，也从 `packEngineKnowledge` 写入一个没有引擎仓库、也没有构建好的引擎的文件夹的桌面知识副本运行。

2026 年 12 月 10 日，在 Windows 上使用 Node 26.7.0 和 Playwright 1.64.0，对 `examples/made-every-frame`（两项检查未通过，引擎告警一次）运行 `verify --json`，第 1 版输出 6,460 字节，第 2 版输出 1,720 字节；加上 `--detail` 时为 4,507 字节。`check --json` 对有四条发现的 `examples/play` 输出 2,705 和 1,479 字节，对有一条发现的 `examples/starter` 输出 773 和 512 字节。对没有发现的 `examples/agent-playtest`，因为多了错误和警告计数，从 170 字节增加到 210 字节。每组比较中输出文件夹路径的长度相同。

2026 年 12 月 10 日，在 macOS 上使用 Node 26.7.0 和 esbuild 0.28.2，以下真实导出都写出了各自的文件夹：

- 从 `runtime-sdk/examples/portable-square` 导出 `android`；
- 从 `runtime-sdk/examples/portable-world3d` 导出 `ios` 和 `harmonyos`；
- 从用 `egret new` 创建的游戏导出 `wechat`。

Wing 导出没有运行，因为没有安装 Wing 的依赖。也没有尝试构建和运行导出结果：Android SDK、Xcode、DevEco Studio，以及微信和抖音开发者工具。
