# 共享大厅、账号登录与实时社交

[English](live-lobby.md) | 简体中文

先配置 [Rust 大厅](../examples/lobby/README.zh-CN.md)与[玩家服务](player-services.zh-CN.md)。使用 `egs inspect` 读取 `egret.services` 中的可选能力。可分别选择是否启用共享入房状态、GitHub 登录和消息订阅。离线游戏无需这些服务。

## 处理操作失败

只有存档操作才返回 `INVALID_SAVE`、`SAVE_CONFLICT` 或 `SAVE_TOO_LARGE`。其他大厅操作的 HTTP 400 和 413 对应 `INVALID_CLOUD_REQUEST`，409 对应 `CLOUD_CONFLICT`。重试前先确认当前房间或设备状态。无效邀请码会计入失败次数。对已满的房间或不兼容的角色使用有效邀请码不计入失败次数。

如果 `RoomEvent.CHANGE` 或 `RoomEvent.RECEIPT` 的监听器抛出异常，`RoomEvent.ERROR` 会报告 `ROOM_CHANGE_LISTENER_FAILED` 或 `ROOM_RECEIPT_LISTENER_FAILED`。已确认的快照和回执仍有效，监听器异常本身不会触发重连。

## 多进程共享大厅

先启动游戏网关。共享记录会绑定从 `/healthz` 获取的游戏、构建哈希和房间配置。对于可配置人数的网关，请设置 `EGS_LOBBY_PLAYERS`，包括双人分支玩法。

默认情况下，每个大厅单独管理登录会话、一次性登录码、邀请、组队、排队、房间成员和请求回执。仅开启 PostgreSQL 时，多个进程共享存档、已关联设备和玩家服务。要同时共享大厅状态，请给所有大厅进程设置 `EGS_LOBBY_SHARED=1`。各进程应使用相同的管理员密钥、账号表、可选的身份映射和房间配置，连接同一个游戏网关、PostgreSQL 数据库及命名空间。

```sh
export EGS_LOBBY_SHARED=1
export EGS_LOBBY_NAMESPACE=quiz_dev
# 沿用已有的 EGS_LOBBY_DATABASE_URL 和大厅私密配置。
cargo run --locked --features model-http --example lobby
```

在另一个终端使用相同环境和不同的大厅端口运行同一命令，也可由系统分配端口。请妥善保管 `EGS_LOBBY_DATABASE_URL`，使用位于 `127.0.0.1` 的 PostgreSQL 入口。不设置 `EGS_LOBBY_SHARED` 或将其设为 `0` 时，各进程独立管理大厅状态。共享模式要求配置 PostgreSQL，配置不兼容的进程无法启动。共享状态校验失败或数据库不可访问时，相关请求返回 503。应先修复配置或数据库再重试，并保持所有接收流量的大厅使用相同模式。

- 每位玩家在所有进程中只有一个有效的十分钟会话。重新登录替换旧会话，注销使会话失效。关联设备的会话还需校验设备注册状态。任一进程均可在 60 秒内兑换一次性登录码，消费登录码与替换会话在同一事务提交。只有主账号登录后可管理设备。
- 重试入房和组队操作时保持请求号和内容相同。大厅先核对当前成员身份再返回回执。重启大厅后，原有房间、队伍、排队位置、撤销记录及已观察到的最终结果在各自有效期内仍可恢复。活跃对局可以按席位重新签发凭证。大厅核实终局结果后，该房间不再接受新成员或签发新授权。重新登录会阻止旧会话收到延迟返回的领票响应。网关已签发的凭证、票据和已建立的连接仍遵循原有生命周期。
- PostgreSQL 以每个游戏一行有容量上限的记录串行处理大厅变更，获得锁后再读取数据库时间，在写入和启动时清除过期记录。业务写入在各自事务内重新验证会话。调用网关时不持有大厅锁。即使提高入场限额，快照上限仍为 8 MiB。该方案适用于小规模部署，未分发游戏模拟，也无法恢复网关内存中已丢失的对局。
- 会话令牌和登录码仅保存摘要。服务端根据随机数及仅在服务端持有的 HMAC 密钥为有权查看的玩家恢复邀请码。回执保存带密钥的请求摘要。经完整性校验的快照仍含玩家标识和成员信息，应限制数据库及备份的访问权限。更换密钥、账号表、身份映射、网关构建、房间配置或入场限额前，应先停止分发新请求，等待现有请求结束并协调迁移共享记录。更换命名空间也会分离存档、设备和玩家服务。

