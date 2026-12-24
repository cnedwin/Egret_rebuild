# Control state

English | [简体中文](../../Cns/docs/ui-controls.md)

`@egret/engine/ui` has eight controls that hold the state of something a player operates: a virtual stick, a button, a hover, a switch, one choice out of several, one value out of a range, a scroll position, and a text field. They belong to M3.4, [#90](https://github.com/cnedwin/Egret_rebuild/issues/90).

What these controls are to someone who cannot see them is described by the [semantic tree](ui-semantics.md), which reads the same state.

They own state only. A control adds no listener of the page, draws nothing and decides no routing: it listens on a display object for the events of the [contact input](multi-pointer-input.md) or of the [hover input](pointer-hover.md), and reports changes through callbacks. The application paints each state. `createControlKeys` binds the [usual keys](#keys) of a control to the same methods a pointer reaches. Callbacks such as `onActivate` run while the press is being delivered and must return at once: an `async` callback returns a promise, which the input refuses with `POINTER_INPUT_CALLBACK_FAILED` (cause `ASYNC_EVENT_HANDLER`). Start the work and let it run, `onActivate: () => { void openCard(); }`, and report its failure yourself.

| Factory | Holds | Driven by |
| --- | --- | --- |
| `createMovementControl` | A direction of length at most one | One contact dragged from its own origin or a fixed center |
| `createActionControl` | Pressed, and a count of activations | A press that is released |
| `createHoverControl` | Hovered | A mouse or a pen over the target or a descendant |
| `createToggleControl` | Checked | An activation flips it |
| `createSelectionGroup` | One selected key of several | An activation of an item, or movement among them |
| `createRangeControl` | One value out of a range | A press on the track, a drag from there, or a call |
| `createScrollControl` | The offset of one axis of a viewport | The wheel, a drag of the scrollbar thumb or of the content, or a call |
| `createTextFieldControl` | The text of a field, and whether it is being edited | An activation opens an editor over it |

Every control has `enabled`, `setEnabled` and `dispose`. After `dispose` its methods throw `UI_CONTROL_CLOSED` and its subscriptions are gone. Options that are not sound are refused with `UI_CONTROL_OPTIONS`.

## Movement and action

```js
import { createActionControl, createMovementControl } from '@egret/engine/ui';

const stick = createMovementControl({ input, target: pad, radius: 40, onMovement: value => player.steer(value.x, value.y) });
const fire = createActionControl({ input, target: button, onActivate: () => player.fire(), onPressChange: pressed => paint(pressed) });
```

`input` is the contact input, and `target` the display object whose contacts the control takes. A movement control takes one contact and refuses a second without stealing the first. Its `value` is displacement from an origin divided by `radius`, clamped to length one, and zero at or below `deadZone` (a tenth of the radius by default). Release, cancellation, disabling and disposal all end at zero. `setDirection(x, y)` sets the same value from keys or a script.

- Omit `center` for a floating stick: the origin is where the contact began, and radius and dead zone are in logical stage units. This is the original behavior, even on a transformed target.
- Set `center: { x: 60, y: 60 }` for a fixed stick: the center, radius and dead zone are all in the target's local coordinate system, including through ancestor transforms. An off-center down gives a direction immediately. Captured movement still works beyond the target. If a transform becomes singular while moving, the control retires the owner and returns to rest.
- `setGeometry({ radius: 50, deadZone: 5, center: { x: 65, y: 65 } })` replaces the geometry; an omitted center restores a floating stick, and an omitted dead zone restores the default. A change retires the current owner and resets the value to zero. A fresh down is needed: subsequent moves or the terminal of the old contact cannot re-arm or release a new owner. Geometrically equal updates do not interrupt a press. Invalid geometry is rejected without changing the held state (`UI_CONTROL_RADIUS` for invalid radius/dead zone, `UI_CONTROL_OPTIONS` for invalid center). The center is copied, not retained as a mutable reference.

An action control is `pressed` while its owning contact is down. Choose its pointer activation policy with `activation`:

| Policy | Activates on |
| --- | --- |
| `'capturedRelease'` (default) | The captured contact ends on its route, even after leaving the surface. Existing controls retain this behavior. |
| `'releaseInside'` | The captured contact ends inside the target's current authored `hitArea` rectangle. Leaving and returning is allowed. |
| `'tap'` | The captured contact ends inside that rectangle and never moved farther than `tapTolerance` from down, including the terminal sample. Returning after a swipe does not qualify. |

Inside is measured in target-local coordinates (left/top included, right/bottom excluded); a missing hit area or singular transform cannot satisfy the inside condition. `tapTolerance` is a nonnegative distance in logical stage units, 12 by default, and can be provided only with `activation: 'tap'`. Leaving the surface or exceeding the tap tolerance does not transfer ownership or create another press. A cancelled contact releases without activating. `press()` and `release()` are the scripted equivalents and do not use pointer geometry: a release activates only when a press is outstanding. Disabling clears a held press without an activation. `activationCount` counts activations.

## Hover

```js
import { createHoverControl } from '@egret/engine/ui';

const over = createHoverControl({ hover, target: button, onHoverChange: hovered => paint(hovered) });
```

`hover` is the hover input. `hovered` is true while a mouse or a pen is over `target` or one of its descendants. A pointer that goes from one descendant to another has not left the control, and no change is reported. With two pointers the control stays hovered until the last one leaves.

A disabled control is not hovered. The pointer may still be over it, and enabling the control again finds it there. When the target or a descendant leaves the stage under the pointer, the control still learns that the hover ended: it follows `hover.observe` as well as the events on its target.

### Rows of a managed list

The binding of a row of a [managed list](ui-data-panel.md) is given `context.target`, the display object of that row. The controls listen on it as on any other:

```js
bind(context) {
  const pointed = createHoverControl({ hover, target: context.target, onHoverChange: repaint });
  const held = createActionControl({ input, target: context.target, onActivate: () => open(context.key), onPressChange: repaint });
  rows.set(context.key + ':' + context.bindingGeneration, { pointed, held });
  return { content, measuredHeight };
},
unbind({ key, bindingGeneration }) {
  const row = rows.get(key + ':' + bindingGeneration);
  row.held.dispose(); row.pointed.dispose(); rows.delete(key + ':' + bindingGeneration);
},
```

Dispose the controls in `unbind`. A row is recycled inside a commit of the root and its hover ends there, so a callback that repaints should wait until the commit is over, as with `queueMicrotask`. A pointer that rests while the list scrolls sends nothing: call `hover.sync()` after the commit, and the row that came under the pointer is the one pointed at. The [dropdown example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-dropdown/README.md) does all of this.

## Toggle

```js
import { createToggleControl } from '@egret/engine/ui';

const sound = createToggleControl({ input, target: box, checked: true, onChange: checked => audio.setMuted(!checked) });
```

A completed press flips `checked` and reports the new value. `toggle()` is one activation from a key or a script, and does nothing while the control is disabled. `setChecked(value)` sets the value without an activation, also while disabled, and reports a change only when the value differs. `pressed`, `press()` and `release()` are those of the action control inside it. Pass `activation` and `tapTolerance` as for an action control, for example `activation: 'releaseInside'` so a press dragged off the switch does not flip it; `capturedRelease` stays the default.

## One of several

```js
import { createSelectionGroup } from '@egret/engine/ui';

const level = createSelectionGroup({
  input,
  items: [{ key: 'easy', target: a }, { key: 'normal', target: b }, { key: 'hard', target: c, enabled: false }],
  selected: 'normal',
  onChange: (selected, previous) => apply(selected),
});
```

This is the state of a radio group, a segmented control, a row of tabs or a listbox with a single selection. `items` are one to 256 entries with distinct keys and distinct targets, in the order movement follows. Without `selected` nothing is selected until an item is chosen; after that one item always is. `activation` and `tapTolerance` apply to the press of every item, as for an action control: with `'releaseInside'` a press released off its item selects nothing. Movement and `select()` do not use pointer geometry.

A completed press on an item selects it. `select(key)` does the same by name, and `next()`, `previous()`, `first()` and `last()` move the selection among the enabled items. Each returns whether the selection changed. Movement wraps past either end unless `wrap` is false. With nothing selected, `next()` starts at the first enabled item and `previous()` at the last.

A disabled item is skipped by movement and refuses a press and `select`. Disabling the selected item leaves it selected, as a disabled checked radio button stays checked. `setEnabled(false)` on the group refuses every way of selecting. An unknown key is refused with `UI_CONTROL_UNKNOWN_ITEM`.

**Tabs** are this control with a panel for each key: show the panel of `selected` and hide the others. An object that is not visible takes no press and no focus, so nothing more is needed to keep a hidden panel quiet. The [tabs example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-tabs/README.md) does this, and the [semantic tree](ui-semantics.md#tabs-and-progress) has the roles for it.

## Value in a range

```js
import { createControlKeys, createRangeControl } from '@egret/engine/ui';

const volume = createRangeControl({
  input, target: track, length: 120, min: 0, max: 100, step: 5, value: settings.volume,
  onChange: value => { settings.volume = value; redraw(); },
  onDragChange: () => redraw(),
});
keyboard.registerTarget({ id: 'volume', target: track });
createControlKeys({ keyboard, target: track, kind: 'range', control: volume, page: 4 });
```

A slider: one value out of a range, such as a volume, a share or an amount. `target` is the track. A press on it moves the value to where it was pressed, and the same contact then drags it, also outside the track, until it is released. A second contact is refused while one drags. The application draws the track and the thumb from `value`, or from `fraction`, which is the value as a share of the range from 0 to 1.

- **The track** is read in the coordinates of `target`, so a track that is moved or scaled, or that sits inside something scaled, needs nothing more. `length` is how long it is, and `start` where it begins, which is 0 unless said. `axis: 'y'` is a vertical track, on which the value grows upward.
- **Values.** The range runs from `min` to `max`, which are 0 and 100 unless said. Its values are `min` and every `step` from it, 1 unless said, and the far end is always a value, also when no whole step reaches it. A number between two values goes to the nearer, and one halfway goes up.
- **`setValue(n)`** sets the value from the application, also while the control is disabled, and brings the number to a value of the range. `stepBy(steps)`, `toMin()` and `toMax()` are what keys and scripts call, and do nothing while it is disabled. Each returns whether the value changed, and `onChange(value, previous)` is told only then.
- **`dragging`** is true from the press to the release, and `onDragChange` reports it, so that a thumb is painted as held. Disabling or disposing the control ends a drag.

Its keys are those of a native slider, listed under [Keys](#keys). To someone who cannot see it, it is a [`slider`](ui-semantics.md) with its `range`.

An amount that is changed by steps and has no track needs no control of its own. The keys of a range take any object with `enabled`, `stepBy`, `toMin` and `toMax`, so the application binds them to its own amount, puts a button on either side for a pointer, and describes the amount as a [`spinbutton`](ui-semantics.md). The [stepper example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-stepper/README.md) shares a fixed total among four amounts this way.

## Scroll position

```js
import { createScrollControl } from '@egret/engine/ui';

const scroll = createScrollControl({
  viewportLength: 140,
  contentLength: rows * rowHeight,
  wheel: { hover, target: viewport, lineLength: rowHeight },
  thumb: { input, target: thumbSprite, trackLength: 140 },
  onScroll: offset => { content.y = -offset; drawThumb(scroll.thumb); },
});
```

The control holds the offset of one axis, `'y'` unless `axis` is `'x'`. `offset` runs from zero to `maximum`, the content that does not fit. `scrollTo`, `scrollBy`, `line`, `page`, `toStart` and `toEnd` return whether the offset changed, and `onScroll` is told each change once. `setLengths(viewportLength, contentLength)` follows a layout or a change of content and clamps the offset to the new range. The application moves its content and clips its viewport.

With `wheel`, a wheel over the viewport or a descendant scrolls by the deltas of that axis: pixel deltas as they are, a line as `lineLength` (40 by default), a page as the viewport. The control consumes a wheel only when the offset moved. At either end it leaves the wheel alone, so a viewport inside another hands the wheel to the outer one, and the outermost hands it to the page under the [wheel policy](pointer-hover.md#wheel). A wheel with the zoom modifier is not a scroll. An ordinary mouse wheel turns only up and down; for a sideways list (`axis: 'x'`) give `wheel.crossAxis: true`, and a wheel that does not turn sideways scrolls it by its up-and-down turn. Leave it off for a sideways list inside a page that scrolls up and down, whose wheel should scroll the page. `wheel.target` is the viewport itself: a wheel over it or any of its descendants counts, a wheel over a sibling of a backing sprite does not.

With `thumb`, one contact on the thumb drags it along a track of `trackLength`, and the offset follows in proportion; a second contact is refused. `scroll.thumb` gives where to draw it: `start` and `length` on the track. The length is the share of the content that shows, never shorter than `minimumLength` (16 by default) nor longer than the track. `dragging` and `onDragChange` report the drag. Cancellation, disabling, disposal and a thumb that leaves the stage all end it.

### Panning the content

With `pan`, a contact that begins on the viewport or on anything inside it drags the content, on empty space or on a row alike:

```js
const scroll = createScrollControl({
  viewportLength: 140,
  contentLength: rows * rowHeight,
  pan: { input, target: viewport },
  onScroll: offset => { content.y = -offset; },
  onPanChange: panning => paintScrollbar(panning),
});
```

`pan.target` is the viewport, which stays where it is while its content scrolls: the clipped container, not the content. A contact pans once it has gone further than `pan.slop` stage units, 12 by default, the distance of a [tap](multi-pointer-input.md). A shorter one stays a press of what it began on, so a tap on a row still activates the row. From then on the content follows the contact one for one, along the axis, from where the contact was when it passed the slop: it does not jump. At either end the content stops and the contact goes on; the content moves again as soon as the contact turns back. A released pan [glides on](#gliding-after-a-pan). `panning` and `onPanChange` report the pan.

`pan.pointerTypes` names the kinds of pointer that pan, `['touch']` by default. Add `'mouse'` to drag with a mouse, as on a kiosk or a game where the cursor stands for a finger, and `'pen'` for a stylus. A wheel, the thumb, the keys and the semantic tree behave as before: a pan is one more way to move the same offset.

When a pan takes a contact, an [action control](#movement-and-action) holding it, a button, a toggle or an item of a selection group, lets its press go at once and its release activates nothing, wherever it ends. A contact that begins on a range control, a movement control or the thumb of a scrollbar inside the viewport belongs to that control and never pans. One contact pans at a time; a second is left to what it began on.

Viewports nest. A contact that begins in several goes to the innermost one whose axis it moved along; one it moved across first, such as a sideways swipe over a vertical list, is left to a viewport outside it. A viewport already at its end in the direction the contact goes hands the contact to a viewport outside it that can still move, as the wheel does; with none outside, it keeps the contact, so that the drag presses nothing.

A list of a [UI root](ui-data-panel.md) pans from the `target` of its handle, the display object that holds its rows: `pan: { input, target: list.target }`, with `onScroll` calling `list.setScrollOffset(offset)` and publishing the root. The rows of a managed list are recycled as they leave the viewport, and the contact belongs to the row it began on, so a pan that begins on a row ends when that row leaves the list, as when the finger is dragged past the list's edge. The list keeps the offset it reached.

### Gliding after a pan

Engine 7.1.0 carries a released pan on, as a list on a phone does. `pan.momentum` is on unless it is `false`, and by default only a touch glides:

```js
const scroll = createScrollControl({
  viewportLength: 140,
  contentLength: rows * rowHeight,
  pan: { input, target: viewport, momentum: { timeConstant: 0.4 } },
  onScroll: offset => { content.y = -offset; },
  onGlideChange: gliding => paintScrollbar(gliding),
});
```

**The speed of the release** is read from the contact's own samples: where it was along the axis and its timestamps, from the moment it began. It is the least-squares slope of place over time of the samples of the last 100 ms before it lifted, the lift included. It depends on where the contact went and when, not on how often frames are drawn or moves are delivered. A contact held still for 100 ms before it lifts leaves no samples in that window and does not glide, and a cancelled contact never glides. A release faster than `maxSpeed`, 8000 units of the viewport a second by default, glides at that speed; one slower than `minSpeed`, 50 by default, does not glide.

**The curve** is an exponential decay with the time constant τ, `timeConstant`, 0.325 seconds by default: the glide loses the same share of its speed in every second. With `v` the speed of the release, after `t` seconds it has gone `v·τ·(1 − e^(−t/τ))` at a speed of `v·e^(−t/τ)`, and it goes `v·τ` in all; its speed falls to about 37% in τ. Its place is worked out from the time since the release, not added up tick by tick, so a fling goes as far at 30 ticks a second as at 120. Once less than half a unit is left it lands where it was going and ends.

**At the ends** the glide stops: the offset stays from zero to `maximum`, and nothing goes past an end or springs back. There is no overscroll. A release toward the end the offset is already at does not glide, and content that gets shorter under a glide ends it at the new end.

**Time** is the [Engine clock](game-clock-contract.md) of the Engine the pointer input belongs to, counted from the release. The glide moves when the host advances the clock and follows its [time scale](game-clock-contract.md#time-scale): slower below 1, held at 0 and while the clock is paused. The speed is measured in the contact's time and spent in game time; at a scale of 1 they are the same.

**Stopping.** A contact that begins on the viewport, or on anything inside it, catches the glide: the content stops where it is, and the contact may pan on from there. When the glide still moved at `minSpeed` or faster, the catching contact presses nothing: a button under it lets its press go as under a pan, so a finger that stops a list does not tap the row it lands on. A slower glide is caught and the press goes on as a tap. Any call that scrolls (`scrollTo`, `scrollBy`, `scrollBy(0)` included, `line`, `page`, `toStart`, `toEnd`), the wheel, a drag of the thumb, `setEnabled(false)` and `dispose()` also end a glide. `gliding` and `onGlideChange` report it.

`momentum.pointerTypes` names the kinds of pointer whose release glides, `['touch']` by default; a kind glides only if it also pans, through `pan.pointerTypes`. `momentum: true` is the default glide, `momentum: false` none. A time constant greater than 0 and no more than 10 seconds, a `maxSpeed` greater than 0 and no more than 1,000,000, and a `minSpeed` from 0 to `maxSpeed` are accepted; anything else fails with `UI_CONTROL_OPTIONS`, as does an `onGlideChange` that is not a function.

A list of a UI root glides as it pans: on each tick of the glide its `onScroll` calls `list.setScrollOffset` and publishes the root. The scroll viewports of [game views](ui-views.md#scrollable-views) glide after a touch pan in the same way, with the default glide; they have no options for it.

## Text field

```js
import { createTextFieldControl } from '@egret/engine/ui';
import { createBrowserTextInput } from '@egret/engine/web/text-input';

const editor = createBrowserTextInput({ canvas, logicalWidth: 480, logicalHeight: 300 });
const name = createTextFieldControl({
  input, target: nameBox, editor, value: sect.name, maxLength: 8, placeholder: '最多 8 个字', label: 'Name',
  field: () => ({ x: 40, y: 78, width: 400, height: 40, fontFamily: 'sans-serif', fontSize: 20, color: 0xf3e9d2 }),
  onChange: value => { sect.name = value; redraw(); },
  onEditingChange: () => redraw(),
});
```

The control holds the text of a field the application draws. It types nothing itself. A completed press on `target`, or `edit()` from a key or from [assistive technology](ui-semantics.md), asks `editor` to show a field over the place `field()` names, and the control then is `editing`. The [platform text input](text-input.md) is such an editor as it is, so an input method, the on-screen keyboard of a phone, paste and selection are the platform's own. That is how a player types Chinese into a drawn field.

- **`field()`** is asked each time an edit begins. It returns the rectangle of the field on the stage, with whatever else the editor's request takes: a font, a colour, an alignment. The control adds the text, `multiline`, `password`, `maxLength`, `placeholder` and `label`.
- **`value`** is the committed text. While a field is open, `draft` is what has been typed so far and `composing` says whether an input method still holds provisional text. `onInput` reports both. The draft becomes the value when the edit is committed, and `onChange(value, previous)` is told after `onEditingChange(false)`, only when the text differs. In `onEditingChange(false)` the new text is `draft`; a `setValue` there, to put back a name that may not be empty, is kept.
- **Ending.** The editor ends an edit: Enter in a single line, a press elsewhere, Escape. `commit()` and `cancel()` end it from the application. A cancelled edit leaves the text as it was. Disabling or disposing the control cancels an open edit.
- **One editor, several fields.** An editor shows one field at a time. Opening a second field ends the first the way the editor ends it, and each control hears only its own session.
- **`setValue(text)`** sets the text without an edit and replaces the text of an open field. `maxLength` counts code points, so one Chinese character or one emoji counts once; longer text is cut to it.

**Do not draw the text of a field while it is `editing`.** The platform field shows it, and two copies never align exactly.

An editor of the application's own has `open(request)`, `commit()`, `cancel()` and `setValue(text)`, and ends every session with exactly one `onCommit(text)` or `onCancel()` of the request. A control does not wait for an editor that never answers: its own `commit()` keeps the draft and its own `cancel()` drops it. An editor that throws when asked to end is not trusted with its text.

## Keys

The controls listen to no keyboard. The [keyboard input](keyboard-focus-input.md) delivers keys to the display object that holds the focus, and `createControlKeys` binds the usual keys of one control there:

```js
import { createControlKeys } from '@egret/engine/ui';

keyboard.registerTarget({ id: 'apply', target: button });
const keys = createControlKeys({ keyboard, target: button, kind: 'action', control: apply, onPressChange: paint });
```

`keyboard` is the keyboard input. `target` is the display object that takes the focus, or one above it, because keys rise through the tree. `kind` says which control it is, and `control` is that control or anything with the same methods.

| `kind` | Keys | What happens |
| --- | --- | --- |
| `'action'` | Space, Enter | Released: `press()` then `release()`, one activation |
| `'toggle'` | Space, Enter | Released: `toggle()` |
| `'textField'` | Space, Enter | Released: `edit()` |
| `'selection'` | Arrow keys, Home, End | Pressed, and again while held: `next()`, `previous()`, `first()`, `last()` |
| `'range'` | Arrow keys, Page Up, Page Down, Home, End | Pressed, and again while held: `stepBy(1)` or `stepBy(-1)`, `stepBy(page)` or `stepBy(-page)`, `toMin()`, `toMax()` |
| `'scroll'` | The arrow keys of its axis, Page Up, Page Down, Home, End | Pressed, and again while held: `line()`, `page()`, `toStart()`, `toEnd()` |
| `'movement'` | Arrow keys and the W A S D positions | While down: `setDirection(x, y)` from the keys that are held |

- **Activation waits for the release.** The key that opens a text field therefore types nothing into it, and a key that repeats while it is held activates once. While the key is down `keys.pressed` is true and `onPressChange` has reported it, so that a held key is painted as a press is: `control.pressed || keys.pressed`. A hold that loses the focus, or whose page loses it, ends without an activation. One key activates at a time.
- **A selection** takes `orientation: 'horizontal'` or `'vertical'` to keep the arrows across it for whatever is outside. Its keys are taken also at an end that does not wrap, as in a native group, so the page does not scroll under it.
- **A range** goes up with Arrow Right and Arrow Up and down with Arrow Left and Arrow Down, one step each. Page Up and Page Down move it `page` steps, ten unless said. `orientation` keeps the arrows across it for whatever is outside. Its keys are taken also at an end, as in a native slider, so the page does not scroll under it.
- **A scroll** takes a key only when the key moved it. At its end the key goes on to a viewport outside it, or to the page, as the wheel does.
- **A movement** adds up the keys that are down. Opposite keys cancel each other and a diagonal is no faster. `keys: 'arrows'` or `'wasd'` binds one set only. The letters are positions of the keyboard, not characters, so they are the same four keys on every layout.
- **A key taken below is left alone above.** A binding skips a key that a display object nearer the focus has already taken, so a button inside a scrolling viewport and a viewport inside another each get their own keys.
- **Shortcuts are not the control's.** A key held with Alt, Control or the platform key is ignored. Shift is not a shortcut.
- A disabled control takes no key. A key the binding took returns `true` from `keyboard.keyDown`, which is what stops the page from acting on it.
- **A disabled control should be no stop either.** The binding does not own the stop, so the application says it: keep what `keyboard.registerTarget` returned and call `update({ disabled: true })` when the control is disabled. A stop that holds the focus loses it then, so move the focus first. A key may be what disabled the control, and the stops are not changed from inside a key: do it after the key, as in a microtask. The [stepper example](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-stepper/README.md) does this.

`dispose()` ends a hold without an activation, stops a movement the keys were steering, and listens no more. Dispose the binding before its control. The binding moves no focus: registering stops and moving between them is the [keyboard input](keyboard-focus-input.md)'s.

While a text field is open the keys belong to the platform field. When the edit ends the application gives the focus back to the field with `keyboard.focus(id)`.

**A group is one stop.** Put the options inside one display object, register that object as the stop, and bind the group's keys there once. The focus then stays on the group while the selection moves inside it: Tab enters and leaves the group once, a held arrow key goes on through the options, and the application draws the focus ring on the option that is selected. The semantic node of that option is the focused one. The examples do this.

## Painting states

A control reports state; the application chooses what it looks like. The [theme](ui-theme-generations.md) carries skin names for `default`, `hover`, `pressed`, `disabled`, `focus`, `checked`, `selected` and `expanded`, and `selectUiSkin` gives the name for the states that hold now:

```js
import { selectUiSkin } from '@egret/engine/ui';

const name = selectUiSkin(theme.skins.button, {
  disabled: !apply.enabled, pressed: apply.pressed || keys.pressed, hover: hovered.hovered, focus: ringed });
```

When several states hold, the first in the order a player reads a control wins: unavailable, held, set (`checked`, `selected`, `expanded`), focused, pointed at. A state the skin has no name for falls to the next that holds, and then to `default`. A third argument gives another order, and a state left out of it is never chosen.

A skin has one name for each state, not one for each combination. A control that must stay set while it is held or pointed at takes a skin of its own for its set value, as the example does for its switch: `skins.control` and `skins.controlOn`, chosen by the value, each with its own `hover`. A focus ring is usually drawn beside the skin and not chosen as one.

## What was checked

| Check | Scope |
| --- | --- |
| [`tests/ui/ui-controls.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-controls.test.mjs) | Movement and action on a genuine Engine |
| [`tests/ui/ui-state-controls.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-state-controls.test.mjs), 13 cases | Hover, toggle and selection on a genuine Engine, a strict TypeScript consumer and the exports |
| [`tests/ui/ui-row-target.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-row-target.test.mjs), 4 cases | A hover control and an action control on the display object a row binding is given, on a genuine Engine and a genuine UI root: a row that scrolls away, a row that is bound again, and a strict TypeScript consumer |
| [`tests/ui/ui-scroll-control.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-scroll-control.test.mjs), 13 cases | The scroll position on a genuine Engine: range, wheel units, nested viewports, the thumb and its drag, and a strict TypeScript consumer |
| [`tests/ui/ui-scroll-pan.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-scroll-pan.test.mjs), 10 cases | Panning on a genuine Engine: the slop, touch, mouse and pen, a button pressed and a button whose press a pan takes, swipes across the axis, nested viewports and the hand-over at an end, a slider and a thumb inside the viewport, disabling and disposal, the wheel and keys beside a pan, a genuine UI root whose list pans from a row, refused options, and a strict TypeScript consumer |
| [`tests/ui/ui-scroll-momentum.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-scroll-momentum.test.mjs), 10 cases | The glide after a pan on a genuine Engine: the curve and the landing at `v·τ`; the same distance at 30, 45 and 120 ticks a second with moves every 1/60 s, every 1/120 s and at uneven times; a touch that catches a fast glide and presses nothing, and a slow one whose tap still presses; the ends without overscroll; a time scale of 0.5 and 0, and a paused clock; the options, a mouse that glides only when named, a finger held still and a cancelled contact; what ends a glide; a genuine UI root whose list glides; a scroll viewport of a game view; and a strict TypeScript consumer |
| [`examples/ui-controls/verify.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-controls/verify.mjs), 7 scenarios | A real page in headless Chromium with software WebGL2: mouse, touch and keys injected through the automation protocol, among them a key that is held, a hold that loses the focus, and the colour each state is painted with. Four further scenarios of the same file check the [semantic projection](ui-semantics.md) |
| [`examples/pointer-hover/verify.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/pointer-hover/verify.mjs), 9 scenarios | The scroll control in a real page: the wheel, the hand-over to the page, a drag of the thumb, and its keys with their hand-over to the page |
| [`tests/ui/ui-range-control.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-range-control.test.mjs), 11 cases | The value in a range on a genuine Engine: the press, the drag and its ends, a second contact, tracks that are inset, vertical and scaled, the values of a range whose far end is no whole step, steps, a disabled control, its keys through the keyboard input, its semantic node, and a strict TypeScript consumer |
| [`tests/ui/ui-control-keys.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-control-keys.test.mjs), 16 cases | The key bindings on a genuine Engine with the keyboard input and the six controls: holds, repeats, lost focus, shortcuts, nested targets, disposal, failing listeners, and a strict TypeScript consumer |
| [`tests/ui/ui-skin-states.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-skin-states.test.mjs), 6 cases | The name a skin gives: each state alone, every pair of states, missing names, an order of the application's own, refused arguments, and a strict TypeScript consumer |
| [`tests/ui/ui-text-field.test.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/tests/ui/ui-text-field.test.mjs), 17 cases | The text field on a genuine Engine with a test-owned editor: sessions, drafts, limits, shared editors, failing editors and listeners, the semantic node, and a strict TypeScript consumer with the platform text input as its editor |
| [`examples/ui-text-field/verify.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-text-field/verify.mjs), 6 scenarios | Two text fields in a real page in headless Chromium with software WebGL2: a composition of an input method driven through the browser's protocol, the keyboard, one field handing the editor to the other, the accessibility tree, disabling, and a phone profile |
| [`examples/ui-settings/verify.mjs`](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-settings/verify.mjs), 9 scenarios | [One screen](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/ui-settings/README.md) that joins the controls, their keys, a text field, two themes, a managed list, a modal layer and semantics, in headless Chromium with software WebGL2: the keyboard alone, presses, a composition, a theme changed in one frame, the modal card, requests of assistive technology and a phone profile. One scenario is the slider: a press, a drag past both ends of the track, each of its keys, a held key, the values the accessibility tree is given, and a finger that drags it |

Twenty-nine faults were written into the built hover, toggle and selection code one at a time, and the unit tests caught all of them. Of thirty-two written into the scroll control they caught thirty; the other two change nothing a caller can see. Of 114 operator faults in the text field control they caught 112; the other two are a shortcut that saves a loop and changes no result. Of 100 operator faults in the key bindings they caught all, and all 22 in the choice of a skin name. Of 95 in the range control they caught 94; the other one changes no result, because a step that lands on the far end is the far end either way. All 15 written into the keys of a range were caught.

## Open

- No person operated the example. Every input was injected.
- The key bindings were run with the keys of headless Chromium on a US layout. No other keyboard layout, no physical keyboard, no game controller and no screen reader's own key commands were run.
- The bindings follow left-to-right reading: Arrow Right is `next()`, and more on a slider. A right-to-left group or slider is bound by the application.
- A slider is moved through its keys once it holds the focus, which is how a reader moves an ARIA slider. A request that names a value, as some assistive technology on phones sends, is not carried.
- Hardware GPUs, WebGPU, Edge as installed, Safari, Firefox and a real phone were not run for these controls.
- The [semantic projection](ui-semantics.md) gives these controls roles, names and states, checked against the accessibility tree of headless Chromium. No screen reader or other assistive technology was run.
- A glide has no elastic overscroll: the content stops at either end. A pan of a managed list that begins on a row ends when that row leaves the list.
- Panning was checked with contacts injected into a genuine Engine in Node. On December 10, 2026 a touch fling was injected through Chromium's protocol into a page of the built public entries in Edge 158.0.4370.61, headless by default, with Playwright 1.65.2 and Node 26.7.0 on Windows, once on WebGL2 and once on WebGPU, the clock advanced by `requestAnimationFrame`: each glide followed the curve on every frame to within 10⁻¹³ units over about 280 frames and landed at `v·τ` from the speed of the contacts the page saw, a second touch stopped it where it was, and a time scale of 0 held it. That page is not kept in the repository. No real finger, mouse or pen moved a pan or a glide, and no phone was run.
- A real input method, a real on-screen keyboard and the system clipboard were not run for the text field: its composition was driven through Chromium's protocol.
- The text field is not the editor of the managed UI: [native editing](native-text-editing.md) in a managed row keeps its own contract. The virtual list is not built from these controls.
- A selection over the recycled rows of a virtual list is the list's own subject, not this group's.
