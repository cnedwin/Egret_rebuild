# 在 Egret Wing 中联调 EGS 多人游戏

[English](README.md) | 简体中文 · [Egret Game Server](../README.zh-CN.md)

这个适配器使用仓库中的 [Wing 实时舞台](../../Wing/server/play-preview.mjs)，同时显示两名玩家和一名观众。抢答模板还有两名服务端机器人。每个视角独立建立 WebSocket 连接，只收到本席位可见的数据。切换视角时，其他会话保持连接。适配器复用 Wing 的预览服务和体检记录，可从终端启动，也可以启用[可选的 Wing MCP 工具](../docs/agent-workflow.zh-CN.md)。桌面菜单保持不变。

## 在工程副本中试玩

从仓库根目录运行。准备 Node 26.7.0、pnpm 11.25.0、npm 和 [EGS 构建环境](../README.zh-CN.md)。以下示例使用 POSIX shell。Windows 上将 `EGS_BIN` 设为编译得到的 `egs.exe` 路径。也可以通过 `--egs <binary>` 指定程序，或将 `egs` 加入 `PATH`。

~~~sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
npm ci --ignore-scripts --prefix Wing
cargo build --locked --manifest-path GameServer/Cargo.toml --target-dir work/cargo-target
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
workdir="$(mktemp -d)"
adapter=GameServer/wing/egs-wing.mjs
node "$adapter" new "$workdir/quiz" --template buzzer
node "$adapter" --project "$workdir/quiz" preview --check --record-dir "$workdir/records"
~~~

在本机打开返回的 `url`。等两名玩家都连上后，由 1 号玩家开始游戏。按空格或点按**抢答**，再选 A 到 D 的答案。先达到目标分数者获胜。体验第二款游戏时，换用新目录和 `--template dribble`。按住方向键或 WASD，把球送到金色旗帜下。两人的方向输入会合并。

**试玩地址属于访问凭据。** 地址片段包含三个席位的短期开发票据。每个页面都会从自己的当前历史记录中移除地址片段。再次打开时请使用终端给出的原始链接。公开报告中不要出现启动 JSON、原始录制文件和私人路径。按 Ctrl+C 可停止两个本地服务。外部启动器可传入 `--stdio`，通过关闭标准输入停止服务。预览使用内存宿主和新票据，不继承部署密钥和数据库设置。

## 修改、比较与导出

1. 试玩时故意答错一次，然后停止预览。宿主会在指定的录制目录下保存一份私有 `.egs` 文件。
2. 在副本的 `game.json` 中，将 `config.lockOnWrong` 从 `false` 改为 `true`。答错的玩家现在必须等到下一题才能再抢答。修改后重启预览。
3. 用实际录制文件运行 `node "$adapter" --project "$workdir/quiz" compare <recording.egs>`。发现差异时，命令以非零状态退出并指出首次出现视图或判定差异的序号。普通回放核对原规则身份和完整状态，比较模式用当前规则处理同一组输入。
4. 运行体检，使用新目录导出。最后两条命令直接调用 EGS 程序，可脱离 Wing 独立执行。

~~~sh
node "$adapter" --project "$workdir/quiz" check --record "$workdir/simulation.egs"
node "$adapter" --project "$workdir/quiz" build --output "$workdir/deploy"
"$EGS_BIN" --project "$workdir/quiz" build --output "$workdir/independent"
"$EGS_BIN" --project "$workdir/independent" replay "$workdir/simulation.egs"
~~~

`new` 还可以用 `--description <text>` 替代 `--template`，从已支持的模板中选择玩法和配置。需要接入可选创作服务时，先用 `--features model-http` 构建，再设置 `EGS_AUTHOR_URL`、`EGS_AUTHOR_MODEL` 和服务需要的 `EGS_AUTHOR_KEY`。配置后，玩法描述会发送给该服务。不要在描述中填写凭据。

`check` 与 `preview --check` 会模拟一局、回放同一局、检查部署包公开文件，并在新部署包上建立三个真实会话，验证断线重连。工程副本将结果保存在 `.wing/health.json`，仓库模板保持不变。公开文件检查核对八个浏览器文件的完整路径和 SHA-256，并扫描源码映射、票据格式及部分私有规则特征。自定义数据和玩法特有的泄漏风险需要另行复核。请通过 EGS 提供游戏服务，完整部署目录、规则和清单应保持私有。

## 脱离 Wing 使用 SDK

[模块](../client/index.mjs)和[类型声明](../client/index.d.mts)随本地工程提供。在仓库中，Node 和打包工具通过公开入口 `@egret/engine` 使用引擎。浏览器从 EGS 的 `/client/engine.mjs` 获取打包好的白鹭引擎模块。下例所在文件与 `client/` 目录同级。调用时传入白鹭作用域、以 `/v1/socket` 结尾的 `ws:` 或 `wss:` 绝对地址、房间 ID、游戏名、**一个**对应席位的票据和同步绘制函数。

