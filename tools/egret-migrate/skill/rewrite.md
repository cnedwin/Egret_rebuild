# Writing the game anew

This is the reference for the work that `egret-migrate rewrite` leaves to you: the behaviour of an Egret 5 game, written for Egret 7 in a project of Wing. `design.md` says what your game needs and in which order; this file says how. The examples come from a small sample game. Names in them, such as `questPanelSkin`, `ic_dust` or `actor-keeper`, stand for those of yours.

Three rules come before all others.

1. **Write genuine Egret 7.** No layer that imitates `egret.*`, `eui.*`, `RES.*` or `dragonBones.*`, no file of the old engine, no `any` to quiet the compiler.
2. **Keep what a player sees, hears and feels.** Places, words, times, sounds, chances and the answer to a finger stay as they were. What is different on purpose is written down (section 7).
3. **Keep places and names.** A new file goes to the place that `design.md` names, nearly always that of the old one. Classes and methods keep their names, and a namespace becomes the modules of its folder. Whoever knows the old code finds everything again, and the two can be read side by side. Only what `src/Main.ts` did goes on in `src/main.ts`: on many disks the two names are one file.

## 1. What is in the project

| Place | What it holds | What is left |
| --- | --- | --- |
| `design.md` | What came over, the files to write in their order, what was left out, what to look at | Read it first |
| `design/original/` | `src/`: the old code as modules. `screens/`: pictures of the running original, each with a `.txt` that names every visible object | For reading only. No code imports it |
| `design/ledger.json` | Every thing that the original does, file by file | Say of each where it went |
| `src/skins/` | Each interface of the original as a function: places, looks, states and motions | Correct what differs from the pictures |
| Own controls in their old places | `createStarBar(ui, options)`, with the look of the old class | Write what they do |
| `src/data/` | Tables, and lists of pictures, borders, groups, fonts, clips and skeletons | Nothing |
| Rules that never touched the engine, `src/sdk/` | The old code as modules | Mend a file that begins with `// @ts-nocheck`; `design.md` says where |
| `src/app/` | The interface, how sharp it is drawn, sounds, skeletons, leaving the game, editing in Wing | Nothing |
| `src/kit/` | Helpers for motion, pictures, effects and skeletons, yours to change | Nothing |
| `src/scenes/` | The loading screen, and a gallery of all interfaces | Give the loading screen its old look. Remove the gallery at the end |
| `assets/`, `slots.json`, `tables.json` | Files as slots under their old resource names, data as tables | Fill the empty slots that `design.md` names |

## 2. Step by step

1. **Look.** Read `design.md` to its end. Look at every picture in `design/original/screens`. The original itself stands in the folder `original/web` that `study` wrote, and runs on any local web server. Opened there, Egret 7 draws its stage. The pictures and `review` show it as its own renderer draws it: where the two differ, go by the pictures. With an empty `js/egret7-classic.js` in a copy of the folder, its own renderer draws in your browser too.
Check both the engine recorded in the project and the one running in Wing. New projects request Engine 7.7.0. Wing 1.9.0 ships with 7.6.0. Select 7.7.0 in Wing and check the generated types before testing. Wing 1.8.0 and 1.8.1 ship with 7.5.0. Use Wing 1.9.0 or newer. The step below that chooses the engine is needed all the same, because it writes `types/`.

2. **Put the folder under Git, let Wing fetch engine 7.7.0, and only then open the project in its window.** The commands below fetch the engine and write `types/`, which the type check needs. The first screen is the gallery: turn it with the arrow keys and compare each interface with its picture.
3. **Write the steps.** A steps file plays the game as a player does, and the same file plays the original and the new game. It finds things by what they show. Write one for each way through the game: the first start, every window, a round won and a round lost, another app and back, coming back with an old save.
4. **Write the common layer**, on which all others stand: words, events, save, sound, the change of screens, windows, short notes, the loading screen, `src/main.ts`. Section 3 has a small one.
5. **Write the files in the order of `design.md`.** Have three things open: the old file, its unit in `design/ledger.json`, and the picture. Go through the old file from top to bottom.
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

`what` is the words that are shown, or `{ text, has, picture, name, class, near, nth }`: `has` is a part of the words, `near` takes the one closest to something else. `query` and `storage`, which the file may export, give both games the same address and the same save, and `--language` gives both the same language of the browser. A file that plays the steps of another one passes them on, or both games begin without a save and look alike for that alone: `export { query, storage } from './veteran.mjs'`. `review.txt` says at the top how each file began. Put `await` in front of every call.

```js
// `player.name` is `old` or `new`. The new game says how it stands with `wing.state({ coins, … })`.
await player.state(
  'coins',
  player.name === 'new' ? () => window.__wingController.runtime.latestState.coins : () => window.game.coins
);
```

**What only a platform gives**, such as the name and picture of a player, is missing in both games while they run offline, and an empty place equals an empty place. `review.txt` names the servers that gave nothing. Give both the same invented answers, with `addInitScript` and `reload` or with `evaluate`, and compare those screens once more.

**Rules with chance in them** get a test as well: play the old rules with fixed seeds, keep the answers in a file under `tests/`, and hold the new rules to them.

**Several Agents.** One writes the common layer alone, and writes down what the others may call. Then each takes folders, a screen with its windows and controls, not layers. Every folder has an `index.ts` that registers its screens and windows by name, so that nobody waits for the code of another. Every file has one owner. What is missing in the common layer is asked of its owner. Each keeps the ledger of its own files, and one puts the parts together. One browser runs at a time on a computer, or the times are wrong.

## 3. A common layer that works

These modules run as they stand; only the screen `battle` is left out. Take them as a start, and give them the names that the old game has for the same things.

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

