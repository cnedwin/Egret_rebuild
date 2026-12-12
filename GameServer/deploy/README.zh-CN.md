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

## 哪些步骤自动执行

`egs build` 生成带文件清单的游戏包。[CI 工作流](https://github.com/cnedwin/Egret_rebuild/blob/main/.github/workflows/game-server.yml)启动临时 Compose 集群，验证三个网关对同一房间与唯一抢答胜者的判断一致，随后删除测试卷。故障恢复另行验证。发行标签不会配置用户服务器、安装反向代理、迁移运行中的数据库或切换玩家流量。下方命令将自带示例部署到所选 Docker 主机。持久化数据卷不得沿用 CI 的删卷步骤。

### 实测示例

2026 年 12 月 13 日，在 Apple M4 Pro、macOS 27.2.1 和 Node.js 26.7.0 下使用 [4b399137](https://github.com/cnedwin/Egret_rebuild/commit/4b3991371ab8d03c5a24c2518b0539ecd7089f43) 的 0.4.1 默认发行构建运行 `node deploy/capacity.mjs`。单个 12 人抢答房间中，网关与规则进程常驻内存（RSS）之和的最大采样值在内存模式为 111.9 MiB，接入 PostgreSQL 时为 108.1 MiB。64 个双人运球房间运行 5 秒时，分别为 442.4 和 435.9 MiB。这是本机短时采样，RSS 可能重复统计共享页，采样也可能错过峰值。数据不含客户端、代理、数据库和大厅。

## 派对游戏的 100 房部署

一个节点就是一个 `egs serve` 进程，一台机器可运行多个节点。[compose.yaml](compose.yaml) 为三个服务逐一指定名称、端口和节点地址，便于从不同网关进入同一房间并验证结果。三个节点只是示例规模，单节点也可独立运行。若同时开放 100 个房间，每房 4–12 人，建议从**一台 8 核、16 GB 内存、100 GB NVMe 的 Linux 服务器**开始压测，同机运行四个 EGS 进程、PostgreSQL 和反向代理。此为选型估算。请按录像、日志、备份和数据库增长量另留空间。

玩家直连房间所属节点时，节点数量下限取 `向上取整(房间数 / 64)` 和 `向上取整(连接数 / 512)` 中的较大值。[房间上限](../src/room.rs)与 [WebSocket 上限](../src/gateway.rs)分别生效。100 个房间共有 400 或 800 名玩家时，至少需要两个节点。满座 1,200 人时，按数量计算至少需要三个节点。建议使用四个节点，满座时每节点分配 25 个房间、300 名玩家，留出余量。观战、重连时新旧连接短时重叠、跨节点转发都会占用连接。每条转发连接同时占用入口网关和房间所属网关的配额，需逐节点计算。同机四个进程仍会一起受到宿主机故障影响。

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
4. 单独规划[示例大厅](../examples/lobby/README.zh-CN.md)的容量。大厅最多保留 128 个房间，记录保留一小时，每名创建者最多 16 个房间。短局反复开房时，即使同时在线不足 100 房，也可能占满记录。实时通知服务每进程有 128 个订阅流名额。全量开放这些功能前，需验证滚动开房、回收、登录和订阅。
5. 上线前使用真实规则、目标人数分布和重连流量持续压测。记录活跃房间、连接数、队列积压、规则进程 CPU 与内存、数据库延迟、回执 P95/P99 和入场失败率。再模拟一个节点停止接新房、数据库变慢，按实测延迟预算设定扩容阈值并预留故障余量。

EGS 0.4.1 使用静态节点配置。当前尚未提供自动发现、按负载分房、自动排空节点、自动增购云主机或内置 `egs scale` 命令。增加节点后，已有房间不会自动重新分配。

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
