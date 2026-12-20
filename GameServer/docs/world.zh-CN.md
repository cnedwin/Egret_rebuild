# 在 EGS 中配置多人地图

[English](world.md) | 简体中文 · [EGS](../README.zh-CN.md) · [设计取舍与实测](world-evaluation.zh-CN.md)

安装 [0.8.0 CLI 和客户端](../release/README.zh-CN.md)或从源码构建。使用 npm 时，示例中的 `"$EGS_BIN"` 可替换为 `npx egs`。EGS 0.6.0 的小房间、回合制规则和[大厅消息](live-lobby.zh-CN.md)仍沿用原有接口。每个逻辑服启动一个进程，在线玩家与断线保留席位合计最多 100 个。游戏后端负责选服、账号与成员关系。默认使用内存，可选 PostgreSQL 持久化。

## 从玩法出发配置

| 游戏 | 参数示例 | 玩家体验 |
| --- | --- | --- |
| 合作闯关 | `--global --sync-hz 20 --chat room` | 全图同步角色，只有同房间的玩家互通文字 |
| 小队竞技 | `--view-meters 80 --sync-hz 15 --chat party` | 只看近处的角色，只开组队聊天 |
| 大地图探索 | `--view-meters 250 --sync-hz 5 --overview-meters 1000 --chat nearby --nearby-meters 100` | 看得远、喊话近，每平方公里提供人数概况 |
| 关闭文字 | 省略 `--chat` | 不显示聊天频道，保留队友保护和可选组队语音 |

以下命令在仓库根目录用 POSIX Shell 执行。每个地图服与对应的可信游戏后端共享独立的 `EGS_WORLD_ADMIN_KEY`。从密钥管理系统注入至少 32 个不含空格的随机可打印 ASCII 字符，避免写入命令行或浏览器包。Windows 下请将 `EGS_BIN` 指向对应的 .exe。

~~~sh
cargo build --locked --manifest-path GameServer/Cargo.toml
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
"$EGS_BIN" world --realm north --port 8790 --map-width-meters 30000 --map-height-meters 8000 \
  --view-meters 135 --sync-hz 10 --nearby-meters 200 --chat party,room,nearby,ext:supply
# 另开终端，使用独立密钥
"$EGS_BIN" world --realm south --port 8791 --global --sync-hz 20 --chat nearby,guild --nearby-meters 50
~~~

- **地图尺寸**。宽高单独以整数米设定，默认各 4,096 米。协议以厘米表示整数坐标，从零到各轴边界前一厘米，默认出生在中心。单轴最多 21,474,836 米，取决于坐标的数值范围。地形流式加载和客户端渲染需要游戏另行评估。
- **玩家发现与同步**。用 `--view-meters` 设定发现玩家、同步精确状态和锁定追击的圆形范围，默认 64 米。也可用 `--global` 全图同步。只索引有人占用的格子，再按每个观察者的实际距离筛选，边界上的目标可见。离开视野的角色会移除，再次出现时下发完整记录。仅凭 ID 无法锁定视野外的目标。
- **同步频率**。`--sync-hz` 可设 1–20，默认每秒 10 次。服务器固定每秒模拟 20 步，不能整除的频率分散到各步执行。位移、动作变化均与上次发送的状态比较，慢连接可跳过中间快照。战斗事件单独发送。可用 `--overview-meters` 指定方格边长，每秒提供一次有人区域的人数，包含断线保留角色。需要战争迷雾的游戏建议保持关闭。
- **文字聊天**。用 `--chat` 按界面顺序选用 `world,guild,party,room,nearby` 中的任意组合，还能添加最多 16 个具名业务频道，例如 `ext:supply`。启动时拒绝未知或重复的配置。`--nearby-meters` 单独设定附近聊天的范围，包含边界。省略时沿用视野半径，全图模式下默认 64 米。聊天距离大于视野时，玩家能收到视野外的发言者 ID 和文字，需由游戏决定是否允许。当前按直线距离判断，未计算地形遮挡。
- **界面接入**。连接后读取 `world.map` 和 `world.chat`。根据 `chat.channels` 展示有效频道，收到 `membership` 后刷新。禁言玩家可听、可读。地图参数启动时生效，成员变更即时下发。

