# EGS 玩家服务

[English](player-services.md) | 简体中文

[可选 Rust 大厅](../examples/lobby/README.zh-CN.md)提供玩家服务，游戏规则进程保持原样。登录与组队默认在单个进程中运行。存档、关联设备、社交和赛事记录共用大厅的 PostgreSQL 连接池与游戏命名空间。每款游戏使用独立命名空间。如需跨重启保留有效会话与未兑换的登录码，见[共享大厅、登录与实时社交](live-lobby.zh-CN.md)。

## 连接白鹭游戏

执行 `egs inspect` 或 `wing_egs_inspect`，读取 `egret.services`。这里列出可选 SDK 方法、数据库要求以及仅限服务端的操作。这是离线接口说明，部署时还要检查大厅是否启用了对应功能。输入和返回结构见 [TypeScript 声明](../client/cloud.d.mts)。管理凭据不得进入游戏、提示词或客户端日志。

将 `client/cloud.mjs` 打进应用包，从中导入 `createGameCloud`。内置 Play 服务不提供此可选入口。原生游戏可以从 `client/cloud-native.mjs` 导入 `createNativeGameCloud(network, { url })`，传入 RSDK 网络适配器，使用同一组方法。示例假设已配置实际游戏地址、一次性登录码、已有赛季和游戏提供的渲染函数。多个界面共用会话时，在切换期间保持客户端存活。

~~~js
const cloud = createGameCloud({ url: "https://game.example.invalid/lobby" })
try {
  await cloud.claimLogin(loginCode)
  const alerts = await cloud.inbox({ limit: 10 })
  const board = await cloud.leaderboard({ boardId: "quiz", seasonId: "winter" })
  render(alerts.items, board.mine)
} finally {
  try { await cloud.logout() } finally { cloud.dispose() }
}
~~~

## 接入第三方身份

1. 私下配置 `EGS_LOBBY_PROVIDERS`，值为 JSON 数组，例如 `[{"provider":"studio","subject":"user-17","playerId":"alice"}]`。玩家须已在 `EGS_LOBBY_IDENTITIES` 中登记。提供方名称区分大小写，对应一组固定的可信签发者和受众，可用 1 至 32 个 ASCII 字母、数字、连字符或下划线。主体是已验证的稳定用户标识，限 1 至 128 个可见 ASCII 字节。最多 512 组唯一映射。省略此设置时关闭签发。
2. 业务后端校验平台登录结果，包括签发者、受众、有效期与请求绑定关系，依据验证结果确定提供方和主体。只有该后端可以使用 `EGS_ADMIN_KEY` 管理凭据向 `POST /lobby/issueLogin` 发送 `{"provider":"studio","subject":"user-17"}`。这个接口和三项赛事管理接口仅供内部使用。浏览器还可接入 [GitHub 登录](live-lobby.zh-CN.md)。
3. 私下将返回的 `loginCode` 交给游戏。60 秒内在签发进程或共享实例上调用 `claimLogin(loginCode)`。SDK 将登录码作为 Bearer 凭据，向 `POST /lobby/claimLogin` 发送空对象。每名玩家仅有一个待用码，新码替换旧码。登录成功后，该大厅或共享实例中的旧会话失效。该会话没有管理关联设备的权限。兑换超时后重新领码。登录码不得写入网址或持久化存储。

## 在可选大厅中整队匹配

将 `EGS_LOBBY_PLAYERS` 设为已核验的抢答宿主容量（4 到 16 人）。每队需要 2 到 8 人，且不得超过宿主容量的一半。大厅从已认证的会话确定玩家身份。请求中不要填写玩家 ID 或席位，邀请码应保持私密。

| `/lobby/` 下的 POST 接口 | JSON 请求体 | 调用者与行为 |
| --- | --- | --- |
| `createParty` | `{"requestId":"create"}` | 创建者担任队长。组队阶段只有队长能看到邀请码 `code`。 |
| `joinParty` | `{"requestId":"join","code":"<code>"}` | 加入一支正在组建的队伍。每个账号同时只能在一支正在组建或排队的队伍中。 |
| `partyStatus` | `{}` 或 `{"partyId":"<id>"}` | 成员可查询指定队伍。传空对象时，优先查询当前队伍，其次查询最近配对结果，都没有则返回 `idle`。 |
| `matchParty` | `{"requestId":"match","partyId":"<id>","region":"ap","mode":"ranked"}` | 队长带全员排队。对方队伍的人数、可选区域和模式必须完全相同。 |
| `cancelParty` | `{"requestId":"cancel","partyId":"<id>"}` | 队长取消排队，保留现有成员并获得新的邀请码。 |
| `leaveParty` | `{"requestId":"leave","partyId":"<id>"}` | 普通成员离队，队伍停止排队并更换邀请码。 |
| `disbandParty` | `{"requestId":"end","partyId":"<id>"}` | 队长解散尚未配对的队伍，同时停止排队。 |

