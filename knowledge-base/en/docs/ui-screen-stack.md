# The screen stack

English | [简体中文](../../Cns/docs/ui-screen-stack.md)

A game with more than one screen needs the same rules every time. A shop opens over the map and the map waits behind it. A dialog asks a question and gives the answer to whoever asked. The back key closes what is in front, but not the screen the game starts from. Two dialogs do not appear over each other. `createUiScreenStack` of `@egret/engine/ui` keeps these rules. It draws nothing: each screen is made by its definition, and the stack tells it, through its handle, when it is shown, covered, revealed, put in front or closed.

## Layers

| Layer | What it is | Covers what is under it |
| --- | --- | --- |
| `page` | A whole screen: the map, a shop, a bag. Pages form a stack | A page with `fullScreen` (the default) covers the pages under it |
| `popup` | A panel over the pages: a menu, a picker, item details | Never |
| `modal` | A question that must be answered: one is shown at a time, and the others wait their turn | Never |

The screen in front, the `active` one, is the modal shown, or the top popup, or the top page. Only it should take input.

## Use

```js
import { createUiScreenStack } from '@egret/engine/ui';

const screens = createUiScreenStack();
const Shop = {
  id: 'shop',
  layer: 'page',
  open(context) {
    const panel = drawShop(context.params.tab);       // what the game draws
    return {
      show: () => (panel.visible = true),
      cover: () => (panel.visible = false),          // a full-screen page went over it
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
if (await screens.open(Confirm, { text: 'Sell the sword?' })) sell();
```

- `open(screen, params)` opens a screen: it takes its place at once and is shown when its `open` settles. The promise settles when the screen closes: with what was given to `context.close(result)` or `close(screen, result)`, or with undefined when the back key, `popTo`, `replace` or `closeAll` closed it. A page that is never awaited may be opened without `await`.
- Opening a screen that is open, or still being made, with equal parameters gives the same promise, so a double tap opens one reward. With other parameters it is refused with `UI_SCREENS_ALREADY_OPEN`: queue such screens in the game, one after another.
- `back()` does what the back key does: what the `back` of the screen in front says. That is `'close'` (the default), `'none'`, or a function to call. It never closes a page that is alone on the stack. It resolves to whether something was done. Bind Escape and Android's back key to it.
- `replace(page, params)` closes the top page and opens another in its place. `popTo(screen)` closes everything over a screen. `closeAll(layer?)` closes a layer, or everything, waiting modals too.
- `context.signal` is aborted when the screen closes: give it to a request the screen starts. `context.covered` and `context.active` say how it stands now.
- `snapshot()` gives the ids of the pages, popups, the modal shown, the modals waiting, the screen in front and the covered pages. `onChange(listener)` is told after each change; by default, a call that changes nothing, such as a close of a screen that has closed, `popTo` of a screen with nothing over it or `closeAll` of an empty layer, tells it nothing.

## The order of calls

Opening calls `open`, then `show`, then `cover` on the pages it hides, then `deactivate` on the screen that was in front and `activate` on the new one. Closing calls `deactivate` if it was in front, `hide`, `close`, then `reveal` and `activate` on what is in front after it. Then the next waiting modal opens. Several screens closed by one call, such as `popTo` and `closeAll`, are closed top first, and the stack moves the front once, after all of them.

A screen whose `open` throws or rejects is not kept, and its promise rejects with what was thrown. A handle call that throws does not stop the stack: the change is completed, the first failure rejects the call that made the change, and later ones go to `onError`, or to the page. For `open` and `replace`, whose promise is the screen's result, every such failure goes to `onError`. An `onError` or a listener that throws is told to the page, and the change goes on.

## When calls take effect

Each call takes effect in the order it was made, in a turn of its own after the call returns, and none waits for a screen's own `open`. A screen holds its place while its `open` is pending and is shown when it settles, so a screen asked for later may be shown first, above or under it as their places say. A screen's `open` may await the stack, for example to ask a question with `await screens.open(Confirm)`. A screen closed while it is made is never shown: its promise settles and its signal is aborted at once, a handle its `open` gives later is only told `close`, and what its `open` throws afterwards concerns nobody. The back key closes a screen still being made, unless it is the only page or its `back` is `'none'` or a function; a function is called only for a screen that is shown.

