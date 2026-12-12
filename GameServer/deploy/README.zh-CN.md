# 在本地运行三个白鹭游戏服务器节点

[English](README.md) | 简体中文 · [白鹭游戏服务器](../README.zh-CN.md) · [故障恢复验收](verification.zh-CN.md)

需要启用 BuildKit 的 Docker Engine、Docker Compose v2 或更高版本、OpenSSL 和 Node.js 26.7.0。在仓库根目录执行以下命令。首次构建需要访问 Docker Hub 和 crates.io。Dockerfile 用 Rust 1.100.0 按锁文件编译服务端，将程序、Node.js 26.7.0、TypeScript 规则、示例客户端、白鹭 2D 和许可声明打入镜像。专用的构建文件白名单会排除本地产物、对局录像和凭据。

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

前两条测试命令覆盖并发争抢房间与结算、进程崩溃、数据库连接中断、配置回滚及两款游戏的回放。最后一条命令独立运行 100 次三进程演练，最多同时运行三组。每次在抢答中随机选定的房间拥有者进程上注入崩溃。计时包含重连、核对原始回执和确认首次新得分。测试以毫秒报告 P95、P99 和最长耗时。任何一次恢复失败或 P95 超过十秒，测试都会失败。数据库主库切换与宿主机宕机需另行演练。
