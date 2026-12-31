# Writing a game of Cocos Creator anew

This is the reference for the work that `egret-migrate rewrite` leaves to you: the behaviour of a game made with Cocos Creator 3.8, written for Egret 7 in a project of Wing. `design.md` says what your game needs and in which order; this file says how. The examples come from a small sample game. Names in them, such as `questPanelSkin`, `ic_dust` or `quest-open`, stand for those of yours.

Three rules come before all others.

1. **Write genuine Egret 7.** No layer that imitates `cc`: no `Node`, no `Component`, no `getComponent`, no `Vec3`. No file of the old engine, no `any` to quiet the compiler.
2. **Keep what a player sees, hears and feels.** Places, words, times, sounds, chances and the answer to a finger stay as they were. What is different on purpose is written down (section 7).
3. **Keep places and names.** `assets/scripts/ui/QuestPanel.ts` becomes `src/scripts/ui/QuestPanel.ts`, as `design.md` says. Classes and methods keep their names. Whoever knows the old code finds everything again, and the two can be read side by side.

## 1. What is in the project

| Place | What it holds | What is left |
| --- | --- | --- |
| `design.md` | What came over, the files to write in their order, what was left out, what to look at | Read it first |
| `design/original/` | The old scripts in their old places. `screens/`: pictures of the running original, each with a `.txt` that names every visible object | For reading only. No code imports it |
| `design/ledger.json` | Every thing that the original does, file by file | Say of each where it went |
| `src/skins/` | Each scene and each prefab of the original as a function: its nodes with their places and looks, and what the editor had filled in for the scripts on it | Correct what differs from the pictures |
| `src/data/` | Motions as data (`clips/`), tables, texts, the names behind addresses, and lists of pictures, borders, groups and fonts | Nothing |
| Scripts that never touched the engine, `src/sdk/` | The old code as modules, in its old places. `src/main.ts` runs the plugins ahead of all else, in the order of the original | Mend a file that begins with `// @ts-nocheck`; `design.md` says where |
| `src/app/` | The interface, what goes on from frame to frame (`frame.ts`), how sharp the game is drawn, sounds, leaving the game, editing in Wing | Nothing |
| `src/kit/` | What does as Cocos did: frames, timers, tweens, clips, pictures, words and touch, and of lists, masks, particles, font files and sounds that code makes what this game needs. Yours to change | Nothing |
| `src/scenes/` | The loading screen, and a gallery of all interfaces | Give the loading screen the look that the original had meanwhile. Remove the gallery at the end |
| `assets/`, `slots.json`, `tables.json` | Files as slots, data as tables. A slot has the name of its asset, and the folder ahead of it where several are called so: `shop-star`. A picture that is shown both with and without its blank sides is there twice, as `star` and `star-whole`; a sound or a font that is called like a picture is `coin-sound` or `title-font`. `design/assets.json` tells where each came from | Fill the empty slots that `design.md` names |

## 2. Step by step

1. **Look.** Read `design.md` to its end. Look at every picture in `design/original/screens`. The original itself is its build for the web, which `study` copied to its folder `original/web`. It runs on any local web server. A build that was named with `--old` stays where it is, and `review` needs the same `--old`.
Check both the engine recorded in the project and the one running in Wing. New projects request Engine 7.7.0. Wing 1.9.0 ships with 7.6.0. Select 7.7.0 in Wing and check the generated types before testing. Wing 1.8.0 and 1.8.1 ship with 7.5.0. Use Wing 1.9.0 or newer. The step below that chooses the engine is needed all the same, because it writes `types/`.

2. **Put the folder under Git, let Wing fetch engine 7.7.0, and only then open the project in its window.** The commands below fetch the engine and write `types/`, which the type check needs. The first screen is the gallery: turn it with the arrow keys and compare each interface with its picture.
3. **Write the steps.** A steps file plays the game as a player does, and the same file plays the original and the new game. It finds things by what they show. Write one for each way through the game: the first start, every window, a round won and a round lost, another app and back, coming back with an old save.
4. **Write the common layer**, on which all others stand: words, events, save, sound, the change of scenes, the loading screen, `src/main.ts`. Section 3 has a small one.
5. **Write the files in the order of `design.md`.** Have three things open: the old script, its unit in `design/ledger.json`, and the picture. Go through the old script from top to bottom. What the editor had filled in for it stands above the function of its scene or prefab in `src/skins`.
6. **After each module:** check the types, run the tests, export the pages, `review` the steps that reach the module, look at the pictures yourself, fill in the ledger, commit.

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

In Wing's window, the pages are under **发布与测试 → 其他导出 → 工程源码 ZIP**. Keep them outside the project. `review` says when the project has changed since. It ends with exit code 1 as long as the ledger has gaps, so go by the `status` and the screens in `review.txt`. Before each press and each picture it brings both games to the same moment of the scene, so one that loads sooner is no difference.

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

| Step | What it does |
| --- | --- |
| `until(what)`, `gone(what)` | Goes on until the stage shows it, or no longer does |
| `tapOn(what)`, `dragOn(what, [0, -260])` | Presses or drags it, once it has its place and nothing lies over it |
| `step(60)`, `wait(1000)` | Goes on by frames, or by milliseconds |
| `shot('home')` | Takes a picture in both games, and goes on for 42 frames to see what moves. For two moments of one movement, do the movement twice |
| `state('coins', read)` | Compares what a function reads in the page. In the new game nothing is global. What it gives `wing.state` is read as in the code after this table; put anything else on `window`, in one small file. Fields that differ between two plays of the original, such as a time, do not count, and all others have to be alike. In a list of numbers or words one such place leaves out the whole list, so give the numbers that count a name. Do not compare what changes in every frame |
| `part('shop', run)` | Steps that may fail without stopping those after them |
| `reload()`, `resize(390, 844)` | Closes the game and opens it again with its save; gives the window another size. What `evaluate` put into the page is gone after `reload`. `await player.page.addInitScript(run)` before it puts it in at every start. Go on with `until` after it: from there both games have the same time and chance again |
| `tap(x, y)`, `down(x, y)`, `move(x, y)`, `up()` | A finger at a place in the page |
| `shows(what)`, `find(what)`, `evaluate(run)` | Asks whether something is there, where it is, or anything else |

`what` is the words that are shown, or `{ text, has, picture, name, class, near, nth }`: `has` is a part of the words, `picture` the name of a slot, `name` that of a node, `class` that of a component such as `Button`, and `near` takes the one closest to something else. The new game has none of the old components, so look for nothing by `class` that both games show. What the steps asked for by its name while the original was studied has that name in the skins, and so has the box of a whole prefab. What the code makes by itself gets its name from you: `ui.box({ in: root, name: 'bullet' })`. `query` and `storage`, which the file may export, give both games the same address and the same save, and `--language` gives both the same language of the browser. A file that plays the steps of another one passes them on, or both games begin without a save and look alike for that alone: `export { query, storage } from './veteran.mjs'`. `review.txt` says at the top how each file began. Put `await` in front of every call.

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

