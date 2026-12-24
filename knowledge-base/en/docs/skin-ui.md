# Skin UI: screens from your own pictures

English | [简体中文](../../Cns/docs/skin-ui.md)

A game with art of its own wants its own controls: a button whose picture changes while it is held, a window with a painted frame, a list of cards. `createSkinUi` builds such screens in a game made with [`play`](play.md). Three things share the work:

- **Boxes** place what is in them: at an edge, in the middle, or in a row, a column or a grid.
- **Controls** read touches and keep state: buttons, switches, sliders, scroll areas, lists, text boxes and windows.
- **Skins** decide the look. A skin is a function that puts pictures and words into a box and says how each state looks.

Use it when the game has pictures for its controls. It is also where the screens of an Egret 5 game go when the game is rewritten: skins take the place of EXML, and controls the place of EUI. [Coming from EUI](#coming-from-eui) lists what became of each control and property.

The engine has two other ways to build a screen, and a game can use more than one:

| Way | Who draws it | Choose it for |
| --- | --- | --- |
| Skin UI, `@egret/engine/web/skin` | Your skins, with your pictures | A game with its own art, long lists, screens that come from EUI |
| [Screens as data](ui-views.md), `game.show` | The engine, in one style whose colours can be changed | Shops, settings and results without art of their own, bound to the state of the game |
| [Controls that only keep state](ui-controls.md), `@egret/engine/ui` | The game itself | A look drawn by code, a UI outside `play`, focus and semantics in your own hands |

A control of `@egret/engine/ui` knows whether it is pressed, checked or focused, and draws nothing. A control here is a part on the screen: it wears a skin, has a place and lays out what is in it. Both other ways can move a focus with the keyboard or a gamepad and tell a screen reader what is on the screen. The skin UI cannot do so yet.

`createSkinUi` came with Engine 7.5.0. Import it from `@egret/engine/web/skin`; the kit `@egret/engine/web/kit` has the same names. In a project of Wing, `@egret/2d` and `@egret/3d` have them as well. The npm packages of these names and the published single files leave them out, to stay small: pack a single file of your own with `--with skin`.

## A first panel

A panel says how many seeds are left. Each tap on its button plants one, and the button turns grey when none is left. It needs four pictures: `art/button_up.png`, `art/button_down.png`, `art/button_off.png` and `art/panel.png`.

```ts
import { play } from '@egret/engine/play';
import { createSkinUi, type Skin } from '@egret/engine/web/skin';

/** Every button of the game: the picture follows the state, and the words sink by 3 while a finger holds it. */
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
      // The borders that keep their size when a picture is stretched: left, top, right, bottom.
      slices: { button_up: [40, 30, 40, 30], button_down: [40, 30, 40, 30], button_off: [40, 30, 40, 30], panel: [44, 44, 44, 44] },
      skins: { button: MainButton }
    });
    await ui.load(['button_up', 'button_down', 'button_off', 'panel']);

    let seeds = 3;
    const panel = ui.box({ in: ui.screen(), centerX: 0, centerY: 0, width: 560, layout: 'column', align: 'center', gap: 24, padding: 48 });
    ui.picture({ in: panel, loose: true, width: '100%', height: '100%', picture: 'panel' });
    const words = ui.label({ in: panel, size: 32, text: `${seeds} seeds left` }),
      plant = ui.button({
        in: panel,
        text: 'Plant',
        onTap() {
          seeds--;
          words.text = `${seeds} seeds left`;
          plant.enabled = seeds > 0;
        }
      });
  }
});
```

A few things hold everywhere:

- **`in` says where a part goes.** The outermost box is `ui.screen()`. It is as large as the window and follows it when the window changes or the phone is turned.
- **`set({ … })` changes what a part shows and where it stands**, with the options that made it. What is left out stays, and `undefined` takes an option away. What changes most can be assigned as well: `label.text`, `button.enabled`, `slider.value`. Callbacks are assigned: `button.onTap = …`.
- **A value that code sets calls nothing back**; a finger does. Two callbacks hear of both: `onScroll` of a scroll area and `onTurn` of pages.
- Lengths are stage units, times are seconds, colours are `0xRRGGBB` and angles are degrees.
- **Every part is a `Sprite`.** `x`, `alpha` and `scaleX` can be assigned, and `game.tween` works on it. The box around a part that is scaled or turned gives it other room.
- **`dispose()` ends a part** and everything in it, with its listeners and motions, and its box closes the gap. `box.clear()` ends only what the box holds.
- What a callback or a skin throws goes to `onError`, and the interface and the game go on. That holds for `show`, `update` and the `words` of a bar as well.
- **The interface goes by its own time.** While the game is paused, slowed down by `timeScale` or held by `hitStop`, menus open, close and scroll as fast as ever, and so they do where [`frameRate`](play.md#fewer-frames-a-second) limits it. `game.tween` and `game.every` go by the time of the game, so what moves in a menu moves with `ui.motion`, or frame by frame with [`ui.time.follow`](#motions). A native host has no page to take frames from, so there menus stand still with the game.

### Options of `createSkinUi`

| Option | What it is for |
| --- | --- |
| `picture` | Gives the address of a name, for pictures and for bitmap font files. `undefined` says that there is none. Without this option the name is the address |
| `slices` | The borders of pictures that keep their size: `{ name: [left, top, right, bottom] }`. Said once, it holds wherever the picture is shown |
| `fonts` | Bitmap fonts whose data is in the code: `{ name: { picture, data } }`. Other fonts are files |
| `skins` | The theme: what a control wears that is given no skin of its own. A kind that is left out wears a plain look, so a screen works before there is any art |
| `sound` | Called with every tap on a button, a switch or a radio button |
| `onError` | Told what could not be loaded and what a callback or a skin threw. The console unless given |
| `locale` | The language of the words, such as `'zh-CN'`: that of the browser unless given. It picks the letters where Chinese and Japanese write one character differently |
| `neverFirst` | A regular expression for what never begins a line of words with `wordWrap`: digits and closing marks unless given. Egret 5.3 and earlier let a digit begin one, as `/[!),.:?\]}…”、。，！）》】]/` does |
| `textInput` | Into what words are typed. Unless given it is a text field of the page, or the keyboard of WeChat where the page has `wx.showKeyboard` |
| `measureText` | Measures words, for a host that has no canvas to do so: `(text, font, locale, baseline) => ({ width, actualBoundingBoxAscent })` |
| `onView` | Called as `onView(root, parts)` after each `ui.view` has put on its skin. An editor learns from it which part of which screen it shows. `ui.view(ShopSkin, { name: 'Shop' })` names the screen |

### Load the pictures first

A picture that is not loaded yet comes later, and takes no room until then. Load those of a screen before showing it, and load small ones in one call: pictures of up to 256 by 256 then share pages. A frame draws from at most 64 images, and one page counts once.

```ts
await ui.load(['coin', 'cat', 'owl'], ['gold.fnt'], share => console.log('loaded', Math.round(share * 100)));
```

What does not come is asked for three times more, so a phone may lose its network for a moment. If one still cannot be loaded, the others are there all the same, and `load` rejects with what went wrong; it may be called again. Loaded pictures stay until the game ends.

The examples from here on run inside `setup`, each on an empty screen, and share this beginning:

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
// `game` is what `play` gives, `ui` is `createSkinUi(game, …)`, and `root` is `ui.screen()`.
```

## Placing parts

### Where a part stands, and how large it is

Every part takes these options when it is made, and later in `set` and `place`:

| Option | What it says |
| --- | --- |
| `x`, `y` | How far it stands from the top left corner of its box |
| `left`, `right`, `top`, `bottom` | How far it stays from that edge. Both sides stretch it between them. Below 0 it reaches over the edge; `'10%'` is a share of the box |
| `centerX`, `centerY` | In the middle, and how far beside it. `0` is the very middle |
| `width`, `height` | A number, or a share of the box such as `'50%'`. Without them it is as large as its content |
| `minWidth`, `minHeight`, `maxWidth`, `maxHeight` | The least and the most. Words break into lines at `maxWidth` |
| `scale` | How large it is shown: one number, or `[across, down]`. Below 0 mirrors it |
| `anchor` | A point of the part, `[x, y]`: `x` and `y` place it, and the part turns and grows about it |
| `rotation`, `skew` | How far it is turned, and how far its two axes lean |
| `alpha`, `visible` | How well it is seen, and whether it is |
| `collapse` | `true`: while it is hidden it takes no room among the others. `'empty'`: nor while it has no words or no picture |
| `loose` | `true`: it takes no part in the layout of its box and stands by its own options, as a background does |
| `solid` | `true`: all of it takes touches, so that none reaches what lies below |

Two more are given only when it is made: `index`, the layer it goes to in its box, which is the top one unless given, and `name`, to find it again with `box.getChildByName(name)`.

Edges and the middle need a box. In a plain `Sprite` they have no effect, and `onError` is told so.

Assigning `x` or `y` takes over from what held the part in that direction. `place` changes the rule instead and keeps the part tied to its edge:

```ts
const badge = ui.picture({ in: root, right: 20, top: 20, picture: 'coin' });
badge.place({ right: 60 }); // still tied to the right edge, 60 from it
badge.x = 100; // from now on 100 from the left; `top` still holds
badge.right = 20; // tied to the right edge again; the same as place({ right: 20 })
console.log('stands at', badge.x, badge.y, 'and', badge.bottom, 'from the bottom');
```

`left`, `right`, `top`, `bottom`, `centerX` and `centerY` can be read and written like this, so a motion moves them too: `ui.motion([[drawer, [{ to: { right: 0 }, seconds: 0.3 }]]])` slides a drawer in, and it stays at the edge of a window that changes its size.

### How a box places what it holds

`ui.box`, `ui.screen` and every control that wears a skin are boxes. Without `layout` each part in a box stands where its own options say. With it they follow one another:

| Option | What it says |
| --- | --- |
| `layout` | `'row'`, `'column'` or `'grid'` |
| `gap`, `rowGap` | The space between parts, and between the rows of a grid where that is another. 0 unless given |
| `padding` | The space inside the edges: one number, or `[top, right, bottom, left]` |
| `align` | Down a row, across a column, down the cells of a grid: `'start'`, `'center'`, `'end'`, `'stretch'` to fill the room, or `'grow'` to fill it but never be smaller than the content |
| `justify` | Along a row or a column, across the cells of a grid: the same, or `'between'`, which keeps the ends at the edges and shares the room among the gaps |
| `columns`, `rows` | How many a grid has; one of them is enough. Without either as many as fit stand side by side |
| `cell` | The size of a cell, `[width, height]`: that of the largest part unless given |
| `down` | Fills a grid downwards first |
| `spread`, `spreadRows` | Where room is left beside a grid, or below it: to the `'gaps'`, or to the `'cells'` |

A box without a size is as large as what it holds. When that changes, the box and those around it follow by themselves. `box.together(() => { … })` makes many changes and places everything once, at the end. `clip: true`, when the box is made, hides what reaches over its edges.

**Words make their box higher.** As soon as something decides a width, be it `width`, `maxWidth`, `left` with `right` or `'stretch'`, words break into lines there, and the box, the window or the row around them grows:

```ts
// A notice: 480 wide, and as high as its words need.
const card = ui.box({ in: root, centerX: 0, top: 40, width: 480, layout: 'column', align: 'stretch', gap: 12, padding: 28 });
ui.shape({ in: card, loose: true, width: '100%', height: '100%', color: 0x2c5a41, radius: 16 });
ui.label({ in: card, size: 34, bold: true, align: 'center', text: 'Frost tonight' });
const news = ui.label({ in: card, size: 26, lineSpacing: 6, wordWrap: true, text: 'Cover the seedlings before dark.' });
const before = card.height;
news.text = 'Cover the seedlings before dark. '.repeat(6);
console.log('higher now', card.height > before);
```

```ts
// The top of a screen: a face on the left, coins on the right. A longer number grows to the left.
const top = ui.box({ in: root, left: 20, right: 20, top: 20, height: 96, layout: 'row', align: 'center', justify: 'between' });
ui.picture({ in: top, picture: 'cat', width: 80, height: 80 });
const purse = ui.box({ in: top, layout: 'row', align: 'center', gap: 8 });
ui.picture({ in: purse, picture: 'coin' });
const coins = ui.digits({ in: purse, font: 'gold.fnt', text: 80 });
coins.text = 12800;

// A panel 40 from both sides and half as high as the window. Its close button stands over a corner.
const panel = ui.box({ in: root, left: 40, right: 40, top: 140, height: '50%' });
ui.picture({ in: panel, picture: 'panel', width: '100%', height: '100%' });
ui.picture({ in: panel, picture: 'close_up', right: -14, top: -14 });
// Four columns, spread until they reach both sides.
const cells = ui.box({ in: panel, left: 50, right: 50, top: 60, layout: 'grid', columns: 4, rowGap: 16, spread: 'gaps' });
for (const name of ['leaf_1', 'leaf_2', 'leaf_3', 'leaf_4', 'leaf_5', 'leaf_6']) ui.picture({ in: cells, picture: name, width: 100, height: 100 });

// Three buttons at the bottom share the width.
const bottom = ui.box({ in: root, left: 20, right: 20, bottom: 20, height: 80, layout: 'row', gap: 16, align: 'stretch', justify: 'stretch' });
for (const text of ['Bag', 'Jobs', 'Map']) ui.button({ in: bottom, text });
```

On a phone with a notch, `ui.screen({ area: 'safe' })` leaves out what the notch and the home bar cover. Put the background into a full screen and the buttons into this one. `ui.screen({ layer })` puts a screen on another layer than `game.ui`; in another box as large as the window it still lies where the window does.

```ts
const safe = ui.screen({ area: 'safe' });
ui.button({ in: safe, right: 20, top: 20, text: 'Settings' });
```

## Skins

A skin is a function. `root` is the control it dresses, which is a box as well. Put parts into it, and return those that the control has to know **under these names**:

| Control | Names it knows | What it does with them |
| --- | --- | --- |
| Button, switch, radio button | `label`, `icon`, `show(state, on)` | Writes the words and sets the icon. `state` is `'up'`, `'down'` or `'disabled'`, and `on` is for a switch that is on |
| Row of a list, tab | `update(item)`, `show(state, selected)` | Shows an item; changes the look of a row that is held or selected |
| Bar | `fill`, `label` | Shows as much of `fill` as the bar is full; writes `30 / 100` |
| Slider | `track`, `thumb`, `fill` | Moves the thumb along the track, and stretches `fill` from the start to the thumb |
| Scroll area | `barX`, `barY` | Two bars, made with `ui.scrollBar` |
| Scroll bar | `thumb` | Shows where the content is |
| Text box | `text`, `prompt`, `show(state, prompts)` | Types into `text`, made with `ui.field`. `prompts` is true while the prompt is to be seen |
| Toast | `label` | Writes the words |

A skin may leave out any of them, and the control does without. `show` is called once when the skin is put on, and then whenever the state changes. **Say every value for every state**, so that the look can change both ways. Whatever else a skin returns is for the game: `row.parts.name` in a list, `getChildByName('name')` in other controls.

`root.natural({ width, height })` says how large the control is unless its place does; `minWidth` and the like say it in part. `root.arrange({ layout: 'row', … })` arranges what the skin puts into it.

```ts
// A small button that is as wide as its words need. A switch can wear it, too.
const Chip: Skin = (ui, root) => {
  root.natural({ minWidth: 120, height: 60 });
  root.arrange({ layout: 'row', align: 'center', justify: 'center', gap: 8, padding: [0, 24, 0, 24] });
  const back = ui.shape({ in: root, loose: true, width: '100%', height: '100%', radius: 30 });
  return {
    // Without an icon it takes no room, and the words stand in the middle.
    icon: ui.picture({ in: root, collapse: 'empty', width: 32, height: 32 }),
    label: ui.label({ in: root, size: 24 }),
    show(state, on) {
      back.set({ color: state === 'down' ? 0x244a9c : on ? 0x3f9a5c : 0x3568d4, opacity: state === 'disabled' ? 0.4 : 1 });
    }
  };
};
ui.button({ in: root, x: 40, y: 40, skin: Chip, text: 'Collect everything', icon: 'coin' });
ui.toggle({ in: root, x: 40, y: 130, skin: Chip, text: 'Auto', on: true });
```

Where controls differ only in their pictures, write a function that makes the skin:

```ts
const faces =
  (up: string, down: string): Skin =>
  (ui, root) => {
    const picture = ui.picture({ in: root, picture: up });
    return { show: state => picture.set({ picture: state === 'down' ? down : up }) };
  };
ui.button({ in: root, x: 40, y: 40, skin: faces('close_up', 'close_down'), onTap: () => console.log('close') });
```

A whole screen or panel is a skin as well. `ui.view` makes it and gives back its parts by name, with their types; the box around them is `root`:

```ts
function HomeSkin(ui: SkinUi, root: SkinBox) {
  ui.shape({ in: root, width: '100%', height: '100%', color: 0x1d3b2a });
  return {
    title: ui.label({ in: root, centerX: 0, top: 240, size: 56, bold: true }),
    start: ui.button({ in: root, centerX: 0, bottom: 200, text: 'Start' })
  };
}
const home = ui.view(HomeSkin); // as large as the window; with `in` it goes into another box
home.title.text = 'Bean Hill';
home.start.onTap = () => home.root.dispose();
home.start.tap(); // as a finger does
console.log('gone', home.root.isDisposed);
```

The look of the whole game goes into `skins` of `createSkinUi`, under `button`, `toggle`, `radio`, `bar`, `slider`, `scroll`, `scrollBar`, `row`, `tab`, `input` and `toast`. A control that is given a `skin`, or a list that is given an `item`, wears its own. `button.skin = Other` changes it on the spot.

## Controls

The tables list what belongs to each control; the options for its place and for its layout go for all of them. An asterisk marks what can also be assigned. A dagger marks what is given only when the control is made. The rest is changed with `set`.

### Words

```ts
// Between two edges words break into lines. `wordWrap` keeps English words whole, and closing marks off the start of a line.
ui.label({ in: root, left: 40, right: 40, top: 40, size: 26, lineSpacing: 8, wordWrap: true, text: 'Water the beans early, before the sun is high. '.repeat(4) });
// Several looks in one line. A stretch with a `link` can be tapped.
ui.label({
  in: root,
  left: 40,
  right: 40,
  top: 260,
  size: 26,
  text: ['By starting you agree to the ', { text: 'terms of use', color: 0xffd24a, underline: true, link: 'terms' }, '.'],
  onLink: link => console.log('open', link)
});
// The marks that `HtmlTextParser` of Egret 5 reads.
ui.label({ in: root, x: 40, y: 330, size: 26, text: textRuns('You found <font color="#ffcc00" size="36">×3</font> seeds') });
// Words that come letter by letter.
const talk = ui.label({ in: root, x: 40, y: 410, text: 'Rain is coming.' });
let letters = 0;
talk.reveal(0);
const stop = game.every(0.05, () => {
  talk.reveal(++letters);
  if (letters >= 15) stop();
});
talk.color = 0xbfe8ff;
talk.size = 34;
```

| Option | What it says |
| --- | --- |
| `text` * | A string, a number, or a list of strings and `{ text, … }`, each with a look of its own and a `link` |
| `size` *, `color` *, `bold`, `italic`, `underline` | The size is 30 and the colour white unless given |
| `stroke`, `strokeColor` | How far an outline reaches around the letters, and its colour |
| `align`, `verticalAlign` | Where the words stand in a box that is larger than they are |
| `lineSpacing`, `maxLines` | How much farther lines stand apart; how many are shown. The others take no room |
| `wordWrap` | `true` keeps words whole. Without it a line breaks at any character, as in Egret 5 |
| `fontFamily` | That of the game unless given |
| `onLink` | Called with the `link` of a stretch that is tapped |

`label.ready` resolves when the words are drawn. The engine draws letters up to a size of 512.

### Pictures, shapes and bitmap digits

```ts
ui.picture({ in: root, x: 40, y: 40, picture: 'cat' }); // as large as it is
ui.picture({ in: root, x: 240, y: 40, width: 300, height: 160, picture: 'panel' }); // `slices` knows its borders
ui.picture({ in: root, x: 40, y: 240, width: 300, height: 60, picture: 'coin', fill: 'repeat' }); // many of them
ui.picture({ in: root, x: 400, y: 240, picture: 'owl', tint: 0x8090ff });
ui.shape({ in: root, x: 40, y: 340, width: 300, height: 90, color: 0x2c5a41, stroke: 3, strokeColor: 0xffd24a, radius: 16 });
ui.digits({ in: root, x: 40, y: 460, font: 'gold.fnt', text: '+120', letterSpacing: 2 });
```

| Control | Options |
| --- | --- |
| `ui.picture` | `picture` *, a name; `slice`, borders for this place alone; `fill`: `'stretch'` unless given, `'repeat'`, or `'clip'`, which keeps the size and cuts off what is over; `tint`; `blend`: `'add'`, `'multiply'`, `'screen'` or `'erase'` |
| `ui.shape` | `color` and `opacity` for the inside; `stroke`, `strokeColor` and `strokeAlpha` for an outline that is drawn inwards; `radius` for the corners, one number or `[across, down]`. `alpha` fades all of it |
| `ui.digits` | `text` *; `font`, the name it was loaded by; `letterSpacing`, `lineSpacing`, `align`, `verticalAlign`, `tint` |

When a picture changes, the old one stays until the new one is there, so nothing blinks.

### Buttons

```ts
const start = ui.button({ in: root, centerX: 0, y: 40, text: 'Start', icon: 'coin', onTap: () => console.log('start') });
start.enabled = false; // wears `'disabled'`, and a tap goes to what lies below it
start.enabled = true;
// A red dot goes along with its button. `loose` keeps it out of the layout of the skin.
ui.picture({ in: start, picture: 'dot', loose: true, right: -4, top: -4 });
// The part of the skin that shows the words.
(start.label as SkinLabel).color = 0xffe9a8;
ui.button({ in: root, centerX: 0, y: 150, text: 'Hold me', holdSeconds: 0.6, onHold: () => console.log('held') });
// One sound for all taps. A button may have another, or `false` for none.
ui.sound = () => console.log('click');
ui.button({ in: root, centerX: 0, y: 260, text: 'Quiet', sound: false });
start.tap();
```

| Option | What it says |
| --- | --- |
| `text` *, `icon` * | Given to the `label` and the `icon` of the skin. An `icon` is the name of a picture, or a picture that the game made itself. What is never given is left as the skin has it |
| `enabled` * | Whether it takes taps |
| `onTap` * | A tap |
| `onHold` *, `holdSeconds` † | A finger has rested on it for that long, 0.42 seconds unless given. Lifting it is then no tap. A finger that moves more than 12 units does not rest |
| `sound` * | Played instead of `ui.sound`; `false` for silence |
| `skin` * | Its look |

`pressed`, `state`, `parts` and `label` can be read. `label` is the part of the skin that shows the words. `tap()` does what a tap does, and nothing on a button that is disabled.

What is no button takes taps as well. `ui.onTap(part, callback)` works as a button does: the finger comes down on the part and is lifted from it, however far it went in between. A sprite of the game can be given too. It gives back a function that ends it.

```ts
const card = ui.box({ in: root, centerX: 0, y: 360, width: 240, height: 120 });
ui.shape({ in: card, width: '100%', height: '100%', color: 0x2a3658, radius: 16 });
ui.label({ in: card, centerX: 0, centerY: 0, size: 26, text: 'Turn over' });
const stop = ui.onTap(card, () => stop());
```

`game.onTap` gives up once the finger has moved 12 units, which on a phone is a millimetre or two. Of a thing in another, the inner one is told first and the outer one after it; `event.stopPropagation()` in the inner one keeps the tap from the outer one. A finger that slides from a button in it, or from another thing with taps of its own, to what is beside that taps neither. The event is the finger's `end`: an outer thing that listens for `pointer.events.end` itself, for a drag, does not hear a stopped one either.

### Switches and radio buttons

```ts
const music = ui.toggle({ in: root, x: 40, y: 40, text: 'Music', on: true, onChange: on => console.log('music', on) });
music.isOn = false; // calls nothing back
for (const [i, text] of ['Slow', 'Normal', 'Fast'].entries()) ui.radio({ in: root, x: 40 + i * 200, y: 120, group: 'speed', text, value: i, on: i === 1 });
const speed = ui.group('speed');
speed.onChange = value => console.log('speed', value);
speed.value = 2; // calls nothing back
console.log('speed is', speed.value);
```

A switch is a button with `on`, read and assigned later as `isOn`, and `onChange(on)`, which comes before `onTap`. A radio button is a switch with a `group` †, the same name for those that belong together, and a `value` †, which is its words unless given. `ui.group(name)` has the `value`, the `onChange` and the `members` of all of them. A tap on the one that is on calls `onTap` and not `onChange`.

### Bars and sliders

```ts
const GoldBar: Skin<SkinBarParts> = (ui, root) => {
  root.natural({ width: 400, height: 32 });
  ui.picture({ in: root, picture: 'bar_back', width: '100%', height: '100%' });
  return {
    fill: ui.picture({ in: root, picture: 'bar_gold', width: '100%', height: '100%' }),
    label: ui.label({ in: root, centerX: 0, centerY: 0, size: 20, stroke: 2, strokeColor: 0x5a2a10 })
  };
};
const water = ui.bar({ in: root, x: 40, y: 40, skin: GoldBar, max: 50, value: 10, words: (value, max) => `Water ${value}/${max}` });
water.value = 42; // runs there
ui.bar({ in: root, x: 40, y: 100, width: 400, seconds: 0, max: 1, value: 0.35 }); // jumps, and takes fractions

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
  onChange: value => console.log('volume', value),
  onEnd: value => console.log('keep', value)
});
volume.value = 30; // calls nothing back
ui.slider({ in: root, x: 520, y: 40, height: 240, vertical: true, value: 7 }); // stands, and grows upwards
```

| Option | Bar | Slider |
| --- | --- | --- |
| `min`, `max` | 0 and 100 | 0 and 10 |
| `value` * | Runs there; `shown` is what is seen on the way | Is there at once |
| `step` | How far apart values are: 1 unless given, and any value at all where `max − min` is no more than 1. `0` is any value | The same |
| `seconds` | How long the whole way takes: 0.5 unless given, `0` to jump | How long the thumb takes for the whole way after a press on the track: 0.3 unless given |
| Besides | `from`, the end that is full first: `'left'` unless given, `'right'`, `'top'` or `'bottom'`; `words(value, max)`, what its label says | `vertical` †; `enabled` *; `onStart`, `onChange(value)` and `onEnd(value)` *; `dragging` can be read |

### Scroll areas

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
for (let i = 1; i <= 12; i++) ui.label({ in: news, size: 26, wordWrap: true, text: `Day ${i}: the beans are a little higher, and the snails came back.` });
news.scrollTo({ y: 300 }, 0.4);

// A map that scrolls across. What lies on it still takes taps.
const map = ui.scroll({ in: root, left: 0, right: 0, top: 480, height: 300, vertical: false });
ui.shape({ in: map, width: 2000, height: 300, color: 0x2f5d8a });
ui.button({ in: map, x: 600, y: 110, text: 'Field 3', onTap: () => console.log('field 3') });
map.scrollX = 300;
console.log('scrolls as far as', map.maxX);
```