Screens are made side by side. A screen that needs what another loads awaits that loading in its own `open`. A loading screen that should stay until a page is shown is closed from that page's `show`; `await screens.open(Game)` would wait until the game closes:

```js
const Game = {
  id: 'game',
  layer: 'page',
  async open(context) {
    const level = drawLevel(await loadLevel(context.signal));   // Loading stays on screen meanwhile
    return { show: () => void screens.close(Loading), close: () => level.dispose() };
  }
};
void screens.open(Loading);
void screens.open(Game);
```

`createUiScreenStack({ calls: 'in-turn' })` keeps the order of 7.2, in which each call waits for the ones before it, a screen still being made included, and a call that closes the modal, such as `close` or the back key, settles once the next waiting modal that can be made is shown, or none is left waiting. Listeners are told as in 7.2: also after a `popTo`, `closeAll`, `dispose()` or a screen's own close that closed nothing, and of a modal that fails to be made once the next waiting modal that can be made is shown, or none is left waiting. It suits screens written for that order, such as a page that uses what the page opened before it loaded. Its known stalls stay: a screen whose `open` awaits a call on the same stack never opens, and `dispose()` never settles after it; a screen whose `open` never settles holds every later call, the back key and `dispose()` included, and its signal is not aborted; when that screen is the next modal, the call that closed the modal before it does not settle either, and listeners are not told of a modal that failed before it. For screens whose `open` returns a handle at once, both orders give the same result, except that only `'in-turn'` tells listeners after a call that closed nothing.

## Limits and refusals

A stack holds 32 screens, open, being made or waiting, unless `maxScreens` (at most 256) says otherwise; a screen closed while it is made stops counting at once. Options it cannot use, such as `calls` other than `'at-once'` and `'in-turn'`, are refused with `UI_SCREENS_OPTIONS_INVALID`. A definition without an id of letters, digits, `.`, `-` and `_`, a layer or an `open` function is refused with `UI_SCREENS_DEFINITION_INVALID`. A full stack refuses with `UI_SCREENS_FULL`, and one that is being or has been disposed, from the call of `dispose()`, with `UI_SCREENS_CLOSED`; a second `dispose()` gives the promise of the first.

## What is checked

`tests/ui/ui-screen-stack.test.mjs` checks the stack in Node:

- pages covering and revealing, and the back key on the first page;
- results, and signals that are aborted;
- the modal queue, and a waiting modal closed without being made;
- the same promise for equal parameters, and refusal for others;
- `back` policies, `popTo`, `replace` and `closeAll`;
- screens that fail to be made, and handles that throw;
- in both orders: calls from inside a screen's own `open`, a screen whose `open` never settles, a screen closed while it is made, the back key, `popTo` and `closeAll` on screens being made, and the limit on screens;
- calls in one turn, `replace` after another call, a close of a screen that is not open, and hooks, `onError` and listeners that throw;
- calls that wait for one another with `calls: 'in-turn'`, and when `close`, the back key and `closeAll` settle there while modals wait their turn;
- what listeners are told: nothing after a call that changes nothing, and with `calls: 'in-turn'` what 7.2 told them;
- refusals, from the call of `dispose()` on.

The stack draws nothing, so pictures and input are checked with the screens built on it.

## Design notes

LumioGames LGUI has five layers, a stack and a modal queue, results given back on close, and a check for the same parameters when a screen is opened twice. These rules follow that design, which was studied as a reference; none of its code is used. Here the stack is separate from drawing and from any screen format, so a `play` game, a managed UI root or the data-described screens can each use it.

No call waits for a screen's own `open`, because a stack that holds its calls while code it called runs stops for good when that code calls it back. The navigation stacks studied for this, Flutter's `Navigator` (3.32.0), Phaser's `SceneManager` (v3.90.0), Godot's `SceneTree` (4.4-stable) and the postponed transitions of Android's `androidx.fragment`, apply a call in a short step and let a screen load inside itself. They were read for their behaviour only; none of their code is used.

## November 27 device follow-up

November 27 follow-up: the existing screen-stack and named UI tester Node cases passed 12/12. The physical browser probes exercised modal blocking/confirmation and selected view lifetimes; they do not qualify every screen stack transition on devices. [Device observations and remaining coverage](november-27-claude-hardware.md).