**What only a platform gives**, such as the name and picture of a player, is missing in both games while they run offline, and an empty place equals an empty place. `review.txt` names the servers that gave nothing. Give both the same invented answers, with `addInitScript` and `reload` or with `evaluate`, and compare those screens once more.

**Rules with chance in them** get a test as well: play the old rules with fixed seeds, keep the answers in a file under `tests/`, and hold the new rules to them.

**Several Agents.** One writes the common layer alone, and writes down what the others may call. Then each takes folders, a screen with its windows and controls, not layers. Every folder has an `index.ts` that registers its screens and windows by name, so that nobody waits for the code of another. Every file has one owner. What is missing in the common layer is asked of its owner. Each keeps the ledger of its own files, and one puts the parts together. One browser runs at a time on a computer, or the times are wrong.

## 3. A common layer that works

These modules run as they stand, with a scene `home.scene` and two prefabs, `QuestPanel` and `QuestRow`; only the scene `battle` is left out. Take them as a start, and give them the names that the old game has for the same things.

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

The groups of a game with font files name those as `faces`. Then `loadGroup` also waits for `loadFaces(faces, one => GM.wing.asset(one))` of `src/kit/faces.ts`, as the loading screen does: words are drawn once, and not again when their font comes late. Those of a game with characters name them as `actors`, for `await loadRigs(GM.game, GM.wing, actors)` of `src/app/actors.ts`, and those of a game with maps of Tiled have `maps`, for `await loadMaps(GM.ui, GM.wing, maps)` of `src/app/maps.ts`. A skin that shows one that is not loaded throws an error.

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

A scene, a window, a row of it, and a rule with its test. A script on a node becomes a class that makes its view, and what the editor tied to it is tied in the constructor:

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

Set `NEXT` in `src/scenes/loading.ts` to the first scene, and update `FIRST_PICTURES` in `src/data/pictures.ts` for it. Replace the asynchronous loading block with the following code. Keep the existing `part`. Wait for pictures and shaders before preparing textures. In a game with masks the list there also has `prepareMasks(game)` of `src/kit/mask.ts`: keep it, or a round picture is a square one at first.

```ts
part = 0;
void Promise.all([loadGroup('first', share => (part = share * 0.9)), prepareEffects(game), preparePictures(game)])
  .then(() => prepareFirstPictures(game, ui, FIRST_PICTURES))
  .then(() => (part = 1));
```

### What Wing asks of a project

| Rule | Code |
| --- | --- |
| Every file is a slot, asked for by its name. A path breaks in some exports. A new file needs an entry in `slots.json` and the same one in `wing.game.json` | `wing.asset('ic_dust')` |
| Numbers and words stand in tables, where a creator changes them. `{0}` in a word is filled in | `readConfig(wing).quests`, `wing.text('quest_got', { 0: 50 })` |
| Words that stood in the code | rows of `strings` in `tables.json`: `{ "strings": [{ "id": "quest_got", "en": "{0} got", "zh": "获得 {0}" }] }` |
| Numbers that stood in the code | `wing.tune('rate')`, with `{ "schemaVersion": 1, "parameters": [{ "key": "rate", "label": "Milliseconds a turn", "value": 35, "min": 10, "max": 100, "step": 1 }] }` in `tuning.json` |
| A screen has no pause menu of Wing's, and the first one brings its own settings | `wing.scenes.register('map', { pause: false, front: { customControls: true }, setup() {} })` |
| `setup` of a screen that shows progress returns at once, and `update` follows: nothing moves while it waits | `wing.scenes.register('loading', { pause: false, setup() {}, update(seconds) {} })` |
| `goto` takes nothing along and clears the stage. Keep in a module what the next screen has to know | `void wing.scenes.goto('map')` |
| What ends with a screen is given to its scope | `wing.scenes.scope.use({ dispose: stop })` |
| The save has a version, and steps from older ones | `wing.progress.configure({ version: 2, migrations: { 1: old => old } })` |
| Volumes and language are Wing's, also when the window is yours. Write your words again when the language changes | `wing.settings.set({ language: 'en' })`, `wing.settings.onChange(draw, { signal: wing.scenes.scope.signal })` |
| Music goes on from screen to screen. Effects are read ahead with their group; any other is heard as soon as it has come. No slot of music ends in `-bgm` when there are several | `playMusic('bgm_home', 0.6)`, `playSound('sfx_coin')`, `await loadSounds(GROUPS.first.sounds)` |
| Only where the original listens for the back key or Escape: they close what is open. Where it does not, write nothing, and they do nothing, as before | `wing.pause.back(() => popups.back())` |
| Leaving the game is told by one function, on the web and in mini games | `whenAway(wing.scenes.scope, done, draw)` |
| Wing and the tests read how the game stands | `wing.state({ scene: 'battle', wave: 3, outcome: 'playing' })` |
| A view with a name can be changed in Wing's editor. The names of views and parts stay, for the changes are kept under them in `layout.json` | `ui.view(homeSkin, { name: 'Home' })` |
| Code imports code, with the extension. An `import` of a `.json` breaks the build | `import type { Quest } from './data/config.ts'` |

## 4. From the old code to the new

`game`, `wing` and `ui` are those of `GM`; `frame`, `timers`, `clips` and `tweens` come from `src/app/frame.ts`. `part` is anything that a skin gives back or `ui` makes, `box` one that holds others, `root` the box of a view.

### Places, turns, sizes

In Cocos Creator a place counts from the middle of the parent, `y` goes up, and an angle goes against the clock. Here `y` goes down, and a turn goes with the clock.

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `node.setPosition(40, 60)`, `node.position` | `part.place({ centerX: 40, centerY: -60 })`, `part.centerX`, `part.centerY`: so far from the middle of the box around it. Write both. They can be read, written and tweened |
| The same for a node or a parent whose anchor is not its middle | `x` and `y` are where its point lies from the corner of the box. For a box that point is `anchor: [0, 20]`, from its own corner and in units. For a picture or words it is `pivot: [0, 0.5]`, in shares of its size. The skins do so already where it is needed: go on with what stands there. In a box whose name ends in `Spot` they count from the anchor of the box around that, which mostly is its middle: (40, 60) is `x: 40, y: -60` |
| `getWorldPosition()`, `convertToWorldSpaceAR(p)`, `convertToNodeSpaceAR(p)` | `part.localToGlobal(x, y)`, `box.globalToLocal(x, y)`, both from the corner. From the middle, as before, it is `x - box.area.width / 2` and `box.area.height / 2 - y` |
| `setScale(1.2, 1.2, 1)`, `node.scale` | `part.scaleX`, `part.scaleY`, or `part.place({ scale: 1.2 })`. What stands by `centerX` and `centerY` grows from its middle, as before. What stands in a `layout`, or by `left` and `top`, grows from its corner, and in a `layout` it also moves what is beside it: put it into a box that is given the same size, by `centerX: 0, centerY: 0` in there, and scale it. The same goes for turning |
| `angle = 30`, `eulerAngles`, `setRotationFromEuler(0, 0, 30)` | `part.rotation = -30` |
| `UIOpacity.opacity = 128` | `part.alpha = 128 / 255`. Where the colour of a picture or of words can be seen through as well, the skin has two: `cover`, a box that is the node and takes the opacity, and `coverSprite` in it with the `alpha` of the colour. Where the script has the label itself they are `wordsBox` and `words` |
| `UITransform.setContentSize(200, 80)`, `contentSize`, `width` | `part.place({ width: 200, height: 80 })`, `part.area.width`: before its scale, as in the original |
| `UITransform.setAnchorPoint(0, 0.5)` | for a picture or words together with the place, here of one that stood at (40, 60): `one.set({ pivot: [0, 0.5], centerX: undefined, centerY: undefined, x: box.area.width / 2 + 40, y: box.area.height / 2 - 60 })`. `pivot` is the point that stands at `x` and `y`, as shares of its size from its own top left, so the second number is 1 less that of Cocos. While `centerX` and `centerY` hold the part it does nothing. For a box use `part.place`, with `anchor: [0, 20]` in place of `pivot`: that point in units of the stage |
| `UISkew` of (10, 5) | `part.place({ skew: [10, -5] })`; where `rotational` is not ticked also `scale: [1 / Math.cos(y), 1 / Math.cos(x)]`, of the two angles in radians, with a scale of its own multiplied into it |
| `Widget`, `isAlignLeft`, `left`, `horizontalCenter`, `updateAlignment()` | `part.place({ centerX: undefined, left: 16 })`, `centerX: 0`, `left: '10%'`. It holds from then on, and nothing has to be called. Where both are given `centerX` counts, so let go of it for an edge; up and down that is `centerY` |

