# 用 Agent 修改联机游戏

[English](agent-workflow.md) | 简体中文 · [试玩第一局](../README.zh-CN.md) · [SDK 与协议](../wing/README.zh-CN.md)

## 从需求到经过验证的副本

按试玩说明构建默认服务端并设置 `EGS_BIN`。以下示例把抢答的获胜分数从七分改成三分，并让答错的玩家在本题失去抢答资格。在新终端中运行。离线描述可选择支持的模板和参数，无需模型、数据库或 Wing 进程。

~~~sh
lab="$(mktemp -d)"
"$EGS_BIN" new "$lab/quiz" --description "Buzzer quiz, 7 points"
cd "$lab/quiz"
"$EGS_BIN" inspect
patch='{"targetScore":3,"lockOnWrong":true}'
"$EGS_BIN" plan --patch "$patch" > "$lab/plan.json"
id="$(node -p "require(process.argv[1]).sourceId" "$lab/plan.json")"
"$EGS_BIN" fork --patch "$patch" --source-id "$id" --output "$lab/short"
"$EGS_BIN" --project "$lab/short" test --games 2
~~~

- 每个可编辑副本的 `AGENTS.md` 和 `CLAUDE.md` 都包含同一份[工程指南](../authoring/AGENTS.zh-CN.md)，部署包排除这些文件。在工程目录执行 `inspect` 返回的命令数组。`publicContract` 列出允许的操作，`egret` 列出客户端方法。
- 读取 `egret.services` 了解可选[玩家服务](player-services.zh-CN.md)。使用声明的客户端方法，`serverOnly` 操作留在可信后端，测试前核对大厅配置。
- `plan` 接受 `inspect` 为当前抢答或《萤火接力》模板声明的参数。写入前检查 `diff`、`check` 和 `warnings`。`BOT_ANSWER_WINDOW_TOO_SHORT` 表示按正常的 100 毫秒节拍，机器人没有足够的时间先抢答再作答。可增加题目时长或缩短延迟。运球和扩展清单仍可手动编辑。
- `fork` 通过 `sourceId` 复核玩法、种子、配置和规则，重新执行验证，只写入新目录。标识过期后需重新规划。客户端资源不计入这个标识。副本只含模板清单内的文件和新生成的指南，自定义文件需另行保留。

## 生成《萤火接力》

