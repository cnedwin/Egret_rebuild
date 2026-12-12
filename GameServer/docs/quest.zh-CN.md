# 设计一款回合制游戏

[English](quest.md) | 简体中文

按[快速上手](../README.zh-CN.md)配置命令行路径。运行 `egs new island --template quest` 即可创建《海岛邮差》。创作新游戏时，Agent 可以离线提交完整的 JSON 玩法图。下例中，一位玩家可以消耗体力运货，让下一位玩家从沙丘继续行动。

```sh
design='{"title":"Wind Market","energy":1,"targetScore":6,"turnLimit":16,"strategy":"reserve","palette":"ember","scenes":[{"name":"Oasis","moves":[{"label":"Barter","energy":1,"points":0,"next":1},{"label":"Sell","energy":-1,"points":3,"next":0}]},{"name":"Dunes","moves":[{"label":"Dig","energy":0,"points":1,"next":0},{"label":"Ship","energy":-2,"points":5,"next":1}]}]}'
egs new market --design "$design" --players 12 --min-players 2
egs --project market inspect
egs --project market plan --patch '{"turnLimit":24}'
egs --project market test --games 1 --record market.egs
egs --project market replay market.egs
egs --project market dev --port 0
```

多人分支玩法可用 EGS 直连邀请，或在[大厅](../examples/lobby/README.zh-CN.md)配置与网关人数上限一致的 `EGS_LOBBY_PLAYERS`。分支玩法不支持组队和团队赛。分别打开 p1 和 p2 的本地邀请链接，由 p1 开局。点击按钮或按 A–D 操作。关闭预览后，执行 `egs --project market build --output deployment`。完整玩法图留在服务端，只向玩家分发公开子目录。录像和邀请链接均属私有数据。

## 设计约束

- 字段严格按示例填写，UTF-8 最多 4096 字节。标题、场景名和行动名分别使用 1–24 个可见字符。场景名不能重复，同一场景下的行动名也不能重复。
- 设定 1–8 个从场景 0 沿边可达的场景，每个场景提供 2–4 个行动。每次行动将公共场景切换到从 0 编号的 `next`，行动者获得 0–9 分，个人体力变化 −9 到 +9。初始体力为 0–9，上限 9。体力不足时隐藏相应行动，每个场景至少有一个不消耗体力的行动。
- 按座次轮流行动。先达到 `targetScore`（1–100 分）者胜。达到 `turnLimit`（2–128 次行动）后，分高者胜，同分时座次靠前者胜。支持 2–16 人个人赛。默认全部到场才能开局，最低可调为 2 人。
- 棋盘配色可选 `ocean` 或 `ember`。机器人采用 `greedy` 时优先高分，采用 `reserve` 时在体力低于 3 时兼顾补给。两者都只能选玩家可选的行动。只有当前行动者收到选项。使用 `room.sendCommand('choose', { choice })` 发送选项自带的原始编号，即使前面的选项已隐藏也保持不变。
- 用 `--brief` 代替 `--design` 时，将向已配置的[创作模型](compute-and-models.zh-CN.md)发送最多 2048 字节的 UTF-8 描述。仅当生成数据校验失败时，最多重新生成两次。描述中不要包含秘密。模型只提供数据，命令行会先校验玩法图并模拟生成的工程，再创建输出目录。

## 在 Wing 中迭代

调用 `wing_egs_create` 时传新项目 ID 和 `design` 中的 JSON 对象，或传 `brief` 描述。通过 [Wing 集成](../wing/README.zh-CN.md)检查接口、规划变更、创建副本并执行 `wing_egs_check`。玩法图位于 `rules/questDesign.ts`，机器人位于 `rules/agents/quest.ts`，棋盘位于 `play/board.mjs`。有意修改开局时同步调整生成的测试。在新工程运行 `node --test rules/tests/*.test.mjs`。

本测试版支持公共玩法图、确定性轮换和个人计分。其他机制需要编写并评审 TypeScript。自动检查验证所选路径的状态变化可复现，仍需评审平衡性、不同体力组合下的可达性、文本质量和可玩性。
