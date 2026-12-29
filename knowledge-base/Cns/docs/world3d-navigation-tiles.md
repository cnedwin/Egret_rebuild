# 大世界的导航

[English](../../en/docs/world3d-navigation-tiles.md) | 简体中文

`createTiledNavMesh3D` 把写实开放世界里能走的地面分成一格一格来保存。格子在玩家周围建好，走远了就丢掉。放下、移动或拿走一个障碍物时，只重建它碰到的那几格，路径会绕开它。这些工作放在后台线程里做；没有后台线程时，在主线程里每帧做一小段，结果相同。

关卡很小、从不变化、能走的面又是手工建好的，请改用 `createNavMesh3D`：它直接使用这些面，不需要构建。

## 最短用法

```js
import { createTiledNavMesh3D, createTiledNavCrowd3D } from '@egret/engine/world3d';

const navMesh = createTiledNavMesh3D({ agentRadius: 0.4, agentHeight: 1.8, loadRadius: 100 });
navMesh.addHeightField(heightField);                   // 地形
navMesh.addObject(village);                            // 节点下的所有网格，按现在的位置
navMesh.addObject(trees, { walkable: false });         // 只挡路，不能站上去

const crowd = createTiledNavCrowd3D(navMesh);
const guard = crowd.addAgent({ position: [0, 0, 0], speed: 2, node: guardNode, turnSpeed: 8 });
guard.setTarget([40, 0, 12]);

app.onUpdate(dt => {
  navMesh.update(player.position);                     // 每帧一次，给出要在哪里周围留格子
  crowd.update(dt);
});
```

在加载画面后面，每帧调用 `navMesh.update(player.position, 16)`，直到 `navMesh.settled` 为 true；也可以一边继续更新，一边等待 `navMesh.whenLoaded()`。

## 后台线程

后台脚本一共两行：

```js
import { serveNavigation3D } from '@egret/engine/world3d';
serveNavigation3D(self);
```

```js
const worker = new Worker(new URL('./navigation-worker.js', import.meta.url), { type: 'module' });
const navMesh = createTiledNavMesh3D({ port: worker, loadRadius: 100 });
```

页面里的 import map 对后台线程不起作用。没有打包工具时，让后台脚本直接引用引擎入口对应的文件 `packages/engine/dist/rendering/world3d/index.js`，它里面没有用裸名字的引用。

页面从不等后台线程。`findPath`、`findNearest`、`isWalkable`、`raycast` 和 `moveAlong` 用页面自己手里的格子立刻回答；`requestPath` 和群体在后台寻路。后台线程在 `portTimeoutMs`（5,000）毫秒内没有第一次回应时，例如页面的安全策略不允许它启动，网格会自己接手做，通知 `onError`，`stats.mode` 从 `'worker'` 变成 `'main'`。结束后台线程由调用方负责：`navMesh.dispose(); worker.terminate()`。一个后台线程同一时间只为一张网格工作；同时用第二张网格，要另开一个后台线程。`dispose` 之后，这个线程可以交给下一张网格。

没有后台线程时，每帧仍然只用半毫秒，但障碍物生效会变慢：在两公里的例子里，中位 0.3 秒，最慢 0.8 秒；有后台线程时是 17 毫秒和 44 毫秒。嫌慢就调大 `frameBudgetMs`。

## 障碍物和改动

```js
const cart = navMesh.addObstacle({ shape: 'box', position: [4, 1, 0], size: [2, 2, 4], yaw: 0.3 });
cart.move(6, 1, 0, 0.3);
cart.remove();

const rock = navMesh.addGeometry(rockGeometry, { matrix: rockNode.matrixWorld, walkable: false });
rock.remove();
```

改动之后用 `requestPath` 要的路径，一定算进了那次改动。`findPath` 按格子现在的样子回答；必须看到某次改动时，先等待 `whenChangesApplied()`。手里已有的路径用 `isPathClear(path)` 检查。群体里的角色会在路径经过的格子变化时自己重新寻路；被障碍物压住的角色会走到最近的地面上。

高出地面不超过 `stepHeight` 的障碍物会被直接走过去，不会绕开，写了 `walkable: false` 也一样。必须绕开的矮东西，在这里要加得比看上去更高。

场景里的实例不会被自动读取：用同一个几何体和每个实例的矩阵逐个添加。几何体只发送和保存一份。

## 跳跃、梯子和传送

```js
const gap = navMesh.addLink({ from: [3, 0, 0], to: [7, 0, 0], type: 'jump', cost: 6 });
navMesh.addLink({ from: [10, 0, 2], to: [10, 5, 1], type: 'ladder', bidirectional: true });

const path = navMesh.findPath(start, end, { abilities: ['jump'] });
for (const { at, link, reversed } of path.links) console.log(link.type, path.points[at], path.points[at + 1]);
gap.enabled = false;
```