A screen, a window, and a rule with its test:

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

Set `NEXT` in `src/scenes/loading.ts` and update `FIRST_PICTURES` in `src/data/pictures.ts` for the new opening scene. Replace the asynchronous loading block with the following code. Keep the existing `part`. Wait for skeletons, images and shaders before preparing textures.

```ts
part = 0;
void Promise.all([loadGroup('first', share => (part = share * 0.9)), prepareEffects(game)])
  .then(() => prepareFirstPictures(game, ui, FIRST_PICTURES))
  .then(() => (part = 1));
```

### What Wing asks of a project

| Rule | Code |
| --- | --- |
| Every file is a slot, asked for by its name. A path breaks in some exports. A new file needs an entry in `slots.json` and the same one in `wing.game.json` | `wing.asset('ic_dust')` |
| Numbers and words stand in tables, where a creator changes them. `{0}` in a word is filled in | `readConfig(wing).quests_json`, `wing.text('quest_got', { 0: 50 })` |
| Words that stood in the code | rows of `strings` in `tables.json`: `{ "strings": [{ "id": "quest_got", "en": "{0} got", "zh": "获得 {0}" }] }` |
| Numbers that stood in the code | `wing.tune('rate')`, with `{ "schemaVersion": 1, "parameters": [{ "key": "rate", "label": "Milliseconds a turn", "value": 35, "min": 10, "max": 100, "step": 1 }] }` in `tuning.json` |
| A screen has no pause menu of Wing's, and the first one brings its own settings | `wing.scenes.register('map', { pause: false, front: { customControls: true }, setup() {} })` |
| `setup` of a screen that shows progress returns at once, and `update` follows: nothing moves while it waits | `wing.scenes.register('loading', { pause: false, setup() {}, update(seconds) {} })` |
| `goto` takes nothing along and clears the stage. Keep in a module what the next screen has to know | `void wing.scenes.goto('map')` |
| What ends with a screen is given to its scope | `wing.scenes.scope.use({ dispose: stop })` |
| The save has a version, and steps from older ones | `wing.progress.configure({ version: 2, migrations: { 1: old => old } })` |
| Volumes and language are Wing's, also when the window is yours. Write your words again when the language changes | `wing.settings.set({ language: 'en' })`, `wing.settings.onChange(draw, { signal: wing.scenes.scope.signal })` |
| Music goes on from screen to screen. Effects are read ahead with their group; any other is heard as soon as it has come. No slot of music ends in `-bgm` when there are several | `playMusic('bgm_home_wav', 0.6)`, `playSound('sfx_coin_wav')`, `await loadSounds(GROUPS.first.sounds)` |
| Only where the original listens for the back key or Escape: they close what is open. Where it does not, write nothing, and they do nothing, as before | `wing.pause.back(() => popups.back())` |
| Leaving the game is told by one function, on the web and in mini games | `whenAway(wing.scenes.scope, done, draw)` |
| Wing and the tests read how the game stands | `wing.state({ scene: 'battle', wave: 3, outcome: 'playing' })` |
| A view with a name can be changed in Wing's editor. The names of views and parts stay, for the changes are kept under them in `layout.json` | `ui.view(homeSkin, { name: 'Home' })` |
| Code imports code, with the extension. An `import` of a `.json` breaks the build | `import type { Quest } from './data/config.ts'` |

## 4. From the old code to the new

`game`, `wing` and `ui` are those of `GM`. `node` is a picture, `box` a sprite that holds things, `art` a loaded picture, `ui.pictures.art('light_png')`.

### Structure, resources, words

