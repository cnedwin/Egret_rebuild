# 怎样重写游戏

`egret-migrate rewrite` 建好工程以后，剩下的是把白鹭 5 游戏的行为用白鹭 7 重新写出来，放进这个 Wing 工程。`design.md` 说明这款游戏要写哪些、按什么顺序写，这一篇说明怎样写。例子来自一款小的示例游戏，里面的 `questPanelSkin`、`ic_dust`、`actor-keeper` 这类名字，换成你自己游戏里的。

三条规矩排在最前面。

1. **写真正的白鹭 7。** 不写模仿 `egret.*`、`eui.*`、`RES.*`、`dragonBones.*` 的兼容层，不放旧引擎的文件，不用 `any` 让编译器闭嘴。
2. **玩家看到的、听到的、感觉到的都不变。** 位置、文字、时间、声音、概率、手指按下去的反应，都和原作一样。有意改动的要写下来（第 7 节）。
3. **位置和名字不变。** 新文件放在 `design.md` 写明的地方，几乎都是旧文件原来的位置。类和方法用原来的名字，一个命名空间变成那个目录里的几个模块。熟悉旧代码的人什么都找得到，新旧两份也能并排着看。只有 `src/Main.ts` 做的事要接着写进 `src/main.ts`：在很多磁盘上，这两个名字是同一个文件。

## 1. 工程里有什么

| 位置 | 内容 | 还要做什么 |
| --- | --- | --- |
| `design.md` | 转好了什么，要写的文件和顺序，没带来什么，要留意什么 | 先读它 |
| `design/original/` | `src/` 是改成模块的旧代码。`screens/` 是原作运行时的画面，每张配一份 `.txt`，写着看得见的每样东西 | 只供阅读，代码不要导入它 |
| `design/ledger.json` | 原作做的每一件事，按文件列出 | 写明每件事去了哪里 |
| `src/skins/` | 原作的每份界面，都是一个函数：位置、样子、状态、动画 | 和截图不一样的地方改过来 |
| 旧位置上的自定义控件 | `createStarBar(ui, options)`，已经有旧类的样子 | 写上它的行为 |
| `src/data/` | 数据表，以及图片、九宫边、分组、字体、序列帧、骨骼的清单 | 不用动 |
| 与引擎无关的规则、`src/sdk/` | 改成模块的旧代码 | 第一行是 `// @ts-nocheck` 的文件要修，`design.md` 写着修哪里 |
| `src/app/` | 界面、画面多清晰、声音、骨骼、离开游戏、在 Wing 里编辑 | 不用动 |
| `src/kit/` | 动画、图片、效果、骨骼的帮手，可以随意改 | 不用动 |
| `src/scenes/` | 加载画面，以及全部界面的图廊 | 加载画面换成原来的样子，图廊最后删掉 |
| `assets/`、`slots.json`、`tables.json` | 文件都是槽位，名字就是原来的资源名；数据都是表 | 把 `design.md` 里点名的空槽位填上 |

## 2. 一步一步来

1. **先看。** 把 `design.md` 读完，把 `design/original/screens` 里的图都看一遍。原作本身在 `study` 写出的 `original/web` 目录里，用任何一个本机网页服务器都能运行。这样打开时，画面由白鹭 7 来画；截图和 `review` 用的是原作自己的渲染器。两者不一样时，以截图为准。复制一份，把里面的 `js/egret7-classic.js` 清空，在你的浏览器里也由它自己来画。
先核对工程记录的引擎版本和 Wing 实际载入的版本。新工程指定引擎 7.7.0。Wing 1.9.0 自带引擎 7.6.0，请在 Wing 中选择 7.7.0 并核对生成的类型文件后再测试。Wing 1.8.0 和 1.8.1 自带的是 7.5.0。请使用 Wing 1.9.0 或更新版本。下面选引擎的那一步仍然要做，`types/` 是它写出来的。

2. **把工程目录交给 Git，让 Wing 先取回引擎 7.7.0，然后才在它的窗口里打开工程。** 下面的命令会取回引擎，并写出类型检查要用的 `types/`。第一屏是图廊：用方向键翻，每份界面都和它的截图比一比。
3. **写步骤脚本。** 步骤脚本像玩家一样玩游戏，同一份脚本既玩原作，也玩新游戏。它按画面上显示的内容找东西。游戏里能走的每条路都写一份：第一次进入、每个窗口、赢一局、输一局、切到别的应用再回来、带着旧存档回来。
4. **写公共层**，其余代码都靠它：文字、事件、存档、声音、切换画面、窗口、飘字提示、加载画面、`src/main.ts`。第 3 节有一份小的。
5. **按 `design.md` 的顺序写各个文件。** 同时打开三样东西：旧文件、它在 `design/ledger.json` 里的条目、截图。从头到尾把旧文件过一遍。
6. **每写完一个模块：** 检查类型，跑测试，导出网页，用走得到这个模块的步骤脚本跑 `review`，自己看一遍图，填台账，提交。

```sh
# Wing runs on this computer: npx --no-install egret-wing --no-open
# sample-game is the `id` in wing.project.json
WING=http://127.0.0.1:4777/api
JSON='content-type: application/json'
curl -s -o /dev/null -H "$JSON" -d "{\"folderPath\":\"$PWD\"}" $WING/projects/open-external
curl -s -o /dev/null "$WING/engines?project=sample-game"   # fetches the engine
curl -s -H "$JSON" -d '{"engine":"7.7.0"}' $WING/projects/sample-game/engine   # writes types/. Repeat it until the state is "ready"

npx --yes --package typescript@5.9.3 tsc -p .
node --test "tests/*.test.ts"
curl -s -o ../pages.zip $WING/projects/sample-game/export/source.zip && unzip -qo ../pages.zip -d ../pages
egret-migrate review --study ../study --game ../pages --project . --steps ../steps/quests.mjs --out ../review-quests
```

在 Wing 的窗口里，网页版在 **发布与测试 → 其他导出 → 工程源码 ZIP**。把它放在工程外面。导出以后工程又改过，`review` 会说出来。台账没填完时，退出码一直是 1，所以看 `review.txt` 里的 `status` 和各个画面。每次按键和拍照之前，它先让两边走到场景里的同一时刻，所以哪边加载得快一些不算不同。

```js
// steps/quests.mjs
export const query = 'seed=7';

export default async player => {
  await player.until('Night Patrol');
  await player.step(60);
  await player.shot('home');
  await player.part('quests', async () => {
    await player.tapOn('Quests');
    await player.until('On patrol');
    await player.step(30);
    await player.shot('quests');
    await player.tapOn({ text: 'Claim', near: 'On patrol' });
    await player.until({ has: 'Reward' });
    await player.shot('claimed');
    await player.tapOn({ picture: 'btn_close_up' });
    await player.gone('On patrol');
  });
};
```

| 步骤 | 作用 |
| --- | --- |
| `until(what)`、`gone(what)` | 一直往前走，直到画面上出现它，或者它消失 |
| `tapOn(what)`、`dragOn(what, [0, -260])` | 等到它排好了位置、没有东西挡着，再点它或拖它 |
| `step(60)`、`wait(1000)` | 往前走多少帧，或多少毫秒 |
| `shot('home')` | 在两边各拍一张，再往前走 42 帧，看哪些东西在动。同一个动作要拍两个时刻，就把动作做两遍 |
| `state('coins', read)` | 比较一个函数在页面里读到的值。新游戏里没有全局的东西：交给 `wing.state` 的，照表后面的代码读；别的放到 `window` 上，写在一个小文件里。原作玩两遍就不同的字段（比如时间）不算，其余的必须一样。一列数字或文字里只要有一处两遍不同，整列都不算，所以要核对的数请各起一个名字。每帧都在变的数不要比 |
| `part('shop', run)` | 这里面失败了，后面的步骤照常走 |
| `reload()`、`resize(390, 844)` | 关掉游戏再打开，存档还在；改变窗口大小。`reload` 以后，用 `evaluate` 放进页面的东西就没有了；先写 `await player.page.addInitScript(run)`，每次打开都会放进去。之后先写 `until`：从那一刻起，两边的时刻和随机数又一样 |
| `tap(x, y)`、`down(x, y)`、`move(x, y)`、`up()` | 手指落在页面上的某个位置 |
| `shows(what)`、`find(what)`、`evaluate(run)` | 问一样东西在不在、在哪里，或者问别的 |

`what` 是显示出来的文字，或者 `{ text, has, picture, name, class, near, nth }`：`has` 是文字的一部分，`near` 取离另一样东西最近的那个。脚本可以导出 `query` 和 `storage`，给两边同样的网址参数和存档；`--language` 给两边同样的浏览器语言。一份脚本借用另一份的步骤时，要把它们一起转出：`export { query, storage } from './veteran.mjs'`，不然两边都从没有存档开始，画面当然一样。`review.txt` 开头写着每份脚本是怎样开始的。每次调用前面都写 `await`。

