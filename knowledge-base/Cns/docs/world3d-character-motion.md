# 动画片段之上的角色动作

[English](../../en/docs/world3d-character-motion.md) | 简体中文

混合器负责播放和混合动画片段。另有五个可选步骤，用来调整它的结果：片段里的位移带动角色；叠加呼吸、受击这类差值；头部跟随目标；手扶住兵器；头发和衣物摆动。每一步单独创建，不用的角色没有任何开销。

示例 `examples/open-world/motion.mjs` 在一个人物身上展示全部步骤，每一步都有开关。按[示例说明](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.zh-CN.md)打开 `/examples/open-world/lab.html?name=motion`。

## 一帧的顺序

`createPoseStack3D(source, steps)` 先更新混合器或状态机，再按给出的顺序执行各步骤。在这之前，它会从最后一步开始，倒着撤销各步骤对上一帧的调整。否则，片段里没有轨道的关节会越转越偏。

```js
import {
  FootIK3D, createAdditiveLayer3D, createLimbIK3D, createLookAt3D, createPoseStack3D, createRootMotion3D,
  createSpringBones3D
} from '@egret/engine/world3d';

const travel = createRootMotion3D(mixer, { bone: 'hips' });
const layer = createAdditiveLayer3D(character);
const look = createLookAt3D(character, {
  joints: [{ joint: 'chest', share: 0.1 }, { joint: 'neck', share: 0.3 }, { joint: 'head', share: 0.4 }],
  eyes: ['eyeL', 'eyeR']
});
const hand = createLimbIK3D(leftHand, { target: grip, pole: elbowHint, rotationWeight: 1 });
const foot = new FootIK3D(leftFoot);
const springs = createSpringBones3D(character, { chains, colliders });

const pose = createPoseStack3D(mixer, [
  { update: () => { travel.update(); travel.applyTo(character); }, restore() {} },
  layer,
  look,
  hand,
  { update: () => foot.apply(groundPoint, { soleHeight: 0.08 }), restore: () => foot.restore() },
  springs
]);
// Once a frame, then render.
pose.update(seconds);
```

| 顺序 | 步骤 | 为什么放在这里 |
| --- | --- | --- |
| 1 | 根运动 | 后面各步都以角色现在的位置为准 |
| 2 | 叠加层 | 它改变身体，后面的瞄准以此为准 |
| 3 | 注视 | 胸部转动会带动手臂 |
| 4 | 肢体 IK | 前面都做完之后，手仍要落在兵器上 |
| 5 | 脚部 IK | 同理，脚要落在地面上 |
| 6 | 弹簧骨骼 | 它挂在最终姿势上，并被身体推开 |

注视和弹簧骨骼要在骨架处于静止姿势时创建。它们从静止姿势读取关节的朝向和长度。

## 根运动

`createRootMotion3D(mixer, { bone, horizontal, vertical, turn })` 从片段的根骨上取走位移和转向。默认取 `horizontal` 和 `turn`，起伏留在骨头上，所以走路的上下颠动仍在姿势里。`deltaPosition` 和 `deltaTurn` 是上一次更新取走的量，以角色自身的轴表示。

- `applyTo(node)` 用这个量移动并转动节点。角色由物理胶囊带动时，用 `worldDelta(out)` 取世界空间里的位移。
- 多个片段按权重合成。带遮罩的叠加片段，只有遮罩包含这根骨头时才算数。循环在接缝处连续，与帧率无关，一帧跨过几圈也正确。片段可以倒放。
- `setClipParts(clip, parts)` 为某个片段单独指定取哪些部分，例如跳跃时取上升。
- 角色与这根骨头之间的节点必须保持不动。如果用髋部当根骨，走路时髋部的扭动会算进朝向。画面是对的，但角色节点本身会轻微摆动。玩法要读朝向时，请用单独的根骨。

## 叠加层

`createAdditiveClip3D(clip, { reference, time })` 算出片段与参考姿势的差值。参考姿势可以是片段自己的第一帧，也可以是另一个片段的某一帧，例如正前方瞄准。`layer.clipAction(difference, mask)` 返回普通的动作对象，可以用 `play`、`fadeIn`、`weight` 和 `loop`。遮罩写关节名，包含其下所有关节。权重可以相加，也可以超过 1。

差值按每个关节自身的轴保存，所以瞄准偏移会跟着下面的姿势一起转。

## 肢体 IK

`createLimbIK3D(end, options)` 把手或脚带到一个节点或世界位置。`end` 上面必须有两个关节。

