# 段落中的链接与阴影

[English](../../en/docs/paragraph-links-and-shadows.md) | 简体中文

Egret 游戏会在富文本里放链接：`TextField` 的 `textFlow` 或解析后的 HTML 含有 `<a href="event:open">`，再监听 `TextEvent.LINK` 去打开面板、开始任务或显示提示。Engine 7.1.0 中，段落的样式区间可以带 `href`。轻触或点击其文字时，段落在自身上派发 `TextEvent.LINK`，携带 href 和链接的文字。同一版本还让段落和浏览器游戏的标签投射文字栅格已有的那种阴影。

## 链接

### 带 href 的区间

链接就是 [`@egret/engine/paragraph`](paragraph-styled-runs.md) 中带 `href` 的样式区间：长度为 1 到 2,048 个 UTF-16 单元、不含控制字符的字符串。一个区间可以只是链接，也可以同时有自己的字体族、字号或颜色。相邻且 href 相同的区间算作一个链接，所以文字用了两种颜色的链接仍是一个链接、一段文字。段落不会自行给链接着色或加下划线：希望链接看起来像链接时，请给区间设置 `fillColor`。

```js
import { TextEvent, createParagraph, createParagraphCache } from '@egret/engine/paragraph';
import { createBrowserPointerInput } from '@egret/engine/web/pointer';

const paragraph = createParagraph(engine, scope, cache);
paragraph.setRequest({
  text: 'Open the north gate now, or wait by the river.',
  width: 240, fontFamilies: ['sans-serif'], fontSize: 20, locale: 'en', direction: 'ltr',
  fillColor: 0xffffff, density: devicePixelRatio,
  runs: [{ start: 5, end: 19, href: 'event:gate', fillColor: 0xffcc00 }],
});
const metrics = await paragraph.prepare();
engine.stage.addChild(paragraph);

// 与所有节点一样，段落只在其点击区域内被拾取。
paragraph.touchEnabled = true;
paragraph.hitArea = { x: 0, y: 0, width: metrics.width, height: metrics.height };

const input = createBrowserPointerInput({ engine, scope, width: 480, height: 320 });
paragraph.activateLinksWith(input.events.tap);
paragraph.on(TextEvent.LINK, event => {
  if (event.payload.href === 'event:gate') openGate(); // event.payload.text 为 'the north gate'
});
```

引擎从不打开 href。它是游戏自己的值：`event:gate`、任务编号，或由游戏自行打开的网址。provider 看不到它，它也不属于缓存键：文字与样式相同、链接不同的两个段落共用一张图像。

### 链接在哪里

`paragraph.getLinks()` 按源文本顺序返回当前所显示图像对应请求的链接。每个链接有 `href`、`text`、`start` 与 `end`（源文本的 UTF-16 偏移），以及以段落自身单位表示的 `boxes`。链接排在几行上就有几个框：宽度为它在该行上的字符，高度为整行，所以手指落在同一行字形之间的空隙也能找到它。换行的链接在每一行各有一个框；被行数上限隐藏的链接没有框。`paragraph.linkAt(x, y)` 返回段落单位中某一点上的链接。框包含左边和上边，不包含右边和下边，所以两个链接或两行共用的边只属于其中之一。

这些框来自段落的[文本几何](paragraph-text-geometry.md)。带链接的请求总会向 provider 要求几何，因此 provider 需要 `capabilities.textGeometry`；没有时请求以 `PARAGRAPH_FEATURE_UNSUPPORTED` 被拒绝。Canvas provider 和 CanvasKit provider 都具备它。这样的请求的 `getStatus().geometry` 一定存在。

链接随图像一起改变。`setRequest` 之后，旧链接保留到新图像显示为止；被拒绝或被取代的请求会让此前一同显示的图像、度量、几何与链接保持不变。

### 激活

`paragraph.activateLinksWith(type)` 接受携带舞台坐标 `globalX` 与 `globalY` 的事件类型。指针输入的 `events.tap` 和鼠标输入的 `events.activate` 都携带它。当该类型的事件以段落为目标到达时，段落找出该点下的链接，并在自身上派发一次 `TextEvent.LINK`。对轻触而言，该点是触点结束的位置，离开始处不超过 12 个舞台单位。链接事件携带 `ParagraphLink`，与 Egret 一样不冒泡。

