# 托管 Quest 的业务裁判

本文说明单机模式。使用 PostgreSQL 与 Fleet 的四席回合桌请按[专用集群部署](../deploy/README.zh-CN.md)操作，区分业务房号和连接房号。

[English](referee.md) · [潮灯规则](../examples/referee/quest.ts) · [四人配置](../examples/referee/game.json)

适用于单机内存 `serve`。先显式开房并让座位接入，再调用裁判。网关按房间和代次查找已存在的房间实例，裁判不能创建、恢复或切换房间。数据库、Fleet 转发、普通 Quest 规则和 `turnActionV1` 均不适用。

## 潮灯

在独立的四人 Quest 工程中，用示例的 `game.json` 和 `quest.ts` 分别替换项目配置与 `rules/quest.ts`，保留原来的 worker 和规则入口。启动 `egs --project <项目目录> serve --port 0 --record-dir <私有目录>`，按既有流程分别设置 `EGS_SECRET` 和 `EGS_ADMIN_KEY`。该示例需要业务裁判，只用玩家视图的自动模拟无法跑完。可以直接运行下文的测试脚本，它会准备临时工程。

四座都连接后由 p1 发 `start`。每座依次用 `choose` 提交一次 `{"choice":1}`，频道范围为 0 至 3。只有当前座位能提交，意图锁定后等待裁判确认或改判。点灯得 1 分，匹配本座音调加 2 分，首次使用某频道加 1 分。四次结算后分高者胜，同分按座次在前者胜。

- 公开视图包含分数、已点频道、当前回合、截止时间和是否等待裁决。观众没有 `private`，玩家只能看到本人的 `private.{tone,submitted,certified}`。音调由演示种子推导，不具备保密随机性。
- 每回合默认 8000 毫秒，`lampMs` 可设 100 至 60000。以房间时钟为准。到期时停止接收意图与人工确认。业务服务调用 `timer` 后按已提交频道结算，无意图则跳过。常规 tick 不结算，业务服务中断会暂停推进。
- 断线托管和重连可推进 `seq`，不替换意图编号和定时事件编号。裁判不占玩家座位。

## 接口

业务服务用独立管理员 Bearer 凭证调用 `POST /v1/admin/matches/referee`。禁止查询串，先鉴权再读取 JSON。请求上限 1,024 字节，逐席发布 `publish` 可使用一条 16 KiB 的命令容量。玩家授权、座位票据和 WebSocket 命令均无裁判权限。以下各行是独立请求，实际代次来自 `open`，序号和定时事件编号来自最近一次读取。

```jsonl
{"roomId":"lamps","generation":"0123456789abcdef0123456789abcdef","action":{"op":"read"}}
{"roomId":"lamps","generation":"0123456789abcdef0123456789abcdef","action":{"op":"resolve","requestId":"r1","expectedSeq":"3","intentSeq":"3","choice":2}}
{"roomId":"lamps","generation":"0123456789abcdef0123456789abcdef","action":{"op":"timer","requestId":"t2","expectedSeq":"4","timerId":"bell_4"}}
```

- `read` 不提交，返回 `roomId,generation,seq,serverNowMs,referee,views`。只有规则显式提供的 `state.refereeV1` 会用作裁判投影，内含 `pending`（空或 `{seat,intentSeq,choice}`）和 `timer`（空或 `{timerId,dueMs}`）。`views` 是同一帧五份投影。可指定 `timer.expiresAction`，在 `serverNowMs >= dueMs` 时从输出视图移除该操作，覆盖托管前重连。保持连接的客户端也应按截止时间禁用按钮。规则仍须独立拒绝超时输入。整体上限 64 KiB。只在可信后端使用，不能向客户端转发整个响应。
- 写入在控制队列中串行执行。先核对 `generation == snapshot.match_id`，再检查成功回执和当前 `expectedSeq`。序号为无前导零的正十进制字符串，ID 为 1 至 64 位 ASCII 字母、数字、下划线或连字符。确认须匹配未决意图，定时事件须匹配当前定时器且已到期。收到过期冲突后重读，重新判断业务条件。
- 成功响应包含 `roomId,generation,requestId,accepted:true,seq`。同代同 ID 同内容重试返回原成功回执，即使房间已推进。改内容重用成功 ID 会冲突。每代上限 4096 条成功裁决，不淘汰。失败不占额度，过早的定时请求可到期后重试。若响应丢失，先原样重试。关闭或进程退出后无回执恢复。
- 写入由 `Room.apply(input, None)` 提交，输入是 `system/referee`，载荷为 action。沿用规则校验、各座广播和重放，录像含意图与裁决，需私有保存。录像不能恢复在线房间或重试表。