| Egret 5 | Egret 7 |
| --- | --- |
| `Main`, `LoadingUI` | `src/main.ts`, `src/scenes/loading.ts` |
| A scene manager that adds and removes sprites | `goTo('map')` of section 3 |
| A panel manager, `BasePanel` | `openPanel('QuestPanel', questPanelSkin)`, or `popups.open({ width: 540 })` for a window written by hand |
| `EventDispatcher`, an event centre | `on('dust', draw)`, `emit('dust', 5)` |
| `X.instance`, static classes | a module that exports one object |
| `namespace`, `reference`, the order in `tsconfig.json` | `import` and `export` |
| `enum`, parameter properties | fine in the game. A module that a test loads has none: Node only takes types away |
| `RES.loadGroup('battle')`, `GROUP_PROGRESS`, `PromiseTaskReporter` | `await loadGroup('battle', share => {})`, with a share from 0 to 1 |
| `RES.createGroup('mine', names)`, `destroyRes` | `await ui.load(names)`. What was loaded stays until the game ends, and is not given back |
| `RES.hasRes('light_png')` | `wing.asset('light_png') !== null` |
| `RES.getRes('light_png')`, `getResAsync` | `ui.pictures.art('light_png')` after `await ui.load('light_png')` |
| `SpriteSheet`, `getTexture('coin')` | each part of a sheet has a name of its own: `ui.pictures.art('coin')`. A sheet of more than 1000 parts stays whole, and `design.md` names it. To cut a part from a picture: `const { x, y } = art.value.sourceRect; node.sourceRect = { x: x + 16, y, width: 16, height: 16 }` |
| `RES.getRes('quests_json')` | `readConfig(wing).quests_json` |
| `RES.getResByUrl(url)`, `egret.ImageLoader`, a picture from elsewhere | `await game.browser.loadTexture(url)` |
| A file read while the game runs | `await readFile(wing.asset('notice_json')!, 'json')` of `src/kit/files.ts`. When the network of a phone is gone it asks again for a quarter of a minute, and for as long as the phone itself says that it has none. In an installed game what the package lacks is told at once. So do `ui.load`, `loadSounds`, `loadRig` and `loadTiles`: write no retry of your own |
| `egret.localStorage` | `SaveData` of section 3; `wing.save.set('best', 12)` for one value |
| `HttpRequest`, `URLLoader`, `URLRequest`, `URLVariables` | `const reply = await fetch(url, { method: 'POST', body: new URLSearchParams({ id: '2' }) })`, then `await reply.json()`. JSON needs `headers: { 'Content-Type': 'application/json' }`. A 404 throws nothing: look at `reply.ok`. From Wing 1.8.0 the same in a mini game, whose domains you register on the console of the platform, and in a native package, which needs `"servers": ["https://…", "wss://…"]` in `release.json` |
| `egret.WebSocket`, `TYPE_BINARY` | `const socket = new WebSocket(url)`, `socket.binaryType = 'arraybuffer'`, `socket.onmessage = ({ data }) => {}`, `socket.send(bytes)`. The same in a mini game and in a native package, by the rules of `fetch` |
| `ByteArray` | `const view = new DataView(buffer)`, `view.getInt32(0)`, with the high byte first as before. `readUTF()`: `getUint16(at)` says how many bytes follow, for `new TextDecoder().decode(bytes)` |
| `egret.XML.parse(text)` | `new DOMParser().parseFromString(text, 'text/xml')`. A mini game and a native package have none: turn the XML into JSON beforehand |
| `Capabilities.language`, `os`, `runtimeType` | `navigator.language`, `/Android/.test(navigator.userAgent)`, which in a native app names Android, iOS, HarmonyOS or Desktop, `'wx' in window` |
| `DeviceOrientation`, `Motion`, `Geolocation` | `window.addEventListener('deviceorientation', ({ beta, gamma }) => {})`, `window.addEventListener('devicemotion', event => {})`, `navigator.geolocation.watchPosition(({ coords }) => {}, error => {})`. The same in a mini game and in a native package. A computer has none of them, nor has an iPad `navigator.vibrate`: ask first, as in `navigator.vibrate?.(60)`, and give the game another way |
| `Point.distance(a, b)`, `Rectangle` | `Math.hypot(a.x - b.x, a.y - b.y)`, plain objects |
| `egret.getDefinitionByName(name)`, `getQualifiedClassName(view)` | `const VIEWS = { BattleView: openBattle }`, then `VIEWS[name]()`; `view.name = 'BattleView'` |
| `egret.getOption('seed')` | `new URLSearchParams(location.search).get('seed')` |
| `egret.lifecycle.onPause`, `DEACTIVATE` | `whenAway(wing.scenes.scope, done, draw, { blur: true })`. Without `blur`, another window in front does not count |
| `egret.ticker.pause()` there, as in the template of Egret 5 | `whenAway(game.scope, () => holdTime(game, true), () => holdTime(game, false), { blur: true })`, once in `main.ts`. What moves stands still, and makes up for the whole time when the player is back. Without it Egret 7 leaves that time out. `update` goes on while only another window is in front: stop the rules that run there yourself |
| `window.platform`, `wx.*`, scripts of an SDK | the module that held them, with the same calls: `src/Platform.ts`, `src/sdk/`. Always write `window.platform`, and `window.innerWidth`, `window.devicePixelRatio`: a mini game does not find them without `window` |
| `platform.openDataContext.createDisplayObject(null, w, h)`, `postMessage(data)` | `const board = showSharedCanvas(game, { in: box, message: data, free: [btnClose] })` of `src/kit/shared-canvas.ts`, with the message that opens the ranking; `board.post(data)` for any other, and `postToSharedCanvas(data)` for what is sent before that. More below this table |
| `ExternalInterface` | `src/Platform.ts` too; name in `design.md` what the app around the game has to offer |

**The ranking of friends** in WeChat is drawn by a second program, the open data domain, onto the shared canvas. The game may put that canvas on the screen and may not read it, so no texture of the engine can hold it. When the sources use it, `rewrite` adds `src/kit/shared-canvas.ts`, and `src/main.ts` has the line `onFrameTiming: drawSharedCanvas`. Without that line nothing is drawn, and the console says so.

- `message` is what has the ranking drawn. `showSharedCanvas` gives the canvas as many pixels as its place has on the screen, and then sends it. When the window or the part changes its size, the canvas follows, which empties it, and the message is sent once more. Until then the last picture is shown whole, and nothing is stretched. Any other message that has something drawn comes after the call: sent sooner, what it had drawn is gone.
- So the program has to draw at every one of these messages, by the size that `sharedCanvas` has then. The one of Egret 5's template measures once and draws once. In its `open`, measure again and mark it for drawing: `hasCreateScene = createScene(); renderDirty = true;`. The check of a mini game in Wing says when a program does not draw again.
- What the program has to hear before the ranking opens goes to it with `postToSharedCanvas(data)`. The one of Egret 5's template loads its pictures at `{ command: 'loadRes' }`, and draws nothing without them. When the program knows that message, `rewrite` has `src/main.ts` send it at its start. Keep that line.
- `board.post({ command: 'close' })` sends any other message. The ranking ends with its part, or with `board.dispose()`.
- It covers whatever the game draws in its place, except the parts in `free`: `{ part: btnClose, radius: 40 }` for one with round corners. Hide its part before a window or a toast opens above it.
- An old program is mostly laid out for the whole stage, and its own buttons are found as if its canvas filled the window. Show such a one on a part as large as the screen, as the original did.
- Leave `sharedCanvasMode` at its default. With `screenCanvas` WeChat shows the canvas by itself, and the game cannot draw it.
- A browser has no such canvas: the console says so once, and the game goes on. To see the place of the ranking there, pass any other canvas as `canvas`.