拾取规则不变。段落通过一个未启用触摸的子图像绘制，因此只有在段落启用触摸并写明 `hitArea` 时才会被拾取。没有点击区域时，轻触其文字不会到达任何段落，也不会激活任何链接。目标是其他节点的事件，即使途经段落，也不算段落的激活。

同一类型的所有调用共用一个监听器，所以无论游戏的多少部分请求它，每次轻触仍只有一个事件。每次调用返回一个结束本次占用的函数；当所有占用都结束（通过该函数，或随调用传入的 `signal` 中止），或段落被销毁时，监听器结束。玩家每种激活方式只给一个激活类型：同一画布上同时驱动指针输入和鼠标输入的鼠标会激活两次。

### 按键与辅助技术

段落不持有键盘焦点，Tab 也不在其链接之间移动。让按键能触及链接的游戏要自己管理焦点，与它绘制的其他控件一样，并以 `getLinks()` 中的链接调用 `paragraph.activateLink(link)`。这会派发同一个事件一次。段落不再显示的链接，例如在之后的排版之前读到的链接或它的副本，返回 `false` 且不派发任何事件。

面向辅助技术时，把每个链接描述为 [UI 语义](ui-semantics.md)中的一个节点。它的可访问名称是 `link.text`。语义集合中没有链接角色，而 `event:` 链接是在游戏中执行操作而不是打开页面，所以 `button` 是能说明其作用的角色：

```js
const [gate] = paragraph.getLinks();
semantics.add({
  id: 'gate', role: 'button',
  describe: () => {
    const box = gate.boxes[0], corner = paragraph.localToGlobal(box.left, box.top);
    return { name: gate.text, bounds: { x: corner.x, y: corner.y, width: box.right - box.left, height: box.bottom - box.top } };
  },
  onActivate: () => paragraph.activateLink(gate),
});
```

每次 `prepare` 之后重新读取 `getLinks()`，并描述它返回的链接；保留旧链接的节点不会激活任何东西。

不在范围内：焦点框与链接之间的 Tab 顺序、链接上的指针光标、已访问样式、下划线（段落区间没有文字装饰），以及打开网址。

### 来自 Egret

| Egret | 这里 |
| --- | --- |
| `textFlow` 中的 `{ text: 'gate', style: { href: 'event:gate' } }`，或经 `HtmlTextParser` 解析的 `<a href="event:gate">` | 区间 `{ start, end, href: 'event:gate' }` |
| `textField.touchEnabled = true` | `touchEnabled = true`、一个 `hitArea`，以及 `activateLinksWith(input.events.tap)` |
| `TextEvent.LINK` | `@egret/engine/paragraph` 的 `TextEvent.LINK` |
| `event.text`：`event:` 之后的部分 | `event.payload.href`：完整的 href，含 `event:`；`event.payload.text`：链接的文字 |

