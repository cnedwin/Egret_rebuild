# 怎样重写 Cocos Creator 的游戏

`egret-migrate rewrite` 建好工程以后，剩下的是把 Cocos Creator 3.8 游戏的行为用白鹭 7 重新写出来，放进这个 Wing 工程。`design.md` 说明这款游戏要写哪些、按什么顺序写，这一篇说明怎样写。例子来自一款小的示例游戏，里面的 `questPanelSkin`、`ic_dust`、`quest-open` 这类名字，换成你自己游戏里的。

三条规矩排在最前面。

1. **写真正的白鹭 7。** 不写模仿 `cc` 的兼容层：没有 `Node`，没有 `Component`，没有 `getComponent`，没有 `Vec3`。不放旧引擎的文件，不用 `any` 让编译器闭嘴。
2. **玩家看到的、听到的、感觉到的都不变。** 位置、文字、时间、声音、概率、手指按下去的反应，都和原作一样。有意改动的要写下来（第 7 节）。
3. **位置和名字不变。** `assets/scripts/ui/QuestPanel.ts` 变成 `src/scripts/ui/QuestPanel.ts`，`design.md` 里都写明了。类和方法用原来的名字。熟悉旧代码的人什么都找得到，新旧两份也能并排着看。

## 1. 工程里有什么

| 位置 | 内容 | 还要做什么 |
| --- | --- | --- |
| `design.md` | 转好了什么，要写的文件和顺序，没带来什么，要留意什么 | 先读它 |
| `design/original/` | 旧脚本，放在原来的位置上。`screens/` 是原作运行时的画面，每张配一份 `.txt`，写着看得见的每样东西 | 只供阅读，代码不要导入它 |
| `design/ledger.json` | 原作做的每一件事，按文件列出 | 写明每件事去了哪里 |
| `src/skins/` | 原作的每个场景、每个预制体，都是一个函数：各个节点的位置和样子，以及编辑器里填给脚本的值 | 和截图不一样的地方改过来 |
| `src/data/` | 动画剪辑（`clips/`）、数据表、文本、旧地址对应的名字，以及图片、九宫边、分组、字体的清单 | 不用动 |
| 与引擎无关的脚本、`src/sdk/` | 改成模块的旧代码，放在原来的位置上。插件由 `src/main.ts` 最先运行，次序和原作一样 | 第一行是 `// @ts-nocheck` 的文件要修，`design.md` 写着修哪里 |
| `src/app/` | 界面、每一帧要走的东西（`frame.ts`）、画面多清晰、声音、离开游戏、在 Wing 里编辑 | 不用动 |
| `src/kit/` | 照 Cocos 的规则做的帧、定时器、缓动、动画剪辑、图片、文字、触摸；滚动、遮罩、粒子、字体文件、代码合成的声音，这款游戏用到的才有。可以随意改 | 不用动 |
| `src/scenes/` | 加载画面，以及全部界面的图廊 | 加载画面换成原作那段时间的样子，图廊最后删掉 |
| `assets/`、`slots.json`、`tables.json` | 文件都是槽位，数据都是表。槽位的名字就是原来的资源名，有几个同名的就在前面加上文件夹：`shop-star`。一张图带透明边和不带透明边都用过时有两份，叫 `star` 和 `star-whole`；声音、字体和图同名时叫 `coin-sound`、`title-font`。每个槽位从哪里来，看 `design/assets.json` | 把 `design.md` 里点名的空槽位填上 |

## 2. 一步一步来

1. **先看。** 把 `design.md` 读完，把 `design/original/screens` 里的图都看一遍。原作本身就是它的网页版，`study` 把它抄在自己的 `original/web` 目录里，用任何一个本机网页服务器都能运行。用 `--old` 指定的网页版留在原处，运行 `review` 时要写同样的 `--old`。
先核对工程记录的引擎版本和 Wing 实际载入的版本。新工程指定引擎 7.7.0。Wing 1.9.0 自带引擎 7.6.0，请在 Wing 中选择 7.7.0 并核对生成的类型文件后再测试。Wing 1.8.0 和 1.8.1 自带的是 7.5.0。请使用 Wing 1.9.0 或更新版本。下面选引擎的那一步仍然要做，`types/` 是它写出来的。

2. **把工程目录交给 Git，让 Wing 先取回引擎 7.7.0，然后才在它的窗口里打开工程。** 下面的命令会取回引擎，并写出类型检查要用的 `types/`。第一屏是图廊：用方向键翻，每份界面都和它的截图比一比。
3. **写步骤脚本。** 步骤脚本像玩家一样玩游戏，同一份脚本既玩原作，也玩新游戏。它按画面上显示的内容找东西。游戏里能走的每条路都写一份：第一次进入、每个窗口、赢一局、输一局、切到别的应用再回来、带着旧存档回来。
4. **写公共层**，其余代码都靠它：文字、事件、存档、声音、切换场景、加载画面、`src/main.ts`。第 3 节有一份小的。
5. **按 `design.md` 的顺序写各个文件。** 同时打开三样东西：旧脚本、它在 `design/ledger.json` 里的条目、截图。从头到尾把旧脚本过一遍。编辑器里填给它的值，写在 `src/skins` 里那个场景或预制体的函数上面。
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

`what` 是显示出来的文字，或者 `{ text, has, picture, name, class, near, nth }`：`has` 是文字的一部分，`picture` 是槽位的名字，`name` 是节点的名字，`class` 是组件的名字（例如 `Button`），`near` 取离另一样东西最近的那个。新游戏里没有旧的组件，两边都要找的东西就不要用 `class`。研究原作时步骤按名字找过的东西，皮肤里已经写好了名字，整个预制体的盒子也一样。代码自己造出来的东西，名字由你写上：`ui.box({ in: root, name: 'bullet' })`。脚本可以导出 `query` 和 `storage`，给两边同样的网址参数和存档；`--language` 给两边同样的浏览器语言。一份脚本借用另一份的步骤时，要把它们一起转出：`export { query, storage } from './veteran.mjs'`，不然两边都从没有存档开始，画面当然一样。`review.txt` 开头写着每份脚本是怎样开始的。每次调用前面都写 `await`。

```js
// `player.name` is `old` or `new`. The new game says how it stands with `wing.state({ coins, … })`. In the original, the
// module `cc` is `window.__cocos`: from there a script on a node can be asked.
await player.state(
  'coins',
  player.name === 'new'
    ? () => window.__wingController.runtime.latestState.coins
    : () => window.__cocos.find('Canvas').getComponent('HomeScene').coins
);
```

**只有平台才给的东西**，例如玩家的名字和头像，断网运行时两边都没有，空的和空的当然一样。`review.txt` 会写出哪些服务器没有给东西。用 `addInitScript` 加 `reload`，或者用 `evaluate`，给两边同样的假数据，把这些画面再对照一遍。

**带随机数的规则**还要有测试：用固定的种子跑旧规则，把结果存成 `tests/` 里的一个文件，新规则要得出同样的结果。

**分给几个 Agent 做。** 先由一个写公共层，并写明别人能调用什么。然后按目录分，一个画面连同它的窗口和控件归一个，不要按层分。每个目录有一个 `index.ts`，按名字登记自己的画面和窗口，这样谁也不用等别人的代码。每个文件只归一个 Agent。公共层里缺什么，找写它的那个要。台账各填各的文件，最后由一个合起来。一台电脑上同一时间只开一个浏览器，否则时间会不准。

## 3. 一份能直接用的公共层

下面这些模块照抄就能运行，配的是场景 `home.scene` 和两个预制体 `QuestPanel`、`QuestRow`，只缺场景 `battle`。拿它们开头，同一样东西用旧游戏里的名字。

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
import { frame, secondsPassed } from './app/frame.ts';
import { dressPage } from './app/page.ts';
import { sharpness } from './app/sharpness.ts';
import { openSound } from './app/sound.ts';
import { engineIsReady, openUi } from './app/ui.ts';
import { GM } from './core/GM.ts';
import { SaveData } from './core/SaveData.ts';
import { spareFrame } from './kit/frames.ts';
import { registerLoading } from './scenes/loading.ts';
import { registerHome } from './scripts/HomeScene.ts';
import { STAGE } from './stage.ts';

