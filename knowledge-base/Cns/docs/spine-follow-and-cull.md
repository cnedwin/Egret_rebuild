# Spine 骨骼跟随与剔除

[English](../../en/docs/spine-follow-and-cull.md) | 简体中文

引擎 7.1.0 为 [Spine 共享显示](spine-content-ingress.md#共享渲染显示)增加两项按需启用的功能：一是跟随骨骼的容器，用于手中的剑、脚下的特效或头顶的名字；二是剔除，让看不见的骨骼原地不动，不再计算姿态和绘制。两者都是 `createSpineDisplay` 返回的显示对象上的方法，不调用它们的代码行为不变。本页最后对照另一引擎近期版本说明中列出的 Spine 缺陷类别，逐项检查了本运行时。

## 骨骼跟随

```js
import {createSpineDisplay} from '@egret/spine';
const display = createSpineDisplay(player, scope, {colorProfile: 'egret-shared-linear/1'});
engine.stage.addChild(display.node);

const hand = display.followBone('hand');
hand.addChild(sword);                       // 随手部旋转、缩放和镜像

const head = display.followBone('head', {rotation: false, scale: false});
head.addChild(nameLabel);                   // 保持正立，保持自身大小
```

`followBone(bone, options?)` 返回一个 `DisplayObjectContainer`，它是 `display.node` 的子节点，绘制在骨骼之上，多个跟随容器按创建顺序排列。播放器每次提交绘制时——`advance`、seek 的 `commit`、显示对象的首次绘制——跟随容器都会被放到该次绘制中骨骼所在的位置。新建的跟随容器会立即按已有绘制放置。

**Y 轴方向。** Spine 的 y 轴朝上；显示对象转换几何时把 y 翻转一次，跟随容器也按同样的翻转放置：`x = worldX`，`y = −worldY`。`getSnapshot().bones` 保留 Spine 自己的坐标约定，因此按快照手工放置节点时需要同样取反；使用跟随容器则不需要。骨骼的世界矩阵 `[a b; c d]` 在显示坐标中对应 x 轴 `(a, −c)` 和 y 轴 `(−b, d)`，由此设置跟随容器的 `rotation`、`scaleX`、`scaleY` 和 `skewX`。用负缩放镜像的骨骼，其跟随容器也随之镜像，表现为 `scaleY` 与旋转的组合。

| 选项 | 默认值 | 设为 `false` 时 |
| --- | --- | --- |
| `rotation` | `true` | 跟随容器不旋转、不镜像，但取骨骼的大小：适合必须保持可读的文字和血条。 |
| `scale` | `true` | 跟随容器保持自身大小、不切变，但随骨骼旋转和镜像。 |

两者都为 false 时，跟随容器只取骨骼的位置。

销毁跟随容器即结束跟随，显示对象随后不再放置它。销毁显示对象会一并销毁其跟随容器。调用方加到跟随容器里的节点与普通容器一样随之销毁，除非该节点由调用方自己的 Scope 持有：这样的节点会被移出，仍归调用方所有。以其他方式把跟随容器从 `display.node` 中移走，属于改变显示对象的拓扑结构，下一次绘制会以 `SPINE_DISPLAY_TOPOLOGY_CHANGED` 拒绝，与骨骼自身网格的处理相同。跟随容器的 `x`、`y`、`rotation`、缩放和切变在每次绘制时都会被覆盖；请把子节点放在容器内部，而不是移动容器本身。

上限与拒绝：同时最多 32 个跟随容器（`SPINE_DISPLAY_FOLLOWER_LIMIT`）；骨骼名不属于该资源时为 `SPINE_DISPLAY_BONE_INVALID`；选项只接受自有的布尔数据字段，getter、代理或其他键为 `SPINE_DISPLAY_OPTIONS_INVALID`；已销毁的显示对象以 `SPINE_DISPLAY_DISPOSED` 拒绝。跟随容器与绘制在同一次提交中放置，因此绘制被拒绝时跟随容器留在原处。跟随容器位于所有插槽之上，不提供插入绘制顺序中两个插槽之间的功能。RESET 槽为新资源版本创建的显示对象不带跟随容器。

## 剔除

```js
display.setCullView({x: 0, y: 0, width: 640, height: 360}, 64);
engine.clock.onTick(scope, tick => { player.advance(tick); });   // 用法不变
display.setCullView(undefined);                                  // 再次关闭剔除
```

设置视口前剔除处于关闭状态。视口是舞台上的矩形，以舞台单位表示——通常就是 Host 绘制的区域，即帧的 `{x: 0, y: 0, width, height}`——`margin` 会把它向四周扩大。设置视口后，每次 `advance` 都会先判断显示对象能否被看到。以下情况视为看不到：

- `display.node` 或其上层某个容器的 `visible` 为 false；
- 节点不在舞台上；或
- 上一次绘制的范围经其上方所有变换映射到舞台后，与扩大后的视口不相交。`Camera2D` 通过放置世界容器工作，因此镜头移开时会被自动考虑，无需单独指定镜头。

显示对象看不到时，没有排队命令的 advance 只占用这一 tick——`tickId` 和时钟时间照常前进，后续 tick 仍需保持顺序——其他一概不变：动画时间停住，不交付事件，不绘制，修订号不变。有排队命令的 advance 会像暂停时那样以零时间应用这些命令并绘制，因此把骨骼移回视口的 `setTransform` 能被看到，并在下一个 tick 重新判断。重新可见后，播放从停住的地方继续：剔除会冻结看不见的骨骼，而不会在之后补追时间。`getStatus().culled` 表示上一次 advance 是否判定为不可见。

剔除适用于看不见时时间无关紧要的骨骼，例如人群和背景循环。若某个骨骼的事件或播放完成会驱动游戏逻辑，请不要启用剔除，因为被剔除的骨骼两者都不会产生。

判断依据是最近一次绘制。若动画本身的运动会把骨骼带入视口，被剔除时这种运动不会发生：请按该运动的幅度加大 margin，或不启用剔除。什么都没画的绘制（所有附件都隐藏）永远不会被剔除，因为没有可判断的范围。加到跟随容器中的内容不计入范围。范围在转换几何时顺带测得；判断本身每次 advance 只变换四个点，并向上走到舞台一次。

视口必须是只含自有数据字段 `x`、`y`、`width` 和 `height` 的对象，均为有限数，宽和高为正，各值在 ±10⁹ 以内；`margin` 取 0 至 10⁹。不符合时为 `SPINE_DISPLAY_CULL_VIEW_INVALID`；已销毁的显示对象以 `SPINE_DISPLAY_DISPOSED` 拒绝。

## 对照其他引擎已修复的缺陷类别

LayaAir 3.4.0 至 3.4.3（2026 年 6 月至 11 月）的公开版本说明列出了该引擎修复的 Spine 问题。本次按每个类别检查了本运行时自身的代码和行为，没有阅读其他引擎的源码。`packages/spine/test/lifecycle-regressions.test.mjs` 通过公开入口把每个已处理的情形保留为回归用例，`packages/spine/test/follow-and-cull.test.mjs` 覆盖两项新功能。

| 缺陷类别 | 本运行时结论 | 原因 |
| --- | --- | --- |
| 换皮肤（包括外部皮肤）丢失播放进度、排队动画、其他轨道或混合状态；重复触发事件；暂停时不生效；影响共用同一模板的实例 | 已处理 | 换皮命令在下一个显式 tick 应用私有 Core 皮肤并把插槽重置为 setup 状态，然后再计算动画状态，暂停与否都一样；不触碰轨道和事件队列，也不修改 setup 皮肤。不支持来自其他资源的皮肤：`setSkin` 和 `setSkins` 只接受本资源的皮肤名。 |
| 更换数据源后残留旧渲染器引用；销毁从未设置数据源的实例时抛错 | 已处理 | 实例由一个资源创建并一直使用该资源；新版本经 RESET 槽替换，该槽会退役自有前代的显示对象和播放器。以任何顺序销毁都会释放渲染器、材质和绑定；没有资源的实例无法存在。 |
| 非循环动画播完后不停在最后一帧 | 已处理 | Core 保持最后一帧；有限次数播放保持最终终点，与文档一致。 |
| 没有动画播放或停止后，移动节点不重绘 | 已处理 | 节点属于保留模式显示树，每帧都会读取其变换；没有动画时 `setTransform` 也会在下一个 tick 生效。 |
| 包围盒忽略模板偏移，导致特效区域错位 | 已处理 | 包围盒按实际绘制的几何测量，已包含骨骼位置和所有骨骼偏移。 |
| 某条渲染路径中零透明度插槽、预乘 Alpha 或旋转方向不正确 | 已处理 | Core 跳过透明插槽；预乘页面从直通 Alpha 副本绘制；y 只翻转一次，旋转看起来与 Spine 中一致。WebGL2 与 WebGPU 绘制同一帧。 |
| 挂到骨骼上的节点 y 轴方向错误 | 原先缺失 | 之前没有挂接节点的方式，快照保留 Spine 的 y 轴朝上约定。上文的骨骼跟随按绘制的翻转放置节点。 |
| 重置后残留渲染或动画状态 | 已处理 | RESET 槽启动全新的播放器和显示对象；seek 在新骨骼上重建播放并丢弃旧骨骼。 |
| 混合过程中被新的过渡打断时出现跳变 | 已处理 | Core 从已到达的姿态继续被打断的混合；回归用例检查每次打断处的连续性。 |
| 动画剔除 | 原先缺失 | 播放只在调用方 advance 时前进，没有能否被看到的判断。上文的剔除补上了这一判断。 |

## 验证

2026-12-09，Windows 11 x64，Node 26.7.0：

- `packages/spine/test` 的全部 253 个用例通过，其中包括 13 个跟随与剔除用例、8 个回归用例；严格类型消费者覆盖了新增的方法和类型。
- `node tools/verify-spine-rendering.mjs` 使用已安装的 Edge 158.0.4370.61 与 Playwright 1.62.1，在 WebGL2 和 WebGPU 上各通过 25 个正向像素用例，并拒绝 11 个有意错误的对照。新增用例：移动后骨骼上的跟随容器、旋转后骨骼上的跟随容器、被剔除的显示对象；新增对照分别是不翻转 y 放置跟随容器、让旋转骨骼上的跟随容器保持正立、期望被剔除的显示对象已经移动。像素容差仍为两个 RGBA 编码值。
- 在同一环境中运行了各 Spine 示例页面自带的采集器，结果记录在 `verification/devices/spine-follow-and-cull-20261209.json`。

尚未验证：真人在手机或其他设备上的使用、Safari 与 Firefox，以及剔除节省时间的实测数据。夹具仍为原创程序化内容，不是授权的 Editor 导出。Spine Core 依赖、其许可证和署名保持不变。