### Nodes, scripts, scenes, prefabs

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `@ccclass class Shop extends Component` | a class that makes its view, as in section 3. One that only holds rules or data is a module |
| `@property(Label) lbGold`, `getChildByName('gold')`, `find('Canvas/ui/gold')` | the part of that name that the skin gives back: `this.view.lbGold`. For one that it keeps to itself, add its name to what the function returns. What the script calls `root` is `root2` there |
| `@property(SpriteFrame) sfAd`, `@property(Prefab)`, numbers | `SHOP.sfAd`: the constant above the function of the skin holds what the editor had filled in. It counts more than the value that stands in the old script |
| `node.addComponent(Sprite)` and the like, a node made in code | `picture(ui, { in: box, … })`, `label(ui, { in: box, … })`, `ui.box({ in: box, width: 200, height: 80, centerX: 0, centerY: 0 })`. Give the size: a new node of Cocos has 100 by 100 |
| `onLoad` | the constructor. Of a node that is hidden from the start it comes only when that is first shown: make such a part then, or do then what it did |
| `onEnable`, `onDisable` | they come whenever the node, or one around it, is shown or hidden. Give them the names of methods, and call these where `visible` changes |
| `start()`, `update(dt)`, `lateUpdate(dt)` | the same methods, and `frame.add(this, this.view.root)` in the constructor. The frame calls them in the order of Cocos, and not while the view is hidden |
| `@executionOrder(-1)` | `readonly order = -1;` |
| `onDestroy`, `EventTarget.off` | `root.own(() => save())`; what `on(…)` gives back is ended the same way: `root.own(on('dust', draw))` |
| `getComponent(Balance).show(true)` | keep what `new Balance()` gave, and call it: `this.balance.show(true)` |
| `instantiate(this.pbItem)`, `parent.addChild(node)` | `new ShopItem(box)` |
| `NodePool`, a pool of your own | mostly nothing: make a new one, and `frame.discard(root)` the old one. For dozens in a second keep the hidden ones in a list; one that comes back has the values it went with, as before |
| `node.active = false`, `true` | `part.visible = false`. Its `update`, timers, clips and tweens rest, as before. In a box with a `layout` it keeps its room, unless `collapse: true` stands with it |
| `node.destroy()`, `destroyAllChildren()` | `frame.discard(part)`, which ends it when the frame is over, as before; `box.clear()`. A part of the kit that shows a picture or words holds what it draws as well. `clear` takes that too, and another picture, text or colour then throws: put a `ui.box` into it for what comes and goes, and clear that alone |
| `removeFromParent()`, `setParent(other)` | `box.removeChild(part)`, to put it back later; `other.addChild(part)` |
| `setSiblingIndex(0)`, `getSiblingIndex()`, `children` | `box.setChildIndex(part, 0)`, `box.getChildIndex(part)`. In a part that shows a picture or words, the first are what it draws itself, and how many varies: several for `rich`, and none until a picture has come. Put what has an order into a `ui.box` of its own, and the numbers are as before. The uppermost is `box.numChildren - 1`: write that for `setSiblingIndex(-1)` and for a number that is too large, which throw here. Keep a list of your own for what the game counts |
| `isValid(node)`, `node.isValid` | `!part.isDisposed`. Ask after every `await` |
| `EventTarget`, `clientEvent.dispatchEvent`, `node.emit` | `on('dust', draw)`, `emit('dust', 5)` of section 3 |
| `director.loadScene('fight', done)` | `void goTo('fight')`. What `done` did, the `setup` of that screen does |
| `director.addPersistRootNode(node)` | nothing on the stage outlives a screen. Keep its values in a module; what can be seen of it each screen makes again |
| `director.pause()`, `resume()` | in `main.ts`, do not call `frame.step` meanwhile |
| `director.getScheduler().setTimeScale(2)` | only timers go by it: in `src/app/frame.ts`, `new Frame([{ step: seconds => timers.step(seconds * speed) }, clips, tweens])` |
| `game.frameRate = 30` | `game.frameRate = 30`: all goes by the time, and nothing by the number of frames |
| Static classes, `X.instance` | a module that exports one object |

