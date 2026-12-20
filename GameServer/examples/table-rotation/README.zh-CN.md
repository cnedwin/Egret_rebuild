# 连续开局示例

[English](README.md) | 简体中文

同一张桌、同一个 `roomId`，用原版 [Quest](../../docs/quest.zh-CN.md) 连打三局。房主占 p1，批准 member 保留 p2 的第 1 至 3 局。只有第 2 局由 guest 临时替补。第 3 局自动归还，无需再次审批。

## 运行

在仓库根目录用 Node.js 26.7.0。无需安装 npm 包。先运行离线策略测试，测试只注入管理接口的应答，覆盖权限、区间冲突、换场、断线和迟到响应。

```powershell
node --test --test-skip-pattern='three generations share' GameServer/tests/table-rotation.test.mjs
```

联调需要已接入四条 matches 路由的 EGS。已有可执行文件时直接设置 `EGS_BIN`，否则可按下例离线构建。未设变量时从 PATH 查找 `egs`。

```powershell
cargo build --offline --locked --manifest-path GameServer/Cargo.toml --bin egs --target-dir target
$env:EGS_BIN = (Resolve-Path ./target/debug/egs.exe).Path
node GameServer/examples/table-rotation/demo.mjs
```

默认使用本目录上两级的 `GameServer`。如果只有子目录副本，设置 `$env:EGS_PROJECT` 指向完整源码树中的 `GameServer` 绝对路径，其同级需有 `Wing/vendor/egret2d/egret2d.mjs`。进程只读这些项目资源。示例用独立随机密钥启动本机内存节点，绑定回环地址的临时端口，退出时只关闭该子进程。

成功时逐局输出三行 JSON，包含 p2 人选、胜席、序号、命令预算和耗时。任何断言失败都以非零状态退出。第 1 局检查短时断线重连，再让 p2 离线至 EGS 接管并完成一次行动，随后由原玩家恢复。后两局在发新授权前分别验证旧代次签发请求、旧 grant 兑换和未使用的旧 ticket 入场均被拒绝。

Windows 单机发布构建的一次回环实测中，首局含断线与托管等待，用时 4054 毫秒。第 2、3 局分别用时 62、93 毫秒。这是整局示例耗时，不能当作换场延迟。运行完整测试时设置 `EGS_BIN` 并去掉上面的跳过参数。

## 接入业务服务

- [table.mjs](table.mjs) 为每桌保留一个服务端实例，支持 2 至 16 席。由已认证会话确定操作者，禁止从请求体直接信任玩家或房主身份。示例中的用户名是本地测试身份。
- `request(player, {seat, first, last, substitute})` 生成不可修改的申请，`approve(owner, id)` 批准。重复申请返回同一项，房主可用 `dismiss(owner, id)` 拒绝，申请者可用 `dismiss(player, id)` 撤回。局号从 1 起，两端都计入。普通保留在同一席位或同一玩家的时间范围内不能重叠。替补只允许覆盖已有保留的一局，每席每局最多一人。
- `open(owner, number)` 要求满员，发出请求前冻结名单并作废未批申请。响应不明时按相同局号重试，沿用原 `requestId`。本例只在场间审批，签发后即使无人入场也不能改人。
- `grant(player, match)` 从冻结名单查席位。只有对应玩家可收到该席授权。[quest.mjs](quest.mjs) 用官方 JS 客户端，每次连接通过 `POST /v1/session` 换新票，核对 `snapshot.matchId === generation`。本机测试通过回环地址适配传输，部署时使用 HTTPS 和 WSS。
- `control` 只显示连接情况和权威视图中的 `bots`。原版 EGS 在游戏中离线超过约 1 秒后接管。宽限期结束不会触发换人。客户端不发送系统托管指令。
- [demo.mjs](demo.mjs) 在收到终局视图后检查 `status` 的序号与命令预算，再 `close(owner, match, 'settled', status.seq)`。主动解散可用 `dissolved`。关闭结果不明时保持冻结，只能按原原因重试或由服务端核实。

保存 `open` 返回的本地 `match` 对象并原样传给回调。它同时标识本地局号和服务端代次。结案遇到明确的序号冲突时，可重新获取 `status(match)`，核实战果及序号后再提交。超时则只能按原原因和原序号重试。

## 从 0.7.0 升级

1. 让旧对局留在原节点直至结束。为连续开局分配新房间 ID，使用单节点内存布局。两席 Quest 要同时指定 `--players 2 --min-players 2`。
2. 仅受信服务端持有管理密钥，以 Bearer 方式向 `/v1/admin/matches/` 下的接口发送 JSON POST。首次 `open` 传 `roomId, requestId, room`，后续另传上次确认关闭的 `previousGeneration`。`grant`、`status`、`close` 均传 `roomId, generation`，签发另传 `seat`，关闭另传 `reason`。
3. 每局重建客户端房间并重新授权，丢弃旧重连状态。原会话协议和旧接口保持不变。首次 `open` 返回 404 或 405 时检查二进制是否已接入新路由，脚本不会回退到旧授权流程。
4. 示例假定单进程串行管理每桌，重启会丢失内存状态。若要恢复服务，需持久化审批、请求 ID、代次和关闭结果并与 EGS 核对。无法核实时使用新房间 ID。示例未实现登录、持久化或跨节点迁移。