What is put into a scroll area is its content, `area.content`. The area measures it by itself. `layout`, `gap`, `padding` and the like, given to the area, are those of the content.

| Option | What it says |
| --- | --- |
| `horizontal`, `vertical` | Whether it scrolls across and down. Both unless given; where the content is no larger than the area it does not |
| `bounce` | Whether the content can be pulled past its ends. It can unless given |
| `throwSpeed` | How far a throw goes: 1 unless given, `0` for none |
| `enabled` * | `false`: a finger does not move the content, and what lies on it still takes taps |
| `skin` † | Its bars. It has none by itself; `skins: { scroll: Bars }` gives them to all |
| `onStart`, `onScroll(x, y)`, `onEnd` * | A finger begins to scroll; the content has moved; it has come to rest |

`scrollX` * and `scrollY` * are where it is, `maxX` and `maxY` how far it goes, and `moving` says whether it moves. `stop()` holds it, and `scrollTo({ x, y }, seconds, easing)` scrolls there. `ui.scrollBar` takes `vertical` † and `stays` †, which keeps it in sight; a bar comes while the content moves and goes 0.2 seconds later unless told.

### Lists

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
      claim.set({ text: job.done ? 'Paid' : `+${job.coins}`, enabled: !job.done });
    },
    show: (state: SkinPressState, selected?: boolean) => back.set({ picture: selected === true ? 'card_on' : 'card' })
  };
}
const jobs: Job[] = Array.from({ length: 200 }, (_, i) => ({ name: `Job ${i + 1}`, coins: 10 + i, done: i % 3 === 0 })),
  list = ui.list({
    in: ui.scroll({ in: root, left: 40, right: 40, top: 40, height: 520, horizontal: false }),
    item: JobRow,
    items: jobs,
    gap: 10,
    // Rows are used again as the list scrolls, so what a button in a row does is said here.
    onShow({ parts: { claim } }, job, index) {
      claim.onTap = () => {
        job.done = true;
        list.refresh(index); // this item has changed: write its row again
      };
    },
    onTap: (job, index, onButton) => console.log(onButton ? 'a button of row' : 'row', index),
    onSelect: index => console.log('selected', index)
  });
