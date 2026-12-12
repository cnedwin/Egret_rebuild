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
- `plan` 只接受 `inspect` 声明的四个抢答参数。写入前检查 `diff`、`check` 和 `warnings`。`BOT_ANSWER_WINDOW_TOO_SHORT` 表示按正常的 100 毫秒节拍，机器人没有足够的时间先抢答再作答。可增加题目时长或缩短延迟。运球和扩展清单仍可手动编辑。
- `fork` 通过 `sourceId` 复核玩法、种子、配置和规则，重新执行验证，只写入新目录。标识过期后需重新规划。客户端资源不计入这个标识。副本只含模板清单内的文件和新生成的指南，自定义文件需另行保留。

## 用 stdio 接入 Wing

[完成 Wing 准备工作](../wing/README.zh-CN.md)后，在 Agent 的设置中注册以下本地 MCP 进程。外层配置按客户端要求填写。示例路径要替换为仓库、可执行文件和已存在的私有工作目录的真实绝对路径。仅接入可信仓库和工程。Wing 只为已配置的 stdio 会话加载这九个工具，编辑器的 HTTP 工具保持不变。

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

## 在白鹭 7 中加入房间

在与 `client` 目录同级的客户端模块中传入 Play 游戏或带作用域的场景、邀请和同步绘制函数。首次绘制完成后 Promise 才会兑现。返回 `false` 可跳过刷新。释放作用域也会关闭尚在建立的连接。

~~~js
import { joinGameRoom } from './client/scene.mjs';

const room = await joinGameRoom(game, {
  url, roomId, game: 'buzzer', ticket,
  draw(view) { updateScoreboard(view); }
});
if (room.snapshot.view.actions.includes('buzz')) await room.sendCommand('buzz');
~~~

## 使用 RSDK 网络层

[原生示例](../native/game.mjs)绘制四条分数条，提供四个触摸区域。在场景启动前完成登录。宿主提供同步的 `globalThis.takeGameInvitation()`，从内存返回席位 `p1` 的 `{roomId, ticket}`。在应用和[网络配置](../native/network-profile.json)中指定同一个可信 WSS 来源。示例地址是占位符。网络提供方须支持 WebSocket 并拒绝重定向。房间、动作和回执与浏览器端共用。

~~~js
import { createPlayerNetwork } from '@egret/native-player-network';
import { createNativeGameTransport } from './client/native.mjs';
import { createGameClient } from './client/index.mjs';

const network = createPlayerNetwork(services.host);
const transport = await createNativeGameTransport(network, 'wss://game.example.invalid/v1/socket');
const client = scope.use(createGameClient(transport));
const room = await client.joinRoom({ roomId, ticket, game: 'buzzer' });
~~~

[打包测试](../native/native.test.mjs)调用 iOS 与 Android 导出器，让实际导出的 JavaScript 通过受控原生消息接口连接本地服务，同时验证缺少网络权限时拒绝打包。设备 TLS、签名、安装和 GPU 渲染需另行验收。