[Egret Migrate](https://github.com/cnedwin/Egret_rebuild/blob/main/tools/egret-migrate/README.zh-CN.md) 不会丢弃链接。它的兼容 `TextField` 为迁移后的 `textFlow` 排版，保留每个 `event:` 链接，并像以前一样以 `event:` 之后的部分派发旧版 `TextEvent.LINK`；`tests/cli/egret-migrate-legacy-web.test.mjs` 会轻触这些链接。它不把文本流转换为段落，所以本次改动不涉及它。

## 阴影

### 段落的阴影

段落请求接受 `shadow: { color, alpha, offsetX, offsetY, blur }`，含义与[文字栅格的阴影](text-raster-t1-contract.md)相同：颜色为 0xRRGGBB；alpha 从 0 到 1，默认 1；每个轴上的偏移从 −512 到 512 舞台单位，默认 0；模糊从 0 到 128 舞台单位，默认 0，即标准差为其一半的高斯模糊。不合理的阴影在设置请求时以 `PARAGRAPH_REQUEST_INVALID` 被拒绝。省略的字段在请求生成键之前取默认值，所以 `{ color }` 与完整写出的同一阴影共用一张图像，任一字段改变都会生成另一张。alpha 为 0 的阴影等于没有阴影，键也与无阴影相同。

provider 只有通过 `capabilities.shadow` 声明后才会绘制阴影。对其他 provider，缓存在保留槽位或调用 provider 之前以 `PARAGRAPH_FEATURE_UNSUPPORTED` 拒绝阴影。`@egret/engine/web/paragraph` 的 Canvas provider 在其 2D 上下文能把一个画布绘制到另一个画布上（`drawImage` 与 `fillRect`）时声明此能力，网页和微信小游戏的上下文都可以。CanvasKit provider 不投射阴影。

阴影只属于图像。Canvas provider 按阴影偏移和三倍模糊标准差（1.5 × `blur`）扩大墨迹，因此图像、两像素保护边、字节计费和图像偏移都包含阴影。度量、行和几何仍是文字本身的，所以阴影不会移动排版，也不会移动链接。

阴影的距离以舞台单位表示，在任何密度下看起来都相同。provider 先在与图像同尺寸的遮罩画布上以不透明方式绘制字形，然后把遮罩一次性绘制到图像左侧整整一个图像宽度之外，并用画布阴影按这段距离投回；由于画布阴影忽略绘制变换，其偏移和模糊乘以密度。只有阴影落在图像上，并作为一个整体模糊：逐个绘制字形会让每个字形投下各自的阴影，重叠处会更淡。随后，通过保留以该 alpha 绘制的矩形之下的图像，把不透明阴影调到所需的 alpha，再绘制不带阴影的字形。

### 浏览器游戏的标签

[浏览器游戏](browser-game.md)的 `createLabel`、`createAtlasLabel` 和 `createParagraphLabel` 接受同样的 `shadow`。它按游戏的像素比绘制，`label.set({ shadow: undefined })` 会去掉阴影。

```js
const title = await game.createLabel({ text: '第一章', fontSize: 32, shadow: { color: 0x000000, alpha: 0.6, offsetX: 2, offsetY: 2, blur: 3 } });
const story = await game.createParagraphLabel({ text, width: 280, shadow: { color: 0x101820, offsetY: 1 } });
```

## 检查内容

- `tests/text/paragraph-links.test.mjs`：五个用例，在真实 Engine 上使用 Canvas provider 和字母宽度已知的替身上下文。覆盖换行链接的框、链接随图像一起显示、真实指针输入投递的轻触只派发一次且只经由点击区域、共享与释放的绑定、由任何携带舞台坐标的事件类型激活、由 UI 语义操作调用的 `activateLink`、过期链接，以及 provider 看不到 href。
- `tests/text/paragraph-shadow.test.mjs`：四个用例，使用记录调用的替身。覆盖密度 1 和 2 下的图像与放置、单次投射及其画布状态、淡化、键与默认值，以及拒绝。
- `tests/web/browser-game-shadow.test.mjs`：像素比为 2 的真实 BrowserGame 中，标签、图集标签和段落标签投射阴影并能去掉阴影。
- `tests/text/paragraph-links-types.test.mjs`：新类型的严格使用者，以及六条实际的编译器拒绝。

2026 年 12 月 9 日，一个临时页面在已安装的 Microsoft Edge 158.0.4370.61（无头模式）中加载构建后的公开入口，由 Node 26.7.0 下的 Playwright 1.65.2 在 Windows 11 上驱动。一个带换行链接的段落由 WebGL2 Host 绘制，使用 `@egret/engine/web/pointer` 的指针输入。在链接的每一行上，一次鼠标点击和一次触摸轻触各派发一个 `TextEvent.LINK`；在链接之前的文字上点击和轻触、以及在段落之外点击，都没有派发。在密度 1 和 2 下从准备好的图像读回带红色阴影的白色文字：偏移为 (6, 4) 时，清晰阴影的右边和下边比字形的右边和下边远 6 到 7 和 4 个舞台单位；alpha 为 0.5 时得到 127；模糊为 4 时超出字形 11.5 到 12 个单位；没有像素触及图像边缘。

未检查：Safari、Firefox 和手机、微信小游戏、真人使用真实鼠标或触摸屏，以及任何屏幕阅读器或其他辅助技术。