从 0.4.2 起，EGS 将 `EGS_LOBBY_MAX_ROOMS`、`EGS_LOBBY_MAX_PARTIES` 和 `EGS_LOBBY_MAX_RECEIPTS` 与共享记录绑定。默认值保留 EGS 0.4.1 的签名。修改这些值需要统一规划迁移。若需重新读取已有命名空间，请按原值重启。`EGS_LOBBY_MAX_ACCOUNTS` 和 `EGS_LOBBY_MAX_STREAMS` 分进程生效，实际载入的账号表仍需完全相同。可配置范围和调用 `/lobby/result` 的时机见[大厅限额](../examples/lobby/README.zh-CN.md#范围)。

在 `GameServer/` 下运行以下命令，先将 `EGS_TEST_DATABASE_URL` 指向可丢弃的本地 PostgreSQL 测试库。

```sh
cargo build --locked --features model-http --bin egs --example lobby
cargo test --locked --features model-http --example lobby -- --include-ignored
EGS_TEST_LOBBY=1 node --test tests/distributed.test.mjs tests/live.test.mjs tests/lobby-capacity.test.mjs
```

## 浏览器游戏接入 GitHub 登录

为登录单独注册一个 [GitHub.com OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)。大厅采用授权码和 PKCE S256，在服务端换取令牌并读取[已认证用户](https://docs.github.com/en/rest/users/users#get-the-authenticated-user)。大厅按 GitHub 数字 `id` 匹配已配置的玩家。修改 GitHub 用户名不影响该 ID。大厅不请求额外权限，并拒绝携带其他授权范围的令牌。OAuth 客户端密钥与平台令牌不得进入游戏。

1. 游戏和大厅使用同一个 HTTPS 源，例如 `https://game.example.com`。把授权回调地址精确注册为 `https://game.example.com/lobby/github/callback`。将 `EGS_LOBBY_GITHUB_ORIGIN` 设为同一源，不含路径或末尾斜杠。
2. 仅向大厅提供 `EGS_LOBBY_GITHUB_CLIENT_ID` 和 `EGS_LOBBY_GITHUB_CLIENT_SECRET`。三个设置均省略时关闭这些路由，缺少部分设置会阻止启动。
3. 在 `EGS_LOBBY_IDENTITIES` 中登记玩家，在 `EGS_LOBBY_PROVIDERS` 数组中添加映射，例如 `{"provider":"github","subject":"12345678","playerId":"alice"}`。请用核验过的十进制 ID 替换示例主体。大厅不会用登录名、邮箱或浏览器传来的玩家 ID 选择账号。
4. 让 `/lobby/github/*` 在整个流程中转发到同一个大厅进程，即便启用了共享玩家存储也要保持粘性会话。代理须保留 `Origin`、`Cookie`、`Set-Cookie` 和 `Authorization`。日志不得记录回调查询串、凭据和响应正文。独立的管理接口 `/lobby/issueLogin` 仅供内部使用。允许大厅通过 HTTPS 访问 `github.com` 和 `api.github.com`。

由用户点击触发下例，传入连接同一大厅的[云客户端](../client/cloud.d.mts)。将客户端模块随游戏打包。示例使用新标签页授权，便于原游戏页面将轮询密钥保留在内存中。

~~~js
async function signInWithGitHub(cloud) {
  const tab = window.open("about:blank", "_blank")
  if (!tab) throw new Error("Allow the sign-in tab")
  tab.opener = null
  const post = (action, headers = {}) => fetch("/lobby/github/" + action, {
    method: "POST", credentials: "same-origin", redirect: "error",
    headers: { "content-type": "application/json", ...headers }, body: "{}"
  })
  const start = await post("start")
  if (start.status !== 200) throw new Error("Sign-in unavailable")
  const { authorizeUrl, flowId } = await start.json()
  tab.location.replace(authorizeUrl)
  const deadline = Date.now() + 300000
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1500))
    const reply = await post("finish", { authorization: "Bearer " + flowId })
    if (reply.status === 202) continue
    if (reply.status !== 200) break
    const { loginCode } = await reply.json()
    return cloud.claimLogin(loginCode)
  }
  throw new Error("Restart sign-in")
}
~~~

启动响应还包含以 Unix 秒为单位的 `expiresAt`。每个浏览器同一时间只发起一次登录。再次启动会替换通过带 Secure、HttpOnly 和 SameSite=Lax 属性的主机专用 Cookie 绑定的前一次尝试。回调核对 Cookie 和返回的 state，并一次性使用验证材料。授权后关闭登录标签页，返回游戏。游戏必须同时携带轮询密钥和原 Cookie 才能完成登录。仍在等待时返回 202。成功后只返回一次 `{loginCode,expiresAt}`，请在 60 秒内兑换。如果用户拒绝、流程中断或超时，请重新开始。不要把轮询密钥或登录码放入网址、持久化存储或日志。

每个大厅进程最多保留 256 个待处理的登录请求，同时最多执行八次平台授权码兑换。流程五分钟后过期，进程停止时也会失效。请在 HTTPS 代理处限制公网请求频率。回环测试使用模拟平台，部署前请在目标浏览器上验证注册的回调地址和 Cookie 行为。

## 实时社交更新

