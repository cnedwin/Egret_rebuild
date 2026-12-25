# 在 7.6 中观察显示树变化

[English](../../en/docs/display-lifecycle-76.md) | 简体中文

从 `@egret/engine/display` 引入 `observeDisplay`，订阅一个存活节点以后的变化。例如，收到 `addedToStage` 开始工作，收到 `removedFromStage` 暂停，收到 `disposed` 释放资源。节点离场后仍可回到舞台，负责清理它的所有者保持不变。

## 一个小例子

```ts
import { Sprite } from '@egret/engine';
import { observeDisplay, getDisplayLifecycleStats } from '@egret/engine/display';

const child = new Sprite();
const parent = new Sprite();
const log: string[] = [];
const stop = observeDisplay(child, {
  attached(event) { log.push(event.kind); },
  detached(event) { log.push(event.kind); },
  disposed(event) { log.push(event.kind); }
});
parent.addChild(child);
parent.removeChild(child);
child.dispose();
stop();
parent.dispose();
console.log(log, getDisplayLifecycleStats().pending);
```

单独运行会依次打印 `attached`、`detached`、`disposed`，待派发数为零。两个精灵都没有上过舞台。注册时至少给出一个同步处理器。第三个参数可以传入 `{ signal }`，以便一起取消多份订阅。重复调用 `stop()` 是安全的。

## 通知内容和顺序

| 操作 | 通知 |
| --- | --- |
| 把离场子树接到舞台 | 根先收到 `attached`。随后按逻辑子节点顺序，从父到子收到 `addedToStage` |
| 移出整棵子树 | 按逻辑子节点顺序，从子到父收到 `removedFromStage`。最后根收到 `detached` |
| 同一舞台内一次添加操作换父 | 只有直接换父的节点依次收到 `detached` 和 `attached` |
| 分别调用移除和添加 | 两次提交，包括实际的离场和进场 |
| 调用 `removeChildren()` | 一次提交。处理器看到父容器已空，各子树按逻辑顺序收到离场通知 |
| 提交预备子树或 UI | 比较原树和拟发布的树。运行处理器时，票据已消费，新状态已可见 |
| 销毁节点、关闭作用域或关闭引擎 | 每个真正销毁的节点最后收到一次 `disposed`。其他所有者持有的子树可完整分离 |

同父重排、修改深度、绘制快照、复用缓存和恢复图形设备均不产生结构通知。校验失败、跨引擎拒绝、仅预览或取消票据也不会发布该次变化。

## 处理器再次改树时

冻结的事件包含 `kind`、`node`、`oldParent`、`newParent`、`oldStage`、`newStage`、`reason` 和 `commit`。没有父节点或舞台时，相应字段为 `undefined`。提交序号将一次发布中可观察的变化归在一起。即使前一位处理器已修改当前树，事件里的引用仍描述当时的变化。每条通知只发给相应节点，不冒泡。

最外层操作解锁后，按注册顺序调用处理器。回调内的改树立即生效，新通知排到当前批次之后。新订阅只接收之后的提交。取消后，已经排队的回调也会跳过。处理器抛错时，所属引擎报告 `DISPLAY_OBSERVER_FAILED`，已提交的变化保持有效。过长的连续触发会分到微任务中继续派发。若仍反复改树，运行时会以 `DISPLAY_OBSERVER_LIMIT` 拒绝后续编辑。应在处理器中解除循环。已提交的通知和销毁清理仍会继续。

`getDisplayLifecycleStats()` 返回当前运行时的冻结快照。`notifications` 记录处理器调用数，`errors` 记录失败数，`pending` 和 `queuePeak` 分别记录等待派发的节点事件数和峰值。销毁节点会解除订阅。长期离场的节点应在工作结束时取消订阅。没有观察者时，不增加整树遍历、逐节点队列或逐帧广播。

[生命周期测试](../../../tests/display/display-lifecycle-76.test.mjs)覆盖顺序、票据和 UI 提交、重入及所有权。示例和测试由 AI 依据仓库实现辅助编写，发布复审待完成。