### Assets, words, saves, the world outside

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `resources.load('ui/coin/spriteFrame', SpriteFrame, done)` | `await ui.load('coin')`, then `one.picture = 'coin'`. A picture that is set without it comes as soon as it is there |
| An address that is put together: `` resources.load(`item/${id}/spriteFrame`) `` | `` ADDRESSES[`item/${id}`] `` of `src/data/addresses.ts` is the name of the slot. Without `/spriteFrame` and `/texture`; an address in another bundle begins with the name of that |
| `resources.load('prefab/shop', Prefab)` | `await loadGroup('shop')`, then `new Shop()`. Every prefab that had an address has a group of what it shows |
| `resources.loadDir`, `assetManager.loadBundle`, `director.preloadScene` | `await loadGroup('fight')`, `await ui.load(names)`. What was loaded stays until the game ends: leave out `release`, `addRef`, `decRef` |
| `JsonAsset`, `TextAsset` | `readConfig(wing).level` of `src/data/config.ts`; `TEXTS.level` of `src/data/texts.ts`, which holds `.csv` as well |
| `assetManager.loadRemote(url)`, a picture from elsewhere | `await game.browser.loadTexture(url)`, and `one.picture = art` |
| `sys.localStorage` | `SaveData` of section 3; `wing.save.set('best', 12)` for one value |
| `XMLHttpRequest`, `fetch`, `WebSocket` | `fetch` and `WebSocket`. In a native package they need `"servers": ["https://…", "wss://…"]` in `release.json`, and in a mini game domains that you register on the console of the platform |
| `sys.platform`, `sys.isNative`, `sys.language` | `'wx' in window`, `/Android/.test(navigator.userAgent)`, `navigator.language` |
| `sys.openURL(url)` | `window.open(url)` |
| `wx.*`, `tt.*`, `native.reflection` | the module that held them, with the same calls: `globalThis.wx`. What an app around the game has to offer is named in `design.md` |
| `game.on(Game.EVENT_HIDE, f)`, `EVENT_SHOW` | `whenAway(wing.scenes.scope, hide, show)` |
| `view.getVisibleSize()`, `screen.windowSize`, `view.on('canvas-resize')` | `root.area.width` of a view without `in`, `root.onSize(draw)`; `game.screen` for what the window shows of the stage |
| `sys.getSafeAreaRect()`, `SafeArea` | `ui.screen({ area: 'safe' })` |
| Words in several languages: `i18n.t('id')`, `l10n`, `LocalizedLabel`, `LocalizedSprite` | `wing.text('id')`, with the words in `tables.json`; `picture = wing.settings.values.language === 'zh' ? 'title_zh' : 'title_en'` |
| `random()`, `randomRangeInt(0, 5)` | `Math.random()`, `Math.floor(Math.random() * 5)`: as many calls as before, in the same order, or the two games draw other lots |
| `Vec2`, `Vec3`, `Color`, `math.clamp` | two numbers, `Math.hypot(x, y)`, `0xff8a5c`, `Math.min(1, Math.max(0, t))` |

### Interface

The scenes and prefabs are converted. This is for the code that works with their parts, or makes more of them. [Skin UI](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/skin-ui.md) describes `ui`; `types/egret/egret2d.ambient.d.ts` has the declarations. `picture` comes from `src/kit/picture.ts`, `label` and `rich` from `src/kit/label.ts`. They take the values of Cocos as they are, and draw as `ui.picture` and `ui.label` do wherever nobody could tell the difference.

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `Sprite`, `spriteFrame = sf`, `color` | `picture(ui, { in: box, picture: 'coin', centerX: 0, centerY: 0 })`, `one.picture = 'gem'`, `one.tint = 0xff8a5c`. It is as large as its picture unless `width` and `height` are given, as with `SizeMode.CUSTOM`. It may hold other parts. Until the next picture has come, it shows the one before, and what changes along with it goes into the same call: `one.set({ picture: 'gem', tint: 0xffffff })` |
| `Type.SLICED`, `insetLeft` | `slice: [left, top, right, bottom]`. Borders that the editor knew are in `SLICES`, and hold by themselves; `slice: [0, 0, 0, 0]` stretches such a picture whole |
| `Type.TILED`; `Type.FILLED`, `fillRange` | `fill: 'repeat'`; `fill: 'across'`, `'up'` or `'around'`, with `fillStart`, `fillRange` and `fillCenter` as before: `one.fillRange = 0.4` |
| `grayscale = true` | `one.gray = true` |
| `Filter Mode: Point`, `setFilters(NEAREST, …)` | Nothing to do: such pictures stand in `HARD` of `src/data/pictures.ts`, and keep their hard edges in any size. For one that only the script made so, `keepHard(['pixels'])` before it is shown |
| A soft rim that has to be exactly as it was | `exact: true`. Where a picture is not shown dot by dot, Cocos mixes black into its soft rim, and `picture` does not. That is several times the work for the graphics card: only where somebody sees the difference |
| `trim = false` | the picture named `coin-whole`, which has its clear rim |
| `Label.string`, `fontSize`, `lineHeight`, `color`, `isBold` | `label(ui, { in: box, text: 'Go', size: 24, lineHeight: 30, color: 0x5a4632, bold: true })`, `one.text = 'Stop'`. Without `size` and `lineHeight` both are 40, as before |
| `Overflow.CLAMP`, `SHRINK`, `RESIZE_HEIGHT`, `enableWrapText` | `overflow: 'clamp'` and `'shrink'` with `width` and `height`, `'grow'` with a `width` alone, which may be `'100%'`; `wrap: false` |
| `LabelOutline`, `enableOutline`; `LabelShadow` | `stroke: 2, strokeColor: 0x204060`; `shadow: { color: 0, alpha: 0.5, x: 2, y: 2, blur: 2 }`, with `y` downwards |
| A label with a bitmap font or a `.labelatlas` | `ui.digits({ in: box, font: 'score_num', text: 12 })`, `one.text = 13`. The `scale` that it has in a skin is that of the size of its letters: to make it grow, scale the box around it, or multiply that in |
| A label with a font file, `label.font` | `fontFamily: 'title'`, with the name of the slot, once `loadFaces` has it |
| `RichText`, `<on click="buy" param="3">` | `rich(ui, { in: box, text: '<color=#ff0000>Hot</color>', size: 24, width: 300 })`, with the marks of the original, and `onLink: link => {}`, which is told `'buy 3'`. A picture in the text goes by the name of its slot: `design.md` has those that are called otherwise now |
| `Button`, `clickEvents`, `Button.EventType.CLICK`, `interactable` | `button.onTap = () => this.onBuy()`, `button.enabled = false`. Which method a button calls stands above its skin |
| `node.addComponent(Button)` in code, `Transition.SCALE`, `zoomScale` | `ui.button({ in: box, width: 120, height: 48, skin: face('btn_go') })`, or `face()` without a picture, and what lay in the node is made with `in: button`. Then `press(frame, button, { scale: 1.2 })`, or `{ colors: {} }` or `{ pictures: { down: 'btn_go_down' } }` for the other transitions. `face` and `press` come from `src/kit/touch.ts`. A button or a switch whose skin has neither begins that skin with `meetTouches(root)` |
| `Layout`, `spacingX`, `paddingLeft`, `ResizeMode` | `ui.box({ in: box, layout: 'row', gap: 8, padding: [0, 12, 0, 12], align: 'center' })`: `'row'`, `'column'` or `'grid'`. It is as large as what it holds unless it has a size. What is put in stands in its place at once. A layout here sees how something in it is scaled and turned, which that of Cocos does not. So the skins have a box around some, whose name ends in `Cell`: show and hide that, `part.parent!.visible = false`, and put such a box around what your code scales or turns |
| `BlockInputEvents` | `solid: true` |
| `ProgressBar.progress = 0.4`, `Slider.progress` | what the skin gives: `view.bar(0.4)` or `slider.value` |
| `Toggle`, `ToggleContainer` | `toggle.isOn = true`, `toggle.onChange = isOn => {}`. Set in code it calls nothing, and `isChecked = true` of the original did |
| `EditBox`, `text-changed`, `editing-did-ended` | `input.text = 'Mango'`, `input.onInput = value => {}`, `input.onBlur = value => {}` |
| `ScrollView`, `content`, `scrollToTop(0.3)`, `getScrollOffset()`, `scrolling` | the skin has it: `scroll(ui, frame, { in: box, horizontal: false, … })` of `src/kit/scroll.ts`, whose rows go into its `.content`. `list.scrollTo({ y: 0 }, 0.3)`, and `list.scrollTo({ y: list.maxY }, 0.3)` for the end of it; `list.scrollY`, `list.onScroll`, `list.onEnd`. It begins at its top left and counts from there. While it goes by itself, a `scrollY` that is written does not last: `list.stop()` first |
| `PageView`, `scrollToPage(1)`, `page-turning`, `PageViewIndicator` | `pages(ui, frame, { in: box, … })` beside it: `album.turnTo(1)`, `album.page`, `album.onTurn = page => {}`. Its pages lie in a box with `layout: 'row'` in `album.content`, or else they all lie on one place. Where each keeps its own width, a skin has `free: true`, and `padding: [0, right, 0, left]` for that box, which the original adds by itself: `left` is half of what the first page leaves free of the width of `album`, and `right` half of what the last one leaves. The dots are pictures that the code lights |
| `Mask`, `segments`, `inverted` | for a rectangle `ui.box({ in: box, clip: true })`; else `mask(box, { round: 64 })`, `mask(box, { picture: 'star' })` or `mask(box, { inverted: true })` of `src/kit/mask.ts`, for a box that has a size. It gives back what takes the mask off, for `mask.enabled = false`. A circle that opens is a round mask whose box grows |
| `mask.alphaThreshold = 0.2` in a script | `mask(box, { picture: 'star', threshold: 0.2 })`. The number that the editor saved had no effect, and the skins leave it out. Nor has a script that sets the number that is saved already, 0.1 unless somebody changed it: 0.5 counts then, so leave `threshold` out |
| `Mask` of the type `GRAPHICS_STENCIL` | `const shape = box.addChild(new Shape())` of `@egret/2d`, drawn with its `graphics`, then `box.mask = shape`. A `Pen` makes no mask. Where something in it is touched write `mask(box)` as well: it keeps fingers to the box, but also cuts off there what is seen, so the box has to hold the whole shape, and one without a size shows nothing. For a hole in that shape have `painted` of `src/kit/effects.ts` make a picture `art` of it, as large as the box, and write `mask(box, { picture: art, inverted: true })`: the box has to hold the whole hole |