```js
// `player.name` is `old` or `new`. The new game says how it stands with `wing.state({ coins, … })`.
await player.state(
  'coins',
  player.name === 'new' ? () => window.__wingController.runtime.latestState.coins : () => window.game.coins
);
```

**只有平台才给的东西**，例如玩家的名字和头像，断网运行时两边都没有，空的和空的当然一样。`review.txt` 会写出哪些服务器没有给东西。用 `addInitScript` 加 `reload`，或者用 `evaluate`，给两边同样的假数据，把这些画面再对照一遍。

**带随机数的规则**还要有测试：用固定的种子跑旧规则，把结果存成 `tests/` 里的一个文件，新规则要得出同样的结果。

**分给几个 Agent 做。** 先由一个写公共层，并写明别人能调用什么。然后按目录分，一个画面连同它的窗口和控件归一个，不要按层分。每个目录有一个 `index.ts`，按名字登记自己的画面和窗口，这样谁也不用等别人的代码。每个文件只归一个 Agent。公共层里缺什么，找写它的那个要。台账各填各的文件，最后由一个合起来。一台电脑上同一时间只开一个浏览器，否则时间会不准。

## 3. 一份能用的公共层

下面这些模块照抄就能运行，只是没有写 `battle` 这个画面。拿它们当起点，名字换成旧游戏里对应的名字。

```ts
// src/core/GM.ts
import type { PlayGame, SkinUi } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';

/** What every part of the game needs. `main.ts` fills it in once. */
export const GM = {} as { game: PlayGame; wing: WingContext; ui: SkinUi };
```

```ts
// src/main.ts
import { wingPlay } from '@egret/wing/runtime';
import { dressPage } from './app/page.ts';
import { sharpness } from './app/sharpness.ts';
import { openSound, playSound } from './app/sound.ts';
import { engineIsReady, openUi } from './app/ui.ts';
import { GM } from './core/GM.ts';
import { SaveData } from './core/SaveData.ts';
import { screen } from './core/SceneMgr.ts';
import { registerHome } from './home/HomeScene.ts';
import { spareFrame } from './kit/frames.ts';
import { registerLoading } from './scenes/loading.ts';
import { STAGE } from './stage.ts';

// Keep the page setup and the message shown until the selected engine exposes createSkinUi.
dressPage();
await wingPlay({
  ...STAGE,
  pixelRatio: engineIsReady ? sharpness() : 1,
  beforeRender: spareFrame,
  onError: error => console.error(error),
  pauseButton: false,
  // A game with the ranking of friends of WeChat keeps this line of the template too: onFrameTiming: drawSharedCanvas,
  async setup(game, wing) {
    if (!engineIsReady) {
      game.text('Egret 7.5+ · createSkinUi …', { x: STAGE.width / 2, y: STAGE.height / 2, align: 'center', size: 32 });
      return;
    }
    // Every change of screen comes through here again; what is made once stays.
    if (GM.game === undefined) {
      Object.assign(GM, { game, wing, ui: openUi(game, wing) });
      GM.ui.sound = () => playSound('sfx_click_wav');
      openSound(game, wing);
      SaveData.load();
    }
    registerLoading(wing);
    registerHome();
    await wing.scenes.start('loading', game);
  },
  update(seconds, game, wing) {
    if (!engineIsReady) return;
    wing.scenes.step(seconds, game);
    screen?.cast.update(seconds);
    wing.state({ scene: wing.scenes.current, windows: screen?.popups.stack.length ?? 0, outcome: 'playing' });
  }
});
```

```ts
// src/core/Res.ts
import { loadRigs } from '../app/actors.ts';
import { loadSounds } from '../app/sound.ts';
import { GROUPS } from '../data/pictures.ts';
import { GM } from './GM.ts';

const loaded = new Set<string>();

/** Loads a resource group of the original, once. Wing may open the game on any screen, so each one asks for its groups. */
export async function loadGroup(name: keyof typeof GROUPS, told?: (share: number) => void): Promise<void> {
  if (loaded.has(name)) return;
  const { pictures, fonts, actors, sounds } = GROUPS[name];
  await loadRigs(GM.game, GM.wing, actors);
  // A picture that cannot be had is told, and its place stays empty.
  await GM.ui.load(pictures, fonts, told).catch(error => console.error(error));
  await loadSounds(sounds);
  loaded.add(name);
}
```

```ts
// src/core/events.ts
/** What happens in the game, and what is told with it. */
export interface GameEvents {
  /** The quest whose count or reward changed. */
  quest: string;
  /** How much was added. */
  dust: number;
}
type Listener = (payload: never) => void;
const listeners = new Map<keyof GameEvents, Set<Listener>>();

/** Listens until the function that it returns is called. `part.own(on('dust', show))` ends with the part. */
export function on<Name extends keyof GameEvents>(name: Name, listener: (payload: GameEvents[Name]) => void): () => void {
  const all = listeners.get(name) ?? new Set();
  listeners.set(name, all.add(listener as Listener));
  return () => void all.delete(listener as Listener);
}
export function emit<Name extends keyof GameEvents>(name: Name, payload: GameEvents[Name]): void {
  for (const listener of [...(listeners.get(name) ?? [])]) (listener as (payload: GameEvents[Name]) => void)(payload);
}
```

```ts
// src/core/SaveData.ts
import { GM } from './GM.ts';

export interface Save {
  name: string;
  dust: number;
  quest: Record<string, number>;
  got: Record<string, boolean>;
}
const SLOT = 'auto',
  fresh = (): Save => ({ name: 'Mango', dust: 0, quest: {}, got: {} });

/** What a player of the original saved in this browser. It can be read only at the address of the original. */
function fromOldGame(): Partial<Save> | undefined {
  try {
    return JSON.parse(localStorage.getItem('sample_game_save') ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}
let dirty = false;

export const SaveData = {
  d: fresh(),
  load(): void {
    const { progress, settings } = GM.wing;
    progress.configure<Save>({ version: 1, defaults: fresh });
    // The original has volumes of its own, so those of Wing, which count on top, begin at full.
    if (!progress.has(SLOT)) settings.set({ music: 1, sfx: 1 });
    this.d = { ...fresh(), ...(progress.load<Save>(SLOT) ?? fromOldGame()) };
  },
  /** Several changes of one moment are written once. */
  flush(): void {
    if (dirty) return;
    dirty = true;
    void Promise.resolve().then(() => {
      dirty = false;
      GM.wing.progress.save(SLOT, this.d);
    });
  }
};
```

```ts
// src/core/SceneMgr.ts
import type { Skin, SkinBox, SkinButton } from '@egret/2d';
import { Cast } from '../kit/actor.ts';
import { move } from '../kit/motion.ts';
import { toastSkin } from '../skins/common/Toast.ts';
import { GM } from './GM.ts';

/** The layers of a screen from the bottom to the top, and the clock of its characters. */
const lay = () => ({
  layer: GM.ui.screen(),
  popups: GM.ui.popups({ dim: 0.62 }),
  toasts: GM.ui.toasts({ top: 420, skin: (ui, root) => ({ label: toastSkin(ui, root).lblText }) }),
  cast: new Cast()
});
/** The screen that is shown. */
export let screen: ReturnType<typeof lay> | undefined;
let covered = false;

/** Every screen begins with this. */
export function beginScreen(): ReturnType<typeof lay> {
  const made = (screen = lay());
  if (covered) {
    covered = false;
    const cover = curtain(1);
    move(GM.game, cover, [{ to: { alpha: 0 }, seconds: 0.3 }, { call: () => cover.dispose() }]);
  }
  return made;
}
/** Goes to another screen behind a curtain. The change clears the stage, so the next screen draws the curtain again. */
export function goTo(name: string): void {
  if (covered) return;
  covered = true;
  move(GM.game, curtain(0), [{ to: { alpha: 1 }, seconds: 0.3 }, { call: () => void GM.wing.scenes.goto(name) }]);
}
function curtain(alpha: number): SkinBox {
  const cover = GM.ui.screen({ alpha, solid: true });
  GM.ui.shape({ in: cover, width: '100%', height: '100%', color: 0x0c1024 });
  return cover;
}
/** Opens a converted window. Its skin is as large as the stage, with the window itself as `grpBody`. */
export function openPanel<Parts extends { readonly grpBody: SkinBox; readonly btnClose?: SkinButton }>(name: string, skin: Skin<Parts>) {
  const popup = screen!.popups.open({ width: '100%', height: '100%' }),
    view = GM.ui.view(skin, { name, in: popup.body, width: '100%', height: '100%' });
  // A tap beside the window goes through to the shade, which closes it.
  popup.body.solid = false;
  view.grpBody.solid = true;
  if (view.btnClose !== undefined) view.btnClose.onTap = () => popup.close();
  return { ...view, popup };
}
```