console.log('rows made', list.numChildren);
list.splice(0, 1); // the first item goes, and what is selected stays selected
list.scrollToItem(50, 0.3, 'center');

// A grid, as for a bag.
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

A list in a scroll area makes only the rows in sight: a dozen or so for 10,000 items, and pictures of the others are not loaded. Without `item` a row shows `String(item)`. Without `layout` the list is one column whose rows are as wide as the list.

The height of a row can be said in three ways. **Said in the skin**, as `root.natural({ height: 100 })`, it is measured once, however many items there are. **Left out**, it is what the words and pictures of the item need. **Said in `update` or `show`**, it can differ from item to item, as for a row that unfolds when it is selected. The last two measure every item once, when the list gets it: on the Mac of [the table below](#fast-screens) 1,000 rows of words took about 40 milliseconds and 10,000 about 0.4 seconds, and on a phone it is more. What `splice` puts in later is measured alone.

```ts
// A chat: each row is as high as its words.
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
  said: Say[] = Array.from({ length: 60 }, (_, i) => ({ who: i % 2 === 0 ? 'cat' : 'owl', text: 'The gate is open again. '.repeat(1 + (i % 5)) })),
  chat = ui.list({ in: ui.scroll({ in: root, left: 40, right: 40, top: 40, height: 700, horizontal: false }), item: ChatRow, items: said, gap: 12 });
chat.splice(chat.items.length, 0, { who: 'cat', text: 'One more, at the end.' });
chat.scrollToItem(chat.items.length - 1, 0.3, 'end');

// The row that is selected unfolds.
const Folding = (ui: SkinUi, root: SkinBox): SkinRowParts<string> => {
  const title = ui.label({ in: root, left: 20, top: 18, size: 26 }),
    more = ui.label({ in: root, left: 20, top: 70, size: 22, color: 0xa8c8b4, text: 'What is seen once it is open' });
  return {
    update: name => void (title.text = name),
    show(_state, selected) {
      more.visible = selected === true;
      root.natural({ height: selected === true ? 120 : 64 });
    }
  };
};
ui.list({ in: ui.scroll({ in: root, left: 40, right: 40, top: 780, bottom: 40, horizontal: false }), item: Folding, items: ['Spade', 'Rope', 'Bell', 'Map', 'Lens'], selected: 1 });
```

| Option | What it says |
| --- | --- |
| `items` * | What it shows. Another list of items keeps the place and the index that is selected; `scroll.scrollY = 0` goes back to the top |
| `item` † | The skin of a row |
| `itemFor(item, index)` * | Picks the skin of a row by its item, for a list with several kinds of rows |
| `selected` * | The index of what is selected, `-1` for none. Where several are, `allSelected` * has them all |
| `selects`, `several`, `needsSelection` | `selects: false`: a tap selects nothing. `several`: a tap adds one, or takes it away again. `needsSelection`: one is always selected |
| `onShow(row, item, index)` * | A row comes to show an item. It is called as well when a row is only measured, so let it say nothing but how the item looks |
| `onTap(item, index, onButton)` * | A tap on a row. `onButton` says that the finger was on a button in it |
| `onSelect(index)` * | A tap has changed what is selected; comes after `onTap` |

`refresh(index)` writes one row again and `refresh()` all of them. `splice(from, remove, ...items)` takes items out and puts others in. `row(index)` is the row of an item that is in sight, and `scrollToItem(index, seconds, 'start' | 'center' | 'end')` brings one there. `selectedItem` is the item itself.

A list that a skin makes does not know yet what its items are. `fill` tells it once, and gives it back with their type:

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
    return { update: player => void (name.text = `You: ${player.name}`) };
  },
  RankSkin = (ui: SkinUi, root: SkinBox) => ({ rank: ui.list({ in: ui.scroll({ in: root, width: '100%', height: '100%', horizontal: false }) }) });