~~~js
import { createGameClient, RoomEvent } from './client/index.mjs';

export async function attachGame(scope, url, roomId, game, ticket, draw) {
  const client = scope.use(createGameClient({ url }));
  const room = await client.joinRoom({ roomId, game, ticket });
  const off = room.on(RoomEvent.CHANGE, event => {
    draw(event.payload.view);
  });
  draw(room.snapshot.view);
  return { room, off };
}
~~~

`joinRoom` 收到首份不可变快照后完成。读取首份快照，并订阅后续变化。`off()` 只取消这次监听，可重复调用。`GameRoom` 继承白鹭的 `EventDispatcher`。事件描述符 `RoomEvent.CHANGE`、`STATE_CHANGE`、`RECEIPT` 和 `ERROR` 分别传递快照、状态字符串、回执和 `EgretError`。监听器同步执行，支持 `priority`、`once` 和 `signal`。释放作用域时，客户端及其房间一并释放。未使用作用域时，应主动调用 `client.dispose()`。

按 `room.snapshot.view.actions` 启用控件。允许对应操作后，可调用 `room.sendCommand('start')`、`room.sendCommand('buzz')`、`room.sendCommand('answer', { choice: 0 })` 或 `room.sendCommand('move', { x: 1, y: 0 })`。答案下标从零开始。移动向量的每个分量可取 −1、0 或 1，松开时两轴都发零。观众只读。`accepted: false` 表示服务端明确拒绝。回执丢失或断线时，尚未完成的命令会以带有 `commandId` 的错误结束。恢复后可用 `room.retryCommand(commandId)` 重发原始字节。客户端最多保留 32 条未确认命令，由调用者决定是否重发。

## 协议 v1

| 方向 | 字段与行为 |
| --- | --- |
| 加入 | 首个文本帧包含 `version: 1`、`type: 'join'`、`roomId`、`game` 和 `ticket`。宿主分配席位。 |
| 视图 | `type: 'view'` 提供 `roomId`、`matchId`、`game`、`seat`、`epoch`、`seq`、`serverNowMs`、`connectionId` 和该席位可见的 `view`。每条通过认证的连接会获得新的命令 ID 前缀。前缀不授予席位访问权。倒计时按发送时的服务端当前时间计算，重连时也一样。客户端丢弃旧任期和过时帧。 |
| 命令 | SDK 在动作 `type`、`payload` 之外补入 `roomId`、`matchId`、`commandId`、`epoch` 和 `turnOrTick`。自定义命令 ID 长度为 1 到 64 个字符，只能包含 ASCII 字母、数字、下划线或连字符。每个新意图使用新 ID。 |
| 结果 | `type: 'receipt'` 携带 `commandId`、`accepted`、`seq` 和 `epoch`，拒绝时附带错误码。连接错误使用 `type: 'error'` 和 `error`。 |

所有帧均携带 `version: 1`。计数器 `seq`、`epoch` 和 `turnOrTick` 使用十进制字符串。客户端按 UTF-8 字节限制 JSON 大小，发送上限为 16 KiB，接收上限为 64 KiB。命令默认等待 5 秒。网络中断后，客户端用原票据按指数退避重连，默认总时限为 10 秒。调用 `room.disconnect()` 主动断开，调用 `await room.reconnect()` 恢复。票据无效或被其他会话替换后，由调用者决定是否重新加入。

## 验收

按照前文完成 SDK 和 EGS 构建。运行最后一条命令前，将 `EGS_BROWSER` 设为本机 Chromium 系浏览器的可执行文件路径。要保留截图，可将 `EGS_EVIDENCE` 指向已有私有目录。浏览器测试使用无头实例，退出时关闭测试会话。

~~~sh
node --test GameServer/client/tests/*.test.mjs GameServer/play/tests/*.test.mjs GameServer/wing/tests/*.test.mjs
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --target es2023 --module nodenext --moduleResolution nodenext --lib ES2023 GameServer/client/tests/public-api.mts
node node_modules/typescript/bin/tsc --ignoreConfig --strict --noEmit --target es2023 --module nodenext --moduleResolution nodenext --lib ES2023,DOM GameServer/client/tests/browser-types.mts GameServer/client/tests/scene-api.mts GameServer/client/tests/native-api.mts
node --test --test-concurrency=1 GameServer/tests/browser.mjs GameServer/wing/tests/browser.mjs GameServer/client/tests/scene-browser.mjs
~~~

Node 测试覆盖传输、操作控件、副本隔离、回放分歧、公开文件拒绝和真实本地服务。浏览器测试分别验证两个模板和 Wing 舞台，检查三块白鹭画布、重连和视角切换。设备性能与正式部署仍需单独验证。
