# 从白鹭 5 到本 SDK：哪个调用换成哪个

[English](../../en/docs/egret-api-migration.md) | 简体中文

给移植白鹭引擎 5 游戏的人看的对照表：左边是旧调用，右边是现在的写法，以及哪些没有提供。这是一份 API 对照，不是"工程可以自动转换"的承诺。整个工程的转换计划见[旧工程迁移](旧工程迁移.md)。

**本页是怎么写出来的。** 右边每一行都对照本仓库的源码和示例核对过。左边一列是白鹭 5 文档给出的公开 API；写这一页时没有实际转换过任何白鹭 5 工程。

## 处处都不同的地方

有五件事在每个文件里都变了。先知道它们，就不用到处猜。

1. **没有全局对象。** 没有 `egret` 对象，没有 `RES`，没有单例舞台。游戏有一个由调用创建的 `Engine`，一切都挂在它上面：`engine.stage`、`engine.assets`、`engine.createTween`。
2. **对象由 `create...` 函数创建，由 `dispose()` 结束。** 显示对象仍然是类（`new Sprite()`），但输入、缓动、文本、声音和加载器由工厂函数创建，并且各自有 `dispose()`。
3. **作用域拥有你创建的东西。** `scope.use(new Sprite())` 把对象交给作用域；`scope.dispose()` 把它们全部销毁。关闭一个界面时不再需要手工移除监听器和子对象。自己销毁的精灵或释放的纹理租约会立即离开作用域，结束的计时器、延时调用和补间也是如此，因此一个作用域可以伴随整个游戏。
4. **事件是有类型的值，不是字符串。** `sprite.on(pointer.events.begin, handler)` 返回一个用来移除监听器的函数。没有 `addEventListener('touchTap', ...)`。
5. **错误有错误码，并说明发生了什么。** 每个错误都是带 `code` 的 `EgretError`；[错误码对照表](error-codes.md)列出了它们。错误的值会在给出它的那次调用处抛出。

## 启动

