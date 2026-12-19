# 游戏大厅

[English](README.md) | 简体中文

这个独立的 Rust 示例在 [EGS](../../README.zh-CN.md) 旁提供身份接入、邀请和匹配。游戏可以沿用自己的账号体系。大厅决定席位归属，EGS 负责验证入场票和提交对局操作。默认模式无需数据库，可选存档复用现有 PostgreSQL 驱动。

接入可信身份提供方、整队匹配、好友、公会、聊天、通知、赛季榜和锦标赛，请参阅[玩家服务](../../docs/player-services.zh-CN.md)。各进程默认独立管理会话。跨进程入房和订阅见[共享大厅、GitHub 登录与实时社交](../../docs/live-lobby.zh-CN.md)。

## 可选的苹果服务

在 `GameServer/` 运行 `cargo build --locked --features apple-services --example lobby`，保留大厅的常规设置。将管理路由放在私网，使用 TLS 网关，关闭请求体和授权日志，为签名交易预留足够的请求大小限制（256 KiB 加外层字段）。不配置相应服务即可关闭。参见 [iOS 客户端](../../../runtime-sdk/ios/README.zh-CN.md)。

已有游戏可以继续关闭「通过 Apple 登录」。游客在本地游玩无需 EGS 会话，通过 EGS 购买 StoreKit 商品可沿用已有的 EGS 登录。iOS 上切换账号后，相同的本地存档键仍指向同一份数据。登录不会自动合并本地与云端存档。建议为游客和每位玩家分别设置存档键，导入游客进度前先征得玩家同意。

设置 `EGS_LOBBY_SHARED=1` 时，启用或停用「通过 Apple 登录」、更换其开发团队或应用标识、调整玩家绑定都会改变共享登记表的签名。修改已有命名空间的这些配置前，请先停止所有副本接收新请求，待现有请求结束后[统一迁移登记表](../../docs/live-lobby.zh-CN.md)，再用一致的配置重启。新命名空间不会继承原有存档或设备注册记录。

**账号绑定。** 在 `EGS_LOBBY_PROVIDERS` 中关联已有玩家，例如 `[{"provider":"apple","subject":"verified-sub","playerId":"alice"}]`。主体标识取自已验证的绑定关系，禁止按邮箱推断。将 `EGS_LOBBY_APPLE_CLIENT_ID` 设为原生应用标识。使用 `EGS_LOBBY_APPLE_TEAM_ID`、`EGS_LOBBY_APPLE_KEY_ID` 和 `EGS_LOBBY_APPLE_KEY_FILE` 配置通过 Apple 登录的专用私钥。密钥使用绝对路径，仅允许运行服务的用户读取。可选的 `EGS_LOBBY_APPLE_DELETION_URL` 依赖上述登录凭据，仅提供直达运营方 HTTPS 账号删除流程的链接。撤销授权不会删除账号。

向 `/lobby/apple/start` POST 操作 `login` 或 `revoke`。将返回的 state 和 nonce 交给苹果。向 `/lobby/apple/finish` POST `state`、`identityToken` 和 `authorizationCode`。登录成功会返回供 `claimLogin` 使用的一次性登录码。撤销授权的两次请求须携带同一会话凭据并由该玩家重新确认。若清退本地会话后苹果服务失败，请重新登录后重试。运营方负责账号删除、数据保留和待处理请求，应用内应提供进入已配置删除流程的入口。参考[令牌撤销与账号删除](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)。

