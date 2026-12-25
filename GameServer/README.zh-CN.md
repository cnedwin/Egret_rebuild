# Egret Game Server（EGS）

[English](README.md) | 简体中文

**[EGS 0.8.2](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.2)** · [安装 CLI 和客户端](release/README.zh-CN.md)

同一桌号可连续开局，旧场次授权失效，服务端裁判无需占用玩家席位。节点池可跨主机分配新房间，运维控制台可查看集群余量，客户端可通过预设的备用入口重连。 [房间代次](docs/table-generations.zh-CN.md) · [部署与恢复](deploy/README.zh-CN.md) · [容量验收](docs/density.zh-CN.md)

EGS 0.8.2 的两个客户端包都固定依赖 `@egret/engine@7.4.0`。新工程使用同版 2D 模块，原生移动端配套 RSDK 1.2.1。使用引擎 7.3.2 的工程请保留 [EGS 0.8.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/egs-v0.8.1) 客户端和 RSDK 1.2.0。用同一版引擎创建场景并接入 `joinGameRoom`，避免两份 `Scope` 类型不兼容。引擎 7.5.0 的工程需要在 `package.json` 里[加一段设置](release/README.zh-CN.md#安装-082)。升级时将可编辑工程重新构建到新目录，让已有房间在原服务上结束。

试试八人棋盘游戏[《星桥》](docs/agent-workflow.zh-CN.md)。玩家轮流在 4×4 的棋盘上落子，服务端负责计分，只有当前玩家能看到合法落点。单人试玩时 Wing 可代持空席，加上 `--no-hold` 则能验证缺员时能否开局。

可以离线或借助创作模型[设计分支玩法](docs/quest.zh-CN.md)，再用 Wing 联调 2–16 个席位。使用 Rust 服务端、可编辑的 TypeScript 玩法规则和白鹭 2D 客户端，运行人数可调的抢答、双人协作运球或回合制《萤火接力》。单机可以离线运行。[三节点示例](deploy/README.zh-CN.md)使用 PostgreSQL 管理房间归属、恢复和结算。

**升级前先读[存储迁移与容量说明](docs/stability.zh-CN.md)。** 0.4 节点接管后会转换 0.3 房间的回执格式，旧版无法再接管已转换的房间。

[源码套件与升级](release/README.zh-CN.md) · [Agent 工作流、白鹭 7 与 RSDK](docs/agent-workflow.zh-CN.md) · [Wing 与客户端 API](wing/README.zh-CN.md) · [模型与 WASM](docs/compute-and-models.zh-CN.md) · [多人房间](docs/multiplayer.zh-CN.md) · [玩家服务](docs/player-services.zh-CN.md) · [依赖清单](docs/dependencies.zh-CN.md) · [实测记录](deploy/verification.zh-CN.md) · [里程碑](MILESTONES.zh-CN.md) · [v1.0 方案](docs/design.zh-CN.md)

用 `egs world` 启动[多人地图](docs/world.zh-CN.md)。每款游戏可自行设置地图尺寸、玩家视野和聊天频道，可独立部署聊天与战场进程，配置断线托管，并按需启用 PostgreSQL 恢复。规划部署前请阅读[负载和故障测试](docs/world-evaluation.zh-CN.md)。

## 试玩第一局

准备 Node.js 26.7.0、Rust 1.100.0、Cargo 和本机链接器。从仓库根目录执行下列 POSIX shell 命令。首次编译需要下载[锁定版本的依赖](Cargo.lock)。仓库已有[白鹭 2D 模块](../Wing/vendor/egret2d/README.zh-CN.md)，命令行试玩无需另装 Wing 或 npm 包。

~~~sh
unset EGS_SECRET EGS_ADMIN_KEY EGS_DATABASE_URL EGS_BOT_URL EGS_AUTHOR_URL
cargo build --locked --manifest-path GameServer/Cargo.toml
export EGS_BIN="$PWD/work/cargo-target/debug/egs"
lab="$(mktemp -d)"
"$EGS_BIN" new "$lab/quiz" --template buzzer
"$EGS_BIN" --project "$lab/quiz" dev --port 0 --record-dir "$lab/replays"
~~~

把输出中 `links` 里的三个地址分别放进独立标签页。等两名玩家都连上后，由 `p1` 开局。先抢答，再选加法结果。两个机器人补齐空位，观众可以看比分，先到五分者获胜。点击连接按钮可以断线再加入。请妥善保管完整地址，链接片段授予一个席位一小时的入场权限，页面加载后会从地址栏移除。刷新时重新使用原邀请链接。试玩结束关闭标签页，按 Ctrl+C 停服。

运行 `"$EGS_BIN" dev --game dribble --port 0` 体验协作运球。在任一玩家视角按住向右键或触摸方向键。服务器每 50 毫秒合并两个方向。玩家离线超过一秒后由机器人接手，回来后恢复控制权。

每个可编辑副本都为 Codex 和 Claude Code 附带同一份简明工程指南。在副本目录运行 `egs inspect`，即可读取可用动作、参数、白鹭客户端 API 和测试命令。默认构建关闭模型联网功能，需要时可[启用模型 HTTP](docs/compute-and-models.zh-CN.md)。

## 修改、复现和导出

~~~sh
"$EGS_BIN" --project "$lab/quiz" test --seed 42 --record "$lab/quiz.egs"
"$EGS_BIN" --project "$lab/quiz" replay "$lab/quiz.egs"
node --test "$lab/quiz/rules/tests/rules.test.mjs"
"$EGS_BIN" --project "$lab/quiz" build --output "$lab/package"
"$EGS_BIN" --project "$lab/package" dev --port 0
~~~

在副本中修改 `game.json` 和[玩法规则](rules/index.ts)。例如，先在录制的对局中故意答错一次，再把 `lockOnWrong` 改为 `true`，对该局执行 `replay <对局记录文件> --compare`。比较模式保留原随机种子和时间，改用当前规则和参数，在首个席位视图、领域事件发生变化或输入被拒时停止。普通回放要求原规则包，核对完整状态与各席位哈希，不发起实时推理或发奖。记录含私有输入，须放在公开目录之外。回放可以验证已有记录前缀，不能证明文件来源或完整性。

构建只写入新目录。八个指定的浏览器文件复制到 `public/`，规则和配置留在外层，文件哈希写入 `manifest.json`，加载时由宿主校验。将版本包和摘要分开保存，供回退使用。分发前审查全部公开源码改动。文件白名单无法阻止作者把私有内容写入公开脚本。只运行可信玩法，受限 Node 进程和输入限制不能用来隔离恶意代码。

## 接入游戏服务

使用数字席位的内存房间可以[用同一房号连续开局](docs/table-generations.zh-CN.md)，查询回执余量，结案后直接释放资源，无需等待重连窗口过期。[回合制测量说明](docs/density.zh-CN.md)列出了房间、规则进程和业务确认开销。

[游戏大厅](examples/lobby/README.zh-CN.md)是独立的 Rust 示例，将已有玩家身份映射到会话，提供房间码、多人排队、单席授权与赛果查询。可选的[云存档客户端](examples/lobby/README.zh-CN.md#云存档)通过版本校验跨设备恢复个人进度。使用主凭据登录后可以[绑定新设备或撤销绑定](examples/lobby/README.zh-CN.md#绑定新设备)。[玩家服务](docs/player-services.zh-CN.md)支持可信后端签发一次性登录码、整队匹配、好友、公会、聊天、通知、排行榜和锦标赛。PostgreSQL 持久化存档、设备登记、社交数据和赛季记录，可按需接入[共享大厅、GitHub 登录与实时社交](docs/live-lobby.zh-CN.md)。[可选 TypeScript 示例](extensions/README.zh-CN.md)提供文字主持、一名主持与七名玩家的主桌、独立观众投票和模拟专用服。这些适配器不增加默认运行时依赖。

[服务端裁判示例](docs/referee.zh-CN.md)演示保留四个玩家席位，同时处理意图并发布逐席私有视图。

运行[连续开局示例](examples/table-rotation/README.zh-CN.md)，验证保留席、房主审批、临时替补、断线托管和下一局归还。

## 运行与恢复

使用[运维控制台](deploy/README.zh-CN.md#运维控制台)查看本机进程、调整规模、设置 Linux 开房保护和可选邮件告警。

自定义规则经审计后可以[对照独占进程与可选的无状态进程池](docs/stateless-rules.zh-CN.md)，再决定进程数。

- `dev` 只监听回环地址，签发固定邀请。授权与换票接口需要 `serve` 或 `fleet` 模式。未设置 `EGS_DATABASE_URL` 时，回执和状态保存在内存里。本地记录可供回放，重启该模式会开启新局。
- `serve` 要求 `EGS_SECRET` 和 `EGS_ADMIN_KEY` 各至少 32 字节且互不相同。随机生成密钥并放在项目外。业务登录后，受信业务后端调用 `POST /v1/grants` 授权一个席位。每次尝试建立 WSS 连接时，客户端先通过 HTTPS 调用 `POST /v1/session`，用该授权换取新票据。独立管理接口 `POST /v1/rooms` 一次返回玩家和观众的全部邀请，完整响应应保密。参见[会话协议](wing/README.zh-CN.md)和[白鹭与 RSDK 示例](docs/agent-workflow.zh-CN.md)。
- 使用 PostgreSQL 和节点私网[跨主机分配房间](deploy/README.zh-CN.md#跨主机分配房间)，已有对局保留原归属。此选项需要从源码构建。
- `egs fleet --nodes 1 --max-nodes 4 --auto` 启动本机路由和游戏进程。在可信终端上用 `egs capacity --json` 查看余量，用 `egs scale --nodes 2` 调整节点数。密钥、数据库条件和限制见[本机节点池](deploy/README.zh-CN.md#本机节点池)。
- 默认由首位获准加入的客户端创建房间，每局使用唯一房间 ID。使用托管对局时，同一业务桌号可复用，每次开局都要使用新代次。`GET /healthz` 返回进程和游戏身份，不检查数据库连通性。此处 `buildHash` 标识游戏、配置、种子和规则，清单中的 `buildHash` 覆盖全部列出的包文件。发布时分别核对两者。
- 使用 PostgreSQL 时，每次变更在同一事务中提交快照、事件、适用的回执和结算。接管时恢复已记录的普通命令回执。普通命令的成功回执每局最多 4,096 条，运球为 65,536 条。每名玩家最多记录 1,024 条拒绝回执，达到上限后该席位无法发送新的普通命令。运球请优先使用 `room.setDirection(x, y)`，它只保留本连接最近 32 个方向回执。每个房间为每个可玩席位预留一个连接，玩家与观众合计最多 64 个连接。单节点最多 64 个房间、512 条连接，转发连接也占名额。
- 先把新房间 ID 路由到新版，旧房间保持原版本可用。回退时把新 ID 切回旧版，两套服务都保留至各自对局结束。使用原随机种子、游戏和规则执行 `export-replay --room-id <id> --output <file>`。接入网络前先阅读[部署指南](deploy/README.zh-CN.md)。本地示例在受信任网络中使用明文连接和单一数据库。
- [CI 工作流](../.github/workflows/game-server.yml)列出可复现的构建与测试命令。故障注入只使用可丢弃的本地回环数据库。[贡献流程](../CONTRIBUTING.zh-CN.md)遵循[项目许可](../LICENSE)。遇到敏感问题可通过[维护者讨论区](https://github.com/cnedwin/Egret_rebuild/discussions)请求私下联系，请勿公开发布问题细节、凭据或私有数据。

EGS 0.8.2 覆盖四种游戏和可选玩家服务。外部开发者独立上手、生产加固、数据库跨主机自动切换、生成玩法的独立人工评审和二进制分发审查仍待 1.0 发布前完成。