## 加入地图与通信

只通过带身份校验、限速和来源检查的 WSS 网关对外提供 `/world/v1/socket`。进程监听本机回环地址。状态和管理接口只供内网后端使用。以下片段假定游戏已实现账号认证和界面回调。

~~~js
// Game backend. Get identity and permissions from the authenticated account.
const res = await fetch('http://127.0.0.1:8790/world/v1/tickets', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + process.env.EGS_WORLD_ADMIN_KEY,
             'Content-Type': 'application/json' },
  body: JSON.stringify({ realm: 'north', player: account.numericId, party: 8, room: 'bridge', revision: 1,
    channels: ['supply'], entry: [6200, 3200], mounted: true })
});
if (!res.ok) throw new Error('WORLD_UNAVAILABLE');
const { ticket } = await res.json(); // Return only to this player over HTTPS.
~~~

~~~js
// Browser. Render from actors and provide the private ticket out of band.
import { openWorld } from '@egret/egs-client/world';
const world = await openWorld({
  endpoint: 'ws://127.0.0.1:8790/world/v1/socket', realm: 'north', ticket,
  onEvent(message, actors) {
    if (message.type === 'combat') showHits(message.impacts);
    if (message.type === 'chat') showText(message.text);
    if (message.type === 'delta' || message.type === 'snapshot') draw(actors);
  }
});
console.log(world.chat.channels); // ['party', 'room', 'nearby', 'ext:supply']
world.send({ op: 'move', x: 1, y: 0 });
world.send({ op: 'say', channel: 'ext:supply', text: 'Bridge secure' });
// Reissue held movement or pursuit within one second. Stop on focus loss.
world.send({ op: 'move', x: 0, y: 0 });
~~~

票据有效期 30 秒，只能使用一次，在 WebSocket 建连后 4 秒内通过第一个文本帧发送。凭据不得写入 URL 和日志。同一名玩家只占一席。断线会停止持续输入，默认保留角色 30 秒。为同一玩家签发新票据会替换上一张票据。重新获取成员权限与坐骑一致的新票据，进入后用快照恢复。掉线前已经出手的攻击仍会结算。

| 频道 | 本逻辑服内的接收者 |
| --- | --- |
| `world` 世界 | 除屏蔽关系外的全服在线玩家 |
| `guild` 公会 | 指定公会成员。发言者属于多个公会时，需指定 `guild` |
| `party` 组队 | 具有相同非零队伍编号的玩家 |
| `room` 房间 | 后端授予同一房间编号的玩家。接入已有大厅时需显式传入房间关系 |
| `nearby` 附近 | 发言时在半径内的玩家，跨格仍可收到 |
| `ext:ID` 业务扩展 | 服务端已开启且持有对应 `channels` 授权的玩家 |

玩家编号为非零 u32，队伍编号零表示未组队。公会、房间和业务频道 ID 支持 1–64 个 ASCII 字母、数字、横线及下划线。每个成员最多加入 8 个公会、16 个业务频道，并屏蔽 128 名玩家。文字屏蔽双向生效。消息以纯文本渲染，每名玩家跨频道每 500 毫秒限发一次，正文上限 512 个 UTF-8 字节，不存历史。入站每帧至多 2 KiB，每条连接每秒最多 60 条普通输入，另计 10 条心跳。可靠事件队列上限 256，溢出后关闭慢连接。

后端使用相同的身份认证，向 `/world/v1/membership` POST 完整社交权限，例如 `{"realm":"north","player":8,"revision":2,"party":4,"guilds":["dawn"],"room":"gate","muted":false}`。不传出生点和坐骑。省略的社交字段清空。变更时递增版本，完全相同的请求可重试。冲突和过期更新返回 409。已有席位的权限变更使待用旧票据失效。没有席位时返回 404。游戏后端负责持久保存成员版本。