**StoreKit。** 按下文配置 `EGS_LOBBY_DATABASE_URL` 和 `EGS_LOBBY_NAMESPACE`。将 `EGS_STOREKIT_CONFIG_FILE` 指向私有 JSON 文件的绝对路径。沙盒和生产环境使用独立命名空间。提供匹配的 App 内购买密钥、官方 [Apple Root CA G3](https://www.apple.com/certificateauthority/AppleRootCA-G3.cer) 的 DER 文件以及与应用一致的商品清单。环境还支持 `Production`，商品类型还支持 `Auto-Renewable Subscription`。

```json
{
  "issuerID": "00000000-0000-0000-0000-000000000000",
  "keyID": "EXAMPLE123",
  "bundleID": "org.example.island",
  "environment": "Sandbox",
  "privateKeyFile": "/srv/keys/in-app-purchase.p8",
  "rootCertificateFile": "/srv/keys/AppleRootCA-G3.cer",
  "products": {
    "island.coin": "Consumable",
    "island.pass": "Non-Consumable"
  }
}
```

在 `/lobby/storekit/` 下调用玩家接口时，使用 POST 请求并携带会话凭据。请求 `account`、`entitlements` 和独立的 `/lobby/apple/account` 时，JSON 请求体均为 `{}`。将 `account` 返回的 UUID 用作购买时的 appAccountToken。向 `confirm` 提交 `transactionID`、`productID` 和 `jws`。EGS 验证交易签名并独立查询[交易信息](https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info)。收到持久化确认后才结束交易。通过 `entitlements` 查询有效权益与余额。调用 `consume` 时提供唯一的 `requestID`、`productID` 和 1 至 1,000,000 的整数 `quantity`。内置客户端每次购买一件，服务端按已验证的消耗品交易数量入账，每笔 1 至 10 件。使用后退款可能产生负余额。

仅用交易与商品标识，通过 `reconcile`（本人）或私网 `refresh`（管理员）复查已入账订单。只有可信服务器可以使用 `EGS_ADMIN_KEY` 作为 Bearer 凭据调用 `refresh`，请勿将该密钥交给玩家设备。运营方需另行安排定期复查，并核验收到的苹果事件。示例未包含通知接收器或 OCSP 客户端。请用沙盒验证订阅到期、退款、退款撤销和恢复购买。做好备份，升级时保留交易账本。

## 运行完整示例

按[服务端环境要求](../../README.zh-CN.md)准备工具，在 `GameServer/` 目录执行以下命令。集成测试会用临时回环端口分别启动 EGS 服务和大厅，生成一次性测试身份，通过公开 GameClient 进行对局，最后关闭进程。示例复用 `model-http` 开关启用的可选 HTTP 客户端，不会调用模型。

```sh
cargo build --locked --bin egs
cargo build --locked --features model-http --example lobby
cargo test --locked --features model-http --example lobby
EGS_TEST_LOBBY=1 node --test tests/lobby.test.mjs tests/lobby-multi.test.mjs
```

接入自己的本地游戏时，分别运行 `egs serve` 和 `cargo run --locked --features model-http --example lobby`，使用各进程输出的端口。通过私有配置向大厅提供以下环境变量。

| 变量 | 配置 |
| --- | --- |
| `EGS_PORT` | 受信 EGS 服务在 `127.0.0.1` 上的端口 |
| `EGS_ADMIN_KEY` | 与服务端一致的高强度管理员凭据。大厅无需 `EGS_SECRET`。 |
| `EGS_LOBBY_IDENTITIES` | 账号 JSON 数组，默认允许 1 到 128 项，每项包含唯一的 `playerId` 和 `credential`。ID 使用 1 到 64 个 ASCII 字母、数字、下划线或连字符。凭据独立生成 32 个随机字节，用 64 个十六进制字符表示。可选的 `deviceCredentials` 可为同一稳定 ID 增加最多七份互不重复的设备凭据。 |
| `EGS_LOBBY_IDENTITIES_FILE` | 也可通过私有普通文件提供同一份 JSON。两种来源必须且只能选一种，上限为 2 MiB。大账号表使用文件可避开系统对单个环境变量的长度限制。 |
| `EGS_LOBBY_PLAYERS` | 使用可配置人数的抢答或分支玩法宿主时，填写与 `playerCount` 相同的 2 到 16 之间的整数。使用原来的双人宿主时省略该变量。 |
| `EGS_LOBBY_PORT` | 可选回环端口，默认 0 表示自动选择 |

管理员凭据和账号表不得写入安装包、日志、网址或浏览器存储。实际项目可替换 [IdentityProvider](service.rs)，从可信登录证明解析出稳定的账号 ID 和权限等级，并核对账号是否启用。本地账号表仅用于演示这一边界。公网使用 TLS，并通过可信反向代理只开放玩家接口、EGS 换票和对局连接所需的路由。`issueLogin`、`createSeason`、`recordScore` 和 `closeSeason` 仅供内部使用。

## 配置多人大厅

先运行 `egs serve --game buzzer --players 12 --min-players 10`，把输出端口填入 `EGS_PORT`，再用 `EGS_LOBBY_PLAYERS=12` 启动大厅。设置该变量后，大厅启动时读取回环地址上宿主的 `/healthz`。服务不可用、缺少房间配置或席位数量不符时拒绝启动。每套宿主配置使用独立大厅，切换配置时重新启动大厅。分支玩法仅支持个人赛，禁用整队匹配。5v5 抢答可使用 `egs serve --game buzzer --players 10 --teams 2` 和 `EGS_LOBBY_PLAYERS=10`。奇数席属于 `teamA`，偶数席属于 `teamB`。

私人邀请房的成员可以立即申请授权，宿主根据已连接的玩家人数判断能否开局。上面的十二人房示例允许十人开局，空位由机器人补齐。自动匹配则要等十二名不同成员全部入座后才能申请授权。大厅状态 `matched` 表示玩家席位已全部分配，成员可能仍需连接。观众不占玩家席位。

### 同一宿主开设不同规模的房间

在这一模式下，`create` 和 `match` 可选传入 `room`。省略时采用宿主的全部默认值。需要较小的房间时，在该对象中指定 `playerCount`，范围为 2 到宿主容量。对象中的 `minPlayers` 默认为 `playerCount`，范围为 2 到 `playerCount`。`teamCount` 默认为 0，按个人计分。设为 2 时分为两队，席位总数须为不小于 4 的偶数。

~~~json
{"requestId":"table-1","room":{"playerCount":6,"minPlayers":4,"teamCount":2}}
~~~

大厅在建房和入座响应的 `room` 中返回生效配置。重试时变更配置返回 409。首次申请授权时网关锁定该配置，即使申请者是观众也同样处理。后续每次授权都会重新核对配置。自动匹配要求三项配置全部相同。[多人测试](../../tests/lobby-multi.test.mjs)覆盖同一宿主的多种房间、多人竞争最后一席、退出排队和 5v5 队伍赛果。

## 请求

用 POST 发送 JSON 对象，携带唯一的 `Authorization: Bearer …` 请求头。登录时使用玩家自己的凭据，`claimDevice` 使用一次性配对码，下表中的其余请求使用登录返回的 `session`。其他登录和管理凭据见[玩家服务](../../docs/player-services.zh-CN.md)。响应设置 `Cache-Control: no-store`。服务拒绝查询串、多余字段、超过 512 字节的请求体（`writeSave` 放宽到 16 KiB）和由客户端指定的角色。

| 路径 | 请求体 | 结果 |
| --- | --- | --- |
| `/lobby/login` | `{}` | 返回 `playerId`、`session`、以 Unix 秒表示的 `expiresAt` 和当前房间列表 `rooms`。会话有效期十分钟，再次登录后旧会话失效。 |
| `/lobby/logout` | `{}` | 结束当前会话，返回 `{ok:true}`。 |
| `/lobby/linkDevice` | `{}` | 主凭据会话签发一个 `linkCode`，`expiresAt` 为 Unix 秒。 |
| `/lobby/claimDevice` | `{}` | 用配对码作为持有者凭据，一次性获取新 `deviceId` 与 `credential`。 |
| `/lobby/devices` | `{}` | 主凭据会话获取 `devices` 列表，每项仅含 `deviceId` 与以 Unix 秒表示的 `createdAt`。 |
| `/lobby/revokeDevice` | `{deviceId}` | 主凭据会话撤销本账号下该设备的登记。重试返回 `{ok:true}`。 |
| `/lobby/readSave` | `{slot}` | 返回私有槽位、版本与数据。 |
| `/lobby/writeSave` | `{slot, version, data}` | 传入 JSON 对象覆盖存档，显式传入 null 删除。缺少字段会被拒绝。 |
| `/lobby/create` | `{requestId, room?}` | 房主获得 `p1`，并收到 `roomId`、`joinCode`、`watchCode` 和 `codeExpiresAt`。 |
| `/lobby/join` | `{requestId, code}` | 新玩家依次获得空闲席位。可配置房间满员时返回 409，原来的双人房沿用 403。 |
| `/lobby/watch` | `{requestId, code}` | 观战码只能获得只读观众身份。 |
| `/lobby/match` | `{requestId, room?}` | 首位玩家以 `p1` 等待，后续不同身份的玩家取得编号最小的空位。重试原请求即可观察 `status` 从 `waiting` 变为 `matched`。 |
| `/lobby/cancel` | `{roomId}` | 在等待期间撤销自己的排队请求，其他人保留原席位。重试仍返回 `cancelled`。本队列满员、清空或过期后，使用新请求 ID 重新排队。 |
| `/lobby/grant` | `{roomId}` | 只返回当前成员的 `game`、`roomId`、`seat`、`grant` 和 `expiresAt`。等待中或已取消的自动匹配不能领授权。 |
| `/lobby/roomDetails` | `{roomId}` | 仅返回本人席位及房间阶段。已撤回的玩家只能看到自己的取消记录。 |
| `/lobby/result` | `{roomId, matchId}` | 仅向成员返回 `roomId`、`matchId`、`phase`、`winner` 和十进制字符串 `seq`。对局 ID 取自入场后的房间快照。 |

每次新操作使用新的请求 ID，例如 UUID。同一玩家用同一 ID 重试时获取当前成员状态，变更操作或邀请码会返回 409。加入码和观战码由十位随机十六进制数字组成，建房五分钟后过期。每名玩家每 60 秒最多输错五次，两类邀请码共用额度，再次登录不会清空计数。自动匹配也会在五分钟后过期。认证失败返回 401，越权返回 403，请求冲突返回 409，超过限额返回 429。

## 连接 SDK

将单席授权响应作为 `grantReply` 传入，并替换两个示例地址。

```js
import { createGameClient, createGameTicketProvider } from '../../client/index.mjs';

const client = createGameClient({ url: 'wss://game.example.invalid/v1/socket' });
const getTicket = createGameTicketProvider({
  ...grantReply, url: 'https://game.example.invalid/v1/session'
});
const room = await client.joinRoom({
  game: grantReply.game, roomId: grantReply.roomId, getTicket
});
```

每次建立连接时，票据提供方都会申请新票。切后台时调用 `room.pause()`，回到前台时等待 `room.resume()`，退出时释放客户端。遇到 `INVALID_TICKET` 时重新登录，找到原有成员关系，再次申请授权并入场。大厅会话轮换不会吊销已签发的 EGS 授权、入场票或已建立的连接，它们遵守[服务端的有效期](../../docs/agent-workflow.zh-CN.md)。

### 用客户端完成一局

从 `@egret/egs-client/cloud` 创建三个独立的 `createGameCloud` 实例。以下示例在邀请码有效期内执行。只把相应的邀请码交给受邀者。新操作换用唯一的 `requestId`，重试原操作时沿用同一 ID 和参数。新方法可选传第二个参数 `AbortSignal`。取消本地等待不会撤销已到达服务器的操作。

```js
// Each client has already signed in with its own account.
const room = { playerCount: 8, minPlayers: 2 };
const created = await host.createRoom({ requestId: 'eight-seat-table', room });
const { roomId, joinCode, watchCode } = created;
await guest.joinRoomByCode({ requestId: 'join-1', code: joinCode });
await observer.watchRoom({ requestId: 'view-1', code: watchCode });
const ref = { roomId };
const details = await guest.getRoomDetails(ref);
if (details.canRequestGrant) {
  const grantReply = await guest.getRoomGrant(roomId);
  // Connect as shown above. Each member gets a separate grant.
}
```

登录摘要的 `waiting` 表示席位尚未分满。它可以出现在允许开局、已开局甚至已结算的邀请房间。`matched` 表示席位已分满。两者都不代表玩家在线。登录或重连后读取 `getRoomDetails({roomId})`，根据 `phase` 选择后续操作。

| 阶段 | 可做的操作 |
|---|---|
| `queued` | 用 `matchRoom({requestId, room})` 自动匹配的队列仍未满。只有 `canCancel` 时显示 `cancelMatch({roomId})`。撤回与最后一席加入竞态时重查详情。 |
| `admitted` | 可申请授权，仍须由服务器校验。使用权威快照判断是否已开局。仅 p1 能在满足最低人数后开局。等待房主时提供重新连接，或用新的请求 ID 另开房。观众只读。 |
| `finished` | 成员用 `getRoomResult({roomId, matchId})` 读取快照对应的赛果。首次查询用快照中的对局 ID，核实终局后大厅只释放一次活跃名额。重登后可用详情中的 `matchId` 复查。 |
| `cancelled` | 本人已撤回或队列失效。重新匹配须使用新的请求 ID。 |

旧服若对详情返回 404，SDK 报 `CLOUD_NOT_FOUND`。保留未知状态，按已知入场方式恢复或提示升级大厅。不要自动重发创建或加入请求。遇到超时先核对成员记录。

## 云存档

请在 `127.0.0.1` 上使用专用 PostgreSQL 数据库，同时设置以下两项启用云存档。两项都省略时大厅可独立启动，存档接口返回 404。只设置一项时拒绝启动。

| 变量 | 用途 |
| --- | --- |
| `EGS_LOBBY_DATABASE_URL` | 私有 PostgreSQL 连接串。数据库角色需要创建表、索引和 `public.egs_social_id` 序列的权限，并能读写[存档](saves.rs)、[设备](saves/devices.rs)、[社交](saves/social.rs)和[赛事](saves/ranks.rs)数据。示例仅用本机回环连接，未启用数据库 TLS。 |
| `EGS_LOBBY_NAMESPACE` | 稳定的游戏标识，由 1 到 64 个 ASCII 字母、数字、下划线或连字符组成。测试与正式环境使用不同名称。玩家 ID 不得转让给他人。 |

每个经验证的身份在每个命名空间中拥有编号 0 到 7 的存档槽。命名空间和玩家均由服务端确定。读档返回 `{slot, version, data}`。版本 `"0"` 表示从未写入。写入时传入读取到的十进制版本字符串。跨进程并发写入同一版本时，只有一次原子插入或条件更新能成功。`deleteSave(slot, version)` 保留新版本并将数据置空，旧设备无法重试版本零重建已删除的存档。

请将[可选客户端](../../client/cloud.mjs)打包到自己的应用。新生成的可编辑工程将它放在 `client/`，内置 Play 的公开文件清单不变。设备凭据由应用的安全登录流程提供。示例适合个人偏好和本地进度。发奖、购买和竞技分数需要服务端独立核验。

~~~js
import { createGameCloud } from '../../client/cloud.mjs';

export async function saveCheckpoint(credential, nextLevel) {
  const cloud = createGameCloud({ url: 'https://game.example.invalid/lobby' });
  try {
    await cloud.login(credential);
    const slot = await cloud.readSave(0);
    const level = Math.max(slot.data?.level ?? 0, nextLevel);
    return await cloud.writeSave(0, slot.version, { ...slot.data, level });
  } finally {
    await cloud.logout().catch(() => {});
    cloud.dispose();
  }
}
~~~

收到 `SAVE_CONFLICT`（409）后重新读取，并按玩家意图处理冲突。超时或 503 时提交结果可能未知，再次写入前请读档核对。`login` 成功后仅返回 `playerId`、`expiresAt` 和房间摘要。用同一客户端的 `getRoomGrant(roomId)` 获取单席私有授权。`logout()` 清除本地会话并请求服务端撤销。`dispose()` 仅取消本地工作。会话轮换与退出登录默认在单个大厅进程内生效。开启 `EGS_LOBBY_SHARED=1` 后会对共享的兼容实例生效。

请使用临时测试数据运行 [PostgreSQL 检查](../../tests/cloud.test.mjs)。将 `EGS_TEST_DATABASE_URL` 设为回环数据库地址。在完整仓库中完成上方构建后运行。可选的 `EGS_BROWSER` 路径会启用 Wing 的 Playwright 浏览器测试，将测试来源转到本机大厅。

~~~sh
cargo test --locked --features model-http --example lobby -- --include-ignored
EGS_TEST_LOBBY=1 node --test tests/devices.test.mjs tests/cloud.test.mjs client/tests/cloud.test.mjs
~~~

[Rust 存储模块](saves.rs)最多使用四个活动连接。[原生适配器](../../client/cloud-native.mjs)沿用 RSDK 网络配置。完整写入请求体和保存的 JSON 数据各自不得超过 16 KiB。请使用可用 JSON 表达的对象，数字需为有限值。大整数请编码为字符串以保留 JavaScript 精度。

## 绑定新设备

与云存档共用上面的两项配置。两项都省略时，四个设备接口返回 404。[设备登记表](saves/devices.rs)仅保存随机 32 字节配对码和设备凭据各自的 SHA-256 摘要。同一游戏命名空间下的大厅应使用相同的账号配置。

1. 在原设备上用主凭据调用 `login`，再调用 `linkDevice()`。通过私密渠道把 `linkCode` 交给新设备。配对码与兑换到的凭据各为 64 位小写十六进制字符串，`deviceId` 为 32 位。持有码的人在 120 秒内可以绑定一台设备，重新签发会替换旧码。
2. 在新设备上调用 `claimDevice(linkCode)`，将返回的凭据放入应用的安全存储，再用 `login(credential)` 登录。切勿把配对码或凭据写入网址、日志、截图、源码或 localStorage。兑换响应失败或丢失时，设备可能已登记。检查列表，撤销不认识的设备，再申请新码。
3. 管理设备时用主凭据重新登录。每次登录都会替换该大厅进程中的旧会话。使用 `listDevices()` 查看列表，使用 `revokeDevice(deviceId)` 撤销绑定。每个玩家在每款游戏中最多登记七台设备。配置中的 `deviceCredentials` 单独计数，不能管理设备，须在账号配置中轮换。

无效、过期或已用的配对码返回 401。非主凭据会话管理设备时返回 403。登记名额用满后返回 429。成功撤销设备会使待兑换的配对码失效，共享数据库和命名空间的大厅都会拒绝该设备后续的登录与会话请求。已签发的 EGS 授权、入场票和已有连接仍遵循原有效期。从配置中移除账号会保留设备登记与存档，移除前应先撤销不再使用的设备。恢复原玩家 ID 时，保留的设备凭据将重新可用。示例依赖已有账号，未提供账号找回功能。

使用[独立源码套件](../../release/README.zh-CN.md)时，以同一构建配置编译 CLI 和大厅。设置 `EGS_TEST_DATABASE_URL`，不设置 `EGS_BROWSER`，在 `GameServer/` 下运行 `EGS_TEST_LOBBY=1 node --test tests/cloud.test.mjs tests/devices.test.mjs`。这两组测试直接加载生成工程中的客户端，无需安装工作区依赖。若使用 release 构建，请让 `EGS_BIN` 指向对应的可执行文件。浏览器用例、大厅通用测试和 SDK 单元测试使用完整仓库。

[设备集成测试](../../tests/devices.test.mjs)使用独立进程竞争同一个配对码，并在重启后验证跨进程撤销。

## 范围

EGS 0.4.1 的 128 个房间名额包含全部保留记录。从 0.4.2 起，EGS 单独计算活跃房间。以下可选限额在启动时读取，只接受不含前导零的十进制正整数。配置无效时大厅拒绝启动。

| 变量 | 默认值 | 最大值 | 范围 |
| --- | ---: | ---: | --- |
| `EGS_LOBBY_MAX_ROOMS` | 128 | 512 | 活跃房间，含尚在排队的房间 |
| `EGS_LOBBY_MAX_PARTIES` | 128 | 512 | 活跃队伍 |
| `EGS_LOBBY_MAX_RECEIPTS` | 4096 | 8192 | 入房回执 |
| `EGS_LOBBY_MAX_ACCOUNTS` | 128 | 2048 | 本进程加载的账号 |
| `EGS_LOBBY_MAX_STREAMS` | 128 | 2048 | 本进程的实时社交连接，每个账号最多两个 |

对局结束后，让一名成员使用原房间 ID 和对局 ID 调用 `/lobby/result`。大厅核实已提交的 `finished` 结果后，立即释放该房间、创建者和已匹配队伍的活跃名额。仅断开连接不会释放名额。取消排队的房间也会释放活跃名额。完局后申请新授权返回 409，原邀请码失效。已签发的授权和票据仍按原期限生效。原成员仍可查询结果。用原请求 ID 重试可恢复原分配，开新房需使用新请求 ID。

房间和入房回执在建房一小时后过期。已匹配队伍从匹配完成起保留五分钟。房间与队伍各自的记录总数上限为对应活跃限额加 512。每名玩家最多创建 16 个活跃房间，最多保留 128 条成员关系和 128 条入房回执。组队操作单独保留最多 4096 条回执，每人最多 128 条。任一额度用尽仍可能返回 429。共享大厅要求入场限额一致，并保留 [8 MiB 快照上限](../../docs/live-lobby.zh-CN.md)。

成员关系、排队状态和回执默认保存在当前进程，启用共享后可跨进程恢复。观众成员上限为 60 减去配置的玩家容量。多个标签页分别占用持续连接。从 0.4 起，首次查询结果时，大厅在 `/v1/socket` 上用观众票据发送一次 `observe`。拥有者返回一份已提交的公开视图后关闭连接，不占用持续观战名额。同一大厅进程会合并房间、布局和对局均相同的并发读取。每次请求仍需核对成员资格和对局 ID。节点连接数、房间消息队列和大厅请求并发限制仍然生效。若旧网关以 `INVALID_JOIN` 拒绝新消息，大厅会改用临时观战连接重试一次，此时需要空闲观战名额。对局不一致时返回 409。已观察到的终局结果会缓存至大厅移除该房间。若内存版 EGS 已回收对局，原结果可能无法读取。需要持久化结算时，可读取 [PostgreSQL](../../deploy/README.zh-CN.md) 中已提交的结果，并在业务服务中持久化成员关系和幂等键。