已启用数据库的大厅可在 `GET /lobby/live` 升级 WebSocket。通过可信代理提供 WSS，与 HTTPS 大厅使用相同主机和端口。代理需要支持 WebSocket 升级。RSDK 打包时要允许访问该主机的 HTTPS 和禁止重定向的 WSS。仅支持 HTTP 的客户端可以继续轮询。

### 实时连接准入

浏览器须发送唯一有效的 Origin。大厅默认按照 Host 核对站点。公网使用 HTTPS，本地开发的 localhost、127.0.0.1 和 [::1] 使用 HTTP。公网部署必须固定对外来源，或由受信任的 WSS 代理严格核对实际站点的 Host 并保留 Host 和 Origin。代理改写 Host 时，必须设置 `EGS_LOBBY_LIVE_ORIGIN=https://game.example.com:8443`，精确指定对外站点及非默认端口，不带路径和末尾斜杠。大厅忽略转发主机头。默认兼容不发送 Origin 的原生客户端。所有客户端均发送 Origin 时，才启用 `EGS_LOBBY_LIVE_REQUIRE_ORIGIN=1`。来源无效或不匹配时，在分配连接名额前返回 403。所有客户端仍须通过首条消息验证会话。

进程原有的实时连接上限包含待认证连接。除这部分文件描述符外，还要为 HTTP 请求、数据库连接及其他打开的文件留足余量。其中，等待认证的连接最多占四分之一，向上取整且不超过 16。默认 128 个名额中最多 16 个可等待认证。若总上限为 1，等待中的连接也会占用唯一名额。名额不足时返回 429。登录成功立即归还待认证名额，失败的连接退出时归还所占名额。首帧超时不会撤销 HTTP 会话。

Windows、Node 26.7.0 和 PostgreSQL 16.16 下的准入与容量测试通过 11 项，包括 Chrome 本机回环访问、待认证连接、跨副本登录轮换和 129 个连接的上限。Windows 规则进程仅授权读取自己的工作目录，回归测试确认相邻文件不在权限范围内。外部 TLS 代理和 RSDK 真机尚未在这组测试中验证。

在已登录的 `createGameCloud` 或 `createNativeGameCloud` 客户端上调用 `watchSocial`。下例中的收件箱渲染、聊天刷新和错误提示由游戏提供。

~~~js
const subscription = cloud.watchSocial({
  onChange({ reason, items, next }) {
    renderInbox({ reason, items, next })
    refreshVisibleChat()
  },
  onError(error) { showConnectionStatus(error.code) }
})
// 离开社交页面时
subscription.dispose()
~~~

- 订阅后先通过已鉴权的 HTTP 请求读取最新的 50 条通知。首次回调的 reason 为 `ready`，收到变更信号后为 `changed`，套接字重连后为 `resumed`。变更可能导致通知减少、收件箱清空，也可能只影响当前聊天或成员列表。使用同一客户端重新读取相关的 `messages`、`friends`、`guilds` 或 `guildMembers`，失去权限后清除已无权展示的内容。
- 首次读取后，每次刷新会沿降序游标向前补读，遇到已见过的 ID 时停止，最多读取四页，每页 50 条。每次回调返回一页。按十进制 ID 合并，并处理重复项。若页末 `next` 非空，可继续调用 `cloud.inbox({ before: next })` 读取更早的通知。只有 `readNotification({ id })` 会确认已读。收件箱和消息保留上限仍然生效。
- 每个客户端只保留一个订阅，同时最多发出一次补读。短时多次变更会合并。网络重试从 250 毫秒开始，等待时间逐步增加到八秒。连续 15 秒没有收到信号时，SDK 会重连。重新登录、登出或释放客户端会停止订阅。服务端拒绝会话时清除本地登录，短时断网时保留登录。
- 自定义 `createSocket(url)` 适配器必须新建套接字并禁止重定向。SDK 根据大厅地址生成 WSS 地址，只在首个文本帧发送仅含 `session` 字段的 JSON 对象。不要将会话放进地址或子协议。该路由拒绝查询串、授权头和子协议。服务端只发送 `ready`、`changed`、`ping` 和 `unauthorized` 四种文本帧。游戏只接收经过校验的 HTTP 结果，无需直接读取私有会话。
- 每个大厅额外使用一条 PostgreSQL 连接。数据库事务通知只包含随机路由标识。每次 LISTEN 注册成功后，所有现有订阅都会刷新，以补上断连期间的已提交更改。客户端重连时也会重新读取收件箱。变更信号会合并，不保存独立事件日志。跨大厅复用会话需要启用共享会话配置。社交数据和变更信号共用游戏命名空间。
- 每个大厅进程默认最多接入 128 个实时社交连接，每个账号在该进程最多两个订阅。将 `EGS_LOBBY_MAX_STREAMS` 设为 1 到 2048 的整数可调整进程上限。首帧和每次发送的时限为三秒。入站帧和消息上限均为 256 字节。每次推送变更前以及每隔三秒，服务端都会重新检查会话。聊天内容按当前好友关系、屏蔽状态及公会成员资格授权。
