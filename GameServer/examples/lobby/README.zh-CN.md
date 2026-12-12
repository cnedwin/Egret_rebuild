# 双人房间大厅

[English](README.md) | 简体中文

这个独立的 Rust 示例在 [EGS](../../README.zh-CN.md) 旁提供身份接入、邀请和匹配。游戏可以沿用自己的账号体系。大厅决定席位归属，EGS 负责验证入场票和提交对局操作。无需引入新依赖、数据库或签名算法。

## 运行完整示例

按[服务端环境要求](../../README.zh-CN.md)准备工具，在 `GameServer/` 目录执行以下命令。集成测试会用临时回环端口分别启动 EGS 服务和大厅，生成一次性测试身份，通过公开 GameClient 进行对局，最后关闭进程。示例复用 `model-http` 开关启用的可选 HTTP 客户端，不会调用模型。

```sh
cargo build --locked --bin egs
cargo build --locked --features model-http --example lobby
cargo test --locked --features model-http --example lobby
EGS_TEST_LOBBY=1 node --test tests/lobby.test.mjs
```

接入自己的本地游戏时，分别运行 `egs serve` 和 `cargo run --locked --features model-http --example lobby`，使用各进程输出的端口。通过私有配置向大厅提供以下环境变量。

| 变量 | 配置 |
| --- | --- |
| `EGS_PORT` | 受信 EGS 服务在 `127.0.0.1` 上的端口 |
| `EGS_ADMIN_KEY` | 与服务端一致的高强度管理员凭据。大厅无需 `EGS_SECRET`。 |
| `EGS_LOBBY_IDENTITIES` | 包含 1 到 128 个对象的 JSON 数组，每项包含唯一的 `playerId` 和 `credential`。ID 使用 1 到 64 个 ASCII 字母、数字、下划线或连字符。凭据独立生成 32 个随机字节，用 64 个十六进制字符表示。 |
| `EGS_LOBBY_PORT` | 可选回环端口，默认 0 表示自动选择 |

管理员凭据和账号表不得写入安装包、日志、网址或浏览器存储。实际项目可替换 [IdentityProvider](service.rs)，从可信登录证明解析出稳定的账号 ID。本地账号表仅用于演示这一边界。公网使用 TLS，并通过可信反向代理只开放大厅、EGS 换票和对局连接所需的路由。

## 请求

用 POST 发送 JSON 对象，携带唯一的 `Authorization: Bearer …` 请求头。登录时使用玩家自己的凭据，后续请求改用返回的 `session`。响应设置 `Cache-Control: no-store`。服务拒绝查询串、多余字段、超过 512 字节的请求体和由客户端指定的角色。

| 路径 | 请求体 | 结果 |
| --- | --- | --- |
| `/lobby/login` | `{}` | 返回 `playerId`、`session`、以 Unix 秒表示的 `expiresAt` 和当前房间列表 `rooms`。会话有效期十分钟，再次登录后旧会话失效。 |
| `/lobby/create` | `{requestId}` | 房主获得 `p1`，并收到 `roomId`、`joinCode`、`watchCode` 和 `codeExpiresAt`。 |
| `/lobby/join` | `{requestId, code}` | 首位使用加入码的其他玩家获得 `p2`。已占用的席位不能被抢走。 |
| `/lobby/watch` | `{requestId, code}` | 观战码只能获得只读观众身份。 |
| `/lobby/match` | `{requestId}` | 首位玩家以 `p1` 等待，下一位不同身份的玩家取得 `p2`。重试原请求即可观察 `status` 从 `waiting` 变为 `matched`。 |
| `/lobby/cancel` | `{roomId}` | 只有房主能取消尚在等待的自动匹配。重试仍返回 `cancelled`。重新排队请换新请求 ID。 |
| `/lobby/grant` | `{roomId}` | 只返回当前成员的 `game`、`roomId`、`seat`、`grant` 和 `expiresAt`。等待中或已取消的自动匹配不能领授权。 |
| `/lobby/result` | `{roomId, matchId}` | 仅向成员返回 `roomId`、`matchId`、`phase`、`winner` 和十进制字符串 `seq`。对局 ID 取自入场后的房间快照。 |

每次新操作使用新的请求 ID，例如 UUID。同一玩家用同一 ID 重试时获取当前成员状态，变更操作或邀请码会返回 409。邀请码由十位随机十六进制数字组成，建房五分钟后过期。每名玩家每 60 秒最多输错五次，两类邀请码共用额度，再次登录不会清空计数。自动匹配也会在五分钟后过期。认证失败返回 401，越权返回 403，请求冲突返回 409，超过限额返回 429。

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

## 范围

示例最多保留 128 个房间，每个房间保留一小时，每位玩家最多创建 16 个。请求回执总量上限为 4096 条，每名玩家最多 128 条。成员关系、排队状态和回执仅保存在当前进程。首次查询结果时，大厅会短暂建立只读观战连接，核对对局 ID。对局不一致时返回 409。已观察到的终局结果会缓存至大厅移除该房间。若内存版 EGS 已回收对局，原结果可能无法读取。需要持久化结算时，可读取 [PostgreSQL](../../deploy/README.zh-CN.md) 中已提交的结果，并在业务服务中持久化成员关系和幂等键。