一个画面，一个窗口，一条规则和它的测试：

```ts
// src/home/HomeScene.ts
import { rigOf } from '../app/actors.ts';
import { whenAway } from '../app/away.ts';
import { playMusic } from '../app/sound.ts';
import { on } from '../core/events.ts';
import { GM } from '../core/GM.ts';
import { loadGroup } from '../core/Res.ts';
import { SaveData } from '../core/SaveData.ts';
import { beginScreen, goTo } from '../core/SceneMgr.ts';
import { Actor } from '../kit/actor.ts';
import { openQuestPanel } from '../panel/QuestPanel.ts';
import { homeSkin } from '../skins/scene/Home.ts';

export function registerHome(): void {
  const { game, ui, wing } = GM;
  wing.scenes.register('home', {
    pause: false,
    front: { customControls: true },
    async setup() {
      await loadGroup('first');
      const { layer, cast } = beginScreen(),
        { btnGo, grpHero, listNav, root, update } = ui.view(homeSkin, { name: 'Home', in: layer, width: '100%', height: '100%' }),
        keeper = grpHero.addChild(cast.add(new Actor(rigOf('actor-keeper')))),
        show = (): void => update({ nick: SaveData.d.name, starText: SaveData.d.dust });
      playMusic('bgm_home_wav', 0.6);
      keeper.play('idle');
      keeper.hitArea = { x: -90, y: -290, width: 200, height: 300 };
      game.onTap(keeper, () => keeper.play('cheer', { fade: 0.12, times: 1, then: 'idle' }));
      show();
      root.own(on('dust', show));
      btnGo.text = wing.text('home_go');
      btnGo.onTap = () => goTo('battle');
      listNav.fill([{ icon: 'ic_quest', key: 'nav_quest', open: openQuestPanel }], {
        onShow: ({ parts }, item) => parts.lblText.set({ text: wing.text(item.key) }),
        onTap: item => item.open()
      });
      whenAway(wing.scenes.scope, () => SaveData.flush());
    }
  });
}
```

```ts
// src/panel/QuestPanel.ts
import { playSound } from '../app/sound.ts';
import { emit, on } from '../core/events.ts';
import { GM } from '../core/GM.ts';
import { questState } from '../core/questRules.ts';
import { SaveData } from '../core/SaveData.ts';
import { openPanel, screen } from '../core/SceneMgr.ts';
import { readConfig } from '../data/config.ts';
import { questPanelSkin } from '../skins/panel/QuestPanel.ts';

const WORDS = { ready: 'quest_get', doing: 'quest_doing', done: 'quest_done' };

function rows() {
  const { quest, got } = SaveData.d;
  return readConfig(GM.wing).quests_json.map(one => {
    const count = quest[one.id] ?? 0;
    return { ...one, now: Math.min(one.need, count), state: questState(one.need, count, got[one.id]), icon: `ic_${one.cur}` };
  });
}
function claim({ id, reward }: ReturnType<typeof rows>[number]): void {
  SaveData.d.got[id] = true;
  SaveData.d.dust += reward;
  SaveData.flush();
  playSound('sfx_coin_wav');
  screen?.toasts.show(GM.wing.text('quest_got', { 0: reward }));
  emit('dust', reward);
  emit('quest', id);
}
export function openQuestPanel(): void {
  const { lblTitle, listQuest, root } = openPanel('QuestPanel', questPanelSkin);
  lblTitle.text = GM.wing.text('nav_quest');
  // The skin of a row shows the item by itself, with its `update`. What depends on the rules is written here.
  listQuest.fill(rows(), {
    onShow({ parts: { btnGet, look } }, quest) {
      look(quest.state);
      btnGet.set({ text: GM.wing.text(WORDS[quest.state]), enabled: quest.state === 'ready' });
      btnGet.onTap = () => claim(quest);
    }
  });
  root.own(on('quest', () => (listQuest.items = rows())));
}
```

```ts
// src/core/questRules.ts
export type QuestState = 'ready' | 'doing' | 'done';

/** How a quest stands: what it needs, what was counted, and whether its reward was taken. */
export const questState = (need: number, count: number, taken = false): QuestState => (taken ? 'done' : count >= need ? 'ready' : 'doing');
```

```ts
// tests/quests.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { questState } from '../src/core/questRules.ts';

test('a reward can be taken as soon as enough was counted, and once', () => {
  assert.equal(questState(2, 1), 'doing');
  assert.equal(questState(2, 2), 'ready');
  assert.equal(questState(2, 2, true), 'done');
});
```

在 `src/scenes/loading.ts` 把 `NEXT` 改为实际首屏，并更新 `src/data/pictures.ts` 的 `FIRST_PICTURES`。用下面的代码替换原来的异步加载段，沿用文件已有的 `part`。等骨骼、首屏资源和着色器就绪后再尝试预热纹理。

```ts
part = 0;
void Promise.all([loadGroup('first', share => (part = share * 0.9)), prepareEffects(game)])
  .then(() => prepareFirstPictures(game, ui, FIRST_PICTURES))
  .then(() => (part = 1));
```

### Wing 对工程的要求

| 规则 | 代码 |
| --- | --- |
| 每个文件都是槽位，按名字取。直接写路径，有的导出里会找不到。新加的文件要在 `slots.json` 里登记，并在 `wing.game.json` 里写同样的一项 | `wing.asset('ic_dust')` |
| 数字和文字放在表里，创作者在那里改。文字里的 `{0}` 会被填上 | `readConfig(wing).quests_json`、`wing.text('quest_got', { 0: 50 })` |
| 原来写在代码里的文字 | `tables.json` 里 `strings` 的行：`{ "strings": [{ "id": "quest_got", "en": "{0} got", "zh": "获得 {0}" }] }` |
| 原来写在代码里的数字 | `wing.tune('rate')`，`tuning.json` 里写 `{ "schemaVersion": 1, "parameters": [{ "key": "rate", "label": "隔多少毫秒转一下", "value": 35, "min": 10, "max": 100, "step": 1 }] }` |
| 画面不带 Wing 的暂停菜单，第一个画面用自己的设置 | `wing.scenes.register('map', { pause: false, front: { customControls: true }, setup() {} })` |
| 要显示进度的画面，`setup` 立刻返回，进度在 `update` 里走：它等着的时候什么都不动 | `wing.scenes.register('loading', { pause: false, setup() {}, update(seconds) {} })` |
| `goto` 不能带东西过去，还会清空舞台。下一个画面要知道的事放在模块里 | `void wing.scenes.goto('map')` |
| 随画面一起结束的东西，交给它的 scope | `wing.scenes.scope.use({ dispose: stop })` |
| 存档有版本号，旧版本一级一级升上来 | `wing.progress.configure({ version: 2, migrations: { 1: old => old } })` |
| 音量和语言归 Wing 管，窗口是你自己画的也一样。语言变了，自己把文字重写一遍 | `wing.settings.set({ language: 'en' })`、`wing.settings.onChange(draw, { signal: wing.scenes.scope.signal })` |
| 音乐跨画面接着放。音效跟着它那一组提前读，没有提前读的，读到了才响。音乐不止一首时，槽位名不要以 `-bgm` 结尾 | `playMusic('bgm_home_wav', 0.6)`、`playSound('sfx_coin_wav')`、`await loadSounds(GROUPS.first.sounds)` |
| 原作自己监听返回键或 Esc 时才写：按下时关掉打开着的东西。原作没有监听就什么都不写，按了也没有反应，和原来一样 | `wing.pause.back(() => popups.back())` |
| 离开游戏由一个函数告诉你，网页和小游戏都一样 | `whenAway(wing.scenes.scope, done, draw)` |
| Wing 和测试靠它知道游戏进行到哪里 | `wing.state({ scene: 'battle', wave: 3, outcome: 'playing' })` |
| 有名字的界面能在 Wing 的编辑器里改。界面和部件的名字不要改，修改就是按名字记在 `layout.json` 里的 | `ui.view(homeSkin, { name: 'Home' })` |
| 代码只导入代码，写全扩展名。`import` 一个 `.json` 会让打包失败 | `import type { Quest } from './data/config.ts'` |

## 4. 旧写法换成新写法

`game`、`wing`、`ui` 就是 `GM` 里的那几个。`node` 是一张图，`box` 是装东西的精灵，`art` 是读好的图片，用 `ui.pictures.art('light_png')` 取。

### 结构、资源、文字

