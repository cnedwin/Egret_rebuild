# 界面栈

[English](../../en/docs/ui-screen-stack.md) | 简体中文

有多个界面的游戏每次都需要同样的规则。商店在地图上面打开，地图在后面等着。对话框提出一个问题，把答案交给提问的一方。返回键关闭前面的界面，但不关游戏开始时的那个界面。两个对话框不会叠在一起出现。`@egret/engine/ui` 的 `createUiScreenStack` 负责这些规则。它不画任何东西：每个界面由它的定义创建，栈通过界面的句柄告诉它什么时候显示、被盖住、露出、到最前面或关闭。

## 层

| 层 | 是什么 | 会不会盖住下面的界面 |
| --- | --- | --- |
| `page` | 一个完整的界面：地图、商店、背包。页面组成一个栈 | `fullScreen`（默认）的页面会盖住它下面的页面 |
| `popup` | 页面上方的面板：菜单、选择器、道具详情 | 从不 |
| `modal` | 必须回答的问题：一次只显示一个，其余的排队 | 从不 |

最前面的界面（`active`）是正在显示的 modal，或者最上面的 popup，或者最上面的页面。只有它应该接收输入。

## 用法

```js
import { createUiScreenStack } from '@egret/engine/ui';

const screens = createUiScreenStack();
const Shop = {
  id: 'shop',
  layer: 'page',
  open(context) {
    const panel = drawShop(context.params.tab);       // 游戏自己画的
    return {
      show: () => (panel.visible = true),
      cover: () => (panel.visible = false),          // 一个全屏页面盖在了它上面
      reveal: () => (panel.visible = true),
      close: () => panel.dispose()
    };
  }
};
const Confirm = {
  id: 'confirm',
  layer: 'modal',
  open(context) {
    const card = drawQuestion(context.params.text, answer => context.close(answer));
    return { close: () => card.dispose() };
  }
};

void screens.open(Shop, { tab: 'gear' });
if (await screens.open(Confirm, { text: '卖掉这把剑？' })) sell();
```

- `open(screen, params)` 打开一个界面：它立即占据自己的位置，在它的 `open` 完成时显示。界面关闭时 Promise 兑现：值是传给 `context.close(result)` 或 `close(screen, result)` 的内容；如果是返回键、`popTo`、`replace` 或 `closeAll` 关掉的，值是 undefined。不需要等结果的页面可以不写 `await`。
- 打开一个已经打开或正在创建的界面时，参数相同就得到同一个 Promise，所以连点两下只会打开一份奖励。参数不同就以 `UI_SCREENS_ALREADY_OPEN` 拒绝：这样的界面由游戏自己排队，一个接一个打开。
- `back()` 做返回键做的事：按最前面界面的 `back` 处理，可以是 `'close'`（默认）、`'none'`，或一个要调用的函数。栈里只剩一个页面时，它不会关掉这个页面。结果表示是否做了什么。把 Escape 和安卓返回键绑到它上面。
- `replace(page, params)` 关闭最上面的页面，并在原处打开另一个。`popTo(screen)` 关闭某个界面上面的所有界面。`closeAll(layer?)` 关闭一层，或关闭全部，包括排队中的 modal。
- 界面关闭时 `context.signal` 会被中止：把它交给界面发起的请求。`context.covered` 和 `context.active` 表示界面当前的状态。
- `snapshot()` 给出以下各项的 id：页面、popup、正在显示的 modal、排队的 modal、最前面的界面和被盖住的页面。`onChange(listener)` 在栈变化时收到通知，具体时机见下面的调用顺序一节。

## 调用顺序

打开时依次调用：`open`、`show`、被它盖住的页面的 `cover`、原来在最前面的界面的 `deactivate`、新界面的 `activate`。关闭时，如果它在最前面先调用 `deactivate`，然后是 `hide`、`close`，再对关闭后最前面的界面调用 `reveal` 和 `activate`。之后打开下一个排队的 modal。一次调用关闭多个界面时（如 `popTo` 和 `closeAll`），从最上面开始关，全部关完后栈才移动一次最前面的界面。

`open` 抛错或被拒绝的界面不会保留，它的 Promise 以抛出的内容拒绝。句柄的调用抛错不会让栈停下：这次变化照样完成，第一个错误让发起这次变化的调用被拒绝，之后的错误交给 `onError`，没有的话报给页面。`open` 和 `replace` 的 Promise 是界面的结果，这类错误全部交给 `onError`。`onError` 或监听器自己抛错时，错误报给页面，这次变化照样进行。

默认情况下，交给 `onChange` 的监听器在快照每次变化后收到通知，而且只在这时通知：界面显示出来、显示中的界面被关闭、modal 进入或离开排队、最前面的界面改变、页面被盖住或露出，或者 `dispose()` 关闭了栈。一次调用关闭多个界面时，全部关闭之后只通知一次。不改变这些内容的调用不会通知，例如关闭一个已经关闭的界面、对上面没有别的界面的界面使用 `popTo`，或者对没有界面的层使用 `closeAll`；正在创建的界面被关闭或创建失败时，如果没有改变这些内容，也不会通知。使用 `calls: 'in-turn'` 时，监听器在 7.2 通知的时机收到通知，见下一节。

## 调用何时生效

每个调用按发出的顺序生效，在调用返回之后各自占一轮，都不等待界面自己的 `open`。界面在 `open` 未完成时占据自己的位置，完成时显示，所以后要求的界面可能先显示，按各自的位置在它上面或下面。界面的 `open` 可以等待同一个栈，例如用 `await screens.open(Confirm)` 提问。正在创建时就被关闭的界面永远不会显示：它的 Promise 立即兑现，signal 立即中止，它的 `open` 之后交出的句柄只会收到 `close`，之后抛出的错误也与任何人无关。返回键会关闭正在创建的界面，除非它是唯一的页面，或者它的 `back` 是 `'none'` 或一个函数；函数只对已经显示的界面调用。