**The second program** is in `minigame/openDataContext/`, as it was in the original, and `design.md` says from where. `rewrite` looks in `<project>_wxgame` beside the project, or in `<project>_ttgame`, then in the project, then in the other projects for WeChat beside it. A program from one of those may belong to another game, and `design.md` asks you to check. `--open-data-context <folder>` names another one. When no source shows a ranking, none is taken, and `design.md` says which one stands there. When the sources show one and no program is found, a simple one is put there. It lists the friends by what they have under the key `score`, which the game saves with `wx.setUserCloudStorage({ KVDataList: [{ key: 'score', value: String(score) }] })`, and it hears `{ command: 'open', key, title }`, `next`, `previous` and `close`.

- The platform runs this program apart from the game, so the game does not import it, and it does not become TypeScript. `index.js` is its entry. Its pictures lie in the same folder and are named from the root of the package: `openDataContext/icon.png`.
- Wing packs it: every WeChat and Douyin mini game that Wing exports, previews, uploads or checks has the folder at its root, in the main package, and names it in `game.json`. Do not copy it in by hand.
- What a platform does not run stops the export, with the file and the line: a syntax error, `window`, `wx.request`, a canvas other than 2D. The check of a mini game then runs the program, sends it messages and tells of its errors.
- What friends see is known on a phone alone. Try it there with friends who have played. The simple program asks Douyin for friends by the name `getCloudStorageByRelation`; check that in the current documents of Douyin first.

### Interface

The skins are converted. This is for the code that works with their parts. [Skin UI](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/skin-ui.md) describes every part, option and touch; `types/egret/egret2d.ambient.d.ts` has the declarations.

| Egret 5 | Egret 7 |
| --- | --- |
| `Group`, `Component`, `skinName` | `ui.box({ in: root })`, `ui.view(homeSkin, { name: 'Home' })` |
| `childrenCreated`, `partAdded`, `CREATION_COMPLETE` | the lines after `openPanel(...)` or `ui.view(...)`: every part is there at once |
| `new eui.Button()` in code | `ui.button({ in: root, text: 'Go' })`, which wears what the old theme gave to buttons (`src/skins/theme.ts`), or a `skin` of its own: `skin: buttonSubSkin`. A control that the theme does not dress wears a plain look of the engine |
| `Image.source` | `icon.set({ picture: 'ic_dust' })`, and `ui.picture({ in: root, picture: 'panel_bg' })` for a new one |
| `Label.text`, `textFlow`, `HtmlTextParser` | `label.text = 'Hello'`, `label.set({ text: textRuns('<b>Hello</b>'), onLink: draw })` |
| `BitmapLabel` | `digits.text = 12` |
| `new eui.Rect()` in code | `ui.shape({ in: root, width: 80, height: 60, color: 0xff8844, radius: 12 })` |
| `Button`, `TOUCH_TAP`, `enabled` | `button.onTap = draw`, `button.text = 'Go'`, `button.enabled = false` |
| `CheckBox`, `ToggleSwitch`, `ToggleButton`, `CHANGE` | `toggle.isOn = true`, `toggle.onChange = isOn => {}` |
| `RadioButton`, `RadioButtonGroup` | `ui.group('language').value = 'en'`, `ui.group('language').onChange = value => {}` |
| `HSlider`, `VSlider`, `CHANGE_END` | `slider.value = 40`, `slider.onChange = value => {}`, `slider.onEnd = value => {}` |
| `ProgressBar`, `labelFunction`, `slideDuration` | `bar.value = 40`, `words: (value, max) => value + '/' + max`, `seconds: 0.2` |
| `Scroller`, `viewport.scrollV`, `scrollPolicyH` | `scroll.scrollY = 0`, `scroll.scrollTo({ y: 300 }, 0.3)`, `horizontal: false` |
| `egret.ScrollView`, `setContent(list)`, `setScrollTop(300, 200)` | `const scroll = ui.scroll({ in: root, width: 200, height: 300 })`, `ui.box({ in: scroll, width: 200, height: 900 }).addChild(list)`, `scroll.scrollTo({ y: 300 }, 0.2)` |
| `List`, `dataProvider`, `ArrayCollection` | `list.items = items`, `list.splice(0, 1)`, `list.refresh(2)` |
| `ItemRenderer`, `dataChanged` | `update(item)` in the skin of the row, and `list.fill(items, { onShow: ({ parts }, item) => parts.look(item.ready ? 'ready' : 'doing') })` |
| `ITEM_TAP`, `CHANGE`, `selectedIndex` | `list.fill(items, { onTap: (item, index, onButton) => {}, onSelect: index => {} })`, `list.selected = 0` |
| `itemRendererFunction` | `itemFor: item => RowSkin` |
| `TabBar` with `ViewStack` | `tabs.pages = pages`, `pages.selected = 1` |
| `TextInput`, `EditableText`, `restrict`, `FOCUS_OUT` | `input.text = 'Mango'`, `maxLength: 8`, `restrict: '0-9'`, `input.onBlur = value => {}`. In code: `ui.input({ in: root })`, or `ui.field({ in: root })` without a frame |
| `TweenGroup.play()`, `play(0)`, `stop()` | `void motion.play()`, which always starts over with the parts as they were at first; `motion.stop()` |
| `currentState = 'ready'` | the function that the skin gives back, `look` or `show`: `parts.look('ready')`. It writes every state in full |
| `{data.name}`, `Binding`, `Watcher` | write the value where it changes: `update(data)` of the skin, `root.own(on('dust', draw))` |
| `left`, `horizontalCenter`, `percentWidth` | `left: 16`, `centerX: 0`, `width: '50%'`, later `part.place({ left: 40 })` |
| `HorizontalLayout`, `VerticalLayout`, `TileLayout` | `layout: 'row'`, `layout: 'column'`, `layout: 'grid'`, `gap: 6`: the old gap was 6 unless given, the new one is 0 |
| `includeInLayout = false`; hidden, and without room | `loose: true`; `collapse: true` |
| `measuredWidth`, `validateNow()`, `RESIZE` | `part.area.width`, `part.onSize(draw)` |
| `TweenGroup.pause()`, `play()` again | `motion.pause()`, `motion.resume()` |
| `touchThrough = false`; groups, pictures and words that keep the finger from what lies below | `part.solid = true`. Without it only controls do |
| A window that is dragged | the code after this table |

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

