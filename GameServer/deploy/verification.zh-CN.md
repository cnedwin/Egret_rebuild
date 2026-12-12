# 本地故障恢复验收

[English](verification.md) | 简体中文 · [部署说明](README.zh-CN.md)

2026-12-12，测试在一台运行 macOS 27.2.1 的 arm64 Mac 上完成。EGS 进程、客户端和健康的 PostgreSQL 16.16 实例均使用本机回环网络。测试使用 Rust 1.100.0 调试构建和 Node.js 26.7.0。租期为四秒，按数据库时钟判断。活跃的房间拥有者每秒尝试续租一次。

## 100 次进程骤停

100 次测试均恢复成功。从发出 `SIGKILL` 到观察到下一次答对并得分，**P95 为 4,196 毫秒**，P99 为 4,219 毫秒，最长 4,239 毫秒，最短 3,106 毫秒。[设计稿](../docs/design.zh-CN.md)中的 P95 目标为十秒。

每次测试启动三个独立的 EGS 进程和一个新抢答房间，最多同时运行三组。测试随机选择一个节点接收首个玩家连接，使其成为房间拥有者。一号玩家通过另一个网关取得抢答权后，测试随机等待 0–999 毫秒，再终止房间拥有者。节点 `a`、`b` 和 `c` 分别被终止 36、36 和 28 次。客户端通过第三个节点重连，每次被拒绝后等待 200 毫秒再试。客户端核对对局 ID、增大的代次、抢答权和原始回执，随后提交新答案。计时包含这些核对和分数更新。

[样本数据](recovery.json)沿用测试报告顺序。每行记录房间拥有者、预设等待毫秒数（`jitter`）和向上取整的恢复耗时毫秒数（`ms`）。按最邻近秩法排序后，分别取第 95、99 和 100 项。

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const rows = JSON.parse(readFileSync('GameServer/deploy/recovery.json', 'utf8'));
assert.equal(rows.length, 100);
const times = rows.map(row => row.ms).sort((a, b) => a - b);
console.log({ p95: times[94], p99: times[98], max: times[99] });
JS
```

计时使用了固定的中间版本程序和测试脚本，当时尚未增加拒绝回执持久化和协作运球回归测试。下列 SHA-256 标识对应当次运行和公开样本。最终候选代码提交前需要单独重跑常规端到端测试。上述耗时仅对应实际计时的版本。

```text
egs              8e6dda1734afffdf8ef992dad11c1140384fb61a67b2e8db55a286bf241fd083
cluster.test.mjs ec61b8d330c62a2bef4703c203d5490fa302e7663248b8889ef391199053e39f
recovery.json    d6fbd78fcbe213d4bd7594ea0849cf4ff21f10c9bcead1f3d1fc38997233855d
```

## PostgreSQL 检查

七项[存储测试](../storage/tests.rs)在真实数据库上全部通过。

| 场景 | 观察结果 |
| --- | --- |
| 并发争抢 | 只有一个节点成功创建房间。新节点恢复已保存状态，上一代次的写入被拒绝。 |
| 并发提交终局 | 模拟回执丢失后重试，只产生一条赛果、一分奖励和一条待发送任务。 |
| 等待期间过期 | 等待行锁时超过租期的写入失败。原进程也必须取得更高代次。 |
| 状态损坏 | 快照遭修改或事件日志出现缺口时，恢复被阻止。 |
| 结算失败 | 赛果插入失败后，序号、快照和事件一并回滚。 |
| 慢事务 | 一条连接被占用 800 毫秒时，另一项操作在 500 毫秒内完成。 |
| 连接中断 | 节点重新连接。另一组循环通过 SQL 强制租约过期 100 次，核对事件顺序并拒绝过期写入。 |

SQL 过期循环与 100 次真实进程骤停独立计数。早期测试有五项通过，两项连接测试失败。共用一条连接会延误独立操作，复用失效连接也会导致下一次请求收到连接已关闭的错误。改进后每个节点最多使用四条连接，操作失败时丢弃对应连接。

## 进程测试与修复

首轮四项[进程测试](../tests/cluster.test.mjs)在后续调试构建上通过，该构建的 SHA-256 为 `b4a950b4110f16212195a5403ad058c68551477b327895121a5eb871709da156`。加入双版本灰度测试后，五项均在 SHA-256 为 `e040eff0c3f43c9975fbb713b8f01f9aef1462b4dbd174065af9d602936630cf` 的构建上通过。

- **抢答。** 网关退出后房间代次保持不变。房间拥有者退出后，接管节点保留了抢答权和原始回执。早期版本重试被拒绝的抢答时会返回 `STALE_EPOCH`。单独保存拒绝回执后，重试返回原始的 `BUZZ_TAKEN`，代次和序号也完全一致。复用原命令 ID 并改变内容会得到 `COMMAND_CONFLICT`。
- **数据库连接。** 仅切断房间拥有者的 TCP 中继后，服务端没有确认操作成功。另一进程从已提交的序号恢复。旧节点联网后可将请求转发至新节点。初版测试错误地从错误帧读取序号，现已改为在断链前保存最后的视图。
- **回滚。** 更改种子后，打开旧房间和导出回放均被拒绝。恢复初始配置后可以重新进入同一对局。早期运行缺少导出命令，该命令完成后，两款游戏均通过了从导出到终局的回放核验。
- **双版本灰度。** 用 `egs new` 和 `egs build` 生成两个临时包，规则哈希相同，`game.json` 中的目标分分别为 5 和 3。两个节点通过 `--project` 分别加载。旧节点退出且租约到期后，灰度节点拒绝接管或导出旧房间。测试将新房间切回原版，目标恢复为 5 分，已有灰度房间仍为 3 分。最初的房间从 1 分恢复。重发原答题请求得到相同回执，随后答题得分至 2 分。导出核对了原始规则哈希与完整配置。演练由测试显式选择接入节点。
- **协作运球。** 在 20 Hz 模拟中，终止前的检查点和恢复首帧都是第 8 步，球位于 (228, 500)。两名玩家和观众均在第 48 步看到胜利，球位于 (868, 500)。模拟步数和横向进度均未回退。

## 复现

请在仓库根目录运行，提前通过私密配置将 `EGS_TEST_DATABASE_URL` 设为 `127.0.0.1` 上可丢弃的 PostgreSQL 测试库连接地址。最后一条命令会生成一批新的随机样本。

```sh
cargo build --locked --manifest-path GameServer/Cargo.toml --bin egs
cargo test --locked --manifest-path GameServer/Cargo.toml --bin egs cluster::tests -- --ignored
node --test GameServer/tests/cluster.test.mjs
EGS_RECOVERY_SAMPLES=100 node --test --test-name-pattern="measure recovery" GameServer/tests/cluster.test.mjs
```

Docker Compose 5.8.1 成功解析[配置](compose.yaml)，逐一缺少四项密钥时均拒绝启动配置。独立的新 PostgreSQL 实例通过了[初始化](init.sql)和低权限应用账号验证。Dockerfile 的编译输入子集在 macOS 上成功生成了发布模式程序。三个使用镜像运行文件子集的本机服务进程通过了[网关冒烟测试](../tests/compose.mjs)。本机没有 Docker Engine。容器启动和远程 CI 需分别核验。上述测试限于单机和健康数据库，尚未测量 PostgreSQL 主库切换、宿主机宕机和跨区域延迟。
