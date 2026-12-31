# 把白鹭 5 游戏重写成白鹭 7 游戏

[English](REWRITE.md) | 简体中文

Egret Migrate 帮你把白鹭 5 的网页游戏变成真正的白鹭 7 游戏。结果是一个 Egret Wing 工程，和在 Wing 里新建的游戏一样打开、修改、导出，里面没有旧引擎。

图片、声音、数据、界面和骨骼按规则自动转换。游戏的行为由你或编码 Agent 对着原作重新写。写好以后，新旧两款游戏按同样的步骤玩一遍，报告逐屏比较它们。

[`auto`](AUTO.zh-CN.md) 会用你电脑上的编码 Agent，把下面的步骤自己走完。这份指南适合想一步一步来的时候，也适合亲手做完 `auto` 放下的部分。

Cocos Creator 3.8 的 2D 游戏也走同样的步骤。开始前要准备什么、哪里不一样，见[另一页](COCOS.zh-CN.md)。

这是一份编程工作。如果只想让游戏重新跑起来，以后也很少改，请用 [`port`](PORT.zh-CN.md)：它快得多，但结果仍是白鹭 5 工程。

Migrate 1.7.1 默认使用引擎 7.7.0。运行 `egret-migrate doctor` 核对本机找到的引擎。要指定其他构建，可给 `doctor`、`inspect`、`convert`、`port`、`study` 或 `review` 加上 `--engine ./egret2d.mjs`。`rewrite` 不接受这个参数。

## 整个过程

| 步骤 | 做什么 |
| --- | --- |
| `study` | 读源码，并把原作实际玩一遍。留下各个画面的图，以及一份清单，写着这款游戏会做的事 |
| `rewrite` | 建出新工程。它马上就能运行，并展示老游戏的全部界面 |
| 重写 | 你或 Agent 一个文件一个文件地写出游戏的行为 |
| `review` | 用同样的步骤玩新旧两款游戏，作比较，并核对清单 |
| Wing | 在这里继续修改和导出 |

## 准备什么