成员能看到 `partyId`、`leader`（自己是否为队长）、`size`、`expiresAt` 和 `status`。在 `forming` 阶段邀请队友。进入 `queued` 后轮询 `partyStatus`。状态变为 `matched` 后，每位成员都会获得本人的 `seat` 以及共用的 `roomId` 和 `room`。各成员用自己的会话向 `/lobby/grant` 提交 `{"roomId":"<roomId>"}`，再按已有流程换票连接。先排队的一方占奇数席位，另一方占偶数席位，各队按入队顺序分配。房间固定分为两队，所有玩家连接后方可开局。配对成功后无法取消或解散。

每次写操作使用独立的 `requestId`，重试同一操作时沿用原 ID。重试会读取当前状态，访问权已失效时返回 `closed`。离队和解散请求重试时返回 `left` 或 `disbanded`，不影响后续队伍。区域和模式标签区分大小写，允许 1 到 32 个 ASCII 字母、数字、下划线或连字符。省略标签时仅与同样省略该标签的队伍配对。标签用于隔离本地队列，不负责选择网络节点。

大厅默认允许 128 支活跃队伍，可用 `EGS_LOBBY_MAX_PARTIES` 设置为 1 到 512。取消排队或核实对局已结束后释放相应的活跃名额。队伍保留总数不得超过活跃上限加 512。组队和排队共用五分钟时限，配对成功后状态再保留五分钟。房间成员资格独立保留，重新登录可以恢复。同一账号一分钟内输错五次邀请码后会暂时受限。组队回执保留一小时，最多 4,096 条，每个账号最多 128 条。未启用共享时，大厅重启会清空内存状态。

队长已创建 16 个房间时，入队返回 429。若排队期间用满配额，下次尝试匹配时，等待方退回组队状态并获得新邀请码，对手正常排队。

## 可选社交接口

这些操作复用大厅已有的 PostgreSQL 连接、游戏命名空间和登录会话，无需额外服务。用 `POST /lobby/<action>` 发送 JSON 对象，并携带 `Authorization: Bearer <session>`。服务端根据会话确定调用者，请求中的 `playerId` 只指定对方。公会名和消息按纯文本显示。

| 操作 | 请求 | 结果 |
| --- | --- | --- |
| `friendRequest`、`friendAccept`、`friendRemove`、`blockPlayer`、`unblockPlayer` | `{playerId}` | `{ok:true}` |
| `friends` | 分页 | 关系条目含 `id, playerId, state` |
| `createGuild` | `{requestId,name}` | `{guildId}` |
| `joinGuild`、`leaveGuild` | `{guildId}` | `{ok:true}` |
| `removeGuildMember` | `{guildId,playerId}` | `{ok:true}` |
| `guilds` | 分页 | 已加入的公会含 `id, guildId, name, ownerId` |
| `guildMembers` | 分页并指定 `guildId` | 成员含 `id, playerId` |
| `sendMessage` | `{requestId,text}` 加上 `playerId` 或 `guildId`，二选一 | `{id}` |
| `messages` | 分页并指定 `playerId` 或 `guildId`，二选一 | 消息含 `id, senderId, text` |
| `inbox` | 分页 | 未读通知含 `id, kind, senderId`，可另含 `guildId`、`messageId` 或两者 |
| `readNotification` | `{id}` | `{ok:true}` |

分页请求可带 `before` 和 `limit`，每页默认 20 项，可设 1–50 项。响应 `{items,next}` 按 ID 降序排列。把上一页的 `next` 传给 `before` 可读取更早的记录，不重复边界项。`next` 为 null 时已到末尾。服务器生成的 ID 和游标使用无前导零的十进制正整数字符串。加入公会使用 `guildId`，成员关系的 `id` 仅标识列表中的记录。

- 发起好友申请后，双方分别看到 `pending` 和 `received`。只有收件方可以接受，接受后双方均显示 `friend`，可以收发和读取私信。任何一方都可用 `friendRemove` 撤回、拒绝或解除关系。每人独立管理自己的 `blocked` 记录。拉黑会清除好友关系和彼此的通知，阻止好友申请与私信，并在拉黑期间双向隐藏公会聊天，公会成员名单保持不变。解除拉黑后要重新申请好友才能恢复私信。
- 知道公会 ID 的玩家可申请直接加入，受与会长之间的拉黑关系以及容量限制。每人最多加入 8 个公会，每个公会最多 32 人。仅在会成员可查看名单和聊天，聊天记录从最近一次入会开始。主动退出可再加入。仅会长可移除他人，被移除者无法重新加入。会长仅在会内只剩自己时可退出并关闭公会。关闭后的公会保留创建回执。
- 收件箱提供 `friendRequest`、`friendAccept`、`message`、`guildMessage` 和 `guildRemove` 通知。已读确认仅删除调用者自己的通知。读取聊天正文需通过 `messages` 鉴权。
- `requestId` 由 1–64 个 ASCII 字母、数字、连字符或下划线组成。重试创建公会或发送消息时保持全部字段相同。复用已有回执的请求号却更改内容会返回 409，关闭的公会不会重新开启。每位发送者跨所有会话共保留最近 1,024 条消息和对应的重试回执。清理消息时一并删除相关通知。每人在每个自然分钟内跨大厅合计最多发起 30 次好友申请、创建公会或发送消息，已受理请求的重试不计入限额。每个新操作使用全新请求号。
- 公会名最长 48 个 UTF-8 字节，消息最长 160 个字节，均不能只含空白或包含控制字符。未知字段、可选字段显式传 null 或 ID 格式错误返回 400。无权操作返回 403，状态冲突返回 409，容量或频率超限返回 429。数据库按游戏加事务锁，协调多个大厅进程的写入顺序。此示例面向小规模账号列表，使用轮询获取更新。