移动各轴取 -1、0 或 1。追击用 `{op:'pursue',target:2}`，出手用 `{op:'attack',target:2,side:'thrust'}`，格挡用 `{op:'guard',side:'left'}`，复活用 `{op:'respawn'}`。方向支持左、右和突刺，传 null 解除格挡。攻击前摇 5 步，第 15 步恢复。接触时检查 3.1 米武器范围、位置、朝向、同队保护和格挡方向。普通伤害 25，连续骑行的冲刺伤害 45。允许同一时刻互相击败，100 步后可复活。跨格始终由同一地图服结算。

## 可选的声网适配

只在可信后端安装令牌生成库。为游戏分配独立的声网项目或保证该项目内的逻辑服名称唯一。确认已经启用发流权限验证后再设置开关。参见[声网鉴权](https://doc.shengwang.cn/doc/rtc/javascript/basic-features/token-authentication)与 [Web SDK 4.x](https://api-ref.agora.io/en/video-sdk/web/4.x/interfaces/iagorartcclient.html)。

~~~js
// Trusted Node backend only. Pin agora-token@2.0.7 for this module API.
import rtc from 'agora-token/src/AccessToken2.js';
import { createWorldMediaIssuer } from './GameServer/extensions/agoraIssuer.mjs';
const issue = createWorldMediaIssuer({
  port: 8790, realm: 'north', adminKey: process.env.EGS_WORLD_ADMIN_KEY,
  appId: process.env.AGORA_APP_ID, certificate: process.env.AGORA_APP_CERTIFICATE,
  rtc, cohostEnabled: process.env.AGORA_COHOST_ENABLED === '1'
});
// Authenticate and rate-limit each request, including renewals. Set Cache-Control: no-store.
const response = await issue(account.numericId, { kind: body.kind, handle: body.handle });
~~~

~~~js
// Browser. requestMedia calls the game's authenticated HTTPS endpoint.
import { joinWorldMedia } from '@egret/egs-client/agora';
const media = await joinWorldMedia({
  sdk: AgoraRTC, kind: 'voice', signal: world.mediaSignal,
  authorize: kind => requestMedia(world.mediaRequest(kind)),
  onTrack: (track, uid, type) => type === 'audio' ? track.play() : track.play(videoSlot(uid)),
  onError: showMediaError
});
// A player gesture can call await media.microphone() and await media.mute(true).
// With kind 'live', an authorized host can call await media.broadcast(gameVideoTrack).
// On exit call await media.leave() and world.close().
~~~

EGS 根据当前队伍分配语音频道，按逻辑服分配直播频道。只有未禁言的主播可以发布直播视频。成员权限变化或断线会终止客户端媒体会话，需要时重新授权加入。已经签发的 90 秒令牌在到期前可能仍有效。要求立即撤销时还需接入服务商的移除机制。采集前须取得用户同意，媒体流经声网传输。

## 把聊天独立部署

开发阶段可以采用前面的单进程方案。需要隔离负载时，建议每个进程单独限制 CPU、内存和网络带宽。以下两条命令在不同终端执行，分别注入独立的 `EGS_WORLD_ADMIN_KEY` 和 `EGS_CHAT_ADMIN_KEY`。只有附近聊天需要两个进程共享第三把密钥 `EGS_POSITION_KEY`。每服使用独立密钥。不依赖位置时省略 `--positions`、`--world-port` 和位置密钥。独立聊天服的默认半径为 64 米，可自行调整。

~~~sh
"$EGS_BIN" world --realm north --port 8790 --positions --grace-seconds 45 --auto-guard
"$EGS_BIN" chat --realm north --port 8792 --chat party,room,nearby --world-port 8790 --nearby-meters 120
~~~

~~~js
import { maintainWorld } from '@egret/egs-client/world';

function serviceLink(service, endpoint) {
  return maintainWorld({
    realm: 'north', endpoint, service,
    authorize: ({ signal }) => getFreshTicket(service, signal),
    onReady(session, returning) {
      if (returning && !session.resumed) discardPreviousSession(service);
      if (service === 'world') draw(session.actors);
      else refreshChannels(session.chat);
    },
    onState: (state, cause) => showStatus(service, state, cause),
    onEvent: event => receive(service, event)
  });
}
const game = serviceLink('world', 'ws://127.0.0.1:8790/world/v1/socket');
const chat = serviceLink('chat', 'ws://127.0.0.1:8792/chat/v1/socket');
// On exit close both links. During recovery link.current is undefined.
~~~

两端独立管理准入、连接和有上限的队列。游戏后端用同一个认证玩家编号分别从 `/world/v1/tickets` 和 `/chat/v1/tickets` 获取一次性票据。文字聊天授权不传出生点、坐骑和主播权限。成员变更时用递增版本分别更新两端。独立聊天通过 `openChat` 或上面的自动重连入口接入。声网权限由地图服签发。聊天进程不接受战斗指令，聊天断开也不会取消已经出手的攻击。

跨主机时，两个公开的 WSS 入口分别接入网关。内部位置通道经过双向认证的私有隧道转发到回环端口，不向游戏客户端暴露管理接口或位置通道。聊天服通过唯一的私有连接每秒最多拉取 10 次在线玩家编号和坐标。拉取失败或样本满 400 毫秒，附近发言会被拒绝，其他频道继续。两次采样之间角色可能移动，因此不能用聊天资格代替权威距离判断。

`--grace-seconds` 每端可设 0–300 秒，从服务端确认掉线开始计算。服务端每 5 秒检查心跳，连续 15 秒没有入站消息时断开。浏览器的自动重连入口会探测空闲连接，探测后一个周期仍无响应时重试。重新取票发现账号变化时终止恢复，不交付新账号的快照。默认角色停止移动。启用 `--auto-guard` 后，角色在冷却允许时固定防御突刺，不主动出手、消耗道具或领取奖励。重连接管会清除临时格挡和持续移动。`maintainWorld` 重新取票，默认授权超时 3 秒、建连超时 8 秒，最多尝试 6 次，使用带抖动的退避间隔。取票服务暂时故障时执行 `throw new Error('TEMPORARY')` 或以该错误拒绝授权 Promise，永久拒绝会结束重试。主动关闭取消待处理请求。重连可能得到新席位，需查看 `session.resumed` 并重绘新快照。不会重放攻击、购买或断线前的输入。

纯位移增量可协商 `egs-motion-v1` WebSocket 子协议。玩家编号和绝对厘米坐标使用变长整数，朝向占一字节。首包、战斗事件、动作和进出视野仍用 JSON。给 `openWorld` 传 `compact: false` 可对照 JSON。在网络边界使用 TLS，不对凭据和用户文字默认启用通用压缩。参见 [OWASP WebSocket 指南](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)。

## 持久化地图与独立战场

小型游戏可以不启用这两项。每个进程分别配置 `EGS_WORLD_ADMIN_KEY`，通过 `EGS_WORLD_DATABASE_URL` 连接同一套私有 PostgreSQL 数据库，地址用 127.0.0.1 或 ::1。分机部署时使用经过认证的加密隧道，每个进程独占数据库会话。事务级连接池会破坏会话锁。每端 WSS 网关只转发游戏连接。断线保留期必须大于零。

~~~sh
"$EGS_BIN" world --realm north --port 8790 --durable
"$EGS_BIN" world --realm duel --port 8791 --durable --arena
~~~

游戏后端携带接收进程的 Bearer 密钥向 `POST /world/v1/durable` 发送 JSON。场次编号必须全局唯一且永不复用，参战名单按玩家编号升序排列。每个战场进程同时只接一场，并行对局可以启动多个进程。两端地图尺寸保持一致，交接坐标以厘米计。

| 接收端 | 请求 | 结果 |
| --- | --- | --- |
| north | `{"op":"offer","id":"trial7","target":"duel","players":[1,2]}` | 至少分属两方的 2 到 100 名在线玩家离开地图，保留席位。已阵亡、尚在冷却或有待命中攻击指向参战者时拒绝交接。 |
| duel | `{"op":"claim","id":"trial7"}` | 仅接纳交接名单。重新签发票据，逻辑服为 `duel`，增加 `encounter:"trial7"`，保留原成员关系、坐骑和版本，取消主播权限。通过 `openWorld` 切换连接。 |
| duel | `{"op":"finish","id":"trial7"}` | 至多一方存活才可结束，无人生还为平局。血量和胜者由服务端判定。 |
| north | `{"op":"return","id":"trial7"}` | 同一笔事务保留原位置、带回战后生命和冷却、为每名生还者记一胜并将战果入队。使用不含场次编号的新票据返回 north。 |

相同非零队伍编号的玩家属于同一方，队伍编号为零的玩家各自独立。只有生还者记胜场。两端可用相同编号执行 `inspect`。接管前由地图端 `cancel`。接管后尚未分出胜负时由战场端 `abort`，再由地图端 `return`，此时恢复入场前状态，不记胜场。游戏后端负责设置进场期限和重启后核对未完成场次。交接完成前始终保留席位。全员同时到齐才开战。胜者、权限、战场和截止时间由服务端决定。战场内固定队伍，禁止复活和变更社交权限。回地图前核对最新成员关系。

如果没收到响应，查询或重试相同操作并检查**当前阶段**。409 表示状态冲突，429 和 503 需要退避后重试。`{"op":"rewards","player":1}` 查询胜场。内置奖励只记录胜场，背包规则由游戏决定。需要将战果投递给可靠消息系统时，可以在游戏后端调用适配器。

~~~js
import { forwardWorldResult } from './GameServer/extensions/worldRelay.mjs';
await forwardWorldResult({
  port: 8790, realm: 'north', adminKey: process.env.EGS_WORLD_ADMIN_KEY,
  async publish({ key, value, signal }) {
    await gameStore.applyOnce(key, value, { signal });
    return true;
  }
});
~~~

每次完成后再取下一条，队列为空或出错时退避。一次 `pull` 领取一条消息，有效期五秒。`ack` 必须提交场次编号与当前领取凭据。适配器给投递留四秒，传递取消信号，只确认成功写入的消息。消息可能重复，消费者要将稳定业务键和业务修改放在同一事务，即使消息服务重启也能去重。场次编号可能再次出现时保留回执，并为数据增长安排归档和备份。

每秒左右保存一次快照，独立于 20 Hz 模拟。需要确认保存时调用 `{"op":"save"}`。重启后角色处于离线状态，保留已出手的攻击，清空持续输入。原已离线者沿用剩余保留期。最近一次成功保存之后的普通移动可能回退。数据库会话锁和递增任期限制写入权。旧服失联三秒后停止服务，新服接管时等待 3.25 秒再对外接收请求。重启需保持逻辑服编号、角色和地图尺寸一致。快照恢复有效席位，席位过期后的长期角色存档另由业务保存。

## 断线托管

`--auto-guard` 与 JSON 规则二选一。以下配置让角色在低血量时撤回，有敌人靠近时格挡，其余时间跟队。

~~~sh
"$EGS_BIN" world --realm road --pilot '{"every_ticks":4,"rules":[{"hp_at_most":20,"action":{"kind":"returnHome"}},{"hostile_within_meters":8,"action":{"kind":"guard","side":"left"}},{"action":{"kind":"followParty"}}]}'
~~~

按顺序选择首条适用规则。允许 1 到 8 条规则，每 1 到 20 个模拟步决策一次，最多 4096 字节。还可配置 `stop` 或带 `side` 的 `engage`。仅选择视野内的敌人，先比较距离，再按玩家编号决定。移动、队友保护与攻击冷却沿用正常规则。启用主动攻击前需要考虑离线期间获胜仍会记入胜场。重连立即收回控制权，保留期结束后战场席位仍在，持续输入全部清空。默认自动重连遇到旧连接尚未退出时会延长等待。