| 白鹭 5 | 白鹭 7 |
| --- | --- |
| `Main`、`LoadingUI` | `src/main.ts`、`src/scenes/loading.ts` |
| 增删精灵的场景管理器 | 第 3 节的 `goTo('map')` |
| 面板管理器、`BasePanel` | `openPanel('QuestPanel', questPanelSkin)`；自己画的窗口用 `popups.open({ width: 540 })` |
| `EventDispatcher`、事件中心 | `on('dust', draw)`、`emit('dust', 5)` |
| `X.instance`、静态类 | 导出一个对象的模块 |
| `namespace`、`reference`、`tsconfig.json` 里的顺序 | `import` 和 `export` |
| `enum`、构造函数里的参数属性 | 游戏里照用。测试要读的模块里不能有：Node 只会去掉类型 |
| `RES.loadGroup('battle')`、`GROUP_PROGRESS`、`PromiseTaskReporter` | `await loadGroup('battle', share => {})`，`share` 从 0 到 1 |
| `RES.createGroup('mine', names)`、`destroyRes` | `await ui.load(names)`。读过的一直留到游戏结束，不用归还 |
| `RES.hasRes('light_png')` | `wing.asset('light_png') !== null` |
| `RES.getRes('light_png')`、`getResAsync` | 先 `await ui.load('light_png')`，再 `ui.pictures.art('light_png')` |
| `SpriteSheet`、`getTexture('coin')` | 图集里的每张小图都有自己的名字：`ui.pictures.art('coin')`。超过 1000 张小图的图集保留整张，`design.md` 里点了名。要从一张图里切一块：`const { x, y } = art.value.sourceRect; node.sourceRect = { x: x + 16, y, width: 16, height: 16 }` |
| `RES.getRes('quests_json')` | `readConfig(wing).quests_json` |
| `RES.getResByUrl(url)`、`egret.ImageLoader`、别处的图片 | `await game.browser.loadTexture(url)` |
| 游戏运行时才读的文件 | `await readFile(wing.asset('notice_json')!, 'json')`，在 `src/kit/files.ts` 里。手机断网时它隔一会儿再要，一共等十五秒；手机自己知道没有网的时候，就一直等到有网。装到手机上的安装包里，缺的文件马上报错。`ui.load`、`loadSounds`、`loadRig`、`loadTiles` 也都这样，不用自己再写重试 |
| `egret.localStorage` | 第 3 节的 `SaveData`；单个的值用 `wing.save.set('best', 12)` |
| `HttpRequest`、`URLLoader`、`URLRequest`、`URLVariables` | `const reply = await fetch(url, { method: 'POST', body: new URLSearchParams({ id: '2' }) })`，再 `await reply.json()`。发送 JSON 要加 `headers: { 'Content-Type': 'application/json' }`。遇到 404 不会抛错，要看 `reply.ok`。Wing 1.8.0 起，小游戏和安装包里也这样用：小游戏要在平台后台登记域名，安装包要在 `release.json` 里写 `"servers": ["https://…", "wss://…"]` |
| `egret.WebSocket`、`TYPE_BINARY` | `const socket = new WebSocket(url)`、`socket.binaryType = 'arraybuffer'`、`socket.onmessage = ({ data }) => {}`、`socket.send(bytes)`。小游戏和安装包里也这样用，规则和 `fetch` 一样 |
| `ByteArray` | `const view = new DataView(buffer)`、`view.getInt32(0)`，和以前一样高位字节在前。`readUTF()`：`getUint16(at)` 是后面的字节数，这些字节用 `new TextDecoder().decode(bytes)` 解开 |
| `egret.XML.parse(text)` | `new DOMParser().parseFromString(text, 'text/xml')`。小游戏和原生安装包里没有它，XML 要事先转成 JSON |
| `Capabilities.language`、`os`、`runtimeType` | `navigator.language`、`/Android/.test(navigator.userAgent)`（安装包里写着 Android、iOS、HarmonyOS 或 Desktop）、`'wx' in window` |
| `DeviceOrientation`、`Motion`、`Geolocation` | `window.addEventListener('deviceorientation', ({ beta, gamma }) => {})`、`window.addEventListener('devicemotion', event => {})`、`navigator.geolocation.watchPosition(({ coords }) => {}, error => {})`。小游戏和原生安装包里写法相同。电脑没有这几样，iPad 没有 `navigator.vibrate`：用之前先判断，例如 `navigator.vibrate?.(60)`，并给游戏留一条别的路 |
| `Point.distance(a, b)`、`Rectangle` | `Math.hypot(a.x - b.x, a.y - b.y)`、普通对象 |
| `egret.getDefinitionByName(name)`、`getQualifiedClassName(view)` | `const VIEWS = { BattleView: openBattle }`，再 `VIEWS[name]()`；`view.name = 'BattleView'` |
| `egret.getOption('seed')` | `new URLSearchParams(location.search).get('seed')` |
| `egret.lifecycle.onPause`、`DEACTIVATE` | `whenAway(wing.scenes.scope, done, draw, { blur: true })`。不带 `blur` 时，别的窗口挡在前面不算离开 |
| 在那里写 `egret.ticker.pause()`，白鹭 5 的模板就是这样 | `whenAway(game.scope, () => holdTime(game, true), () => holdTime(game, false), { blur: true })`，在 `main.ts` 里写一次。正在动的都停住，回来时把离开的时间一次补上。不写的话，白鹭 7 会略过这段时间。`update` 不归它管，只是被别的窗口挡住时照样在走：写在那里的规则要自己停下 |
| `window.platform`、`wx.*`、各种 SDK 的脚本 | 原来放它们的模块，调用不变：`src/Platform.ts`、`src/sdk/`。一律写 `window.platform`，`window.innerWidth`、`window.devicePixelRatio` 也一样：小游戏里不写 `window` 就找不到 |
| `platform.openDataContext.createDisplayObject(null, w, h)`、`postMessage(data)` | `const board = showSharedCanvas(game, { in: box, message: data, free: [btnClose] })`，它在 `src/kit/shared-canvas.ts` 里，`message` 写打开排行的那条消息；其他消息用 `board.post(data)` 发，排行打开之前的用 `postToSharedCanvas(data)`。表后有说明 |
| `ExternalInterface` | 也放进 `src/Platform.ts`；外面的 App 要提供什么，写进 `design.md` |

**微信好友排行**由另一段程序画在共享画布上，它叫开放数据域。游戏只能把这张画布放到屏幕上，不能读取，所以引擎的贴图装不了它。源码用到它时，`rewrite` 会放入 `src/kit/shared-canvas.ts`，并在 `src/main.ts` 里写好 `onFrameTiming: drawSharedCanvas`。少了这一行，什么都画不出来，控制台会提示。

- `message` 是让排行程序画排行的那条消息。`showSharedCanvas` 先按它在屏幕上的位置给共享画布定好像素大小，再把消息发出去。窗口或部件的大小变了，画布会跟着重设，内容随之清空，同一条消息会再发一次。在这之前显示的是上一次的画面，完整、不拉伸。其他会画东西的消息放在这个调用之后：发早了，画好的内容会被清空。
- 所以排行程序每次收到这条消息，都要按 `sharedCanvas` 当时的宽高重画。白鹭 5 模板里的那份只量一次、只画一次，请在它的 `open` 里重新量并标记重画：`hasCreateScene = createScene(); renderDirty = true;`。在 Wing 里检查小游戏时，程序没有重画会有提示。
- 排行打开之前就要让程序知道的事，用 `postToSharedCanvas(data)` 发。白鹭 5 模板里的那份收到 `{ command: 'loadRes' }` 才加载图片，没有图片什么都画不出来。程序认得这条消息时，`rewrite` 会让 `src/main.ts` 一开始就发。请保留这一行。
- 其他消息用 `board.post({ command: 'close' })` 发。排行随部件一起关闭，也可以用 `board.dispose()` 提前关掉。
- 游戏画在同一位置的内容都会被盖住，只有 `free` 里的部件露出来，圆角的写 `{ part: btnClose, radius: 40 }`。要在上面打开窗口或弹出提示，先把排行所在的部件藏起来。
- 老的排行程序大多按整个舞台排版，自己画的按钮也按画布铺满窗口来找触点。请把这样的排行放在和屏幕一样大的部件上，和原作一样。
- `sharedCanvasMode` 保持默认。选了 `screenCanvas`，画布由微信自己显示，游戏画不了。
- 浏览器里没有这张画布：控制台提示一次，游戏照常运行。想在浏览器里看它的位置，把别的画布传给 `canvas`。

**画排行的程序**在 `minigame/openDataContext/` 里，和原作的一样，`design.md` 里写着它从哪里来。`rewrite` 先找工程旁边的 `<工程名>_wxgame` 或 `<工程名>_ttgame`，再找工程里面，最后找旁边其他的微信工程。从其他工程里找到的可能是别的游戏的，`design.md` 会提醒核对。`--open-data-context <目录>` 可以指定另一份。源码里没有显示排行时不带，`design.md` 会写明原作的那份在哪里。源码显示排行、却找不到程序时，会放一份简单的：按键名 `score` 下的成绩给好友排名，成绩由游戏用 `wx.setUserCloudStorage({ KVDataList: [{ key: 'score', value: String(score) }] })` 保存；它认得 `{ command: 'open', key, title }`、`next`、`previous` 和 `close`。