const { rank } = ui.view(RankSkin, { in: root, left: 40, right: 40, top: 40, height: 500 }),
  players: Player[] = ['Ada', 'Ben', 'Cleo', 'Dan'].map((name, i) => ({ name, mine: i === 2 }));
rank.fill(players, { itemFor: ({ mine }): Skin<Line> => (mine ? Mine : Other), onTap: player => console.log(player.name) });
```

### Tabs and pages

Each part in `ui.pages` is a page, and one of them is seen. Tabs are a list in a row. Joined, each follows the other. Tabs that are given no `items` show the `name` of each page.

```ts
const tabs = ui.tabs({ in: root, x: 40, y: 40, gap: 8 }),
  pages = ui.pages({ in: root, left: 40, right: 40, top: 110, bottom: 40, onTurn: index => console.log('page', index) });
for (const name of ['Daily', 'Weekly', 'Story']) ui.label({ in: ui.box({ in: pages, name, width: '100%', height: '100%' }), size: 28, text: `Jobs: ${name}` });
tabs.pages = pages;
pages.selected = 2; // the tab follows
console.log('tab', tabs.selected);
```

`ui.tabs` takes all options of a list, and `pages` *. Its look is `item`, or `tab` in `skins`.

### Text boxes

```ts
const NameBox: Skin<SkinInputParts> = (ui, root) => {
  root.natural({ width: 400, height: 72 });
  ui.shape({ in: root, width: '100%', height: '100%', color: 0x122a1e, stroke: 2, strokeColor: 0xffd24a, radius: 20 });
  const text = ui.field({ in: root, left: 24, right: 24, top: 0, bottom: 0, size: 28, verticalAlign: 'middle' }),
    prompt = ui.label({ in: root, left: 24, centerY: 0, size: 28, color: 0x86a894 });
  return { text, prompt, show: (state, prompts) => prompt.set({ visible: prompts === true }) };
};
const name = ui.input({ in: root, centerX: 0, y: 200, skin: NameBox, prompt: 'Name your garden', maxLength: 16, enterKeyHint: 'done', onBlur: value => console.log('name', value.trim()) });
ui.input({ in: root, centerX: 0, y: 320, prompt: 'Digits only', restrict: '0-9', inputMode: 'numeric' });
name.text = 'Bean Hill'; // calls nothing back
```

While somebody types, a text field of the browser lies over the box with the same font, size, colour and place, and goes with it when the box moves. An input method, a phone's keyboard, paste and undo are therefore those of the platform; [Text input over a canvas](text-input.md) says more. In a WeChat or Douyin mini game the keyboard of the platform comes up by itself. It has a field of its own above the keys, and the box goes on showing the words while they are typed.

| Option | What it says |
| --- | --- |
| `text` *, `prompt`, `color` | What stands in it; what is shown while nothing does; the colour of the words |
| `maxLength`, `restrict` | The most characters; which ones it takes: `'0-9a-z'`, `'^…'` for those that it does not, or a regular expression |
| `password`, `lines` | Shows dots; takes several lines |
| `inputMode`, `enterKeyHint` | Which keyboard a phone shows, and what its Enter key says |
| `enabled` * | Whether it can be typed in |
| `onFocus`, `onInput(value)`, `onBlur(value)` * | Typing begins; the words change; typing has ended by Enter, by a press elsewhere, or by the keyboard being put away |

`edit()` opens it from code. A phone shows its keyboard only when that comes from a tap. `commit()` ends typing and keeps the words, `editing` says whether somebody types, and Esc brings back what stood there before. `ui.field` is what can be typed in without a frame: it takes the options of words and of a text box together, and `promptColor` for the prompt.

### Windows and toasts

```ts
const popups = ui.popups({ dim: 0.7 }); // one for a screen; its style goes for each of its windows
function ask(question: string): Promise<boolean | undefined> {
  // A window stands in the middle and is as large as what is in it.
  const popup = popups.open<boolean>({ layout: 'column', align: 'center', gap: 30, padding: 44, minWidth: 460 });
  ui.picture({ in: popup.body, loose: true, width: '100%', height: '100%', picture: 'panel' });
  ui.label({ in: popup.body, maxWidth: 480, size: 30, wordWrap: true, text: question });
  const buttons = ui.box({ in: popup.body, layout: 'row', gap: 20 });
  ui.button({ in: buttons, width: 180, text: 'Stay', onTap: () => popup.close(false) });
  ui.button({ in: buttons, width: 180, text: 'Leave', onTap: () => popup.close(true) });
  return popup.closed; // the answer once the window is gone; `undefined` after a tap beside it
}
void ask('Leave the garden? The beans are not picked yet.').then(leaves => console.log('leaves', leaves));

