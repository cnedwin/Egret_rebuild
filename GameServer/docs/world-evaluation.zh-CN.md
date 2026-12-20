# 多人地图工程评估

[English](world-evaluation.md) | 简体中文 · [配置与接入](world.zh-CN.md)

预览目标是每个逻辑服最多 100 名玩家。骑手跨区域追击和聊天突发时的移动分别测试。地图内战斗和移动共用一个权威模拟。独立聊天进程有自己的连接、凭据、准入和队列。可用 PostgreSQL 在地图与独立战场进程间交接角色。

## 设计依据

| 参考资料 | EGS 的取舍与验证 |
| --- | --- |
| [Nakama](https://heroiclabs.com/docs/nakama/concepts/multiplayer/authoritative/) · [源码](https://github.com/heroiclabs/nakama/blob/master/server/match_handler.go) · [聊天](https://heroiclabs.com/docs/nakama/concepts/chat/) | 每场模拟只有一个权威状态，队列有上限。根据服务端授权确定接收者。拒绝未启用的频道，慢连接被断开时其他玩家的战斗事件仍能送达。 |
| [Colyseus](https://docs.colyseus.io/room/reconnection) · [源码](https://github.com/colyseus/colyseus/blob/master/packages/core/src/serializer/SchemaSerializer.ts) · [增量同步](https://docs.colyseus.io/state) | 限时保留席位。位置变化与上次已发送的状态比较。重连必须拿到新快照，验证漏掉中间帧后再进入视野。 |
| [Mirror](https://mirror-networking.gitbook.io/docs/manual/interest-management/spatial-hashing) · [源码](https://github.com/MirrorNetworking/Mirror/blob/master/Assets/Mirror/Components/InterestManagement/SpatialHashing/SpatialHashingInterestManagement.cs) · [Unreal Replication Graph](https://dev.epicgames.com/documentation/en-us/unreal-engine/replication-graph-in-unreal-engine) · [KBEngine Nex](https://www.kbelab.com/tutorial/manual/engine-feature.html) | 只为有人占用的格子建立索引，共享候选名单，再按距离过滤角色和攻击目标。验证同一个格子里两位观察者看到不同的交战结果。所有人挤在一起时单独压测。 |
| [Photon Fusion](https://doc.photonengine.com/fusion/v2/manual/advanced/lag-compensation) · [兴趣管理](https://doc.photonengine.com/fusion/v2/manual/advanced/interest-management) | 区分可见范围和命中判定。当前按服务器时刻结算，历史碰撞回溯需要先验证网络时延和公平性。 |
| [Agones](https://agones.dev/site/docs/reference/gameserverallocation/) | 两人可能同时看到最后一个空位。准入时串行裁决，实测两人争第 100 席只能有一人成功。跨机器调度和租约恢复待做。 |
| [Bannerlord Online](https://bannerlord-online.com/forum/threads/siege-mode-test.10187/) | 公开攻城规则提示需要分开计算玩家、随从与增援负载。这些规则无法证明对方采用的服务端架构和性能。 |
| [JetStream 消费者实现](https://github.com/nats-io/nats-server/blob/main/server/consumer.go) · [事务发件箱](https://microservices.io/patterns/data/transactional-outbox.html) · [Nakama 存储写入](https://heroiclabs.com/docs/nakama/concepts/storage/collections/) | 限制待确认工作量，业务事实与投递记录同事务提交。确认丢失后消费者必须按业务键去重。预览无需安装外部消息中间件。 |

上述资料用于设计对照，服务端独立实现。以下数字只代表 EGS 本次测量。

## 消息与恢复边界

| 数据 | 处理策略 | 恢复方式 |
| --- | --- | --- |
| 位置 | 逻辑服只保留最新待发快照，每条连接保留上次发送的视图 | 允许跳过过时状态，保留移除和重新进入的语义，不重放断线前的持续输入 |
| 聊天、战斗 | 分离部署时各自运行。每条连接最多排队 256 条事件，每批最多一起写出 32 条，保留单条消息顺序 | 溢出断开，重连恢复状态。聊天和瞬时命中提示没有离线日志 |
| 附近玩家位置 | 一条私有读取连接，同时最多一个请求，样本 400 毫秒失效 | 过期拒绝附近发言，其他频道继续 |
| 原有房间结算 | [数据库结构](../storage/schema.sql)与[事务实现](../src/cluster.rs)按需一起提交快照、事件、回执、战果和待发消息 | 通过房间与指令去重。目前每房间一笔奖励 |
| 持久地图与独立战场 | 数据库任期隔离写入，交接时保留原席位，接收端提交后才允许玩家进入 | 返回事务保存战果、胜场和待投递消息。领取超时重新投递，下游按业务键去重。 |

单会话设计参考了 [PostgreSQL 锁模型](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS)。地图内交战跟随移动时钟。独立战斗服接管整场战斗，由游戏后端发起交接、接管、结束和返回。HTTP 请求方断开后，已入队的任务继续执行。队列满 32 项后拒绝新增请求。慢存盘会合并错过的周期。等待数据库时不持有模拟锁。具体游戏的道具和部队模拟由业务层实现。

## 本机实测

Windows x64 回环，Node 26.7.0，Rust GNU 开发构建，优化级别 1，关闭调试信息。每种传输方式同时启动两服，每服 100 条实际 WebSocket 连接。每服分四组，每组 25 人，移动约 30.7 秒。区域观察者看到 25 人，全图观察者看到 100 人。目标每秒同步 10 次。字节数仅计消息内容，不含协议头、TLS 和 TCP。间隔为 1 号玩家收到增量的时间差，含本地调度和测试程序的耗时，不能用于推断网络往返或游戏渲染耗时。

| 模式 | 增量条数 | 有效载荷字节 | 到达间隔 p95 | 模拟步 p95 |
| --- | ---: | ---: | ---: | ---: |
| 区域 JSON | 30,700 | 18,927,250 | 112.16 ms | 122 µs |
| 区域紧凑编码 | 30,600 | 6,640,200 | 113.02 ms | 115 µs |
| 全图 JSON | 30,700 | 68,771,150 | 110.93 ms | 102 µs |
| 全图紧凑编码 | 30,700 | 25,081,900 | 112.19 ms | 101 µs |

将紧凑编码的同一批更新逐条还原成 JSON，分别需要 18,850,650 和 68,705,050 字节，对应节省 64.8% 和 63.5%。此次确认了传输量下降，未测到延迟收益。模拟步计时包含等待地图锁、推进和共享索引构建，不含计时器调度迟到、逐连接编码和网络收发。

- 分离进程，100 条移动连接加 100 条聊天连接。每轮 100 人同时发送 512 字节正文，八轮共核对 80,000 次唯一投递。无聊天和突发聊天时的移动到达间隔 p95 为 110.89 和 111.12 毫秒，各 48 个样本。201 个模拟步未测到超过 50 毫秒的执行耗时。两个进程仍共享同一台机器。
- 100 人聚集，50 对玩家同时交手四轮，每名玩家看到 400 次接触。所有连接合计 400 个战斗事件包，含增量在内约 3.60 秒传输 5,001,000 字节，随后全部成功复活。开发初期未合并事件时为 15,097,300 字节。编码和概览设置也有变化，不能把差额全部归于批量发送。
- Edge 159 两个无头页面跨格追击、聊天、交战，重连后生命值为 75。独立回环 WSS 验证覆盖测试证书、TLS 1.3 和二进制位移。故障注入包括出招中终止聊天进程和断开位置源。重连覆盖取票超时、永久拒绝、临时格挡和交还控制。
- PostgreSQL 16.16 上通过三项既有房间回归，覆盖网关和房间节点故障、数据库分区及未提交的战果。新地图的持久化另行测试。声网覆盖本地测试令牌权限、适配器生命周期、Web SDK 4.24.10 离线画布视频轨，未进入真实付费频道。

### 恢复与部署验证

- Windows 同机 PostgreSQL 16.16。一项内存用例覆盖断线决策和玩家接管。六项数据库测试覆盖带待命中攻击的跨进程重启、数据库代理半断、代理连续三次将存盘请求各延迟 1.1 秒、百人入场和多人结算、投递确认丢失、取消与接管竞争。第二个写入者被拒绝，半断开的旧服先退出，接任者才接受连接。旧确认凭据不能消费新投递。测试显式断言这些预期的进程异常退出。
- 百人样本中，全员到场前不能推进战斗。断线格挡到期后完成战斗，战果逐一核对 99 名生还者编号，抽查 99 号玩家记一胜。回城与结算单次回环耗时 12.46 毫秒。战场模拟步 p95 为 121 微秒，共 96 步。这是一次短时正确性验证，不能作为延迟承诺。
- Fold7 Chrome 159 通过 USB 转发连接 Windows EGS，客户端每秒探测，上下行各注入 120 毫秒延迟。保留半开旧连接时，手机持续重试直至旧席位释放。从首次重试到收到可用快照耗时 19.53 秒，从故障注入算起含探测共 22.10 秒。远端角色剩余 75 点生命，保持左侧格挡，后续状态继续更新。较早的主动断开、静默丢弃两轮分别恢复到 75、50 点生命。故障由代理注入，未测运营商切网和多台独立服务器。

已开通声网项目后，可选双浏览器页面在线测试使用合成音频、画布视频并通过 [SDK 统计](https://api-ref.agora.io/en/video-sdk/web/4.x/interfaces/remotevideotrackstats.html)验证远端收流。此测试可能计费。配置下文的 SDK 路径，在后端环境设置 `EGS_AGORA_APP_ID` 和 `EGS_AGORA_CERTIFICATE`，确认开启连麦鉴权后设置 `EGS_AGORA_COHOST=1` 和 `EGS_REAL_RTC=1`，运行 `node --test GameServer/tests/world-rtc.mjs`。本次缺少凭据，两个在线用例均跳过。真人听感、摄像头和麦克风授权需另验。

## 复跑

按[接入说明](world.zh-CN.md)编译，在仓库根目录执行。将 `EGS_TEST_DATABASE_URL` 指向一次性本地 PostgreSQL 测试库。浏览器测试使用 Wing 的 Playwright 依赖，`EGS_BROWSER` 指向 Edge。可选的 `EGS_AGORA_BUILDER` 指向 agora-token 2.0.7 的 AccessToken2.js，`EGS_AGORA_WEB` 指向 AgoraRTC_N-production.js。仅在独立测试进程中用 `EGS_TEST_TLS_KEY` 和 `NODE_EXTRA_CA_CERTS` 指定临时私钥和对 127.0.0.1 有效的自签名证书。缺少对应条件时相关用例不会执行。

~~~sh
cargo fmt --manifest-path GameServer/Cargo.toml --check
cargo clippy --manifest-path GameServer/Cargo.toml --locked --all-targets -- -D warnings
cargo test --manifest-path GameServer/Cargo.toml --locked --bin egs
node --test GameServer/tests/world*.test.mjs GameServer/tests/network.test.mjs GameServer/tests/session.test.mjs GameServer/tests/extensions.test.mjs
EGS_WORLD_LOAD_SECONDS=30 node --test GameServer/tests/world.test.mjs
EGS_WORLD_LOAD_SECONDS=30 node --test GameServer/tests/world-split.test.mjs
EGS_WORLD_LOAD_SECONDS=30 EGS_WORLD_JSON_ONLY=1 node --test --test-name-pattern 'separate world owners' GameServer/tests/world.test.mjs
node --test --test-name-pattern 'gateway crash|database partition' GameServer/tests/cluster.test.mjs
node --test GameServer/tests/world-browser.mjs
~~~

上线前需用发行构建做分机对照，覆盖移动网络往返、丢包、慢接收端、进程重启、长时密集战和实际 TLS 网关。记录客户端解码、输入到反馈的延迟、模拟超期、队列深度和分机 CPU、内存。与其他框架对比前要用同样的输入轨迹复测。真实音视频和权限撤销需使用已开通的项目验收。
