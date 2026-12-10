# 2D 碰撞与简单物理

[English](../../en/docs/physics-2d.md) | 简体中文

`@egret/engine/physics2d` 是一个小型 2D 刚体世界：圆、矩形和凸多边形会下落、弹起、滑动并静止下来，按质量互相推开，在开始接触和结束接触时发出通知，还可以查询某个点、某个矩形内或某条射线上有什么。角色可以用 `moveAndSlide` 移动，碰到墙会沿墙滑动而不会穿过去；瓦片地图的实心格子会合并成少量静态矩形。它没有自己的时钟：游戏每帧调用一次 `step(seconds)`，世界按这段时间能容纳的固定步数推进。它是可选入口：不导入它的游戏不会加载其中任何代码。

**验证了什么，没有验证什么。** 世界在 Node 中验证，[示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/physics-2d/README.zh-CN.md)在无头 Chromium 和软件 WebGL2 中验证，并从画布读取颜色。没有运行硬件 GPU 或手机，也没有测量帧率。见[实际运行了什么](#实际运行了什么)。

## 用法

```js
import { createPhysicsWorld } from '@egret/engine/physics2d';

const world = scope.use(createPhysicsWorld({ gravity: { x: 0, y: 600 } }));
world.addTileColliders({ columns: 32, rows: 18, tileWidth: 16, tileHeight: 16, solid: (column, row) => map.solidAt(column, row) });
const stone = world.addBody({ shape: { kind: 'circle', radius: 8 }, x: 200, y: 40, restitution: 0.4, display: stoneView });
const hero = world.addBody({ kind: 'kinematic', shape: { kind: 'box', width: 16, height: 16 }, x: 60, y: 200, display: heroView });
const pond = world.addBody({ kind: 'static', shape: { kind: 'box', width: 90, height: 30 }, x: 120, y: 240, sensor: true });
world.onContact(contact => { if (contact.sensor) splash(contact.type); });

function frame(seconds) {
  world.moveAndSlide(hero, input.x * 140 * seconds, input.y * 140 * seconds);
  world.step(seconds);
  engine.renderSharedFrame(frameOptions);
}
```

| 世界选项 | 含义 | 默认值 |
| --- | --- | --- |
| `gravity` | 作用于动态刚体的加速度，单位/秒² | `{ x: 0, y: 0 }` |
| `fixedStep`、`maxSteps` | 一步的秒数，最大 1；一次 `step` 最多走的步数，最大 120——超出的剩余时间直接丢弃 | 1/60、8 |
| `iterations` | 每步对接触速度求解的轮数，1 到 64：越多，堆叠越快稳定 | 8 |
| `bounceThreshold` | 相遇速度（单位/秒）低于它时不反弹，使静止的东西保持静止 | 重力在一步内产生的速度的两倍，至少为 1 |
| `cellSize`、`maxBodies` | 用于寻找可能相交的刚体对的网格单元大小；刚体数量上限，最大 65,536 | 64、4,096 |

| 刚体选项 | 含义 | 默认值 |
| --- | --- | --- |
| `kind` | `dynamic`（受重力、力和接触影响）、`kinematic`（只按自身速度移动，会推开动态刚体）或 `static` | `dynamic` |
| `shape` | `{ kind: 'circle', radius }`、`{ kind: 'box', width, height }` 或 `{ kind: 'polygon', points }`——围绕刚体位置的凸多边形，3 到 64 个顶点，顺时针逆时针均可 | — |
| `x`、`y`、`angle`、`vx`、`vy` | 位置（圆或矩形的中心）、旋转角度（度）、速度 | 0 |
| `density` | 质量等于面积乘以密度 | 1 |
| `restitution`、`friction` | 0 到 1：接触后弹回的程度，取两者中较大的；0 及以上：摩擦，两者合成为 `sqrt(a × b)` | 0、0.3 |
| `gravityScale`、`layer`、`mask` | 受重力影响的倍数；两个刚体只有在各自的层都在对方的掩码中时才会接触 | 1、1、全部 |
| `sensor`、`display`、`data` | 传感器只接收接触通知，不推任何东西；添加刚体时以及每步之后同步到刚体位置和角度（以父容器的单位）的显示对象，它被销毁时刚体随之移除；游戏自己的任意数据 | false |

刚体上可读写 `x`、`y`、`angle`、`vx`、`vy`、`restitution`、`friction`、`gravityScale`、`layer` 和 `mask`，并有 `applyImpulse(x, y)`、`applyForce(x, y)`（作用于下一步）、`bounds()`、`mass`、`state` 和 `data`。世界有 `addBody`、`removeBody`（该刚体的接触会结束并发出通知）、`addTileColliders(grid)`（实心格子先横向、再向下合并，返回静态矩形）、`step(seconds)`（返回实际走的步数）、`onContact(listener)`（返回一个取消监听的函数）、`queryPoint(x, y, mask?)`、`queryRect(rect, mask?)`、`raycast(from, to, mask?)`（线段上遇到的第一个实体刚体，以及交点、法线和比例；传感器不参与，起点在刚体内部的射线不算碰到它）、`moveAndSlide(body, dx, dy)`（先横向再纵向，每进入一个静态或运动学刚体就被推回，按不超过刚体一半大小分段移动，并返回滑过的法线）、`snapshot()` 和 `dispose()`（进行中的接触都会结束并发出通知）。接触在每步之后按两个刚体的 id 顺序通知开始和结束；边缘相贴也算接触，所以并排的两个矩形处于接触状态。

**刚体在哪里接触。** Engine 7.1.0 新增接触点。`contact.pointCount` 为 1，或在一个刚体的边贴着另一个刚体的边时为 2；`contact.points` 以世界单位给出这些点，每个点都位于沿法线方向重叠深度的一半处，与法线取自同一时刻。放在地面上的箱子在两个底角处接触，球在一个点接触；结束的接触给出两者最后接触的位置。`queryPointHits(x, y, mask?)` 和 `queryRectHits(rect, mask?)` 按与 `queryPoint`、`queryRect` 相同的顺序找到相同的刚体，并为每个刚体给出 `body`、`shape`、一个 `point`，以及离开该形状的最短路径：单位向量 `normal` 和距离 `depth`。对点查询，`point` 就是给出的点，离开路径是该点的；对矩形查询，`point` 是矩形与形状接触的位置，位于两者重叠的一半处，离开路径是矩形的。`queryPoint`、`queryRect` 和 `raycast` 的结果保持不变。

世界按交给它的秒数推进。要让它在 Engine 时钟的[时间倍率](游戏时间核心契约.md#时间倍率)下与游戏其他部分一起变慢和停住，请在时钟回调中推进它：`engine.clock.onTick(scope, tick => { world.step(tick.deltaSeconds); return undefined; })`。快进时每个 tick 都不超过 `maxDeltaSeconds`，但一次 `step` 处理不完的时间仍按 `maxSteps` 放弃。

刚体不会自己旋转：接触只沿法线推，没有角速度，所以被撞到角的箱子会滑走而不会翻倒。要转动刚体，直接设置它的 `angle`。刚体对先用网格筛选，再用分离轴判断；体积小、速度快的刚体可能在一步内穿过很薄的墙，所以要让每步的位移小于最薄的墙，或者用 `moveAndSlide` 移动它。

**改变种类。** `body.setKind('dynamic')` 让原本被托住的刚体——绳上的重物、架子上的箱子——从原地开始下落，接触、关节和 `data` 都保留；`setKind('static')` 让它停在原地，`'kinematic'` 让它只按自己的速度移动。变成 dynamic 的刚体按添加时的密度得到质量。

**关节。** `world.addJoint({ kind, a, b })` 连接两个刚体；用 `point` 代替 `b` 时，把 `a` 拴在世界中的一个点上。`'distance'` 关节让两个锚点保持一个 `length`，像一根杆；`'rope'` 让它们不超过这个距离，但可以靠近，像一根绳。长度默认取添加时两锚点的距离，之后可以修改，例如收绳。`anchorA`、`anchorB` 把关节放在离刚体中心的某处，随刚体的 `angle` 转动；`stiffness` 小于 1 时 distance 关节变软。长度为 0 的 distance 关节就是一枚钉子。`joint.distance()` 是两锚点当前的距离；`world.removeJoint(joint)` 剪断它，移除任一刚体时它也随之移除。

```js
const weight = world.addBody({ shape: { kind: 'circle', radius: 12 }, x: 400, y: 160 });
const rope = world.addJoint({ kind: 'rope', a: weight, point: { x: 400, y: 40 } });
// 弹丸的路径穿过了绳子：
world.removeJoint(rope);
```

关节沿直线拉动刚体，不会让它转动：单摆的摆锤会摆动，但钉在一点上的木板不会倾斜。

**接触监听器里能做什么。** 接触在所属的那一步完成后才通知。监听器可以添加、移除刚体和关节，推动刚体，改变它们的种类；改动从下一步开始生效，被移除的刚体会立即通知它的接触结束。监听器里不能调用 `step`，否则以 `PHYSICS_STEP_REENTRANT` 拒绝。一次 `step` 可能走好几个固定步，每一步的接触都在下一步开始之前通知完。

**每个开始都有结束。** 为每个接触保存状态的监听器（例如记录哪些东西站在平台上）收到过某个接触的开始，就一定会收到它的结束：两个刚体分开时、任一刚体被移除时、任一刚体的显示对象被销毁时，以及世界被释放时。Engine 7.1.1 新增后两种情况，以及下面关于接触在通知过程中结束的规则。

- `dispose()` 按两个刚体的 id 顺序，把每个进行中的接触的结束通知给当时的监听器；每个结束给出两者最后接触的位置。通知这些结束时世界已经关闭：`state` 为 `'closed'`，刚体和关节都已移除，`step`、`addBody` 和 `onContact` 以 `PHYSICS_CLOSED` 拒绝。之后放开所有监听器，不再通知任何东西。作用域按取得的相反顺序释放它拥有的对象，所以先于显示对象交给作用域的世界会在它们之后释放：收到这些结束的监听器不应再使用同一作用域已经销毁的显示对象。
- 释放了世界的监听器之后不再通知任何开始：它之后的监听器不会收到它正在收到的那个接触，尚未开始的接触也不再开始。那次通知还没发出的结束会通知给所有监听器，然后是进行中的接触的结束，都在调用它的那次通知完成之后发出。
- 在开始的通知过程中结束的接触——某个监听器移除了它的一个刚体，例如金币一被碰到就拿走——不再作为开始通知给该监听器之后的监听器，它的结束也只通知给收到过它开始的监听器。
- 在接触进行中才添加的监听器会收到它的结束而没有收到开始：对于自己没有保存状态的一对刚体，结束可以直接忽略。

**被销毁的显示对象。** 刚体的显示对象被销毁时——单独销毁、随所在的容器销毁，或随作用域销毁——刚体连同它的关节一起被移除，它的接触结束，像 `removeBody` 那样发出通知。世界只在走步时查看刚体的显示对象：每个固定步之前一次，`step` 放置显示对象之前再一次。在两次更新之间销毁的显示对象，会在下一次 `step` 开始时带走它的刚体，即使这次不走任何固定步；由接触监听器销毁的，在本次更新的下一个固定步之前带走。在此之前刚体仍在世界中，查询仍能找到它。显示对象被销毁时不会通知任何人，所以世界读取它的 `isDisposed`。

**抛出异常的监听器。** 接触监听器抛出的异常不会中断任何东西：其他监听器照常收到通知，本次更新的每个固定步都会走完，显示对象也会放好；之后 `step` 抛出 `PHYSICS_LISTENER_FAILED`，第一个异常作为 `cause`，其余异常按抛出顺序放在 `cleanupErrors` 中。`removeBody` 和 `dispose` 也同样在刚体或世界移除之后抛出它。Engine 7.1.1 之前，抛出异常的监听器会在它那一步之后结束本次更新，显示对象停在原处。

**显示对象与世界的单位。** 刚体把显示对象的 `x`、`y` 和 `rotation` 设为自己的位置和角度，而这些值处在显示对象父容器的坐标中：世界的单位就是父容器的单位。同一个世界的显示对象应放在同一个容器里，或放在摆放方式相同的容器里。被缩放、旋转或移动的容器——就像 [2D 相机](camera-2d.md)对它的世界容器所做的那样——会让整个世界一起被缩放、旋转或移动，刚体之间仍然一致。父容器摆放方式不同的显示对象，显示出的位置与世界中刚体的位置不符。横向和纵向缩放不同的父容器会拉伸画面，但不会拉伸形状；显示对象自身的 `scaleX` 和 `scaleY` 也不会改变刚体的形状。查询和射线使用世界的单位：舞台上的点要先用 `container.globalToLocal(x, y)` 换算到容器中。世界不会拒绝或报告被缩放的父容器：父容器的变换在刚体添加之后仍可能改变，而横纵等比缩放的父容器（例如相机缩放时）正是游戏应有的用法。

## 错误

| 代码 | 触发时机 |
| --- | --- |
| `PHYSICS_OPTIONS_INVALID` | 某个选项或参数不合法 |
| `PHYSICS_BODY_LIMIT` | 世界中已有 `maxBodies` 个刚体 |
| `PHYSICS_BODY_INVALID` | 刚体不属于这个世界，或已被移除 |
| `PHYSICS_JOINT_INVALID` | 关节不属于这个世界，或已被移除 |
| `PHYSICS_STEP_REENTRANT` | 在接触监听器里（也就是一步之中）调用了 `step` |
| `PHYSICS_LISTENER_FAILED` | 某个接触监听器在 `step`、`removeBody` 或 `dispose` 中抛出异常；其他监听器会先收到通知，工作也会完成，第一个异常作为原因，其余放在 `cleanupErrors` 中 |
| `PHYSICS_CLOSED` | 世界已被释放 |

## 实际运行了什么

| 内容 | 环境 | 结果 |
| --- | --- | --- |
| 选项、不均匀更新下的固定步长、下落与静止、弹跳以及低于阈值后静止、不同质量间的动量、斜坡上的摩擦、旋转的形状与多边形、射线在边缘和端点处的结果、接触的开始与结束及其顺序、层与掩码、传感器、运动学刚体、沿墙滑动、网格碰撞体合并、显示对象跟随刚体、堆叠稳定、抛出异常的监听器、释放、严格模式 TypeScript 使用方及五种被拒绝的误用、导出、钉住的单摆、先松后紧并能收绳和剪断的绳子、杆连成的链、随刚体转动的锚点、保留接触的种类变化，以及在监听器里移除刚体、推动另一刚体并被拒绝调用 step | Node，[`tests/gameplay/physics-2d.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/gameplay/physics-2d.test.mjs) | 26 个用例 |
| Engine 7.1.0：远离原点处以世界单位表示的地面上箱子的接触点、球、以角着地的箱子、两个圆、传感器和结束的接触；点查询和矩形查询的命中及其形状、点、法线和深度，掩码、拒绝，以及原有查询结果不变；在一步之中和 `removeBody` 期间释放世界的监听器 | Node，`tests/gameplay/physics-2d.test.mjs` | 新增 3 个用例；共 29 个用例通过 |
| Engine 7.1.1：`dispose` 发出的结束、它们的顺序、通知期间已关闭的世界、之后不再通知，以及在结束时抛出异常的监听器；一被碰到就拿走的金币，其结束只通知给收到过开始的监听器；在一步之中和 `removeBody` 期间释放的世界及尚未发出的结束；显示对象被销毁的刚体——单独销毁、随容器销毁、在三步的更新中由监听器销毁——连同其关节；在三步中的两步抛出异常的监听器，每一步都走完、显示对象放好、两个异常都抛出；放大两倍的父容器下的显示对象，以及从舞台坐标出发的查询 | Node，`tests/gameplay/physics-2d.test.mjs` | 新增 5 个用例，修改 2 个（PH15 和 PH29 改为预期释放时的结束）；共 34 个用例通过；修复对应的 4 个用例和修改的 2 个用例在修复前的代码上失败 |
| 逐一改动两个构建产物模块中的每个比较、布尔、逻辑和算术运算符（在加入关节和种类切换之前） | Node | 改动 452 处，捕获 397 处；其余改动不产生可观察的差异——两边相等时边界取哪一侧、让已收敛的循环多跑一轮、重复的检查 |
| 示例：由网格生成的大厅、射线、按键移动的弟子会停在墙边并沿平台滑动、停在平台上的石头、沿斜坡滑下的石头、在池塘中弹跳并点亮池塘的石头、点击和按钮投下的石头稳定下来且互不穿透、实时键盘输入、手机配置下的点按 | 无头 Chromium 153，软件 WebGL2 | 7 个场景 |
| 硬件 GPU、真实手机、每帧数千个刚体的开销 | — | 未运行 |

## 不在本次范围内

- 刚体自行旋转（角速度、力矩、转动惯量），因此也没有能让所连物体转动的铰链（例如跷跷板）；关节只有 distance 和 rope；快速刚体的连续碰撞检测；凹形状（只能拆成多个刚体）；`moveAndSlide` 中的斜坡和单向平台。
