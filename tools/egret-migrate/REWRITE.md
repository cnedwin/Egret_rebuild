# Rewrite an Egret 5 game for Egret 7

English | [简体中文](REWRITE.zh-CN.md)

Egret Migrate helps you turn a classic Egret 5 web game into a genuine Egret 7 game. The result is a project of Egret Wing. You open it, change it and export it like a game that was begun there, and nothing of the old engine is in it.

Pictures, sounds, data, interfaces and skeletons come over by rule. What the game does is written anew, by you or by a coding agent, with the original beside it. Then both games play the same steps, and a report compares them screen by screen.

[`auto`](AUTO.md) goes the way below by itself, with the coding agents on your computer. This guide is for doing it step by step, and for finishing by hand what `auto` set aside.

A 2D game of Cocos Creator 3.8 goes through the same steps. [Its own page](COCOS.md) tells what it needs before the first of them, and what is different.

This is programming work. If your game only has to run again and will hardly change, take [`port`](PORT.md): it is much quicker, but the result stays an Egret 5 project.

Migrate 1.7.1 targets Engine 7.7.0 by default. Run `egret-migrate doctor` to check which local build it found. To select a different build, pass `--engine ./egret2d.mjs` to `doctor`, `inspect`, `convert`, `port`, `study` or `review`. Omit this option on `rewrite`.

## The way in short

| Step | What happens |
| --- | --- |
| `study` | Reads the sources and plays the original. Keeps pictures of its screens and a list of what the game does |
| `rewrite` | Begins the new project, which runs at once and shows every interface of the old game |
| Writing | You or an agent write what the game does, one file after the other |
| `review` | Plays both games with the same steps, compares them and checks the list |
| Wing | You change and export the game there |

## What you need

