# 部署白鹭游戏服务器与本地三节点演练

[English](README.md) | 简体中文 · [白鹭游戏服务器](../README.zh-CN.md) · [故障恢复验收](verification.zh-CN.md)

## 选择服务器与端口

只安装 CLI 或客户端不会注册系统服务、常驻监听端口或修改防火墙。运行 `egs serve` 后，Rust 网关启动 Node.js 26.7.0 子进程执行规则。首次编译所需的 Rust 工具见[源码和 CLI 指南](../release/README.zh-CN.md)。最终容器镜像已包含编译好的程序和 Node.js。

| 部署场景 | Linux 起步配置建议 | 运行的进程 |
| --- | --- | --- |
| 10–12 人抢答房间小规模内测 | 2 核、4 GB 内存、40 GB SSD | 单个 EGS 网关和规则进程。纯内存房间在重启后消失。 |
| 多房间、持久化与大厅同机 | 4 核、8 GB 内存、80 GB SSD | 网关、规则进程、PostgreSQL 和可选的[大厅](../examples/lobby/README.zh-CN.md)，大厅负责登录、邀请和匹配。 |
| 下文的本地恢复演练 | 为三组规则进程和共享数据库预留资源 | 三个网关和 PostgreSQL 16.16。示例不会启动大厅或 TLS 代理。 |

上述配置是选型估算。生产部署前请按[容量验收](../docs/stability.zh-CN.md)和实际游戏持续压测，测量内存、尾部延迟和数据库增长量，另为备份预留空间。每节点 64 个房间、512 条连接是准入上限。修改过的游戏规则每个房间单独启动规则进程。示例无需 Redis、消息队列或 Kubernetes。

| TCP 端口 | 访问范围与用途 |
| --- | --- |
| 443 | 建议由 TLS 代理提供公网 HTTPS 和 WSS 入口。为 `/v1/socket` 转发 WebSocket 升级请求。只放行客户端所需路由，`/v1/rooms` 和 `/v1/grants` 仅限内部访问。 |
| 80 | 可选，仅在代理需要 HTTP 跳转或证书验证时开放。 |
| 8787 | `dev` 和 `serve` 默认监听 `127.0.0.1`，HTTP 和 WebSocket 共用。用 `--port 0` 自动选择可用端口。`/healthz` 仅供内部监测。 |
| 8788、8789 | 本示例第二、第三个节点在宿主机上的回环端口。容器内部各自监听 8787。 |
| 5432 | 仅供私网 PostgreSQL 连接。Compose 不映射数据库端口到宿主机。 |
| `EGS_LOBBY_PORT` | 可选大厅监听回环地址，默认值 0 会自动选端口。接入代理时可固定端口，并将 `EGS_PORT` 指向网关端口。 |

游戏网关无需 UDP 端口。若另接语音服务，请单独规划其网络。运行 `serve` 时通过 `EGS_SECRET` 和 `EGS_ADMIN_KEY` 传入两个不同的随机密钥，每个至少 32 字节。持久化房间或启用节点转发时设置 `EGS_DATABASE_URL`。节点间通信使用私网。下文示例的内部连接使用明文。

设置了 `EGS_DATABASE_URL` 的节点最多保持六个 PostgreSQL 会话：房间执行器四个，准入一个，节点维护一个。准入从不占用房间会话；准入会话持续忙碌 100 毫秒时，请求得到 `ROOM_UNAVAILABLE` 或 HTTP 503，客户端随后重试。节点池路由器只用一个准入会话。按每个节点六个会话，再加上 `egs export-replay` 和运维工具，规划 `max_connections`。首次启动时由一个节点安装表结构，其余节点在单独的短期会话上等待其完成，最长 60 秒；节点池在启动各节点之前先安装表结构。

每个节点每秒在维护会话上用一条语句续租其运行的全部房间；若某房间自己的写入正占用该行，本轮跳过它。每次提交或拒绝记录也会延长所在房间的租约，因此较长的控制步骤不再超出四秒租约。已过期的租约不会被续租；房间挂起，直至之后的认领将其恢复。`egs export-replay` 在独立会话上读取一份只读快照，不锁定房间，运行中的房间在导出期间可以继续提交。导出时限为 60 秒，不再受房间写入的三秒限制；已用 100,000 条事件（约一小时的 Dribble 对局）测试。

## 哪些步骤自动执行

`egs build` 生成带文件清单的游戏包。[CI 工作流](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/game-server.yml)启动临时 Compose 集群，验证三个网关对同一房间与唯一抢答胜者的判断一致，随后删除测试卷。故障恢复另行验证。发行标签不会配置用户服务器、安装反向代理、迁移运行中的数据库或切换玩家流量。下方命令将自带示例部署到所选 Docker 主机。持久化数据卷不得沿用 CI 的删卷步骤。

### 实测示例