### Drawings, materials, particles, and what has no part of the kit

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `Graphics`: `roundRect`, `fill`, `stroke`, `moveTo`, `bezierCurveTo`, `arc`, `clear` | `const pen = new Pen(ui, box)` of `src/kit/picture.ts`, then `pen.roundRect(0, 0, 200, 80, 12).fill(0xfff4dc).stroke(2, 0x5a4632)`. From the corner of the box with `y` downwards: `rect(-w / 2, -h / 2, w, h)` is `rect(0, 0, w, h)`. The colour stands with `fill` and `stroke`, and a new shape begins a new path. `pen.clear()` before it is drawn anew |
| `Sprite.srcBlendFactor`, a glow that is added | `blend: 'add'`, also `'multiply'` and `'screen'` |
| `srcBlendFactor` is `ONE` on a `Label`: the whole box of its words is lit | `lit: true` on the label |
| `ParticleSystem2D`, `resetSystem()`, `stopSystem()` | the skins have it: `particles(ui, frame, { … })` of `src/kit/particles.ts`, with the names, values and signs of the editor: `y` upwards, angles against the clock. What a `.plist` says is `...fromPlist(TEXTS.smoke!)` of the same file, with its picture beside it: such files are in `src/data/texts.ts`. Those with `positionType` 0 stay where they are when the box moves. Where a box moves in place of a camera, give that as `world` |
| `ParticleSystem` of the 3D scene on a flat one | the skin leaves an empty box. `createParticleEmitter({ texture: art, maxParticles: 60, rate: 30, lifetime: [0.4, 0.8], speed: [40, 90] })`, `box.addChild(sparks.display)`, `sparks.update(seconds)` |
| `MotionStreak` | `createTrail2D` |
| A material of your own, `.effect`, `setProperty('time', t)` | A shader: the material of `createShaderMaterial2D` is drawn with the picture, the filter of `createShaderFilter2D` works on a group. The card `custom-shaders` of the engine's guide has thirteen that are ready. Bring the fragment function over line by line. No clip in its place |
| Blur, a halo, grey for a whole group | `setEffect(box, { blur: 4 })`, `setEffect(box, { halo: { color: 0xff9a3c, blur: 18 } })`, `setEffect(box, { matrix: GRAY })` of `src/kit/effects.ts`; `setEffect(box)` ends it |
| `Camera` that moves over a map, a second `Camera` | a box that moves the other way. In the skin of a scene each canvas is a box as large as the stage, and they lie on each other by the `priority` of their cameras. What no camera saw at first is hidden: show it where the original turns its camera on |
| `RenderTexture`, a small map, a scratch card | `const map = await game.browser.createWritableTexture(256, 256)`, shown as the picture `map as unknown as Art` (`Art` is a type of `src/kit/picture.ts`), and `map.value.write({ x, y, width: 16, height: 16 }, pixels)` for what changed |
| `Collider2D`, `BEGIN_CONTACT`, where only touching counts | compare circles or rectangles in `lateUpdate`, with an `order` above all others: the original does so after every `lateUpdate`. `BEGIN_CONTACT` comes once, as two begin to touch, so remember which do already. Two groups meet if each has the `layer` of the other in its `mask`: `GROUPS_2D` of `src/data/physics.ts`. In a project with Box2D two `Static` bodies never meet, nor do two that are `Animated`, and a collider hears nothing unless its own body has `enabledContactListener`: see the constants above the skin. Several that are met in one frame come in no fixed order there: where that matters choose one, and say so in the ledger |
| `RigidBody2D` that falls, bounces and is pushed | `createPhysicsWorld({ gravity: GRAVITY })` and `world.addBody({ ...GROUPS_2D.enemy, … })`, both of `src/data/physics.ts`: circles, boxes, polygons without a dent, sensors, and distance and rope joints. 32 units of Cocos are one metre, for a speed that a script gives. Bodies do not turn by themselves there. Where a box has to topple, say so in the ledger |
| `WebView` | Nothing in Egret 7. In a game that only runs in browsers, lay an `iframe` over the canvas. Elsewhere leave it out, and say so in the ledger |
| `VideoPlayer` | `const film = game.scope.use(createBrowserVideo({ assets: game.engine.assets, src: wing.asset('intro')! }))`, `box.addChild(film.display)`, `void film.play()`, and in `update`: `void film.update()`. A mini game and a native package have no video |

### Characters with bones