### Pictures, drawings, filters, masks

| Egret 5 | Egret 7 |
| --- | --- |
| `new egret.Bitmap(texture)` | `picture(game, { art, x: 40, y: 60, layer: box })` |
| `anchorOffsetX`, `skewX`, `getBounds()`, `localToGlobal()`, `getChildByName()`, `setChildIndex()`, `beginGradientFill()` | the same. `swapChildren` is two calls of `setChildIndex`. One exception: a part of eui that stood by `left`, `right` or `horizontalCenter`, or in a layout such as `HorizontalLayout`, stayed where it was when only its `anchorOffsetX` changed, because eui laid it out again in the same frame and made up for it. Here it does move aside. Leave out a shake that the original never showed |
| `hitTestPoint(x, y)` | `const at = node.globalToLocal(x, y)`, and compare it with `node.getBounds()` |
| `removeChild(node)`, `removeChildren()`, `REMOVED_FROM_STAGE` | `node.dispose()`: what lies in it, its listeners and its motions end with it. `removeChild` only takes it off, to be put back later, and its motions go on. What else has to end with a part: `part.own(done)` |
| `bitmap.texture = other`, `width`, `height` | `node.textureLease = art; resize(node, 96, 96)` |
| `scale9Grid` of x, y, w, h | Borders with fixed numbers are in `SLICES` already, and `ui.picture` uses them by itself; `design.md` names those that could not be read. Outside of `ui`: `sliced(game, { art, width: 300, height: 90, insets: { left: 24, top: 24, right: 24, bottom: 24 } })`. Right is the width of the picture − x − w |
| `fillMode = 'repeat'` | `tiled(game, { art, width: 720, height: 64 })` |
| `Shape`, `graphics` | `game.sprite(g => g.beginFill(0x120e30, 0.7).drawRect(0, 0, 100, 40).endFill(), box)` |
| Circles, curves | the same calls with `shape.graphics.smoothing = 0.5`, or their edges are hard. It is counted in units of the node: one that is shown smaller needs more |
| `drawArc` | Egret 5 began a new outline where the arc begins, unless the pen was there. Egret 7 draws a line to it. A sector is `moveTo(r, r).drawArc(r, r, r, from, to).lineTo(r, r)` |
| `drawRoundRect` | `roundBox(shape.graphics.beginFill(0xffb84d), 0, 0, 200, 60, 24).endFill()` |
| `blendMode = 'add'` | `node.sharedMaterial = look({ blend: 'add' })` |
| Colouring with a `ColorMatrixFilter` | `node.sharedMaterial = look({ tint: 0xff8a5c })` |
| Grey, or any other matrix | `setEffect(box, { matrix: GRAY })`, with the same 20 numbers as before. Any number of them costs next to nothing and counts for no effect. Do not compute a grey picture pixel by pixel, nor keep a second set of grey ones |
| `GlowFilter`, `DropShadowFilter` on a still picture | `await haloed(game, art, { color: 0xff9a3c, blur: 18, strength: 2 })` |
| The same on what moves inside | `setEffect(box, { halo: { color: 0xff9a3c, blur: 18 } })` |
| `BlurFilter(4, 4)`, `BlurFilter(16, 0)` | `setEffect(box, { blur: 4 })`, `setEffect(box, { blur: 16, blurY: 0 })`. The blurred ground of a window is taken once, as below |
| `filters = null` | `setEffect(box)` |
| `matrix.append(…)`, `matrix.prepend(…)` | they have changed places: write `prepend` for the old `append`, and `append` for the old `prepend` |
| `scrollRect`, a rectangle as `mask` | `box.clipRect = { x: 0, y: 0, width: 300, height: 200 }` |
| A shape as `mask` of a picture | `cutOut(game, { art, width: 90, height: 90, layer: box, draw: g => g.drawCircle(45, 45, 44) })`. The edge it cuts is a stair of pixels: cover it with a ring |
| A shape as `mask` of a group | `box.mask = shape` |
| `cacheAsBitmap` | leave it out. For a group that fades as one: `setEffect(box, { alpha: 0.5 })` |
| `RenderTexture.drawToTexture` | `await game.browser.textureFromCanvas(await photograph(game, box, { width: 200, height: 180 }))`, which may take a second or more in a native export. With `blur: 8` it is blurred as it is taken, which costs nothing later and fits into a frame of any window. That is for a picture taken once; for one drawn again and again see the next row |
| A `RenderTexture` or `BitmapData` that changes again and again: a small map, a drawing, a scratch card | Make one, `const map = await game.browser.createWritableTexture(256, 256)`, and show it as the picture `map as unknown as Art` (`Art` is a type of `src/kit/picture.ts`). Then write only what changed: `map.value.write({ x, y, width: 16, height: 16 }, pixels)`, straight RGBA. Do not make a new one each time |
| A flash, a shine, a dissolve, water, a running outline, which the original made of clips, copies of a picture or counted pixels | A shader: the material of `createShaderMaterial2D` is drawn with the picture, the filter of `createShaderFilter2D` works on a group. The card `custom-shaders` of the engine's guide has thirteen that are ready. No clip in its place, and no pixels counted in every frame |
| `CustomFilter` | `box.filters = [createSweepFilter()]` from `src/shaders/`, which holds the source as it was, and `advanceSweep(filter, seconds)` in every frame. No still picture and no clip in its place: `review` refuses what does not move. One that is not there: `box.filters = [new CustomFilter(vertex, fragment, { uTime: 0 })]` from `@egret/2d`, both sources copied as they are, and in every frame `filter.uniforms.uTime = seconds` |
| `TextField`, `BitmapText` in the world | `ui.label({ in: box, text: 'Hello', size: 24 })`, `ui.digits({ in: box, text: 12, font: 'num_dmg_fnt' })` |

