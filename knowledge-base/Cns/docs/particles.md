# 2D 粒子

[English](../../en/docs/particles.md) | 简体中文

`@egret/engine/particles` 生成粒子流——火焰、烟雾、火花、飘落的花瓣、尘埃——每一股都在共享渲染器上以一张纹理绘制为一个网格。它没有自己的时钟：游戏每帧调用一次 `update(seconds)`。它是可选入口：不导入它的游戏不会加载其中任何代码。

**验证了什么，没有验证什么。** 发射器在 Node 中的真实引擎上用租用的纹理验证，[示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/particles/README.zh-CN.md)在无头 Chromium 和软件 WebGL2 中验证，并从画布读取颜色。没有运行硬件 GPU 或手机，也没有测量帧率。见[实际运行了什么](#实际运行了什么)。

## 用法

```js
import { createParticleEmitter } from '@egret/engine/particles';

const fire = scope.use(createParticleEmitter({
  texture: dotLease, rate: 90, lifetime: [0.6, 1.1], speed: [30, 70], angle: [250, 290],
  gravity: { x: 0, y: -40 }, size: 18, endScale: 0.2, startColor: 0xffd34d, endColor: 0xd23a1e, endAlpha: 0,
  shape: { kind: 'rectangle', width: 44, height: 6 },
}));
world.addChild(fire.display);
fire.x = 140; fire.y = 182;

function frame(seconds) { fire.update(seconds); engine.renderSharedFrame(frameOptions); }
```

范围可以是一个数字，也可以是两个数字，每个粒子在两者之间均匀地取值。

| 选项 | 含义 | 默认值 |
| --- | --- | --- |
| `texture` | 租用的纹理：整张纹理就是每个粒子的图像 | — |
| `maxParticles` | 同时存活的最大数量，最多 16384；超出的计为被拒绝 | 512 |
| `rate`、`running`、`duration` | 运行时每秒产生的粒子数；是否一开始就运行；运行多少秒后自动停止 | 50、true、无 |
| `lifetime`、`speed`、`angle` | 粒子存活的秒数；每秒移动的单位数；出发方向的角度，0 向右、90 向下 | 1、100、0 到 360 |
| `gravity`、`drag` | 每秒增加的速度（单位每秒）；每秒损失的速度比例，与步长无关 | 无、0 |
| `size`、`startScale`、`endScale` | 缩放为 1 时的宽高；出生和消亡时的缩放 | 8、1、1 |
| `startAlpha`、`endAlpha`、`startColor`、`endColor` | 出生和消亡时的透明度和着色 | 1、0、白色、白色 |
| `rotation`、`spin` | 出生时的旋转角度，以及每秒旋转的角度 | 0、0 |
| `alignToDirection` | 是否让每个粒子出生时朝向它的出发方向，即初速度的方向，并把 `rotation` 作为偏移加上：向右绘制的拖尾或箭头因此沿运动路径指向前方。速度为负时朝向 `angle` 的反方向；`spin` 仍从这里继续转动 | false |
| `shape` | 粒子在发射器周围出生的位置：`point` 点、指定宽高的 `rectangle` 矩形，或指定半径的 `circle` 圆（在面积内或仅在 `edge` 边缘上） | 点 |
| `seed` | 同样的种子在同样的更新下产生同样的粒子 | 1 |
| `blendMode` | 粒子与下面内容的混合方式：`'normal'`、`'add'`（光晕、火花、火焰）、`'multiply'`、`'screen'` 或 `'erase'`，与 `DisplayObject.blendMode` 相同；等同于设置 `emitter.display.blendMode` | `'normal'` |

`x` 和 `y` 是发射器在其显示对象内的位置；发射器移动时，粒子停留在出生的位置。另有 `start()`、`stop()`（存活的粒子会走完自己的一生）、`burst(count)`、`burstAtMany(sites)`、`clear()`、`alive`、`snapshot()` 和 `particles()`（所有存活的粒子，供检查和工具使用）。

### 粒子何时、在何处出生

运行中的发射器每秒应产生 `rate` 个粒子，一次更新发射在其步长内到期的粒子，每个粒子都有自己的出生时刻：本次运行的第 k 个粒子在开始后 k / `rate` 秒到期，与步长无关。在步长中途到期的粒子就在那一刻出生；到步长结束时，它的年龄等于该步剩余的时间，并已在自身速度、重力和阻力作用下运动了这段时间；寿命短于这段时间的粒子计为已出生，但从不存活。因此低帧率下的一个长步长留下的年龄分布与许多短步长相同，而不是同一位置上一团同龄的粒子。由于出生时刻只由速率和时间决定，同样的种子在每秒 10 次和 60 次更新下按同样的顺序产生同样的粒子；没有重力和阻力时，它们的年龄和位置都相同。重力和阻力仍按每次更新施加一次，所以在它们作用下，位置与步长略有关系，这对所有已存活的粒子也一样。超过 `maxParticles` 时，保留该步中先出生的粒子，其余的被拒绝。设置了 `duration` 时，只有步长中结束之前的那部分会发射。

在两次更新之间移动的发射器，会把一步中的粒子沿着从上一次更新时的位置到当前位置的直线排开，每个粒子位于其出生时刻发射器所在的位置，因此快速移动的发射器留下均匀的粒子流，而不是在每个更新位置各留一团。发射器创建后、从停止状态启动后或被清空后的第一次更新没有上一个位置，粒子都在发射器当前位置周围出生：要把运行中的发射器移到别处而不在中间留下粒子流，可以先清空它，或者先停止、移动再启动。`burst(count)` 和 `burstAtMany(sites)` 在给出的位置立即产生全新的粒子。

发射器在两次更新之间保留用来构建网格的数组，每次更新时重新写入；存活粒子超过数组容量时，数组会增长，最多到 `maxParticles`。网格几何从这些数组复制，因此之前发布的几何保持原值。拖尾也以同样方式保留其数组。

当同一次更新中有多个特效使用同一个发射器时（例如一群角色同时消失），可使用 `burstAtMany([{ x, y, count }, ...])`。对有效的批次，它按数组顺序发射，与逐点设置 `x`、`y` 并调用 `burst(count)` 一致，包括有种子的随机序列、存活粒子上限和被拒绝的数量。它先校验并快照所有发射点，再改变发射器；每个批次最多 16384 个发射点，合计最多请求 1048576 个粒子。坐标必须为有限数，每个数量都必须为非负安全整数。无效批次抛出 `PARTICLE_OPTIONS_INVALID`。活动发射器收到空数组时不执行任何操作；已销毁的发射器收到有效数组时抛出 `PARTICLE_CLOSED`。数量为零的点也会设置发射位置。非空批次成功返回时，最终位置和完整网格已立即就绪：只构建一次网格，不需要等待下一次更新。

发射器按交给它的秒数推进。要让它在 Engine 时钟的[时间倍率](游戏时间核心契约.md#时间倍率)下与游戏其他部分一起变慢和停住，请在时钟回调中更新它：`engine.clock.onTick(scope, tick => { fire.update(tick.deltaSeconds); return undefined; })`。

粒子的颜色和透明度是其顶点颜色，渲染器把它与纹理相乘。颜色按所见颜色给出，并转换为渲染器使用的线性光照，所以白色纹理显示为所给的颜色。普通混合下，重叠的火焰只与其中最亮的一样亮；给 `blendMode: 'add'` 后，重叠处会叠加变亮，火焰和火花应当如此。

## 拖尾

`createTrail2D` 生成跟随一个移动点的条带：刀光、彗尾或冲刺留下的痕迹。它和发射器一样没有自己的时钟，由 `update(seconds)` 让各点老化并绘制条带。

```js
import { createTrail2D } from '@egret/engine/particles';

const streak = scope.use(createTrail2D({
  texture: glowLease, lifetime: 0.35, startWidth: 18, endWidth: 0, startAlpha: 0.9, endAlpha: 0,
  startColor: 0xbfe8ff, endColor: 0x3a6cff, blendMode: 'add', target: blade,
}));
world.addChild(streak.display);

function frame(seconds) { streak.update(seconds); engine.renderSharedFrame(frameOptions); }
```

| 选项 | 含义 | 默认值 |
| --- | --- | --- |
| `texture` | 沿条带铺设的租用纹理，从头到尾拉伸一次，纹理的高度横跨条带。不给时条带是按着色绘制的普通形状 | 无 |
| `lifetime` | 条带上每个点存活的秒数 | 0.5 |
| `startWidth`、`endWidth` | 刚放下的点处与即将消亡的点处的宽度 | 16、0 |
| `startAlpha`、`endAlpha`、`startColor`、`endColor` | 这两处的透明度和着色 | 1、0、白色、白色 |
| `minDistance` | 头部离最新的点移动多远才放下下一个点 | 4 |
| `maxPoints` | 最多保留的点数，2 到 4096；再放下一个点时最旧的点让位 | 256 |
| `target` | 头部在每次更新时跟随其原点的显示对象，坐标为 `display` 中的坐标。目标被销毁后不再跟随 | 无 |
| `emitting` | 一开始是否放下点 | true |
| `blendMode` | 与发射器相同 | `'normal'` |

没有目标时，用 `moveTo(x, y)` 移动头部，`x` 和 `y` 读取头部位置。拖尾放点期间，头部离最新的点达到 `minDistance` 时，就在头部所在处放下一个点。宽度、透明度和着色按点的年龄从头到尾变化：刚放下的点取起始值，生命将尽的点取结束值，因此停止的拖尾会随着点的消亡变细并淡出。头部本身画在它所在的位置，位于两次放点之间。`stop()` 不再放点，已放下的点活完各自的生命；`start()` 重新放点；`clear()` 一次移除所有点。`points()` 从最新到最旧给出每个点及其 0 到 1 的年龄，`snapshot()` 给出保留的点数、放下过的点数、是否在放点以及它的时间。

有纹理时，条带是该纹理上的一个 `Mesh2D`，每次更新按每点两个顶点重新构建；顶点颜色是渲染器线性光下的着色，透明度原样使用，与粒子相同。每个点处的两条边与条带的走向垂直，不做斜接，所以急转处条带会变窄。没有纹理时，条带是一个 `Sprite`，其图形在每两个点之间填充一个四边形，取其中点的着色和透明度。点少于两个时，两种条带都会隐藏并保留。

拖尾借用纹理租约，从不释放它：先销毁拖尾，再释放租约。`dispose()` 移除网格或精灵以及显示对象，此后拖尾对 `stop()` 和 `dispose()` 以外的调用都以 `PARTICLE_CLOSED` 拒绝。拖尾抛出的错误代码与发射器相同。

## 错误

| 代码 | 何时出现 |
| --- | --- |
| `PARTICLE_OPTIONS_INVALID` | 某个选项或参数不在允许范围内 |
| `PARTICLE_CLOSED` | 发射器已被销毁 |
| `PARTICLE_CLEANUP_FAILED` | 释放网格时失败 |

## 实际运行了什么

| 内容 | 环境 | 结果 |
| --- | --- | --- |
| 跨多次更新的按速率发射、生命周期、存活上限、任意步长下的重力和阻力运动、粒子出生和消亡时的属性、逐个角点比对的网格、形状、种子、持续时间、销毁、选项边界、严格 TypeScript 使用方（含五处被拒绝的误用）以及导出 | Node，[`tests/gameplay/particles.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/gameplay/particles.test.mjs) | 13 个用例 |
| 批量发射：已有粒子且达到上限时的 48 个发射点、同步发布一次且所有几何通道完全一致、后续运动及发射、无效输入和边界；新增两处严格类型拒绝 | Node，`tests/gameplay/particles.test.mjs` | 新增 3 个用例；当时的版本粒子测试共 17 个通过 |
| Engine 7.1.0 的 `alignToDirection`：向下、向后发射和带自转的粒子的朝向，64 个有种子的粒子各自朝向自己的速度，且位置和速度与不对齐时相同，网格按该角度旋转绘制，非布尔值被拒绝 | Node，`tests/gameplay/particles.test.mjs` | 新增 1 个用例；粒子测试共 18 个通过 |
| Engine 7.1.1 步长内的发射：有种子的发射器在每秒 10 次和 60 次更新下的年龄和位置，逐个与到期时刻比对；在重力和阻力下年龄相同、到发射器距离的分布相同，且环与环之间没有空隙；移动的发射器在两种速率下都沿路径排开粒子，而创建、清空或启动后的第一次更新不沿路径排开；步长内到期的粒子与当时爆发并在剩余时间内更新的粒子相同；在步长内结束的寿命、在步长内结束的持续时间以及存活上限 | Node，`tests/gameplay/particles.test.mjs` | 新增 4 个用例，在原发射器上均失败；粒子测试共 23 个通过 |
| Engine 7.1.1 保留的数组：在数量升至存活上限又降为零的 40 次更新中，每次更新的网格与 `particles()` 逐个四边形比对，且之前发布的几何之后保持不变；拖尾在 260 次更新中与 `points()` 及头部比对，结论相同。这些用例表明输出不变；不再每次更新创建数组这一点来自源码审阅，没有测量时间、分配或内存 | Node，`tests/gameplay/particles.test.mjs`、`tests/gameplay/trail2d.test.mjs` | 各新增 1 个用例，在原代码上同样通过；拖尾测试共 10 个通过 |
| 把构建后模块中的每个比较、布尔和逻辑运算符逐个改掉（早期实现，尚无批量 API） | Node | 122 处改动，全部被发现 |
| 示例：第一帧、同样步进下同样燃烧的火盆、飘落的花瓣、点击处的火花、熄灭后重新点燃的火焰、真实时间、手机配置下的轻触 | 无头 Chromium 153，软件 WebGL2 | 7 个场景 |
| 拖尾：按距离放点、点的年龄与消亡、最旧的点让位、头尾处逐个顶点比对的网格、沿条带的图像、普通条带、跟随显示对象、销毁与租约、被拒绝的选项、通过公共 Engine 捕获的一帧，以及严格 TypeScript 使用方（含五处被拒绝的误用） | Node，[`tests/gameplay/trail2d.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/gameplay/trail2d.test.mjs) | 9 个用例 |
| 硬件 GPU、真实手机、每帧数千个粒子的开销、一次更新所需的时间或内存、浏览器中的步长内发射、浏览器中的拖尾 | — | 未运行 |

## 不在本次范围内

- 粒子生命周期内播放精灵表的帧；会碰撞的粒子；沿路径移动的发射器。
- 图像沿长度重复的拖尾；斜接或圆角的连接；在点之间按曲线绘制的拖尾。
