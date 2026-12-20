# 单机自定义规则进程池

本文说明单机模式。使用 PostgreSQL 与 Fleet 的四席回合桌请按[专用集群部署](../deploy/README.zh-CN.md)操作，区分业务房号和连接房号。

[English](stateless-rules.md)

适合内存受限、规则已经过运维审计的单机服务。房间状态仍由 Rust 持有。每次调用都重新创建 JS 上下文和模块实例，能降低进程数，也会增加每条命令的执行成本。规则需要长期保存模块状态、依赖其他 Node API 或无法确认其可信性时，请沿用每房间私有进程。

## 授权与回退

1. 在受控环境审计当前版本的 `worker.mjs` 和整套规则。只批准同步、确定性的纯函数。所有状态由请求传入并由结果返回。禁止留存玩家数据、后台任务、外部读写和跨房间缓存。还需逐席审查视图，确认对手和观众看不到私有字段。
2. 运行 `egs --project GAME inspect`，记录已审计版本的 `rulesHash`。部署包也可读取已验证的 `manifest.json` 中的 `rulesHash`。它覆盖 `worker.mjs` 及 `rules/` 内排除 `tests/` 的全部 `.ts` 路径与字节，包括未导入的文件。使用原样的 64 位小写十六进制值，勿用单文件摘要、`sourceId` 或 `/healthz` 的 `buildHash`。配置和运行时仍需单独审计。
3. 将批准值独立保存在部署配置中。切勿在启动脚本里自动信任现场目录的最新摘要。按现有要求配置独立的 `EGS_SECRET` 与 `EGS_ADMIN_KEY`。以下 PowerShell 示例的 `APPROVED_RULES_HASH` 仅为运维保存批准值的示例变量。

```powershell
egs --project GAME serve --rule-workers 4 --stateless-rules-sha256 $env:APPROVED_RULES_HASH
```

| 启动条件 | 结果 |
| --- | --- |
| 自定义规则，未传摘要，即使指定了合法的进程数 | 每房间私有进程，`ruleWorkers=0` |
| 自定义规则，完整摘要匹配，当前官方 worker，显式指定 1–64 | 仅独立单机 `serve` 启用，按需创建，最多 N 个子进程 |
| 已传摘要但缺少进程数、数量越界、摘要错配、worker 被修改或版本过旧 | 监听前拒绝启动 |
| 已传摘要并使用 `dev`、`--discover`、`--peer`、设置了 `EGS_DATABASE_URL` | 拒绝启动 |

当前和旧版内置规则原有的自动池策略保持不变。显式授权也必须通过当前官方 worker 校验。当前内置规则通过后仍走原池。模拟与回放保持私有。回退自定义池时，移除摘要参数并重启，可同时指定 `--rule-workers 0`。单机内存房间不跨重启保留，请安排维护窗口。

## 执行约束与观测

- Node.js 26.7.0。仅共享静态源码、执行前生成的编译数据以及进程资源。此模式关闭会留住旧上下文的 V8 编译缓存，使用实验性 VM 模块。上下文用于隔离意外状态，无法抵御恶意代码。进程池不会代替规则检查私有视图内容。
- 支持可擦除类型的 TypeScript、快照内显式以 `.ts` 结尾的相对静态导入，以及 `import { inflateRawSync } from 'node:zlib'`。支持 `inflateRawSync(Buffer.from(data, 'base64')).toString('utf8')`，单次解压输出上限 16 MiB。可选 `maxOutputLength` 可以进一步调低上限。`Buffer.byteLength` 支持 UTF-8 字符串和字节视图。直连的本地子进程可以用 `EGS_MANAGED_CHILD=1` 通过标准输入控制关闭。其他 Node 内置模块、动态导入、完整 Buffer API 和异步规则不在支持范围。使用宿主时钟和种子，禁止 `Date` 和 `Math.random`。
- 保留子进程权限、64 MiB V8 老生代限制和 256 KiB 请求/响应限制。每个许可独占一对子进程管道。执行限时 2 秒，含排队总限时 3 秒。执行中取消、超时、异常、断管或无效 JSON 均丢弃该进程，不自动重放。排队取消不会占用其他调用的管道。
- 普通玩家命令抛异常时，原逻辑返回 `RULES_FAILED`，重复命令得到相同回执，下一次调用可创建新进程。执行超时会中止受影响的房间，其他房间可继续，单机内存状态没有持久恢复保证。
- 查看 `/healthz` 的 `ruleWorkers` 和带管理员认证的 `/v1/admin/capacity` 中的 `rulesBusy`、`rulesQueued`、`ruleCalls`、`ruleFailures`、`ruleLatencyUs`。故障哨兵是成功完成的管道交换，`ruleFailures` 不包含全部规则异常。

## 64 房同机实测

2026-12-20，Windows x64，Core Ultra 9 275HX，Node 26.7.0，Rust Release 构建。连续运行三组，每组先私有后四进程池。相同自制规则、64 个独立房间、每房两名玩家及一名观众，共 192 个真实 WebSocket 连接。每房预热 4 条，再发 64 条，两个座位交替，跨房复用相同命令 ID。每轮等待全部回执和视图，核对房间、对局、累计值和每席私有字段。计时包含本机客户端校验，排除启动、预压缩和内存采样。使用命令驱动的非计时阶段，无定时推进、机器人或数据库。

| 三组中位数 | 每房私有 | 共享 4 进程 |
| --- | ---: | ---: |
| 实测 Node 子进程 | 64 | 4 |
| 预热后私有字节合计（MiB） | 2046.1 | 195.2 |
| 结束时私有字节合计（MiB） | 2131.7 | 230.2 |
| 结束时工作集合计（MiB） | 4695.5 | 399.0 |
| 接受命令数/秒 | 9849.2 | 5590.6 |
| 每组计时命令数 / 交换失败数 | 4096 / 0 | 4096 / 0 |

结束时私有字节减少 **89.2%**，吞吐下降 **43.2%**。三次吞吐分别为私有 9719.6、9849.2、10497.3，池化 5590.6、5508.9、5635.4。内存仅统计本次 EGS 服务及直接 Node 子进程，工作集可能重复计算共享页。采样值不代表峰值。短时合成负载不能推算生产容量或长时间稳定性。

## 复验

在包含 `GameServer/` 的目录运行，使用约定的 Windows 工具链。原有导出测试另需同级 Wing 浏览器资源和仓库许可证。独立行为脚本和压测不需要这些资源。

```powershell
$env:CARGO_TARGET_DIR = Join-Path (Get-Location) 'target'
$env:EGS_BIN = Join-Path $env:CARGO_TARGET_DIR 'release/egs.exe'
cargo test --offline --locked --manifest-path GameServer/Cargo.toml
cargo build --release --offline --locked --manifest-path GameServer/Cargo.toml
node --test GameServer/tests/stateless.test.mjs
1..3 | ForEach-Object { node GameServer/tests/stateless-bench.mjs }
```

行为脚本故意触发一次超时，预期看到 `Room probe-1 suspended: Rule deadline`。64 房对照单独执行，不注入故障。Windows 内存采样依赖 PowerShell 和 CIM。