### Time, motion, touch

| Egret 5 | Egret 7 |
| --- | --- |
| `Tween.get(node).to({ x: 9 }, 300, Ease.backOut).wait(200).call(done)` | `move(game, node, [{ to: { x: 9 }, seconds: 0.3, ease: 'backOut' }, { wait: 0.2 }, { call: done }])` |
| `Ease.getPowOut(4)`, `Ease.getBackOut(3)` | a function: `ease: t => 1 - (1 - t) ** 4`, `ease: t => 1 + (t - 1) ** 2 * (4 * (t - 1) + 3)` |
| `Tween.get(node, { loop: true })`; the last argument `true` | `move(game, node, [{ to: { alpha: 0 }, seconds: 1 }], { loop: true })`; `replace: true` |
| A tween of `left`, `bottom` or a number of your own | `move(game, PLAIN, [{ to: { x: 40 }, seconds: 0.3 }], { owner: part, onChange: () => part.place({ left: PLAIN.x }) })` |
| `Tween.removeTweens(node)`, `pauseTweens` | `stopMoves(game, node)`, `move(game, node, []).paused = true` |
| `new Timer(1000, 3)` | `repeat(game, { seconds: 1, times: 3, owner: box, call: count => {} })` |
| `egret.setTimeout` | `repeat(game, { seconds: 0.5, times: 1, owner: box, call: draw })` |
| `setInterval`, `setTimeout` of the browser | not `repeat`, which goes by the pictures of the screen, 60 a second: an interval of 35 ms becomes 50. Steps of `Math.floor(ms)` milliseconds in `update`, as in the code after this table |
| `ENTER_FRAME`, `startTick`, `callLater` | `update(seconds)` of the screen, and its end |
| `stage.frameRate`, `data-frame-rate` | `frameRate` in `src/stage.ts`, and `game.frameRate = 30` at any time. It says how often the game is drawn at most, and changes no speed: `move`, `repeat` and `clip` still go 60 times a second. What the old game counted in frames is done in steps as long as its frames; the code after this table shows how |
| `egret.getTimer()` | `timer(game)` of `src/kit/motion.ts`, in whole milliseconds as before; when a finger comes between two frames it tells that moment. `game.time * 1000` has parts of a millisecond, and what the old code added up from frame to frame then happens a frame later now and then |
| `MovieClip`, `gotoAndPlay('burst', 1)` | `clip(game, { file: CLIPS.mc_fog_json, name: 'fog', art, layer: box, onEnd: done }).play('burst', 1)` |
| `FRAME_LABEL`, `LOOP_COMPLETE`, `gotoAndStop(3)`, `frameRate` | `onLabel: name => {}`, `onLap: draw`, `mc.stop(3)`, `mc.rate = 10`. `mc.frame` and `mc.frames` tell where it is |
| `particle.GravityParticleSystem`, `tiled.TMXTilemap` | the next part, “Particles and maps of Tiled” |
| Particles that no file describes | `createParticleEmitter({ texture: art, maxParticles: 60, rate: 30, lifetime: [0.4, 0.8], speed: [40, 90] })`, `box.addChild(sparks.display)`, `sparks.update(seconds)` |
| `egret.ticker.pause()`, `resume()` | `game.pause()`, `game.resume()`. A page in the background stands still by itself |
| `egret.Video` | `const film = game.scope.use(createBrowserVideo({ assets: game.engine.assets, src: wing.asset('intro_mp4')! }))`, `box.addChild(film.display)`, `void film.play()`, `film.onEnded(done)`, and in `update`: `void film.update()`. It makes no sound unless `muted: false`. A mini game and a native package have no video |
| `addEventListener(TOUCH_TAP, f, this)` | `game.onTap(node, draw)`. Buttons and rows have an `onTap` of their own |
| `TOUCH_BEGIN`, `TOUCH_MOVE`, `TOUCH_END`, `TOUCH_RELEASE_OUTSIDE`, `TOUCH_CANCEL` | `node.touchEnabled = true`, `node.on(pointer.events.begin, ({ payload }) => {})`. What follows goes to the thing that was pressed: `move`, then `end`, also outside of it, or `cancel` |
| `stageX`, `localX`, `touchPointID` | `payload.globalX`, `box.globalToLocal(x, y)`, `payload.session` |
| A listener on the stage | `pointer.observe(({ kind, contact }) => {})` |
| `touchEnabled = false` for a whole group | `box.touchEnabled = false; box.touchChildren = false` |
| A group that is touched as one | `box.touchEnabled = true; box.touchChildren = false; box.hitArea = { x: 0, y: 0, width: 300, height: 80 }` |
| Two fingers, `GestureManager`; dragging into a slot | `game.gestures(box, { pinch: ({ scale }) => {}, doubleTap: done, hold: done, swipe: ({ direction }) => {} })`; `game.dragAndDrop()`. `scale` counts from where the fingers began, and `dScale` did from the last event |
| `mouse.MouseEvent.ROLL_OVER`, `MOUSE_MOVE`, `MOUSE_WHEEL`, `setButtonMode` | in `update`: `game.pointer.over(node)`, `game.pointer.x`, `game.pointer.wheel`, `game.canvas.style.cursor = 'pointer'` |