// A panel that slides in from the right, and closes only with its own button.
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
ui.button({ in: side.body, centerX: 0, bottom: 40, text: 'Close', onTap: () => side.close() });

const toasts = ui.toasts();
toasts.show('The harvest is sold');
```

A pause menu is a window as well. The game stands still, and the window moves:

```ts
const popups = ui.popups();
game.pause();
const menu = popups.open({
  layout: 'column',
  align: 'center',
  gap: 24,
  padding: 44,
  onOpened: () => console.log('open, and the game is paused', game.paused),
  onClosed: () => game.resume()
});
ui.picture({ in: menu.body, loose: true, width: '100%', height: '100%', picture: 'panel' });
ui.button({ in: menu.body, text: 'Go on', onTap: () => menu.close() });
```

`popups.open` takes the options for place and layout, which are those of the window, `popup.body`, and these:

| Option | What it says |
| --- | --- |
| `shade`, `dim`, `shadeIn`, `shadeOut` | The colour of the shade; how dark it is, 0.6 unless given; the seconds in which it comes, 0.18, and goes, 0.14 |
| `enter`, `leave` | From where the window comes and where it goes: `{ scale, alpha, x, y, seconds, ease }`, with `x` and `y` as the distance from its place. Unless given it grows from 0.72 in 0.26 seconds and shrinks to 0.8 in 0.14 |
| `tapOutside` | A tap beside the window closes it. It does unless given |
| `back` | Whether `popups.back()` closes it: as `tapOutside` says unless given. Join the back key of a phone or Esc to that call |
| `onOpened`, `onClosed(result)` | It has arrived; it is gone |

`popups.closeAll()` closes all of them, `popups.stack` has those that are open, and hiding `popups.view` hides them all. No touch reaches what lies below a window. What is made later lies above, so make `ui.popups()` and `ui.toasts()` after the screen.

`ui.toasts({ skin, top, step, most, seconds, layer })` shows the newest one at `top`, `'33%'` of the window unless given. Each older one stands `step` higher, 76 unless given, or as much as it is high where that is more. At most `most` are seen, 3 unless given, each for `seconds`, 1.7 unless given.

### Motions

Several parts begin together, and each goes its own steps:

```ts
const badge = ui.picture({ in: root, x: 300, y: 200, picture: 'coin', anchor: [24, 24], scale: 0 }),
  words = ui.label({ in: root, x: 230, y: 270, size: 28, alpha: 0, text: 'Level up' }),
  rise = ui.motion([
    [badge, [{ to: { scaleX: 2, scaleY: 2 }, seconds: 0.3, ease: 'backOut' }]],
    [words, [{ wait: 0.2 }, { to: { alpha: 1 }, seconds: 0.2 }]]
  ]);