| HTTP | 处理 |
| --- | --- |
| 400 / 401 / 408 / 413 | 请求无效、鉴权失败、读取超时、请求过大 |
| 404 / 409 | 房间不存在、已关闭或代次不符 |
| 409 | `STALE_SEQ`、`REQUEST_CONFLICT`、`REFEREE_LIMIT` 或不适用的房间 |
| 422 | 规则拒绝，如 `STALE_INTENT`、`STALE_TIMER`、`TOO_EARLY`、`EXPIRED`，或投影超限 |
| 502 | 规则抛错 `RULES_FAILED`，不提交 |
| 503 / 504 | 队列满、房间不可用或等候超时。提交结果可能未知，优先原样重试 |

## 从 0.7.0 升级

先在新宿主创建按代管理的四席房间，保留玩家的 `choose` 命令，将原先额外裁判席的业务改成仅在服务端调用。旧规则需增加 `state.refereeV1` 和 `system/referee` 分支，不能靠升级客户端自动转换。通过 `read` 中的 `rulingBudget` 监控本代独立裁判回执余量。

需要同时发布公共数据和每席私有结果时，使用以下 `action`，其余请求字段不变。必须为每个玩家恰好提供一个对象。不得为观众指定私有字段。服务端规则负责校验和映射业务字段。潮灯将频道展示给所有人，把每席的标记只写进该玩家的投影。自定义规则可自行定义字段，不能整包转发。录像包含这些数据，应限制访问。重复席位键会被拒绝。公共对象和每个私有对象分别最多 16 层容器（含对象本身），为回放外层结构留出空间。示例在下一次裁决或定时结算时清除上次发布的频道和标记。

```json
{"op":"publish","requestId":"r2","expectedSeq":"3","intentSeq":"3","public":{"channel":2},"private":{"p1":{"token":"a"},"p2":{"token":"b"},"p3":{"token":"c"},"p4":{"token":"d"}}}
```

## 验证与成本

从仓库根执行。最后一行要求 `EGS_BIN` 指向已支持[固定房号连续开局](table-generations.zh-CN.md)的服务端。脚本使用 `open → grant → /v1/session → WebSocket`，按 `status.commandBudget.used` 差值比较，再验证定时、重放和关闭后带 `previousGeneration` 同名重开。

```powershell
cargo test --offline --locked --manifest-path GameServer/Cargo.toml referee -- --nocapture
node --test GameServer/tests/referee-rules.test.mjs
node --test GameServer/tests/referee.test.mjs
```

开局回执不计入比较。实测两组各推进两次序号，原版 Quest 两次玩家选择占 2 张玩家成功回执，潮灯一次意图加一次裁判覆写占 1 张，另有 1 张裁判回执。该指标只比较玩家预算消耗，不衡量延迟、吞吐、总内存或等价玩法的速度。

设置 `$env:EGS_REFEREE_STUDY='1'` 后再用最后一条命令单独复跑对照。Windows 上使用发布构建、Node.js 26.7.0、四席和一个观众，双方均录制。一次预热后交替顺序测 24 对，计时从第一条玩家命令发出到第二次确认与观众更新均到达。原版两次 WebSocket 选择的 p50/p95 为 1.236/1.456 毫秒。一次选择加 HTTP 读取、裁决为 2.190/2.578 毫秒。后者省出裁判席位，增加一次管理读取成本。两者规则和通信方式不同，只反映本机回环操作，线上应另测业务计算和网络延迟。
