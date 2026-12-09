# 动作

动作需求列出游戏需要的动作，没有内置的动作集合：平台跳跃游戏可能需要 `run`、`jump_up`、`jump_fall` 和 `land`；卡牌游戏需要 `flip` 和 `cheer`；格斗游戏需要 `guard`、`strike` 和 `evade`。根据游戏的时机编写每段动作——玩法监听的时间窗口、接触点、镜头能看到的内容。

## 动作需求

```json
{
  "roles": { "body": "torso", "head": "head", "arm": "arm_front", "wrist": "front_hand" },
  "events": { "hit": {} },
  "clips": [
    { "name": "idle", "preset": "idle", "loop": true },
    {
      "name": "strike",
      "duration": 0.7,
      "keys": [
        { "at": 0.3, "pose": { "body": { "rotate": 4, "x": -0.02 }, "arm": { "rotate": 35 } }, "ease": "out" },
        { "at": 0.42, "pose": { "body": { "rotate": -6, "x": 0.03 }, "arm": { "rotate": -70 } }, "ease": "sharp", "events": ["hit"] },
        { "at": 0.75, "pose": { "arm": { "rotate": -20 } } }
      ]
    },
    { "name": "cheer", "duration": 1.2, "keys": [{ "at": 0.4, "pose": { "body": { "y": 0.04 } } }],
      "slots": { "face": [{ "at": 0.2, "attachment": "grin" }, { "at": 1, "attachment": "face" }] } }
  ]
}
```

| 字段 | 含义 |
| --- | --- |
| `roles` | 编写姿势时使用的名称，对应到骨骼。姿势中也可以直接写骨骼名。 |
| `facing` | 原画中角色朝右为 `1`，朝左为 `-1`；旋转和 `x` 随之镜像。省略时根据手臂估算。 |
| `height` | `x`/`y` 比例所乘的世界高度；省略时从原画测量。 |
| `clips[].name` | 游戏播放时使用的名称。唯一，1–64 个字符。 |
| `duration` | 秒，0.05–600。 |
| `loop` | 循环动作在开始处结束，接缝会被平滑。 |
| `settle` | `true`（默认）：单次动作回到静止姿势。`false`：停在最后一个姿势（摔倒、死亡、交给另一段动作的姿势）。 |
| `startsAtRest` | 动作有意不从静止姿势开始时设为 `false`（例如从跨步中段开始的跑步循环）。 |
| `intensity` | 缩放动作的所有偏移，大于 0 且不超过 4。 |
| `units` | `height`（默认）：`x`/`y` 是高度的比例。`world`：世界单位。 |
| `preset` | 从预设的关键帧开始；动作自身的关键帧追加在后面。 |
| `keys[]` | `at`（时长的 0–1）或 `time`（秒）；角色语义名或骨骼的 `pose`；`ease`；`events`。 |
| `pose` 通道 | `rotate`（角度，按 Spine 显示的逆时针方向）、`x`、`y`、`scale`、`scaleX`、`scaleY`（相对 1 的偏移）。 |
| `ease` | 决定进入该关键帧的方式：`smooth`（默认）、`linear`、`stepped`、`in`、`out`、`sharp`。 |
| `slots` | 附件切换：`{slot: [{at, attachment}]}`；`null` 隐藏插槽。 |
| `events` | 关键帧使用的事件名；未定义的名称会自动定义。 |
| `headYaw` | 不需要新美术的小幅转头（见下文）。 |

每个通道都是独立的时间轴：关键帧只写它提到的通道，因此只移动 `x` 的关键帧不会影响 `y` 自己的关键帧。通道默认从静止值开始，除非第一个关键帧另有设置。平滑关键帧在经过的关键帧处保持切线连续，在运动折返处切线为零，因此不会过冲。

## 编写姿势

先在游戏需要的时机上摆出每段动作的极限姿势——接触、压缩、释放、最高点——再补上之前的预备和之后的跟随。头发、衣物和手持物品比身体晚几帧，并以较小的回弹收住。保持肘和膝向可弯曲的方向弯，着地的脚保持不动。在镜头距离下并排比较每段动作最容易辨认的一帧：如果两段动作看起来相似，就把它们的姿势拉开。

## 预设

`node scripts/bin/motionforge.mjs presets` 列出预设。每个预设都是数据——`{description, roles, duration, loop?, keys}`——写在 `body`、`head`、`arm` 和 `wrist` 这些语义名上；骨架没有映射的语义名会被跳过。它们是可以复制修改的起点。

## 小幅转头

`headYaw` 把头部像素投影到一个浅曲面上，不需要新美术就能转几度：`slots`、`center`、`radii`、`depth`、`nose`（`center`、`radii`、`depth`）、`focalLength`、`neckFade` `[开始, 结束]`、`grid`、`inspectionAngle`，以及每段动作的 `angles`，格式为 `[[时间, 角度], …]`，以 0 开始和结束。坐标使用原画坐标。会露出另一侧的转动需要新美术作为替换贴图。

## 直接编写 Spine 时间轴

带有 `animations`（Spine 4.x JSON 时间轴）的 `motion-plan.json` 会被原样使用。时间单位为秒，旋转为角度，y 轴朝上；曲线为 `"stepped"` 或每个通道四个数（`cx1, cy1, cx2, cy2`，即绝对时间和绝对数值）。构建会统计每条轨道的关键帧数，并标出密集、间隔均匀且没有曲线的轨道：烘焙出来的动作很难修改。