// Keep the page setup and the message shown until the selected engine exposes createSkinUi.
dressPage();
await wingPlay({
  ...STAGE,
  pixelRatio: engineIsReady ? sharpness() : 1,
  beforeRender: spareFrame,
  onError: error => console.error(error),
  pauseButton: false,
  async setup(game, wing) {
    if (!engineIsReady) {
      game.text('Egret 7.5+ · createSkinUi …', { x: STAGE.width / 2, y: STAGE.height / 2, align: 'center', size: 32 });
      return;
    }
    // Every change of screen comes through here again; what is made once stays.
    if (GM.game === undefined) {
      Object.assign(GM, { game, wing, ui: openUi(game, wing) });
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
    frame.step(secondsPassed(seconds, game.timeScale));
    wing.state({ scene: wing.scenes.current, dust: SaveData.d.dust, outcome: 'playing' });
  }
});
```

```ts
// src/core/Res.ts
import { loadSounds } from '../app/sound.ts';
import { GROUPS } from '../data/pictures.ts';
import { GM } from './GM.ts';

const loaded = new Set<string>();

/** Loads what a scene or a prefab shows, once. Wing may open the game on any screen, so each one asks for its groups. */
export async function loadGroup(name: keyof typeof GROUPS, told?: (share: number) => void): Promise<void> {
  if (loaded.has(name)) return;
  const { pictures, fonts, sounds } = GROUPS[name];
  // A picture that cannot be had is told, and its place stays empty.
  await GM.ui.load(pictures, fonts, told).catch(error => console.error(error));
  await loadSounds(sounds);
  loaded.add(name);
}
/** `director.loadScene`: the old scene stays and goes on until all that the next one shows is there. */
export async function goTo(name: string): Promise<void> {
  // The group of the first scene is called `first`, and was loaded before anything was seen.
  if (name in GROUPS) await loadGroup(name as keyof typeof GROUPS);
  await GM.wing.scenes.goto(name);
}
```

游戏带字体文件时，每一组里还有 `faces`。这时 `loadGroup` 也要等 `src/kit/faces.ts` 的 `loadFaces(faces, one => GM.wing.asset(one))`，和加载画面一样：字只画一次，字体来晚了不会重画。有骨骼角色的游戏，每一组里还有 `actors`：同样先等 `src/app/actors.ts` 的 `await loadRigs(GM.game, GM.wing, actors)`。有 Tiled 地图的游戏还有 `maps`，要等 `src/app/maps.ts` 的 `await loadMaps(GM.ui, GM.wing, maps)`。没装好就去造要用它们的界面，会抛出错误。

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

一个场景，一个弹窗，弹窗里的一行，一条规则和它的测试。挂在节点上的脚本变成一个类，由它造出自己的界面；编辑器里连好的事件，在构造函数里接上：

```ts
// src/scripts/HomeScene.ts
import { whenAway } from '../app/away.ts';
import { frame, timers, tweens } from '../app/frame.ts';
import { playMusic } from '../app/sound.ts';
import { on } from '../core/events.ts';
import { GM } from '../core/GM.ts';
import { loadGroup } from '../core/Res.ts';
import { SaveData } from '../core/SaveData.ts';
import { tween } from '../kit/tween.ts';
import { homeSkin } from '../skins/scenes/home.ts';
import { QuestPanel } from './QuestPanel.ts';

/** The script on `Canvas` of `home.scene`. */
export class HomeScene {
  readonly view = GM.ui.view(homeSkin, { name: 'home' });
  private readonly timers = timers.of(this.view.root);
  private shown = 0;

  // `onLoad` and `onEnable`.
  constructor() {
    const { btnQuests, lblHint, root } = this.view;
    btnQuests.onTap = () => this.onQuests();
    root.own(on('dust', () => this.timers.once(this.blink, 0.2)));
    tween(lblHint).repeatForever(tween(lblHint).by(1.2, { centerY: -4 }).by(1.2, { centerY: 4 })).start(tweens);
    // It has `start` and `update`, so the frame has to know it. One with neither is not added.
    frame.add(this, root);
  }
  start(): void {
    this.shown = SaveData.d.dust;
    playMusic('bgm_home', 0.6);
  }
  update(seconds: number): void {
    // The number runs after what the player has.
    this.shown = Math.min(SaveData.d.dust, this.shown + seconds * 60);
    this.view.lblDust.text = Math.round(this.shown);
  }
  private readonly blink = (): void => {
    const { lblDust } = this.view;
    tween(lblDust).to(0.1, { scaleX: 1.3, scaleY: 1.3 }, { easing: 'quadOut' }).to(0.2, { scaleX: 1, scaleY: 1 }).start(tweens);
  };
  onQuests(): void {
    void QuestPanel.open();
  }
}

export function registerHome(): void {
  GM.wing.scenes.register('home', {
    pause: false,
    front: { customControls: true },
    async setup() {
      await loadGroup('first');
      new HomeScene();
      whenAway(GM.wing.scenes.scope, () => SaveData.flush());
    }
  });
}
```

```ts
// src/scripts/QuestPanel.ts
import { frame } from '../app/frame.ts';
import { on } from '../core/events.ts';
import { GM } from '../core/GM.ts';
import { questState } from '../core/questRules.ts';
import { loadGroup } from '../core/Res.ts';
import { SaveData } from '../core/SaveData.ts';
import { questPanelSkin } from '../skins/QuestPanel.ts';
import { QuestRow } from './QuestRow.ts';

export const QUESTS = [
  { id: 'walk', need: 3, reward: 50 },
  { id: 'cook', need: 1, reward: 20 }
];

/** The script on the prefab `QuestPanel`. */
export class QuestPanel {
  readonly view = GM.ui.view(questPanelSkin, { name: 'QuestPanel' });

  /** `resources.load('prefab/QuestPanel', Prefab, …)`, `instantiate` and `addChild`: a new view lies over all others. */
  static async open(): Promise<QuestPanel> {
    await loadGroup('QuestPanel');
    return new QuestPanel();
  }
  constructor() {
    this.view.btnClose.onTap = () => this.onClose();
    this.view.root.own(on('quest', () => this.fill()));
    this.fill();
  }
  private fill(): void {
    const { quest, got } = SaveData.d;
    this.view.content.clear();
    for (const one of QUESTS) new QuestRow(this.view.content, one, questState(one.need, quest[one.id] ?? 0, got[one.id]));
  }
  onClose(): void {
    // `node.destroy()`: it is gone from sight at once, and ends when the frame is over.
    frame.discard(this.view.root);
  }
}
```

```ts
// src/scripts/QuestRow.ts
import type { SkinBox } from '@egret/2d';
import { frame } from '../app/frame.ts';
import { playSound } from '../app/sound.ts';
import { emit } from '../core/events.ts';
import { GM } from '../core/GM.ts';
import type { QuestState } from '../core/questRules.ts';
import { SaveData } from '../core/SaveData.ts';
import { QUEST_ROW, questRowSkin } from '../skins/QuestRow.ts';

/** The script on the prefab `QuestRow`: `instantiate(this.pbRow)` is `new QuestRow(content, …)`. */
export class QuestRow {
  readonly view;
  private readonly quest: { readonly id: string; readonly reward: number };

  constructor(parent: SkinBox, quest: { readonly id: string; readonly reward: number }, state: QuestState) {
    this.quest = quest;
    this.view = GM.ui.view(questRowSkin, { in: parent });
    const { btnGet, lblText, spState } = this.view;
    lblText.text = GM.wing.text(`quest_${quest.id}`);
    // `sfDone` and `sfReady` are pictures that the editor had filled in for this script.
    spState.picture = state === 'done' ? QUEST_ROW.sfDone : QUEST_ROW.sfReady;
    btnGet.visible = state === 'ready';
    btnGet.onTap = () => this.onGet();
  }
  onGet(): void {
    const { id, reward } = this.quest;
    SaveData.d.got[id] = true;
    SaveData.d.dust += reward;
    SaveData.flush();
    playSound('sfx_coin', 0.8);
    emit('dust', reward);
    emit('quest', id);
  }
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

在 `src/scenes/loading.ts` 把 `NEXT` 改成第一个场景的名字，并更新 `src/data/pictures.ts` 的 `FIRST_PICTURES`。用下面的代码替换原来的异步加载段，沿用文件已有的 `part`。等图片和着色器就绪后再预热纹理。用到遮罩的游戏，原来的列表里还有 `src/kit/mask.ts` 的 `prepareMasks(game)`，要留着，不然圆形的图刚出现时会是方的。

```ts
part = 0;
void Promise.all([loadGroup('first', share => (part = share * 0.9)), prepareEffects(game), preparePictures(game)])
  .then(() => prepareFirstPictures(game, ui, FIRST_PICTURES))
  .then(() => (part = 1));
```

### Wing 对工程的要求

| 规则 | 代码 |
| --- | --- |
| 每个文件都是槽位，按名字取。直接写路径，有的导出里会找不到。新加的文件要在 `slots.json` 里登记，并在 `wing.game.json` 里写同样的一项 | `wing.asset('ic_dust')` |
| 数字和文字放在表里，创作者在那里改。文字里的 `{0}` 会被填上 | `readConfig(wing).quests`、`wing.text('quest_got', { 0: 50 })` |
| 原来写在代码里的文字 | `tables.json` 里 `strings` 的行：`{ "strings": [{ "id": "quest_got", "en": "{0} got", "zh": "获得 {0}" }] }` |
| 原来写在代码里的数字 | `wing.tune('rate')`，`tuning.json` 里写 `{ "schemaVersion": 1, "parameters": [{ "key": "rate", "label": "隔多少毫秒转一下", "value": 35, "min": 10, "max": 100, "step": 1 }] }` |
| 画面不带 Wing 的暂停菜单，第一个画面用自己的设置 | `wing.scenes.register('map', { pause: false, front: { customControls: true }, setup() {} })` |
| 要显示进度的画面，`setup` 立刻返回，进度在 `update` 里走：它等着的时候什么都不动 | `wing.scenes.register('loading', { pause: false, setup() {}, update(seconds) {} })` |
| `goto` 不能带东西过去，还会清空舞台。下一个画面要知道的事放在模块里 | `void wing.scenes.goto('map')` |
| 随画面一起结束的东西，交给它的 scope | `wing.scenes.scope.use({ dispose: stop })` |
| 存档有版本号，旧版本一级一级升上来 | `wing.progress.configure({ version: 2, migrations: { 1: old => old } })` |
| 音量和语言归 Wing 管，窗口是你自己画的也一样。语言变了，自己把文字重写一遍 | `wing.settings.set({ language: 'en' })`、`wing.settings.onChange(draw, { signal: wing.scenes.scope.signal })` |
| 音乐跨画面接着放。音效跟着它那一组提前读，没有提前读的，读到了才响。音乐不止一首时，槽位名不要以 `-bgm` 结尾 | `playMusic('bgm_home', 0.6)`、`playSound('sfx_coin')`、`await loadSounds(GROUPS.first.sounds)` |
| 原作自己监听返回键或 Esc 时才写：按下时关掉打开着的东西。原作没有监听就什么都不写，按了也没有反应，和原来一样 | `wing.pause.back(() => popups.back())` |
| 离开游戏由一个函数告诉你，网页和小游戏都一样 | `whenAway(wing.scenes.scope, done, draw)` |
| Wing 和测试靠它知道游戏进行到哪里 | `wing.state({ scene: 'battle', wave: 3, outcome: 'playing' })` |
| 有名字的界面能在 Wing 的编辑器里改。界面和部件的名字不要改，修改就是按名字记在 `layout.json` 里的 | `ui.view(homeSkin, { name: 'Home' })` |
| 代码只导入代码，写全扩展名。`import` 一个 `.json` 会让打包失败 | `import type { Quest } from './data/config.ts'` |

## 4. 旧写法换成新写法

`game`、`wing`、`ui` 就是 `GM` 里的那几个；`frame`、`timers`、`clips`、`tweens` 从 `src/app/frame.ts` 来。`part` 是皮肤交回来的或者 `ui` 造出来的任何一样东西，`box` 是能装别的东西的部件，`root` 是一份界面最外面的盒子。

### 位置、角度、大小

Cocos Creator 的位置从父节点的中心算起，`y` 向上，角度逆时针。这里 `y` 向下，角度顺时针。

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `node.setPosition(40, 60)`、`node.position` | `part.place({ centerX: 40, centerY: -60 })`、`part.centerX`、`part.centerY`：离外面那个盒子的中心多远。两个都要写。可以读、可以写、可以做缓动 |
| 自己或父节点的锚点不在中心 | `x`、`y` 是部件上的一点离盒子左上角多远。那一点，盒子写成 `anchor: [0, 20]`，从它自己的左上角量起，单位和舞台一样；图和文字写成 `pivot: [0, 0.5]`，占宽和高的几分之几。需要这样写的地方，皮肤里已经这样写了，照着接下去。放在名字以 `Spot` 结尾的盒子里的，从再外面那个盒子的锚点算起，多半就是它的中心：(40, 60) 写成 `x: 40, y: -60` |
| `getWorldPosition()`、`convertToWorldSpaceAR(p)`、`convertToNodeSpaceAR(p)` | `part.localToGlobal(x, y)`、`box.globalToLocal(x, y)`，都从左上角算。要像以前那样从中心算，就是 `x - box.area.width / 2` 和 `box.area.height / 2 - y` |
| `setScale(1.2, 1.2, 1)`、`node.scale` | `part.scaleX`、`part.scaleY`，或 `part.place({ scale: 1.2 })`。用 `centerX`、`centerY` 摆的绕中心长大，和以前一样。排在 `layout` 里的，和用 `left`、`top` 摆的，从左上角长大，排着的还会把旁边的推开：给它套一个写明同样大小的盒子，里面那个写 `centerX: 0, centerY: 0`，再放大里面那个。转动也一样 |
| `angle = 30`、`eulerAngles`、`setRotationFromEuler(0, 0, 30)` | `part.rotation = -30` |
| `UIOpacity.opacity = 128` | `part.alpha = 128 / 255`。图或字的颜色自己也半透明时，皮肤里是两层：`cover` 是代表节点的盒子，不透明度写在它上面；里面的 `coverSprite` 带着颜色的 `alpha`。脚本拿的就是那个文字时，两层叫 `wordsBox` 和 `words` |
| `UITransform.setContentSize(200, 80)`、`contentSize`、`width` | `part.place({ width: 200, height: 80 })`、`part.area.width`：和原作一样，是缩放之前的大小 |
| `UITransform.setAnchorPoint(0, 0.5)` | 图和文字要连位置一起写，原来在 (40, 60) 的：`one.set({ pivot: [0, 0.5], centerX: undefined, centerY: undefined, x: box.area.width / 2 + 40, y: box.area.height / 2 - 60 })`。`pivot` 是站在 `x`、`y` 上的那一点，从它自己的左上角量起，写成占宽和高的几分之几，所以第二个数是 1 减去原来的；还用 `centerX`、`centerY` 摆着时它不起作用。盒子用 `part.place`，把 `pivot` 换成 `anchor: [0, 20]`，那一点用舞台的单位 |
| `UISkew` 填 (10, 5) | `part.place({ skew: [10, -5] })`；没勾 `rotational` 时再加上 `scale: [1 / Math.cos(y), 1 / Math.cos(x)]`，两个角度换成弧度。节点自己有缩放的，乘进去 |
| `Widget`、`isAlignLeft`、`left`、`horizontalCenter`、`updateAlignment()` | `part.place({ centerX: undefined, left: 16 })`、`centerX: 0`、`left: '10%'`。写了就一直算数，不用再调用什么。两样都有时算数的是 `centerX`，所以改成贴边要先放开它；上下方向是 `centerY` |

### 节点、脚本、场景、预制体

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `@ccclass class Shop extends Component` | 一个自己造出界面的类，写法见第 3 节。只放规则或数据的，写成模块 |
| `@property(Label) lbGold`、`getChildByName('gold')`、`find('Canvas/ui/gold')` | 皮肤交回来的同名部件：`this.view.lbGold`。它没有交出来的，在函数最后的返回值里加上名字。脚本里叫 `root` 的，那里叫 `root2` |
| `@property(SpriteFrame) sfAd`、`@property(Prefab)`、数字 | `SHOP.sfAd`：皮肤函数上面的常量，写着编辑器里填的值。以它为准，不看旧脚本里写的初始值 |
| `node.addComponent(Sprite)` 之类，用代码造节点 | `picture(ui, { in: box, … })`、`label(ui, { in: box, … })`、`ui.box({ in: box, width: 200, height: 80, centerX: 0, centerY: 0 })`。要写大小：Cocos 里新建的节点是 100×100 |
| `onLoad` | 构造函数。节点一开始是藏着的，要等第一次显示才运行：那时再造它，或者那时再做原来 `onLoad` 里的事 |
| `onEnable`、`onDisable` | 自己或外面的节点每次显示、隐藏时运行。写成两个普通方法，在改 `visible` 的地方调用 |
| `start()`、`update(dt)`、`lateUpdate(dt)` | 方法名不变，在构造函数里写 `frame.add(this, this.view.root)`。按 Cocos 的次序调用，界面藏着时不调用 |
| `@executionOrder(-1)` | `readonly order = -1;` |
| `onDestroy`、`EventTarget.off` | `root.own(() => save())`；`on(…)` 交回来的函数也这样收尾：`root.own(on('dust', draw))` |
| `getComponent(Balance).show(true)` | 把 `new Balance()` 的结果留着，直接调用：`this.balance.show(true)` |
| `instantiate(this.pbItem)`、`parent.addChild(node)` | `new ShopItem(box)` |
| `NodePool`、自己写的对象池 | 大多用不着：新造一个，旧的 `frame.discard(root)`。一秒要造几十个的，把藏起来的留在一个数组里；再拿出来时，值还是放回去时的样子，和以前一样 |
| `node.active = false`、`true` | `part.visible = false`。它的 `update`、定时器、剪辑和缓动都停住，和以前一样。盒子有 `layout` 时它仍占位置，除非同时写了 `collapse: true` |
| `node.destroy()`、`destroyAllChildren()` | `frame.discard(part)`，这一帧走完才真的拆掉，和以前一样；`box.clear()`。工具包里显示图片或文字的部件，画出来的东西也装在它自己里面，`clear` 会一起拿掉，之后再换它的图、文字或颜色就报错。会来来去去的东西，先在里面放一个 `ui.box` 装着，只清空那一个 |
| `removeFromParent()`、`setParent(other)` | `box.removeChild(part)`，以后还能放回去；`other.addChild(part)` |
| `setSiblingIndex(0)`、`getSiblingIndex()`、`children` | `box.setChildIndex(part, 0)`、`box.getChildIndex(part)`。显示图片或文字的部件里，最前面是它自己画的东西，个数不固定：`rich` 有好几个，图没读到时一个也没有。要排次序的东西先放进一个 `ui.box`，编号就和以前一样。最上面是 `box.numChildren - 1`，原作的 `setSiblingIndex(-1)` 和太大的数也写成它，不然会报错。游戏要数的东西，自己留一个数组 |
| `isValid(node)`、`node.isValid` | `!part.isDisposed`。每个 `await` 之后都要看 |
| `EventTarget`、`clientEvent.dispatchEvent`、`node.emit` | 第 3 节的 `on('dust', draw)`、`emit('dust', 5)` |
| `director.loadScene('fight', done)` | `void goTo('fight')`。`done` 里做的事，写进那个画面的 `setup` |
| `director.addPersistRootNode(node)` | 舞台上的东西不会跟到下一个画面。它的数值放在模块里，看得见的部分由每个画面重新造 |
| `director.pause()`、`resume()` | 这段时间在 `main.ts` 里不调用 `frame.step` |
| `director.getScheduler().setTimeScale(2)` | 只有定时器跟着它变快：在 `src/app/frame.ts` 里写 `new Frame([{ step: seconds => timers.step(seconds * speed) }, clips, tweens])` |
| `game.frameRate = 30` | `game.frameRate = 30`：一切都按时间走，不按帧数走 |
| 静态类、`X.instance` | 导出一个对象的模块 |

### 资源、文字、存档、外面的世界

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `resources.load('ui/coin/spriteFrame', SpriteFrame, done)` | `await ui.load('coin')`，再写 `one.picture = 'coin'`。没有先读就写的，读到了马上出现 |
| 拼出来的地址：`` resources.load(`item/${id}/spriteFrame`) `` | `src/data/addresses.ts` 的 `` ADDRESSES[`item/${id}`] `` 就是槽位名。去掉 `/spriteFrame`、`/texture`；别的分包里的，前面加上分包的名字 |
| `resources.load('prefab/shop', Prefab)` | `await loadGroup('shop')`，再 `new Shop()`。每个按地址读的预制体，用到的东西各有一组 |
| `resources.loadDir`、`assetManager.loadBundle`、`director.preloadScene` | `await loadGroup('fight')`、`await ui.load(names)`。读过的一直留到游戏结束，`release`、`addRef`、`decRef` 都不用写 |
| `JsonAsset`、`TextAsset` | `src/data/config.ts` 的 `readConfig(wing).level`；`src/data/texts.ts` 的 `TEXTS.level`，`.csv` 也在里面 |
| `assetManager.loadRemote(url)`、别处的图片 | `await game.browser.loadTexture(url)`，再 `one.picture = art` |
| `sys.localStorage` | 第 3 节的 `SaveData`；单个的值用 `wing.save.set('best', 12)` |
| `XMLHttpRequest`、`fetch`、`WebSocket` | `fetch` 和 `WebSocket`。安装包要在 `release.json` 里写 `"servers": ["https://…", "wss://…"]`，小游戏要在平台后台登记域名 |
| `sys.platform`、`sys.isNative`、`sys.language` | `'wx' in window`、`/Android/.test(navigator.userAgent)`、`navigator.language` |
| `sys.openURL(url)` | `window.open(url)` |
| `wx.*`、`tt.*`、`native.reflection` | 原来放它们的模块，调用不变：`globalThis.wx`。外面的 App 要提供什么，`design.md` 里点了名 |
| `game.on(Game.EVENT_HIDE, f)`、`EVENT_SHOW` | `whenAway(wing.scenes.scope, hide, show)` |
| `view.getVisibleSize()`、`screen.windowSize`、`view.on('canvas-resize')` | 没写 `in` 的界面的 `root.area.width`，`root.onSize(draw)`；窗口里看得见舞台的哪一块，问 `game.screen` |
| `sys.getSafeAreaRect()`、`SafeArea` | `ui.screen({ area: 'safe' })` |
| 多种语言的文字：`i18n.t('id')`、`l10n`、`LocalizedLabel`、`LocalizedSprite` | `wing.text('id')`，文字写在 `tables.json` 里；`picture = wing.settings.values.language === 'zh' ? 'title_zh' : 'title_en'` |
| `random()`、`randomRangeInt(0, 5)` | `Math.random()`、`Math.floor(Math.random() * 5)`：调用的次数和先后都要和以前一样，否则两边抽到的不同 |
| `Vec2`、`Vec3`、`Color`、`math.clamp` | 两个数、`Math.hypot(x, y)`、`0xff8a5c`、`Math.min(1, Math.max(0, t))` |

### 界面

场景和预制体已经转好。这里说的是怎样用它们的部件，以及怎样再造新的。`ui` 的全部写法见[皮肤界面](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/skin-ui.md)，类型声明在 `types/egret/egret2d.ambient.d.ts`。`picture` 从 `src/kit/picture.ts` 来，`label` 和 `rich` 从 `src/kit/label.ts` 来。它们直接收 Cocos 的数值；凡是没有人分得出差别的，画法和 `ui.picture`、`ui.label` 一样。

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `Sprite`、`spriteFrame = sf`、`color` | `picture(ui, { in: box, picture: 'coin', centerX: 0, centerY: 0 })`、`one.picture = 'gem'`、`one.tint = 0xff8a5c`。没写 `width`、`height` 时和图一样大，写了就是 `SizeMode.CUSTOM`。它里面还能放别的部件。新图没到之前，一直显示原来那张；要和新图一起变的，写在同一次里：`one.set({ picture: 'gem', tint: 0xffffff })` |
| `Type.SLICED`、`insetLeft` | `slice: [左, 上, 右, 下]`。编辑器里设过的边在 `SLICES` 里，自动生效；要把这样的图整张拉伸，写 `slice: [0, 0, 0, 0]` |
| `Type.TILED`；`Type.FILLED`、`fillRange` | `fill: 'repeat'`；`fill: 'across'`、`'up'`、`'around'`，配 `fillStart`、`fillRange`、`fillCenter`，数值照旧：`one.fillRange = 0.4` |
| `grayscale = true` | `one.gray = true` |
| `Filter Mode: Point`、`setFilters(NEAREST, …)` | 不用做什么：这样的图都列在 `src/data/pictures.ts` 的 `HARD` 里，放大缩小都是硬边。只有脚本才设成这样的图，显示之前写 `keepHard(['pixels'])` |
| 图的软边要和原作一模一样 | 写 `exact: true`。图不是一个点对一个点显示时，Cocos 会在软边里混进一点黑，`picture` 不会。这样画，显卡的活要多几倍，只用在看得出差别的地方 |
| `trim = false` | 名叫 `coin-whole` 的那张图，带着透明的边 |
| `Label.string`、`fontSize`、`lineHeight`、`color`、`isBold` | `label(ui, { in: box, text: 'Go', size: 24, lineHeight: 30, color: 0x5a4632, bold: true })`、`one.text = 'Stop'`。不写 `size` 和 `lineHeight` 时都是 40，和以前一样 |
| `Overflow.CLAMP`、`SHRINK`、`RESIZE_HEIGHT`、`enableWrapText` | `overflow: 'clamp'` 和 `'shrink'` 要同时写 `width` 和 `height`，`'grow'` 只写 `width`，也可以是 `'100%'`；`wrap: false` |
| `LabelOutline`、`enableOutline`；`LabelShadow` | `stroke: 2, strokeColor: 0x204060`；`shadow: { color: 0, alpha: 0.5, x: 2, y: 2, blur: 2 }`，`y` 向下 |
| 用位图字体或 `.labelatlas` 的文字 | `ui.digits({ in: box, font: 'score_num', text: 12 })`、`one.text = 13`。皮肤里它的 `scale` 是字号的那一份：要放大缩小，就缩放外面的盒子，或者把那一份乘进去 |
| 用字体文件的文字，`label.font` | `fontFamily: 'title'`，写槽位名，先用 `loadFaces` 装好 |
| `RichText`、`<on click="buy" param="3">` | `rich(ui, { in: box, text: '<color=#ff0000>Hot</color>', size: 24, width: 300 })`，标记和原作一样；点了链接会叫 `onLink: link => {}`，收到的是 `'buy 3'`。文字里插的图写槽位名：改了名的，`design.md` 里列着 |
| `Button`、`clickEvents`、`Button.EventType.CLICK`、`interactable` | `button.onTap = () => this.onBuy()`、`button.enabled = false`。每个按钮叫哪个方法，写在皮肤函数的上面 |
| 代码里的 `node.addComponent(Button)`、`Transition.SCALE`、`zoomScale` | `ui.button({ in: box, width: 120, height: 48, skin: face('btn_go') })`，没有图就写 `face()`；原来放在节点里的东西，造的时候写 `in: button`。再写 `press(frame, button, { scale: 1.2 })`；另外两种过渡写 `{ colors: {} }` 或 `{ pictures: { down: 'btn_go_down' } }`。`face` 和 `press` 从 `src/kit/touch.ts` 来。按钮和开关的皮肤要是两样都没用，皮肤函数里先写 `meetTouches(root)` |
| `Layout`、`spacingX`、`paddingLeft`、`ResizeMode` | `ui.box({ in: box, layout: 'row', gap: 8, padding: [0, 12, 0, 12], align: 'center' })`：`'row'`、`'column'` 或 `'grid'`。没写大小时，装了多少就有多大。放进去的东西当时就排好。这里的排版看得见里面的东西缩放和转动，Cocos 的看不见，所以皮肤给其中一些套了盒子，名字以 `Cell` 结尾：显示和藏起要对那个盒子做，`part.parent!.visible = false`；自己写代码缩放、转动排着的东西，也给它套一个 |
| `BlockInputEvents` | `solid: true` |
| `ProgressBar.progress = 0.4`、`Slider.progress` | 皮肤交回来的：`view.bar(0.4)` 或 `slider.value` |
| `Toggle`、`ToggleContainer` | `toggle.isOn = true`、`toggle.onChange = isOn => {}`。用代码改不会触发它，而原作的 `isChecked = true` 会 |
| `EditBox`、`text-changed`、`editing-did-ended` | `input.text = 'Mango'`、`input.onInput = value => {}`、`input.onBlur = value => {}` |
| `ScrollView`、`content`、`scrollToTop(0.3)`、`getScrollOffset()`、`scrolling` | 皮肤里已经有：`src/kit/scroll.ts` 的 `scroll(ui, frame, { in: box, horizontal: false, … })`，各行放进它的 `.content`。`list.scrollTo({ y: 0 }, 0.3)`，滚到底写 `list.scrollTo({ y: list.maxY }, 0.3)`；还有 `list.scrollY`、`list.onScroll`、`list.onEnd`。内容从左上角开始，位置也从那里算起。它自己还在滚的时候，写进去的 `scrollY` 会被盖掉，先 `list.stop()` |
| `PageView`、`scrollToPage(1)`、`page-turning`、`PageViewIndicator` | 同一个文件里的 `pages(ui, frame, { in: box, … })`：`album.turnTo(1)`、`album.page`、`album.onTurn = page => {}`。各页放进 `album.content` 里一个 `layout: 'row'` 的盒子，不然都叠在一起。每页宽度不一样时，皮肤里写着 `free: true`，那个盒子写着 `padding: [0, right, 0, left]`，原作自己会加：`left` 是 `album` 的宽减去第一页的宽再取一半，`right` 同样按最后一页算。圆点是几张图，由代码点亮 |
| `Mask`、`segments`、`inverted` | 矩形用 `ui.box({ in: box, clip: true })`；别的用 `src/kit/mask.ts` 的 `mask(box, { round: 64 })`、`mask(box, { picture: 'star' })` 或 `mask(box, { inverted: true })`，盒子要有大小。它交回的函数用来取下遮罩，对应 `mask.enabled = false`。慢慢张开的圆，就是圆遮罩配一个变大的盒子 |
| 脚本里写的 `mask.alphaThreshold = 0.2` | `mask(box, { picture: 'star', threshold: 0.2 })`。编辑器里存的那个数在原作里不起作用，皮肤里没有写。脚本写的数和存的那个一样时（没改过就是 0.1），那一句也不起作用，仍按 0.5 算：这时不写 `threshold` |
| `GRAPHICS_STENCIL` 类型的 `Mask` | `const shape = box.addChild(new Shape())`（`@egret/2d` 的），用它的 `graphics` 画好，再写 `box.mask = shape`；`Pen` 画的不能当遮罩。里面有要点的东西时再写 `mask(box)`：手指出了盒子就点不到，但看得见的也会在盒子的边上剪掉，所以盒子要装得下整个图形，没有大小的盒子什么都看不见。要在那个形状上挖洞，先用 `src/kit/effects.ts` 的 `painted` 把它画成和盒子一样大的图 `art`，再写 `mask(box, { picture: art, inverted: true })`，盒子也要装得下整个洞 |

### 绘图、材质、粒子，以及工具包里没有的

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `Graphics`：`roundRect`、`fill`、`stroke`、`moveTo`、`bezierCurveTo`、`arc`、`clear` | `src/kit/picture.ts` 的 `const pen = new Pen(ui, box)`，再写 `pen.roundRect(0, 0, 200, 80, 12).fill(0xfff4dc).stroke(2, 0x5a4632)`。从盒子的左上角算起，`y` 向下：`rect(-w / 2, -h / 2, w, h)` 就是 `rect(0, 0, w, h)`。颜色写在 `fill` 和 `stroke` 里，下一个图形自动开始新的路径。重画之前先 `pen.clear()` |
| `Sprite.srcBlendFactor`、相加的光 | `blend: 'add'`，还有 `'multiply'`、`'screen'` |
| `Label` 的 `srcBlendFactor` 是 `ONE`：整个字框都会发亮 | 在字上写 `lit: true` |
| `ParticleSystem2D`、`resetSystem()`、`stopSystem()` | 皮肤里已经有：`src/kit/particles.ts` 的 `particles(ui, frame, { … })`，名字、数值和正负号都照编辑器里的：`y` 向上，角度逆时针。`.plist` 里写的数，用同一个文件里的 `...fromPlist(TEXTS.smoke!)` 取，图另外给：这些文件的内容都在 `src/data/texts.ts`。`positionType` 是 0 的，盒子移走以后粒子留在原地；用移动的盒子代替摄像机时，把那个盒子写成 `world` |
| 平面界面里的 3D `ParticleSystem` | 皮肤留了一个空盒子。`createParticleEmitter({ texture: art, maxParticles: 60, rate: 30, lifetime: [0.4, 0.8], speed: [40, 90] })`、`box.addChild(sparks.display)`、`sparks.update(seconds)` |
| `MotionStreak` | `createTrail2D` |
| 自己写的材质、`.effect`、`setProperty('time', t)` | 着色器：`createShaderMaterial2D` 做的材质随图片画出来，`createShaderFilter2D` 做的滤镜作用在一组东西上。引擎指南的卡片 `custom-shaders` 里有十三个现成的。片元函数一行一行搬过来，不要拿序列帧代替 |
| 模糊、光晕、整组变灰 | `src/kit/effects.ts` 的 `setEffect(box, { blur: 4 })`、`setEffect(box, { halo: { color: 0xff9a3c, blur: 18 } })`、`setEffect(box, { matrix: GRAY })`；`setEffect(box)` 去掉它 |
| 在地图上移动的 `Camera`、第二个 `Camera` | 一个反方向移动的盒子。场景的皮肤里，每个画布是一个和舞台一样大的盒子，按各自摄像机的 `priority` 叠放。一开始没有摄像机看得见的先藏着：原作打开那台摄像机的地方，由代码让它显示 |
| `RenderTexture`、小地图、刮刮卡 | `const map = await game.browser.createWritableTexture(256, 256)`，显示时把 `map as unknown as Art` 当图片用（`Art` 是 `src/kit/picture.ts` 里的类型），变了的地方用 `map.value.write({ x, y, width: 16, height: 16 }, pixels)` 改 |
| `Collider2D`、`BEGIN_CONTACT`，只关心有没有碰到 | 在 `lateUpdate` 里比圆或矩形，`order` 写得比别的都大：原作在所有 `lateUpdate` 之后才比。`BEGIN_CONTACT` 只在刚碰上时来一次，所以要记住哪些已经碰着。两组东西要互相在对方的 `mask` 里有自己的 `layer` 才算碰到：`src/data/physics.ts` 的 `GROUPS_2D`。用 Box2D 的工程里，两个都是 `Static` 或两个都是 `Animated` 的碰不到，自己的刚体没勾 `enabledContactListener` 的听不到，看皮肤上面的常量。一帧里碰到好几个时，原作没有固定的先后：先后要紧的就自己定一个，写进台账 |
| 会下落、会弹、会被推开的 `RigidBody2D` | `createPhysicsWorld({ gravity: GRAVITY })` 和 `world.addBody({ ...GROUPS_2D.enemy, … })`，两样都在 `src/data/physics.ts` 里：圆、矩形、没有凹角的多边形、感应区，距离和绳子两种关节。脚本给的速度以米计时，Cocos 的 32 个单位是一米。这里的刚体不会自己转：要翻倒的箱子做不到，在台账里写明 |
| `WebView` | 白鹭 7 没有。只在浏览器里玩的游戏，在画布上叠一个 `iframe`；别的地方去掉它，在台账里写明 |
| `VideoPlayer` | `const film = game.scope.use(createBrowserVideo({ assets: game.engine.assets, src: wing.asset('intro')! }))`、`box.addChild(film.display)`、`void film.play()`，在 `update` 里写 `void film.update()`。小游戏和安装包里没有视频 |

### 骨骼角色

`dragonBones.ArmatureDisplay` 的角色连同动画都带来了，每个能放哪些动画，写在 `src/data/actors.ts` 的 `ACTORS` 里。皮肤里是这样一句：`const hero = armature(ui, cast, { in: box, rig: rigOf('actor-hero'), clip: 'idle' })`，`armature` 从 `src/kit/armature.ts` 来。它是一个和原来节点一样大的盒子，里面的角色是 `hero.actor`。所有角色都在每个 `update` 之后、定时器之前往前走，藏起来就停住，和原作一样。

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `playAnimation('walk', 0)`、`playAnimation('hurt', 1)`、`playAnimation('walk')` | `hero.actor.play('walk', { times: 0 })`、`hero.actor.play('hurt', { times: 1 })`、`hero.actor.play('walk')`：最后一种照骨架里写的次数放。写 `{ times: 1, then: 'walk' }`，放完自己接着放另一段 |
| `animationName = 'walk'` | 不用写：原作里单写这一句也不会放动画 |
| `timeScale = 2` | `hero.actor.speed = 2`，所有角色一起就写 `cast.speed = 2` |
| `on(dragonBones.EventObject.COMPLETE, f, this)`、`LOOP_COMPLETE`、`FRAME_EVENT` | `hero.actor.onEnd(clip => {})`、`hero.actor.onLoop(clip => {})`、`hero.actor.onEvent(({ name }) => {})`。它们交回的函数用来停止 |
| `sockets`：跟着骨头走的节点 | `hero.socket('hand')`，一个跟着那根骨头走的盒子。原来挂在上面的东西，皮肤已经放进去了 |
| `armature().animation.fadeIn('walk', 0.2)`、`gotoAndStopByProgress('hurt', 0.5)` | `hero.actor.play('walk', { fade: 0.2 })`、`hero.actor.hold('hurt', 0.5)` |
| `armature().getSlot('hat').displayIndex = 1`、`= -1` | `hero.actor.show('hat', 1, { lasts: false })`、`hero.actor.show('hat', null, { lasts: false })`：直到有动画把这个插槽换成另一张图 |
| `armature().getBone('head').offset.rotation = r`、`invalidUpdate()` | `hero.actor.nudge('head', { rotation: (-r * 180) / Math.PI })`。原作用弧度，逆时针为正，`y` 向上。`hero.actor.bone('head')` 说出骨头现在在哪里 |
| `color` | `hero.actor.paint(0xff8080)` |
| `armatureName = 'boss'`、`dragonAsset = asset` | 在原处换一个 `armature(ui, cast, { … })`，写 `rigOf('actor-boss')`，之前先用 `loadRigs` 装好 |
| `sp.Skeleton` | 没有带来，`design.md` 里点了文件名。Spine 要用它的 4.3 版重新导出，或者用 Wing 的骨骼重做 |

### Tiled 地图

`TiledMap` 的地图连同图片都带来了。皮肤里是这样一句：`const yard = tilemap(ui, frame, { in: root, centerX: 0, centerY: 0, map: mapOf('yard') })`，`tilemap` 从 `src/kit/tilemap.ts` 来。它是一个和地图一样大的盒子，里面每个图层又是一个盒子。`src/app/maps.ts` 的 `mapOf` 给出先前用 `loadMaps(ui, wing, ['yard'])` 装好的地图。地图是 Tiled 的 JSON 格式文件，用 Tiled 打开就能改。位置都从左上角算起，向下为正；第几列、第几行和原作一样数。

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `map.getLayer('ground')`、`map.getObjectGroup('spawns')` | `yard.layer('ground')`、`yard.layer('spawns')`。地图里没有这个名字的图层时会报错 |
| `layer.node.active = true`、`layer.color = c`、`layer.node.setPosition(x, y)` | `layer.visible = true`；`layer.tint = 0x8080a0`，颜色里的 `a` 写成 `layer.alpha = 0.5`；`layer.set({ x, y })`。`UIOpacity` 对图块不起作用 |
| `layer.getTileGIDAt(3, 4)`、`layer.setTileGIDAt(17, 3, 4, flags)` | `layer.at(3, 4)`、`layer.put(3, 4, 17 + flags)`，立刻就看得见。`0x80000000` 是左右翻过来，`0x40000000` 是上下翻过来。地图外面的格子一律是 0，原作会报错 |
| `layer.getTiledTileAt(3, 4, true)`、`tile.grid = 5`、继承 `TiledTile` 的类 | `layer.put(3, 4, 5)`。这里的格子没有自己的部件，那种类记着的东西放进一个数组。自己会转、会动的那一块，用 `layer.put(3, 4, 0)` 拿掉，在原处放一张图 |
| `map.getMapSize()`、`map.getTileSize()`、`map.getMapOrientation()` | `yard.file.width`、`yard.file.height`、`yard.file.tilewidth`、`yard.file.tileheight`、`yard.file.orientation === 'isometric'` |
| `layer.getPositionAt(3, 4)` | `yard.placeOf(3, 4)`，是那一格的左上角。原作给的是左下角，从地图的底边往上量 |
| `group.getObjects()`、`group.getObject('door')` | `yard.layer('spawns').objects`、`yard.layer('spawns').objects.find(one => one.name === 'door')` |
| 对象的 `x`、`y`、`points`、`polylinePoints` | `x`、`y` 和 `points`，折线也写在 `points` 里。原作的 `y` 从图层的底边往上量，角点的 `y` 又从对象往上量。这里两样都向下：角点在 `{ x: object.x + point.x, y: object.y + point.y }`。`object.view` 是它看得见的部分，看不见的就没有 |
| `object.price`、`map.getProperty('price')`、`map.getPropertiesForGID(17)` | `object.properties.price`、`yard.properties.price`、`yard.tileOf(17).properties.price`，还有 `layer.properties.price`。在 Tiled 里给对象加的属性，原作到 3.8.4 为止直接挂在对象上，之后才放进 `properties` |
| `layer.addUserNode(node)`、`layer.removeUserNode(node)` | 不在图层里的先 `layer.addChild(hero)`，再 `layer.among.add(hero)`；拿出来用 `layer.among.delete(hero)`。它的 `anchor` 落在哪一格，比那一格后画的图块就盖在它上面，走动时也跟着变。放在图层里、没有加进 `among` 的，盖在所有图块上面；原作根本不显示这样的东西，所以皮肤里先把它们藏着 |
| `layer.updateViewPort(x, y, w, h)`、`enableCulling` | 不用写：大地图只画屏幕附近的部分 |
| `map.tmxAsset = asset` | 先 `await loadMaps(ui, wing, ['cave'])`，再 `yard.dispose()`，用 `mapOf('cave')` 另做一个 `tilemap(ui, frame, { … })` |

### 时间、动画、触摸

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `this.schedule(f, 1)`、`schedule(f, 1, 2, 0.5)`、`macro.REPEAT_FOREVER` | 先写一次 `readonly timers = timers.of(this.view.root)`，再写 `this.timers.every(f, 1)`、`this.timers.every(f, 1, { times: 3, delay: 0.5 })`：第一次也算在里面。不写 `times` 就一直走 |
| `scheduleOnce(f, 0.5)`、`unschedule(f)`、`unscheduleAllCallbacks()` | `this.timers.once(f, 0.5)`、`this.timers.stop(f)`、`this.timers.stopAll()`。`timers.of` 每次都给一组新的，所以要用同一组才停得掉它开始的 |
| `setTimeout`、`setInterval` | 照用，在 `root.own` 里写 `clearTimeout`：游戏藏在后台时它们照样走，和以前一样 |
| `tween(node).to(0.3, { position: new Vec3(0, 40, 0) }, { easing: 'backOut' }).call(f).start()` | `tween(part).to(0.3, { centerX: 0, centerY: -40 }, { easing: 'backOut' }).call(f).start(tweens)` |
| `by`、`delay`、`set`、`sequence`、`parallel`、`union`、`repeat`、`repeatForever` | 名字不变。`then(x)` 写成 `sequence(x)`，`set({ active: true })` 写成 `set({ visible: true })` |
| `{ scale: new Vec3(1.2, 1.2, 1) }`、`{ angle: 90 }`、`{ eulerAngles }` | `{ scaleX: 1.2, scaleY: 1.2 }`、`{ rotation: -90 }` |
| `tween(node.getComponent(UIOpacity)).to(0.3, { opacity: 0 })` | `tween(part, { part: 'UIOpacity' }).to(0.3, { alpha: 0 })`。`tweens.stop(part)` 不会停它，和以前一样；`tweens.stop(part, 'UIOpacity')` 才停 |
| 颜色的缓动 | `const color = channels(0xffcc00)`、`tween(color, { owner: one }).to(0.3, channels(0xff0000), { onUpdate: () => (one.color = colorOf(color)) }).start(tweens)` |
| `tween(this)`、`tween({ n: 0 })` | 照用，加上 `{ owner: root }`，否则界面没了它还在走 |
| `onUpdate: (target, ratio) => {}` | `onUpdate: share => {}` |
| `Tween.stopAllByTarget(node)`、`t.stop()` | `tweens.stop(part)`、`t.stop()` |
| `removeSelf()`、`show()`、`hide()` | `.call(() => frame.discard(part))`、`.set({ visible: true })`、`.set({ visible: false })` |
| `animation.play('show')`、`Animation.EventType.FINISHED`、剪辑里的事件 | `view.ani.show({ onEnd: done, onMark: name => {} })`：节点上的每段剪辑，皮肤都给一个函数。放新的一段，前一段就停 |
| `playOnLoad`、`wrapMode`、`getState('show').speed`、`.duration`、`stop()` | 皮肤自己就会开始放；`{ mode: 'loop' }`，还有 `'once'`、`'pingPong'`；`const play = view.ani.show()`、`play.speed = 2`、`play.duration`、`play.paused = true`、`play.stop()` |
| `node.on(Node.EventType.TOUCH_START, f, this)`、`TOUCH_MOVE`、`TOUCH_END`、`TOUCH_CANCEL` | `src/kit/touch.ts` 的 `onTouch(part, { start, move, end, cancel })`，它交回的函数用来停止。只说在这个部件上按下的手指。在按下的东西外面抬手，得到的是 `cancel`，和以前一样；按着的东西中途被拆掉也是。有人听着的时候，压在它下面的东西收不到那里的触摸。盒子里有按钮、又要听盒子本身的点击，也用它：`ui.onTap` 连里面按钮的点击也会听到 |
| `event.getUILocation()`、`getUIDelta()`、`getUIStartLocation()` | 上面几个函数收到的就是：`({ x, y, dx, dy, fromX, fromY, event }) => {}`，从部件的左上角算起，`y` 向下。舞台上的位置是 `event.payload.globalX`、`globalY`；`placeIn(other, globalX, globalY)` 换算成别的部件里的位置 |
| `getBoundingBoxToWorld().contains(p)`、`hitTest(p)` | 同一个文件里的 `isOn(part, globalX, globalY)` |
| `event.propagationStopped = true` | `event.stopPropagation()`：外面的盒子也会听到手指，和以前一样 |
| `event.preventSwallow = true`：引导遮罩上的洞放手指过去 | `letThrough(guide, ({ globalX, globalY }) => isOn(btnPlay, globalX, globalY))`，或者按遮罩里的位置写：`letThrough(guide, ({ x, y }) => Math.hypot(x - 320, y - 480) < 80)`。放过去的手指，遮罩自己听不到，原作在洞里做的事写到下面那个东西的 `onTap` 里 |
| `input.on(Input.EventType.TOUCH_START, f)` | `game.browser.pointer!.observe(({ kind, target, contact }) => {})`，`kind` 是 `'begin'`、`'move'`、`'end'` 或 `'cancel'`。每根手指它都听得到，而原作只听得到没有被节点接住的。有没有被接住，按下那一刻就定了，写法见下面 |
| `input.on(Input.EventType.KEY_DOWN, f)`、`KeyCode.ARROW_LEFT` | 在 `update` 里写 `game.keys.pressed('left')`、`game.keys.down('left')` |
| `DeviceMotionEvent` | `window.addEventListener('devicemotion', event => {})` |

没有被节点接住的手指，一直归 `input`，直到抬手，半路滑过按钮也一样：

```js
const free = new Set();
const { pointer } = game.browser;
if (pointer)
  root.own(
    pointer.observe(({ kind, target, contact }) => {
      if (kind === 'begin' && target === undefined) free.add(contact.session);
      if (!free.has(contact.session)) return;
      if (kind === 'begin') this.onTouchStart(contact);
      else if (kind === 'move') this.onTouchMove(contact);
      else {
        free.delete(contact.session);
        if (kind === 'end') this.onTouchEnd(contact);
        else this.onTouchCancel(contact);
      }
    })
  );
```

被系统打断的手指，原作听到的是 `TOUCH_CANCEL`，不是 `TOUCH_END`：没有听它的，就不写最后那一行。按下的东西自己藏起来或拆掉以后，原作里这根手指剩下的移动和抬手会落到 `input`，这里它就断了。所以一按就消失的开始提示，不要用 `onTouch` 听：在上面的 `begin` 里把它藏掉，这根手指就能接着用。

### 声音

| Cocos Creator 3.8 | 白鹭 7 |
| --- | --- |
| `audioSource.playOneShot(clip, 0.8)` | `playSound('sfx_coin', 0.8 * volume)`，`volume` 是那个 `AudioSource` 自己的音量 |
| 编辑器里勾着的 `playOnAwake` | 这里没有东西会自己响，`design.md` 里逐个写明。节点一直显示着的，由那个类的构造函数来放；一开始藏着、或者会藏起来又显示的，写进显示它的那个方法：原作里每次显示都会响，藏起来就停住。循环的用 `playMusic`，只放一遍的用 `playSound`。`playMusic` 一次只放一首，后一首顶掉前一首：原作里两个一起循环的，留一个，在台账里写明。换场景它就停：`stopMusic()` |
| `audioSource.clip = bgm`、`loop = true`、`play()` | `playMusic('bgm_home', 0.6)`。再要同一首时接着放。原作里会从头放的，先写 `stopMusic()` |
| `pause()`、`stop()`、`volume` | `holdMusic(true)`、`stopMusic()`、`setMusicVolume(0.3)`。只放一遍的曲子：`playMusic('bgm_win', 0.6, 0, false)` |
| 一直循环、要自己停的音效，`AudioSource.EventType.ENDED` | `const rain = startSound('sfx_rain', { volume: 0.5, loop: true })`，之后 `rain.setVolume(0.2)`、`rain.pause()`、`rain.resume()`、`rain.stop()`。`rain.ended` 是一个 promise：自己放完给 true，中途被停给 false。原作里它随节点一起停：`root.own(() => rain.stop())` |
| 代码用 `AudioContext` 现场合成的声音 | 先写一次 `addSound('coin', drawSound(0.16, to => blip(to, 880, 0.07)))`，之后用 `playSound('coin')`。`drawSound` 在 `src/kit/tone.ts` 里，另外两个在 `src/app/sound.ts` 里；`blip` 里照原作那样调用，只是换成在 `to` 上调用，它的时间从 0 开始。音高每次随机变的，先画好几份，放的时候挑一份。一个音一个音排出来的音乐，画出完整的一遍，再交给 `playMusic`。它们跟着音量走，玩家离开时也会静下来 |

## 5. 哪些要保留，白鹭 7 做不到什么

皮肤和 `src/kit` 已经照 Cocos Creator 的样子做了。这些仍然要知道，因为自己写的代码要和它们一致。

| 方面 | Cocos Creator 怎样做 |
| --- | --- |
| 一帧里的次序 | 手指在两帧之间听到。然后依次是：新来的 `start`，所有的 `update`，定时器，剪辑，缓动，所有的 `lateUpdate`，最后画出来。`frame` 就是这个次序，不要在旁边另写一个循环 |
| 时间 | `update` 收到上一帧用了多久，不管多长；超过一秒算 1/60 秒。一切按时间走，和每秒画多少次无关 |
| 定时器 | 从设定它的下一帧开始算，到了时间的第一帧就响，再从那里重新算：多出来的零头丢掉 |
| 缓动 | 第一帧停在起点。一帧里剩下的时间算进下一步。不花时间的动作用 `repeat` 会少一次，重复的每一轮开头会抖一小下：这两样都照原样保留 |
| 藏起来的东西 | 它的 `update`、定时器、剪辑和缓动都停住，显示以后接着走。它的 `UIOpacity`、以及不是节点的对象，缓动照样走 |
| 按 | 手指下面最上层、会接触摸的那个部件，一直占着这根手指，直到抬手；它外面的盒子也听得到。在按钮上抬手才算点中。手指一滑出去，按下的样子就没了，滑回来又有。停用的按钮照样挡住下面的东西：要让手指过去，就把它藏起来 |
| 文字 | 一行文字的盒子有 1.26 倍行高，字比正中略低一点。`label` 就是这样做的 |
| 排列和贴边 | Cocos 在一帧的最后才算，所以放进去的东西晚一帧才到位。这里当时就到位 |
| 随机数 | 游戏和引擎的粒子都会调用 `Math.random`。`review` 给两边同样的数，只因为随机而不同的地方不算 |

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

- **`y` 向下，角度顺时针。** 每个 `y`、每个角度、每个向下的速度都要变号，和它们比大小的数也一样。
- **以编辑器里填的值为准，不看脚本里写的。** 类里写着 `speed = 5`，场景里可能填了 8。皮肤函数上面的常量写着填的值。同一个脚本在两个场景里，填的数可以不同。
- **`main.ts` 的 `update`、`game.after` 或节点的监听里抛了错，整局游戏就停下。** `frame` 调用的方法、按钮、定时器、剪辑和缓动里抛错，和原作一样只丢掉那一次，页面会知道。
- **往已经拆掉的东西上写值会报错。** 普通对象的缓动要给 `owner`；监听用 `root.own` 绑好；每个 `await` 之后先看 `root.isDisposed`。
- **游戏能运行的时候，才在 Wing 的窗口里打开它。** 舞台一报错，不管是文件写到一半，还是引擎早于 7.5.0，Wing 都会自动修复，可能把 `game.mjs` 换成它自带的一款小游戏。这个文件本来只有一行 `import './src/main.ts';`，从 Git 里恢复它。
- 每次换画面，`main.ts` 里的 `setup` 都会再运行一遍，那时旧画面的东西已经全没了。
- `game.sprite` 做出来的东西跟着画面结束，不跟着它所在的窗口结束。在窗口里写 `box.addChild(new Sprite())`，再往它的 `graphics` 里画：窗口关掉时，它和它身上的动作一起结束。
- 缓动不写 `.start(tweens)` 就不会动，类不写 `frame.add` 就收不到 `update`。
- 编辑器里挂在节点上的脚本，在原作里会自己运行。这里要有人写 `new`：每个皮肤函数上面都列着它的脚本，逐个核对。
- 那里写着某个按钮会调用一个方法，脚本里却没有：原作按了也没有反应，这个按钮就不写 `onTap`。只有一种例外：有代码在游戏运行时另外给脚本加上了这个方法。
- 皮肤里用 `centerX` 摆的东西，移动时也改 `centerX`。直接写 `x`、`y`，部件在那个方向上就不再按规则摆。只改 `width` 的，中心不动，往两边长：要往右边长，就固定住左边，写 `x` 加 `pivot: [0, 0.5]`。要改规则用 `part.place({ centerX: undefined, left: 40 })`。
- 用代码改 `value`、`isOn`、`selected`，不会触发任何回调。
- **首屏只准备马上要画的图片。** 加载画面调用 `prepareEffects(game)`。随后 `prepareFirstPictures` 只为已经装好的首屏图片请求至多四个不同的纹理页。设备拒绝时停止请求，进场后按需上传。自己的着色器用 `await prepareShaders2D(game, [material])`。
- 效果的大小按舞台算。节点缩放过，就把它的 `scale` 传进去。
- `touchChildren = false` 要配 `hitArea`。`pointer.observe` 里抛的错会像没人接住的错误一样报在页面上，触摸照常。
- `main.ts` 里的 `pixelRatio: sharpness()`、`beforeRender: spareFrame` 和 `onError` 要留着。第一行让画布和窗口一个像素对一个像素，和原作一样，字和图才落在同样的地方。引擎只在开始时定一次，原作每次窗口变化都重新定：在电脑上改了窗口大小以后，要刷新网页才会重新对齐像素。有第二行，一帧放不下时游戏照常走，只少画最大的那层效果。没有第三行，游戏出错停下时谁也不知道原因：玩家只看到“重新开始就能接着玩”。
- (0, 0) 是设计稿的角，窗口更高时，上面和下面会多露出一些。`ui.screen()` 和没写 `in` 的界面，和窗口里看得见的那一块一样大，可以有小数。原来的工程要是同时勾了“适配宽度”和“适配高度”，或者两个都没勾，`src/app/window.ts` 会让它们和设计稿一样大，这和 Cocos 的画布一致；窗口里看得见哪些，问 `game.screen`。
- `src/app/ui.ts` 里的 `followWindow` 也要留着：有了它，部件的位置可以有小数，画布也正好在整像素处结束，和原作一样。没有它，凡是居中的东西最多会偏半个单位，多数窗口里字还会糊一点。
- `wing.slot2d` 会让静止的图轻轻起伏。用 `picture` 或 `ui.picture`。
- 不要写 `blendSpace: 'linear'`：所有半透明的边缘都会变。
- 模块可以互相导入，但载入的时候不能互相等：环里的一个类继承另一个，第一个画面还没出来就会报错。

## 7. 怎样算完成

- `design.md` 表里的每个文件都写好了，没写的在台账里说明了原因。
- `design/ledger.json` 里每个条目、条目里的每件事都有答案，`review` 说台账完整。
- 每条路的步骤脚本都跑过 `review`，结果是 `same` 或 `close`，换成更长或更宽的窗口（`--view 720x1560`）和手机的高清屏（`--view 390x844 --density 3`）也一样，而且凡是 `close` 的画面，你都亲眼看过图。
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