Those of `dragonBones.ArmatureDisplay` came over with their clips. `ACTORS` in `src/data/actors.ts` says what each can play. A skin has `const hero = armature(ui, cast, { in: box, rig: rigOf('actor-hero'), clip: 'idle' })` of `src/kit/armature.ts`: a box as large as the node was, and `hero.actor` is the figure in it. All of them move after every `update` and before the timers, as they did, and rest while they are hidden.

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `playAnimation('walk', 0)`, `playAnimation('hurt', 1)`, `playAnimation('walk')` | `hero.actor.play('walk', { times: 0 })`, `hero.actor.play('hurt', { times: 1 })`, `hero.actor.play('walk')`: that goes on as often as the skeleton says. With `{ times: 1, then: 'walk' }` another clip follows by itself |
| `animationName = 'walk'` | nothing: it plays none, in the original either |
| `timeScale = 2` | `hero.actor.speed = 2`, or `cast.speed = 2` for all of them |
| `on(dragonBones.EventObject.COMPLETE, f, this)`, `LOOP_COMPLETE`, `FRAME_EVENT` | `hero.actor.onEnd(clip => {})`, `hero.actor.onLoop(clip => {})`, `hero.actor.onEvent(({ name }) => {})`. Each gives back what ends it |
| `sockets`: nodes that go with a bone | `hero.socket('hand')`, a box that goes with it. The skin has put in there what hung on it |
| `armature().animation.fadeIn('walk', 0.2)`, `gotoAndStopByProgress('hurt', 0.5)` | `hero.actor.play('walk', { fade: 0.2 })`, `hero.actor.hold('hurt', 0.5)` |
| `armature().getSlot('hat').displayIndex = 1`, `= -1` | `hero.actor.show('hat', 1, { lasts: false })`, `hero.actor.show('hat', null, { lasts: false })`: until a clip turns the slot to another picture |
| `armature().getBone('head').offset.rotation = r`, `invalidUpdate()` | `hero.actor.nudge('head', { rotation: (-r * 180) / Math.PI })`. The original counts in radians and against the clock, and `y` upwards. `hero.actor.bone('head')` tells where the bone is |
| `color` | `hero.actor.paint(0xff8080)` |
| `armatureName = 'boss'`, `dragonAsset = asset` | another `armature(ui, cast, { … })` in its place, with `rigOf('actor-boss')`, once `loadRigs` has that |
| `sp.Skeleton` | not brought over: `design.md` names the files. Spine needs an export of its version 4.3, or a figure of the bones of Wing |

### Maps of Tiled

Those of `TiledMap` came over with their pictures. A skin has `const yard = tilemap(ui, frame, { in: root, centerX: 0, centerY: 0, map: mapOf('yard') })` of `src/kit/tilemap.ts`: a box as large as the map, and in it a box for each layer. `mapOf` of `src/app/maps.ts` gives what `loadMaps(ui, wing, ['yard'])` has loaded before. The map is a file in the JSON form of Tiled, which opens there and may be changed. Places are counted from the upper left and downwards, cells as in the original.

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `map.getLayer('ground')`, `map.getObjectGroup('spawns')` | `yard.layer('ground')`, `yard.layer('spawns')`. It throws an error where the map has none of that name |
| `layer.node.active = true`, `layer.color = c`, `layer.node.setPosition(x, y)` | `layer.visible = true`; `layer.tint = 0x8080a0`, with `layer.alpha = 0.5` for the `a` of the colour; `layer.set({ x, y })`. A `UIOpacity` did nothing to tiles |
| `layer.getTileGIDAt(3, 4)`, `layer.setTileGIDAt(17, 3, 4, flags)` | `layer.at(3, 4)`, `layer.put(3, 4, 17 + flags)`, seen at once. `0x80000000` turns a tile over from side to side, and `0x40000000` upside down. A cell that is not there has 0, where the original throws an error |
| `layer.getTiledTileAt(3, 4, true)`, `tile.grid = 5`, a class that extends `TiledTile` | `layer.put(3, 4, 5)`. A cell has no part of its own: what such a class remembers goes into an array. For a tile that turns or moves by itself, `layer.put(3, 4, 0)` and a picture in that place |
| `map.getMapSize()`, `map.getTileSize()`, `map.getMapOrientation()` | `yard.file.width`, `yard.file.height`, `yard.file.tilewidth`, `yard.file.tileheight`, `yard.file.orientation === 'isometric'` |
| `layer.getPositionAt(3, 4)` | `yard.placeOf(3, 4)`, the upper left corner of the cell. The original gives the lower left one, counted upwards from the foot of the map |
| `group.getObjects()`, `group.getObject('door')` | `yard.layer('spawns').objects`, `yard.layer('spawns').objects.find(one => one.name === 'door')` |
| `x`, `y`, `points`, `polylinePoints` of an object | `x`, `y` and `points`, for a line as well. The original counts `y` upwards from the foot of the layer, and that of a corner upwards from the object. Here a corner is at `{ x: object.x + point.x, y: object.y + point.y }`, both downwards. `object.view` is what is seen of it, if anything is |
| `object.price`, `map.getProperty('price')`, `map.getPropertiesForGID(17)` | `object.properties.price`, `yard.properties.price`, `yard.tileOf(17).properties.price`, and `layer.properties.price`. Until 3.8.4 the original has what somebody added in Tiled on the object itself, and then in `properties` |
| `layer.addUserNode(node)`, `layer.removeUserNode(node)` | `layer.addChild(hero)` unless it lies there already, then `layer.among.add(hero)`, and `layer.among.delete(hero)`. Tiles that are drawn later than the one at its `anchor` lie over it, also while it walks. What is in the layer, but not in `among`, lies over all tiles. The original does not show that at all, so the skin has it hidden |
| `layer.updateViewPort(x, y, w, h)`, `enableCulling` | nothing: of a large map only what is near the screen is drawn |
| `map.tmxAsset = asset` | `yard.dispose()`, and another `tilemap(ui, frame, { … })` with `mapOf('cave')`, after `await loadMaps(ui, wing, ['cave'])` |

