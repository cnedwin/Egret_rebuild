# 单机 PostgreSQL 主备切换

[English](postgres-failover.md) | 简体中文 · [部署](README.zh-CN.md) · [进程恢复](verification.zh-CN.md)

[按需运行的演练工具](postgres-failover.mjs)保持同一个 EGS 进程运行，让 PostgreSQL 物理备库接管。两局抢答中，一局已经结算，另一局的 1 号玩家拿到 4 分并抢到最后一题。演练检查切换后原有结算能否保留，以及新主库能否提交下一条决定胜负的指令。

## 复现演练

使用非 root 的 POSIX 账户、Node.js 26.7.0、Rust 1.100.0 和 PostgreSQL 16。将 `pg_config` 所在目录加入 `PATH`，同一套安装还需包含 `initdb`、`postgres`、`pg_basebackup`、`pg_ctl` 和 `psql`。在仓库根目录选择本机 PostgreSQL 的可执行文件目录，按锁文件构建调试版服务端。

```sh
export EGS_PG_BIN="$(pg_config --bindir)"
export CARGO_TARGET_DIR="$PWD/work/cargo-target"
cargo build --locked --manifest-path GameServer/Cargo.toml
EGS_BIN="$CARGO_TARGET_DIR/debug/egs" node GameServer/deploy/postgres-failover.mjs
```

工具在私有临时目录中创建两套数据目录，使用随机回环端口、SCRAM 认证和独立的 EGS 数据库角色。工具忽略已有数据库地址。可设置 `EGS_PG_SKIP_PORT` 排除指定监听端口。请保留退出状态和摘要。正常退出时工具会清除凭据和集群文件。如果无法确认进程已退出，则保留私有目录以供排查。

## 验证步骤

1. 以 `synchronous_standby_names=*` 启动主库，用 `pg_basebackup -R` 创建流复制备库。EGS 设置 `synchronous_commit=on`。核对复制连接已经进入同步状态。
2. 通过四条 WebSocket 连接进行两局游戏。收到最后一条回执后，读取主库已刷盘的 WAL 位置，等待备库回放到该位置。对比两端的房间快照、事件日志、胜者、结算记录和发件箱条数。
3. 请求主库快速关闭。等待旧连接关闭，提升备库并确认它已退出恢复状态。直接从提升后的新主库读取相同记录核对。两间房的原租约都过期后，将本机 TCP 转发目标切换到新主库。
4. 使用原票据重返两间房，核对双方席位视图、对局标识和递增的任期号。重发全部 21 条已接受的指令，逐条比对原始回执。通过 `pg_stat_activity` 核对 EGS 连接，确认重试没有改变持久化记录。
5. 回答赛点题并原样重发最后一条指令。核对新任期下的新事件、原始日志前缀，以及每间房各一条结算记录和发件箱记录。

## 本机结果

服务端与客户端测试辅助代码取自 `6e45726504a0b1f30a701a82cb83495aed39c810`。演练环境为 macOS 27.2.1 arm64、PostgreSQL 16.16、Node.js 26.7.0 和 Rust 1.100.0。其中一次通过验收的演练中，备库已回放至 `0/305CF78`。两间房的任期号均从 1 增至 2，21 条回执逐条一致。

| 房间 | 切换前后序号 | 胜者 | 结算积分 | 发件箱条数 |
| --- | --- | --- | --- | --- |
| 已结算 | 12 → 12 | p1 | 1 | 1 |
| 赛点 | 11 → 12 | p1 | 1 | 1 |

另一次中断检查在两个数据库进程均运行、EGS 正在启动时向演练脚本发送了 `SIGTERM`。脚本如预期以状态码 1 退出。中断后和成功复跑后分别检查进程与目录，均未发现残留的 EGS 服务、PostgreSQL 服务或新增的临时集群目录。

本次在单机上受控提升备库并显式切换转发目标，未测量自动故障检测或跨主机恢复时间。新主库在没有第二台备库的情况下完成最后一次写入。发件箱记录只证明存在待投递事项。外部支付、防止双主和旧主库重新加入仍需独立验证。[进程和网络演练](verification.zh-CN.md)的样本单独统计。