A rule that has to come out the same on every computer runs in steps of one length, apart from the drawing:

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

### Particles and maps of Tiled

`rewrite` brings over the files of the particle editor, in `src/data/particles.ts`, and the `.tmx` maps, each as a slot. `src/kit/particles.ts` and `src/kit/tilemap.ts` show them as the old libraries did.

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

| Egret 5 | Egret 7 |
| --- | --- |
| `start(1500)`, `Event.COMPLETE` | `fire.start(1.5)`, in seconds; `onEnd: done` |
| `emitterX`, `gravityY`, `maxParticles`, `startSize` and the like | the same names, in milliseconds and degrees as in the file |
| `changeTexture(texture)` | `fire.art = art` |
| `getLayers()`, `getObjects()` | `cave.layers`, `cave.layer('marks').objects` |
| `getTileId(x, y)`, for a place on the map | `cave.cellAt(x, y)`, then `cave.layer('floor').at(column, row)` |
| `setTile(3, 4, 12)`, `clearTile(3, 4)` | `cave.layer('floor').set(3, 4, 12)`, `cave.layer('floor').set(3, 4, 0)` |
| `getTile(3, 4).properties` | `cave.tileOf(cave.layer('floor').at(3, 4)).properties`. What Tiled calls `int` or `bool` is a number or a yes or no, and no longer a word |
| `showHideBackground(true)` | a rectangle of your own under the map, in `cave.file.backgroundcolor` |

A map comes over in the JSON form of Tiled. The property `slot` in it says which picture is meant. As before, a group of layers is not shown, and the offset of a layer has no effect. Where the margin and the spacing of a tileset differ, its tiles are cut as in Tiled, which Egret 5 did not do. Some 30,000 tiles can be seen at once.

### Skeletons and sound

| Egret 5 | Egret 7 |
| --- | --- |
| `factory.buildArmatureDisplay('keeper')` | `box.addChild(cast.add(new Actor(rigOf('actor-keeper'))))`. Nothing moves without `cast.update(seconds)` |
| `animation.play('walk')`, `play('hurt', 1)` | `hero.play('walk')`, `hero.play('hurt', { times: 1, then: 'walk' })` |
| `fadeIn('walk', 0.2)`; on some bones only | `hero.play('walk', { fade: 0.2 })`; `hero.overlay('arm', 'wave', { bones: ['arm_r'] })` |
| `gotoAndStopByProgress('attack', 0.5)` | `hero.hold('attack', 0.5)` |
| `timeScale`, for one or for all | `hero.speed = 1.5`, `cast.speed = 2`, `cast.paused = true` |
| `slot.displayIndex = 1`, `= -1` | `hero.show('hat', 1, { lasts: false })`, `hero.show('hat', null, { lasts: false })`: until a clip turns the slot to another picture |
| The same after `slot.displayController = 'none'` | `hero.show('hat', 1)`: through all clips |
| `slot.display = node` | `hero.attach(spark, 'fx')` |
| `bone.offset`, `invalidUpdate()`, `bone.global` | `hero.nudge('head', { rotation: 10 })`, in degrees; `hero.bone('head')` |
| `FRAME_EVENT`, `LOOP_COMPLETE`, `COMPLETE` | `hero.onEvent(({ name }) => {})`, `hero.onLoop(done)`, `hero.onEnd(done)` |
| `SOUND_EVENT`, for the sounds in the clips | `cast.onSound(({ name }) => playSound(name + '_mp3'))`, once for all figures |
| An action in a clip that plays another one | nothing: the actor does so by itself |
| `armature.containsPoint(x, y)`, `intersectsSegment(0, 0, 90, 40)` | the same two on `hero`, for the areas that were drawn to be hit. They always go with their bones |
| IK, path constraints, surfaces | worked into the keys. To change a motion, move the bones and meshes themselves |
| A colour filter on the figure | `hero.paint(0xff8080)` |
| `getTextureDisplay('hat_b')` | `hero.rig.picture('hat_b')` |
| `sound.play(0, 1)`, `channel.volume` | `playSound('sfx_coin_wav', 0.8)` |
| Music, `play(12, 0)`, `channel.position` | `playMusic('bgm_home_wav', 0.6, 12)`, `musicTime()`; `setMusicVolume(0.3)`, `holdMusic(true)`, `stopMusic()` |
| `SOUND_COMPLETE`, to begin the music again | nothing: `playMusic` goes round by itself |
| An effect that goes round until `channel.stop()`, `SOUND_COMPLETE` of an effect | `const rain = startSound('sfx_rain_wav', { volume: 0.5, loop: true })`, then `rain.setVolume(0.2)`, `rain.pause()`, `rain.resume()`, `rain.stop()`. `rain.ended` is a promise: true where the sound came to its end, false where it was stopped before |

## 5. What to keep, and what Egret 7 cannot do

The skins and `src/kit` already do what Egret 5 did. Know it all the same, for code written by hand has to agree with it.

