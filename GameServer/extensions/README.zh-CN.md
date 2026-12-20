# EGS 可选接入示例

[English](README.md) | 简体中文

这三个第一方 TypeScript 示例覆盖[设计稿第 9 节](../docs/design.zh-CN.md)的接入场景。每个示例都在内存中独立运行，不增加依赖，不改动 EGS 通信协议和浏览器发布文件。

[多人地图与聊天客户端](../docs/world.zh-CN.md)从 `@egret/egs-client/world` 导入，媒体适配器从 `@egret/egs-client/agora` 导入。可选声网适配由后端的 `agoraIssuer.mjs` 签发令牌，浏览器中的 `agoraClient.mjs` 负责采集和播放。后端通过 `worldRelay.mjs` 投递已提交的战果。

## 运行示例

使用 Node.js 26.7.0，在仓库根目录的 POSIX Shell 中执行。测试结束后，示例会输出两个选项的票数 `[ 1, 1 ]`、一道抢答题和获胜席位 `p2`。

~~~sh
node --test GameServer/tests/extensions.test.mjs
node --input-type=module <<'JS'
import { createLiveGame } from './GameServer/extensions/liveGame.ts';
import { createGameHost } from './GameServer/extensions/gameHost.ts';
import { buzzerRules } from './GameServer/rules/index.ts';
import { createDedicatedServer } from './GameServer/extensions/dedicatedServer.ts';

let ms = 0;
const live = createLiveGame({
  hostId: 'host', playerIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], now: () => ms
});
const host = live.table('host');
host.announce('Where should we go?');
const round = host.startPoll(['Lake', 'Forest'], 5000);
live.table('b').reply(round, 'Wait for sunrise');
live.votes('guest1').vote(round, 0);
live.votes('guest2').vote(round, 1);
ms = 5000;
console.log(live.spectator.view().poll.counts);

const speaker = createGameHost({
  announce: host.announce,
  chooseTone: cue => cue === 'question' ? 'upbeat' : 'plain'
});
const ctx = { nowMs: 0, seed: 42, seq: '0', config: {} };
const lobby = buzzerRules.step(null, { seat: 'system', type: 'init' }, ctx).state;
const match = buzzerRules.step(lobby, { seat: 'p1', type: 'start' }, { ...ctx, seq: '1' }).state;
await speaker.update(buzzerRules.view(match, 'spectator'));
console.log(live.spectator.view().message);
speaker.dispose();

const { coordinator, server } = createDedicatedServer();
const { allocationId, seats } = coordinator.request('room01', ['p1', 'p2']);
server.ready(allocationId);
for (const seat of seats) {
  const { ticket } = coordinator.issueTicket(allocationId, seat);
  server.admit(allocationId, seat, ticket);
}
server.reportResult(allocationId, 'p2');
server.reportResult(allocationId, 'p2');
console.log(coordinator.result(allocationId).winner);
JS
~~~

## LiveGame

由可信适配器完成身份验证，再绑定[主桌和投票接口](liveGame.ts)。各身份使用互不相同且稳定的 ID，长度为 1–64 个字符，只允许 ASCII 字母、数字、下划线和连字符。不得从消息载荷取得操作者 ID。每条连接只接收对应的视图。

- 一名主持人发布纯文本公告并发起投票。每轮持续 1–60,000 毫秒，包含 2–8 个不同选项。界面以纯文本显示所有内容。公告和回复各限 280 个 UTF-16 码元，选项名称限 64 个。
- 七名玩家按名单顺序入座，从 `p1` 到 `p7`。每人每轮可回复一次，仅本人和主持人可见。主持人按席位顺序查看回复。
- `spectator.view()` 仅提供公告和公开投票信息。观众不能进入主桌。独立的 `votes(id)` 接口只接收轮次和从零开始的选项编号。主桌成员不能投票。观众重连后重新绑定身份，仍保留第一票。
- 投票用身份集合去重，另行累计票数，不保存身份与选项的对应关系。截止前隐藏票数。到达截止时间后首次检查时清空身份集合，投票和回复均停止接收。下一轮重置回复和票数。
- 单轮最多接受 10,000 个不同身份的投票。测试依次投票至上限。并发入场、分片聚合、音视频和独立观众网关留待后续验证。

## 抢答文字主持

每场比赛创建[一个主持实例](gameHost.ts)，依次将已提交的 `buzzer` 观众视图交给 `update`。主持人立即播报开局目标分数、每道新题或赢家，默认使用英语，设置 `language: 'zh-CN'` 可切换到简体中文。同一道题刷新视图不会重复播报。在主桌上替换当前公告，或在浏览器中用 `announce: line => { label.textContent = line; }` 显示纯文本。退出时调用 `dispose()`。

可选回调 `chooseTone(cue, signal)` 可接入本地或云端模型。只向模型发送 `opening`、`question` 或 `winner` 三种类别之一。将取消信号交给传输层，以便取消旧请求。凭据和所有房间数据都不得进入提示词。回调不能改判，也不能直接提供显示文字。只有返回 `upbeat` 才会添加固定短语。返回 `plain`、调用失败、输出无法识别或超时都保留规则原文。超时默认 250 毫秒，可设为 1–2,000 毫秒。新播报和释放实例都会让未完成的旧结果失效。模型回调应异步执行，与规则执行分开。示例使用本地语气选择函数，不访问外部服务。

## 专用服模拟

[协调端和专用服接口](dedicatedServer.ts)都只供受信服务使用。协调端申请一间包含 1–64 个不同席位的房间，ID 格式与 LiveGame 一致。模拟专用服通知就绪后，协调端才能给通过身份验证的席位持有人发票。票据使用 Web Crypto 的 `randomUUID()` 生成，仅在这次分配和对应席位有效，限用一次，30 秒后过期。重新发票会立即作废旧票。不得记录票据。

所有席位入场后，专用服回传获胜席位，平局传 `null`。同一次分配重复回传相同赛果时返回原回执，冲突赛果返回 `RESULT_CONFLICT`。示例不启动外部进程，也不提供持久化结算或崩溃恢复。

这些示例都使用 `performance.now()` 向下取整后的本地单调毫秒时间。投票和票据测试可注入返回非负、非递减整数毫秒的时钟。输入恰好到达截止时间时也会被拒绝。时钟数值只在当前实例内使用。
