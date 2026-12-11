# Egret Game Server（EGS）

[English](README.md) | 简体中文

Egret Game Server 是面向自托管游戏开发者的开源多人游戏服务器项目。开发者将能用 TypeScript 编写规则，在 [Egret Wing](../Wing/README.zh-CN.md) 里从多个视角试玩，再把同一份游戏包部署到自己管理的集群。

**当前处于设计阶段。** 本目录收录 v1.0 方案和验收计划。实现工作从 M0 开始，目前还没有可运行的 EGS 服务端、客户端 SDK 或命令行工具。

[产品与架构方案](docs/design.zh-CN.md) · [里程碑与验收](MILESTONES.zh-CN.md)

## 第一局游戏

两名玩家进入四人抢答房间，机器人补齐空位。观众能看到题面和分数，答案只保存在服务端。两人同时抢答时，服务端只把答题权交给其中一人。即使玩家断线重连并重发命令，用同一组输入回放也应得出相同的判定。

可以带着这三个问题阅读[设计稿](docs/design.zh-CN.md)。

| 问题 | 阅读位置 |
| --- | --- |
| 开发者能编辑和导出哪些内容？ | 第 01–03 节介绍客户端、规则、机器人和测试，以及 Wing 与命令行的工作流程。 |
| 谁能查看和改变游戏状态？ | 第 04–07 节介绍 Rust 宿主、隔离的 TypeScript 规则进程、席位视图和 AI 决策。 |
| 节点故障后能保留哪些数据？ | 第 08–10 节说明回合制回执、实时快照、结算和发布条件。 |

## 从哪里开始评审

准备首次实现时，建议对照第 07 节的抢答示例，检查 [M0 回放与视图隔离验收项](MILESTONES.zh-CN.md#m0)。第 11 节列出核对版本和参考资料。方案以 [Egret Engine 7.2.2 和 Wing 1.0.3](https://github.com/cnedwin/Egret_rebuild/tree/fd7c595da9c1174bf937f5034d2793e014cc0858) 为设计基线，EGS 集成仍在规划中。

[贡献指南](../CONTRIBUTING.zh-CN.md) · [文档许可](../LICENSE)