void rise.play().then(() => console.log('done'));
```

A step is `{ to, seconds, ease }`, or `{ to }` for a change at once, or `{ wait: seconds }`. `{ loop: true }` as the third thing of a track begins it again at its end, each time with what the part had before the motion. `play()` runs all of it from the start. Played again, it begins with what the parts had before the first time; a value that the game has changed since then is kept, and begun with. `pause()` holds everything where it is and `resume()` goes on from there; `stop()` ends it there. `onEnd` comes when `play()` resolves.

A part that grows in a row or a column takes more room and pushes its neighbours away. Put it in a box of a fixed size to keep them where they are:

```ts
// A button that breathes. `centerX` and `centerY` let it grow from its middle.
const column = ui.box({ in: root, centerX: 0, top: 400, layout: 'column', align: 'center', gap: 20 }),
  place = ui.box({ in: column, width: 240, height: 80 }),
  begin = ui.button({ in: place, centerX: 0, centerY: 0, width: 240, height: 80, text: 'Begin' }),
  tries = ui.label({ in: column, size: 24, text: 'Three more tries today' }),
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
game.after(0.3, () => console.log('larger', begin.scaleX > 1, 'and nothing was pushed', tries.y === before));
```

What no steps describe is worked out in every frame. `ui.time.follow` calls back with the seconds since the last one, until it is stopped:

```ts
// A coin that turns without end.
const coin = ui.picture({ in: root, x: 360, y: 400, picture: 'coin', anchor: [24, 24] }),
  turning = ui.time.follow(seconds => {
    coin.rotation += 180 * seconds;
  });
coin.own(() => turning.stop()); // it ends with the coin
```

A part that comes from the side is moved by its `anchorOffsetX` or `anchorOffsetY`, from some way off to nothing. No box goes by these two: the neighbours stay, and a box that is arranged in the middle of the motion leaves the part where it ends. The place of a part is that of `anchor`:

```ts
// The rows of a list rise into place one after another.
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