界面并行创建。需要另一个界面加载的内容的界面，在自己的 `open` 里等待那次加载。要让加载界面一直留到某个页面显示，就在那个页面的 `show` 里关闭它；`await screens.open(Game)` 会一直等到游戏界面关闭：

```js
const Game = {
  id: 'game',
  layer: 'page',
  async open(context) {
    const level = drawLevel(await loadLevel(context.signal));   // 这期间加载界面一直显示
    return { show: () => void screens.close(Loading), close: () => level.dispose() };
  }
};
void screens.open(Loading);
void screens.open(Game);
```

`createUiScreenStack({ calls: 'in-turn' })` 保留 7.2 的顺序：每个调用都等之前的调用完成，包括仍在创建的界面；关闭 modal 的调用（例如 `close` 或返回键）要等到排队的下一个能创建成功的 modal 显示出来，或者不再有 modal 排队时才完成。监听器在 7.2 通知的时机收到通知：界面显示出来或创建失败之后；`closeAll`、`dispose()`、界面自己的关闭和对显示中的界面使用 `popTo` 之后，即使什么都没关闭；关闭了界面的 `close`、返回键或 `replace` 之后；以及 `dispose()` 关闭栈之后再通知一次。modal 进入排队或离开排队开始创建时不通知；某个 modal 创建失败时，要等到排队的下一个能创建成功的 modal 显示出来，或者不再有 modal 排队时才通知。它适合按这个顺序编写的界面，例如一个页面要用到在它之前打开的页面加载的内容。这个顺序已知的卡住情形依然存在：`open` 里等待同一个栈上某个调用的界面永远打不开，之后的 `dispose()` 也永远不会完成；`open` 永远不完成的界面会挡住之后的所有调用，包括返回键和 `dispose()`，它的 signal 也不会被中止；如果这个界面是下一个 modal，关闭前一个 modal 的那次调用也不会完成，在它之前创建失败的 modal 也不会通知给监听器。如果界面的 `open` 立即返回句柄，两种顺序的结果相同，只是通知监听器的时机不同。

## 上限与拒绝

一个栈最多容纳 32 个打开、正在创建或排队的界面，可以用 `maxScreens` 改成别的数（最多 256）；正在创建时就被关闭的界面立即不再计数。无法使用的选项，例如 `'at-once'` 和 `'in-turn'` 以外的 `calls`，以 `UI_SCREENS_OPTIONS_INVALID` 拒绝。定义缺少 id（由字母、数字、`.`、`-` 和 `_` 组成）、层或 `open` 函数时，以 `UI_SCREENS_DEFINITION_INVALID` 拒绝。栈满了以 `UI_SCREENS_FULL` 拒绝；正在销毁或已经销毁的栈（从调用 `dispose()` 起）以 `UI_SCREENS_CLOSED` 拒绝；再次调用 `dispose()` 得到第一次的 Promise。

## 检查了什么

`tests/ui/ui-screen-stack.test.mjs` 在 Node 里检查这个栈：

- 页面被盖住和露出，以及只剩第一个页面时按返回键；
- 关闭时交回结果，以及 signal 被中止；
- modal 排队，以及排队的 modal 没创建就被关掉；
- 参数相同时得到同一个 Promise，参数不同时被拒绝；
- 各种 `back` 设置、`popTo`、`replace` 和 `closeAll`；
- 创建失败的界面，以及抛错的句柄；
- 两种顺序下：界面自己的 `open` 里发出的调用、`open` 永远不完成的界面、正在创建时就被关闭的界面，以及对正在创建的界面使用返回键、`popTo` 和 `closeAll`，还有界面数量上限；
- 同一轮里的多个调用、紧跟在其他调用之后的 `replace`、关闭一个没有打开的界面，以及抛错的钩子、`onError` 和监听器；
- 使用 `calls: 'in-turn'` 时调用之间互相等待，以及有 modal 排队时 `close`、返回键和 `closeAll` 在这个顺序下何时完成；
- 两种顺序下监听器何时收到通知，包括 modal 排队和从未显示的界面；
- 各种拒绝，包括从调用 `dispose()` 起的拒绝。

栈不画任何东西，所以画面和输入要在基于它的界面上检查。

## 设计说明

LumioGames 的 LGUI 有五层、一个栈和一个 modal 队列，关闭时交回结果，重复打开同一个界面时检查参数是否相同。这里的规则参照了它的设计，把它作为参考研究过，没有用它的任何代码。这里的栈与绘制和任何界面格式都分开，所以 `play` 游戏、托管的 UI root 或用数据描述的界面都能使用它。

调用不等待界面自己的 `open`，因为栈如果在它调用的代码运行期间挡住自己的调用，一旦那段代码反过来调用这个栈，就会永远停住。为此研究过的导航栈，Flutter 的 `Navigator`（3.32.0）、Phaser 的 `SceneManager`（v3.90.0）、Godot 的 `SceneTree`（4.4-stable）以及 Android `androidx.fragment` 的延迟过渡，都在一个很短的步骤里应用调用，让界面在自己内部加载。只参考了它们的行为，没有用它们的任何代码。

## 11 月 27 日真机补验

11 月 27 日实测：屏幕栈与命名 UI 测试器既有 Node 用例 12/12 通过；真机浏览器测试覆盖模态阻断、确认和部分视图生命周期。尚未逐项验收真机上的所有屏幕栈切换。 [真机观测及剩余范围](november-27-claude-hardware.md).
