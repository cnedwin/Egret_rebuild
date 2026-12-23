# 控件状态

[English](../../en/docs/ui-controls.md) | 简体中文

`@egret/engine/ui` 有八个控件，各自保存玩家操作的一样东西的状态：虚拟摇杆、按钮、悬停、开关、多选一、范围内的一个值、滚动位置，以及文本框。它们属于 M3.4，[#90](https://github.com/cnedwin/Egret_rebuild/issues/90)。

这些控件对看不见它们的人来说是什么，由[语义树](ui-semantics.md)描述，它读取的是同一份状态。

它们只拥有状态。控件不添加页面监听器，不绘制任何东西，也不决定路由：它在显示对象上监听[触点输入](multi-pointer-input.md)或[悬停输入](pointer-hover.md)的事件，并通过回调报告变化。每种状态怎么画由应用决定。`createControlKeys` 把控件的[常用按键](#按键)绑定到指针所到达的同一批方法上。`onActivate` 等回调在这次按下仍在分发时运行，必须立即返回：`async` 回调会返回 Promise，输入会以 `POINTER_INPUT_CALLBACK_FAILED`（cause 为 `ASYNC_EVENT_HANDLER`）拒绝它。请启动工作后直接返回，例如 `onActivate: () => { void openCard(); }`，失败由自己报告。

| 工厂 | 保存的状态 | 驱动方式 |
| --- | --- | --- |
| `createMovementControl` | 长度不超过 1 的方向 | 一个触点从按下处或固定中心拖动 |
| `createActionControl` | 是否按下，以及激活次数 | 按下后松开 |
| `createHoverControl` | 是否悬停 | 鼠标或手写笔在目标或其后代上 |
| `createToggleControl` | 是否选中 | 一次激活使其翻转 |
| `createSelectionGroup` | 若干键中被选中的一个 | 激活某一项，或在各项之间移动 |
| `createRangeControl` | 范围内的一个值 | 按在轨道上、从那里拖动，或调用 |
| `createScrollControl` | 视口某一轴的偏移 | 滚轮、拖动滚动条滑块或内容，或直接调用 |
| `createTextFieldControl` | 文本框的文字，以及是否正在编辑 | 一次激活在它上方打开编辑器 |

每个控件都有 `enabled`、`setEnabled` 和 `dispose`。`dispose` 之后它的方法抛出 `UI_CONTROL_CLOSED`，订阅全部解除。不合法的选项以 `UI_CONTROL_OPTIONS` 拒绝。

## 移动与动作

```js
import { createActionControl, createMovementControl } from '@egret/engine/ui';

const stick = createMovementControl({ input, target: pad, radius: 40, onMovement: value => player.steer(value.x, value.y) });
const fire = createActionControl({ input, target: button, onActivate: () => player.fire(), onPressChange: pressed => paint(pressed) });
```

`input` 是触点输入，`target` 是控件接管其触点的显示对象。移动控件只接受一个触点，第二个触点会被拒绝，不会抢走第一个。它的 `value` 是相对于原点的位移除以 `radius`，长度限制为 1，距离小于或等于 `deadZone`（默认半径的十分之一）时为零。松开、取消、禁用和销毁都会回到零。`setDirection(x, y)` 让按键或脚本设置同一个值。

- 不传 `center` 是浮动摇杆：原点为触点按下处，半径和死区均采用舞台逻辑单位。即使目标经过变换，也保留原有行为。
- 传入 `center: { x: 60, y: 60 }` 是固定摇杆：中心、半径和死区都采用目标的本地坐标，包含祖先节点的变换。偏离中心的按下会立即产生方向；触点被捕获后拖出目标仍可移动。移动中变换不可逆时，控件结束当前触点的所有权并回到零。
- `setGeometry({ radius: 50, deadZone: 5, center: { x: 65, y: 65 } })` 替换几何参数；省略中心恢复浮动摇杆，省略死区恢复默认值。几何参数发生变化时结束当前触点的所有权，方向归零，需要重新按下；旧触点后续移动不会恢复控制，结束事件也不会释放新触点。等值更新不会中断操作。无效参数在不改变当前状态的前提下被拒绝（半径或死区无效为 `UI_CONTROL_RADIUS`，中心无效为 `UI_CONTROL_OPTIONS`）。中心坐标按值复制，不保留可修改的引用。

动作控件在其拥有的触点按下期间处于 `pressed`。通过 `activation` 选择指针激活策略：

| 策略 | 激活条件 |
| --- | --- |
| `'capturedRelease'`（默认） | 捕获的触点在自己的路径上结束，即使已拖出目标也激活。保留原有控件行为。 |
| `'releaseInside'` | 捕获的触点在目标当前设置的 `hitArea` 矩形内结束。允许拖出后返回。 |
| `'tap'` | 捕获的触点在该矩形内结束，且任何一次移动（包括松开采样）距按下处都不超过 `tapTolerance`。滑出容差后返回原点也不会成为点击。 |

矩形内外采用目标本地坐标判断（包含左边和上边，不包含右边和下边）；没有设置命中矩形或变换不可逆时，不满足矩形内结束条件。`tapTolerance` 是舞台逻辑单位的非负距离，默认 12，仅可与 `activation: 'tap'` 一起指定。离开目标或超出容差不会转移触点所有权，也不会产生另一次按下。被取消的触点只松开，不激活。`press()` 和 `release()` 是不受指针几何限制的脚本等价物：只有存在未松开的按下时，松开才会激活。禁用会清除按下状态而不激活。`activationCount` 记录激活次数。

## 悬停

```js
import { createHoverControl } from '@egret/engine/ui';

const over = createHoverControl({ hover, target: button, onHoverChange: hovered => paint(hovered) });
```

`hover` 是悬停输入。鼠标或手写笔在 `target` 或其任一后代上时，`hovered` 为 true。指针从一个后代移到另一个后代并没有离开控件，不会报告变化。有两个指针时，直到最后一个离开控件才不再悬停。

被禁用的控件不处于悬停。指针可能仍在它上面，重新启用时控件会发现它仍在那里。目标或某个后代在指针下方离开舞台时，控件仍会得知悬停结束：它除了监听目标上的事件，还跟随 `hover.observe`。

### 托管列表的行

[托管列表](ui-data-panel.md)中一行的绑定会得到 `context.target`，即这一行的显示对象。控件在它上面监听，与在其他对象上一样：

```js
bind(context) {
  const pointed = createHoverControl({ hover, target: context.target, onHoverChange: repaint });
  const held = createActionControl({ input, target: context.target, onActivate: () => open(context.key), onPressChange: repaint });
  rows.set(context.key + ':' + context.bindingGeneration, { pointed, held });
  return { content, measuredHeight };
},
unbind({ key, bindingGeneration }) {
  const row = rows.get(key + ':' + bindingGeneration);
  row.held.dispose(); row.pointed.dispose(); rows.delete(key + ':' + bindingGeneration);
},
```

应在 `unbind` 中销毁这些控件。行是在根的一次提交中被回收的，它的悬停也在那时结束，所以负责重绘的回调应等到提交结束之后再执行，例如使用 `queueMicrotask`。列表滚动时静止不动的指针不会发出任何事件：提交之后调用 `hover.sync()`，来到指针下面的那一行就成为被指向的行。[下拉示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-dropdown/README.zh-CN.md)包含了以上全部做法。

## 开关

```js
import { createToggleControl } from '@egret/engine/ui';

const sound = createToggleControl({ input, target: box, checked: true, onChange: checked => audio.setMuted(!checked) });
```

一次完整的按下会翻转 `checked` 并报告新值。`toggle()` 是来自按键或脚本的一次激活，控件被禁用时不起作用。`setChecked(value)` 不经激活直接设置值，禁用时也可以，只有值不同才报告变化。`pressed`、`press()` 和 `release()` 就是其内部动作控件的那几个。 `activation` 和 `tapTolerance` 与动作控件的写法相同，例如 `activation: 'releaseInside'` 时，按下后拖出开关再松手不会翻转；默认仍是 `capturedRelease`。

## 多选一

```js
import { createSelectionGroup } from '@egret/engine/ui';

const level = createSelectionGroup({
  input,
  items: [{ key: 'easy', target: a }, { key: 'normal', target: b }, { key: 'hard', target: c, enabled: false }],
  selected: 'normal',
  onChange: (selected, previous) => apply(selected),
});
```

这是单选组、分段控件、一排标签或单选列表框的状态。`items` 为 1 到 256 项，键互不相同，目标互不相同，顺序就是移动的顺序。没有 `selected` 时一开始什么都不选中；选过一次之后始终有一项被选中。`activation` 和 `tapTolerance` 作用于每一项的按下，写法与动作控件相同：用 `'releaseInside'` 时，按下后拖出该项再松手不会选中任何项。移动和 `select()` 不看指针位置。

在某一项上完成一次按下会选中它。`select(key)` 按名称做同样的事，`next()`、`previous()`、`first()` 和 `last()` 在可用的项之间移动选择。它们都返回选择是否发生了变化。移动越过任一端时会绕回，除非 `wrap` 为 false。什么都没选中时，`next()` 从第一个可用项开始，`previous()` 从最后一个开始。

被禁用的项会被移动跳过，并拒绝按下和 `select`。禁用已选中的项后它仍保持选中，就像被禁用的已选单选按钮一样。对整个组调用 `setEnabled(false)` 会拒绝一切选择方式。未知的键以 `UI_CONTROL_UNKNOWN_ITEM` 拒绝。

**标签页**就是这个控件，再给每个键配一个面板：显示 `selected` 对应的面板，隐藏其余的。不可见的对象不接受按下也不接受焦点，所以不需要再做什么来让隐藏的面板保持安静。[标签页示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-tabs/README.zh-CN.md)就是这样做的，[语义树](ui-semantics.md#标签页与进度)有相应的角色。

## 范围内的一个值

```js
import { createControlKeys, createRangeControl } from '@egret/engine/ui';

const volume = createRangeControl({
  input, target: track, length: 120, min: 0, max: 100, step: 5, value: settings.volume,
  onChange: value => { settings.volume = value; redraw(); },
  onDragChange: () => redraw(),
});
keyboard.registerTarget({ id: 'volume', target: track });
createControlKeys({ keyboard, target: track, kind: 'range', control: volume, page: 4 });
```

这是滑动条：范围内的一个值，例如音量、比例或数量。`target` 是轨道。按在轨道上，值就移到按下的位置；同一个触点随后拖动它，离开轨道也继续，直到松开。拖动期间第二个触点被拒绝。应用根据 `value` 或 `fraction` 绘制轨道和滑块，`fraction` 是该值在范围中所占的份额，从 0 到 1。

- **轨道**按 `target` 自己的坐标读取，所以轨道被移动或缩放，或者位于被缩放的对象之内，都不需要额外处理。`length` 是轨道的长度，`start` 是它开始的位置，不写时为 0。`axis: 'y'` 是竖直的轨道，值向上增大。
- **取值。**范围从 `min` 到 `max`，不写时为 0 和 100。可取的值是 `min` 以及从它起每隔一个 `step` 的值，`step` 不写时为 1；远端始终是一个可取的值，即使整数步到不了那里。落在两个值之间的数取较近的一个，正好在中间时取较大的一个。
- **`setValue(n)`** 由应用设置值，控件被禁用时也可以设置，并把这个数归到范围内可取的值上。`stepBy(steps)`、`toMin()` 和 `toMax()` 供按键和脚本调用，控件被禁用时不起作用。它们都返回值是否改变，只有改变时才通知 `onChange(value, previous)`。
- **`dragging`** 从按下到松开期间为 true，并通过 `onDragChange` 报告，这样滑块可以画成被按住的样子。禁用或销毁控件会结束拖动。

它的按键与原生滑动条相同，列在[按键](#按键)一节。对看不到它的人来说，它是带有 `range` 的 [`slider`](ui-semantics.md)。

按步改变、没有轨道的数量不需要专门的控件。范围的按键接受任何带有 `enabled`、`stepBy`、`toMin` 和 `toMax` 的对象，所以应用把这些按键绑定到自己的数量上，在两侧各放一个给指针用的按钮，并把这个数量描述为 [`spinbutton`](ui-semantics.md)。[数值调节示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-stepper/README.zh-CN.md)用这种方式把一个固定的总数分给四个数量。

## 滚动位置

```js
import { createScrollControl } from '@egret/engine/ui';

const scroll = createScrollControl({
  viewportLength: 140,
  contentLength: rows * rowHeight,
  wheel: { hover, target: viewport, lineLength: rowHeight },
  thumb: { input, target: thumbSprite, trackLength: 140 },
  onScroll: offset => { content.y = -offset; drawThumb(scroll.thumb); },
});
```

控件保存一个轴上的偏移，默认是 `'y'`，`axis` 为 `'x'` 时是横向。`offset` 的范围是零到 `maximum`，即放不下的那部分内容。`scrollTo`、`scrollBy`、`line`、`page`、`toStart` 和 `toEnd` 返回偏移是否发生变化，每次变化 `onScroll` 只被告知一次。布局或内容变化之后调用 `setLengths(viewportLength, contentLength)`，偏移会被限制到新的范围内。内容由应用移动，视口由应用裁剪。

给出 `wheel` 时，视口或其后代上的滚轮按该轴的增量滚动：像素增量原样使用，一行按 `lineLength`（默认 40），一页按视口长度。只有偏移确实移动了，控件才消费滚轮。到达任一端时它不碰滚轮，所以内层视口会把滚轮交给外层视口，最外层再按[滚轮策略](pointer-hover.md#滚轮)交给页面。带缩放修饰键的滚轮不算滚动。普通鼠标滚轮只有上下方向；横向列表（`axis: 'x'`）请给 `wheel.crossAxis: true`，没有横向分量的滚轮就按上下滚动量横向滚动。横向列表放在上下滚动的页面里时不要开，那时滚轮应当滚动页面。`wheel.target` 要设为视口本身：滚轮落在视口或其任一后代上才算，落在背板的兄弟节点上不算。

给出 `thumb` 时，滑块上的一个触点沿长度为 `trackLength` 的轨道拖动它，偏移按比例跟随；第二个触点会被拒绝。`scroll.thumb` 给出滑块该画在哪里：轨道上的 `start` 和 `length`。长度是可见内容所占的比例，不短于 `minimumLength`（默认 16），也不超过轨道。`dragging` 和 `onDragChange` 报告拖动状态。取消、禁用、释放以及滑块离开舞台都会结束拖动。

### 平移内容

给出 `pan` 时，从视口或其内部任何东西上开始的触点都能拖动内容，空白处和行上都一样：

```js
const scroll = createScrollControl({
  viewportLength: 140,
  contentLength: rows * rowHeight,
  pan: { input, target: viewport },
  onScroll: offset => { content.y = -offset; },
  onPanChange: panning => paintScrollbar(panning),
});
```

`pan.target` 是视口，内容滚动时它本身保持不动：是被裁剪的容器，而不是内容。触点移动超过 `pan.slop` 个舞台单位（默认 12，与[轻触](multi-pointer-input.md)的距离相同）后才开始平移。更短的移动仍是对起点处对象的一次按下，所以轻触一行仍会激活这一行。此后内容沿该轴与触点一比一移动，从触点越过阈值时所在的位置算起，不会跳动。到达任一端时内容停住而触点继续；触点一往回移，内容立即重新移动。松手后平移会[继续滑行](#平移后的滑行)。`panning` 和 `onPanChange` 报告平移状态。

`pan.pointerTypes` 指定哪些指针可以平移，默认是 `['touch']`。加上 `'mouse'` 就能用鼠标拖动，适合光标代替手指的展台或游戏；加上 `'pen'` 则可用触控笔。滚轮、滑块、按键和语义树的行为不变：平移只是移动同一个偏移的又一种方式。

平移接管一个触点时，持有它的[动作控件](#移动与动作)（按钮、开关或多选一的一项）会立即松开，无论在哪里结束，它的松开都不会激活。从视口内的范围控件、移动控件或滚动条滑块上开始的触点属于那个控件，永远不会平移。同一时间只有一个触点平移；第二个触点留给它开始时所在的对象。

视口可以嵌套。从多个视口内开始的触点交给沿其轴移动的最内层视口；先横向移动的触点（例如在竖直列表上横扫）留给外层视口。在触点方向上已经到头的视口，会像滚轮那样把触点交给外层仍能移动的视口；外面没有这样的视口时，它保留这个触点，使这次拖动不会按下任何东西。

[UI 根](ui-data-panel.md)的列表从其句柄的 `target`（容纳各行的显示对象）平移：`pan: { input, target: list.target }`，并在 `onScroll` 中调用 `list.setScrollOffset(offset)` 再发布根。托管列表的行离开视口后会被回收，而触点属于它开始时所在的那一行，所以从某一行开始的平移会在这一行离开列表时结束，例如手指被拖出列表边缘时。列表保留已经到达的偏移。

### 平移后的滑行

Engine 7.1.0 让松手后的平移像手机上的列表一样继续滑行。`pan.momentum` 除非设为 `false`，否则就是开启的；默认只有触摸会滑行：

```js
const scroll = createScrollControl({
  viewportLength: 140,
  contentLength: rows * rowHeight,
  pan: { input, target: viewport, momentum: { timeConstant: 0.4 } },
  onScroll: offset => { content.y = -offset; },
  onGlideChange: gliding => paintScrollbar(gliding),
});
```

**松手速度**由触点自己的采样得出：从触点开始起，它沿该轴的位置和各自的时间戳。取松手前最后 100 毫秒内各采样（含松手那一刻）位置对时间的最小二乘斜率。它只取决于触点去了哪里、何时去的，与画帧或送达移动事件的频率无关。松手前静止了 100 毫秒的触点在这个窗口里没有采样，不会滑行；被取消的触点从不滑行。快于 `maxSpeed`（默认每秒 8000 个视口单位）的松手按这个速度滑行；慢于 `minSpeed`（默认 50）的松手不滑行。

**减速曲线**是时间常数为 τ 的指数衰减，τ 即 `timeConstant`，默认 0.325 秒：滑行每一秒都损失同样比例的速度。设松手速度为 `v`，经过 `t` 秒后已走过 `v·τ·(1 − e^(−t/τ))`，速度为 `v·e^(−t/τ)`，总共走 `v·τ`；经过 τ 秒速度降到约 37%。位置按松手以来的时间直接算出，而不是逐个时钟跳动累加，所以同一次轻扫在每秒 30 跳和每秒 120 跳下走得一样远。剩余距离不足半个单位时，它直接落到终点并结束。

**到达两端**时滑行停止：偏移始终在 0 到 `maximum` 之间，不会越过端点，也不会回弹，没有越界滚动。朝偏移已在的那一端松手不会滑行；滑行途中内容变短，会在新的端点结束滑行。

**时间**取自指针输入所属 Engine 的[时钟](游戏时间核心契约.md)，从松手那一刻算起。宿主推进时钟时滑行才移动，并跟随它的[时间倍率](游戏时间核心契约.md#时间倍率)：小于 1 时变慢，为 0 时和时钟暂停时停住。速度按触点的时间测得，按游戏时间消耗；倍率为 1 时两者相同。

**停止。**在视口或其中任何对象上开始的触点会接住滑行：内容停在当时的位置，这个触点还可以接着平移。如果滑行当时的速度仍不低于 `minSpeed`，接住它的触点不会按下任何东西：它下面的按钮像被平移接管时一样松开，所以止住列表的手指不会点中落下处的那一行。更慢的滑行被接住时，这次按下照常成为一次轻触。任何滚动调用（`scrollTo`、`scrollBy`，包括 `scrollBy(0)`、`line`、`page`、`toStart`、`toEnd`）、滚轮、拖动滑块、`setEnabled(false)` 和 `dispose()` 也会结束滑行。`gliding` 和 `onGlideChange` 报告滑行状态。

`momentum.pointerTypes` 指定松手后会滑行的指针种类，默认 `['touch']`；某种指针还要能通过 `pan.pointerTypes` 平移才会滑行。`momentum: true` 即默认滑行，`momentum: false` 不滑行。接受的取值为：大于 0 且不超过 10 秒的时间常数，大于 0 且不超过 1,000,000 的 `maxSpeed`，从 0 到 `maxSpeed` 的 `minSpeed`；其他取值以 `UI_CONTROL_OPTIONS` 失败，不是函数的 `onGlideChange` 也一样。

UI 根的列表平移时也会滑行：滑行的每一跳中，它的 `onScroll` 调用 `list.setScrollOffset` 并发布根。[游戏视图](ui-views.md#可滚动视图)的滚动视口在触摸平移后以同样方式滑行，使用默认滑行，没有相应选项。

## 文本框

```js
import { createTextFieldControl } from '@egret/engine/ui';
import { createBrowserTextInput } from '@egret/engine/web/text-input';

const editor = createBrowserTextInput({ canvas, logicalWidth: 480, logicalHeight: 300 });
const name = createTextFieldControl({
  input, target: nameBox, editor, value: sect.name, maxLength: 8, placeholder: '最多 8 个字', label: '名称',
  field: () => ({ x: 40, y: 78, width: 400, height: 40, fontFamily: 'sans-serif', fontSize: 20, color: 0xf3e9d2 }),
  onChange: value => { sect.name = value; redraw(); },
  onEditingChange: () => redraw(),
});
```

这个控件保存应用所绘文本框的文字，它自己不输入任何东西。在 `target` 上完成一次按下，或由按键、[辅助技术](ui-semantics.md)调用 `edit()`，控件就请 `editor` 在 `field()` 指明的位置上方显示一个输入框，此时控件处于 `editing`。[平台文字输入](text-input.md)原样就是这样一个编辑器，因此输入法、手机的屏幕键盘、粘贴和选择都由平台提供。玩家就是这样在自绘的文本框里输入中文的。

- **`field()`** 在每次开始编辑时被调用，返回文本框在舞台上的矩形，以及编辑器请求还接受的其他内容：字体、颜色、对齐。控件补上文字、`multiline`、`password`、`maxLength`、`placeholder` 和 `label`。
- **`value`** 是已提交的文字。输入框打开期间，`draft` 是目前已输入的内容，`composing` 表示输入法是否仍持有未确定的文字，`onInput` 报告这两者。提交编辑时草稿成为值；`onChange(value, previous)` 在 `onEditingChange(false)` 之后调用，并且只在文字确实变化时调用。在 `onEditingChange(false)` 里，新文字是 `draft`；此时调用 `setValue`（例如名字不能为空，要放回原来的名字）会保留设置的文字。
- **结束。**编辑由编辑器结束：单行按回车、点击别处、按 Esc。应用可以用 `commit()` 和 `cancel()` 结束它。取消的编辑不改变文字。禁用或销毁控件会取消正在进行的编辑。
- **一个编辑器，多个文本框。**编辑器一次只显示一个输入框。打开第二个文本框时，第一个按编辑器的方式结束，每个控件只听到自己那次会话。
- **`setValue(text)`** 不经编辑直接设置文字，并替换已打开输入框中的文字。`maxLength` 按码点计数，一个汉字或一个表情算一个；超出的部分被截掉。

**文本框处于 `editing` 时不要绘制它的文字。**平台输入框正在显示这些文字，两份文字不可能完全对齐。

应用自己的编辑器需要有 `open(request)`、`commit()`、`cancel()` 和 `setValue(text)`，并且每次会话恰好以请求中的一次 `onCommit(text)` 或 `onCancel()` 结束。控件不会等待一个始终不应答的编辑器：控件自己的 `commit()` 保留草稿，自己的 `cancel()` 丢弃草稿。被要求结束时抛出错误的编辑器，其文字不被采信。

## 按键

控件不监听键盘。[键盘输入](keyboard-focus-input.md)把按键交给获得焦点的显示对象，`createControlKeys` 在那里绑定一个控件的常用按键：

```js
import { createControlKeys } from '@egret/engine/ui';

keyboard.registerTarget({ id: 'apply', target: button });
const keys = createControlKeys({ keyboard, target: button, kind: 'action', control: apply, onPressChange: paint });
```

`keyboard` 是键盘输入。`target` 是获得焦点的显示对象，也可以是它上方的某个对象，因为按键沿显示树向上传递。`kind` 说明这是哪种控件，`control` 是该控件，或任何具有相同方法的对象。

| `kind` | 按键 | 行为 |
| --- | --- | --- |
| `'action'` | 空格、回车 | 松开时：先 `press()` 再 `release()`，一次激活 |
| `'toggle'` | 空格、回车 | 松开时：`toggle()` |
| `'textField'` | 空格、回车 | 松开时：`edit()` |
| `'selection'` | 方向键、Home、End | 按下时，按住期间重复：`next()`、`previous()`、`first()`、`last()` |
| `'range'` | 方向键、Page Up、Page Down、Home、End | 按下时，按住期间重复：`stepBy(1)` 或 `stepBy(-1)`、`stepBy(page)` 或 `stepBy(-page)`、`toMin()`、`toMax()` |
| `'scroll'` | 所在轴的方向键、Page Up、Page Down、Home、End | 按下时，按住期间重复：`line()`、`page()`、`toStart()`、`toEnd()` |
| `'movement'` | 方向键和 W A S D 键位 | 按住期间：按当前按住的键调用 `setDirection(x, y)` |

- **激活等到松开。**因此打开文本框的那个键不会被输入进去，按住时不断重复的键也只激活一次。键按住期间 `keys.pressed` 为 true，并且已通过 `onPressChange` 报告，所以按住的键可以和按下一样绘制：`control.pressed || keys.pressed`。按住期间失去焦点，或页面失去焦点，这次按住就此结束，不产生激活。同一时间只有一个键在激活。
- **多选一**可以用 `orientation: 'horizontal'` 或 `'vertical'`，把与它垂直的方向键留给外面。即使在不回绕的一端，它的键也会被接管，与原生选项组一样，因此页面不会在它下面滚动。
- **范围**用右方向键和上方向键增大，用左方向键和下方向键减小，每次一步。Page Up 和 Page Down 移动 `page` 步，不写时为十步。`orientation` 把与它垂直的方向键留给外面。即使在两端，它的键也会被接管，与原生滑动条一样，因此页面不会在它下面滚动。
- **滚动**只在按键确实移动了它时才接管该键。到头以后，按键继续交给外层视口或页面，与滚轮一致。
- **移动**把按住的键相加。相反的键互相抵消，斜向不会更快。`keys: 'arrows'` 或 `'wasd'` 只绑定其中一组。字母指的是键盘上的位置而不是字符，所以在任何键盘布局上都是同样的四个键。
- **下方已接管的键，上方不再处理。**更靠近焦点的显示对象已经接管的键会被绑定跳过，所以滚动视口里的按钮、视口里的视口都各自得到自己的键。
- **快捷键不属于控件。**与 Alt、Control 或平台键一起按下的键会被忽略。Shift 不算快捷键。
- 被禁用的控件不接管任何键。绑定接管的键会让 `keyboard.keyDown` 返回 `true`，页面据此不再处理该键。
- **被禁用的控件也不应该是停靠点。**绑定并不拥有停靠点，所以由应用来说明：保存 `keyboard.registerTarget` 的返回值，在控件被禁用时调用 `update({ disabled: true })`。持有焦点的停靠点此时会失去焦点，所以要先把焦点移走。禁用控件的可能正是一次按键，而停靠点不能在按键处理过程中修改：应在按键结束之后再做，例如放在微任务里。[数值调节示例](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-stepper/README.zh-CN.md)就是这样做的。

`dispose()` 结束当前的按住且不激活，停止按键正在操纵的移动，并不再监听。应先销毁绑定，再销毁它的控件。绑定不移动焦点：注册停靠点以及在它们之间移动属于[键盘输入](keyboard-focus-input.md)。

文本框打开期间按键属于平台输入框。编辑结束后，应用用 `keyboard.focus(id)` 把焦点交还给这个文本框。

**一个组是一个停靠点。**把各个选项放在同一个显示对象里，把这个对象注册为停靠点，并只在它上面绑定一次该组的按键。这样选择在组内移动时焦点一直留在组上：Tab 进入和离开该组各一次，按住方向键可以连续经过各个选项，焦点框由应用画在被选中的选项上。该选项的语义节点就是获得焦点的节点。示例都是这样做的。

## 绘制状态

控件报告状态，外观由应用选择。[主题](ui-theme-generations.md)为 `default`、`hover`、`pressed`、`disabled`、`focus`、`checked`、`selected` 和 `expanded` 提供皮肤名称，`selectUiSkin` 给出当前成立的状态所对应的名称：

```js
import { selectUiSkin } from '@egret/engine/ui';

const name = selectUiSkin(theme.skins.button, {
  disabled: !apply.enabled, pressed: apply.pressed || keys.pressed, hover: hovered.hovered, focus: ringed });
```

几种状态同时成立时，按玩家读取控件的顺序取第一个：不可用、按住、已设置（`checked`、`selected`、`expanded`）、获得焦点、被指向。皮肤没有为某个状态命名时，落到下一个成立的状态，最后落到 `default`。第三个参数可以给出另一种顺序，未列入其中的状态永远不会被选中。

皮肤为每个状态提供一个名称，而不是为每种组合提供一个。按住或被指向时仍需保持“已设置”外观的控件，应为它的已设置值使用单独的皮肤，就像示例里的开关那样：`skins.control` 和 `skins.controlOn` 按值选择，各自带有自己的 `hover`。焦点框通常画在皮肤旁边，而不是作为皮肤被选中。

## 已检查的内容

| 检查 | 范围 |
| --- | --- |
| [`tests/ui/ui-controls.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-controls.test.mjs) | 真实 Engine 上的移动与动作 |
| [`tests/ui/ui-state-controls.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-state-controls.test.mjs)，13 项 | 真实 Engine 上的悬停、开关和多选一，严格 TypeScript 消费者，以及导出 |
| [`tests/ui/ui-row-target.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-row-target.test.mjs)，4 项 | 真实 Engine 和真实 UI 根上，在行绑定得到的显示对象上使用悬停控件和动作控件：滚走的行、重新绑定的行，以及严格 TypeScript 消费者 |
| [`tests/ui/ui-scroll-control.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-scroll-control.test.mjs)，13 项 | 真实 Engine 上的滚动位置：范围、滚轮单位、嵌套视口、滑块及其拖动，以及严格 TypeScript 消费者 |
| [`tests/ui/ui-scroll-pan.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-scroll-pan.test.mjs)，10 项 | 真实 Engine 上的平移：阈值，触摸、鼠标和触控笔，一次按下的按钮和被平移接管的按钮，横越轴向的横扫，嵌套视口和到头时的交接，视口内的滑动条和滑块，禁用和释放，平移之外的滚轮和按键，从一行开始平移列表的真实 UI 根，被拒绝的选项，以及严格 TypeScript 消费者 |
| [`tests/ui/ui-scroll-momentum.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-scroll-momentum.test.mjs)，10 项 | 真实 Engine 上平移后的滑行：减速曲线与落在 `v·τ` 处；移动事件每 1/60 秒、每 1/120 秒和不均匀到达时，每秒 30、45 和 120 跳下走过相同距离；接住快速滑行的触摸不按下任何东西，接住慢速滑行时轻触照常按下；两端无越界；时间倍率 0.5 和 0，以及暂停的时钟；各选项，只有列出时才滑行的鼠标，静止后抬起的手指和被取消的触点；结束滑行的各种操作；列表会滑行的真实 UI 根；游戏视图的滚动视口；以及严格 TypeScript 消费者 |
| [`examples/ui-controls/verify.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-controls/verify.mjs)，7 个场景 | 无头 Chromium 软件 WebGL2 的真实页面：鼠标、触摸和按键通过自动化协议注入，其中包括按住一个键、按住期间失去焦点，以及每种状态实际绘制出的颜色。同一文件另有四个场景检查[语义投射](ui-semantics.md) |
| [`examples/pointer-hover/verify.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/pointer-hover/verify.mjs)，9 个场景 | 真实页面中的滚动控件：滚轮、交还给页面、拖动滑块，以及它的按键和按键交还给页面 |
| [`tests/ui/ui-range-control.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-range-control.test.mjs)，11 项 | 真实 Engine 上的范围内的值：按下、拖动及其两端、第二个触点、内缩的、竖直的和被缩放的轨道、远端不在整数步上的范围的取值、步进、被禁用的控件、经键盘输入送达的按键、语义节点，以及严格 TypeScript 消费者 |
| [`tests/ui/ui-control-keys.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-control-keys.test.mjs)，16 项 | 真实 Engine 上的按键绑定，使用键盘输入和六种控件：按住、重复、失去焦点、快捷键、嵌套目标、销毁、出错的监听器，以及严格 TypeScript 使用方 |
| [`tests/ui/ui-skin-states.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-skin-states.test.mjs)，6 项 | 皮肤给出的名称：每个状态单独成立、每两个状态同时成立、缺失的名称、应用自己的顺序、被拒绝的参数，以及严格 TypeScript 使用方 |
| [`tests/ui/ui-text-field.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-text-field.test.mjs)，17 项 | 真实 Engine 上的文本框，使用测试自备的编辑器：会话、草稿、长度上限、共用编辑器、出错的编辑器和监听器、语义节点，以及以平台文字输入为编辑器的严格 TypeScript 使用方 |
| [`examples/ui-text-field/verify.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-text-field/verify.mjs)，6 个场景 | 无头 Chromium 软件 WebGL2 真实页面中的两个文本框：通过浏览器协议驱动的输入法组字、键盘、一个文本框把编辑器交给另一个、无障碍树、禁用，以及手机配置 |
| [`examples/ui-settings/verify.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-settings/verify.mjs)，9 个场景 | 把控件、按键、文本框、两套主题、托管列表、模态层和语义放在一起的[一个界面](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-settings/README.zh-CN.md)，在无头 Chromium 的软件 WebGL2 中：只用键盘、按下、输入法组字、主题在一帧内切换、模态卡片、辅助技术的请求，以及手机配置。其中一个场景针对滑动条：按下、拖过轨道两端、它的每个按键、按住的键、无障碍树得到的数值，以及手指拖动 |

向悬停、开关和多选一的构建产物逐个写入了二十九个错误，单元测试全部发现。向滚动控件写入的三十二个错误中发现了三十个，其余两个不改变调用者能看到的任何行为。向文本框控件写入的 114 个运算符错误中发现了 112 个，其余两个只是省去一次循环的捷径，不改变任何结果。向按键绑定写入的 100 个运算符错误全部被发现，向皮肤名称选择写入的 22 个也全部被发现。向范围控件写入的 95 个运算符错误中发现了 94 个，剩下的一个不改变任何结果，因为正好落在远端的一步无论如何都是远端。向范围按键写入的 15 个错误全部发现。

## 尚未完成

- 没有人操作过示例。所有输入都是注入的。
- 按键绑定是用无头 Chromium 在美式布局下的按键运行的。没有运行其他键盘布局、实体键盘、游戏手柄，也没有运行读屏软件自己的按键命令。
- 绑定按从左到右的阅读方向：右方向键是 `next()`，在滑动条上是增大。从右到左的选项组或滑动条由应用自行绑定。
- 滑动条在获得焦点后通过它的按键移动，读屏软件也是这样移动 ARIA 滑动条的。一些手机辅助技术会发送指定数值的请求，这种请求没有传递。
- 这些控件没有在硬件 GPU、WebGPU、已安装的 Edge、Safari、Firefox 和真实手机上运行。
- [语义投射](ui-semantics.md)为这些控件提供角色、名称和状态，并对照无头 Chromium 的无障碍树做了检查。没有运行任何读屏软件或其他辅助技术。
- 滑行没有弹性越界：内容停在两端。托管列表中从某一行开始的平移会在这一行离开列表时结束。
- 平移是在 Node 中向真实 Engine 注入触点检查的。2026 年 12 月 10 日，在 Windows 上用 Node 26.7.0、Playwright 1.65.2 和默认无头启动的 Edge 158.0.4370.61，通过 Chromium 协议向一个使用已构建公开入口的页面注入触摸轻扫，WebGL2 和 WebGPU 各一次，时钟由 `requestAnimationFrame` 推进：每次滑行在约 280 帧中每一帧都与曲线相差不超过 10⁻¹³ 个单位，并按页面收到的触点速度落在 `v·τ` 处；第二次触摸使它停在原处；时间倍率为 0 时它停住。该页面不保存在仓库中。没有真实的手指、鼠标或触控笔做过平移或滑行，也没有在手机上运行。
- 文本框没有用真实输入法、真实屏幕键盘和系统剪贴板运行过：组字是通过 Chromium 的协议驱动的。
- 这个文本框不是托管 UI 的编辑器：托管行内的[原生编辑](native-text-editing.md)保持自己的契约。虚拟列表不是用这些控件构建的。
- 在虚拟列表被回收的行上做选择属于列表自身，不属于这个选项组。