| Item | Where it comes from |
| --- | --- |
| The sources of the game: TypeScript, EXML skins, resources | The project folder. A published build can be studied, but not rewritten |
| Node.js 26 or newer | [nodejs.org](https://nodejs.org) |
| Egret 7.7.0 browser bundle | `@egret/2d@7.7.0`, or `--engine <egret2d.mjs>` |
| Egret 5 modules, 5.1.0 to 5.4.1 | `libs/modules` of the project. If the folder is missing, run `egret build -e` once or pass `--classic-modules <folder of an Egret 5 release>` |
| TypeScript 5 | `typescript@5.9.3`, or `--typescript <module>` |
| `playwright-core` and Chrome or Edge | To play the games, on a computer with a graphics device. `--executable` names another Chromium browser |
| Egret Wing 1.9.0 or newer | [How to install it](https://github.com/cnedwin/Egret_rebuild#play-a-template-in-egret-wing) |

```sh
npm install --save-dev --save-exact @egret/migrate@1.7.1 @egret/2d@7.7.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
```

`commands.study.ready`, `commands.rewrite.ready` and `commands.review.ready` must be `true`; `needs` names what is missing. A rewrite needs neither esbuild nor an engine built with `--with migrate-full`: those are for `convert` and `rebuild`. No command writes into the folder of the old game, and each wants an output folder that does not exist yet.

## 1. Read the original

```sh
npx egret-migrate study --source ./old-game --out ./first-look
```

| Path | Content |
| --- | --- |
| `README.md` | Begin here: how much the game does, its pictures, what the run did not reach, what is missing |
| `pictures/` | A picture of each screen. The `.txt` beside it names every visible object with its place, words and picture |
| `ledger.json` | Every class with each thing that it does and the line where: an answer to a tap, a sound, a motion, a value in the save |
| `design/ledger.json` | The same things, with room for where each one went. `rewrite` takes it along |
| `skins.json` | Every EXML skin as a tree |
| `original/web/` | The original, compiled. It runs on any static web server, where Egret 7 draws its stage. `study` and `review` play it with its own renderer. To see that yourself, make `js/egret7-classic.js` an empty file in a copy of the folder |

By itself the tool taps around for a while. That shows whether the game runs, but not every screen of it. Write down how a player reaches them, in one or more steps files:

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

Each file plays in a page of its own and begins like a new player. It finds things by the words or the picture that a player sees, so it plays the new game as well.

| Step | What it does |
| --- | --- |
| `until(what)`, `gone(what)` | Goes on until the stage shows it, or no longer does |
| `tapOn(what)`, `dragOn(what, [0, -260])` | Presses or drags it, once it has its place and nothing lies over it |
| `step(60)`, `wait(1000)` | Goes on by frames, or by milliseconds |
| `shot('shop')` | Takes a picture, and goes on for 42 frames, which is 0.7 seconds, to see what moves by itself |

`what` is the words that are shown, or `{ has, picture, name, near, nth }`: `has` is a part of the words, and `near` takes the one that is closest to something else. The other steps, such as `part`, `state` and `reload`, and the options for the window, the save and the address are those of [`compare`](PORT.md#compare-both-games).

A file may begin with a save, `export const storage = { key: 'value' }`, and with parameters in the address, `export const query = 'seed=7'`. One that plays the steps of another file passes these on: `export { storage, query } from './veteran.mjs'`. [The reference](skill/rewrite.md#2-step-by-step) shows how a value is compared in both games.

"Not reached yet" in `README.md` names the places in the code that never ran. Add steps until you know the reason for each one that is left. The status is `studied` when the original ran, and `incomplete` when only its sources could be read; "What stops it from running" says why.

Without a browser, `study` still reads all the sources, in a few seconds, or half a minute for a large game. The status is `incomplete`, "What stops it from running" names the browser, and `ledger.json` and `skins.json` hold everything. `rewrite` begins the project from that as well, so you can start. Run `study` once more when there is a browser, and give `review` the new folder: the pictures, and what the game draws by itself while it runs, come only from playing it.

## 2. Begin the new project

```sh
npx egret-migrate rewrite --source ./old-game --study ./study --out ./new-game --id old-game
```

`--id` takes small letters, digits and hyphens. The address of every asset and the save depend on it, so choose it once. `--title` names the game, and `--language en` or `zh-CN` says which language it speaks; without it, the words of the game tell. `design.md` and the other notes are in that language too, unless `--notes en` or `--notes zh-CN` asks for another one. `--open-data-context <folder>` names the program that draws the ranking of friends of WeChat, when the project has several or keeps it somewhere else.

| In the original | In the new project |
| --- | --- |
| Pictures, sprite sheets, sounds, bitmap fonts | Slots under their old names, in `slots.json` and `assets/`. A sheet is cut into its pictures |
| EXML skins | Functions in `src/skins/` with the same parts, places, states and motions |
| JSON files | Tables that Wing edits, in `tables.json`. What is no list of rows becomes a module in `src/data/` |
| DragonBones 2 to 5.6, as JSON or binary `.dbbin` | Skeletons of Egret 7, which Wing's editor opens, with their sounds, events and hit areas. IK, path constraints and surfaces become plain keys |
| Files of the particle editor, `.tmx` maps of Tiled | Play as before, with two parts of `src/kit/`. A map becomes a slot in the JSON form of Tiled |
| Script libraries | Modules in `src/sdk/` |
| Rules that never touch the engine | Modules in their old places |
| All other code | `design/original/src/`, to be read beside the pictures of the original |

A skin becomes code that you can read and change:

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

[Skin UI](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/skin-ui.md) describes the parts that a skin is made of, with all their options.

`design.md` in the new project is the plan. It says what came over, which files are written anew and in which order, and what to look at. One of our trial games has 43 TypeScript files: three of them came over as they were, and 40 were written anew. Its 52 interfaces, 92 assets, five tables and four skeletons came over by rule.

### See it in Wing

To use one build for both rewritten interfaces and converted display features, select `--with migrate-full,display,skin`. Check that `engine.features.skinUi` is true in `doctor`. The `display` entry alone does not supply `createSkinUi`.

Check both the engine recorded in the project and the one running in Wing. New projects request Engine 7.7.0. Wing 1.9.0 ships with 7.6.0. Select 7.7.0 in Wing and check the generated types before testing. Wing 1.8.0 and 1.8.1 ship with 7.5.0. Use Wing 1.9.0 or newer.

1. Put the new folder under Git, and start Wing.
2. On the project home (**项目主页**), unfold **项目存放位置** (where projects are kept). Enter the folder of the new game under **打开电脑上已有的游戏文件夹** (open a game folder on this computer), and press **打开** (open). The folder stays where it is.

If the stage only shows `Egret 7.5+ · createSkinUi …`, check that Wing actually loaded the selected engine and that its build exports `createSkinUi`. Select a matching 7.7.0 build for a new project.

The first screen is a gallery of all interfaces. Turn it with the two buttons at its foot, and compare each interface with the pictures of the original.

## 3. Write what the game does

The loading screen calls `prepareEffects` and prepares up to four distinct texture pages for the opening view. `FIRST_PICTURES` in `src/data/pictures.ts` starts with fixed images visible in the first gallery skin's initial state. When replacing the gallery, change this list to match the actual opening scene. Only images already loaded are eligible. A missing lease is skipped. If the device declines preparation, the scene can still open and upload on draw.

Take the files in the order of `design.md`. It also says where each one goes: nearly always where the old one stood. Classes and methods keep their names. Read the old file from top to bottom with its pictures beside you, and write the same in Egret 7:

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

[The reference](skill/rewrite.md) has tables from the old code to the new, the rules of a Wing project, what the old engine really does, and a small common layer that runs. It is written for coding agents and serves people as well. To let an agent do the work, install the [skill](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.md#use-with-an-agent) and tell it which game to rewrite.

Show the game in Wing's window only while it runs. When a file is half written and the stage reports an error, Wing tries to repair the game by itself and may replace `game.mjs`; see [Questions](#questions).

`design/ledger.json` keeps account. Say of each thing where it went:

```json
"41 touch": { "what": "btnShare TOUCH_TAP", "at": "", "status": "dropped", "note": "The service behind it is gone." }
```

A thing goes by the line of the old file and its kind. `at` names its place in the new game: a file, with a line as in `src/panel/QuestPanel.ts:44`, or with `#` and some words of that line, which hold no comma. `status` is `done`, `changed` or `dropped`, and the last two need a `note`.

### Shaders

Every `egret.CustomFilter` becomes one file in `src/shaders/`, with the source as it was, typed uniforms and their first values. Filters with the same source share a file. Put it on where the original did, and move it on in every frame:

```ts
import { advanceSweep, createSweepFilter } from './shaders/sweep';

const sweep = createSweepFilter();
logo.filters = [sweep];
// in every frame of the screen
advanceSweep(sweep, seconds);
```

`sweep.uniforms.time = 0.5` and `{ x, y, z }` work as before. The original often added a step in every frame, so it ran faster on a faster display; `advance…` counts seconds and goes as fast as the frame rate of the original meant. At the end of the file stands the same shader written with `createShader2D`, for when you want to change it.

The notes at the top of the file and in `design.md` say whether the shader goes over by itself, wants a look, or needs a hand, with the line of the TypeScript and of the shader. [Diagnostics](DIAGNOSTICS.md#shaders) explains them. A still picture or a clip does not do for a shader.

## 4. Compare both games

Check the independent shader page as well as the game. In `review.json`, compare `requestedBackend` with `backend` for each shader. With `--backend webgpu`, a WebGL 2 fallback or a missing backend fails the check even when the pixels match. Use a separate run for `--backend webgl2`.

When a shader ran both directly and on an offscreen surface, check both rows (`way` is `direct` or `offscreen`). For an intentional visual change, name the relevant entry in `design/ledger.json` as `shader <name> direct` or `shader <name> offscreen`. A single path still accepts `shader <name>`. A ledger entry cannot excuse a backend mismatch.

Export the web pages of the new game from Wing with **发布与测试 → 其他导出 → 工程源码 ZIP** (publish and test → other exports → project sources) and unpack them outside the project.

```sh
npx egret-migrate review --study ./study --game ./pages --project ./new-game \
  --steps ./steps/start.mjs --steps ./steps/shop.mjs --out ./review
```

Both games are always compared at the same moment of a scene: before each press and each picture they are brought as far in it as each other, however long either took to load it. The steps need no waits for that.

`index.html` in the output shows the pictures of both games side by side with what differs: places, words, colours and sounds. `review.txt` says the same as text.

| Status of a picture | Meaning |
| --- | --- |
| `same`, `close` | A player sees no difference, or hardly one. Look at the pictures that are `close` |
| `different` | Something stands elsewhere, looks otherwise or says something else |
| `missing` | Only one of the games came to this screen |
| `explained` | Different or missing, and `design/ledger.json` says why it is meant. It stays in the report and is no mistake |

The report also lists the things in `design/ledger.json` that have no answer yet, and answers that point to a file that is not there. The command ends without an error once nothing is `different` or `missing` and the ledger is complete.

A picture, a sound or a value that you changed on purpose gets its reason in the ledger, under the name that it has in the report:

```json
"differences": { "ranking": "The button back to the top hides itself again. In the original it stayed." }
```

Shaders are compared by themselves too: Egret 5 of the original and the new project draw the same picture with the same numbers, at three moments or more. A shader passes only when the pictures agree at each moment and both sides move. The report names the graphics card; what software drew says nothing of the devices of players. `--engine <egret2d.mjs>` names another build of Egret 7 than the one in `--game`; with it and the project as `--game`, the shaders are compared before anything is exported.

Compare every way through the game: the first start, each window, a round won and a round lost, coming back with an old save. Do it at the size of the design and as a phone shows it too, for example with `--view 390x844 --density 3`: in a window of the size of the design with one pixel to a unit nobody sees whether words are blurred. `pixelRatio: sharpness()` in `src/main.ts` keeps them sharp in the window that the game is opened in, and keeps the game drawing once a phone is turned, so leave it there. Give `--view` even numbers: Egret 5 makes its canvas even, and at an odd size the edges differ for that alone.

The rewrite is drawn with WebGPU where the browser has it, and the report says at the top what it was. WeChat mini games and many phones have WebGL 2 only, and `--backend webgl2` compares that.

`--turned` opens the window on its side and turns it once the first screen is there, as when somebody turns a phone while playing. It shows places that a game works out from the size of its window as it begins, and never again.

## 5. Go on in Wing

| To change | Go to |
| --- | --- |
| Pictures and sounds | **美术与音效** (art and sound) |
| Numbers and words | **手感与配表 → 数值配表** (feel and tables → tables) |
| Words, colours, sizes and places in an interface | **复古 → UI 布局** (classic → UI layout), once its screen is written. The list holds what is visible at that moment. For a window, and for parts that come in with a motion, press **试玩** (play), wait until they are there, press **停止** (stop), and select a part. Set places by their numbers |
| Skeletons and their motions | **复古 → 骨骼动画** (classic → skeletons) |
| What the game does | Your editor, your agent, or the chat of Wing |

What you change in the layout is kept in `layout.json`, apart from the code, and holds in every export. It goes by the names of the views and their parts, so leave these as they are. A label with several styles in one text is changed in the code.

Export the game from **发布与测试**: web pages, a single HTML file, a WeChat or Douyin mini-game, or an app for Android, iOS, HarmonyOS, Windows, macOS or Linux. When the original shows the ranking of friends of WeChat, the new project has `src/kit/shared-canvas.ts` for it. The program that draws the ranking comes along as it is, from the project for WeChat beside the original to `minigame/openDataContext/`, and Wing puts it into its WeChat and Douyin packages by itself.

## Limits

- **Apps for phones and computers.** Take the tools that fit the engine of the project. For a new 7.7.0 project, verify that the installed kit or desktop player supports 7.7.0 before you build. For a project still on Engine 7.6.0, use Wing 1.9.0, [RSDK 1.3.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/rsdk-v1.3.1) for Android, iOS and HarmonyOS, and [desktop player 0.2.1](https://github.com/cnedwin/Egret_rebuild/releases/tag/desktop-host-v0.2.1) for PC builds. For Engine 7.5.0 they are Wing 1.8.x, RSDK 1.3.0 and desktop player 0.2.0. Before exporting, check that `engineVersion` in `kit.json` is the engine of your project. The mobile kits have no tools for the desktop. For PC builds, set `EGRET_RSDK_ROOT` to a full source checkout that contains `runtime-sdk/desktop`, and build it first. For a 7.7.0 export, check the standalone Studio 7.7.0 build, the engine modules of the same version and the matching desktop player sources. At tag `wing-v1.9.0`, `Wing/vendor/studio-engine.json` records 7.6.0 for older projects. Native apps support up to 8 effects or masks of any shape per frame. Text keeps its outline but loses its shadow. The [guide to packages](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/wing-mobile-builds.md#2d-games-and-skin-interfaces-in-a-native-player) lists what else differs.
- **Effects.** Custom shader filters come over with their sources, see [Shaders](#shaders). A shader that moves corners or reads a second picture needs a hand. Grey and every other colour matrix are a shader too, which colours as it draws, so any number may be shown. Of the other effects and of masks of any shape a frame takes 32. The reference names a way for each filter and mask.
- **Not every pixel is equal.** Letters and soft edges are drawn by another engine. `close` allows for that. Where the original looks different each time it is played, as with sparks thrown at random, the report can only hold the new game to what two runs of the original have in common. Look at such pictures yourself.
- **Borders given in code.** `rewrite` reads which borders the code gives a picture. Where the picture or the numbers are only known while the game runs, `design.md` names the line, and you write the borders.
- **Saves.** The new game reads an old save when its code does so, and only at the address of the old game, for `localStorage` belongs to the scheme, host and port. Test it with a copy of a real save.
- **Services.** The comparison does not test login, payment, advertising or game servers. Without `--online` both games run offline, and then neither has what only a platform gives, such as the name and picture of a player. The report names the servers that gave nothing. To compare those screens, let the steps give both games the same invented answers.
- **Versions.** 5.0 projects need modules of 5.1 to 5.4 to be played. 4.x and older are not supported.

The route was worked out on two games made for this purpose, and both are finished: an upright one with Egret 5.4.1 and 52 interfaces, and a lying one with 5.3.10 and 123. `review` compared 116 pictures of the first and 119 of the second at the size of the design, and a part of them in windows of other shapes. Apart from improvements made on purpose, no picture was `different` or `missing`, and both ledgers are complete. 30 battles of the first game ended with the same result as in the original.

A third game, an open source one with 13 interfaces, was rewritten with nothing but this guide and its reference. Its 91 pictures and 37 values agree with the original in ten window sizes, again apart from improvements made on purpose.

The conversion of interfaces was measured on 13 projects. In about 25,000 comparisons, nearly every part stood where the old engine puts it.

The pictures were compared in Microsoft Edge on a Mac. The first two games were packed as apps too. They ran on a Galaxy Z Fold7 with Android 17, on an iPhone 15 Pro Max with iOS 27.2.1, and without a window on a Mac. The app for HarmonyOS was built and not run on a device. Safari and Firefox were not checked, and the WeChat package ran only in the test environment of Wing.

## Questions

**Wing shows a game that I do not know, or the stage says that `createSkinUi` is missing.** Check that the engine running in Wing is 7.5.0 or newer and exports `createSkinUi`. Inspect `game.mjs`. If Wing replaced it after a startup error, restore its original line, `import './src/main.ts';`, or recover the file from Git. Fix the startup error and reopen the project.

**`review` ends with an error, but every picture is `same` or `close`.** The ledger still has gaps, or something other than a picture differs: a sound, a value, an error that only the new game reports, or steps that stopped on the way. The first lines of `review.txt` say which, and the gaps are listed further down.

**May I improve things while I rewrite?** Write the game as it was first, for then the comparison finds your mistakes. Change it afterwards. What you change on purpose gets the status `changed` and a `note` in the ledger, and the pictures it shows in go into `differences`.

**A picture or a sound is missing in the old project.** `rewrite` leaves an empty slot for a picture that nobody has, and `design.md` names it. Fill it in Wing.

**Can the old game stay online in the meantime?** Yes. [`port`](PORT.md) runs it on Egret 7 without changes, which can serve your players until the rewrite is done.

**Is code of the old game in the export?** Only what came over as modules and what you wrote. `design/` is not exported. Remove `design/original` when you no longer need it.