~~~sh
"$EGS_BIN" new "$lab/relay" --description "Firefly, 11 lights, 4 per turn, no repeats. Violet theme. Winning bot."
cd "$lab/relay"
"$EGS_BIN" inspect
"$EGS_BIN" plan --patch '{"misere":true}'
node --test rules/tests/*.test.mjs
"$EGS_BIN" dev --port 0
~~~

两名玩家连接后，p1 开局。双方轮流按数字键或点按可用数量来点亮萤火虫。启用 `noRepeat` 后，除非只剩一只，否则不能重复上一次的数量。默认点亮最后一只的玩家获胜。上面的计划只预览反向胜负规则，运行 `fork` 可在新目录中试玩改动。

检查返回的 `writes` 清单。客户端配色、TypeScript 规则默认值、机器人偏好和测试都可编辑。规划修改时保留 `game.json` 的四个配置项。派生副本沿用生成时的默认值测试，按选定的配置运行。如需生成另一种设计，请从原始模板开始。参见[生成与验证](compute-and-models.zh-CN.md)。

## 用 stdio 接入 Wing

[完成 Wing 准备工作](../wing/README.zh-CN.md)后，在 Agent 的设置中注册以下本地 MCP 进程。外层配置按客户端要求填写。示例路径要替换为仓库、可执行文件和已存在的私有工作目录的真实绝对路径。仅接入可信仓库和工程。Wing 只为已配置的 stdio 会话加载这十个工具。建项前可用目标模板调用 `wing_egs_capabilities` 检查本地配置，不向模型发送请求。编辑器的 HTTP 工具保持不变。

~~~json
{
  "command": "node",
  "args": ["/repo/Wing/bin/egret-wing-mcp.mjs"],
  "env": {
    "EGS_BIN": "/repo/work/cargo-target/debug/egs",
    "EGS_WORKSPACE": "/private/egs-projects"
  }
}
~~~

工程 ID 以小写字母开头，最多 48 个字符，只含小写字母、数字或连字符。重启后要重新打开指定工程，可在 `EGS_PROJECTS` 中填入逗号分隔的 ID。每个工具均返回 `ok` 标志。遇到 `EGS_SOURCE_CHANGED` 时重新读取工程。`EGS_PLAN_UNCHANGED` 表示无需改动。遇到 `EGS_INVALID_BOT_DELAY` 时将机器人延迟设为小于题目时长的值。遇到 `EGS_RULE_ASSERTION_FAILED` 时先在本地运行规则测试再重试。

| 任务 | 工具和参数 |
| --- | --- |
| 新建抢答 | 用 `{"projectId":"quiz","template":"buzzer"}` 调用 `wing_egs_create`，再用工程 ID 调用 `wing_egs_inspect`。若用描述替代模板且已配置[创作模型](compute-and-models.zh-CN.md)，描述会发给该模型。 |
| 验证修改 | 将 `projectId` 和 `patch` 传给 `wing_egs_plan`。再将这两项、返回的 `sourceId` 和新的 `newProjectId` 传给 `wing_egs_fork`。 |
| 无人值守联调 | 在原工程调用 `wing_egs_check`。将返回的 `recordingId` 和新工程 ID 传给同一会话的 `wing_egs_compare`，定位首次差异。对新工程再做一次体检。 |
| 同场试玩 | 用工程 ID 调用 `wing_egs_preview`。在本机打开 `launchUrl`，两分钟内点击启动。即使测试失败也要用返回的 `sessionId` 调用 `wing_egs_stop`。同一时间只能运行一个预览，最长 15 分钟。已有玩家加入时，停止后返回录制标识。 |
| 构建 | 用 `projectId` 和新的 `outputId` 调用 `wing_egs_export`。完整结果留在本机，只分享已审核的公开文件。 |

启动链接、`.egs-records-*` 中的私有录制和凭据均不应进入聊天或源码库。工具返回本机启动页，Agent 无需接收席位邀请。

## 选择入房方式

- **本地预览。** 使用 `dev` 或 Wing，将对应席位的一张 `ticket` 传给场景。邀请链接只供本机回环测试。开发服务器拒绝授权和换票请求。
- **业务登录。** 在可信 HTTPS/WSS 入口后运行 `serve`。应用先认证玩家，业务后端决定房间和席位，再通过内部接口调用 `POST /v1/grants`。客户端只在内存中接收本席位的授权凭据和房间信息。每次尝试连接 WebSocket 前，先调用 `POST /v1/session` 换取入场票据。具体请求和响应字段见 [SDK 指南](../wing/README.zh-CN.md)。

`EGS_SECRET` 仅保存在服务端，`EGS_ADMIN_KEY` 仅供受信服务使用。不要把实际凭据或 `/v1/rooms` 返回的整组邀请交给 Agent。授权凭据和入场票据均不得进入提示词、日志、截图、工程文件和安装包。无人值守验证时，使用下方会自行创建凭据的本地测试。

## 在白鹭 7 中加入房间

在与 `client/` 目录同级的客户端模块中，传入白鹭 Play 游戏或带作用域的场景、本局抢答的登录结果和同步绘制函数。将示例主机替换为提供游戏的可信主机。服务地址由应用配置，避免由玩家输入决定。

~~~js
import { createGameTicketProvider } from './client/index.mjs';
import { joinGameRoom } from './client/scene.mjs';

export function joinQuiz(scene, login, updateScoreboard) {
  const { roomId, seat, grant } = login;
  const game = 'buzzer';
  const getTicket = createGameTicketProvider({
    url: 'https://game.example.invalid/v1/session', roomId, game, seat, grant
  });
  return joinGameRoom(scene, {
    url: 'wss://game.example.invalid/v1/socket', roomId, game, getTicket,
    draw(view) { updateScoreboard(view); }
  });
}
~~~

`await joinQuiz(scene, login, updateScoreboard)` 在首次绘制完成后返回房间。`draw` 返回 `false` 可跳过刷新。释放作用域也会取消正在进行的入房请求。本机预览时，跳过换票函数的创建，使用回环 WebSocket 地址，将 `getTicket` 替换为邀请中的 `ticket`。同时传入两项会触发 `INVALID_JOIN`。

## 使用 RSDK 网络层

使用独立的 Android 或 iOS 套件时，在新的游戏工程中创建 `client/`，与 `project.json` 同级。把 0.8.5 客户端包（`@egret/egs-client` 或 `@cnedwin/egret-egs-client`）的内容连同许可文件复制进去。若直接解开归档，取出 `package/` 内的文件，确保路径为 `client/index.mjs`。保留包内的 `engine.mjs`，让套件解析同一份引擎。不要拿浏览器试玩的 Studio 文件覆盖它。

从仓库复制抢答示例时，将游戏根目录下 `game.mjs` 中的 `../client/` 改为 `./client/`。Android 会检查打包输入是否属于工程或套件。RSDK 1.4.0 的 iOS 导出器会将 `@egret/egs-client` 识别为未知的工作区入口。下例的相对路径适用于两端。

[原生抢答示例](../native/game.mjs)根据玩家人数调整计分条，组队模式还显示各队总分。四个答题触摸区域的位置保持不变。先完成业务登录，再启动场景。接入应用提供同步函数 `globalThis.takeGameLogin()`，从内存返回 `{roomId, grant, seat}`。传入授权对应的席位，例如 `p10`。省略 `seat` 时沿用默认值 `p1`。打包时启用网络能力，并在代码和[第 2 版网络配置](../native/network-profile.json)中同时替换两处示例来源。网络提供方须支持带授权头的 HTTPS POST，并在 WSS 连接时拒绝重定向。

下例假定已取得白鹭作用域 `scope` 和 RSDK 服务 `services`。启动期间的取消与收尾逻辑见完整示例。

同一入口也可在启用[云存档](../examples/lobby/README.zh-CN.md#云存档)时提供 `{roomId, credential}`。原生抢答示例通过 `createNativeGameCloud` 和打包时配置的网络登录，从 0 号槽读取 `theme`，取得该玩家在当前房间的授权，退出大厅会话后按授权中的席位入房。`星光🌌` 主题会改变首帧背景色。不会从玩家数据恢复分数。可信凭据由应用保管。打包测试使用受控消息接口，不涉及物理设备。

~~~js
import { createPlayerNetwork } from '@egret/native-player-network';
import { createNativeGameTicketProvider, createNativeGameTransport } from './client/native.mjs';
import { createGameClient } from './client/index.mjs';

const { roomId, grant, seat = 'p1' } = globalThis.takeGameLogin();
const network = createPlayerNetwork(services.host);
const game = 'buzzer';
const getTicket = createNativeGameTicketProvider(network, {
  url: 'https://game.example.invalid/v1/session', roomId, grant, game, seat
});
const transport = await createNativeGameTransport(network, 'wss://game.example.invalid/v1/socket');
const client = scope.use(createGameClient(transport));
const room = await client.joinRoom({ roomId, game, getTicket });
~~~

适配器通过 [RSDK 原生网络层](../../knowledge-base/Cns/docs/native-network-production.md)访问 HTTPS 和 WSS，无需浏览器的 `fetch`、`WebSocket` 或 `TextDecoder`。接收时优先使用 `receiveText()`，省去额外的字节数组。旧通道可回退到 `receive()`。通道返回 `ackNext: true` 时，下一次读取会捎带对上一条已解码文本消息的确认。其他通道单独发送确认。只有游戏回执才能判定命令是否成功。

## 处理中断并验证接入

1. 退到后台时调用 `room.pause()`。回到前台后等待 `room.resume()` 完成，按服务端视图重绘后再启用输入。发送动作前检查 `room.state === 'ready'` 和 `room.snapshot.view.actions`。
2. 授权过期时，`INVALID_TICKET` 会停止恢复。首次入房后，原生示例会调用 `takeGameLogin()` 返回的可选回调 `onLoginRequired` 一次，自动重连时也会通知。返回业务登录流程，取得新授权后重新创建换票函数并入房。新的房间对象不保留重试记录。
3. 如果命令失败时带有 `commandId`，在原房间对象恢复后决定是否重试。使用 `room.retryCommand(commandId)` 重发原始字节。不能仅因缺少回执就再次提交答案。
4. 退出时释放场景，测试失败也要执行。报告只保留步骤、状态和错误码，排除会话数据。

按 [SDK 和 EGS 构建说明](../wing/README.zh-CN.md)准备后，从仓库根目录运行以下检查。集成依赖提供 esbuild 0.28.2。

~~~sh
node --test GameServer/tests/session.test.mjs GameServer/client/tests/session.test.mjs
pnpm --dir integrations install --frozen-lockfile --ignore-scripts
EGRET_PLAYER_ESBUILD="$PWD/integrations/node_modules/esbuild" node --test GameServer/native/native.test.mjs
~~~

[打包测试](../native/native.test.mjs)调用 iOS 与 Android 导出器，让实际导出的 JavaScript 通过受控原生消息接口连接本地服务，检查恢复后是否使用新票据、能否看到另一位玩家更新的分数，并覆盖缺少网络权限和入房期间关闭场景的情况。设备 TLS、签名、安装和 GPU 渲染需另行验收。

## 在仓库外创作一局八人落子游戏

《星桥》使用 4×4 棋盘，每人落两子，每格值一星或两星。第二子和第一子的位置呈象棋马步时有搭桥加分。服务端负责计分，客户端显示共用棋盘和本席位当前可选的位置。观众看不到可选格和体力。

用这份源码的适配器试玩时，请使用同一提交的 EGS 0.8.5 宿主、模板和完整仓库里的 Wing 服务依赖。Wing 1.9.0 的 Windows 完整安装包内置 EGS 0.8.4，应用内更新会保留原宿主。要在 Wing 里选用 0.8.5，请将 `EGS_BIN` 设为其可执行文件的绝对路径，将 `EGS_PROJECT` 设为同版工程目录的绝对路径。该目录应包含 `game.json`。使用 Wing 1.5.1 时，请在独立终端运行 CLI。只有 CLI 源码包时可按下文的独立终端流程操作。0.5.1 CLI 不支持新动作契约。开始前检查 `inspect` 是否返回 `turnActionV1`，只看版本号无法判定。宿主提前准备一次，作者只需可执行文件、相匹配的模板和 Node.js 26.7.0。新游戏不需要重编 Rust。Wing 仍需已配置的工作区。若安装的是只含源码的 npm 包，首次使用需编译工具链。

进入空目录，变量 `adapter` 指向 `GameServer/wing/egs-wing.mjs`，`sample` 指向 `GameServer/examples/tiles`，`egs` 指向宿主可执行文件。使用绝对路径，在私有目录中操作。示例使用 POSIX shell 变量。

```sh
node "$adapter" --egs "$egs" new seed --template quest --players 8 --min-players 8
node "$sample/install.mjs" seed table
"$egs" --project table inspect
node "$adapter" --egs "$egs" --project table check
node "$adapter" --egs "$egs" --project table preview --record-dir private-records
```

安装工具只读新建的副本，另建可编辑工程。可在 `table/rules/quest.ts` 改计分和合法落点，在 `table/play/main.mjs` 改界面，修改后再次运行检查。密钥和私有规则都应留在公开资源之外。不使用 Wing 也能建初始工程，将 `$templates` 指向可信的 EGS 模板目录，运行 `"$egs" --project "$templates" new seed --template quest --players 8 --min-players 8`。

`$templates` 使用可信且可编辑的 Quest 模板目录，包含 `game.json`、规则、客户端、许可和公开资源。不打开 Wing 也能从上级目录检查新规则、录制一局并回放。每次使用新的录像路径。

```sh
node --test table/rules/tests/rules.test.mjs
"$egs" --project table test --games 1 --record solo.egs
"$egs" --project table replay solo.egs
```

仅在本机打开预览链接。p1 开始后，每席依次点空格。用下拉框切到 p3 至 p8，回到初始的三个视角开始下一轮。第 16 手结束后核对观众看到的结果。用 Ctrl+C 停止预览，另开一个不依赖 Wing 的终端，`$trace` 指向本局实际的私有录像。

```sh
"$egs" --project table build --output deploy
"$egs" --project deploy replay "$trace"
"$egs" --project deploy test --games 1
```

再次预览时加 `--no-hold`，只连接 p1 和 p2 时开局应被拒绝。观众不占玩家席位。默认演示会用六个本地客户端补足人数。

### 声明一个回合动作

```json
{
  "playerCount": 8, "minPlayers": 8, "teamCount": 0, "fullRounds": true, "turnLimit": 16,
  "turnActionV1": {
    "name": "place", "field": "cell", "minimum": 0, "maximum": 15,
    "counter": "round", "tickMs": 100
  }
}
```

以上为 `game.json` 中的 `config` 片段。使用 Quest 个人赛，固定声明的席位布局，显式选择轮次模式。可替换 `choose` 这一个动作。动作和字段名使用 1–24 个小写英文字母，排除内置命令、系统名称和保留字段。参数为单个整数，含边界，要求 `0 ≤ minimum < maximum ≤ 63`。时钟固定为 100 毫秒，动作必须在当前轮提交。时间、席位、p1 开局和机器人接管仍由宿主控制。仅改声明无法让原规则实现新动作。

宿主在 `name` 和 `field` 中均保留 `constructor`、`prototype`、`join`、`system`、`control`、`bot`、`init`、`tick`、`start`、`move`、`choose`、`light`、`answer`、`buzz`、`seat`、`type`、`payload`、`round`。例如点烽火可用 `ignite(tower)`，`light` 已用于萤火接力。更名后先执行 `egs inspect`，仅运行 Node 规则测试无法确认宿主是否接受新名称。

只在当前行动席位展示 `view.choices`。视图允许时可调用 `room.sendCommand("place", { cell: 5 })`。规则需实现新动作、验证棋盘并分别生成各席位视图。宿主检查对外声明的合法整数选项和只读观众字段，作者仍须审查其他私有数据。契约参与房间身份与录像校验。未声明的工程沿用旧协议。自定义 TypeScript 在共享执行池外运行，只应运行可信代码。通用模板补丁与派生工具不会重写自定义协议。