- `cost` 按步行距离计价，默认等于连接的长度。便宜的传送点即使要先往反方向走，也会被用上。
- `abilities` 列出角色会什么。不写时所有连接都能用；空数组表示一个都不能用。连接的 `ability` 默认等于它的 `type`。
- 一端附近没有加载的地面，或者被障碍物盖住时，`attached` 为 false；条件恢复后会自己接上。`snapDistance` 是端点最多可以离地面多远，不能超过两格。

群体把角色带到连接处，然后调用 `onLinkStart`。返回 true 就是由游戏接管这个角色：

```js
crowd.onLinkStart = (agent, use) => {
  if (use.link.type !== 'jump') return false;          // 由群体沿直线送过去
  playJump(agent.node, use.from, use.to, () => agent.finishLink());
  return true;
};
```

在调用 `finishLink` 之前，群体不动这个角色和它的节点；之后它站在 `use.to`，接着往前走。由群体送过去的角色到达时会通知 `onLinkEnd`。`'teleport'` 是立刻到达。

## 两公里和更大的世界

世界里所有东西可以在开始时一次加完：附近的格子没有建之前，每样东西只占一条很小的记录。`update` 保留每个中心点 `loadRadius` 以内的格子，最多 `maxTiles` 个，近的优先；已经建好的格子会多留一格的宽度，免得沿着边界走时反复重建。

终点在没有加载的地面上时，得到的路径带有 `beyond: true`，通向已加载范围的边缘，方向朝着终点。去往那里的角色会随着地面加载继续走。已加载的地面没有任何出路时，例如在孤岛上，`beyond` 是 false；角色走到最近的地方停下，`reachable` 为 false。只要还有出路，网格就无法知道终点其实在世界之外。要规划横穿整张地图的路线，可以再建一张格子更粗的网格，例如 `cellSize: 1, tileSize: 64, agentHeight: 2.4, maxTiles: 2048`，把它的拐点当作目标。在 2 公里见方的丘陵上，它有 1,156 格，占 52 MB，找一条 2 公里长的路径用了 5 毫秒。

坐标就是普通的世界单位。地面按整数格号推算，所以一格的结果和之前加载过什么无关，重建出来的格子和整张一次建成的相同。格子里的位置存的是小格号，高度用单精度保存，所以离原点再远也不会变粗。

## 选项和限制

| 选项 | 默认值 | 含义 |
| --- | --- | --- |
| `tileSize` | 32 | 一格的边长，必须是小格的整数倍；最多 256 个小格 |
| `cellSize` | 0.25 | 能保留的最小细节。减半时工作量变成四倍 |
| `agentRadius`、`agentHeight` | 0.4、1.8 | 按这个体型生成地面。体型差别大时各建一张网格 |
| `stepHeight` | 0.4 | 能上下的最高台阶；`agentHeight` 必须大于它的两倍 |
| `slopeLimit` | 45 度 | 能走的最大坡度，单位是弧度 |
| `loadRadius` | Infinity | 在中心点多远以内保留格子 |
| `maxTiles` | 1024 | 最多同时保留的格数；`stats.skippedTiles` 是没放下的格数 |
| `frameBudgetMs` | 0.5 | `update` 可以用的时间 |

- 比小格还小的细节会丢失：比角色加两个小格还窄的缝可能被当成走不通。按默认值、半径 0.4，在随机角度的方块旁边，能走的地面从离方块 0.51 到 1.06 的地方开始；换成别的大小时，最多可能比半径近大约十分之一个半径。
- 不支持地面代价，例如尽量绕开泥地；不会自动找出可以跳的地方；也不能把格子提前建好存成文件。
- 高度图内容改了以后，要拿走再重新添加。
- `addObject` 会跳过蒙皮网格和实例。
- 硬性上限在 `NAV_TILES3D_LIMITS` 里。

## 查看和测量

`createDebugGeometry(center, radius, 'lines')` 给出地面各个矩形的轮廓，`'triangles'` 给出表面。它只用来查看，不要每帧调用：半径 100 的一片要几十毫秒。`stats` 里有格数、字节数、等待中的工作、上一次 `update` 的用时，以及从上一次改动到生效用了多少毫秒。

`examples/open-world/navigation.mjs` 是一个有沟、桥、跳跃点和路障的村庄。`examples/open-world/navigation-world.mjs` 在两公里的丘陵上前进，那里有 30,000 棵树和石头，前方不断有落石。

`tests/world3d/world3d-navigation-tiles.test.mjs` 把随机改动后局部重建的地面，和用别的格子大小、别的添加顺序一次建成的网格逐个小格对比，并把路径和逐小格搜索的结果对比；还检查障碍物、连接、移动的格子、后台线程和群体。

地面用 Recast 库公开的做法求出：按竖列采样实体，找出头顶有空间的可站面，去掉悬崖边，再按角色半径向内收。路径用 simple stupid funnel 算法拉直。两者都出自 Mikko Mononen；没有使用他们的代码。
