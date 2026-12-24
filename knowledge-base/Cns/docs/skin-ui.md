# 皮肤界面：用自己的图片做界面

[English](../../en/docs/skin-ui.md) | 简体中文

有自己美术的游戏，也想要自己的控件：按下会换图的按钮、画好边框的窗口、一张张卡片排成的列表。`createSkinUi` 就是用来在 [`play`](play.md) 做的游戏里搭这种界面的。三样东西各管一摊：

- **盒子**管摆放：靠边、居中，或者排成一行、一列、一个格子。
- **控件**管触摸和状态：按钮、开关、滑条、滚动区、列表、输入框、弹窗。
- **皮肤**管样子。皮肤是一个函数，往盒子里放图片和文字，再说清每种状态是什么样。

控件有现成图片时就用它。白鹭 5 的游戏重写时，界面也搬到这里：皮肤接替 EXML，控件接替 EUI。[从 EUI 改写](#从-eui-改写)一节列出了每个控件、每个属性现在怎么写。

引擎还有另外两种做界面的办法，一个游戏里可以混着用：

| 办法 | 谁来画 | 适合 |
| --- | --- | --- |
| 皮肤界面，`@egret/engine/web/skin` | 你的皮肤，用你的图片 | 有自己美术的游戏、长列表、从 EUI 搬来的界面 |
| [用数据描述界面](ui-views.md)，`game.show` | 引擎，用一套自带的样式，颜色可以改 | 没有专门美术的商店、设置、结算，和游戏状态绑在一起 |
| [只管状态的控件](ui-controls.md)，`@egret/engine/ui` | 游戏自己 | 用代码画的样子、`play` 以外的界面，焦点和语义都要自己掌握 |

`@egret/engine/ui` 的控件只知道自己有没有被按下、选中、得到焦点，什么都不画。这里的控件就是屏幕上的部件：穿着皮肤，有自己的位置，还负责排好里面的东西。另外两种办法都能用键盘或手柄移动焦点，也能告诉读屏软件屏幕上有什么；皮肤界面还不能。

引擎 7.5.0 起提供 `createSkinUi`，从 `@egret/engine/web/skin` 导入，工具包 `@egret/engine/web/kit` 里也有同样的名字。在 Wing 的工程里，还可以从 `@egret/2d` 和 `@egret/3d` 导入。npm 上的这两个包和发布的单文件为了小巧没有带上它：要用的话，自己打包单文件时加上 `--with skin`。

## 第一个面板

面板上写着还剩几颗种子，点一次按钮种下一颗，种完按钮变灰。它要四张图片：`art/button_up.png`、`art/button_down.png`、`art/button_off.png` 和 `art/panel.png`。

```ts
import { play } from '@egret/engine/play';
import { createSkinUi, type Skin } from '@egret/engine/web/skin';

/** 全游戏的按钮：图片跟着状态换，按住时字往下沉 3。 */
const MainButton: Skin = (ui, root) => {
  root.natural({ width: 220, height: 80 });
  const back = ui.picture({ in: root, width: '100%', height: '100%', picture: 'button_up' }),
    label = ui.label({ in: root, centerX: 0, centerY: -4, size: 28, bold: true });
  return {
    label,
    show(state) {
      back.set({ picture: { up: 'button_up', down: 'button_down', disabled: 'button_off' }[state] });
      label.set({ centerY: state === 'down' ? -1 : -4 });
    }
  };
};

await play({
  width: 720,
  height: 1280,
  fit: 'fixedWidth',
  background: 0x1d3b2a,
  async setup(game) {
    const ui = createSkinUi(game, {
      picture: name => `art/${name}.png`,
      // 图片拉伸时不变形的边：左、上、右、下。
      slices: { button_up: [40, 30, 40, 30], button_down: [40, 30, 40, 30], button_off: [40, 30, 40, 30], panel: [44, 44, 44, 44] },
      skins: { button: MainButton }
    });
    await ui.load(['button_up', 'button_down', 'button_off', 'panel']);

    let seeds = 3;
    const panel = ui.box({ in: ui.screen(), centerX: 0, centerY: 0, width: 560, layout: 'column', align: 'center', gap: 24, padding: 48 });
    ui.picture({ in: panel, loose: true, width: '100%', height: '100%', picture: 'panel' });
    const words = ui.label({ in: panel, size: 32, text: `还剩 ${seeds} 颗种子` }),
      plant = ui.button({
        in: panel,
        text: '播种',
        onTap() {
          seeds--;
          words.text = `还剩 ${seeds} 颗种子`;
          plant.enabled = seeds > 0;
        }
      });
  }
});
```

几条到处都一样的约定：

- **放哪儿写在 `in` 里。** 最外层的盒子是 `ui.screen()`，它和窗口一样大，窗口变了、手机转了都跟着变。
- **`set({ … })` 改部件显示什么、站在哪儿**，建的时候有哪些选项，这里就能给哪些。没写的不动，写成 `undefined` 就是去掉。常改的还可以直接赋值：`label.text`、`button.enabled`、`slider.value`。回调用赋值换：`button.onTap = …`。
- **代码里改值不触发回调**，手指才触发。有两个回调谁改的都会叫：滚动区的 `onScroll` 和分页的 `onTurn`。
- 长度是舞台单位，时间是秒，颜色是 `0xRRGGBB`，角度是度。
- **每个部件都是一个 `Sprite`。** `x`、`alpha`、`scaleX` 可以直接赋值，也能交给 `game.tween`。部件缩放、转动以后，外面的盒子会给它重新留地方。
- **`dispose()` 收掉一个部件**和里面的一切，连同监听和动画，外面的盒子自动补位。`box.clear()` 只清空盒子里的东西。
- 回调和皮肤里抛出的错交给 `onError`，界面和游戏照常往下走。`show`、`update` 和进度条的 `words` 也算在内。
- **界面走自己的时间。** 游戏暂停、被 `timeScale` 放慢、被 `hitStop` 顿住的时候，菜单照样按原来的快慢开合、滚动；用 [`frameRate`](play.md#限制帧率) 限制了帧数时也一样。`game.tween` 和 `game.every` 走的是游戏的时间，所以菜单里会动的东西用 `ui.motion`，要逐帧自己算就用 [`ui.time.follow`](#成组的动画)。原生宿主没有网页的帧可用，在那里菜单会和游戏一起停住。

### `createSkinUi` 的选项

| 选项 | 用途 |
| --- | --- |
| `picture` | 把名字换成地址，图片和位图字体文件都从这里找。返回 `undefined` 表示没有。不给就把名字当地址 |
| `slices` | 图片拉伸时不变形的边：`{ 名字: [左, 上, 右, 下] }`。写一次，这张图用在哪里都算数 |
| `fonts` | 数据写在代码里的位图字体：`{ 名字: { picture, data } }`。别的字体用文件 |
| `skins` | 主题：没给皮肤的控件穿什么。没写的种类穿素色的样子，所以没有图片也能先把界面做出来 |
| `sound` | 每次点中按钮、开关、单选按钮时叫它 |
| `onError` | 图片没装上，或者回调、皮肤出了错时叫它，默认写到控制台 |
| `locale` | 文字的语言，如 `'zh-CN'`，默认是浏览器的语言。同一个字在中文和日文里写法不同时，靠它选字形 |
| `neverFirst` | 开了 `wordWrap` 的文字，哪些字符不站在行首：一个正则，默认是数字和收尾的标点。白鹭 5.3 及更早允许数字站在行首，相当于 `/[!),.:?\]}…”、。，！）》】]/` |
| `textInput` | 用什么打字。默认是网页的文本框；页面里有 `wx.showKeyboard` 时，是微信的键盘 |
| `measureText` | 给没有画布的宿主量字用：`(text, font, locale, baseline) => ({ width, actualBoundingBoxAscent })` |
| `onView` | 每个 `ui.view` 穿好皮肤后叫一次 `onView(root, parts)`。编辑器靠它知道自己拿着哪个界面的哪个部件。`ui.view(ShopSkin, { name: 'Shop' })` 给界面起名 |

### 先把图片装好

图片没装好时会晚一点才出现，出现之前不占地方。一屏要用的图先装好再显示；小图放在一次 `load` 里装，256×256 以内的会合到同一张大图上。一帧里最多画 64 张互不相干的图，合在一起的只算一张。

```ts
await ui.load(['coin', 'cat', 'owl'], ['gold.fnt'], share => console.log('装了', Math.round(share * 100)));
```

没拿到的文件会再要三次，手机断一下网不要紧。还是装不上时，其余的照样装好，`load` 再把出了什么错报出来，之后可以再叫它一次。装过的图留到游戏结束。

下面的例子都写在 `setup` 里，每段从空的一屏开始，开头都有这些：

```ts
import {
  textRuns,
  type Skin,
  type SkinBarParts,
  type SkinBox,
  type SkinInputParts,
  type SkinLabel,
  type SkinPressState,
  type SkinRowParts,
  type SkinScrollParts,
  type SkinSliderParts,
  type SkinUi
} from '@egret/engine/web/skin';
// `game` 是 `play` 给的，`ui` 是 `createSkinUi(game, …)`，`root` 是 `ui.screen()`。
```

## 摆放

### 站在哪儿、多大

所有部件建的时候都有这些选项，以后 `set` 和 `place` 也收：

| 选项 | 说的是 |
| --- | --- |
| `x`、`y` | 离盒子左上角多远 |
| `left`、`right`、`top`、`bottom` | 离那条边多远。两边都给就拉到那么宽（高）。负数会伸出边外，`'10%'` 是盒子的几成 |
| `centerX`、`centerY` | 居中，再偏多少。`0` 就是正中 |
| `width`、`height` | 数字，或盒子的几成，如 `'50%'`。不给就和内容一样大 |
| `minWidth`、`minHeight`、`maxWidth`、`maxHeight` | 最小和最大。文字到了 `maxWidth` 就换行 |
| `scale` | 放大多少：一个数，或 `[横, 竖]`。负数是镜像 |
| `anchor` | 部件上的一个点 `[x, y]`：`x`、`y` 说的就是它，转动和缩放也绕着它 |
| `rotation`、`skew` | 转多少度；两条轴各斜多少度 |
| `alpha`、`visible` | 透明度；是否显示 |
| `collapse` | `true`：藏起来时，在排列里不占地方。`'empty'`：还没有字、还没有图时也不占 |
| `loose` | `true`：不参加盒子的排列，按自己的选项站，背景就这样用 |
| `solid` | `true`：整块都接触摸，不会落到下面的东西上 |

还有两个只在建的时候给：`index` 是在盒子里放第几层，默认最上面；`name` 是名字，以后用 `box.getChildByName(name)` 找。

靠边和居中要在盒子里才有用。放进普通 `Sprite` 时不起作用，`onError` 会告诉你。

直接给 `x` 或 `y` 赋值，就以它为准，原来管这个方向的规则到此为止。`place` 改的是规则本身，部件仍然跟着那条边：

```ts
const badge = ui.picture({ in: root, right: 20, top: 20, picture: 'coin' });
badge.place({ right: 60 }); // 仍然跟着右边，离它 60
badge.x = 100; // 从现在起离左边 100；`top` 还在
badge.right = 20; // 又跟着右边了，和 place({ right: 20 }) 一样
console.log('站在', badge.x, badge.y, '离底边', badge.bottom);
```

`left`、`right`、`top`、`bottom`、`centerX`、`centerY` 都能这样读和写，所以动画也能改它们：`ui.motion([[drawer, [{ to: { right: 0 }, seconds: 0.3 }]]])` 让抽屉滑进来，之后窗口大小变了，它仍然贴着那条边。

### 盒子怎样排里面的东西

`ui.box`、`ui.screen` 和每个穿皮肤的控件都是盒子。不写 `layout`，里面的部件各按自己的选项站；写了就一个接一个排：

| 选项 | 说的是 |
| --- | --- |
| `layout` | `'row'` 一行，`'column'` 一列，`'grid'` 格子 |
| `gap`、`rowGap` | 部件之间的间隔；格子的行距不一样时另给 `rowGap`。默认 0 |
| `padding` | 四边留空：一个数，或 `[上, 右, 下, 左]` |
| `align` | 横排时管上下，竖排时管左右，格子里管上下：`'start'`、`'center'`、`'end'`、`'stretch'` 拉满、`'grow'` 拉满但不会比内容小 |
| `justify` | 顺着排的方向，格子里管左右：同上，另有 `'between'`，两头顶着边，剩下的地方平分给间隔 |
| `columns`、`rows` | 格子有几列、几行，写一个就够。都不写就能并排几个放几个 |
| `cell` | 格子的大小 `[宽, 高]`，默认和最大的那个部件一样 |
| `down` | 格子先往下排 |
| `spread`、`spreadRows` | 格子右边、下面多出来的地方给谁：给间隔 `'gaps'`，还是给格子 `'cells'` |

没给尺寸的盒子和内容一样大，内容变了，它和外面的盒子都自己跟着变。`box.together(() => { … })` 可以一次改很多东西，改完只排一次。建盒子时给 `clip: true`，伸出边外的部分就看不见。

**字多了，盒子跟着长高。** 只要有东西决定了宽，不管是 `width`、`maxWidth`、`left` 加 `right` 还是 `'stretch'`，文字就在那里换行，装着它的盒子、窗口、列表的行都跟着长高：

```ts
// 一张告示：宽 480，字要多高就多高。
const card = ui.box({ in: root, centerX: 0, top: 40, width: 480, layout: 'column', align: 'stretch', gap: 12, padding: 28 });
ui.shape({ in: card, loose: true, width: '100%', height: '100%', color: 0x2c5a41, radius: 16 });
ui.label({ in: card, size: 34, bold: true, align: 'center', text: '今晚有霜' });
const news = ui.label({ in: card, size: 26, lineSpacing: 6, wordWrap: true, text: '天黑以前给菜苗盖好草帘。' });
const before = card.height;
news.text = '天黑以前给菜苗盖好草帘。'.repeat(6);
console.log('长高了', card.height > before);
```

```ts
// 屏幕顶上：头像在左，金币在右，数字变长时往左长。
const top = ui.box({ in: root, left: 20, right: 20, top: 20, height: 96, layout: 'row', align: 'center', justify: 'between' });
ui.picture({ in: top, picture: 'cat', width: 80, height: 80 });
const purse = ui.box({ in: top, layout: 'row', align: 'center', gap: 8 });
ui.picture({ in: purse, picture: 'coin' });
const coins = ui.digits({ in: purse, font: 'gold.fnt', text: 80 });
coins.text = 12800;

// 一块面板，左右各留 40，高度是窗口的一半，关闭按钮骑在角上。
const panel = ui.box({ in: root, left: 40, right: 40, top: 140, height: '50%' });
ui.picture({ in: panel, picture: 'panel', width: '100%', height: '100%' });
ui.picture({ in: panel, picture: 'close_up', right: -14, top: -14 });
// 四列，拉开到两边都顶住。
const cells = ui.box({ in: panel, left: 50, right: 50, top: 60, layout: 'grid', columns: 4, rowGap: 16, spread: 'gaps' });
for (const name of ['leaf_1', 'leaf_2', 'leaf_3', 'leaf_4', 'leaf_5', 'leaf_6']) ui.picture({ in: cells, picture: name, width: 100, height: 100 });

// 底下三个按钮平分宽度。
const bottom = ui.box({ in: root, left: 20, right: 20, bottom: 20, height: 80, layout: 'row', gap: 16, align: 'stretch', justify: 'stretch' });
for (const text of ['背包', '委托', '地图']) ui.button({ in: bottom, text });
```

有刘海的手机上，`ui.screen({ area: 'safe' })` 会避开刘海和底部横条盖住的地方。背景放在满屏的那个里，按钮放在这个里。`ui.screen({ layer })` 可以换一层，默认是 `game.ui`；放进另一个整屏的盒子里，也还是和窗口对齐。

```ts
const safe = ui.screen({ area: 'safe' });
ui.button({ in: safe, right: 20, top: 20, text: '设置' });
```

## 皮肤

皮肤是一个函数。`root` 是要打扮的控件，它也是盒子。往里放部件，再把控件要认识的那几个**按下面的名字**交回去：

| 控件 | 认识的名字 | 控件拿它做什么 |
| --- | --- | --- |
| 按钮、开关、单选按钮 | `label`、`icon`、`show(state, on)` | 写字，换图标。`state` 是 `'up'`、`'down'` 或 `'disabled'`，`on` 是开没开 |
| 列表的行、页签 | `update(item)`、`show(state, selected)` | 显示一项；按住、选中时换样子 |
| 进度条 | `fill`、`label` | 满了多少就露出多少 `fill`；写 `30 / 100` |
| 滑条 | `track`、`thumb`、`fill` | 滑块沿 `track` 走，`fill` 从起点拉到滑块 |
| 滚动区 | `barX`、`barY` | 两根滚动条，用 `ui.scrollBar` 建 |
| 滚动条 | `thumb` | 表示内容滚到了哪里 |
| 输入框 | `text`、`prompt`、`show(state, prompts)` | 字打进 `text`，它用 `ui.field` 建。`prompts` 为真时该看见提示文字 |
| 飘字提示 | `label` | 写字 |

哪个都可以不给，控件少了它照样工作。`show` 在皮肤刚穿上时叫一次，以后状态变了才叫。**每种状态的每个值都要写**，这样才能变过去再变回来。皮肤多交回来的东西归游戏自己用：列表里是 `row.parts.名字`，别的控件里用 `getChildByName('名字')`。

`root.natural({ width, height })` 说控件没有另外给尺寸时有多大，`minWidth` 等只说一部分。`root.arrange({ layout: 'row', … })` 让皮肤放进去的东西排起来。

```ts
// 一个小按钮，字多宽它就多宽。开关也能穿。
const Chip: Skin = (ui, root) => {
  root.natural({ minWidth: 120, height: 60 });
  root.arrange({ layout: 'row', align: 'center', justify: 'center', gap: 8, padding: [0, 24, 0, 24] });
  const back = ui.shape({ in: root, loose: true, width: '100%', height: '100%', radius: 30 });
  return {
    // 没有图标时不占地方，字就在正中。
    icon: ui.picture({ in: root, collapse: 'empty', width: 32, height: 32 }),
    label: ui.label({ in: root, size: 24 }),
    show(state, on) {
      back.set({ color: state === 'down' ? 0x244a9c : on ? 0x3f9a5c : 0x3568d4, opacity: state === 'disabled' ? 0.4 : 1 });
    }
  };
};
ui.button({ in: root, x: 40, y: 40, skin: Chip, text: '全部收下', icon: 'coin' });
ui.toggle({ in: root, x: 40, y: 130, skin: Chip, text: '自动', on: true });
```

几个控件只差图片时，写一个生成皮肤的函数：

```ts
const faces =
  (up: string, down: string): Skin =>
  (ui, root) => {
    const picture = ui.picture({ in: root, picture: up });
    return { show: state => picture.set({ picture: state === 'down' ? down : up }) };
  };
ui.button({ in: root, x: 40, y: 40, skin: faces('close_up', 'close_down'), onTap: () => console.log('关') });
```

整屏、整块面板也是皮肤。用 `ui.view` 建，交回来的部件有名字、有类型，外面的盒子叫 `root`：

```ts
function HomeSkin(ui: SkinUi, root: SkinBox) {
  ui.shape({ in: root, width: '100%', height: '100%', color: 0x1d3b2a });
  return {
    title: ui.label({ in: root, centerX: 0, top: 240, size: 56, bold: true }),
    start: ui.button({ in: root, centerX: 0, bottom: 200, text: '开始' })
  };
}
const home = ui.view(HomeSkin); // 和窗口一样大；给了 `in` 就放进别的盒子
home.title.text = '豆子山';
home.start.onTap = () => home.root.dispose();
home.start.tap(); // 和手指点一下一样
console.log('走了', home.root.isDisposed);
```

全游戏的样子写进 `createSkinUi` 的 `skins`，名字有 `button`、`toggle`、`radio`、`bar`、`slider`、`scroll`、`scrollBar`、`row`、`tab`、`input` 和 `toast`。单个控件给了 `skin`，或者列表给了 `item`，就穿自己的。`button.skin = Other` 当场换装。

## 控件

每张表只列控件自己的选项，摆放和排列的选项都通用。带星号的可以直接赋值，带剑号的只在建的时候给，其余的用 `set` 改。

### 文字

```ts
// 左右两边都给了，字就在中间换行。`wordWrap` 不拆开英文单词，收尾的标点也不站在行首。
ui.label({ in: root, left: 40, right: 40, top: 40, size: 26, lineSpacing: 8, wordWrap: true, text: '趁太阳还不高，早点给豆子浇水。'.repeat(6) });
// 一行里有几种样子。带 `link` 的那段能点。
ui.label({
  in: root,
  left: 40,
  right: 40,
  top: 260,
  size: 26,
  text: ['开始就表示同意', { text: '用户协议', color: 0xffd24a, underline: true, link: 'terms' }, '。'],
  onLink: link => console.log('打开', link)
});
// 白鹭 5 的 `HtmlTextParser` 认的写法。
ui.label({ in: root, x: 40, y: 330, size: 26, text: textRuns('找到 <font color="#ffcc00" size="36">×3</font> 颗种子') });
// 一个字一个字出来。
const talk = ui.label({ in: root, x: 40, y: 410, text: '要下雨了，快收衣服。' });
let letters = 0;
talk.reveal(0);
const stop = game.every(0.05, () => {
  talk.reveal(++letters);
  if (letters >= 10) stop();
});
talk.color = 0xbfe8ff;
talk.size = 34;
```

| 选项 | 说的是 |
| --- | --- |
| `text` * | 字符串、数字，或一串字符串和 `{ text, … }`，每段可以另有样子和 `link` |
| `size` *、`color` *、`bold`、`italic`、`underline` | 字号默认 30，颜色默认白 |
| `stroke`、`strokeColor` | 描边往外伸多远，什么颜色 |
| `align`、`verticalAlign` | 盒子比字大时，字站在哪边 |
| `lineSpacing`、`maxLines` | 行与行再离开多远；最多显示几行，多出来的不占地方 |
| `wordWrap` | `true` 不拆开单词。不给就写到哪儿换到哪儿，和白鹭 5 一样 |
| `fontFamily` | 默认是游戏的字体 |
| `onLink` | 点了带 `link` 的一段，把它的 `link` 交过来 |

字画好时 `label.ready` 完成。引擎画的字最大是 512 号。

### 图片、色块、位图字

```ts
ui.picture({ in: root, x: 40, y: 40, picture: 'cat' }); // 原来多大就多大
ui.picture({ in: root, x: 240, y: 40, width: 300, height: 160, picture: 'panel' }); // `slices` 知道它的边
ui.picture({ in: root, x: 40, y: 240, width: 300, height: 60, picture: 'coin', fill: 'repeat' }); // 铺满
ui.picture({ in: root, x: 400, y: 240, picture: 'owl', tint: 0x8090ff });
ui.shape({ in: root, x: 40, y: 340, width: 300, height: 90, color: 0x2c5a41, stroke: 3, strokeColor: 0xffd24a, radius: 16 });
ui.digits({ in: root, x: 40, y: 460, font: 'gold.fnt', text: '+120', letterSpacing: 2 });
```

| 控件 | 选项 |
| --- | --- |
| `ui.picture` | `picture` *，名字；`slice`，只给这一处的边；`fill`：默认 `'stretch'` 拉伸，`'repeat'` 铺满，`'clip'` 不缩放、只裁掉多出来的；`tint` 染色；`blend`：`'add'`、`'multiply'`、`'screen'` 或 `'erase'` |
| `ui.shape` | `color`、`opacity` 是里面的颜色；`stroke`、`strokeColor`、`strokeAlpha` 是往里画的边；`radius` 是圆角，一个数或 `[横, 竖]`。`alpha` 让整块变淡 |
| `ui.digits` | `text` *；`font`，装的时候用的名字；`letterSpacing`、`lineSpacing`、`align`、`verticalAlign`、`tint` |

换图时旧图留到新图装好才走，不会闪一下。

### 按钮

```ts
const start = ui.button({ in: root, centerX: 0, y: 40, text: '开始', icon: 'coin', onTap: () => console.log('开始') });
start.enabled = false; // 换成 `'disabled'` 的样子，点击落到它下面的东西上
start.enabled = true;
// 红点跟着按钮走。`loose` 让它不参加皮肤里的排列。
ui.picture({ in: start, picture: 'dot', loose: true, right: -4, top: -4 });
// 皮肤里写字的那个部件。
(start.label as SkinLabel).color = 0xffe9a8;
ui.button({ in: root, centerX: 0, y: 150, text: '按住我', holdSeconds: 0.6, onHold: () => console.log('按住了') });
// 点击声只写一次。个别按钮可以另给，`false` 是不出声。
ui.sound = () => console.log('嗒');
ui.button({ in: root, centerX: 0, y: 260, text: '安静', sound: false });
start.tap();
```

| 选项 | 说的是 |
| --- | --- |
| `text` *、`icon` * | 交给皮肤的 `label` 和 `icon`。`icon` 可以是图名，也可以是游戏自己做的一张图。从没给过的，就留着皮肤里写的 |
| `enabled` * | 能不能点 |
| `onTap` * | 点中 |
| `onHold` *、`holdSeconds` † | 手指按着不动满这么久，默认 0.42 秒。之后抬起就不算点中。手指挪开超过 12 个单位不算按着不动 |
| `sound` * | 代替 `ui.sound`；`false` 不出声 |
| `skin` * | 样子 |

`pressed`、`state`、`parts` 和 `label` 可以读，`label` 就是皮肤里写字的那个部件。`tap()` 和点一下一样，按钮停用时没有作用。

不是按钮的东西也能点。`ui.onTap(部件, 回调)` 的手感和按钮一样：在它上面按下、又在它上面抬起就算，中间滑多远都行。游戏自己的精灵也可以交给它。它返回一个函数，叫一下就不再听。

```ts
const card = ui.box({ in: root, centerX: 0, y: 360, width: 240, height: 120 });
ui.shape({ in: card, width: '100%', height: '100%', color: 0x2a3658, radius: 16 });
ui.label({ in: card, centerX: 0, centerY: 0, size: 26, text: '翻开' });
const stop = ui.onTap(card, () => stop());
```

`game.onTap` 在手指挪开 12 个单位以后就不算了，在手机上那只有一两毫米。点中里面的东西时，里面的先叫，外面的再叫；里面的写 `event.stopPropagation()`，外面的就不叫。手指按住里面的按钮（或者别的能点的东西）滑到外面再松开，两边都不算点。拦下的是这根手指的 `end` 事件：外面的东西如果为了拖动自己监听 `pointer.events.end`，也就收不到这一次。

### 开关和单选

```ts
const music = ui.toggle({ in: root, x: 40, y: 40, text: '音乐', on: true, onChange: on => console.log('音乐', on) });
music.isOn = false; // 不回调
for (const [i, text] of ['慢', '正常', '快'].entries()) ui.radio({ in: root, x: 40 + i * 200, y: 120, group: 'speed', text, value: i, on: i === 1 });
const speed = ui.group('speed');
speed.onChange = value => console.log('速度', value);
speed.value = 2; // 不回调
console.log('现在的速度', speed.value);
```

开关就是多了 `on` 的按钮，以后用 `isOn` 读写；`onChange(on)` 在 `onTap` 之前叫。单选按钮是多了 `group` † 和 `value` † 的开关：`group` 写一样的名字就是一组，`value` 默认是它的字。整组的 `value`、`onChange`、`members` 在 `ui.group(名字)` 上。再点已经选中的那个，只有 `onTap`，没有 `onChange`。

### 进度条和滑条

```ts
const GoldBar: Skin<SkinBarParts> = (ui, root) => {
  root.natural({ width: 400, height: 32 });
  ui.picture({ in: root, picture: 'bar_back', width: '100%', height: '100%' });
  return {
    fill: ui.picture({ in: root, picture: 'bar_gold', width: '100%', height: '100%' }),
    label: ui.label({ in: root, centerX: 0, centerY: 0, size: 20, stroke: 2, strokeColor: 0x5a2a10 })
  };
};
const water = ui.bar({ in: root, x: 40, y: 40, skin: GoldBar, max: 50, value: 10, words: (value, max) => `水 ${value}/${max}` });
water.value = 42; // 滑过去
ui.bar({ in: root, x: 40, y: 100, width: 400, seconds: 0, max: 1, value: 0.35 }); // 立刻到，也能取小数

const RoundSlider: Skin<SkinSliderParts> = (ui, root) => {
  root.natural({ minWidth: 200, height: 48 });
  return {
    track: ui.picture({ in: root, picture: 'track', width: '100%', centerY: 0 }),
    fill: ui.picture({ in: root, picture: 'track_on', centerY: 0 }),
    thumb: ui.picture({ in: root, picture: 'thumb', centerY: 0 })
  };
};
const volume = ui.slider({
  in: root,
  x: 40,
  y: 160,
  width: 400,
  skin: RoundSlider,
  max: 100,
  step: 5,
  value: 60,
  onChange: value => console.log('音量', value),
  onEnd: value => console.log('存下', value)
});
volume.value = 30; // 不回调
ui.slider({ in: root, x: 520, y: 40, height: 240, vertical: true, value: 7 }); // 竖的，往上变大
```

| 选项 | 进度条 | 滑条 |
| --- | --- | --- |
| `min`、`max` | 0 和 100 | 0 和 10 |
| `value` * | 滑过去；`shown` 是路上正显示的数 | 立刻到 |
| `step` | 一格多少，默认 1；`max − min` 不超过 1 时默认不分格。`0` 是不分格 | 同左 |
| `seconds` | 走完全程用几秒，默认 0.5，`0` 是立刻到 | 按轨道时，滑块走完全程用几秒，默认 0.3 |
| 另外 | `from` 从哪头开始满：默认 `'left'`，还有 `'right'`、`'top'`、`'bottom'`；`words(value, max)` 说 `label` 写什么 | `vertical` †；`enabled` *；`onStart`、`onChange(value)`、`onEnd(value)` *；`dragging` 可以读 |

### 滚动区

```ts
const Bars: Skin<SkinScrollParts> = (ui, root) => ({
  barY: ui.scrollBar({
    in: root,
    vertical: true,
    right: 4,
    top: 8,
    bottom: 8,
    width: 10,
    skin: (ui, root) => ({ thumb: ui.picture({ in: root, picture: 'scroll_thumb', width: 10 }) })
  })
});
const news = ui.scroll({ in: root, left: 40, right: 40, top: 40, height: 400, horizontal: false, skin: Bars, layout: 'column', align: 'stretch', gap: 20, padding: 20 });
for (let i = 1; i <= 12; i++) ui.label({ in: news, size: 26, wordWrap: true, text: `第 ${i} 天：豆苗又长高了一点，蜗牛也回来了，在叶子底下排成一排睡觉。` });
news.scrollTo({ y: 300 }, 0.4);

// 横着滚的地图，上面的东西照样能点。
const map = ui.scroll({ in: root, left: 0, right: 0, top: 480, height: 300, vertical: false });
ui.shape({ in: map, width: 2000, height: 300, color: 0x2f5d8a });
ui.button({ in: map, x: 600, y: 110, text: '三号田', onTap: () => console.log('三号田') });
map.scrollX = 300;
console.log('最远能滚到', map.maxX);
```

放进滚动区的东西就是它的内容 `area.content`，有多大它自己量。写给滚动区的 `layout`、`gap`、`padding` 等也是内容的。

| 选项 | 说的是 |
| --- | --- |
| `horizontal`、`vertical` | 能不能横着、竖着滚，默认都能；内容没有超出的方向不滚 |
| `bounce` | 内容能不能拉过头，默认能 |
| `throwSpeed` | 甩出去多远，默认 1，`0` 是不甩 |
| `enabled` * | `false`：手指拖不动内容，上面的东西照样能点 |
| `skin` † | 滚动条。默认没有；写进 `skins: { scroll: Bars }`，每个滚动区就都有 |
| `onStart`、`onScroll(x, y)`、`onEnd` * | 手指开始滚；内容挪动了；停稳了 |

`scrollX` *、`scrollY` * 是当前位置，`maxX`、`maxY` 是最远能到哪里，`moving` 说它是不是在动。`stop()` 停住，`scrollTo({ x, y }, 秒, 曲线)` 滚过去。`ui.scrollBar` 有 `vertical` † 和 `stays` †（一直显示）；不给 `stays` 时，内容动了它才出现，停下 0.2 秒后隐去。

### 列表

```ts
interface Job {
  readonly name: string;
  readonly coins: number;
  done: boolean;
}
function JobRow(ui: SkinUi, root: SkinBox) {
  root.natural({ height: 100 });
  const back = ui.picture({ in: root, width: '100%', height: '100%', picture: 'card' }),
    name = ui.label({ in: root, left: 28, centerY: 0, size: 28 }),
    claim = ui.button({ in: root, right: 16, centerY: 0, width: 170, height: 64 });
  return {
    claim,
    update(job: Job) {
      name.text = job.name;
      claim.set({ text: job.done ? '已领' : `+${job.coins}`, enabled: !job.done });
    },
    show: (state: SkinPressState, selected?: boolean) => back.set({ picture: selected === true ? 'card_on' : 'card' })
  };
}
const jobs: Job[] = Array.from({ length: 200 }, (_, i) => ({ name: `第 ${i + 1} 件委托`, coins: 10 + i, done: i % 3 === 0 })),
  list = ui.list({
    in: ui.scroll({ in: root, left: 40, right: 40, top: 40, height: 520, horizontal: false }),
    item: JobRow,
    items: jobs,
    gap: 10,
    // 行会随着滚动反复使用，所以行里按钮做什么写在这里。
    onShow({ parts: { claim } }, job, index) {
      claim.onTap = () => {
        job.done = true;
        list.refresh(index); // 这一项变了，把这一行重写一遍
      };
    },
    onTap: (job, index, onButton) => console.log(onButton ? '点了行里的按钮' : '点了一行', index),
    onSelect: index => console.log('选中', index)
  });
console.log('建了几行', list.numChildren);
list.splice(0, 1); // 去掉第一项，原来选中的还是选中
list.scrollToItem(50, 0.3, 'center');

// 格子，比如背包。
ui.list({
  in: ui.scroll({ in: root, left: 40, right: 40, top: 600, height: 400, horizontal: false }),
  layout: 'grid',
  columns: 5,
  gap: 10,
  selected: 0,
  items: ['leaf_1', 'leaf_2', 'leaf_3', 'leaf_4', 'leaf_5', 'leaf_6'],
  item(ui, root): SkinRowParts<string> {
    root.natural({ width: 116, height: 116 });
    const frame = ui.picture({ in: root, width: '100%', height: '100%', picture: 'card_on' }),
      leaf = ui.picture({ in: root, centerX: 0, centerY: 0, width: 90, height: 90 });
    return { update: name => void leaf.set({ picture: name }), show: (_, selected) => frame.set({ visible: selected === true }) };
  }
});
```

放在滚动区里的列表只建看得见的行：1 万项也只有十来行，其余的图片不会去装。没给 `item` 时，一行写的是 `String(item)`。不写 `layout` 时是一列，每行和列表一样宽。

行有多高，有三种说法。**写在皮肤里**，如 `root.natural({ height: 100 })`，不管多少项都只量一次。**不写**，就由这一项的字和图决定。**写在 `update` 或 `show` 里**，可以一项一个样，比如选中的那行展开。后两种在列表拿到数据时，每一项都要量一次：在[后面那张表](#让界面更快)用的 Mac 上，1,000 行文字约 40 毫秒，10,000 行约 0.4 秒，手机上更久。以后用 `splice` 放进去的单独量。

```ts
// 聊天：每行和它的字一样高。
interface Say {
  readonly who: string;
  readonly text: string;
}
const ChatRow = (ui: SkinUi, root: SkinBox): SkinRowParts<Say> => {
    root.natural({ minHeight: 84 });
    const face = ui.picture({ in: root, x: 0, y: 6, width: 72, height: 72 }),
      words = ui.label({ in: root, left: 88, right: 0, top: 10, bottom: 10, size: 26, wordWrap: true });
    return {
      update({ who, text }) {
        face.picture = who;
        words.text = text;
      }
    };
  },
  said: Say[] = Array.from({ length: 60 }, (_, i) => ({ who: i % 2 === 0 ? 'cat' : 'owl', text: '园子的门又开了，进来看看吧。'.repeat(1 + (i % 5)) })),
  chat = ui.list({ in: ui.scroll({ in: root, left: 40, right: 40, top: 40, height: 700, horizontal: false }), item: ChatRow, items: said, gap: 12 });
chat.splice(chat.items.length, 0, { who: 'cat', text: '再加一句，放在最后。' });
chat.scrollToItem(chat.items.length - 1, 0.3, 'end');

// 选中的那行展开。
const Folding = (ui: SkinUi, root: SkinBox): SkinRowParts<string> => {
  const title = ui.label({ in: root, left: 20, top: 18, size: 26 }),
    more = ui.label({ in: root, left: 20, top: 70, size: 22, color: 0xa8c8b4, text: '展开才看得见的说明' });
  return {
    update: name => void (title.text = name),
    show(_state, selected) {
      more.visible = selected === true;
      root.natural({ height: selected === true ? 120 : 64 });
    }
  };
};
ui.list({ in: ui.scroll({ in: root, left: 40, right: 40, top: 780, bottom: 40, horizontal: false }), item: Folding, items: ['铲子', '绳子', '铃铛', '地图', '放大镜'], selected: 1 });
```

| 选项 | 说的是 |
| --- | --- |
| `items` * | 显示什么。换成另一串数据时，位置和选中的序号都留着；`scroll.scrollY = 0` 回到顶上 |
| `item` † | 行的皮肤 |
| `itemFor(item, index)` * | 按数据给每行挑皮肤，一个列表里可以有几种行 |
| `selected` * | 选中第几项，`-1` 是没有。能选几项时，`allSelected` * 是全部 |
| `selects`、`several`、`needsSelection` | `selects: false`：点了不选中。`several`：点一下加一项，再点一下去掉。`needsSelection`：总要选着一项 |
| `onShow(row, item, index)` * | 一行开始显示一项。只为了量高度时也会叫，所以里面只写这一项长什么样 |
| `onTap(item, index, onButton)` * | 点了一行。`onButton` 说手指落在行里的按钮上 |
| `onSelect(index)` * | 点击改变了选中的，在 `onTap` 之后叫 |

`refresh(index)` 重写一行，`refresh()` 重写全部。`splice(从, 去掉几个, ...放进)` 取出几项、放进几项。`row(index)` 是看得见的那一行，`scrollToItem(index, 秒, 'start' | 'center' | 'end')` 滚到那一项。`selectedItem` 是选中的那项数据。

皮肤里建的列表还不知道自己显示的是什么。用 `fill` 说一次，拿回来的列表就有类型了：

```ts
interface Player {
  readonly name: string;
  readonly mine: boolean;
}
type Line = SkinRowParts<Player>;
const Other = (ui: SkinUi, root: SkinBox): Line => {
    root.natural({ height: 70 });
    const name = ui.label({ in: root, left: 20, centerY: 0, size: 26 });
    return { update: player => void (name.text = player.name) };
  },
  Mine = (ui: SkinUi, root: SkinBox): Line => {
    root.natural({ height: 100 });
    ui.shape({ in: root, width: '100%', height: '100%', color: 0x3568d4, radius: 12 });
    const name = ui.label({ in: root, left: 20, centerY: 0, size: 34, bold: true });
    return { update: player => void (name.text = `我：${player.name}`) };
  },
  RankSkin = (ui: SkinUi, root: SkinBox) => ({ rank: ui.list({ in: ui.scroll({ in: root, width: '100%', height: '100%', horizontal: false }) }) });
const { rank } = ui.view(RankSkin, { in: root, left: 40, right: 40, top: 40, height: 500 }),
  players: Player[] = ['小满', '阿青', '豆豆', '大山'].map((name, i) => ({ name, mine: i === 2 }));
rank.fill(players, { itemFor: ({ mine }): Skin<Line> => (mine ? Mine : Other), onTap: player => console.log(player.name) });
```

### 页签和分页

`ui.pages` 里每个部件是一页，只看得见一页。页签是横排的列表。两边接起来以后，谁动另一边都跟着动。没给 `items` 的页签，写的是每一页的 `name`。

```ts
const tabs = ui.tabs({ in: root, x: 40, y: 40, gap: 8 }),
  pages = ui.pages({ in: root, left: 40, right: 40, top: 110, bottom: 40, onTurn: index => console.log('翻到', index) });
for (const name of ['每日', '每周', '主线']) ui.label({ in: ui.box({ in: pages, name, width: '100%', height: '100%' }), size: 28, text: `${name}委托` });
tabs.pages = pages;
pages.selected = 2; // 页签跟着换
console.log('页签', tabs.selected);
```

`ui.tabs` 有列表的全部选项，另有 `pages` *。样子用 `item` 给，或者写进 `skins` 的 `tab`。

### 输入框

```ts
const NameBox: Skin<SkinInputParts> = (ui, root) => {
  root.natural({ width: 400, height: 72 });
  ui.shape({ in: root, width: '100%', height: '100%', color: 0x122a1e, stroke: 2, strokeColor: 0xffd24a, radius: 20 });
  const text = ui.field({ in: root, left: 24, right: 24, top: 0, bottom: 0, size: 28, verticalAlign: 'middle' }),
    prompt = ui.label({ in: root, left: 24, centerY: 0, size: 28, color: 0x86a894 });
  return { text, prompt, show: (state, prompts) => prompt.set({ visible: prompts === true }) };
};
const name = ui.input({ in: root, centerX: 0, y: 200, skin: NameBox, prompt: '给园子起个名字', maxLength: 8, enterKeyHint: 'done', onBlur: value => console.log('名字', value.trim()) });
ui.input({ in: root, centerX: 0, y: 320, prompt: '只收数字', restrict: '0-9', inputMode: 'numeric' });
name.text = '豆子山'; // 不回调
```

打字的时候，浏览器自己的文本框盖在上面，字体、大小、颜色、位置都一样，盒子挪动它也跟着走。所以输入法、手机键盘、粘贴和撤销都是平台自己的，详见[画布上的文字输入](text-input.md)。在微信和抖音小游戏里，会自动弹出平台自己的键盘，按键上方带着平台的输入栏；打字的时候，盒子里也一直显示已经打的字。

| 选项 | 说的是 |
| --- | --- |
| `text` *、`prompt`、`color` | 里面写着什么；空着时显示什么；字的颜色 |
| `maxLength`、`restrict` | 最多几个字；收哪些字：`'0-9a-z'`，`'^…'` 是不收哪些，或一个正则 |
| `password`、`lines` | 显示成圆点；可以写几行 |
| `inputMode`、`enterKeyHint` | 手机弹哪种键盘，回车键上写什么 |
| `enabled` * | 能不能打字 |
| `onFocus`、`onInput(value)`、`onBlur(value)` * | 开始打字；字变了；打完了，不管是按了回车、点了别处还是收起了键盘 |

`edit()` 用代码打开它，手机上只有从点击里叫才会弹键盘。`commit()` 结束打字、留下内容，`editing` 说是不是有人在打字，按 Esc 会放回原来的内容。不要框、只要能打字的一段，用 `ui.field`：文字和输入框的选项它都收，提示的颜色是 `promptColor`。

### 弹窗和飘字提示

```ts
const popups = ui.popups({ dim: 0.7 }); // 一屏一个，写在这里的样式每个窗口都用
function ask(question: string): Promise<boolean | undefined> {
  // 窗口站在正中，和里面的东西一样大。
  const popup = popups.open<boolean>({ layout: 'column', align: 'center', gap: 30, padding: 44, minWidth: 460 });
  ui.picture({ in: popup.body, loose: true, width: '100%', height: '100%', picture: 'panel' });
  ui.label({ in: popup.body, maxWidth: 480, size: 30, wordWrap: true, text: question });
  const buttons = ui.box({ in: popup.body, layout: 'row', gap: 20 });
  ui.button({ in: buttons, width: 180, text: '再待会儿', onTap: () => popup.close(false) });
  ui.button({ in: buttons, width: 180, text: '离开', onTap: () => popup.close(true) });
  return popup.closed; // 窗口关完时给出答案；点旁边关的是 `undefined`
}
void ask('要离开园子吗？豆子还没有摘完。').then(leaves => console.log('离开', leaves));

// 从右边滑进来的一栏，只能用自己的按钮关。
const side = popups.open({
  right: 0,
  top: 0,
  bottom: 0,
  width: 300,
  tapOutside: false,
  enter: { x: 300, seconds: 0.32, ease: 'cubicOut' },
  leave: { x: 300, seconds: 0.2, ease: 'quadIn' }
});
ui.shape({ in: side.body, width: '100%', height: '100%', color: 0x35614a });
ui.button({ in: side.body, centerX: 0, bottom: 40, text: '收起', onTap: () => side.close() });

const toasts = ui.toasts();
toasts.show('收成卖掉了');
```

暂停菜单也是一个窗口。游戏停着，窗口照样动：

```ts
const popups = ui.popups();
game.pause();
const menu = popups.open({
  layout: 'column',
  align: 'center',
  gap: 24,
  padding: 44,
  onOpened: () => console.log('窗口开好了，游戏停着', game.paused),
  onClosed: () => game.resume()
});
ui.picture({ in: menu.body, loose: true, width: '100%', height: '100%', picture: 'panel' });
ui.button({ in: menu.body, text: '继续', onTap: () => menu.close() });
```

`popups.open` 收摆放和排列的选项，它们都是窗口 `popup.body` 的；另外还有：

| 选项 | 说的是 |
| --- | --- |
| `shade`、`dim`、`shadeIn`、`shadeOut` | 遮罩的颜色；多深，默认 0.6；几秒出来，0.18；几秒退去，0.14 |
| `enter`、`leave` | 窗口从什么样子来，到什么样子去：`{ scale, alpha, x, y, seconds, ease }`，`x`、`y` 是离自己位置多远。默认用 0.26 秒从 0.72 长大，用 0.14 秒缩到 0.8 |
| `tapOutside` | 点窗口旁边就关，默认是 |
| `back` | `popups.back()` 能不能关它，默认和 `tapOutside` 一样。手机的返回键、键盘的 Esc 就接到这个调用上 |
| `onOpened`、`onClosed(result)` | 到位了；关完了 |

`popups.closeAll()` 全部关掉，`popups.stack` 是开着的窗口，藏起 `popups.view` 就全都藏起来。窗口下面的东西点不到。后建的在上面，所以 `ui.popups()` 和 `ui.toasts()` 写在整屏之后。

`ui.toasts({ skin, top, step, most, seconds, layer })` 把最新的一条放在 `top`，默认是窗口高度的 `'33%'`。旧的一条条往上挪 `step`，默认 76；自己比这个高的，挪自己那么高。最多看得见 `most` 条，默认 3；每条停 `seconds` 秒，默认 1.7。

### 成组的动画

几个部件一起开始，各走各的步子：

```ts
const badge = ui.picture({ in: root, x: 300, y: 200, picture: 'coin', anchor: [24, 24], scale: 0 }),
  words = ui.label({ in: root, x: 255, y: 270, size: 28, alpha: 0, text: '升级了' }),
  rise = ui.motion([
    [badge, [{ to: { scaleX: 2, scaleY: 2 }, seconds: 0.3, ease: 'backOut' }]],
    [words, [{ wait: 0.2 }, { to: { alpha: 1 }, seconds: 0.2 }]]
  ]);
void rise.play().then(() => console.log('放完了'));
```

一步可以是 `{ to, seconds, ease }`；只有 `{ to }` 就立刻变成那样；`{ wait: 秒 }` 是等着。一轨的第三项写 `{ loop: true }`，走完从头再来，每一圈都从动画开始前的样子走起。`play()` 从头放一遍。再放时，部件先回到第一次放之前的样子；其间被游戏改过的值不动，就从改过的值走起。`pause()` 让一切停在原地，`resume()` 从那里接着走；`stop()` 就此结束。`onEnd` 和 `play()` 的结果同时到。

排成一行、一列的部件放大时会多占地方，把旁边的推开。不想推，就给它套一个大小固定的盒子：

```ts
// 会呼吸的按钮。`centerX` 和 `centerY` 让它从中间放大。
const column = ui.box({ in: root, centerX: 0, top: 400, layout: 'column', align: 'center', gap: 20 }),
  place = ui.box({ in: column, width: 240, height: 80 }),
  begin = ui.button({ in: place, centerX: 0, centerY: 0, width: 240, height: 80, text: '开始' }),
  tries = ui.label({ in: column, size: 24, text: '今天还有三次' }),
  before = tries.y;
const grown = { scaleX: 1.08, scaleY: 1.08 },
  usual = { scaleX: 1, scaleY: 1 };
void ui
  .motion([
    [
      begin,
      [
        { to: grown, seconds: 0.4, ease: 'sineInOut' },
        { to: usual, seconds: 0.4, ease: 'sineInOut' }
      ],
      { loop: true }
    ]
  ])
  .play();
game.after(0.3, () => console.log('变大了', begin.scaleX > 1, '旁边的没动', tries.y === before));
```

步子写不出来的，就每一帧自己算。`ui.time.follow` 每帧把离上一帧过了几秒交过来，直到叫它停：

```ts
// 转个不停的硬币。
const coin = ui.picture({ in: root, x: 360, y: 400, picture: 'coin', anchor: [24, 24] }),
  turning = ui.time.follow(seconds => {
    coin.rotation += 180 * seconds;
  });
coin.own(() => turning.stop()); // 硬币没了，它也停
```

从旁边滑进来的部件，用它自己的 `anchorOffsetX` 或 `anchorOffsetY` 来动：从偏开一段动到 0。盒子不看这两个值，所以旁边的部件不会跟着动；动到一半盒子重新排了一次，部件最后仍停在该在的地方。部件的位置只看 `anchor`：

```ts
// 列表的各行一个接一个浮上来。
const rows = ui.box({ in: root, left: 40, right: 40, top: 500, layout: 'column', gap: 12 }),
  names = ['Hedgehog', 'Fox', 'Badger'].map(text => ui.label({ in: rows, size: 28, text }));
void ui
  .motion(
    names.map((name, i) => {
      name.alpha = 0;
      name.anchorOffsetY = -40;
      return [name, [{ wait: i * 0.06 }, { to: { alpha: 1, anchorOffsetY: 0 }, seconds: 0.25, ease: 'cubicOut' }]];
    })
  )
  .play();
```

盒子里的东西随盒子一起结束：别的部件，还有游戏自己的精灵，例如 `game.sprite`、`game.text` 建的。要留下的，先从盒子里拿出来。

## 触摸怎么算

- **点中**是手指按在控件上，又在它上面抬起。中间可以滑出去再滑回来。在别处抬起不算，来电之类被系统打断的也不算。
- **按住的按钮一直是按下的样子，抬手才变**，手指滑到旁边也一样。列表的行同样如此。
- **滚动优先。** 按着按钮或行的手指开始滚动外面的滚动区时，按钮马上弹起，不算点中。控件被停用、藏起、`dispose()` 时也一样。
- **开始滚动**要在一个方向上挪动满 5 个单位。在那之前挪的不会丢，内容一下跟上来。
- **拉过头**以后，内容只跟着走一半，松手 0.3 秒弹回。
- **甩出去多快**，看抬手前的最后四帧，和白鹭 5 一样。抬手前停了一两帧，照样会甩出去。
- **甩出去的内容**一按就停。不挪动就抬起，算点中手指下面的东西。
- **滚动区套滚动区**时，里面能往那个方向滚就里面滚，否则交给外面。
- **滑条**的滑块跟着按住它的手指走。按在轨道上时滑块滑过去，到了才有 `onChange` 和 `onEnd`。从滑条上开始的拖动不会带动外面的滚动区。
- **行里的按钮**和这一行都会响应点击，用 `onButton` 分开。先选中这一项，再 `onTap`，再 `onSelect`。
- **输入框**点一下打开，从它上面开始滚动不会打开。点别处，或者输入框被藏起、停用、`dispose()`、所在的窗口关掉时，打字结束，内容留着。
- **盒子空着的地方**不接触摸，写 `solid: true` 才接。弹窗的 `body` 本来就接。
- **滚轮**滚动指针下面的滚动区，它到头了就滚外面的。

## 从 EUI 改写

| 从前 | 现在 | 皮肤里部件的名字 |
| --- | --- | --- |
| `Group`、`Component`、`Panel` | `ui.box`；整份皮肤用 `ui.view` | 自己起 |
| `Image` | `ui.picture` | |
| `Label` | `ui.label` | |
| `BitmapLabel` | `ui.digits` | |
| `Rect` | `ui.shape` | |
| `Button` | `ui.button` | `labelDisplay` → `label`，`iconDisplay` → `icon` |
| `ToggleButton`、`CheckBox`、`ToggleSwitch` | `ui.toggle` | 同上 |
| `RadioButton` | `ui.radio` | 同上 |
| `HSlider`、`VSlider` | `ui.slider`，竖的加 `vertical: true` | `track`、`thumb`，`trackHighlight` → `fill` |
| `ProgressBar` | `ui.bar` | `thumb` → `fill`，`labelDisplay` → `label` |
| `Scroller` | `ui.scroll` | `horizontalScrollBar` → `barX`，`verticalScrollBar` → `barY` |
| `HScrollBar`、`VScrollBar` | `ui.scrollBar` | `thumb` |
| `List`、`DataGroup` | `ui.list`，后者加 `selects: false` | 行皮肤里的 `{data.…}` 写进 `update(item)` |
| `TabBar`、`ViewStack` | `ui.tabs` 和 `ui.pages`，用 `tabs.pages` 接上 | |
| `TextInput`、`EditableText` | `ui.input`、`ui.field` | `textDisplay` → `text`，`promptDisplay` → `prompt` |
| `TweenGroup` | `ui.motion` | `play()` 总是从头放，相当于原来的 `play(0)` |
| 主题 `default.thm.json` | `createSkinUi` 的 `skins` | |

| 从前 | 现在 |
| --- | --- |
| `horizontalCenter`、`verticalCenter` | `centerX`、`centerY` |
| `percentWidth`、`width="50%"` | `width: '50%'` |
| `anchorOffsetX`、`anchorOffsetY` | `anchor: [x, y]`。直接写在部件上，是把它临时挪开，动画就这样用 |
| `includeInLayout="false"` | `loose: true` |
| `includeIn="a"` | `visible` 加 `collapse: true`，在 `show` 里切换 |
| `touchThrough="false"` 的容器 | `solid: true`。盒子本来就让触摸透过去，和 `touchThrough="true"` 一样 |
| `scale9Grid="x,y,w,h"` | 写进 `slices`：`[x, y, 宽 − x − w, 高 − y − h]`，宽高是图片的 |
| `fillMode="repeat"`、`"clip"` | `fill: 'repeat'`、`'clip'` |
| `HorizontalLayout`、`VerticalLayout`、`TileLayout` | `layout: 'row'`、`'column'`、`'grid'`。从前 `gap` 默认是 6，这里是 0 |
| `horizontalAlign="justify"`、`"contentJustify"` | `'stretch'`、`'grow'` |
| `requestedColumnCount`、`orientation="columns"` | `columns`、`down: true` |
| `columnAlign="justifyUsingGap"`、`"justifyUsingWidth"` | `spread: 'gaps'`、`'cells'`。`rowAlign` 对应 `spreadRows` |
| `ellipseWidth="32"` | `radius: 16` |
| `currentState = 'got'` | 皮肤交回一个函数，如 `look('got')`，每种状态的每个值都写 |
| `{hostComponent.data.name}`、`Watcher` | 没有自动监听：值在哪里改，就在哪里写 `label.text = …` |
| `TOUCH_TAP`、`Event.CHANGE` | 控件的 `onTap`、`onChange`；列表是 `onSelect`；别的部件用 `ui.onTap(部件, 回调)` |
| `ItemTapEvent.ITEM_TAP` | 列表的 `onTap(item, index, onButton)` |
| 在 `Event.CHANGING` 里 `preventDefault()` | 在 `onSelect` 里把 `list.selected` 写回去，这时画面还没有更新 |
| `itemRendererFunction`、`itemRendererSkinName` | `itemFor`、`item` |
| `ArrayCollection` 的 `addItemAt`、`removeItemAt` | `list.splice(…)`。`itemUpdated(item)` 是 `list.refresh(index)` |
| `allowMultipleSelection`、`requireSelection` | `several`、`needsSelection` |
| `viewport.scrollV`、`scrollPolicyH="off"`、`bounces` | `scroll.scrollY`、`horizontal: false`、`bounce` |
| `autoVisibility = false` 的滚动条 | `stays: true` |
| `labelFunction`、`slideDuration="200"` | `words`、`seconds: 0.2`：单位是秒，不是毫秒 |
| `direction="rtl"`、`"ttb"`、`"btt"` | `from: 'right'`、`'top'`、`'bottom'` |
| `displayAsPassword`、`multiline`、`maxChars` | `password`、`lines`、`maxLength` |

皮肤有自己的状态时，改成一个把每种状态都写全的函数：

```ts
// EXML 里原来是 <e:Skin states="open,taken">，用 `source.taken="…"` 和 `includeIn="taken"`。
function GiftSkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 180, height: 180 });
  const back = ui.picture({ in: root, width: '100%', height: '100%', picture: 'card_on' }),
    taken = ui.label({ in: root, centerX: 0, bottom: 20, size: 24, text: '已领' });
  return {
    look(state: 'open' | 'taken') {
      back.set({ picture: state === 'taken' ? 'card' : 'card_on' });
      taken.set({ visible: state === 'taken' });
    }
  };
}
const gift = ui.view(GiftSkin, { in: root, x: 40, y: 40 });
gift.look('open');
gift.look('taken');
```

## 和白鹭 5 有意不同的地方

| 白鹭 5 | 这里 |
| --- | --- |
| 触摸被系统打断也算点中，拖到一半的内容还会甩出去 | 都不算，内容停在原处 |
| 两根手指按同一个按钮算点两次；抬起任何一根，所有按钮都弹起 | 算一次，每根手指只管自己按着的 |
| 按着按钮或行滚动外面时，它一直是按下的样子，抬手才变 | 一开始滚动就弹起 |
| 按着的按钮被移走后，一直留着按下的样子 | 马上弹起 |
| 单选组停用以后，点上去仍有 `TOUCH_TAP` | 停用的点不中 |
| 从开关上开始滚动，又在它上面抬手，开关会翻 | 不翻 |
| 第二根手指碰到正在拖的滚动区，内容会跳，还会点中一行 | 只认第一根，滑条也是 |
| 沿着滑条拖动，外面的滚动区也跟着滚 | 只动滑条 |
| 里面的滚动区不能往那边滚，也会先占住手指几帧；斜着拖时里外一起动 | 看哪个方向拖得长，马上交给能往那边滚的 |
| 每次抬手都有 `CHANGE_END` | 滚动过才有 `onEnd` |
| 列表的 `CHANGE` 晚一帧 | `onSelect` 当时就叫 |
| 代码里改 `TabBar.selectedIndex`，`ViewStack` 不翻页 | 会翻，每次翻页都叫 `pages.onTurn` |
| 滑条写了 `slideDuration="0"` 时，按轨道只有 `CHANGE` | 也有 `onStart` 和 `onEnd` |
| 换一个 `dataProvider` 会回到顶上 | 位置留着，`scroll.scrollY = 0` 才回去。选中的序号两边都留着 |
| 滚到底的列表变短以后，下面空着一块，碰一下才好 | 马上靠到新的末尾 |
| 能选几项时，新选的排在前面 | 在 `allSelected` 里排在后面；去掉一项以后，`selected` 是剩下的里最后选的 |
| 进度条在路上又得到新值，先跳到上一个目标 | 从正显示的地方接着走 |
| `maximum="1"` 的进度条只有空和满 | 能取小数 |
| 内容停下 12 帧后滚动条隐去 | 0.2 秒后隐去，和帧率无关 |
| 又有描边又有圆角的 `Rect`，四角有细缝 | 没有 |
| 打字的 `CHANGE` 晚一帧，按了几个键就叫几次，但给的都是最后的内容 | 每个键当时就叫 `onInput` |
| 从输入框上开始拖，要多拖几个单位外面才滚 | 和别处一样，5 个单位 |
| 单行的输入框按回车没有反应 | 结束打字；按 Esc 放回原来的内容 |
| 输入框藏起或停用以后，浏览器的文本框还在 | 打字结束，内容留着 |
| 密码在打字时看得见 | 打字时也是圆点 |
| 甩动的速度按整毫秒算 | 按准确的时间算。每秒 60 帧时，同一甩停下的地方最多差路程的 4.4% |

滚轮、带遮罩的弹窗、飘字提示、安全区和长按都是新加的；`splice` 之后选中的还是原来那项、空着的部件不占地方，也是新加的。

## 出了问题

| 看到的 | 原因 |
| --- | --- |
| `A part of an interface has to be put somewhere: …` | 忘了写 `in` |
| `right and bottom of a part have no effect in a plain sprite, …` | 靠边或居中写给了放在普通 `Sprite` 里的部件。外面套一个 `ui.box` 或 `ui.screen()` |
| `The interface has no picture called …` | `picture` 对这个名字返回了 `undefined` |
| `The picture … could not be loaded from …` | 地址不对，或者那个文件不是图片 |
| `The font … is not at …: the server answers 404.` | 位图字体的地址不对 |
| 字不换行 | 没有东西决定它的宽：给 `width`、`maxWidth`，或 `left` 加 `right` |
| 控件跟着镜头跑 | 它们放在了 `game.world` 上。界面该放在 `game.ui`，`ui.screen()` 就在那里 |
| 控件点不到 | 上面盖着东西：`solid` 的盒子、弹窗的遮罩、没有藏起来的一屏 |

## 让界面更快

在一台 Apple M4 Pro 的 Mac 上，用无头的 Microsoft Edge 159 量，旁边是白鹭 5.4.1 的 EUI，样子和文字都一样。单位是毫秒。每组第一行是到画出第一帧为止的时间，其余是主线程一帧的工作量，取 300 帧的平均。量的时候机器上还有别的活。手机没有量过，会更慢。

| 界面上有什么 | 白鹭 5.4.1 的 EUI | 皮肤界面 | 皮肤界面，`on-demand` |
| --- | --- | --- | --- |
| 1,000 个色块：建好并画出第一帧 | 218 | 15 | 14 |
| 静止 | 0.30 | 0.89 | 0.03 |
| 每帧改一个的颜色 | 0.42 | 0.52 | 0.35 |
| 每帧一起挪动 | 0.27 | 1.01 | 1.31 |
| 1,000 个带字的按钮：建好并画出第一帧 | 48 | 33 | 37 |
| 静止 | 0.59 | 4.04 | 0.04 |
| 每帧改一个的字 | 0.70 | 5.65 | 4.47 |
| 每帧一起挪动 | 0.57 | 5.56 | 5.50 |
| 1 万行的列表：建好并画出第一帧 | 7 | 16 | 16 |
| 静止 | 0.06 | 0.23 | 0.08 |
| 每帧滚 37 个单位 | 0.22 | 0.57 | 1.03 |
| 每帧滚 1,100 个单位，整屏的行都换掉 | 0.50 | 3.71 | 3.71 |

画一帧的开销比 EUI 大：一个有图有字的按钮是六个显示对象，一直重画的游戏每帧都要把它们走一遍。画面不变时，`on-demand` 几乎能省掉全部。

- 静止的菜单给 `play({ renderMode: 'on-demand' })`。画面没变就不重画，时钟照走。
- 一直在动的游戏，手机发烫时给 `play({ frameRate: 30 })`。60 赫兹的屏幕上少画一半，一切的快慢不变。
- 长列表放进滚动区，行的高度写在皮肤里，这样只量一行，不用每行都量。
- 行里的图先装好，或者给它写上 `width` 和 `height`。图没来时高度是 0，来了以后下面的东西要往下挪。
- 一次改很多东西，用 `box.together`。
- 小图放在一次 `load` 里，让它们合在一张大图上。
- 不显示的页从舞台上取下来：`box.removeChild(页)`，轮到它再 `addChild`。只是藏起来的不会画，但仍算进[一帧的上限](graphics.md)。

## 还没有的

- 用键盘或手柄在按钮之间移动焦点，以及给读屏软件的说明。[只管状态的控件](ui-controls.md)两样都有。
- 滚动区一页一页停。可以在 `onEnd` 里叫 `scrollTo`。
- 输入框分不清是按了回车还是点了别处，所以发消息最好另放一个按钮。
- 游戏结束之前放掉装过的图片。
- `play3d` 的游戏：`createSkinUi` 收的是 `play` 的游戏，另一种 TypeScript 会拒绝。

## 检查过什么

- `tests/web/skin-ui.test.mjs` 在 Node 里跑构建好的入口，网页是测试自己搭的替身。它守着这一页讲的规矩：部件站在哪、字在哪里换行、每种触摸怎么算、列表、窗口、打字，以及部件没了以后还剩下什么。
- 这一页的每段代码都按引擎的正式声明做过严格的类型检查，又在 macOS 的无头 Microsoft Edge 159 里用 WebGPU 和 WebGL2 各跑了一遍，没有报错。
- 2026-12-24 把同样的触摸放给白鹭 5.4.1 的 EUI 和这里做的同样的界面，逐帧对照各个部件的位置、大小、文字和状态。163 组触摸、495,404 个值里，56 组从头到尾一样，107 组只在[上面那张表](#和白鹭-5-有意不同的地方)列出的地方不同，没有别的不同。高度随文字变的盒子、行和格子，对照了 247 处，都一样。随机搭 2,000 个界面、改动 120,000 次，每个部件都站在从头排一遍该站的地方。这套对照要用白鹭 5 的代码，没有放进仓库。
- 没有试过：Safari、Firefox、手机、微信小游戏、原生宿主，以及真实的输入法。