| Matter | What Egret 5 does |
| --- | --- |
| Time | Tweens count whole milliseconds and begin to move in the next frame. A loop shows its end, then its first values. Of two tweens on one number, the older has the last word |
| Timers and tweens | They go by the pictures of the screen, 60 a second, also in a game that is drawn 30 times, so twice in one of its frames. A timer counts from its last call: 36 ms are three pictures, or 50 ms |
| Figures | A clip stands on its first pose in the frame in which it begins, and moves from the next picture of the screen on, by whole milliseconds. `cast.update(seconds)` sees to that wherever it stands in `update` |
| Order in a frame, in the new game | `move`, then `repeat` and `clip`, then `game.after`, then `update`, then the drawing |
| Lines of words | A line is as high as its largest letters. A centred line starts at a whole number. Where a height is given, a line whose middle lies outside is left out. From 5.4 on no line begins with a digit. Before, it may: for such a game `src/app/ui.ts` gives `neverFirst` |
| Pressing | Down and up on the same thing is a tap, wherever the finger was between. The look stays pressed until the finger is lifted, also when it has slid away. A row and the button in it both hear the tap: `onButton` tells them apart |
| Scrolling | Begins after 5 units, goes half as fast beyond the end and springs back in 0.3 s. A press stops it, and without a movement still taps the row. A list of Egret 5 let go of a finger that left it. Here it follows on, which is better and stays so |
| Bars and sliders | A bar takes 0.5 s for its whole range and stops at whole numbers; `step: 0` lets it stop anywhere. When a new value came while it still ran, it jumped to the one before first. So a bar that is set in every frame, such as one for time, simply follows: give it `seconds: 0`. A press on the track of a slider lets the thumb glide there |
| Lists | A new `dataProvider` goes to the top, so set `scroll.scrollY = 0`; `replaceAll` stays where it was. A pressed row stays pressed wherever the finger goes, until the list scrolls. Rows are used again for other items: write everything in `onShow`, also what is usual |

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

- **An error in `update`, in `game.after` or in a listener of a node stops the game.** One in a button, a list or a motion of `src/kit` ends that call alone, as in Egret 5, and the page hears of it.
- **A removed node throws when it is written to.** Give `owner` to a `repeat` and to a `move` of a plain object, tie listeners with `part.own`, and look at `root.isDisposed` after every `await`.
- **Show the game in Wing's window only while it runs.** When the stage reports an error, be it a half-written file or an engine before 7.5.0, Wing repairs the game by itself and may replace `game.mjs` with a small game of its own. That file holds one line, `import './src/main.ts';`. Put it back from Git.
- `setup` in `main.ts` runs again at every change of screen, and nothing of the old screen is left by then.
- What `game.sprite` makes ends with the screen, not with the window that it lies in. In a window write `box.addChild(new Sprite())` and draw into its `graphics`: it ends with the window, and its motions with it.
- Rows are used again: a listener added in `onShow` is added once more each time. Set the `onTap` of a button there, or use that of the list. Take away what you put into the row the last time.
- Words written in `onShow` have their new size only after it. Place what stands beside them with `centerX`, `centerY` or a row, or in `part.onSize(draw)`, and not from `part.area.width`.
- Setting `x`, `y` or `width` puts a part out of its rule in that direction. `part.place({ left: 40 })` changes the rule.
- Setting `value`, `isOn` or `selected` in code calls nothing back.
- Give additive blending through `look`, not through `node.blendMode`. It does not work on a node with an effect.
- Egret 5 masks first and filters then, Egret 7 the other way round: put the mask on an inner node and the effect on an outer one.
- Egret 5 painted a group at twice its size before a shader drew it, which left it a little blurred on an ordinary screen. Egret 7 draws it sharp. Do not copy the blur.
- **Prepare only pictures the opening scene will show.** Keep `prepareEffects(game)` in the loading screen. Then `prepareFirstPictures` requests up to four distinct texture pages from images already loaded. A refusal stops preparation and leaves uploads to the draw. For your own shaders use `await prepareShaders2D(game, [material])`.
- Effects are measured on the stage. For a scaled node pass its `scale`.
- `touchChildren = false` needs a `hitArea`. An error inside `pointer.observe` is told to the page, as one that nobody caught, and the touch goes on.
- Words changed in `update` are drawn a frame later. Numbers that roll are `ui.digits`.
- `pixelRatio: sharpness()`, `beforeRender: spareFrame` and `onError` in `main.ts` stay. Without the first a unit has two pixels at most, and in a window larger than the design words and pictures are blurred. With a fixed `'screen'` instead the game stops when a phone is turned: the engine settles the canvas once, and Egret 5 did it anew for every window. The second keeps the game in motion where a frame holds more than the engine draws. Without the third nobody can tell why a game has stopped: the player reads only that it can go on.
- `game.text` sits lower than an old label at the same `y`. `ui.label` sits where the old one did.
- The old (0, 0) is the corner of the window, the new one that of the design. `ui.screen()` is as large as the window.
- `wing.slot2d` lets a still picture breathe. Use `picture` or `ui.picture`.
- Do not set `blendSpace: 'linear'`: every translucent edge would change.
- A misspelt name of a clip only warns, one of a slot or a bone throws.
- Modules may import each other, but not need each other while they load: a class that extends one from a ring of imports fails before the first screen.

## 7. When it is finished

Check `requestedBackend` and `backend` on the independent shader page. When both paths were used, verify `direct` and `offscreen` at each sampled time. Record deliberate visual changes separately as `shader <name> direct` and `shader <name> offscreen`. Never waive `SHADER_BACKEND_MISMATCH`.

- Every file in the table of `design.md` is written, or its unit says why not.
- `design/ledger.json` has an answer for every unit and every thing in it, and `review` calls the ledger complete.
- `review` with steps for every way through the game says `same` or `close`, also in a longer or wider window (`--view 720x1560`) and on a phone's screen (`--view 390x844 --density 3`), and you have looked at the pictures of every screen that is `close`. Take even numbers: Egret 5 makes its canvas even, and at an odd size the edges differ for that alone.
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