- 这段程序由平台单独运行，所以游戏不引用它，也不改成 TypeScript。入口是 `index.js`。它用的图片放在同一个目录里，路径从包的根目录写起：`openDataContext/icon.png`。
- 它由 Wing 打包：Wing 导出、预览、上传或检查的微信和抖音小游戏，根目录里都有这个目录，放在主包里，`game.json` 也写好了。不要再手工复制。
- 平台不能运行的写法会让导出停下来，并报出文件和行号：语法错误、`window`、`wx.request`、2D 以外的画布等。检查小游戏时还会运行这段程序，给它发消息，报出其中的错误。
- 好友实际看到什么，只有在手机上才知道，请和玩过的好友一起试。简单的那份按 `getCloudStorageByRelation` 这个名字向抖音要好友数据，用之前请先对照抖音当前的文档。

### 界面

皮肤已经转好。这张表说的是怎样用皮肤里的部件。全部部件、选项和触摸规则见[皮肤界面](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/skin-ui.md)，类型声明在 `types/egret/egret2d.ambient.d.ts`。

| 白鹭 5 | 白鹭 7 |
| --- | --- |
| `Group`、`Component`、`skinName` | `ui.box({ in: root })`、`ui.view(homeSkin, { name: 'Home' })` |
| `childrenCreated`、`partAdded`、`CREATION_COMPLETE` | 直接写在 `openPanel(...)` 或 `ui.view(...)` 后面：各个部件当时就有了 |
| 代码里的 `new eui.Button()` | `ui.button({ in: root, text: 'Go' })`，穿的是旧主题给按钮的皮肤（`src/skins/theme.ts`）；要别的皮肤就写 `skin: buttonSubSkin`。旧主题没有给皮肤的控件是引擎自带的朴素样子 |
| `Image.source` | `icon.set({ picture: 'ic_dust' })`，新建一张用 `ui.picture({ in: root, picture: 'panel_bg' })` |
| `Label.text`、`textFlow`、`HtmlTextParser` | `label.text = 'Hello'`、`label.set({ text: textRuns('<b>Hello</b>'), onLink: draw })` |
| `BitmapLabel` | `digits.text = 12` |
| 代码里的 `new eui.Rect()` | `ui.shape({ in: root, width: 80, height: 60, color: 0xff8844, radius: 12 })` |
| `Button`、`TOUCH_TAP`、`enabled` | `button.onTap = draw`、`button.text = 'Go'`、`button.enabled = false` |
| `CheckBox`、`ToggleSwitch`、`ToggleButton`、`CHANGE` | `toggle.isOn = true`、`toggle.onChange = isOn => {}` |
| `RadioButton`、`RadioButtonGroup` | `ui.group('language').value = 'en'`、`ui.group('language').onChange = value => {}` |
| `HSlider`、`VSlider`、`CHANGE_END` | `slider.value = 40`、`slider.onChange = value => {}`、`slider.onEnd = value => {}` |
| `ProgressBar`、`labelFunction`、`slideDuration` | `bar.value = 40`、`words: (value, max) => value + '/' + max`、`seconds: 0.2` |
| `Scroller`、`viewport.scrollV`、`scrollPolicyH` | `scroll.scrollY = 0`、`scroll.scrollTo({ y: 300 }, 0.3)`、`horizontal: false` |
| `egret.ScrollView`、`setContent(list)`、`setScrollTop(300, 200)` | `const scroll = ui.scroll({ in: root, width: 200, height: 300 })`、`ui.box({ in: scroll, width: 200, height: 900 }).addChild(list)`、`scroll.scrollTo({ y: 300 }, 0.2)` |
| `List`、`dataProvider`、`ArrayCollection` | `list.items = items`、`list.splice(0, 1)`、`list.refresh(2)` |
| `ItemRenderer`、`dataChanged` | 行皮肤里的 `update(item)`，加上 `list.fill(items, { onShow: ({ parts }, item) => parts.look(item.ready ? 'ready' : 'doing') })` |
| `ITEM_TAP`、`CHANGE`、`selectedIndex` | `list.fill(items, { onTap: (item, index, onButton) => {}, onSelect: index => {} })`、`list.selected = 0` |
| `itemRendererFunction` | `itemFor: item => RowSkin` |
| `TabBar` 配 `ViewStack` | `tabs.pages = pages`、`pages.selected = 1` |
| `TextInput`、`EditableText`、`restrict`、`FOCUS_OUT` | `input.text = 'Mango'`、`maxLength: 8`、`restrict: '0-9'`、`input.onBlur = value => {}`。在代码里新建：`ui.input({ in: root })`，不要外框的是 `ui.field({ in: root })` |
| `TweenGroup.play()`、`play(0)`、`stop()` | `void motion.play()`，总是从头放，部件先回到原来的样子；`motion.stop()` |
| `currentState = 'ready'` | 皮肤交回来的函数，叫 `look` 或 `show`：`parts.look('ready')`。每个状态都写全 |
| `{data.name}`、`Binding`、`Watcher` | 值在哪里变，就在哪里写：皮肤的 `update(data)`、`root.own(on('dust', draw))` |
| `left`、`horizontalCenter`、`percentWidth` | `left: 16`、`centerX: 0`、`width: '50%'`，以后再改用 `part.place({ left: 40 })` |
| `HorizontalLayout`、`VerticalLayout`、`TileLayout` | `layout: 'row'`、`layout: 'column'`、`layout: 'grid'`、`gap: 6`：不写间隔时，旧的是 6，新的是 0 |
| `includeInLayout = false`；隐藏时不占位置 | `loose: true`；`collapse: true` |
| `measuredWidth`、`validateNow()`、`RESIZE` | `part.area.width`、`part.onSize(draw)` |
| `TweenGroup.pause()`，再 `play()` 接着走 | `motion.pause()`、`motion.resume()` |
| `touchThrough = false`；一组东西、图片和文字挡住按在上面的手指 | `part.solid = true`。不写时只有控件会挡 |
| 能拖动的窗口 | 表后面的代码 |

```ts
const pointer = game.browser.pointer!;
let held = { x: 0, y: 0 };
part.solid = true;
part.on(pointer.events.begin, ({ payload }) => {
  pointer.capture(payload.session, part);
  const at = root.globalToLocal(payload.globalX, payload.globalY);
  held = { x: part.x - at.x, y: part.y - at.y };
});
part.on(pointer.events.move, ({ payload }) => {
  const at = root.globalToLocal(payload.globalX, payload.globalY);
  part.x = at.x + held.x;
  part.y = at.y + held.y;
});
```

### 图片、绘图、滤镜、遮罩