| 项目 | 从哪里来 |
| --- | --- |
| 游戏的源码：TypeScript、EXML 皮肤、资源 | 工程目录。只有发布出来的网页版时，可以读懂它，但不能重写 |
| Node.js 26 或更新版本 | [nodejs.org](https://nodejs.org) |
| 白鹭 7.7.0 浏览器包 | `@egret/2d@7.7.0`，或 `--engine <egret2d.mjs>` |
| 白鹭 5 模块，5.1.0 到 5.4.1 | 工程的 `libs/modules`。没有这个目录时，运行一次 `egret build -e`，或传入 `--classic-modules <某个白鹭 5 版本的目录>` |
| TypeScript 5 | `typescript@5.9.3`，或 `--typescript <模块>` |
| `playwright-core` 和 Chrome 或 Edge | 用来玩游戏，需要一台有显卡的电脑。`--executable` 可以指定别的 Chromium 浏览器 |
| Egret Wing 1.9.0 或更新版本 | [安装方法](https://github.com/cnedwin/Egret_rebuild/blob/main/README.zh-CN.md#用-egret-wing-试玩并改造模板) |

```sh
npm install --save-dev --save-exact @egret/migrate@1.7.1 @egret/2d@7.7.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
```

`commands.study.ready`、`commands.rewrite.ready` 和 `commands.review.ready` 都要是 `true`，缺什么写在 `needs` 里。重写用不到 esbuild，也不用 `--with migrate-full` 打出的引擎，那是给 `convert` 和 `rebuild` 的。所有命令都不会往老游戏的目录里写东西，每条命令都要一个还不存在的输出目录。

## 1. 读懂原作

```sh
npx egret-migrate study --source ./old-game --out ./first-look
```

| 路径 | 内容 |
| --- | --- |
| `README.zh-CN.md` | 从这里看起：游戏做了多少事、它的画面、这一遍没有走到哪里、缺了什么 |
| `pictures/` | 每个画面一张图。旁边的 `.txt` 写着看得见的每样东西，以及它的位置、文字和图片 |
| `ledger.json` | 每个类和它做的每一件事，带所在的行：点按后的反应、声音、动画、写进存档的值 |
| `design/ledger.json` | 同样这些事，留好了填写去处的地方。`rewrite` 会把它带进新工程 |
| `skins.json` | 每份 EXML 皮肤的结构树 |
| `original/web/` | 编译好的原作，放在任何静态网页服务器上都能运行，那时画面由白鹭 7 来画。`study` 和 `review` 玩它时，用的是它自己的渲染器。想亲眼看它，就复制一份，把里面的 `js/egret7-classic.js` 清空 |

工具自己会先随便点一阵，这能看出游戏能不能跑，但走不到每个画面。把玩家怎样走到各个画面写成一份或几份步骤脚本：

```js
// steps/shop.mjs
export default async player => {
  await player.until('Shop');
  await player.tapOn('Shop');
  await player.step(30);
  await player.shot('shop');
  await player.tapOn({ picture: 'btn_close' });
};
```

```sh
npx egret-migrate study --source ./old-game --out ./study --steps ./steps/start.mjs --steps ./steps/shop.mjs
```

每份脚本在单独的页面里玩，从新玩家开始。它按玩家看到的文字或图片找东西，所以也能拿来玩新游戏。

| 步骤 | 作用 |
| --- | --- |
| `until(what)`、`gone(what)` | 一直往前走，直到画面上出现它，或者它消失 |
| `tapOn(what)`、`dragOn(what, [0, -260])` | 等到它排好了位置、没有东西挡着，再点它或拖它 |
| `step(60)`、`wait(1000)` | 往前走多少帧，或多少毫秒 |
| `shot('shop')` | 拍一张图，再往前走 42 帧，也就是 0.7 秒，看哪些东西自己在动 |

`what` 是显示出来的文字，或者 `{ has, picture, name, near, nth }`：`has` 是文字的一部分，`near` 取离另一样东西最近的那个。`part`、`state`、`reload` 等其他步骤，以及窗口、存档、网址的选项，都和 [`compare`](PORT.zh-CN.md#对照两边的游戏) 的一样。

脚本可以带着存档开始：`export const storage = { key: 'value' }`；也可以带网址参数：`export const query = 'seed=7'`。借用另一份脚本的步骤时，要把它们一起转出：`export { storage, query } from './veteran.mjs'`。怎样比较两款游戏里的数值，见[参考文档](skill/rewrite.zh-CN.md#2-一步一步来)。

`README.zh-CN.md` 的“还没走到的地方”列出代码里从来没有运行到的位置。继续补步骤，直到剩下的每一处你都知道原因。原作跑起来了，状态是 `studied`；只读到了源码，状态是 `incomplete`，“为什么跑不起来”会写明原因。

没有浏览器时，`study` 照样读完全部源码，只要几秒，大的游戏半分钟左右。状态是 `incomplete`，“为什么跑不起来”里写的是浏览器（`browser`），`ledger.json` 和 `skins.json` 都是完整的。`rewrite` 也能用这份结果建出工程，可以先动手。等有了浏览器，再运行一次 `study`，把新的目录交给 `review`：画面，以及游戏运行时自己画出来的图，玩过才有。

## 2. 建出新工程

```sh
npx egret-migrate rewrite --source ./old-game --study ./study --out ./new-game --id old-game
```

`--id` 只能用小写字母、数字和连字符。每个素材的地址和存档都用到它，所以一次定好。`--title` 是游戏名，`--language en` 或 `zh-CN` 说明游戏用哪种语言，不写就看游戏里的文字。`design.md` 等说明平时也用这种语言，想用另一种就加 `--notes zh-CN` 或 `--notes en`。`--open-data-context <目录>` 指明画微信好友排行的程序，工程里有好几份或放在别处时用。

| 原作里的 | 新工程里的 |
| --- | --- |
| 图片、图集、声音、位图字体 | 槽位，名字不变，在 `slots.json` 和 `assets/` 里。图集切成一张张单独的图 |
| EXML 皮肤 | `src/skins/` 里的函数，部件、位置、状态和动画都一样 |
| JSON 文件 | `tables.json` 里的数据表，可以在 Wing 里改。不是一行行条目的，变成 `src/data/` 里的模块 |
| 龙骨 2 到 5.6 的骨架，JSON 或二进制 `.dbbin` | 白鹭 7 的骨骼动画，Wing 的编辑器能打开，声音、事件和碰撞框都在。IK、路径约束和曲面变成普通的关键帧 |
| 粒子编辑器的配置、Tiled 的 `.tmx` 地图 | 用 `src/kit/` 里的两个帮手照原样播放。地图变成槽位，内容是 Tiled 的 JSON 格式 |
| 脚本库 | `src/sdk/` 里的模块 |
| 与引擎无关的规则 | 原来位置上的模块 |
| 其余代码 | `design/original/src/`，旁边有原作的画面，供对照阅读 |

一份皮肤会变成看得懂、改得动的代码：

```xml
<e:Skin class="skins.ToastSkin" height="64" minWidth="260">
    <e:Image left="0" right="0" top="0" bottom="0" source="toast_bg" scale9Grid="60,20,40,16"/>
    <e:Label id="lblText" left="48" right="48" verticalCenter="0" size="28" textColor="0xfff6dd" textAlign="center"/>
</e:Skin>
```

```ts
export function toastSkin(ui: SkinUi, root: SkinBox) {
  root.natural({ height: 64, minWidth: 260 });
  ui.picture({ in: root, picture: 'toast_bg', left: 0, right: 0, top: 0, bottom: 0, slice: [60, 20, 60, 20] });
  const lblText = ui.label({ in: root, left: 48, right: 48, centerY: 0, size: 28, color: 0xfff6dd, align: 'center' });
  return { lblText };
}
```

[皮肤界面](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/skin-ui.md)一页介绍了皮肤里能用的部件和全部选项。

新工程里的 `design.md` 是工作计划：转好了什么，哪些文件要重新写、按什么顺序，要留意什么。我们的一款验证游戏有 43 个 TypeScript 文件，其中 3 个原样保留，40 个重新写；52 份界面、92 个素材、5 张数据表和 4 套骨骼都是按规则转过来的。

### 在 Wing 里看看

要同时运行重写后的皮肤和转换后的显示功能，可用 `--with migrate-full,display,skin` 构建。在 `doctor` 中确认 `engine.features.skinUi` 为真。仅有 `display` 的引擎包可能缺少 `createSkinUi`。

先核对工程记录的引擎版本和 Wing 实际载入的版本。新工程指定引擎 7.7.0。Wing 1.9.0 自带引擎 7.6.0，请在 Wing 中选择 7.7.0 并核对生成的类型文件后再测试。Wing 1.8.0 和 1.8.1 自带的是 7.5.0。请使用 Wing 1.9.0 或更新版本。

1. 把新目录交给 Git，启动 Wing。
2. 在 **项目主页** 展开 **项目存放位置**，在 **打开电脑上已有的游戏文件夹** 里填新游戏的目录，点 **打开**。目录留在原处。

舞台上如果只有一行 `Egret 7.5+ · createSkinUi …`，请核对 Wing 实际载入的引擎是否导出了 `createSkinUi`。新工程请选择带有此入口的 7.7.0 构建。

第一屏是全部界面的图廊。用底部的两个按钮翻页，把每份界面和原作的图比一比。

## 3. 重写游戏的行为

加载画面调用 `prepareEffects`，并为首屏提前准备至多四个不同的纹理页。`src/data/pictures.ts` 的 `FIRST_PICTURES` 初始列出画廊第一个皮肤在初始状态下可见、来源固定的图片。把画廊换成实际场景时，请同步修改这份清单。只准备已加载的图片，未取得的跳过。设备拒绝预热时仍可进场，绘制时再按需上传。

按 `design.md` 里的顺序写各个文件。它也写明每个文件放在哪里，几乎都是旧文件原来的位置。类和方法用原来的名字。对着图把旧文件从头读到尾，用白鹭 7 写出同样的行为：

```ts
// before
this.listQuest.itemRenderer = QuestItem;
this.listQuest.dataProvider = this.data;
EventCenter.inst.addEventListener(GameEvent.QUEST, this.reload, this);

// after
listQuest.fill(rows(), {
  onShow: ({ parts: { btnGet, look } }, quest) => {
    look(quest.state);
    btnGet.onTap = () => claim(quest);
  }
});
root.own(on('quest', () => (listQuest.items = rows())));
```

[参考文档](skill/rewrite.zh-CN.md) 里有旧写法到新写法的对照表、Wing 工程的规则、旧引擎的真实行为，还有一份能直接运行的公共层。它是写给编码 Agent 的，人也用得上。想让 Agent 来做，就安装[技能](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.zh-CN.md#在-agent-中使用)，告诉它要重写哪款游戏。

游戏能运行的时候，才在 Wing 的窗口里打开它。文件写到一半，舞台报了错，Wing 会自己动手修复，可能换掉 `game.mjs`，见[常见问题](#常见问题)。

`design/ledger.json` 是台账。每件事都写明去处：

```json
"41 touch": { "what": "btnShare TOUCH_TAP", "at": "", "status": "dropped", "note": "The service behind it is gone." }
```

每件事的编号是旧文件里的行号加种类。`at` 写它在新游戏里的位置：一个文件，后面可以加行号，例如 `src/panel/QuestPanel.ts:44`，也可以加 `#` 和那一行里的几个字，字里不能有逗号。`status` 写 `done`、`changed` 或 `dropped`，后两种要写 `note`。

### 着色器

每个 `egret.CustomFilter` 在 `src/shaders/` 里有一个文件，源码原样保留，参数带类型和初值；源码相同的共用一个文件。在原作设置它的地方设上，每帧推进：

```ts
import { advanceSweep, createSweepFilter } from './shaders/sweep';

const sweep = createSweepFilter();
logo.filters = [sweep];
// 这个界面的每一帧
advanceSweep(sweep, seconds);
```

`sweep.uniforms.time = 0.5` 和 `{ x, y, z }` 照旧能用。原作常常每帧加一步，屏幕刷新越快动得越快；`advance…` 按秒推进，快慢照原作的帧率。文件末尾是同一个着色器用 `createShader2D` 写的样子，想改效果时用它。

文件开头和 `design.md` 里写着它是可自动、可转但要留意，还是要人工，带着 TypeScript 和着色器里的行号，含义见[诊断码说明](DIAGNOSTICS.zh-CN.md#着色器)。静态图和序列帧不能顶替着色器。

## 4. 对照新旧两款游戏

除了游戏页面，还要核对独立的着色器对照页。逐条查看 `review.json` 里着色器的 `requestedBackend` 和 `backend`。指定 `--backend webgpu` 后，若回落到 WebGL 2 或没有报告后端，即使像素一致也不能通过。要验证 WebGL 2，请单独运行 `--backend webgl2`。

同一着色器既直接绘制又离屏绘制时，分别查看 `way` 为 `direct` 和 `offscreen` 的两行。在 `design/ledger.json` 里说明有意保留的画面差异时，分别用 `shader <名称> direct` 或 `shader <名称> offscreen`。只有一种绘制方式时仍可用 `shader <名称>`。后端不符不能通过登记差异豁免。

在 Wing 里用 **发布与测试 → 其他导出 → 工程源码 ZIP** 导出新游戏的网页版，解压到工程外面。

```sh
npx egret-migrate review --study ./study --game ./pages --project ./new-game \
  --steps ./steps/start.mjs --steps ./steps/shop.mjs --out ./review
```

两边总在同一场景的同一时刻比：每次按下和截图以前，先让两款游戏在这个场景里走得一样远，不管各自加载用了多久。步骤里不用为此加等待。

输出目录里的 `index.html` 并排放着两款游戏的图，写明哪里不同：位置、文字、颜色和声音。`review.txt` 是同样内容的文字版。

| 画面的状态 | 含义 |
| --- | --- |
| `same`、`close` | 玩家看不出差别，或几乎看不出。`close` 的图要自己看一眼 |
| `different` | 有东西的位置、样子或文字不一样 |
| `missing` | 只有一款游戏走到了这个画面 |
| `explained` | 不同或缺画面，但 `design/ledger.json` 写明了是有意的。它照样列在报告里，不算错误 |

报告还会列出 `design/ledger.json` 里没有答案的事，以及指向不存在的文件的答案。没有 `different` 和 `missing`，台账也填完了，命令才算通过。

有意改动的画面、声音或数值，按它在报告里的名字，在台账里写上原因：

```json
"differences": { "ranking": "回到顶部的按钮会自己收起来，原作一直留着。" }
```

着色器还会单独对照：原作的白鹭 5 和新工程用同样的参数画同一张图，至少三个时刻。每个时刻都一致、两边都在动，才算通过。报告写明显卡名，软件渲染画的不能当作真机结论。`--engine <egret2d.mjs>` 可以指定 `--game` 以外的白鹭 7；这时 `--game` 直接给工程，不用先导出就能对照着色器。

游戏里能走的每条路都要对照：第一次进入、每个窗口、赢一局、输一局、带着旧存档回来。除了设计稿的大小，再照手机的样子做一遍，例如 `--view 390x844 --density 3`：窗口和设计稿一样大、像素比是 1 时，看不出字糊不糊。`src/main.ts` 里的 `pixelRatio: sharpness()` 让字在打开时的窗口里清楚，手机转屏以后游戏也不会停住，要留着。`--view` 的宽和高都用双数：白鹭 5 的画布总是双数，窗口是单数时，光是这一点就会让边缘不同。

浏览器有 WebGPU 时，重写版就用它来画，报告开头写着用的是哪一种。微信小游戏和不少手机只有 WebGL 2，加上 `--backend webgl2` 就照这种方式比。

加上 `--turned`，窗口先是放倒的，第一屏出来以后才转正，就像玩到一半把手机转了一下。有的游戏只在开始时按窗口大小算一次位置，以后不再算，这样就看得出来。

## 5. 在 Wing 里继续改

| 要改什么 | 在哪里改 |
| --- | --- |
| 图片和声音 | **美术与音效** |
| 数值和文字 | **手感与配表 → 数值配表** |
| 界面里的文字、颜色、大小和位置 | **复古 → UI 布局**，前提是这个画面已经写好。列表里只有这一刻看得见的部件。要改窗口，或者带着动画进场的部件，先点 **试玩**，等它们出来，点 **停止**，再选部件。位置用数值改 |
| 骨骼和动作 | **复古 → 骨骼动画** |
| 游戏的行为 | 你的编辑器、你的 Agent，或 Wing 的对话 |

在布局里改的内容记在 `layout.json` 里，不动代码，每一种导出都会用上。它按界面和部件的名字对应，所以这些名字不要改。一段文字里有几种样式的，要在代码里改。

在 **发布与测试** 里导出游戏：网页、单个 HTML 文件、微信或抖音小游戏，或者 Android、iOS、鸿蒙、Windows、macOS、Linux 的安装包。原作有微信好友排行的，新工程里会有 `src/kit/shared-canvas.ts` 来显示它。画排行的程序从原作旁边的微信工程原样带到 `minigame/openDataContext/`，Wing 导出微信和抖音小游戏时会自动放进包里。

## 限制

- **手机和电脑的安装包。** 配套工具要和工程的引擎版本对上。新工程使用引擎 7.7.0，打包前确认实际安装的套件或桌面播放器支持 7.7.0。仍用引擎 7.6.0 的工程配 Wing 1.9.0，Android、iOS 和鸿蒙用 [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1)，电脑版用[桌面播放器 0.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.1)。引擎 7.5.0 的工程配 Wing 1.8.x、RSDK 1.3.0 和桌面播放器 0.2.0。导出前核对 `kit.json` 中的 `engineVersion` 与工程的引擎一致。手机套件里没有桌面工具。导出电脑版时，把 `EGRET_RSDK_ROOT` 设为含 `runtime-sdk/desktop` 的完整源码目录，并先构建好。导出 7.7.0 工程时，请核对独立的 Studio 7.7.0、同版引擎模块和匹配的桌面播放器源码。标签 `wing-v1.9.0` 中的 `Wing/vendor/studio-engine.json` 记录的是 7.6.0，适用于旧工程。安装包里一帧最多画 8 个效果或任意形状的遮罩，文字有描边，没有投影。其余不同之处见[打包说明](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/wing-mobile-builds.md#原生播放器里的-2d-游戏和皮肤界面)。
- **效果。** 自定义着色器滤镜连源码一起搬过来，见[着色器](#着色器)。会移动顶点、要读第二张图的要人工改。变灰和别的颜色矩阵也由着色器随图上色，要多少个都行。其余的效果和任意形状的遮罩一帧最多 32 个。每种滤镜和遮罩怎样写，参考文档里都有。
- **不是每个像素都相同。** 文字和柔和的边缘由另一个引擎绘制，`close` 已经考虑到这一点。原作自己每次玩都不一样的地方，例如随机飞散的火花，报告只能要求重写版做到原作两次运行都有的样子，这样的画面请自己看图。
- **写在代码里的九宫边。** 代码给图片规定的九宫边，`rewrite` 会读出来。图片或数字要到运行时才知道的，`design.md` 写明在哪一行，由你来填。
- **存档。** 新代码写了读旧存档，新游戏才读得到，而且地址必须和老游戏一样，因为 `localStorage` 属于协议、主机和端口。请用真实存档的副本来试。
- **服务。** 对照不检查登录、支付、广告和游戏服务器。不加 `--online` 时，两款游戏都在断网的情况下运行，只有平台才给的东西，例如玩家的名字和头像，两边都没有。报告会写出哪些服务器没有给东西。要对照这些画面，就在步骤脚本里给两边同样的假数据。
- **版本。** 5.0 的工程要用 5.1 到 5.4 的模块才能玩起来。不支持 4.x 和更早的版本。

这条路线是用两款自制游戏摸索出来的，两款都已经完成：一款是白鹭 5.4.1 的竖屏游戏，有 52 份界面；一款是 5.3.10 的横屏游戏，有 123 份界面。`review` 在设计尺寸下对照了第一款的 116 张画面、第二款的 119 张，其中一部分还换了别的窗口形状再对照。除了有意改进的地方，没有一张是 `different` 或 `missing`，两份台账也都填完了。第一款的 30 场战斗，结果和原作逐一相同。

第三款是一个开源游戏，有 13 份界面，只看这份说明书和参考文档重写而成。它的 91 张画面和 37 个数值，在十种窗口尺寸下都和原作一致，有意改进的地方同样除外。

界面转换在 13 个工程上测过，约 2.5 万次比较里，控件的位置几乎全部和旧引擎一致。

画面是在 Mac 上的 Microsoft Edge 里对照的。前两款游戏还打成了安装包：在 Galaxy Z Fold7（Android 17）和 iPhone 15 Pro Max（iOS 27.2.1）上运行过，电脑版在 Mac 上不开窗口运行过，鸿蒙版编译过，没有在真机上运行。Safari 和 Firefox 还没有核对，微信小游戏包只在 Wing 自带的测试环境里运行过。

## 常见问题

**Wing 里出现了一款没见过的游戏，或者舞台报告缺少 `createSkinUi`。** 先核对 Wing 实际运行的引擎是否为 7.5.0 或更新版本，并导出了 `createSkinUi`。再检查 `game.mjs`。如果 Wing 在舞台报错后替换了它，就写回原来的一行 `import './src/main.ts';`，或者从 Git 恢复。修复启动错误后重新打开工程。

**`review` 以错误结束，可是每张图都是 `same` 或 `close`。** 要么台账还没填完，要么图以外的地方不一样：声音、数值、只有重写版报出的错误，或者步骤中途停下了。`review.txt` 开头几行写着是哪一种，台账缺的条目列在后面。

**重写时可以顺便改进吗？** 先照原样写，这样对照才找得出你的错误，之后再改。有意改动的地方，在台账里标 `changed`，写上 `note`，看得出不同的画面再写进 `differences`。

**老工程里少了图片或声音。** 找不到的图片，`rewrite` 会留一个空槽位，并在 `design.md` 里点名。在 Wing 里补上它。

**重写期间，老游戏能继续在线吗？** 可以。[`port`](PORT.zh-CN.md) 不改代码就能让它在白鹭 7 上运行，重写完成之前可以先给玩家用。

**导出的游戏里有老游戏的代码吗？** 只有转成模块带过来的那些，以及你写的。`design/` 不会导出。不再需要 `design/original` 时，把它删掉。
