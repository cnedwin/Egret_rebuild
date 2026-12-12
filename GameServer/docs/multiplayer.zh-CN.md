# 多人房间

[English](multiplayer.md) | 简体中文

抢答模板支持 12 人派对和 5v5 对战。协作运球和《萤火接力》保留原席位。在本地试运行派对时，先把 [EGS 可执行文件](../README.zh-CN.md)加入 PATH，再从仓库根目录运行以下命令。为新工程 `quiz` 选择未使用的目录名。

~~~sh
egs new quiz --template buzzer --players 12 --min-players 8
egs --project quiz inspect
egs --project quiz test --games 2
egs --project quiz dev --port 0
~~~

打开包括 `p1` 在内的八个不同玩家链接，由 `p1` 开局。机器人补齐四个空位。用另一个席位加入，确认玩家接管操作。断开一秒以上，再重连到原席位。对照观众与两名玩家看到的分数。邀请链接须保密，用完关闭标签页并停止服务。

## 设置席位

| 命令行参数 | game.json 中 config 下的字段 | 规则 |
| --- | --- | --- |
| `--players` | `playerCount` | 支持 2 至 16 个可玩席位。缺省时保留原来的两名玩家和两名固定机器人。 |
| `--min-players` | `minPlayers` | 2 至所选容量，默认满员开局。开局人数只统计已连接的玩家。 |
| `--teams` | `teamCount` | 默认 0 表示个人计分。设为 2 时分两队，容量必须是至少为 4 的偶数。奇数席位归 A 队，偶数席位归 B 队。 |

5v5 使用 `--players 10 --teams 2`。Agent 可以将 `{"playerCount":10,"minPlayers":10,"teamCount":2}` 传给 `egs plan --patch`，再用检查时得到的源码标识和同一补丁执行 `egs fork`。[Wing](../wing/README.zh-CN.md) 也接受这些字段。缩小房间时请一并检查最低到场人数。团队总分达到目标即获胜。

## 在同一服务上分配不同房间

配置[服务端凭据](../README.zh-CN.md#运行与恢复)后运行 `egs serve --game buzzer --players 16`。容量同时作为默认值和上限。受信任的业务后端可向 `POST /v1/grants` 发送以下请求体，只把返回的单席授权交给客户端。

~~~json
{"roomId":"final-01","seat":"p10","room":{"playerCount":10,"minPlayers":10,"teamCount":2}}
~~~

调用 `POST /v1/rooms` 时省略 `seat`，并保护完整响应。省略 `room` 时复用已有分配，新 ID 使用宿主默认值。显式指定房间时按该房间的参数计算默认值。无效配置返回 400，变更既有分配返回 409。[大厅](../examples/lobby/README.zh-CN.md)的邀请与匹配接受同一组房间字段。

内存模式最多保留 4,096 个已分配的 ID，重启前超出上限的新 ID 会收到 429。每间房最多 64 个连接，每个可玩席位预留一个。使用 PostgreSQL 时，节点从数据库恢复房间配置和回执。接管节点需有足够容量，并为每个在线的房间所有者配置转发路径。旧模式与可配置模式请分开分配房间 ID。旧模式在首次连接时占用持久化记录，可配置模式在分配时就占用。回放时保留原规则与种子，逐一核验所有玩家和观众的视图。