- `pole` 是手肘或膝盖指向的位置。不给时，按动画原来的方向弯。极向目标越过手臂时，手肘在几帧内转过去，不会突然翻转。如果片段里这条肢体一直是直的，请用 `hinge` 给出中间关节的弯曲轴；不给时，按每次伸手的第一个姿势猜。
- `weight` 和 `rotationWeight` 从 0 到 1。后者让末端对齐目标的朝向。目标是位置时，还要给出 `rotation`。
- 够不着时，肢体平滑伸直。`gap` 是末端离目标还差多远，游戏可以据此松手。
- 兵器上的握点是另一只手下面的节点。目标如果挂在这条肢体自己身上，会被拒绝。

## 注视

`createLookAt3D(root, { joints, eyes })` 按各自的比例转动关节，剩下的由眼睛补足。`maxYaw`、`maxPitch`、`maxEye` 限制角度，`smoothTime` 控制快慢。目标转到 `behind` 之外时，注视会放开并回到动画。之后要再近 0.25 弧度，才会重新注视。把 `target` 设为 undefined 就停止注视，切换镜头后调用 `reset()`。

## 弹簧骨骼

一条链是 `root` 往下的一串关节。`stiffness` 把它拉回动画姿势，`damping` 让它停下来，`drag` 让它拖在后面并跟随 `wind`，`maxAngle` 限制每一节的角度。之后可用 `tune(chain, values)` 修改。

```js
const skull = { joint: 'head', radius: 0.1, start: [0, 0.1, 0] };
const thigh = { joint: 'thighL', radius: 0.09, end: [0, -0.42, 0] };
// Three strips stand for the whole skirt here.
const springs = createSpringBones3D(character, {
  colliders: [skull, thigh],
  chains: [
    { root: 'ponytail', colliders: [skull], stiffness: 15, radius: 0.015 },
    { root: 'skirt0', beside: 'skirt1', colliders: [thigh], stiffness: 25, radius: 0.025 },
    { root: 'skirt1', beside: 'skirt2', colliders: [thigh], stiffness: 25, radius: 0.025 },
    { root: 'skirt2', beside: 'skirt0', colliders: [thigh], stiffness: 25, radius: 0.025 }
  ],
  wind: [2, 0, 0]
});
```

- 碰撞体是挂在关节上的球和胶囊。碰撞只检查每一节的末端，不检查整段，所以每一节要比它贴着的身体部位短。链根处原本就在碰撞体里的节，可以保持原来的深度。
- `beside` 写同一块布上的下一条。这样各条保持前后次序，腿也不会从两条之间穿出来。裙摆至少用十条。
- 两个碰撞体互相夹紧时没有空间，链会落在其中一个里面。在两腿之间给髋部加一个胶囊，可以让衣物不进这个缝。
- 步长固定，默认每秒 60 步，结果与帧率无关。遇到很长的一帧，最多走 `maxSteps` 步，其余时间带着链一起过去。
- 一次更新里移动超过 `teleportDistance` 时，链以静止状态跟过去。切换镜头后调用 `reset()`，游戏移动世界原点时调用 `shiftOrigin(x, y, z)`。
- 远处的角色把 `rate` 设为 30 或 20；设为 0 则保持现有形状。低于 30 时，动得很快的腿会短暂穿过衣物。`weight` 为 0 时没有开销，显示原动画。

## 落地前按跳

在 `createCharacterMotor3D` 中设置 `jumpBufferTime: 0.1`，可将按下事件保留 0.1 秒。每步将按键是否按住传给 `motor.update` 的第四个参数。即使在落地前松开，时限内仍可起跳一次。长按跨过落地点不会连跳。时限按模拟秒数计算，默认零保留原有的逐步请求行为。工坊示例 `examples/open-world/atelier/locomotion-study.mjs` 可分别检查起跳和足部姿态。

## 开销和限制

在 Apple M4 Pro 上用 Node 26 测量，12 个角色每帧的 JavaScript 总共约 1 毫秒。每个角色有 160 根骨头、两个混合片段、一个差值、一个注视、一条手臂、两只脚，以及 40 条六节的链对 16 个碰撞体。其中大部分是弹簧骨骼。每秒 30 帧时，每帧要走两步，约 1.3 毫秒。

各步骤运行时不创建对象。一个角色最多 1024 条链、8192 节和 64 个碰撞体。关节的缩放必须是正的等比缩放。碰撞体只有球和胶囊，链不会推动身体，没有用 `beside` 相连的链会互相穿过。