## 赛季排行榜和锦标赛

大厅按游戏命名空间隔离排行榜。每次活动使用新的赛季 ID。赛季保留初始规则和排名，封榜后原有数据只读，无需定时重置或后台进程。所有接口使用 POST /lobby/{action}，请求体为 JSON 对象，凭据用 Bearer 令牌传递。

### 玩家会话

| 操作 | 参数 | 返回 |
| --- | --- | --- |
| seasons | boardId，可选 offset、limit | seasons 和 total，按开赛时间从新到旧排列，同一时间按赛季 ID 字节升序排列 |
| leaderboard | boardId、seasonId，可选 offset、limit | season、records、mine、joined、total |
| joinTournament | boardId、seasonId | boardId、seasonId、joined 为 true |

赛季包含 boardId、seasonId、startsAt、endsAt、operator、tournament、closed 和 participants。排名记录包含 playerId、score、attempts 和 rank。分数越高排名越靠前，同分按玩家 ID 的 ASCII 升序依次排位，第一名为 1。即使当前页没有自己的记录，也能从 mine 读取。尚未得分时 mine 为 null。total 统计已上榜人数，participants 还包括已报名但没有成绩的玩家。joined 仅表示是否已报名锦标赛。

### 可信业务后台

| 操作 | 参数 | 返回 |
| --- | --- | --- |
| createSeason | boardId、seasonId、startsAt、endsAt、operator，可选 tournament | boardId、seasonId |
| recordScore | boardId、seasonId、playerId、eventId、score | 相同标识、更新后的 score 和 attempts |
| closeSeason | boardId、seasonId | boardId、seasonId、closed 为 true |

后台单独鉴权，负责核实比赛结果并指定计分对象，禁止在游戏内分发后台凭据。普通赛季首次计分时自动加入。锦标赛需传入含 joinFrom、joinUntil、capacity 和 maxAttempts 的 tournament 对象，玩家先报名后计分。报名从 joinFrom 开始，到 joinUntil 截止，不含截止时刻。可以提前报名，报名截止不得晚于 endsAt。计分从 startsAt 开始，到 endsAt 截止，不含截止时刻。所有时间均按数据库时钟计算，取值为 0 到 253402300799 的整数 Unix 秒。提前封榜会立即停止报名和计分。

operator 设为 best 时保留最高分，设为 sum 时累计。每个成功受理的新事件消耗一次机会，包括 best 模式下低于原成绩的得分。在同一排行榜、赛季和玩家范围内，以同一事件 ID 重试会返回原始回执，封榜后仍然有效。同一事件改分或修改已有赛季规则返回 HTTP 409。报名成功后重试、以相同规则重复创建或重复封榜均安全。数据库事务串行处理多个大厅的计分、封榜和最后一个名额的竞争。

ID 由 1 至 64 个 ASCII 字母、数字、下划线或连字符组成。每个排行榜最多 10,000 个赛季。capacity 和 maxAttempts 范围为 1 至 10,000。普通赛季最多 10,000 人，每人最多计分 10,000 次。单次分数为 0 至 1,000,000,000 的整数。offset 默认 0，范围为 0 至 9,999。limit 默认 20，范围为 1 至 50。实时榜单翻页时成绩可能变化。请求格式错误或包含未知字段返回 HTTP 400。赛季不存在返回 404。时间窗口已关闭、名额已满、未报名锦标赛就计分或次数耗尽返回 409。

管理凭据只在后端使用。新增成绩要求玩家仍在配置中。即使账号已经移除，重试已接受的事件仍能找回原始回执。

## 验证示例

按照[构建要求](../README.zh-CN.md)准备环境，进入 `GameServer/`，用 `export` 设置 `EGS_TEST_DATABASE_URL`，指向可丢弃的 PostgreSQL 数据库，主机名使用 `127.0.0.1`。集成测试会启动本地服务并在结束时停止。请确认数据库用例实际执行。

~~~sh
cargo build --locked --features model-http --bin egs --example lobby
EGS_TEST_LOBBY=1 node --test tests/identity.test.mjs tests/social.test.mjs tests/parties.test.mjs tests/ranks.test.mjs
~~~