### Time, motion, touch

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `this.schedule(f, 1)`, `schedule(f, 1, 2, 0.5)`, `macro.REPEAT_FOREVER` | `readonly timers = timers.of(this.view.root)` once, then `this.timers.every(f, 1)`, `this.timers.every(f, 1, { times: 3, delay: 0.5 })`: the first call counts too. Without `times` it goes on for ever |
| `scheduleOnce(f, 0.5)`, `unschedule(f)`, `unscheduleAllCallbacks()` | `this.timers.once(f, 0.5)`, `this.timers.stop(f)`, `this.timers.stopAll()`. `timers.of` makes a new set each time, so only the same one can stop what it began |
| `setTimeout`, `setInterval` | the same two, with `clearTimeout` in `root.own`: they go on while the game is hidden, as before |
| `tween(node).to(0.3, { position: new Vec3(0, 40, 0) }, { easing: 'backOut' }).call(f).start()` | `tween(part).to(0.3, { centerX: 0, centerY: -40 }, { easing: 'backOut' }).call(f).start(tweens)` |
| `by`, `delay`, `set`, `sequence`, `parallel`, `union`, `repeat`, `repeatForever` | the same. `then(x)` is `sequence(x)`. `set({ active: true })` is `set({ visible: true })` |
| `{ scale: new Vec3(1.2, 1.2, 1) }`, `{ angle: 90 }`, `{ eulerAngles }` | `{ scaleX: 1.2, scaleY: 1.2 }`, `{ rotation: -90 }` |
| `tween(node.getComponent(UIOpacity)).to(0.3, { opacity: 0 })` | `tween(part, { part: 'UIOpacity' }).to(0.3, { alpha: 0 })`. `tweens.stop(part)` leaves it alone, as before; `tweens.stop(part, 'UIOpacity')` ends it |
| A tween of a colour | `const color = channels(0xffcc00)`, `tween(color, { owner: one }).to(0.3, channels(0xff0000), { onUpdate: () => (one.color = colorOf(color)) }).start(tweens)` |
| `tween(this)`, `tween({ n: 0 })` | the same, with `{ owner: root }`, or it goes on when the view is gone |
| `onUpdate: (target, ratio) => {}` | `onUpdate: share => {}` |
| `Tween.stopAllByTarget(node)`, `t.stop()` | `tweens.stop(part)`, `t.stop()` |
| `removeSelf()`, `show()`, `hide()` | `.call(() => frame.discard(part))`, `.set({ visible: true })`, `.set({ visible: false })` |
| `animation.play('show')`, `Animation.EventType.FINISHED`, the events of a clip | `view.ani.show({ onEnd: done, onMark: name => {} })`: the skin gives a function for every clip of the node. A new one ends the one before |
| `playOnLoad`, `wrapMode`, `getState('show').speed`, `.duration`, `stop()` | the skin begins it by itself; `{ mode: 'loop' }`, also `'once'` and `'pingPong'`; `const play = view.ani.show()`, `play.speed = 2`, `play.duration`, `play.paused = true`, `play.stop()` |
| `node.on(Node.EventType.TOUCH_START, f, this)`, `TOUCH_MOVE`, `TOUCH_END`, `TOUCH_CANCEL` | `onTouch(part, { start, move, end, cancel })` of `src/kit/touch.ts`; it gives back what ends it. It tells of the fingers that came down on the part. One that is lifted beside what it came down on is told to `cancel`, as before, and so is one whose part goes while it is held. While somebody listens, what lies under the part has no touches there. Also for a tap on a box with buttons in it: `ui.onTap` hears those of the buttons too |
| `event.getUILocation()`, `getUIDelta()`, `getUIStartLocation()` | what each of these is called with: `({ x, y, dx, dy, fromX, fromY, event }) => {}`, from the top left of the part and with `y` downwards. On the stage it is at `event.payload.globalX` and `globalY`; `placeIn(other, globalX, globalY)` is that place in another part |
| `getBoundingBoxToWorld().contains(p)`, `hitTest(p)` | `isOn(part, globalX, globalY)` of the same file |
| `event.propagationStopped = true` | `event.stopPropagation()`: the boxes around it hear a finger too, as before |
| `event.preventSwallow = true`: a guide that lets a finger through its hole | `letThrough(guide, ({ globalX, globalY }) => isOn(btnPlay, globalX, globalY))`, or by the place in the guide: `letThrough(guide, ({ x, y }) => Math.hypot(x - 320, y - 480) < 80)`. The guide hears nothing of such a finger, so what the original did there goes to the `onTap` of what lies under it |
| `input.on(Input.EventType.TOUCH_START, f)` | `game.browser.pointer!.observe(({ kind, target, contact }) => {})`, with `'begin'`, `'move'`, `'end'` or `'cancel'` as `kind`. It hears of every finger, and in the original only of those that no node took. Whether one did is settled as it comes down, see below |
| `input.on(Input.EventType.KEY_DOWN, f)`, `KeyCode.ARROW_LEFT` | in `update`: `game.keys.pressed('left')`, `game.keys.down('left')` |
| `DeviceMotionEvent` | `window.addEventListener('devicemotion', event => {})` |

A finger that no node took belongs to `input` until it is lifted, also where it goes over a button on its way:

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

A finger that the system takes away was `TOUCH_CANCEL` in the original, and not `TOUCH_END`: leave the last line out where nothing listened for it. When what a finger came down on hides or goes away, the rest of that finger went to `input` in the original, and ends here. So do not listen with `onTouch` on a hint that goes at the first touch: hide it in the `begin` above, and the same finger goes on.

### Sound

| Cocos Creator 3.8 | Egret 7 |
| --- | --- |
| `audioSource.playOneShot(clip, 0.8)` | `playSound('sfx_coin', 0.8 * volume)`, with the `volume` of that `AudioSource` |
| `playOnAwake`, ticked in the editor | nothing plays by itself: `design.md` names each. The constructor of the class plays one whose node is always shown. One whose node is hidden at first, or hides and comes back, is played by the method that shows it: in the original it sounds each time, and rests while it is hidden. `playMusic` for one that loops, and `playSound` for one that does not. `playMusic` has one piece at a time, and the next takes its place: where two went round together, keep one and say so in the ledger. A new scene ends it: `stopMusic()` |
| `audioSource.clip = bgm`, `loop = true`, `play()` | `playMusic('bgm_home', 0.6)`. The same piece goes on when it is asked for again. A piece that began anew in the original: `stopMusic()` before it |
| `pause()`, `stop()`, `volume` | `holdMusic(true)`, `stopMusic()`, `setMusicVolume(0.3)`. A piece that is played only once: `playMusic('bgm_win', 0.6, 0, false)` |
| An effect that goes round until it is stopped, `AudioSource.EventType.ENDED` | `const rain = startSound('sfx_rain', { volume: 0.5, loop: true })`, then `rain.setVolume(0.2)`, `rain.pause()`, `rain.resume()`, `rain.stop()`. `rain.ended` is a promise: true where the sound came to its end, false where it was stopped before. In the original it ends with its node: `root.own(() => rain.stop())` |
| Sounds that the code makes with an `AudioContext` | `addSound('coin', drawSound(0.16, to => blip(to, 880, 0.07)))` once, then `playSound('coin')`: `src/kit/tone.ts` has `drawSound`, and `src/app/sound.ts` the others. `blip` makes the calls of the original on `to`, a context whose time is 0. Where chance gives each its pitch, draw a few and play one of them. Music that is made note by note is one round of it, for `playMusic`. They follow the volume, and are silent while the player is away |

## 5. What to keep, and what Egret 7 cannot do

The skins and `src/kit` already do what Cocos Creator did. Know it all the same, for code written by hand has to agree with it.

| Matter | What Cocos Creator does |
| --- | --- |
| Order in a frame | A finger is heard between two frames. Then come `start` of what is new, every `update`, timers, clips, tweens, every `lateUpdate`, and the drawing. `frame` keeps to that: write no second loop beside it |
| Time | `update` hears how long the last frame took, however long; more than a second counts as 1/60. All goes by the time, whatever the rate |
| Timers | A timer counts from the frame after the one that set it, rings in the first frame in which its time is over, and counts anew from there: what was over is lost |
| Tweens | The first frame shows the start. What is left of a frame goes into the next step. `repeat` of what takes no time happens once less, and each new round begins with a small jerk: both are kept |
| What is hidden | Its `update`, timers, clips and tweens stand still and go on from there. A tween of its `UIOpacity`, or of an object that is no node, goes on |
| Pressing | The uppermost part under the finger that takes touches has it until it is lifted, and the boxes around it hear it too. A button is tapped when the finger is lifted over it. Its pressed look ends as soon as the finger slides off, and is back when it returns. One that is switched off still keeps the finger from what lies under it: hide it to let the finger through |
| Words | The box of a label is 1.26 lines high for one line, and its letters stand a little below the middle. `label` does it so |
| Layouts, edges | They are settled at the end of the frame, so what was put in stood in its place a frame later. Here it does at once |
| Chance | `Math.random` is called by the game and by particles of the engine. `review` gives both games the same numbers, and leaves out what only chance made different |