| 白鹭 5 | 现在 | 说明 |
| --- | --- | --- |
| `egret.runEgret({ ... })` 和 `Main` 文档类 | `@egret/engine/web/game` 的 `await createBrowserGame({ canvas, width, height, update })` | 见[一次调用启动页面里的游戏](browser-game.md) |
| `this.stage` | `game.stage` 或 `engine.stage` | 一个 Engine 一个舞台 |
| `stage.stageWidth`、`stage.stageHeight` | 你给出的 `width` 和 `height` | 舞台大小固定，使用自己的单位 |
| `index.html` 里的 `scaleMode` | `createBrowserGame` 的 `fit`：`'contain'`（showAll）、`'cover'`（noBorder）、`'stretch'`（exactFit），以及同名的 `'fixedWidth'`、`'fixedHeight'`、`'fixedNarrow'`、`'fixedWide'` | fixed 模式下舞台大小跟随窗口：读 `game.screen`，用 `game.onScreenChange` 监听。不提供 `noScale`。见[把舞台适配到屏幕](screen-fit.md) |
| `index.html` 里的 `data-orientation` | `play` 或 `createBrowserGame` 的 `orientation`：`'landscape'`、`'portrait'`，`auto` 对应 `'any'` | 手机拿反时，画面转过来的方向与白鹭 5 相同。用鼠标时不转，放在窗口中间。没有 `landscapeFlipped`，`'landscape'` 的转向与它相反。见[只为一个方向做的游戏](screen-fit.md#只为一个方向做的游戏) |
| `egret.startTick(fn)`、`Event.ENTER_FRAME` | `createBrowserGame` 或[帧循环](frame-loop.md)的 `update(seconds)` | `seconds` 是距上一步的时间，最多 0.1 |
| `index.html` 里的 `data-frame-rate`、`stage.frameRate` | `play` 或 `createBrowserGame` 的 `frameRate`，运行中用 `game.frameRate`，7.4.0 之后的引擎才有 | 每秒最多几帧，10 到 1000。不写时，屏幕每显示一帧就走一步，120 赫兹的手机每秒 120 次，所以请写上旧页面里的数。每次 `ENTER_FRAME` 移动固定距离的代码，应改为按 `seconds` 计算。见[限制帧率](play.md#限制帧率) |
| `new egret.Timer(1000, 5)` 与 `TimerEvent.TIMER`、`TIMER_COMPLETE` | `createTimer(engine, scope, 1, 5).onTimer(count => …).onComplete(() => …).start()` | 来自 `@egret/engine`。单位是秒而不是毫秒。它走引擎时钟，时钟暂停时它也停，随 scope 结束。有 `stop`、`reset`、`delay`、`repeatCount`、`currentCount` 和 `running`。一帧比间隔长时，欠下的每次调用都会补上 |
| `egret.setTimeout(fn, this, 500)`、`egret.clearTimeout(key)` | `const later = after(engine, scope, 0.5, fn)`；`later.cancel()` | 来自 `@egret/engine`，走引擎时钟 |
| `egret.getTimer()` | `performance.now()`，或累加 `update` 的 `seconds` | |
| `egret.log` | `console.log` | |

## 显示对象

| 白鹭 5 | 现在 | 说明 |
| --- | --- | --- |
| `egret.DisplayObjectContainer` | `DisplayObjectContainer` | `addChild`、`addChildAt`、`removeChild`、`removeChildren`、`getChildAt`、`getChildIndex`、`setChildIndex`、`numChildren` 都有 |
| `egret.Sprite`、`egret.Shape` | `Sprite`，或同一个类 `Shape` | `Sprite` 有 `graphics`，也能放子对象 |
| `x`、`y`、`scaleX`、`scaleY`、`rotation`、`alpha`、`visible`、`anchorOffsetX`、`anchorOffsetY` | 名字相同 | `rotation` 仍然是角度 |
| `width`、`height` | 名字相同 | 在父级上的大小：对象及其子对象画出的范围乘以缩放。设置其中一个会设置 `scaleX` 或 `scaleY`；什么都没画的对象拒绝设置大小（`DISPLAY_SIZE_UNAVAILABLE`）。一帧能画出的内容都有大小；节点超过 65,536 个（含对象自身）或图元超过 262,144 个的树抛 `BOUNDS_TREE_LIMIT` 或 `BOUNDS_CONTENT_LIMIT`。每次读取都会遍历对象下的整棵树，大容器请保存读到的值，不要每帧读取 |
| `skewX`、`skewY` | 名字相同，单位是角度 | |
| `name`、`getChildByName` | 名字相同 | `getChildByName` 只查直接子对象 |
| `removeChildAt`、`swapChildren`、`contains` | `removeChild(getChildAt(i))`；`setChildIndex`；沿 `parent` 向上查 | |
| `mask = 矩形`、`scrollRect` | `clipRect = { x, y, width, height }` | 矩形使用对象自己的单位 |
| `mask = 显示对象` | 写法不变，或 `renderEffect = { shapeMask: sprite }` | 用该 sprite 的 Graphics 遮罩节点，半透明处部分透出：它在舞台上时按它在舞台上的位置，不在舞台上时按它是节点的子对象计算。`mask = 矩形` 设置的是 `clipRect`。它作为遮罩期间不会被画出来，与以前一样。与[滤镜](filters.md)一样需要开启效果的 host |
| `blendMode` | `blendMode`：`'normal'`、`'add'`、`'multiply'`、`'screen'`、`'erase'` | 见[混合模式](blend-modes.md) |
| `filters = [new egret.GlowFilter(...)]` | `renderEffect` | 有哪些效果见[滤镜](filters.md) |
| `cacheAsBitmap` | 没有 | |
| `touchEnabled`、`touchChildren` | 名字相同 | 开启 touch 的对象按它画出的内容命中：形状的三角形、矩形、位图的矩形。设置了 `hitArea` 时改用 `hitArea` |
| `hitTestPoint` | `stage.hitTest(x, y)` | |
| `localToGlobal`、`globalToLocal` | 名字相同 | 返回 `{ x, y }` |
| `egret.Point`、`egret.Rectangle`、`egret.Matrix` | `@egret/engine` 中的 `Point`、`Rectangle`、`Matrix` | 方法与以前相同：`clone`、`distance`、`polar`、`contains`、`intersection`、`union`、`concat`、`invert`、`rotate`、`transformPoint`、`createGradientBox` 等。只有矩阵的 `append` 和 `prepend` 与以前对调了：现在 `append` 把变换加在已有变换之后，和 `concat` 一样；`prepend` 加在已有变换之前。角度用弧度。它们同时也是引擎接受的普通对象 `{ x, y }`、`{ x, y, width, height }` 或 `{ a, b, c, d, tx, ty }`，可以直接传入 |

## 绘图

| 白鹭 5 | 现在 | 说明 |
| --- | --- | --- |
| `graphics.beginFill`、`endFill`、`clear` | 相同 | |
| `drawRect`、`drawCircle`、`drawEllipse`、`drawRoundRect`、`drawArc` | 相同 | |
| `moveTo`、`lineTo`、`curveTo`、`cubicCurveTo` | 相同 | |
| `lineStyle(thickness, color, alpha, pixelHinting, scaleMode, caps, joints, miterLimit, lineDash)` | `lineStyle(thickness, color, alpha, { caps, joints, miterLimit, dash })` | 第四个参数是一个对象。省略时线条是平头端点和尖角转角。旧线条是圆头或圆角的，请传 `{ caps: 'round', joints: 'round' }` |
| `beginGradientFill(type, colors, alphas, ratios, matrix)` | 同一个调用，或 `beginLinearGradientFill` 和 `beginRadialGradientFill` | `matrix` 是普通的 `{ a, b, c, d, tx, ty }` |
| `beginBitmapFill(bitmapData, matrix, repeat)` | `beginBitmapFill(lease, matrix, repeat)` | 接受一整张图片的纹理租约。`repeat` 为 false 时边缘像素向外延伸 |
| `lineGradientStyle` | 同样的调用，或 `lineLinearGradientStyle` 和 `lineRadialGradientStyle` | 与以前一样写在 `lineStyle` 之后 |

边缘没有抗锯齿，曲线由直线段组成。见[绘图指南](graphics.md)。

## 图片和资源

| 白鹭 5 | 现在 | 说明 |
| --- | --- | --- |
| `new egret.Bitmap(texture)` | `new Bitmap(lease)` | 位图持有一个纹理的租约，租约来自 `engine.assets.acquire` |
| `RES.getRes('name')`、`RES.getResAsync` | `await engine.assets.acquire(ref, { signal: scope.signal })` | ref 指明类型和键：`createAssetRef(type, key)`。用 `scope.use` 把租约交给作用域 |
| `RES.loadConfig`、`RES.loadGroup`、资源组进度事件 | 基于已构建清单的内容加载器：`@egret/engine/resources` 的 `createContentLoader`，在页面里配合 `@egret/engine/web/resources` | 见[内容构建](content-build-pipeline.md)和[资源组](资源批量获取.md) |
| `default.res.json` | 内容构建写出的清单 | [旧 RES 声明](legacy-res-declarations.md)介绍读取旧配置的分析器 |
| 按 URL 加载一张图片 | `await game.loadTexture(url)` | PNG。不用 `createBrowserGame` 时：`@egret/engine/web/image` 的 `createBrowserTextureProvider` |
| `egret.SpriteSheet`、纹理图集 | 通过内容加载器使用图集；位图显示其中一个区域 | 见[图集帧](atlas-frame-layout-contract.md) |
| `bitmap.scale9Grid` | `NineSliceBitmap` | 见[九宫格位图](九宫格位图契约.md) |
| `bitmap.fillMode = REPEAT` | 不是位图的属性 | 用 `Sprite` 的 `graphics.beginBitmapFill(lease)` 加一个 `drawRect` 可以画出平铺的图片。租约可以是一整张图片的，也可以是图集中一部分的；后者以未裁边尺寸为周期重复，每一块中被裁掉的边都是透明的。Egret Migrate 以这种方式绘制 EXML 或游戏代码中的 `fillMode="repeat"` |
| `RES.destroyRes` | `lease.release()`，或销毁持有它的作用域 | 最后一个租约释放时纹理才释放 |

## 输入

| 白鹭 5 | 现在 | 说明 |
| --- | --- | --- |
| `egret.TouchEvent.TOUCH_BEGIN`、`TOUCH_MOVE`、`TOUCH_END` | `pointer.events.begin`、`.move`、`.end`，`pointer` 来自 `game.pointer` 或 `createBrowserPointerInput` | 鼠标、触摸和笔。见[指针输入](multi-pointer-input.md) |
| `TOUCH_RELEASE_OUTSIDE`、`TOUCH_CANCEL` | `pointer.events.cancel`，带 `reason` | |
| `TOUCH_TAP` | `pointer.events.tap` | 在接触开始时所在的对象上结束，且距开始位置不超过 12 个舞台单位 |
| `event.stageX`、`event.stageY`、`event.localX` | `event.payload.globalX`、`event.payload.globalY`；对象自己的单位用 `target.globalToLocal(x, y)` | |
| 鼠标悬停、滚轮 | `@egret/engine/web/hover` 的 `createBrowserHoverInput` | 见[悬停](pointer-hover.md) |
| 键盘（白鹭工程里的 `document.addEventListener('keydown')`） | `game.keyboard` 或 `createBrowserKeyboardInput` | 见[键盘输入](keyboard-focus-input.md) |
| 手柄 | `@egret/engine/web/gamepad` 的 `createBrowserGamepadInput` | |

## 动画

| 白鹭 5 | 现在 | 说明 |
| --- | --- | --- |
| `egret.Tween.get(obj).to({ x: 100, alpha: 0 }, 500, egret.Ease.quadOut)` | `animate(engine, scope, obj).to({ x: 100, alpha: 0 }, 0.5, 'quadOut').start()` | 来自 `@egret/engine`。单位是秒不是毫秒，调用 `start()` 后才运行 |
| `.to(...).wait(200).call(fn).to(...)` | 同样的链：`.to(...).wait(0.2).call(fn).to(...)` | 各步要在 `start()` 之前加好 |
| `{ loop: true }` | `.loop()`，或 `.loop(3)` 表示共运行三遍 | |
| `egret.Ease.*` | 名字：`'linear'`、`'quadIn'`、`'quadOut'`、`'quadInOut'`，`cubic`、`quart`、`sine`、`expo`、`back` 同理；`'elasticOut'`、`'bounceOut'`；或一个把 0–1 映射到 0–1 的函数 | |
| `egret.Tween.removeTweens(obj)` | 保存返回的对象并调用 `stop()`，或销毁它的作用域 | 对象被销毁时动画也会停止 |
| 带回调的单个数字 | `engine.createTween(scope, { from, to, durationSeconds, easing, onUpdate }).start()` | `animate` 所基于的标量缓动 |
| `egret.MovieClip` | 帧序列：`@egret/engine/animation` 的 `createSequenceController` | 见[序列控制](sequence-controls.md)。[旧 MovieClip](legacy-movieclip-contract.md)介绍如何读取旧数据 |
| DragonBones | 不支持 | 支持 Spine：`@egret/spine`，JSON 或二进制。见 [Spine 支持](Spine动画支持需求与验收.md) |
| 粒子（`particle.GravityParticleSystem`） | `@egret/engine/particles` 的 `createParticleEmitter` | 见[粒子](particles.md) |

## 文本

| 白鹭 5 | 现在 | 说明 |
| --- | --- | --- |
| `new egret.TextField()`、`.text = ...` | `const label = await game.createLabel({ text, fontSize, color })`，然后 `label.text = ...` | `label.display` 是舞台上的对象。底层是 `@egret/engine/text` 的 `createTextField`，配合 `setRequest` 和 `prepare` |
| `textFlow`、混合样式、换行 | `@egret/engine/paragraph` 的 `createParagraph` | 见[段落](paragraph-layout-controls.md) |
| `<a href="event:...">` 与 `TextEvent.LINK`；`TextField` 上的 `DropShadowFilter` | 带 `href` 的区间、`paragraph.activateLinksWith(input.events.tap)` 与 `@egret/engine/paragraph` 的 `TextEvent.LINK`；文字、段落或标签请求上的 `shadow` | 见[链接与阴影](paragraph-links-and-shadows.md) |
| `egret.BitmapText` | `@egret/engine/bitmapfont` 的 `createBitmapText` | 见[位图字体](bitmap-font.md) |
| `type = egret.TextFieldType.INPUT` | `@egret/engine/web/text-input` 的 `createBrowserTextInput` | 盖在舞台上的平台文本框 |

## UI、声音和其他

| 白鹭 5 | 现在 | 说明 |
| --- | --- | --- |
| `eui.Button`、`eui.ToggleButton`、`eui.HSlider`、`eui.Scroller`、`eui.List` | `@egret/engine/ui` 的控件：`createActionControl`、`createToggleControl`、`createRangeControl`、`createScrollControl`、列表 | 见 [UI 控件](ui-controls.md)。控件提供行为，外观由你绘制 |
| EXML 皮肤、`eui.Skin`、`eui.Group` 和它的布局、`eui.List`、`eui.ViewStack` | `@egret/engine/web/skin` 的 `createSkinUi`：控件穿皮肤，盒子负责摆放 | 见[皮肤界面](skin-ui.md#从-eui-改写)，每个控件和属性现在怎么写都在那里。没有数据绑定：值在哪里改，就在哪里写 |
| 带 `HorizontalLayout`、`VerticalLayout` 的 `eui.Group` | `@egret/engine/layout` 的 `planLinearLayout` | |
| `eui.UILayer`、弹窗 | `createUiLayerManager` | 见 [UI 层](ui-layers.md) |
| `egret.Sound`、`SoundChannel` | `@egret/engine/audio` 的 `createAudioMixer`，由 `@egret/engine/web/audio` 的 `createBrowserAudio` 播放 | 见[音频](audio.md) |
| `egret.Video` | `createVideo` 和 `createBrowserVideo` | 见[视频](video.md) |
| `egret.HttpRequest`、`egret.ImageLoader` | 页面的 `fetch` | |
| `egret.ByteArray` | `ByteReader`、`ByteWriter` | |
| `egret.localStorage` | 页面的 `localStorage` | |
| `egret.WebSocket` | 页面的 `WebSocket` | |
| Tiled 地图（`tiled.TMXTilemap`） | `@egret/engine/tilemap` 的 `importTiledMap` 和 `createTileMap` | 见[瓦片地图](tilemap.md) |
| 物理（p2、Box2D 绑定） | `@egret/engine/physics2d` 的 `createPhysicsWorld` | 见[物理](physics-2d.md)。不是同一个求解器 |

## 一个界面的前后对比

白鹭 5：

```ts
class Menu extends egret.DisplayObjectContainer {
  constructor() {
    super();
    const button = new egret.Shape();
    button.graphics.beginFill(0x4a7bd0); button.graphics.drawRoundRect(0, 0, 160, 48, 16); button.graphics.endFill();
    button.touchEnabled = true;
    button.addEventListener(egret.TouchEvent.TOUCH_TAP, this.onStart, this);
    this.addChild(button);
    egret.Tween.get(button).to({ alpha: 0.5 }, 300);
  }
}
```

现在：

```js
function createMenu(game, onStart) {
  const scope = game.engine.createScope(), menu = scope.use(new DisplayObjectContainer());
  const button = menu.addChild(scope.use(new Sprite()));
  button.graphics.beginFill(0x4a7bd0).drawRoundRect(0, 0, 160, 48, 16).endFill();
  button.touchEnabled = true;
  button.on(game.pointer.events.tap, onStart);
  animate(game.engine, scope, button).to({ alpha: 0.5 }, 0.3).start();
  game.stage.addChild(menu);
  // 关闭界面：一次调用移除按钮、它的监听器和它的缓动。
  return () => scope.dispose();
}
```

第二段在第一段依赖全局对象的地方写明了 Engine，其中没有任何东西需要手工移除。