| 白鹭 5 | 白鹭 7 |
| --- | --- |
| `new egret.Bitmap(texture)` | `picture(game, { art, x: 40, y: 60, layer: box })` |
| `anchorOffsetX`、`skewX`、`getBounds()`、`localToGlobal()`、`getChildByName()`、`setChildIndex()`、`beginGradientFill()` | 不变。`swapChildren` 写成两次 `setChildIndex`。有一处例外：原作的 eui 部件如果写了 `left`、`right`、`horizontalCenter`，或者放在 `HorizontalLayout` 这类布局里，只改 `anchorOffsetX` 是看不出移动的，因为 eui 在同一帧就重新排版，把位置补了回来。新工程里它会真的移开。原作里看不到的抖动，重写时不要加 |
| `hitTestPoint(x, y)` | `const at = node.globalToLocal(x, y)`，再和 `node.getBounds()` 比 |
| `removeChild(node)`、`removeChildren()`、`REMOVED_FROM_STAGE` | `node.dispose()`：里面的东西、监听和动作跟着一起结束。`removeChild` 只是先拿下来，以后还能放回去，动作照样在走。别的事也要跟着一个部件结束，就写 `part.own(done)` |
| `bitmap.texture = other`、`width`、`height` | `node.textureLease = art; resize(node, 96, 96)` |
| `scale9Grid` 的 x、y、w、h | 写死的数已经在 `SLICES` 里，`ui.picture` 自己会用；读不出来的，`design.md` 里点了名。不用 `ui` 时写 `sliced(game, { art, width: 300, height: 90, insets: { left: 24, top: 24, right: 24, bottom: 24 } })`，右边等于图宽 − x − w |
| `fillMode = 'repeat'` | `tiled(game, { art, width: 720, height: 64 })` |
| `Shape`、`graphics` | `game.sprite(g => g.beginFill(0x120e30, 0.7).drawRect(0, 0, 100, 40).endFill(), box)` |
| 圆、曲线 | 画法不变，加上 `shape.graphics.smoothing = 0.5`，否则边缘是硬的。它按节点自己的单位算，缩小显示的要给大一些 |
| `drawArc` | 笔不在弧的起点时，白鹭 5 从弧的起点另起一段，白鹭 7 会先画一条直线过去。扇形写成 `moveTo(r, r).drawArc(r, r, r, from, to).lineTo(r, r)` |
| `drawRoundRect` | `roundBox(shape.graphics.beginFill(0xffb84d), 0, 0, 200, 60, 24).endFill()` |
| `blendMode = 'add'` | `node.sharedMaterial = look({ blend: 'add' })` |
| 用 `ColorMatrixFilter` 染色 | `node.sharedMaterial = look({ tint: 0xff8a5c })` |
| 变灰，或别的颜色矩阵 | `setEffect(box, { matrix: GRAY })`，20 个数和以前一样。要多少个都行，几乎不花时间，不占效果的名额。不要用代码逐像素另做一张灰图，也不要多存一套灰色图片 |
| 不动的图上的 `GlowFilter`、`DropShadowFilter` | `await haloed(game, art, { color: 0xff9a3c, blur: 18, strength: 2 })` |
| 里面会动的，同样的滤镜 | `setEffect(box, { halo: { color: 0xff9a3c, blur: 18 } })` |
| `BlurFilter(4, 4)`、`BlurFilter(16, 0)` | `setEffect(box, { blur: 4 })`、`setEffect(box, { blur: 16, blurY: 0 })`。窗口背后那张模糊的底图只拍一次，见下面 |
| `filters = null` | `setEffect(box)` |
| `matrix.append(…)`、`matrix.prepend(…)` | 两个方法对调了：旧的 `append` 改写成 `prepend`，旧的 `prepend` 改写成 `append` |
| `scrollRect`、用矩形做 `mask` | `box.clipRect = { x: 0, y: 0, width: 300, height: 200 }` |
| 用图形做一张图的 `mask` | `cutOut(game, { art, width: 90, height: 90, layer: box, draw: g => g.drawCircle(45, 45, 44) })`。剪出来的边是硬的，用一圈边框盖住 |
| 用图形做一组东西的 `mask` | `box.mask = shape` |
| `cacheAsBitmap` | 去掉。整组一起变淡的：`setEffect(box, { alpha: 0.5 })` |
| `RenderTexture.drawToTexture` | `await game.browser.textureFromCanvas(await photograph(game, box, { width: 200, height: 180 }))`，原生导出里可能要等一秒以上。加上 `blur: 8` 就在拍的时候模糊好，之后不再花力气，多大的窗口都放得下。只拍一次的用它；每隔一会儿重画的，用下一行的办法 |
| 反复改的 `RenderTexture`、`BitmapData`：小地图、涂抹、刮开 | 只建一次 `const map = await game.browser.createWritableTexture(256, 256)`，把 `map as unknown as Art` 当图用（`Art` 是 `src/kit/picture.ts` 里的类型）；之后只写改过的一块：`map.value.write({ x, y, width: 16, height: 16 }, pixels)`，像素是不预乘的 RGBA。不要每次新建一张 |
| 一段闪白、流光、溶解、水波、描边，原作用序列帧、多份图或逐像素计算做的 | 着色器：材质 `createShaderMaterial2D` 随图一起画，滤镜 `createShaderFilter2D` 作用于一组。引擎说明卡 `custom-shaders` 里有十三个现成的，先挑最近的改。不要用序列帧顶替，也不要每帧用代码算像素 |
| `CustomFilter` | `box.filters = [createSweepFilter()]`，来自 `src/shaders/`，源码原样保留；每帧调用 `advanceSweep(filter, seconds)`。不能拿静态图或序列帧顶替，画面不动的 `review` 不给通过。那里没有的，自己写 `box.filters = [new CustomFilter(vertex, fragment, { uTime: 0 })]`，来自 `@egret/2d`，两段源码照抄；每帧写 `filter.uniforms.uTime = seconds` |
| 世界里的 `TextField`、`BitmapText` | `ui.label({ in: box, text: 'Hello', size: 24 })`、`ui.digits({ in: box, text: 12, font: 'num_dmg_fnt' })` |

### 计时、动画、触摸

| 白鹭 5 | 白鹭 7 |
| --- | --- |
| `Tween.get(node).to({ x: 9 }, 300, Ease.backOut).wait(200).call(done)` | `move(game, node, [{ to: { x: 9 }, seconds: 0.3, ease: 'backOut' }, { wait: 0.2 }, { call: done }])` |
| `Ease.getPowOut(4)`、`Ease.getBackOut(3)` | 写成函数：`ease: t => 1 - (1 - t) ** 4`、`ease: t => 1 + (t - 1) ** 2 * (4 * (t - 1) + 3)` |
| `Tween.get(node, { loop: true })`；最后一个参数写 `true` | `move(game, node, [{ to: { alpha: 0 }, seconds: 1 }], { loop: true })`；`replace: true` |
| 缓动 `left`、`bottom` 或自己的一个数 | `move(game, PLAIN, [{ to: { x: 40 }, seconds: 0.3 }], { owner: part, onChange: () => part.place({ left: PLAIN.x }) })` |
| `Tween.removeTweens(node)`、`pauseTweens` | `stopMoves(game, node)`、`move(game, node, []).paused = true` |
| `new Timer(1000, 3)` | `repeat(game, { seconds: 1, times: 3, owner: box, call: count => {} })` |
| `egret.setTimeout` | `repeat(game, { seconds: 0.5, times: 1, owner: box, call: draw })` |
| 浏览器的 `setInterval`、`setTimeout` | 不能换成 `repeat`：它跟着屏幕的画面走，每秒 60 次，35 毫秒会变成 50 毫秒。在 `update` 里按 `Math.floor(ms)` 毫秒一步来走，写法见这张表后面的代码 |
| `ENTER_FRAME`、`startTick`、`callLater` | 画面的 `update(seconds)`，以及它的末尾 |
| `stage.frameRate`、`data-frame-rate` | `src/stage.ts` 里的 `frameRate`，随时可以写 `game.frameRate = 30`。它只管每秒最多画几次，不改快慢，`move`、`repeat` 和 `clip` 照旧每秒走 60 次。旧游戏按帧数算的事，按它一帧的长度分步做，写法在这张表后面 |
| `egret.getTimer()` | `src/kit/motion.ts` 的 `timer(game)`，和原来一样是整毫秒；手指在两帧之间点下来，读到的就是那一刻。`game.time * 1000` 带小数，旧代码逐帧累加的时间会因此时不时晚一帧 |
| `MovieClip`、`gotoAndPlay('burst', 1)` | `clip(game, { file: CLIPS.mc_fog_json, name: 'fog', art, layer: box, onEnd: done }).play('burst', 1)` |
| `FRAME_LABEL`、`LOOP_COMPLETE`、`gotoAndStop(3)`、`frameRate` | `onLabel: name => {}`、`onLap: draw`、`mc.stop(3)`、`mc.rate = 10`。`mc.frame`、`mc.frames` 是现在第几幅、一共几幅 |
| `particle.GravityParticleSystem`、`tiled.TMXTilemap` | 见下一小节“粒子和 Tiled 地图” |
| 没有配置文件的粒子 | `createParticleEmitter({ texture: art, maxParticles: 60, rate: 30, lifetime: [0.4, 0.8], speed: [40, 90] })`、`box.addChild(sparks.display)`、`sparks.update(seconds)` |
| `egret.ticker.pause()`、`resume()` | `game.pause()`、`game.resume()`。页面切到后台时自己就会停 |
| `egret.Video` | `const film = game.scope.use(createBrowserVideo({ assets: game.engine.assets, src: wing.asset('intro_mp4')! }))`、`box.addChild(film.display)`、`void film.play()`、`film.onEnded(done)`，还要在 `update` 里写 `void film.update()`。不写 `muted: false` 就没有声音。小游戏和原生安装包里放不了视频 |
| `addEventListener(TOUCH_TAP, f, this)` | `game.onTap(node, draw)`。按钮和列表的行有自己的 `onTap` |
| `TOUCH_BEGIN`、`TOUCH_MOVE`、`TOUCH_END`、`TOUCH_RELEASE_OUTSIDE`、`TOUCH_CANCEL` | `node.touchEnabled = true`、`node.on(pointer.events.begin, ({ payload }) => {})`。之后的事都交给最初按住的那个：先是 `move`，再是 `end`（在它外面抬起也一样）或 `cancel` |
| `stageX`、`localX`、`touchPointID` | `payload.globalX`、`box.globalToLocal(x, y)`、`payload.session` |
| 加在舞台上的监听 | `pointer.observe(({ kind, contact }) => {})` |
| 整组都不接触摸的 `touchEnabled = false` | `box.touchEnabled = false; box.touchChildren = false` |
| 当成一整块来点的一组东西 | `box.touchEnabled = true; box.touchChildren = false; box.hitArea = { x: 0, y: 0, width: 300, height: 80 }` |
| 双指、`GestureManager`；拖进格子 | `game.gestures(box, { pinch: ({ scale }) => {}, doubleTap: done, hold: done, swipe: ({ direction }) => {} })`；`game.dragAndDrop()`。`scale` 从两指按下时算起，旧的 `dScale` 是和上一次比 |
| `mouse.MouseEvent.ROLL_OVER`、`MOUSE_MOVE`、`MOUSE_WHEEL`、`setButtonMode` | 在 `update` 里读：`game.pointer.over(node)`、`game.pointer.x`、`game.pointer.wheel`、`game.canvas.style.cursor = 'pointer'` |

