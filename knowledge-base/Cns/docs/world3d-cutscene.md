# 过场、表情和口型

[English](../../en/docs/world3d-cutscene.md) | 简体中文

一段过场就是一份 JSON：镜头、角色动作、表情、物体、特效、声音、字幕和事件，全部按时间排好。`parseCutscene3D` 负责检查，`createCutscenePlayer3D` 负责在场景里播放。脸由 `createFacePlayer3D` 驱动，`tools/lip-sync.mjs` 可以提前算好每句台词的口型。这些都能在没有浏览器的环境里运行；不用它的游戏没有任何变化。

[开放世界示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.zh-CN.md)里的 `film` 场景用十五秒把这些都演了一遍，带进度条。

## 播放一段

```js
import { createCutscenePlayer3D, createParticleEffect3D, parseCutscene3D } from '@egret/engine/world3d';

const cutscene = parseCutscene3D(await (await fetch('letter.json')).text());
const player = createCutscenePlayer3D(cutscene, {
  camera,
  lens: renderer.postProcess, // 有 focus 的镜头才需要；postProcess.enabled 必须是 true
  screenHeight: canvas.height,
  root: scene, // 在这里按名字找物体
  actors: { hero: { root: hero, clips: gltf.animations } },
  faces: { hero: heroFace }, effects: { sparks: createParticleEffect3D(sparks) }, // heroFace 的做法见“表情”一节
  onSubtitle: line => (subtitle.textContent = line?.text ?? ''),
  onEvent: event => event.name === 'letter-given' && bag.add(event.data.item),
  onEnd: reason => controls.enable()
});
player.play();

// 每帧，在其他会改动场景的代码之后：
player.update(deltaSeconds);
```

`pause()`、`play()`、`rate`、`seek(秒)`、`skip()`、`stop()` 就是字面意思。`state` 是 `ready`、`playing`、`paused` 或 `ended`。没有在播放时调用 `seek`，会开始并停在那一刻，所以进度条不需要别的代码。加上 `holdAtEnd`，最后一个画面会一直留着，直到 `stop` 或 `skip`。

## JSON 的写法

```json
{
  "format": "egret-cutscene",
  "version": 1,
  "duration": 12,
  "poses": { "smile": { "mouthSmileLeft": 0.7, "mouthSmileRight": 0.7 } },
  "tracks": [
    { "type": "camera", "blendIn": 0.5, "blendOut": 0.8, "shots": [
      { "time": 0, "focalLength": 32, "lookAt": [0, 1.3, 0],
        "position": [{ "time": 0, "value": [2, 2, 8], "ease": "smooth" }, { "time": 4, "value": [1, 1.6, 5] }] },
      { "time": 4, "position": [-1, 1.7, 0.5], "lookAt": { "object": "heroHead", "offset": [0, 0.07, 0] },
        "focalLength": 58, "focus": { "object": "heroHead" }, "aperture": 1.8, "shake": { "seed": 3 } }
    ] },
    { "type": "animation", "actor": "hero", "clips": [
      { "clip": "stand", "time": 0, "duration": 12 },
      { "clip": "walk", "time": 0, "duration": 3.5, "fadeOut": 0.5 }
    ] },
    { "type": "face", "face": "hero", "layer": "expression", "cues": [
      { "pose": "smile", "time": 4, "duration": 3, "fadeIn": 0.4, "fadeOut": 0.4 }
    ] },
    { "type": "object", "object": "door", "keep": true,
      "rotation": [{ "time": 2, "value": [0, 0, 0] }, { "time": 3, "value": [0, 1.4, 0] }] },
    { "type": "effect", "cues": [{ "effect": "sparks", "time": 5, "duration": 2 }] },
    { "type": "sound", "cues": [{ "sound": "line-1", "time": 4.2, "duration": 1.6 }] },
    { "type": "subtitle", "cues": [{ "text": "你终于来了。", "id": "line-1", "time": 4.2, "duration": 2 }] },
    { "type": "event", "events": [{ "name": "letter-given", "time": 9, "catchUp": true, "data": { "item": "letter" } }] }
  ]
}
```

