# 白鹭游戏服务器的权威对局

[English](nakama.md) | 简体中文 · [项目首页](../README.zh-CN.md)

本次对照 Heroic Labs 的 [Nakama v3.42.0](https://github.com/heroiclabs/nakama/releases/tag/v3.42.0)，固定提交为 `69e3120d760e30f418a51f96a748bfdc7d8a794e`，许可为 [Apache-2.0](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/LICENSE)。[权威多人游戏指南](https://heroiclabs.com/docs/nakama/concepts/multiplayer/authoritative/)介绍了服务端如何运行玩法和决定消息接收者。下表把代码机制、白鹭的接口选择和独立测试逐项对应。EGS 的 Rust、TypeScript 和 JavaScript 代码在 AI 协助下独立编写。Nakama 仅作为研究参考，交付物不包含其 Go 源码、生成协议、SDK、素材或服务端二进制文件。

## 从一次抢答到持久化赛果

| 问题 | 核对过的机制 | EGS 的选择与测试 |
| --- | --- | --- |
| 谁可以操作？ | [入场与消息路由](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/match_registry.go#L707-L790)将身份传入房间，[在线成员表](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/match_presence.go#L138-L229)区分具体会话。 | [网关](../src/gateway.rs)校验有时效的房间席位票。同一玩家席位的新连接替换旧连接，旧连接迟到的关闭消息只能移除自己。[接入测试](../tests/serve.test.mjs)覆盖伪造席位和跨房间使用票据。 |
| 谁先获得答题权？ | [房间处理器](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/match_handler.go#L267-L370)通过队列接收任务，驱动循环。 | 每个[房间任务](../src/room.rs)依次处理输入、控制权变更和时钟，收件队列限 128 项。协作运球每 50 毫秒合并方向，抢答每 100 毫秒检查截止时间和机器人动作。[规则测试](../rules/tests/rules.test.mjs)覆盖截止瞬间、同时输入和真人接管。 |
| 客户端能看到什么？ | JavaScript 运行时提供[可信对局输入](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/runtime_javascript_match_core.go#L421)并校验[广播目标](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/runtime_javascript_match_core.go#L617)。 | [GameRules](../rules/GameRules.ts) 分开定义 `step` 和 `view`。宿主只发送已认证接收者的视图。[网络测试](../tests/network.test.mjs)直接检查答错后的 WebSocket 消息。玩法作者仍需对各视图的内容负责。 |
| 慢观众会拖住一局游戏吗？ | [连接发送队列](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/session_ws.go#L427-L448)有容量限制。 | 每个连接最多排队 32 条消息并限制写入时间。队列满就结束该会话，重连获取当前快照。回执丢失时[客户端](../client/GameClient.mjs)保留原请求。[客户端测试](../client/tests/gameClient.test.mjs)覆盖重试和清理。 |
| 什么时候能确认积分？ | [带版本的存储写入](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/core_storage.go#L583-L656)在事务中检查冲突并上报。 | EGS 在行锁内核对数据库时间、房主节点、代次和预期序号。[同一事务](../src/cluster.rs)写入事件、含回执的完整快照、赛果与待投递任务，提交后才确认成功。[存储测试](../storage/tests.rs)覆盖回滚、并发写入和等待行锁时租约到期。[进程测试](../tests/cluster.test.mjs)会终止房间节点再重发原请求。 |

实际回归说明抢答失败也需要稳定的命令身份。第 3 步另一人已拿到答题权，第二条抢答被拒。对方答错后，原本失败的命令在第 5 步重试却能拿到答题权。[拒绝回执表](../storage/schema.sql)现在独立保存首次判定，不会凭空增加玩法事件。复用同一命令 ID 并改变内容会得到冲突错误。

## 保留白鹭的使用习惯

[客户端示例](../wing/README.zh-CN.md)使用 `createGameClient`、`GameRoom.sendCommand`、带类型的 `RoomEvent`、`event.payload` 和显式释放，遵循[公开 API 设计规范](../../knowledge-base/Cns/docs/公共API设计与命名规范.md)。引擎默认入口保持独立。Rust 负责调度、网络准入、部署校验和恢复。[独立工作进程](../worker.mjs)执行受信任的可编辑玩法。[模型与计算示例](compute-and-models.zh-CN.md)有独立的预算限制。

Nakama 的[房间注册测试](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/match_registry_test.go)和[存储测试](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/core_storage_test.go)帮助确定了核对问题。[EGS 验收记录](../deploy/verification.zh-CN.md)只报告 EGS 自身运行结果。预览版不承诺 Nakama 线协议兼容、账号迁移或相对性能优势。目前支持邀请入场和每房间一次结算。社交服务、匹配队列、钱包、直播分发和外部发奖仍需单独集成。待投递表只记录需要履行的任务，外部接收方须按房间 ID 去重后再确认投递。

## EGS 1.0 完成后，游戏还需哪些服务

[首版设计](design.zh-CN.md)优先打通对局创作与恢复。需要长期账号和持续运营的项目，还应单独规划下列服务。对照依据为上文锁定的 Nakama 源码，预览示例只列实际覆盖范围。

| 产品需求 | EGS 1.0 边界 | Nakama 对照 |
| --- | --- | --- |
| 换一台设备登录并恢复进度 | [大厅](../examples/lobby/README.zh-CN.md#云存档)将预配置凭据和一次性配对登记的设备映射到稳定的玩家 ID。仅主凭据会话可以管理配对的设备。每名玩家在每款游戏中有八个私有版本化存档槽。账号找回、外部身份提供方和共享对象仍需应用支持。 | [身份提供方](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_authenticate.go)、[绑定](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_link.go#L173)、[解绑](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/core_unlink.go#L143)和[存储对象](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_storage.go) |
| 组队并保持联系 | 房间提供玩家和观众视图。好友关系、群组、私聊和离线通知需要额外服务。 | [好友](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_friend.go)、[群组](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_group.go)、[频道](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_channel.go)和[通知](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_notification.go) |
| 按属性匹配队伍并运营赛季 | 示例队列可匹配两名玩家。单局赛果之外，仍需定义排名、赛季和锦标赛。 | [组队与属性匹配](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/matchmaker.go#L556)、[排行榜](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_leaderboard.go)和[锦标赛](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_tournament.go) |
| 销售内容并管理余额 | [结算](../storage/schema.sql)记录一次结果与一条待投递任务。账本、商店验单、对账和订阅由应用接入。 | [钱包](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/core_wallet.go)、[购买](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_purchase.go)和[订阅](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/api_subscription.go) |
| 处理玩家反馈和运营事故 | Wing 提供本地游戏体检。生产客服仍需分权操作、玩家查询和审计记录。 | [账号后台](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/console_account.go)和[审计后台](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/console_audit.go) |
| 移植现有游戏 | EGS 面向白鹭 7、Wing、RSDK 和 TypeScript 规则。需分别验证客户端协议、数据迁移和服务端扩展。 | [客户端库](https://heroiclabs.com/docs/nakama/client-libraries/)、[Go](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/runtime_go.go)、[Lua](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/runtime_lua.go)和[JavaScript](https://github.com/heroiclabs/nakama/blob/69e3120d760e30f418a51f96a748bfdc7d8a794e/server/runtime_javascript.go) |

小型游戏可先使用 [Agent 生成工程](agent-workflow.zh-CN.md)、独立用例、分席视图和可复现回放。跨会话保存进度时使用稳定账号 ID 与私有存档。需要赛季或支付的项目应在上线前完成相应集成。源码对照无法证明吞吐量、成本、企业集群能力或协议兼容性。