有的规则要在每台电脑上得出同样的结果，这种规则每步走固定的时间，和画面分开：

```ts
const STEP = 1 / 30;
let rest = 0;
function update(seconds: number): void {
  // After a long pause the game goes on from where it was, and does not run after the time.
  rest = Math.min(rest + seconds, 0.2);
  for (; rest >= STEP; rest -= STEP) model.step(STEP * 1000);
  draw();
}
```

### 粒子和 Tiled 地图

粒子编辑器的配置已经写进 `src/data/particles.ts`，`.tmx` 地图各是一个槽位。`src/kit/particles.ts` 和 `src/kit/tilemap.ts` 照旧库的样子显示它们。

```ts
const file = PARTICLES.fire_json;
await ui.load(file.picture);
const fire = particles(game, { file, art: ui.pictures.art(file.picture)!, layer: box, x: 320, y: 500, onEnd: done });
fire.start(1.5);
fire.emitterX = 40;
fire.stop(true);

const cave = tilemap(game, { tiles: await loadTiles(ui, wing.asset('cave_tmx')), layer: box });
const { column, row } = cave.cellAt(100, 80);
cave.layer('floor').set(column, row, 0);
const doors = cave.layer('marks').objects.filter(one => one.type === 'door');
```

| 白鹭 5 | 白鹭 7 |
| --- | --- |
| `start(1500)`、`Event.COMPLETE` | `fire.start(1.5)`，单位是秒；`onEnd: done` |
| `emitterX`、`gravityY`、`maxParticles`、`startSize` 等 | 名字不变，和配置里一样用毫秒和度 |
| `changeTexture(texture)` | `fire.art = art` |
| `getLayers()`、`getObjects()` | `cave.layers`、`cave.layer('marks').objects` |
| `getTileId(x, y)`，给的是地图上的位置 | 先 `cave.cellAt(x, y)`，再 `cave.layer('floor').at(column, row)` |
| `setTile(3, 4, 12)`、`clearTile(3, 4)` | `cave.layer('floor').set(3, 4, 12)`、`cave.layer('floor').set(3, 4, 0)` |
| `getTile(3, 4).properties` | `cave.tileOf(cave.layer('floor').at(3, 4)).properties`。Tiled 里写成 `int`、`bool` 的属性现在就是数字、真假值，不再是文字 |
| `showHideBackground(true)` | 自己在地图下面画一个矩形，颜色在 `cave.file.backgroundcolor` |

转好的地图是 Tiled 的 JSON 格式，里面的属性 `slot` 写明用哪张图。和旧库一样，图层组不显示，图层的偏移不起作用。图块集的边距和间距不相等时按 Tiled 的规则切图，白鹭 5 不是这样切的。屏幕上最多同时显示约三万格。

### 骨骼和声音

| 白鹭 5 | 白鹭 7 |
| --- | --- |
| `factory.buildArmatureDisplay('keeper')` | `box.addChild(cast.add(new Actor(rigOf('actor-keeper'))))`。不调用 `cast.update(seconds)` 就都不动 |
| `animation.play('walk')`、`play('hurt', 1)` | `hero.play('walk')`、`hero.play('hurt', { times: 1, then: 'walk' })` |
| `fadeIn('walk', 0.2)`；只动一部分骨头 | `hero.play('walk', { fade: 0.2 })`；`hero.overlay('arm', 'wave', { bones: ['arm_r'] })` |
| `gotoAndStopByProgress('attack', 0.5)` | `hero.hold('attack', 0.5)` |
| `timeScale`，一个的或全部的 | `hero.speed = 1.5`、`cast.speed = 2`、`cast.paused = true` |
| `slot.displayIndex = 1`、`= -1` | `hero.show('hat', 1, { lasts: false })`、`hero.show('hat', null, { lasts: false })`：直到动画把这个槽位换成别的图 |
| 先写了 `slot.displayController = 'none'` 再这样写 | `hero.show('hat', 1)`：播什么动画都不变 |
| `slot.display = node` | `hero.attach(spark, 'fx')` |
| `bone.offset`、`invalidUpdate()`、`bone.global` | `hero.nudge('head', { rotation: 10 })`，单位是度；`hero.bone('head')` |
| `FRAME_EVENT`、`LOOP_COMPLETE`、`COMPLETE` | `hero.onEvent(({ name }) => {})`、`hero.onLoop(done)`、`hero.onEnd(done)` |
| `SOUND_EVENT`，动画里自带的声音 | `cast.onSound(({ name }) => playSound(name + '_mp3'))`，写一次管所有角色 |
| 动画里安排的、跳到另一段动画的动作 | 不用写，角色自己会跳 |
| `armature.containsPoint(x, y)`、`intersectsSegment(0, 0, 90, 40)` | `hero` 上有同样的两个方法，用的是原来画好的碰撞框。框总是跟着骨骼走 |
| IK、路径约束、曲面 | 都算进了关键帧。要改动作，就直接改骨骼和网格 |
| 整个人物上的颜色滤镜 | `hero.paint(0xff8080)` |
| `getTextureDisplay('hat_b')` | `hero.rig.picture('hat_b')` |
| `sound.play(0, 1)`、`channel.volume` | `playSound('sfx_coin_wav', 0.8)` |
| 音乐，`play(12, 0)`、`channel.position` | `playMusic('bgm_home_wav', 0.6, 12)`、`musicTime()`；`setMusicVolume(0.3)`、`holdMusic(true)`、`stopMusic()` |
| 用 `SOUND_COMPLETE` 让音乐重新开始 | 不用写：`playMusic` 自己会循环 |
| 一直循环、到 `channel.stop()` 才停的音效，音效播完的 `SOUND_COMPLETE` | `const rain = startSound('sfx_rain_wav', { volume: 0.5, loop: true })`，之后 `rain.setVolume(0.2)`、`rain.pause()`、`rain.resume()`、`rain.stop()`。`rain.ended` 是一个 promise：自己放完给 true，中途被停给 false |

## 5. 哪些要保留，白鹭 7 做不到什么

皮肤和 `src/kit` 已经照白鹭 5 的样子做了。这些仍然要知道，因为自己写的代码要和它们一致。

| 方面 | 白鹭 5 怎样做 |
| --- | --- |
| 时间 | 缓动按整毫秒算，下一帧才开始动。循环时先显示终点，再回到起点。两段缓动改同一个数时，先建的那段说了算 |
| 定时器和缓动 | 跟着屏幕的画面走，每秒 60 次，每秒只画 30 次的游戏也一样，所以一帧里可能走两次。定时器从上一次叫的时候算起：36 毫秒就是每三次画面叫一次，也就是 50 毫秒 |
| 骨骼角色 | 动作开始的那一帧停在第一个姿势，屏幕的下一次画面才动，按整毫秒走。`cast.update(seconds)` 写在 `update` 的哪里都是这样 |
| 新游戏一帧里的顺序 | 先 `move`，再 `repeat` 和 `clip`，再 `game.after`，再 `update`，最后画出来 |
| 文字的行 | 行高等于这一行里最大的字。居中的行从整数位置开始。给了高度时，中线落在外面的行不画。5.4 起数字不站在行首。更早的版本可以，这样的游戏在 `src/app/ui.ts` 里写着 `neverFirst` |
| 按 | 在同一样东西上按下又抬起就是点中，中间手指去过哪里都算。按下的样子一直留到抬手，手指滑到旁边也一样。列表的行和行里的按钮都会收到点击，用 `onButton` 分辨 |
| 滚动 | 挪动 5 以后开始，拉过头时只走一半，0.3 秒弹回来。滚动时按一下就停住，手指没有挪动的话仍然算点中那一行。手指滑出列表后，白鹭 5 的列表就不跟了，新的会一直跟着：这样更好，不用改回去 |
| 进度条和滑条 | 进度条走完全程用 0.5 秒，停在整数上；`step: 0` 可以停在任何地方。还在走的时候又来了新的值，它会先跳到上一个值。所以每帧都改的进度条，例如倒计时，看起来就是直接跟着走：给它 `seconds: 0`。点滑条的轨道，滑块会滑过去 |
| 列表 | 换新的 `dataProvider` 会回到顶上，所以要写 `scroll.scrollY = 0`；`replaceAll` 停在原处。按着的行，手指挪到哪里都是按下的样子，直到列表滚起来。行会拿去显示别的条目，所以 `onShow` 里什么都要写，平常的样子也要写 |

