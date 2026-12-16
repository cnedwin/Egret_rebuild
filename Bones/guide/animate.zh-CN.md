# 制作第一个动作

[English](animate.md) · [挂载到游戏](playback.zh-CN.md)

先用包内纸鸢试做半秒的横摆。复制源数据，给已有的 tip 骨骼增加横向位移动画，复用已有的 crest 事件。这样可以先验证动作节奏，再准备贴图。

```js
import { createBonesPlayer, createBonesRig } from '@egret/bones';
import { skeleton, atlasText } from '@egret/bones/examples/kite';

const doc = structuredClone(skeleton);
doc.animations.sway = {
  bones: { tip: { translatex: [{ time: 0, value: 0 }, { time: 0.25, value: 8 }, { time: 0.5, value: 0 }] } },
  events: [{ name: 'crest', time: 0.25 }]
};
const player = createBonesPlayer(createBonesRig(doc, atlasText));
try {
  player.play('sway', { loop: false });
  console.log(player.update(0.25)[0].name, player.pose().bones[1].worldX);
  player.update(0.25);
  console.log(player.complete, player.pose().bones[1].worldX);
} finally {
  player.dispose();
}
```

四分之一秒时应收到 crest，横坐标为 8。半秒时动作结束，回到 0。改变幅度只需改中间帧的 value。改变节奏时同步调整关键帧和事件的 time，单位为秒。两个角色可共用编译后的骨架，各自创建播放器。勿对同一个游戏时钟重复计时。
