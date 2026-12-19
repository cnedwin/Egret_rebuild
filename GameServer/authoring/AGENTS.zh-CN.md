# 白鹭联机游戏工程

[English](AGENTS.md) | 简体中文

在包含 `game.json` 的目录运行，使用 Node.js 26.7.0 与匹配版本的 EGS。如果 PATH 中没有 `egs`，请改用 `EGS_BIN` 中的绝对路径。

1. 先运行 `egs inspect`，读取 `capabilities`、`publicContract`、`parameters` 和 `commands`。`sourceId` 标识玩法配置与规则，范围不含客户端资源。
2. 分支玩法先读 `rules/questDesign.ts`，用 `egs plan --patch '{"turnLimit":24}'` 调节节奏。当前行动者发送选项自带的 `choice`，部分选项隐藏时仍保留原始编号。《萤火接力》请保留全部四个配置项，可试用 `egs plan --patch '{"misere":true}'`。修改抢答模板支持的参数时，将目标值填入 `egs plan --patch '{"targetScore":3}'`。5v5 抢答使用 `{"playerCount":10,"minPlayers":10,"teamCount":2}`。请检查每个席位与观众的视图。检查差异、警告和模拟结果。把同一补丁和返回的源码标识传给 `egs fork --patch '<json>' --source-id <id> --output <new-directory>`。若源码已变，重新检查。副本按模板文件清单生成，自定义文件另行保留。
3. 在 `rules/index.ts` 和规则模块内修改服务端判定，使用游戏时钟和种子。答案留在服务端。在 `play/main.mjs` 中只渲染当前席位视图，检查 `view.actions` 后用 `GameRoom.sendCommand` 提交操作。运球优先调用 `room.setDirection(x, y)`，松手用 `(0, 0)`。方向回执窗口 `room.snapshot.inputWindow` 仅限当前连接，遇到 `STALE_INPUT` 时按当前视图重新读取操作。视图超出 `protocol.maxViewBytes` 时缩减玩家和观众的投影。白鹭场景可用 `client/scene.mjs` 的 `joinGameRoom`。原生播放器可接入 `client/native.mjs` 的 `createNativeGameTransport`。
4. 运行 `node --test rules/tests/*.test.mjs` 和 `egs test --games 2`。用 `egs replay <recording> --compare` 对比已有录制。接入 Wing 后可用 `wing_egs_check` 测试联机和重连。每次用完都应停止预览。
5. 用 `egs build --output <new-directory>` 构建本地部署包。只向玩家提供公开子目录。邀请、私有录制、凭据和部署包应留在版本库之外。
6. 需要跨设备存档时，可在应用打包入口使用 `client/cloud.mjs` 中的 `createGameCloud`（若工程包含该可选模块）。先读档，写入和删除时均传入已读取的版本号。遇到 `SAVE_CONFLICT` 时重新读取并核对差异。玩家可写的存档不能用于权威发奖。绑定设备时，主凭据会话调用 `linkDevice()`，新设备调用 `claimDevice(linkCode)`。配对码和凭据不得写入项目文件或日志。
7. 需要实时社交且大厅支持时，登录后调用 `cloud.watchSocial({ onChange, onError })`，重新鉴权读取当前聊天，按 ID 合并通知，场景退出时释放订阅。接入玩家服务前先查看 `egs inspect` 的 `egret.services`，并读取 `client/cloud.d.mts` 中的类型。仅在后端执行 `serverOnly` 操作。目录描述 SDK 能力，不探测在线大厅。对于接收请求 ID 的方法，每次新操作使用新 ID，重试时沿用原 ID。

自定义 Quest 工程可在 `egs inspect` 返回 `turnActionV1`。按该契约和 `view.actions` 发送动作，不预设 `choose`。保留声明的席位布局、时钟和整数边界。交付前录制一局，核对私有视图并回放。

宿主在 `name` 和 `field` 中均保留 `constructor`、`prototype`、`join`、`system`、`control`、`bot`、`init`、`tick`、`start`、`move`、`choose`、`light`、`answer`、`buzz`、`seat`、`type`、`payload`、`round`。例如点烽火可用 `ignite(tower)`，`light` 已用于萤火接力。更名后先执行 `egs inspect`，仅运行 Node 规则测试无法确认宿主是否接受新名称。