`game.tween`、`game.every`、`game.text` 的计时和位置都不一样。只在新加的内容里用，要和原作对照的地方不用。

| 白鹭 7 二维的上限 | 超过以后 | 怎么办 |
| --- | --- | --- |
| 一帧 32 个效果或图形遮罩，原生应用里是 8 个，最多套 4 层。屏幕外的也算，隐藏的不算 | 画面停住，直到有一帧放得下 | 一组东西共用一个效果。单独一个 `matrix`、着色器材质、`haloed`、`cutOut`、`look` 都不占这个数。`matrix` 只在这几种节点上占：有图形遮罩或自己的着色器；里面有混合模式或别的效果；会淡出或把颜色截断的矩阵，用在一张图以外的东西上 |
| 一帧 65,536 个三角形，藏起来的也算 | 同上 | 不动的图形用 `painted` 画一次存成图。长时间藏着的从舞台上拿下来 |
| 一帧用到的图合计 1 GiB，单张 4096×4096 | 同上；更大的图不能用 | 大图集整张用，不必拆开。手机早在 1 GiB 之前就会吃紧：舞台上只留当前场景要显示的图，占用看 `game.browser.host.getTextureStatus()` |
| 发光 16 | 停在这个数 | 直接画进图片里 |
| PNG 文件 8 MiB、边长 4,096 | 不能用。JPEG 和 WebP 会被缩小 | 切成几张 |
| 线宽 1,024 | 报错 | 画一块带洞的颜色，圆洞收拢的过场就是这样做的 |

## 6. 容易出错的地方

- **`update`、`game.after` 或节点的监听里抛了错，整局游戏就停下。** 按钮、列表和 `src/kit` 的动画里抛错，和白鹭 5 一样只丢掉那一次，页面会知道。
- **往已经拆掉的东西上写值会报错。** `repeat` 要给 `owner`，`move` 动的是普通对象时也要给；监听用 `part.own` 绑在部件上；每个 `await` 之后先看 `root.isDisposed`。
- **游戏能运行的时候，才在 Wing 的窗口里打开它。** 舞台一报错，不管是文件写到一半，还是引擎早于 7.5.0，Wing 都会自动修复，可能把 `game.mjs` 换成它自带的一款小游戏。这个文件本来只有一行 `import './src/main.ts';`，从 Git 里恢复它。
- 每次换画面，`main.ts` 里的 `setup` 都会再运行一遍，那时旧画面的东西已经全没了。
- `game.sprite` 做出来的东西跟着画面结束，不跟着它所在的窗口结束。在窗口里写 `box.addChild(new Sprite())`，再往它的 `graphics` 里画：窗口关掉时，它和它身上的动作一起结束。
- 行会反复使用：在 `onShow` 里加监听，每次都会多加一个。应当在那里设按钮的 `onTap`，或者用列表自己的。上一次往行里放的东西要先拿掉。
- 在 `onShow` 里写进去的文字，过后才有新的大小。旁边的东西用 `centerX`、`centerY` 或横排来摆，或者写在 `part.onSize(draw)` 里，不要当场读 `part.area.width`。
- 直接写 `x`、`y`、`width`，部件在那个方向上就不再按规则摆。要改规则用 `part.place({ left: 40 })`。
- 用代码改 `value`、`isOn`、`selected`，不会触发任何回调。
- 相加混合要通过 `look` 给，不要写 `node.blendMode`；有效果的节点上不能用。
- 白鹭 5 先遮罩再滤镜，白鹭 7 正好相反：遮罩加在里面的节点上，效果加在外面的节点上。
- 给一组东西加着色器时，白鹭 5 先按两倍大小把它画一遍，所以在普通屏幕上略微发虚。白鹭 7 画出来是清楚的，不要去模仿那点模糊。
- **首屏只准备马上要画的图片。** 加载画面调用 `prepareEffects(game)`。随后 `prepareFirstPictures` 只为已经装好的首屏图片请求至多四个不同的纹理页。设备拒绝时停止请求，进场后按需上传。自己的着色器用 `await prepareShaders2D(game, [material])`。
- 效果的大小按舞台算。节点缩放过，就把它的 `scale` 传进去。
- `touchChildren = false` 要配 `hitArea`。`pointer.observe` 里抛的错会像没人接住的错误一样报在页面上，触摸照常。
- 在 `update` 里改的文字晚一帧才画出来。滚动的数字用 `ui.digits`。
- `main.ts` 里的 `pixelRatio: sharpness()`、`beforeRender: spareFrame` 和 `onError` 要留着。没有第一行，一个单位最多画两个像素，窗口比设计稿大时，字和图都会发虚；写死成 `'screen'`，手机一转屏游戏就会停住，因为引擎只在开始时定一次画布，白鹭 5 每次窗口变化都重新定。有第二行，一帧放不下时游戏照常走，只少画最大的那层效果。没有第三行，游戏出错停下时谁也不知道原因：玩家只看到“重新开始就能接着玩”。
- 同样的 `y`，`game.text` 比旧文字低一些，`ui.label` 和旧的一样。
- 旧的 (0, 0) 是窗口的角，新的是设计稿的角。`ui.screen()` 和窗口一样大。
- `wing.slot2d` 会让静止的图轻轻起伏。用 `picture` 或 `ui.picture`。
- 不要写 `blendSpace: 'linear'`：所有半透明的边缘都会变。
- 动画名写错只有警告，插槽名和骨头名写错会报错。
- 模块可以互相导入，但载入的时候不能互相等：环里的一个类继承另一个，第一个画面还没出来就会报错。

## 7. 怎样算完成

检查独立着色器对照页的 `requestedBackend` 和 `backend`。两种绘制方式都用过时，在每个采样时刻分别核对 `direct` 和 `offscreen`。有意保留的画面差异分别登记为 `shader <名称> direct` 和 `shader <名称> offscreen`。`SHADER_BACKEND_MISMATCH` 不能豁免。

- `design.md` 表里的每个文件都写好了，没写的在台账里说明了原因。
- `design/ledger.json` 里每个条目、条目里的每件事都有答案，`review` 说台账完整。
- 每条路的步骤脚本都跑过 `review`，结果是 `same` 或 `close`，换成更长或更宽的窗口（`--view 720x1560`）和手机的高清屏（`--view 390x844 --density 3`）也一样，而且凡是 `close` 的画面，你都亲眼看过图。宽和高都用双数：白鹭 5 的画布总是双数，窗口是单数时，光是这一点就会让边缘不同。
- 没有类型错误，没有失败的测试，控制台没有错误，没有缺文件。
- 图廊、`src/skins/all.ts` 和没有用到的槽位都删掉了。Wing 自己的工程检查没有错误：`curl -s -H "$JSON" -d '{}' $WING/projects/sample-game/health/check`。它关于上线的建议，原作有的才要做。测试在那里运行时，读不到 `assets/` 和 `design/`。

```json
{
  "units": {
    "src/panel/QuestPanel.ts#QuestPanel": {
      "at": "src/panel/QuestPanel.ts",
      "status": "done",
      "note": "",
      "does": {
        "29 motion": { "what": "Tween.get(coin).to({ x: 470 }, 420)", "at": "src/panel/QuestPanel.ts:44", "status": "done", "note": "" },
        "41 touch": { "what": "btnShare TOUCH_TAP", "at": "", "status": "dropped", "note": "The service behind it is gone." }
      }
    }
  }
}
```

每件事的编号是旧文件里的行号加种类。`at` 写新游戏里的文件，后面可以加行号，或写成 `12-30`，也可以加 `#` 和那一行里的几个字；逗号用来隔开几处，所以这几个字里不能有逗号。`status` 是 `done`、`changed` 或 `dropped`。后两种要在 `note` 里写清玩家会注意到什么，以及为什么。整个条目标成 `dropped`，里面的事就都算有了去处。

有意不同的地方写在三处：台账里标 `changed` 并写 `note`；`design.md` 的“有意和原作不同的地方”下面写一行；汇报时告诉提要求的人。如果 `review` 因此把某个画面、声音或数值判成 `different`，就在台账的 `differences` 里按报告中的名字写上原因，例如 `"differences": { "ranking": "按钮会自己收起来。" }`。这样它算作已说明，照样列在报告里。写之前先看图：同一个画面里别的错误会被这条原因盖住。例如原作的明显错误按本来的意思做对了，背后的服务已经关掉的功能，更清晰的图。不是有意造成的不同就是错误：找出原因，不要把它写成“有意为之”。