2026 年 12 月 13 日，在 Apple M4 Pro、macOS 27.2.1 和 Node.js 26.7.0 下使用 [4b399137](https://github.com/cnedwin/Egret_rebuild/commit/4b3991371ab8d03c5a24c2518b0539ecd7089f43) 的 0.4.1 默认发行构建运行 `node deploy/capacity.mjs`。单个 12 人抢答房间中，网关与规则进程常驻内存（RSS）之和的最大采样值在内存模式为 111.9 MiB，接入 PostgreSQL 时为 108.1 MiB。64 个双人运球房间运行 5 秒时，分别为 442.4 和 435.9 MiB。这是本机短时采样，RSS 可能重复统计共享页，采样也可能错过峰值。数据不含客户端、代理、数据库和大厅。

## 派对游戏的 100 房部署

一个节点就是一个 `egs serve` 进程，一台机器可运行多个节点。[compose.yaml](compose.yaml) 为三个服务逐一指定名称、端口和节点地址，便于从不同网关进入同一房间并验证结果。三个节点只是示例规模，单节点也可独立运行。若同时开放 100 个房间，每房 4–12 人，建议从**一台 8 核、16 GB 内存、100 GB NVMe 的 Linux 服务器**开始压测，同机运行四个 EGS 进程、PostgreSQL 和反向代理。此为选型估算。请按录像、日志、备份和数据库增长量另留空间。

玩家直连房间所属节点时，节点数量下限取 `向上取整(房间数 / 64)` 和 `向上取整(连接数 / 512)` 中的较大值。[房间上限](../src/room.rs)与 [WebSocket 上限](../src/gateway/capacity.rs)分别生效。100 个房间共有 400 或 800 名玩家时，至少需要两个节点。满座 1,200 人时，按数量计算至少需要三个节点。建议使用四个节点，满座时每节点分配 25 个房间、300 名玩家，留出余量。观战、重连时新旧连接短时重叠、跨节点转发都会占用连接。每条转发连接同时占用入口网关和房间所属网关的配额，需逐节点计算。连接在凭据验证通过后才占用配额。此前它在单独的等待预算中最多停留两秒，每个节点 64 个，舰队路由器按每个允许的节点 64 个计算。预算已满时，等待最久的连接以 `ROOM_UNAVAILABLE` 关闭，客户端会重试，因此不发送数据的连接无法挡住玩家。节点 512 个连接全部占用时，升级请求仍返回 503。同机四个进程仍会一起受到宿主机故障影响。

### 直连网关短测

2026 年 12 月 13 日在上述 Mac 上运行 0.4.1 默认发行构建，接入 PostgreSQL 16.16。各进程具有独立节点 ID，共用密钥和数据库，设置 `TOKIO_WORKER_THREADS=2`，使用 `serve --game buzzer --players 12 --min-players 4 --rule-workers 2`。本地驱动创建 100 个新房间，将房间容量和最低开局人数均设为实际席位数，轮流分配给各节点。混合场景将 4 至 12 人的九种房间各开 11 间，再加一个 8 人房间。所有席位都由 WebSocket 测试客户端直连分配的节点，无托管机器人。

| 节点数 | 每房席位 | 玩家总数 | 各轮回执 P95 范围（毫秒） | 网关与规则进程 RSS 最大采样值（MiB） |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 4 | 400 | 51.0–51.7 | 883 |
| 4 | 4–12 | 800 | 83.1–91.7 | 964 |
| 4 | 12 | 1,200 | 164.0–192.5 | 1,045 |
| 3 | 12 | 1,200 | 120.9–267.1 | 835 |

全部开局后，所有玩家同时抢答。每间房每轮只允许一人抢答成功，随后由获胜者正确作答，核对所有连接、席位视图和比赛 ID。四组均通过。四节点各测三轮，三节点测四轮。表中列出各轮从发送到观察到回执的 P95 最小值和最大值，包含客户端轮询时间。RSS 在轮次间采样，内存统计限制同上。

短测未覆盖大厅入场、观战、转发、公网延迟、TLS、语音和持续负载。测试轮数和本机调度存在差异，不能由此推算通用的性能增幅。上线前请在目标云机用实际规则复测。高频动作游戏的 CPU 和带宽预算需单独评估。

### 从一台机器逐步扩容

1. 小规模试用可先开一个节点。要求重启后恢复房间时，建议从第一天启用 PostgreSQL。用测试房间入场并提交一次操作来确认服务可用，单独访问 `/healthz` 无法确认数据库健康。
2. 新增节点时，分配独立 ID 和私网地址，使用相同构建、兼容配置、相同密钥和数据库。更新相关节点的 `--peer` 映射，如需重启，先等已有对局结束。自带 Compose 文件固定了身份和端口映射，仅用 `--scale` 复制服务无法完成集群配置。
3. 由入场服务把新房分给还有余量的网关。同一房间的玩家和重连请求尽量直达房间所属节点。缩容时停止分配新房，等存量比赛结束，确认恢复路径有效后再调整路由。扩展到多台机器时，使用受保护的私网连接，演练宿主机故障和数据库连接中断。
4. 单独规划[示例大厅](../examples/lobby/README.zh-CN.md#范围)的容量。EGS 0.4.1 最多保留 128 个房间，每个进程有 128 个实时社交订阅名额。使用 0.7.0 时，每局结束后调用 `/lobby/result`，大厅核实结果后会释放活跃房间名额。账号和订阅上限应覆盖玩家与观众。历史记录、回执和共享快照大小仍会限制连续换局次数。
5. 上线前使用真实规则、目标人数分布和重连流量持续压测。记录活跃房间、连接数、队列积压、规则进程 CPU 与内存、数据库延迟、回执 P95/P99 和入场失败率。再模拟一个节点停止接新房、数据库变慢，按实测延迟预算设定扩容阈值并预留故障余量。

## 本机节点池

本节使用 EGS 0.8.0。0.4.1 CLI 和三节点 Compose 示例使用静态节点配置。`fleet` 在本机启动一个回环路由进程和若干 `serve` 进程，不会购买云主机、修改防火墙或搬迁正在进行的对局。跨主机部署仍需另行规划私网路由、机器供应和数据库恢复。

启动前在私密环境中设置两个不同的随机密钥。`EGS_SECRET` 至少 32 字节，`EGS_ADMIN_KEY` 使用 32–4096 个不含空格的可打印 ASCII 字符。重启时沿用游戏密钥、构建和数据库。仅在可丢弃的对局中省略 `EGS_DATABASE_URL`。需要持久化时，提供主机仅为 `127.0.0.1` 的 PostgreSQL 地址，应用账号需要初始化相关表的权限。路由进程与子节点共用宿主机网络命名空间。

从仓库根目录编译，在私密终端启动自带的抢答游戏。通过 npm 安装 CLI 后，可在空目录跳过编译命令，将下方的 `./work/cargo-target/release/egs` 换成安装时生成的 `egs` 可执行文件的路径。

~~~sh
cargo build --manifest-path GameServer/Cargo.toml --locked --release --bin egs
./work/cargo-target/release/egs fleet --port 8787 --game buzzer --players 12 --min-players 4 --rule-workers 2 --nodes 1 --max-nodes 4 --auto
~~~

让受信任的大厅连接 8787。只向玩家代理公开游戏接口。`/v1/admin/*`、`/v1/rooms` 和 `/v1/grants` 仅限内部使用。子节点使用临时内部端口。在另一个可信终端中使用同一管理密钥查看或调整节点数。

~~~sh
./work/cargo-target/release/egs capacity --port 8787 --json
./work/cargo-target/release/egs scale --port 8787 --nodes 3 --json
./work/cargo-target/release/egs scale --port 8787 --nodes 1 --json
~~~

- 默认启动一个节点，上限为四个。每个本机管理进程可将上限设为 1–16。省略 `--auto` 即为手动模式。自动模式下，手动指定的目标数仍会随负载调整。规则开销大时可用 `--rooms-per-node` 将每节点房间上限调至 1–64。节点上限只限制进程数量，不限制 CPU 和内存。
- 新房优先选择房间、连接和规则进程余量较多的节点。首位玩家入场前，按请求的玩家人数和一个观众席预留 60 秒。对局进行中重新领票仍回原节点。预留过期后需要重新申请容量。请为额外观众和重连留出余量。容量不足返回 HTTP 503，使用原房间 ID 退避重试。
- 一起看 `activeRooms`、`reservedRooms` 和 `connections`。`estimatedRooms` 按默认房型加一个观众席，分别计算各节点剩余房间和连接可容纳的新房数量。该估算尚未考虑实测 CPU 和延迟。`recommendedNodes` 是建议的目标总数，与 `desiredNodes` 和 `maxNodes` 对照使用。`reason` 分别说明房间或连接紧张（`capacity`）、规则进程积压（`workers`）、达到上限（`limit`）、空闲（`spare`）、排空（`draining`）、不可用（`unavailable`）或稳定（`steady`）。
- 约每秒采样一次。平均房间或连接压力达到 80%，或规则进程压力达到 85% 时，每次可增一个节点，两次主动扩容至少间隔两秒。满载时可立即按需扩容至配置上限；该节点启动期间，另一个需要新节点的新房间会得到 503，客户端随后重试。采样、节点启动和无响应的节点都不会延迟其他运行中节点上房间的请求。若负载连续 90 秒低于缩容后容量的 35%，且规则进程空闲，可排空一个节点。观察实际节点数是否下降。未使用的预留、活跃房和连接都会延迟退出。重新扩容可以取消排空。停止管理进程会停止整个节点池，请先等对局结束。
- 使用 PostgreSQL 时，节点每两秒更新 `public.egs_local_nodes` 的签名登记，六秒后过期。房间归属以租约为准。节点故障后用原授权重连，预留等待旧租约过期的时间。纯内存对局无法在进程丢失后恢复。在同一主机上独立启动节点时，可使用 `serve --discover` 并指定不同的节点 ID。通过已认证的 `GET /v1/admin/capacity` 及 `POST /v1/admin/drain` 配合 `{"draining":true}` 或 `{"draining":false}` 管理单节点。节点池只管理自己启动的子进程。

[Wing 与 Agent 诊断](../wing/README.zh-CN.md)使用 `EGS_FLEET_PORT` 和运维方提供的管理密钥，读取同一份摘要。`wing_egs_inspect` 的可选参数 `includeCapacity` 只读。常规项目检查不会因此联网。请勿将管理凭据写入工程、模型输入或日志。

## 跨主机分配房间

此功能需要从源码构建，在 `egs fleet` 中显式启用。第一台主机可以独立运行。增加服务器时，在新机启动相同工程即可，不需要维护节点名单、修改客户端或重启第一台。每台主机保留本地进程调度和控制台，PostgreSQL 协调选址，只有房间租约持有者能写入游戏状态。

### 接入前两台服务器

1. 每套部署使用独立的 PostgreSQL 数据库。先备份，允许 EGS 建立两张调度表及索引。两台机器的 `EGS_DATABASE_URL` 指向同一数据库，使用相同的高强度 `EGS_SECRET`、游戏构建、种子和席位配置。分别设置独立的 `EGS_ADMIN_KEY`。跨机模式每个 Fleet 路由器还需要一个维护连接。密钥保存在服务配置中。
2. 各台机器与数据库之间使用可信的加密私网，节点间端口仅向这些机器开放。监听地址须为指定的私有 IPv4，测试时可用回环地址。节点转交票据前通过每次生成的随机挑战相互验证。传输层本身不加密。管理接口和控制台保留在回环地址，由可信入口终止 HTTPS 和 WSS。
3. 以下命令分别在两台 Linux 服务器执行。将示例地址换成本机的隧道地址，分配稳定且不重复的主机名，每台机器单独设置允许的进程上限。

~~~sh
# 第一台
egs fleet --game buzzer --players 12 --host-id east --mesh 10.40.0.11:8791 --adaptive --max-nodes 2
# 新增一台
egs fleet --game buzzer --players 12 --host-id west --mesh 10.40.0.12:8791 --adaptive --max-nodes 2
~~~

不能采集主机资源时可用 `--auto` 或固定本机进程数。各机使用相同的支持跨机调度的版本。在本机执行 `egs capacity --json`，核对 `mesh.hosts` 两条记录，再让玩家从一台入口实际加入另一台的房间，通过后再接入流量。后台分开展示主机上次上报值和本机进程实时读数。心跳只能证明登记成功，还需验证节点间网络互通。新机可以只承接游戏，也可以作为客户端入口。原入口故障时，可使用下文的客户端备用入口，也可以配置带健康检查的负载均衡。

### 调度和维护

- 每秒上报。超过 6 秒未续报即停止分配新房，已有有效租约优先。调度考虑活跃房间、整桌预留、剩余容量及排队情况，目标主机再次核对本地预算。不同构建或签名密钥的主机不共同分配新房。
- 同一房间的申请在短事务内依次处理。初次预留 12 秒，准入成功后续至 60 秒。子进程取得正式租约时，同一事务移除预留。预留代次可阻止迟到的确认覆盖新分配。已有房间重连仍回原主机，包括停止接新房或房间额度已满的情况。跨机转发占用两端的连接额度。游戏协议不变。
- 在目标主机回环地址的 Fleet 接口，带管理员授权发送 `POST /v1/admin/host-drain`，请求体为 `{"draining":true}`。此设置仅在本次运行有效，设为 `false` 重新接纳。先从入口移除新增流量，等活跃房间、预留、本地游戏进程连接和入口连接 `mesh.routerConnections` 全部归零后再停机。只转发连接的主机即使本地没有房间，也可能仍有玩家在线。已有对局及已预留的房间仍可继续。
- 故障时以同一房号和命令 ID 重试，超时不要另开一局。目标不可达或数据库不可用时可能暂时返回 503 或 `ROOM_UNAVAILABLE`。故障恢复需要旧租约到期、有可用余量、共享数据库可用、客户端能到达健康入口。重连后从已提交的状态和回执恢复。主机崩溃后无法保留原有连接。
- 从单机模式切换或升级到不兼容的构建时，先停止原部署接新房，保留原入口直至已有对局结束。回退同理。内存模式的对局管理和世界服务仍按原方式运行。专用回合桌见下文。此功能不购买服务器、不迁移进行中的对局，也不承诺稳定容量。

### 检测不可达主机

每个入口都先验证对端监听服务的身份，再决定是否分配新房。单有数据库心跳还不够。`mesh.hosts[].reachable` 表示当前入口看到的连通性。单次探测失败或四秒没有新结果时，暂停向该主机分配新房。对端只有近期成功向 PostgreSQL 上报才能应答。连续成功两次后进入 `warming` 状态，恢复中的链路每个上报周期最多分配一间新房。连续成功五次后恢复正常调度。本机房间额度、进程上限与负载保护仍然生效。

有效租约或预留优先于连通性判断。若原主机暂不可达，请等待链路恢复或租约到期，期间可能返回暂时不可用。数据库中断不能授权其他节点另开一局或并发写入。未收到回执的命令应按原命令 ID 重试。维护时在两个入口分别核对连通性，排空期间保留已有连接。旧路由器无法应答新探测，滚动升级时先更新空闲主机，确认余量再排空下一台。

浏览器跨入口重连时，给每个备用入口配置游戏网页的准确来源，例如 `--game-origin https://play.example.com`。这一选项只允许游戏 WebSocket。HTTP 仅限本机回环调试。同步配置游戏页面的连接策略和 HTTPS 换票代理的来源白名单。管理接口不能开放跨域。

### 通过备用入口自动重连

由应用配置指向同一节点池、共享房间归属和授权的可信入口。完成登录后，业务后端通过 `login` 下发单个席位的授权。省略两处 `fallbackUrls` 即沿用单入口重连。

```js
import { createGameClient, createGameTicketProvider } from '@egret/egs-client';

const client = createGameClient({
  url: 'wss://a.example.com/v1/socket',
  fallbackUrls: ['wss://b.example.com/v1/socket'],
  reconnectTimeoutMs: 10000,
  commandTimeoutMs: 5000
});
const { roomId, game, seat, grant } = login;
const getTicket = createGameTicketProvider({
  roomId, game, seat, grant,
  url: 'https://a.example.com/v1/session',
  fallbackUrls: ['https://b.example.com/v1/session']
});
const room = await client.joinRoom({ roomId, game, getTicket });
```

- 换票和连接地址独立配置，每组最多添加 7 个互不重复的备用地址，按顺序尝试。只有配置的 HTTPS 入口接收授权，只有配置的 WSS 入口接收席位票据。主机名使用小写，路径与示例一致，不带凭据、查询参数或片段。本机网页测试也可将整组套接字地址设为回环 `ws://` 地址。不要根据房间消息添加入口。内置换票请求拒绝重定向，自定义传输也应禁用重定向。
- 将取票器直接传给 `joinRoom`。每个房间分别记住上次可用的入口。连接失败或收到 `ROOM_UNAVAILABLE` 时切换套接字入口，换票暂时失败时切换 HTTPS 入口。自定义取票器可用错误码 `SESSION_UNAVAILABLE` 表示可重试。取票和握手分段计时，共用一次重连总期限。只有一个取票器时，可用完剩余时间。内置取票器会核对首帧席位。凭据失效、房间或对局不符、席位变化、重连快照过旧都会停止重试。
- 启用备用入口后，即使连接未关闭，命令回执超时也会触发重连。保留错误中的 `commandId`，等原房间对象恢复到 `ready` 后，如仍需确认这一操作，显式调用 `room.retryCommand(commandId)` 重发原始字节。客户端不会自动重新提交操作。未配置备用入口时，回执超时仍保留连接。应用进入后台时用 `room.pause()`，回到前台用 `room.resume()`，结束时用 `client.dispose()` 释放资源。

RSDK 使用 `createNativeGameTransport(network, url, fallbackUrls)` 的第三个参数配置 WSS 备用地址，在 `createNativeGameTicketProvider` 中配置 HTTPS 备用地址。打包时需在网络策略中放行所有配置的来源。

### 在专用集群运行四席回合桌

使用专用数据库、集群签名密钥和加密私网，各主机单独配置管理密钥。所有主机部署相同构建，采用已审计的[事件驱动规则](../docs/density.zh-CN.md)、四个必选席位及明确批准的无状态规则摘要。在第一台机器上运行

```sh
egs --project GAME fleet --game quest --players 4 --min-players 4 \
  --mesh 10.0.0.11:8800 --host-id east --rule-workers 2 \
  --stateless-rules-sha256 "$APPROVED_RULES_HASH" --turn-tables 8 --turn-memory-mib 16
```

第二台机器改用独立主机名和私网地址。示例中每进程最多四桌，每桌四人，另有 64 个连接重叠名额。每桌 4 MiB 用于规划，实际驻留内存仍需监控。普通 Fleet、不同构建和单机内存桌应分开部署。升级前让旧局结束，变更构建不会迁移进行中的对局。

- 业务后台用入口本机管理密钥逐次鉴权。向 `/v1/admin/matches/open` 提交业务房号 `roomId` 和唯一 `requestId`，保存响应中的 `generation`。此时只建立持久记录，尚未预占容量。用业务房号、代次和 p1 至 p4 席位请求 `grant`。给玩家的是**授权返回的连接房号**（即代次或 `playRoomId`）、授权和席位。连接时不要传业务房号。不提供观众授权，旧分房接口不可用。
- 在 `/v1/session` 换票。暂时不可用时保留代次重试。在 `/v1/admin/matches/referee` 用业务房号和代次提交[裁判操作](../docs/referee.zh-CN.md)，最多转发一次到承载主机。原进程丢失时，先让一个席位重连，再原样重试裁决。只读请求不会启动对局。接管后可恢复逐席私有视图及已提交裁决的回执。
- 用业务房号和代次请求 `status` 查看序号和预算。建议 `close` 或 `rotate` 传入字符串 `expectedSeq`，原因填 `settled` 或 `dissolved`。换场还需新请求 ID。结果不明时原样重投。结案后再次开局用 `previousGeneration` 指明刚结束的代次。关闭撤销租约和预订，单纯断线保留对局。结算、保留期限和归档由运营方负责，备份应包含代次记录和事件历史。
- 在 GameServer 目录把 `EGS_TEST_DATABASE_URL` 指向本机一次性 PostgreSQL，把 `EGS_BIN` 指向对应构建，执行 `node --test tests/fleet-tables.test.mjs`。两个本机入口、两桌、最多五名同时在线玩家覆盖跨入口加入、冲突、私有视图、承载进程故障、重复回执、换代、旧授权失效及活跃房间归零。多物理机吞吐量待测。

### 安装经过校验的 Linux 集群主机

针对 Linux x64 或 arm64，在同架构的可信构建机上提供已审查的 EGS 可执行文件、Node 26.7.0 和 `egs build` 产物。工具按清单打入固定运行时和工程文件，目标服务器不需要在线拉包。分发二进制时应保留所需的许可和声明。PostgreSQL、备份、私网、外部 TLS 和反向代理仍需独立准备。

```sh
node deploy/linux-kit.mjs pack --binary "$EGS" --node "$NODE" --project "$BUILD" --out ./kit
```

通过另一个可信渠道传递清单摘要。保留权限，把整个目录传到服务器的新私有位置。用最终运行服务的普通用户操作。在运行包内任何代码前，进入该目录，使用干净的终端和可信系统工具执行下列检查。校验和安装期间避免目录被其他用户修改。

```sh
set -eu
export PATH=/usr/bin:/bin
test ! -L bin && test ! -L inventory.json || exit 1
test "$(sha256sum < inventory.json | cut -d' ' -f1)" = "$digest"
for f in bin/node linux-kit.mjs; do
  test -f "$f" && test ! -L "$f" || exit 1
  want=$(jq -er --arg f "$f" '.files[$f]' inventory.json)
  test "$(sha256sum < "$f" | cut -d' ' -f1)" = "$want"
done
env -i PATH="$PATH" ./bin/node linux-kit.mjs verify --dir . --digest "$digest"
```

选择可信父目录下的新绝对路径，目录名只用字母、数字、短横和下划线。首台主机配置从工程及交付目录以外的私有 JSON 文件经标准输入传递。必填 `hostId`、私网 `meshAddress`（例如 `10.0.0.11:8800`）和 `databaseUrl`。可配 `port`（回环端口，默认 8787）、`mode`（`adaptive`、`auto` 或 `fixed`）、`maxNodes`（默认 4，最高 16）。`profile` 按需提供 `gameOrigin`、`ruleWorkers`、`turnTables`、`turnMemoryMiB` 和 `statelessRulesSha256`。单独审查游戏清单与规则摘要。滚动更新保留原授权，变更规则摘要时排空后新建部署。

```sh
root=/srv/egs/east
./bin/node linux-host.mjs init "$root" "$digest" < "$PRIVATE_CONFIG"
host() { action="$1"; shift; "$root/current/bin/node" "$root/current/linux-host.mjs" "$action" "$root" "$@"; }
host doctor
mkdir -p "$HOME/.config/systemd/user"
host unit > "$HOME/.config/systemd/user/egs.service"
systemctl --user daemon-reload
systemctl --user enable --now egs
host status
```

前台运行可用 `host start`，无需同时启动 systemd。开机运行用户服务由主机管理员配置。管理命令需要 Linux procfs 和 util-linux 的 flock。保护私有状态目录及其中的 `host.json`（本机管理密钥）和 `cluster.json`（数据库及签名凭据），禁止从游戏静态服务访问。

增加可信私网主机时，准备**相同且已校验的安装包**。预先配置受限 SSH 账号并固定源机公钥。第一行在源机运行，第二行在新机运行。通过保密通道传递临时 JSON，仅所有者可读，120 秒内使用一次，随后删除临时文件。成功兑换后即使连接中断也要重新签发。新机独立生成管理密钥，同时获得数据库及集群签名凭据。只接纳可持有这些凭据的主机。邀请过期不会撤销已接入主机。

```sh
(umask 077; host invite west 10.0.0.12:8800 > "$PRIVATE_INVITE")
./bin/node linux-host.mjs join /srv/egs/west "$digest" egs@east /srv/egs/east < "$PRIVATE_INVITE"
```

启动新机并核对双向可达性。维护时先撤下外部入口，执行 `host drain`，等租约、预留和中转连接清零后停服。在已校验的新包内执行 `./bin/node linux-host.mjs upgrade "$root" "$digest"`，运行中持锁拒绝切换。执行 `host doctor` 并重启验证，再切回流量。停服前可用 `host resume` 取消排空。可从可信外部包将升级参数替换为 `rollback "$root"` 来切回上一版本，或用同摘要重新安装以修复损坏文件。隔离副本保留供排查。切回版本不会还原数据库。

在 WSL2 x64 与临时 PostgreSQL 16.16 上验证了本机安装、启动、排空、恢复、拒绝在线切换、修复和回退。以普通用户设置 `EGS_BIN` 和本机一次性 `EGS_TEST_DATABASE_URL`，运行 `node --test --test-concurrency=1 tests/linux-*.test.mjs`。SSH 传输使用测试替身，真实跨机入群、开机自启和 arm64 尚需独立验证。

### 查看集群并维护单台主机

控制台展示本机路由所在分配组的主机，不需要远端管理密钥。建议为每个组指定一个控制台发送集群通知，避免重复邮件。配置、事件记录和维护操作都在各台主机自己的控制台查看和执行。

- **分清统计口径。** 玩家席按实际占席统计，不能当成去重账号数。一个入口可能把游戏连接转发到另一台主机，两列连接数不能相加。房间计数尚未上报时，租约可能已经生效。PostgreSQL 在同一个快照内分别统计有效租约和未消费预订。它们可能与进程上报的数字重叠，不要加到活跃房间上，也不要从可接新房估算中重复扣减预订。
- **核对采样。** 每台主机列出 EGS 版本、构建标识前缀和心跳年龄。缺失或过期的指标按未知处理。旧路由仍可提供只读概览。列表不完整时界面会提示，不能据此决定扩容。
- **判断扩容需要。** 先查进程上限、队列增长、主机健康、剩余路由和未消费预订。主机健康、无法再增加进程且持续没有新房余量时，控制台可以建议新增主机。容量估算仅针对当前游戏和席位设置。已有的邮件开关同时控制本机和集群通知，两类事件单独跟踪。告警不会自动购买或接入服务器。
- **维护本机。** 在排空对话框核对主机名。控制台只向本机路由提交当前状态版本，冲突时需刷新。排空会停止新房分配，已有对局及重连沿用原路由。先撤下新入口流量，再用 Linux 安装包的 `host status` 等方式核对本机房间、租约、预留、预订和两类连接。没有读数或数据过期时无法据此判断可以停机。取消维护可在本机恢复接收新房。排空状态仅在当前进程有效，重启期间保持入口关闭，核对双向连通后再开放。

从源码升级时应配套更新路由、控制台和 Linux 安装包。首个路由会在集群登记表增加可空的采样字段，并尝试在房间表并发建立归属索引。如果可选索引不可用，请查看启动日志并核对租约查询成本。计数仍从数据库读取。主机列表优先返回当前进程及在线主机，最多 256 条，结果不完整时标记 `mesh.truncated`。进程和主机资源样本分别计龄，六秒后失效。自动建议加机需要近期的主机资源实测，未启用采样的固定部署需人工规划。

同一数据库首次启动多个路由时，四席模式会等归属索引建好或释放安装锁后再建立外键。等待时会结束当前事务并归还维护连接。安装阶段最多等待 95 秒，超时的节点不会接收新桌。请先检查 PostgreSQL 锁和索引状态，再重启该节点。

Windows Edge 159 验证使用 PostgreSQL、两个本机回环路由、两间房和四个玩家席。排空本机后，可分配主机从两台降至一台，原有两桌仍在。另核对了取消、恢复接收、调整进程数、中英文布局、390 CSS 像素视口和退出登录。邮件使用替身，未验证生产容量与邮件送达。

接管审计在进程退出后立即读取一次 PostgreSQL 只读快照，待租约过期且尚未重连时再读一次。在途提交可能在两次读取之间可见。两份日志前缀都必须保留，之后的每条记录必须属于接管者，从第一份快照起的所有后续事件都要经过重放核对。在 Linux 配好 `psql` 和下文的临时数据库后，执行 `EGS_PG_AUDIT=1 node --test --test-name-pattern='takeover audit|20 Hz dribble' tests/cluster.test.mjs`。

### 复跑功能检查

在 `GameServer` 目录下，将 `EGS_TEST_DATABASE_URL` 指向 127.0.0.1 的一次性 PostgreSQL 测试库，将 `EGS_BIN` 设为本次构建的程序绝对路径。使用 Node 26.7.0。浏览器切换测试需将 `EGS_BROWSER` 设为 Chromium 可执行文件路径，进程暂停测试仅在 Linux 执行。

~~~sh
cargo test --locked -- --include-ignored mesh_ drain_requires aggregate_requires heartbeat_does summary_prioritizes process_limit_requires
node --test --test-name-pattern='mesh |fleet routes a room as a unit' tests/fleet.test.mjs
node --test tests/console.test.mjs tests/mesh-monitor.test.mjs
~~~

用例使用不同的回环监听地址、独立的管理员密钥、真实游戏进程和 PostgreSQL，覆盖同房并发申请、重连、排空、宿主退出、回执重投和不兼容主机。未测物理网络故障切换、持续容量或生产数据库延迟。

## 运维控制台

以下控制台和 `--adaptive` 需要 EGS 0.8.0。已发布的 0.7.0 没有主机采样和新增计数，原有 `--auto` 行为保持不变。缺失读数显示为未采集。本地监控无需云账号和外部服务。

按上节构建后，在仓库根目录用两个独立的可信终端分别运行以下命令。第一条需要能读取 cgroup v2 的 Linux。其他系统可把 `--adaptive` 换成 `--auto`，或去掉该参数改为手动。

~~~sh
./work/cargo-target/release/egs fleet --port 8787 --game buzzer --nodes 1 --max-nodes 4 --adaptive
node GameServer/deploy/console/serve.mjs
~~~

为路由进程提供前述两个密钥。仅向控制台提供相同的 `EGS_ADMIN_KEY`、独立随机的 `EGS_CONSOLE_PASSWORD`（24–256 个字符），以及可选的 `EGS_FLEET_PORT`（8787）或 `EGS_CONSOLE_PORT`（8790）。用服务专用的私有环境配置文件保存。在本机访问 `http://127.0.0.1:8790`，远程可用 SSH 隧道转发到本机同一回环端口。禁止向游戏客户端开放此端口、会话令牌、路由管理接口或凭据。当前为单一运维角色，内存中至多保留 8 个会话，每个有效一小时。重启会使该进程的会话、运行时配置、历史和告警状态复位。

- **运行概览**　独立控制台每 3 秒读取一次容量，在内存保留最近 120 次采样和 100 条运维事件。缺测时趋势线断开。每行对应本机一个游戏进程，展示房间占用、连接、排队、规则进程数和规则累计平均耗时（微秒）。玩家席不含旁观者，包含占席的裁判，不能当作去重账号数。可接入房间数按配置席位估算，还受预留、路由和布局 ID 额度限制。事件记录不包含游戏原始日志、消息、房号或暗牌。
- **扩缩容**　为整桌玩家和已有会话留出余量。房间、连接和规则执行压力决定需求，仅 CPU 空闲不会触发扩容。自适应模式从一个进程起步，每次新增进程都要重新检查主机资源。手动增加进程前须关闭自动调节、确认目标，每次加一个并等待新采样。空闲进程沿用 90 秒冷却与排空机制，不迁移正在进行的对局。进程上限乘房间数不能推算可承诺的在线人数。Fleet 沿用每进程 1–64 房的标准配置，实验性的回合制模式另行验收。
- **主机保护**　Rust 调度器读取 Linux CPU、内存和可见的 [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) 限额。默认 CPU 连续三次达到 80%、内存达到 85% 或可用内存低于 512 MiB 时暂停新开房。单次 CPU 超线先暂停扩进程。采样缺失或超过 6 秒同样暂停新增，原有预留与活跃路由继续使用。过载后连续五次 CPU 和内存分别低于阈值至少 5 和 3 个百分点，且可用内存高出最低预留至少 10%，才恢复开房。估算不覆盖 CPU 亲和性、隐藏的上级配额和可回收缓存，部署前需核对实际资源限制。
- **修改配置**　控制台提交后读回状态，冲突时须刷新核对。经授权的 `POST /v1/admin/host-policy` 接收容量报告中完整的 `hostGuard.policy`，包含当前 `revision`、布尔值 `automatic`、百分比 `cpu` 和 `memory`（50–95）以及 `minFreeMiB`（128–1048576）。版本过期或进程正在启动时返回 409。进程上限仍由启动参数决定。超时后可能只完成部分操作，重试前先核对实际进程。主机持续繁忙时要准备另一台机器，规划分配和持久化路由，同机增加进程无法增加物理资源。
- **邮件告警**　可选。只向控制台注入 `RESEND_API_KEY`、`EGS_MAIL_FROM`（已验证发件人）和 `EGS_MAIL_TO`（一个收件人）。在界面开启，或启动控制台时设置 `EGS_MAIL_ENABLED=1`。发送测试邮件需要确认，会实际发信。[Resend](https://resend.com/docs/api-reference/emails/send-email) 仅接收收发地址、固定状态和建议。异常持续 30 秒才通知，更高等级可升级，提交失败 60 秒后以相同标识重试，连续正常 30 秒后发送恢复通知。服务商接收不代表已进入收件箱。整机离线需要外部独立监控。

设计参考 [Agones](https://agones.dev/site/docs/reference/fleetautoscaler/) 和 [GameLift Servers](https://docs.aws.amazon.com/gameliftservers/latest/developerguide/fleets-autoscaling-target.html) 的空余容量目标及 [Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/) 的告警分组原则，运行无需安装这些系统。

短时功能复核使用 Node 26.7.0，设置 `EGS_BIN` 为新二进制文件的绝对路径，在 `GameServer` 内运行。仅在可用内存高于 564 MiB、低于 1 TiB 的空闲 Linux v2 主机上设置 `EGS_TEST_HOST_GUARD=1`。测试通过调高最低预留触发保护，不消耗大量内存。

~~~sh
node --test --test-concurrency=1 --test-name-pattern='operator |console |sustained alerts|mail uses|adaptive fleet' tests/console.test.mjs tests/fleet.test.mjs
~~~

## 连续两批各 100 房演练

使用 0.8.0 源码套件、Node.js 26.7.0 和本地可丢弃的 PostgreSQL 测试库。私下将 `EGS_TEST_DATABASE_URL` 设为主机为 `127.0.0.1` 的 PostgreSQL 连接地址，不带查询串或片段。为所有客户端、路由进程和游戏进程预留充足的文件描述符。使用默认 Cargo 输出目录时，在仓库根目录执行下列命令，选择版本管理范围外尚不存在的报告路径。

```sh
cargo build --manifest-path GameServer/Cargo.toml --locked --release --features model-http --bin egs --example lobby
EGS_BIN="$PWD/work/cargo-target/release/egs" node GameServer/deploy/party-capacity.mjs --fleet --auto --nodes 4 --rooms 100 --players mixed --waves 2 --seconds 8 --out work/party-report.json
```

[演练脚本](party-capacity.mjs)会启动四个共享大厅。`--fleet --auto` 从一个游戏节点起步，最多增长到 `--nodes` 指定的上限（1 到 16）。只使用 `--fleet` 时节点数量固定。省略两个选项则启动独立网关。若要使用本机已有、配置为 `--players 12 --min-players 4` 的抢答游戏节点池，省略两个选项并私下设置 `EGS_ADMIN_KEY` 和 `EGS_CAPACITY_PORTS`。每个大厅填写一个端口，以英文逗号分隔。多个大厅可重复填写同一路由端口。

每批全部房间入场后再开局。混合模式下 100 房共 800 名玩家，每房 4 到 12 人，另有一名观众和一次玩家重连。可用 `--players` 指定 4 到 12 人的固定人数，用 `--spectators 0` 或 `--reconnect 0` 关闭观战或重连。可选 1 到 100 房，连续 1 到 5 批。`--seconds` 指定全部批次的目标游玩总秒数，取值为 0 到 `35 × 批次数` 秒，均分给每批五道题，不计入场和结算。例如 `--waves 3 --seconds 90` 表示每批 30 秒。首题全员抢答，首位抢到的玩家连续答对五题完局。有多个大厅时由另一个大厅核对结果。

默认每批重新登录。加上 `--reuse-sessions` 后，后续批次沿用首批获得的十分钟大厅会话。每个席位及每次重连仍需重新领授权、换票和建立连接。报告中的 `plan.reuseSessions` 和 `sessionsReused` 分别记录是否启用复用和复用次数。会话过期时本次演练失败。

JSON 报告列出成功操作的 P95/P99、已测操作中的失败比例和未完成批次。由脚本启动节点池时，还会列出在各阶段交界处采样的节点、房间和连接数峰值。符合预期的抢答落败和完局后拒发授权均计为成功检查。还需核对 `ok` 与退出状态，启动或断言失败可能发生在任何计时操作失败之前。脚本关闭自己的连接，仅终止本次启动的进程。数据库内保留测试数据。此回环测试未覆盖公网延迟、TLS、语音、实时社交订阅和长期负载。

### 本机节点池测量

2026 年 12 月 13 日在上述 Mac 上，用开发中的本机节点池、四个共享大厅和 PostgreSQL 16.16 演练。每批 100 房，每房 12 名玩家加一名观众，每房一次重连。使用 `--fleet --auto --nodes 4 --rooms 100 --players 12 --waves 3 --seconds 90 --reuse-sessions`，节点从 1 个增至 4 个，峰值 1,300 条游戏连接。三批准备分别耗时 32.83、29.34、33.65 秒。总时长 194.84 秒，其中实际答题约 90 秒。300 个不同对局中共 25,300 次操作，未出现意外失败。复用了 2,600 次会话，仍实际换票并连接 4,200 次。

| 操作 | P95（毫秒） | P99（毫秒） |
| --- | ---: | ---: |
| 大厅登录 | 710.8 | 879.7 |
| 授权 | 847.2 | 984.3 |
| 换票 | 19.0 | 28.9 |
| 建立游戏连接 | 43.6 | 91.6 |
| 抢答回执 | 237.3 | 258.2 |

另一次使用同机四个大厅和独立启动的本机节点池，每批重新登录，连续两批共 18,600 次操作，无意外失败。入场准备从 20.12 秒增至 40.99 秒。示例大厅按命名空间串行更新共享快照，历史记录和回执也占空间。部署时单独测量登录、领授权和快照写入。各轮机器负载不同，这些数据无法证明整体提速或全天稳定性。

## 准备本地部署

需要启用 BuildKit 的 Docker Engine、Docker Compose v2 或更高版本、OpenSSL 和 Node.js 26.7.0。在仓库根目录执行以下命令。首次构建需要访问 Docker Hub 和 crates.io。Dockerfile 用 Rust 1.100.0 按锁文件编译服务端，将程序、Node.js 26.7.0、TypeScript 规则、示例客户端、白鹭 2D 和许可声明打入镜像。单独的构建阶段用锁定的 CLI 和 Node.js 执行 `egs build`。最终运行镜像接收带清单的部署包，启动时核验其中列出的文件。运行 `egs new` 和 `egs fork` 请使用可编辑的源码套件。专用的构建文件白名单会排除本地产物、对局录像和凭据。

## 启动集群

首次运行时在仓库外生成四个独立的密钥。重启并复用数据卷时保留原文件。数据库镜像只在首次初始化时使用管理员密码并运行 [init.sql](init.sql)。应用节点使用专用的 `egs` 角色连接。仅修改文件无法轮换已有数据库的密码。数据库密码使用十六进制，便于安全写入连接地址。

```sh
unset EGS_SECRET EGS_ADMIN_KEY EGS_DB_PASSWORD EGS_DB_BOOTSTRAP
keys="$HOME/.config/egret/egs-local.env"
if [ ! -f "$keys" ]; then
  (
    set -euC
    umask 077
    mkdir -p "$HOME/.config/egret"
    for key in EGS_SECRET EGS_ADMIN_KEY EGS_DB_PASSWORD EGS_DB_BOOTSTRAP; do
      value="$(openssl rand -hex 32)"
      printf '%s=%s\n' "$key" "$value"
    done > "$keys"
  )
fi
egs_compose() {
  docker compose --env-file "$keys" -f GameServer/deploy/compose.yaml "$@"
}
egs_compose config --quiet &&
  egs_compose build node1 &&
  egs_compose up -d --wait --no-build
egs_compose ps
```

三个节点共用 `node1` 构建的镜像，仅在本机回环地址的 8787、8788 和 8789 端口提供 HTTP 和 WebSocket 服务。PostgreSQL 16.16 不映射宿主机端口。三个节点共用一个数据库，保存房间归属、快照、有序事件、比赛结果和待投递的结算记录。每个房间 ID 对应一场比赛，新一局请使用新的 ID。

## 通过不同节点加入

在私密终端中运行下方命令。它会检查三个节点的构建版本，创建房间，并为每个席位分别输出链接。在不同标签页打开两个玩家链接，由一号玩家开始抢答。第三个链接仅供观战。每个链接的片段中都带有入场凭证，请勿公开完整地址，测试后请关闭相应标签页。

```sh
node --env-file="$keys" --input-type=module <<'JS'
const ports = [8787, 8788, 8789];
const urls = ports.map(port => 'http://127.0.0.1:' + port);
const nodes = await Promise.all(urls.map(async url => {
  const response = await fetch(url + '/healthz');
  if (!response.ok) throw Error('Unhealthy node');
  return response.json();
}));
if (new Set(nodes.map(n => n.buildHash)).size !== 1) throw Error('Mixed builds');
console.table(nodes);
const response = await fetch(urls[0] + '/v1/rooms', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer ' + process.env.EGS_ADMIN_KEY,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ roomId: 'demo-' + crypto.randomUUID() })
});
if (!response.ok) throw Error('Room creation failed ' + response.status);
const { roomId, game, tickets } = await response.json();
const query = new URLSearchParams({ roomId, game });
for (const [i, seat] of ['p1', 'p2', 'spectator'].entries()) {
  console.log(seat, urls[i] + '/?' + query + '#ticket=' + encodeURIComponent(tickets[seat]));
}
JS
```

## 停止与重启

```sh
egs_compose down
```

具名数据卷会保留对局。重新执行启动命令即可恢复集群。每个房间绑定最初的规则版本、游戏、种子和配置。重新打开旧房间前，请先恢复对应的构建版本和设置。

此配置适用于可信宿主机和私有容器网络。拥有 Docker 管理权限的人可以查看环境变量。请勿将密钥文件或完整的 Compose 配置写入日志或提交到版本库。此处的 HTTP、WebSocket、节点间通信和 PostgreSQL 连接均使用明文。跨网络使用时，应由可信网关提供 HTTPS 和 WSS，限制管理接口的访问，并通过经认证的加密隧道保护包括数据库连接在内的内部通信。单一数据库仍然是单点故障来源。

## 在宿主机演练恢复

请使用 Node.js 26.7.0、Rust 1.100.0 和单独的临时 PostgreSQL 数据库。通过私密配置将 `EGS_TEST_DATABASE_URL` 设为该库的 PostgreSQL 连接地址，主机名填写 `127.0.0.1`。保留 Compose 数据库的私网设置。测试会在宿主机的临时端口启动独立进程，并在测试库中保留对局以供核查。

```sh
cargo build --locked --manifest-path GameServer/Cargo.toml --bin egs
cargo test --locked --manifest-path GameServer/Cargo.toml --bin egs cluster::tests -- --ignored
node --test GameServer/tests/cluster.test.mjs
EGS_RECOVERY_SAMPLES=100 node --test --test-name-pattern="measure recovery" GameServer/tests/cluster.test.mjs
```

前两条测试命令覆盖并发争抢房间与结算、进程崩溃、数据库连接中断、配置回滚及两款游戏的回放。最后一条命令独立运行 100 次三进程演练，最多同时运行三组。每次在抢答中随机选定的房间拥有者进程上注入崩溃。计时包含重连、核对原始回执和确认首次新得分。测试以毫秒报告 P95、P99 和最长耗时。任何一次恢复失败或 P95 超过十秒，测试都会失败。另见 [PostgreSQL 主备切换演练](postgres-failover.zh-CN.md)。宿主机宕机需在其他环境验证。

## 故障后核对整局数据

使用上一节构建的程序和临时数据库。确保可从 `PATH` 运行 PostgreSQL 的 `psql` 客户端。通过私密配置提供 `postgresql` 连接地址，主机填写 `127.0.0.1`，并指定端口和数据库名。独立读取工具拒绝查询参数和片段。若修改了 Cargo 输出目录，请把 `EGS_BIN` 设为对应的可执行文件。

~~~sh
cargo test --locked --manifest-path GameServer/Cargo.toml --bin egs combined_room_faults -- --ignored --nocapture
EGS_PG_AUDIT=1 node --test GameServer/tests/cluster.test.mjs
EGS_FAULT_GAMES=10000 cargo test --locked --manifest-path GameServer/Cargo.toml --bin egs combined_room_faults -- --ignored --nocapture
~~~

第一条命令覆盖两种到达顺序和两种故障时机的四种组合。最后一条命令使用种子 42–10041 运行完整的[房间测试](../src/cluster/campaign.rs)。`EGS_FAULT_GAMES` 接受 4 到 10,000 之间的 4 的倍数。每局执行实际的房间命令、TypeScript 规则与 PostgreSQL 事务。测试在进程内控制租约释放和回执交付，并使用以房间 ID 为键的临时消费者核对重复投递。生产使用时仍需为发件箱接入幂等消费者。

第二条命令在三进程测试中启用独立的[只读 SQL 核对](cluster-audit.mjs)。测试逐条比对抢答回执与已提交动作或拒绝记录，并在应答丢失后核对结算。协作运球测试在房主进程退出后读取最后提交的快照，再独立应用后续事件，核对各席位视图与终局状态。EGS 每次提交都保存完整快照，额外的重建由测试读取工具执行。

若要查看单批汇总，通过私密的客户端配置让本机 PostgreSQL 客户端连接同一临时库。将 `CAMPAIGN` 设为 `room campaign` 输出行里的 `campaign-…` 标识符，运行 `psql -X -v campaign="$CAMPAIGN" -f GameServer/deploy/cluster-summary.sql` 获取[只读汇总](cluster-summary.sql)。请核对 `games` 与计划局数。缺少标识符或标识符无效时不能判定通过。

[验收记录](verification.zh-CN.md)分别列出受控房间测试、进程骤停和数据库核对的结果。仅在隔离的测试环境内检查记录，用完后停用临时库。