- 时间用秒，长度用场景单位，角度用弧度。只有镜头的 `fov` 用度，和 `Camera3D` 一致。
- 会变的值写成一串关键帧 `{ "time", "value", "ease" }`。`ease` 属于它所在的那个起点：`linear`、`step`、`smooth`、`in`、`out`，还有穿过各个关键帧而不停顿的 `spline`。
- 一个镜头持续到下一个镜头开始，下一个直接切入，不插值。镜头有 `position`（写了 `from` 就从那个物体算起）；`lookAt`、`rotation`、`quaternion` 三选一；另外可以写 `roll`，以及 `fov` 或 `focalLength`（毫米，画幅高 24 毫米）。
- `focus` 是一个距离或一个物体。虚化程度由焦距、光圈 `aperture` 和距离算出，写进渲染器的 `dof`、`dofFocus`、`dofRange`、`dofRadius`。渲染器的虚化是一条斜坡，半径最多 24 像素，所以特别大的光圈只能接近。
- `shake` 是手持晃动，由 `seed`（整数）决定，每次都一样。
- 靠后的动作片段，以及同一个角色靠后的轨道，会在淡入淡出时盖在前面的之上。`mask` 写节点名字，这条轨道就只动这些节点和它们下面的部分。
- 物体轨道在父节点的空间里移动物体。`keep` 让物体保持过场结束时的样子，例如打开的门。

写错时会说清是哪条轨道、哪个关键帧、为什么：`cutscene tracks[0] (camera "main").shots[1].time: is 3, earlier than shot 0 at 4`。不认识的字段、不认识的形状、互相重叠的台词、超出总时长的内容，都算错误。场景里没有的名字，在创建播放器时就会被拒绝。如果只是没有给回调，会列在 `player.inactive` 里：`focus`、`sound`、`subtitle` 或 `event`。

## 同一时刻，同一画面

每个画面只由时间，以及过场接管时镜头、角色和物体的样子算出，从不依赖上一个画面。所以跳到某一刻，和一路播放到那一刻完全一样。晃动、眨眼，以及 `createParticleEffect3D` 做的粒子（按 1/60 秒的固定步长模拟）都是这样。你自己写的特效也要守这条规则：`show(seconds)` 拿到的是从这次出现算起的时间，可能比上一次更早。

如果轨道在片段播完后仍然有效，循环片段会在每个周期的交界时刻取第一帧姿势。设置 `loop: false` 可以保持最后一帧姿势。片段一直放到过场结束、又正好在那里放完一个周期时，不论循环与否，都停在最后一帧姿势。

## 哪些事件会发生

| 做了什么 | 普通事件 | 带 `catchUp` 的事件 |
| --- | --- | --- |
| 正常播放 | 各一次，在第一个到达它的那次更新里 | 同左 |
| 向后面跳 `seek` | 被跳过的不发生 | 新时刻之前还没发生过的，按顺序补发，带 `caughtUp: true` |
| 向前面跳 `seek` | 当时什么都不发生；继续播放时会再次触发 | 同一次播放里不会有第二次 |
| `skip` 跳过 | 剩下的不发生 | 剩下的全部补发，然后过场结束 |
| `stop` 中止 | 都不发生 | 都不发生 |

正好在跳到的那一刻的事件，等继续播放时触发。播完以后再 `play` 或 `seek` 是新的一次，带 `catchUp` 的事件会再发一遍，所以发道具之前要先看玩家是不是已经有了。游戏少了就不行的事要写 `catchUp`，例如拿到道具、门解锁；脚步声、闪光之类不用写。

字幕和声音不算事件。每次跳转之后，`onSubtitle` 会收到新时刻的那一句，没有就是 `undefined`；声音接口会被告知 `stop` 已经过去的，并从正确的位置 `start` 应该听到的。

## 借了什么，还了什么

播放期间，镜头和景深、角色的骨头、脸和物体都归过场。播完、`skip`、`stop` 之后，它们都回到开始时的样子，然后才调用 `onEnd`。只有带 `keep` 的物体留在结束时的状态，`stop` 时也不留。两段同时播放的过场不能用同一样东西：第二段会被拒绝，并说出第一段的名字。写了 `blendOut` 的镜头会在结束前平滑移回游戏的视角。

如果你自己的 `AnimationMixer3D` 也在写同样的骨头，过场期间请暂停它，或者让它在 `player.update` 之前运行。