`game.tween`, `game.every` and `game.text` count and place otherwise. Use them for what is new, not for what is compared.

| Limit of Egret 7 in 2D | What happens beyond it | What helps |
| --- | --- | --- |
| 32 effects or shapes as masks in a frame, 8 in a native app, and 4 inside each other. What is off the screen counts, what is hidden does not | The picture stands still until a frame fits | One effect for a whole group. A `matrix` alone, a shader material, `haloed`, `cutOut` and `look` count for nothing. A `matrix` does count on a node with a shape for a mask or a shader of its own, with something blended or with an effect inside, and when it fades or cuts colours off on anything but one picture |
| 65,536 triangles in a frame, hidden ones too | The same | Paint a still drawing once with `painted`. Take off the stage what is hidden for long |
| 1 GiB of pictures in a frame, 4096 by 4096 in one | The same; a larger one is refused | Use a large atlas whole, there is no need to cut it up. A phone runs short long before 1 GiB: keep on the stage what the scene shows, and see `game.browser.host.getTextureStatus()` |
| Glow 16 | It stays at that | Paint it into the picture |
| A PNG of 8 MiB or 4,096 on an edge | It is refused. JPEG and WebP are made smaller | Cut it into parts |
| A line 1,024 wide | It throws | Fill an area with a hole, as for a curtain with a round hole |

## 6. Easy to get wrong

- **`y` goes down and a turn goes with the clock.** Turn the sign of every `y`, of every angle, of every speed downwards, and of what is compared with them.
- **What the editor had filled in counts, not what the script says.** `speed = 5` in the class may be 8 in the scene. The constant above the skin has it. What a script has in one scene may be another number in the next.
- **An error in `update` of `main.ts`, in `game.after` or in a listener of a node stops the game.** One in what `frame` calls, in a button, a timer, a clip or a tween ends that call alone, as in the original, and the page hears of it.
- **A removed part throws when it is written to.** Give `owner` to a tween of a plain object, tie listeners with `root.own`, and look at `root.isDisposed` after every `await`.
- **Show the game in Wing's window only while it runs.** When the stage reports an error, be it a half-written file or an engine before 7.5.0, Wing repairs the game by itself and may replace `game.mjs` with a small game of its own. That file holds one line, `import './src/main.ts';`. Put it back from Git.
- `setup` in `main.ts` runs again at every change of screen, and nothing of the old screen is left by then.
- What `game.sprite` makes ends with the screen, not with the window that it lies in. In a window write `box.addChild(new Sprite())` and draw into its `graphics`: it ends with the window, and its motions with it.
- A tween does nothing without `.start(tweens)`, and a class hears no `update` without `frame.add`.
- A script that the editor had put on a node runs by itself in the original. Here somebody has to call `new`: look at the list of scripts above each skin.
- Where that list has a button call a method that the script does not have, nothing came of it in the original, unless some code gives the script that method while the game runs. Leave such a button without `onTap`.
- What moves by `centerX` in the skin is moved by `centerX`. Setting `x` or `y` puts a part out of its rule in that direction. One that gets another `width` alone keeps its middle and grows to both sides: for one that grows to the right give its left edge a place, as `x` with `pivot: [0, 0.5]`. `part.place({ centerX: undefined, left: 40 })` changes the rule.
- Setting `value`, `isOn` or `selected` in code calls nothing back.
- **Prepare only pictures the opening scene will show.** Keep `prepareEffects(game)` in the loading screen. Then `prepareFirstPictures` requests up to four distinct texture pages from images already loaded. A refusal stops preparation and leaves uploads to the draw. For your own shaders use `await prepareShaders2D(game, [material])`.
- Effects are measured on the stage. For a scaled node pass its `scale`.
- `touchChildren = false` needs a `hitArea`. An error inside `pointer.observe` is told to the page, as one that nobody caught, and the touch goes on.
- `pixelRatio: sharpness()`, `beforeRender: spareFrame` and `onError` in `main.ts` stay. The first gives the canvas a pixel for each one of the window, as in the original, so that words and pictures lie in the same places. The engine settles that once, and the original did it anew for every window: one on a desk that is made larger or smaller has its pixels again when the page is loaded anew. The second keeps the game in motion where a frame holds more than the engine draws. Without the third nobody can tell why a game has stopped: the player reads only that it can go on.
- The corner (0, 0) is that of the design, and a taller window shows more above and below it. `ui.screen()` and a view without `in` are as large as what the window shows, with its fractions. Where the project fitted both sides of its stage, or neither, `src/app/window.ts` has them as large as the design instead, as Cocos had its canvas, and `game.screen` tells what is seen.
- `followWindow` in `src/app/ui.ts` stays too: with it parts keep fractions of a unit, and the canvas ends at whole pixels, as in the original. Without it all in the middle of something moves by up to half a unit, and words are a little blurred in most windows.
- `wing.slot2d` lets a still picture breathe. Use `picture` or `ui.picture`.
- Do not set `blendSpace: 'linear'`: every translucent edge would change.
- Modules may import each other, but not need each other while they load: a class that extends one from a ring of imports fails before the first screen.

## 7. When it is finished

- Every file in the table of `design.md` is written, or its unit says why not.
- `design/ledger.json` has an answer for every unit and every thing in it, and `review` calls the ledger complete.
- `review` with steps for every way through the game says `same` or `close`, also in a longer or wider window (`--view 720x1560`) and on a phone's screen (`--view 390x844 --density 3`), and you have looked at the pictures of every screen that is `close`.
- No type error, no failed test, no error in the console, no missing file.
- The gallery, `src/skins/all.ts` and unused slots are gone. Wing's own check of the project finds no error: `curl -s -H "$JSON" -d '{}' $WING/projects/sample-game/health/check`. Of what it says about a launch, take what the original had. The tests run there without `assets/` and `design/`.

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

A thing goes by the line of the old file and its kind. `at` names a file of the new game, with a line or `12-30`, or with `#` and some words of the line, which hold no comma: commas stand between several places. `status` is `done`, `changed` or `dropped`. The last two need a `note` that says what a player would notice, and why. A unit that is `dropped` settles everything in it.

A difference on purpose is written in three places: in the ledger as `changed` with its `note`, one line under "Different from the original on purpose" in `design.md`, and the report to the person who asked. If `review` calls a screen, a sound or a value `different` for it, add the reason under `differences` of the ledger by the name in the report, such as `"differences": { "ranking": "The button hides itself again." }`. It then counts as explained and stays in the report. Look at the pictures first: other mistakes on the same screen would hide behind the reason. Examples are a mistake of the original done as it was meant, a feature whose service has closed, a sharper picture. A difference that you did not intend is a mistake: find its cause, and do not write it down as a choice.