What a box holds ends with it: other parts, and sprites of the game such as those of `game.sprite` or `game.text`. Take a sprite out first where it should stay.

## How touches are read

- **A tap** is a finger that comes down on a control and is lifted over it. In between it may leave and come back. Lifted elsewhere it is no tap, and neither is one that the system takes away, as when a call comes in.
- **A button stays down until its finger is lifted**, also while the finger is beside it. A row of a list does the same.
- **Scrolling takes over.** When the finger that holds a button or a row begins to scroll the area around it, the button comes up at once and there is no tap. The same goes for a control that is disabled, hidden or disposed.
- **Scrolling begins** after 5 units in a direction. What the finger moved until then is not lost: the content catches up.
- **Past an end** the content follows half as far, and comes back in 0.3 seconds.
- **A throw** goes by the last four frames before the finger is lifted, as in Egret 5. A finger that rests for a frame or two at the end still throws.
- **A press on content that is thrown** stops it. Lifted without a move, the finger taps what lies under it.
- **A scroll area in another** takes the moves in the directions it can scroll; the others go to the outer one.
- **A slider** follows the finger that holds its thumb. A press on the track slides the thumb there, and `onChange` and `onEnd` come when it has arrived. A drag that begins on a slider does not scroll what is around it.
- **A button in a row** and the row both answer a tap; `onButton` tells them apart. First the item is selected, then `onTap` comes, then `onSelect`.
- **A text box** opens with a tap, not with a scroll that begins on it. Typing ends, and the words stay, when the player presses elsewhere and when the box is hidden, disabled, disposed, or its window closes.
- **The empty room of a box** takes no touches; `solid: true` makes it take them. The body of a window does so by itself.
- **The wheel** scrolls the area under the pointer, and the outer one once that is at its end.

## Coming from EUI

| Then | Now | Names of its parts in a skin |
| --- | --- | --- |
| `Group`, `Component`, `Panel` | `ui.box`; for a whole skin `ui.view` | Your own |
| `Image` | `ui.picture` | |
| `Label` | `ui.label` | |
| `BitmapLabel` | `ui.digits` | |
| `Rect` | `ui.shape` | |
| `Button` | `ui.button` | `labelDisplay` → `label`, `iconDisplay` → `icon` |
| `ToggleButton`, `CheckBox`, `ToggleSwitch` | `ui.toggle` | The same |
| `RadioButton` | `ui.radio` | The same |
| `HSlider`, `VSlider` | `ui.slider`, with `vertical: true` where it stands | `track`, `thumb`, `trackHighlight` → `fill` |
| `ProgressBar` | `ui.bar` | `thumb` → `fill`, `labelDisplay` → `label` |
| `Scroller` | `ui.scroll` | `horizontalScrollBar` → `barX`, `verticalScrollBar` → `barY` |
| `HScrollBar`, `VScrollBar` | `ui.scrollBar` | `thumb` |
| `List`, `DataGroup` | `ui.list`, with `selects: false` for the second | `{data.…}` of a row's skin goes into `update(item)` |
| `TabBar`, `ViewStack` | `ui.tabs` and `ui.pages`, joined with `tabs.pages` | |
| `TextInput`, `EditableText` | `ui.input`, `ui.field` | `textDisplay` → `text`, `promptDisplay` → `prompt` |
| `TweenGroup` | `ui.motion` | `play()` always starts over, as `play(0)` did |
| The theme, `default.thm.json` | `skins` of `createSkinUi` | |

| Then | Now |
| --- | --- |
| `horizontalCenter`, `verticalCenter` | `centerX`, `centerY` |
| `percentWidth`, `width="50%"` | `width: '50%'` |
| `anchorOffsetX`, `anchorOffsetY` | `anchor: [x, y]`. Written on the part itself they move it aside, as a motion does |
| `includeInLayout="false"` | `loose: true` |
| `includeIn="a"` | `visible` with `collapse: true`, changed in `show` |
| A group with `touchThrough="false"` | `solid: true`. A box lets touches through, as `touchThrough="true"` does |
| `scale9Grid="x,y,w,h"` | `[x, y, width − x − w, height − y − h]` in `slices`, with the size of the picture |
| `fillMode="repeat"`, `"clip"` | `fill: 'repeat'`, `'clip'` |
| `HorizontalLayout`, `VerticalLayout`, `TileLayout` | `layout: 'row'`, `'column'`, `'grid'`. Their `gap` was 6 unless given; here it is 0 |
| `horizontalAlign="justify"`, `"contentJustify"` | `'stretch'`, `'grow'` |
| `requestedColumnCount`, `orientation="columns"` | `columns`, `down: true` |
| `columnAlign="justifyUsingGap"`, `"justifyUsingWidth"` | `spread: 'gaps'`, `'cells'`. For `rowAlign` it is `spreadRows` |
| `ellipseWidth="32"` | `radius: 16` |
| `currentState = 'got'` | A function that the skin returns, such as `look('got')`, which says every value for every state |
| `{hostComponent.data.name}`, `Watcher` | Nothing is watched: write `label.text = …` where the value changes |
| `TOUCH_TAP`, `Event.CHANGE` | `onTap`, `onChange` of a control; `onSelect` for a list; `ui.onTap(part, callback)` for any other part |
| `ItemTapEvent.ITEM_TAP` | `onTap(item, index, onButton)` of the list |
| `preventDefault()` in `Event.CHANGING` | Set `list.selected` back in `onSelect`. That is before anything is drawn |
| `itemRendererFunction`, `itemRendererSkinName` | `itemFor`, `item` |
| `addItemAt`, `removeItemAt` of `ArrayCollection` | `list.splice(…)`. `itemUpdated(item)` is `list.refresh(index)` |
| `allowMultipleSelection`, `requireSelection` | `several`, `needsSelection` |
| `viewport.scrollV`, `scrollPolicyH="off"`, `bounces` | `scroll.scrollY`, `horizontal: false`, `bounce` |
| A scroll bar with `autoVisibility = false` | `stays: true` |
| `labelFunction`, `slideDuration="200"` | `words`, `seconds: 0.2`: seconds, not milliseconds |
| `direction="rtl"`, `"ttb"`, `"btt"` | `from: 'right'`, `'top'`, `'bottom'` |
| `displayAsPassword`, `multiline`, `maxChars` | `password`, `lines`, `maxLength` |

A skin with states of its own becomes a function that says all of them:

```ts
// In EXML: <e:Skin states="open,taken">, with `source.taken="…"` and `includeIn="taken"`.
function GiftSkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 180, height: 180 });
  const back = ui.picture({ in: root, width: '100%', height: '100%', picture: 'card_on' }),
    taken = ui.label({ in: root, centerX: 0, bottom: 20, size: 24, text: 'Taken' });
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

## Different from Egret 5 on purpose

| Egret 5 | Here |
| --- | --- |
| A touch that the system takes away counts as a tap, and content that was dragged is thrown | Neither: the content stays where it is |
| Two fingers on one button make two taps; lifting any finger brings all buttons up | One tap, and each finger holds only what it pressed |
| A button or a row that is held looks held while the area around it scrolls, until the finger is lifted | It comes up when the scrolling begins |
| A button that is taken off the stage while it is held keeps looking held | It comes up at once |
| A radio button whose group is disabled still sends `TOUCH_TAP` | What is disabled takes no taps |
| A switch turns when a scroll that began on it ends there | It does not |
| A second finger on an area that is dragged makes it jump, and taps a row as well | Only the first one counts, also on a slider |
| A drag along a slider scrolls the area around it, too | It moves the slider alone |
| An inner scroll area that cannot scroll that way holds the finger for some frames; a drag that leans moves both | The longer direction of the drag decides, and it goes at once to the area that can scroll that way |
| `CHANGE_END` comes with every finger that is lifted | `onEnd` comes only after a scroll |
| `CHANGE` of a list comes a frame later | `onSelect` comes at once |
| `TabBar.selectedIndex`, set by code, does not turn the `ViewStack` | It does, and `pages.onTurn` hears of every turn |
| With `slideDuration="0"` a press on the track of a slider sends only `CHANGE` | `onStart` and `onEnd` come as well |
| Another `dataProvider` goes back to the top | The place stays; `scroll.scrollY = 0` goes back. The index that is selected stays in both |
| A list that becomes shorter while it is at its end leaves a gap until it is touched | It goes to its new end |
| Where several are selected, the newest comes first | It comes last in `allSelected`; when one is taken away, `selected` is the one chosen last among the others |
| A bar that gets a value on its way jumps to its last goal first | It goes on from what it shows |
| A bar with `maximum="1"` is either empty or full | It takes fractions |
| A scroll bar goes 12 frames after the content rests | It goes after 0.2 seconds, whatever the frame rate |
| A `Rect` with an outline and round corners has thin gaps in its corners | It has none |
| `CHANGE` of typing comes a frame later, once for each key but with the last words | `onInput` comes with each key |
| A drag that begins on a text box has to go some units farther before the area scrolls | 5 units, as everywhere |
| Enter does nothing in a box of one line | It ends typing, and Esc brings back what stood there |
| The browser's field stays when its box is hidden or disabled | Typing ends, and the words stay |
| A password is seen while it is typed | It is dots then, too |
| The speed of a throw is taken from whole milliseconds | It is taken from the exact time. At 60 frames a second the same throw ends at most 4.4% of its way elsewhere |

The wheel, windows over a shade, toasts, the safe area and the long press are new. So are a `splice` that keeps the selection, and parts that take no room while they are empty.

## When something is wrong

| What is seen | Why |
| --- | --- |
| `A part of an interface has to be put somewhere: …` | `in` is missing |
| `right and bottom of a part have no effect in a plain sprite, …` | An edge or the middle is given to a part in a plain `Sprite`. Put a `ui.box` or `ui.screen()` around it |
| `The interface has no picture called …` | `picture` gave `undefined` for this name |
| `The picture … could not be loaded from …` | The address is wrong, or the file is no picture |
| `The font … is not at …: the server answers 404.` | The address of the bitmap font is wrong |
| Words do not break into lines | Nothing decides their width: give `width`, `maxWidth`, or `left` with `right` |
| Controls move with the camera | They lie on `game.world`. An interface belongs on `game.ui`, where `ui.screen()` is |
| A control takes no taps | Something lies over it: a `solid` box, the shade of a window, a screen that was not hidden |

## Fast screens

Milliseconds on a Mac with an Apple M4 Pro, in headless Microsoft Edge 159, beside the EUI of Egret 5.4.1 with the same looks and words. The first line of each group is the time until the first frame is drawn. The others are what the main thread works in one frame, as the mean of 300 frames. The machine had other work to do as well. A phone was not measured, and is slower.

| What the screen holds | EUI of Egret 5.4.1 | Skin UI | Skin UI, `on-demand` |
| --- | --- | --- | --- |
| 1,000 shapes: made, with the first frame | 218 | 15 | 14 |
| at rest | 0.30 | 0.89 | 0.03 |
| one changes its colour in each frame | 0.42 | 0.52 | 0.35 |
| all move in each frame | 0.27 | 1.01 | 1.31 |
| 1,000 buttons with words: made, with the first frame | 48 | 33 | 37 |
| at rest | 0.59 | 4.04 | 0.04 |
| one changes its words in each frame | 0.70 | 5.65 | 4.47 |
| all move in each frame | 0.57 | 5.56 | 5.50 |
| A list of 10,000 rows: made, with the first frame | 7 | 16 | 16 |
| at rest | 0.06 | 0.23 | 0.08 |
| scrolls 37 units in each frame | 0.22 | 0.57 | 1.03 |
| scrolls 1,100 units in each frame, so that every row is another | 0.50 | 3.71 | 3.71 |

Drawing a frame costs more here than in EUI: a button with a picture and words is six display objects, and a game that draws all the time goes through each of them in every frame. While nothing changes, `on-demand` saves nearly all of that.

- Give a menu that rests `play({ renderMode: 'on-demand' })`. A picture that has not changed is then not drawn again, and the clock goes on.
- Give a game that moves all the time `play({ frameRate: 30 })` where a phone gets warm. It draws half as often on a 60 Hz screen, and everything keeps its pace.
- Put a long list into a scroll area and say the height of a row in its skin, so that one row is measured and not all of them.
- Load the pictures of rows first, or give them a `width` and a `height`. A picture that is not there yet is 0 high, and what lies below it moves when it comes.
- Make many changes at once in `box.together`.
- Load small pictures in one call, so that they share a page.
- Take pages that do not show off the stage: `box.removeChild(page)`, and `addChild` when their turn comes. What is only hidden is not drawn, and yet counts towards what [one frame holds](graphics.md).

## Not there yet

- Moving between buttons with a keyboard or a gamepad, and words for a screen reader. [Controls that only keep state](ui-controls.md) have both.
- A stop at each page of a scroll area. Call `scrollTo` in `onEnd`.
- A text box does not say whether Enter or a press elsewhere ended the typing. A message is better sent with a button.
- Letting go of loaded pictures before the game ends.
- Games of `play3d`: `createSkinUi` takes the game of `play`, and TypeScript refuses the other.

## What was checked

- `tests/web/skin-ui.test.mjs` runs the built entry in Node, with a stand-in for the page. It holds the rules of this page: where parts stand, where words break, what each touch does, lists, windows, typing, and what is left when a part ends.
- Every piece of code on this page was compiled with strict types against the declarations of the engine. Each then ran without an error in headless Microsoft Edge 159 on macOS, once with WebGPU and once with WebGL2.
- On 2026-12-24 the same touches were played to screens of the EUI of Egret 5.4.1 and to the same screens made here, and the places, sizes, words and states of the parts were compared in every frame. Of 163 series of touches with 495,404 values, 56 were the same throughout, 107 differed only in what [the table above](#different-from-egret-5-on-purpose) names, and none differed in anything else. Boxes, rows and cells that are as high as their words stood the same at all 247 places. In 2,000 interfaces made at random, every part stood where a layout from the beginning puts it after each of 120,000 changes. This bench needs the code of Egret 5 and is not part of the repository.
- Not tried: Safari, Firefox, a phone, a WeChat mini game, the native hosts, and a real input method.