## 表情

```js
const face = createFacePlayer3D(hero, {
  map: { jawOpen: 'Mouth_Open' }, // 只有自动找不到的名字才需要写
  idle: { seed: 7, blinkEvery: 4, gaze: 0.12 }
});
face.layer('expression').set({ mouthSmileLeft: 0.6, mouthSmileRight: 0.6 });
face.update(deltaSeconds);
```

`FACE_SHAPES_3D` 是大多数面部模型通用的 52 个名字，从 `eyeBlinkLeft` 到 `tongueOut`，左右以角色自己为准。模型里的变形目标按名字自动对应，忽略大小写、前缀和 `_L` 这种写法。左右合用一个目标的模型，两边各出一半。`face.unmatched` 列出这个模型没有的形状。

几层相加不会超过 1：两层都把眼睛闭上一半，合起来是闭上四分之三。互相矛盾的形状会让步：闭着的眼睛不会同时瞪大，撮圆的嘴唇不会同时拉宽。`idle` 层会自己眨眼、轻微转动眼睛；写 `idle: false` 就没有这一层。过场接管一张脸时，各层都从零开始，`idle` 按完整的权重算；角色睡着或倒下时，要写一条权重为 0 的 `idle` 轨道，否则会眨眼。

不管模型有多少变形目标，渲染器在一个网格上只混合最强的 **8** 个。脸会让较弱的先淡出，所以不会突然跳一下；`face.leftOut` 说明少了几个。一边说话一边笑很容易超过 8 个。近处角色的头可以把 `mesh.maxMorphInfluences` 设大，最多 32，见[同时混合更多表情形状](world3d-morph-influences.md)。其他角色请把眉毛、眼睛和牙齿做成单独的网格，左右总是一起动的形状合用一个目标。

## 从语音算口型

```text
node tools/lip-sync.mjs line.wav --face hero --at 4.2 --out mouth.json
node tools/lip-sync.mjs line.json --face hero --at 4.2 --out mouth.json
node tools/lip-sync.mjs labels.txt --text --face hero --at 4.2 --out mouth.json
```

结果是一条表情轨道，放进过场的轨道列表即可。每句台词可以各有一条，同一层的轨道会相加。

输入 16 kHz 以上的 WAV 时，它找出响度、音高和口腔最低的两个共振峰，分辨张嘴、圆唇、扁唇、闭嘴和静音，背后没有训练过的模型。输入时间表时它知道得更多，例如 m、b、p 要闭上嘴唇：JSON 条目写 `{ "start", "end", "sound" }`，音素用 ARPAbet 或 IPA；也可以用 `text` 写单词或拼音；还可以是一行行的 `开始 结束 标签`。汉字默认逐字取第一个普通话读音。遇到多音字，可在 `pinyin` 中指定整条 `text` 的读音。参见[普通话口型时间表示例](world3d-assembly.md)。

下面是在**用代码合成的语音**上量的，五种嗓音，16 kHz 和 48 kHz 各一遍：环境噪声至少比人声低 23 dB 时，每 10 毫秒一格，有 91% 到 97% 的格子口型判断正确；噪声只低 14 到 22 dB 时是 73% 到 92%。最弱的是女声 “bed” 里的那个元音，经常被听成张嘴。**没有在真人录音上试过。** 电脑朗读的句子里，大多数元音它分得清，但两个元音之间的 m 很少会把嘴闭上；需要闭嘴时请用时间表。不支持音乐、几个人同时说话和电话音质。

## 开销和限制

示例里的这段过场有两个 129 根骨头的人、两张脸和所有种类的轨道，在 Apple M4 Pro 上每帧占 CPU 0.015 毫秒（Node），浏览器里是 0.03 毫秒。52 个目标都有的一张脸不到 0.001 毫秒。跳一次和播一帧差不多，只有跳到一段很长的粒子中间时例外，因为要从头模拟过去。

- 一份 JSON 最长 10 小时，最多 256 条轨道，一条轨道 16,384 个条目，一条曲线 262,144 个关键帧。
- 一段过场只有一个镜头轨道；镜头之间是硬切，没有叠化。
- 没有编辑器，JSON 靠手写或用脚本生成。
- 声音怎么放、字幕怎么排，由应用自己决定。
