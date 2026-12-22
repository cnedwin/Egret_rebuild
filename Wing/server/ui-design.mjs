// SPDX-License-Identifier: Apache-2.0
/**
 * How a game's screens are laid out for a player, measured as a walk opens each of them. A screen of a game Wing made
 * looked finished and still left the player to guess: two buttons of one size and one shade, the one to press next no
 * brighter than the one that goes back; words a phone shows at nine pixels; a button under a thumb's reach. The
 * runtime reports what each screen offers (`getUiReport`): the controls of its semantic tree, each with the role
 * `wing.ui` gave it, and the words it shows with their size. Here they are read on a phone's screen, as a creator's
 * designer would read them: is there one action to take, and can it be read, reached and pressed.
 */

/** The least a finger can press and an eye can read on a phone, in CSS pixels. */
export const TOUCH_MIN_CSS = 44;
export const TEXT_MIN_CSS = 12;
/** How much larger the action to take must be than the next control, when no role says which it is. */
const LEADS_BY = 1.3;
/** A screen of more controls than this is a list or a grid, whose items are alike by design. */
const ALIKE_ARE_A_LIST = 5;
/** How far up a phone held upright a thumb reaches, as a share of its height from the top. */
const THUMB_FROM = 0.5;

const area = box => Math.max(0, box.width) * Math.max(0, box.height);
const shared = (a, b) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
const named = control => `「${String(control.name || '?').slice(0, 16)}」`;

/** How many CSS pixels one unit of the stage is on a phone of `phone` size showing a stage of `stage` size. */
export function phoneScale(stage, phone) {
  if (!stage?.width || !stage?.height || !phone?.width || !phone?.height) return 1;
  return Math.min(phone.width / stage.width, phone.height / stage.height);
}

/**
 * What a screen's layout leaves a player to guess, each `{ kind, zh, en }`: no action to take among a few controls,
 * or several that weigh the same; more than one primary action; the primary action out of a thumb's reach on a phone
 * held upright; controls too small to press and words too small to read on a phone; controls laid over each other.
 * `report` is the runtime's (`getUiReport`): `{ stage, controls: [{ name, role, own, x, y, width, height }], texts:
 * [{ text, size, x, y }] }`; `phone` is the phone's screen in CSS pixels.
 */
export function uiFindings(report, { phone = { width: 390, height: 844 } } = {}) {
  const found = [];
  if (!report || !Array.isArray(report.controls)) return found;
  const stage = report.stage || { width: 960, height: 540 };
  const portrait = stage.height > stage.width;
  const scale = phoneScale(stage, portrait ? phone : { width: phone.height, height: phone.width });
  const all = report.controls.filter(control => area(control) > 1);
  // Wing's own controls, as its pause button, take part in nothing but the overlaps.
  const controls = all.filter(control => !control.own);
  const roles = controls.some(control => control.role);
  const primaries = controls.filter(control => control.role === 'primary');
  let primary = primaries[0] ?? null;
  if (primaries.length > 1) {
    found.push({
      kind: 'many-primaries',
      zh: `${primaries.length} 个主按钮互相争抢（${primaries.map(named).join('、')}）`,
      en: `${primaries.length} primary actions compete (${primaries.map(named).join(', ')}): a screen has one action to take next.`
    });
  } else if (controls.length >= 2 && controls.length <= ALIKE_ARE_A_LIST && !primary) {
    const sized = [...controls].sort((a, b) => area(b) - area(a));
    if (area(sized[0]) >= LEADS_BY * area(sized[1]) && !roles) primary = sized[0];
    else {
      found.push({
        kind: roles ? 'no-primary' : 'equal-weight',
        zh: `${controls.length} 个按钮一样醒目（${sized.slice(0, 3).map(named).join('、')}），看不出该按哪个`,
        en: `${controls.length} controls weigh the same (${sized
          .slice(0, 3)
          .map(named)
          .join(
            ', '
          )}): make the action the player should take next the primary one, larger and brighter, and the others secondary.`
      });
    }
  }
  if (primary && portrait && primary.y + primary.height / 2 < stage.height * THUMB_FROM) {
    found.push({
      kind: 'primary-reach',
      zh: `主按钮${named(primary)}在屏幕上半部，竖握手机时拇指够不着`,
      en: `The primary action ${named(primary)} sits in the top half of the screen, out of a thumb's reach on a phone held upright: put it in the lower part.`
    });
  }
  const small = controls.filter(control => Math.min(control.width, control.height) * scale < TOUCH_MIN_CSS);
  if (small.length) {
    found.push({
      kind: 'small-target',
      zh: `${small.length} 个按钮在手机上太小，不好按（${small
        .slice(0, 3)
        .map(control => `${named(control)} ${Math.round(Math.min(control.width, control.height) * scale)} 像素`)
        .join('、')}）`,
      en: `${small.length} controls are smaller than ${TOUCH_MIN_CSS} CSS pixels on a phone (${small
        .slice(0, 3)
        .map(control => `${named(control)} ${Math.round(Math.min(control.width, control.height) * scale)} px`)
        .join(', ')}): make what a finger presses larger, or its pressable area.`
    });
  }
  const tiny = (report.texts || []).filter(text => text.text && (text.size || 24) * scale < TEXT_MIN_CSS);
  if (tiny.length) {
    found.push({
      kind: 'small-text',
      zh: `${tiny.length} 处文字在手机上太小（${tiny
        .slice(0, 3)
        .map(text => `「${String(text.text).slice(0, 10)}」${Math.round((text.size || 24) * scale)} 像素`)
        .join('、')}）`,
      en: `${tiny.length} words show smaller than ${TEXT_MIN_CSS} CSS pixels on a phone (${tiny
        .slice(0, 3)
        .map(text => `「${String(text.text).slice(0, 10)}」 ${Math.round((text.size || 24) * scale)} px`)
        .join(', ')}): raise their size, or say less.`
    });
  }
  const overlaps = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      if (shared(a, b) > 0.25 * Math.min(area(a), area(b))) overlaps.push([a, b]);
    }
  }
  if (overlaps.length) {
    found.push({
      kind: 'overlap',
      zh: `${overlaps.length} 处按钮互相重叠（${overlaps
        .slice(0, 2)
        .map(([a, b]) => `${named(a)}与${named(b)}`)
        .join('、')}）`,
      en: `${overlaps.length} pairs of controls overlap (${overlaps
        .slice(0, 2)
        .map(([a, b]) => `${named(a)} and ${named(b)}`)
        .join(', ')}): a press may reach the wrong one.`
    });
  }
  return found;
}

/** What a walk found of the layout of each screen, as the agent is told it: a line for each screen with findings. */
export function uiLines(screens = []) {
  const told = screens.filter(screen => screen.findings?.length);
  if (!told.length) return [];
  return [
    'How each screen leads the player, measured on a phone (see Interface in AGENTS.md):',
    ...told.map(screen => `- \`${screen.scene}\`: ${screen.findings.map(finding => finding.en).join(' ')}`)
  ];
}

/** The creator's part of a walk's line: how many screens lead the player, and the first thing that does not. */
export function uiPart(screens = []) {
  if (!screens.length) return '';
  const told = screens.filter(screen => screen.findings?.length);
  if (!told.length) return `${screens.length} 个画面的界面层次清楚`;
  return `${told.length}/${screens.length} 个画面的界面层次有问题（「${told[0].scene}」：${told[0].findings[0].zh}）`;
}

/**
 * Wing's guide to the interface of a game, which the agent reads before it builds a screen
 * (`.wing/studio/engine/ui-patterns.md`): how a screen leads its player, the tokens of one look, the feel of an
 * interface, and the shape of the screens most games have. Written for Wing, from what makes a commercial game's
 * screens read at a glance; no game's own screens are copied.
 */
export const UI_PATTERNS = `# Interface patterns for games made in Wing

A screen that looks finished can still leave a player to guess. Each screen has one thing for the player to do next,
and the eye and the thumb find it first. Wing measures this on a phone as it walks through the game (see the end).

## Hierarchy: what the eye and the thumb meet first

1. **One primary action per screen.** The action the player should take next: the largest control, in the primary
   colour, the brightest thing in its part of the screen. \`wing.ui.button(words, { x, y, role: 'primary' }, tap)\`.
   Never two primaries on one screen; when two actions seem equal, the one that moves the player forward wins.
2. **Secondary actions step back.** Outlined or darker, about four fifths of the primary's height, beside or below
   it: \`role: 'secondary'\`. Back, close, skip and later are secondary, or words alone (\`role: 'text'\`) or an icon
   in a corner. An action that loses something is \`role: 'danger'\` and asks first (\`game.confirm\`).
3. **Information has levels too.** One headline (display or title size), then the value that matters (the score,
   the reward, the price), then the details (body, caption). At most three sizes of words on a screen; weight and
   colour separate the rest.
4. **Group by nearness.** What belongs together sits together on one surface (\`wing.ui.panel\`); space, not lines,
   separates groups.
5. **The thumb zone.** On a phone held upright the primary action sits in the lower third, centred or to the right;
   held across, at the bottom right. Nothing that matters sits at the very edge or under the notch (\`game.safe\`).
6. **Readable and pressable.** On a phone, words are at least 12 CSS pixels (body words 14 or more) and every
   control at least 44 by 44. Words over a picture sit on a panel or a shade, at a contrast of 4.5 to 1.
7. **Say why.** A control that cannot be used now looks it (dimmed) and, pressed, says why:
   \`wing.ui.button(words, { role: 'primary', disabled: true, why: wing.text('needRice') }, tap)\`, then
   \`button.enable()\` when it can.

## Tokens: one look on every screen

Give \`wing.ui.theme\` the game's tokens once, in setup, drawn from the style of its art:

\`\`\`ts
wing.ui.theme({
  palette: { primary: 0xf2a93b, onPrimary: 0x2a1600, secondary: 0x2a3550, onSecondary: 0xeef2f8,
             danger: 0xd8443c, surface: 0x172033, onSurface: 0xeef2f8, muted: 0x8a94a6 },
  font: { display: 44, title: 30, body: 22, caption: 16 },
  radius: 14,
  height: { primary: 72, secondary: 58, text: 52 }
});
\`\`\`

- The primary colour is the warmest accent of the art, kept for what the player should do; the surface is a dark or
  paper tone of the world. Every screen uses these, and Wing's own pause, settings and credits take them too.
- Sizes are in the stage's units, and those above are for a stage 450 wide: a phone held upright shows a unit of it at
  about 0.87 CSS pixels, so body words of 22 read at 19. One held across shows a unit of a stage 960 wide at about 0.72:
  there no words are under 18 and no control under 62. Wing reports what comes out too small.
- The words are in Wing's sans font for Latin letters and Chinese unless the tokens name the game's own, a CSS font
  list with a generic family last: \`fontFamily: '"LXGW WenKai", KaiTi, serif'\`. A text's \`width\` is its words' as
  soon as it is made, so a label is fitted to its box at once: \`label.scaleX = Math.min(1, box / label.width)\`.
- Buttons drawn as the game's own art are welcome: keep the primary the largest and brightest, and give each
  \`game.onTap(sprite, tap, { name: wing.text('…') })\` so that it is a control a player and a screen reader find.

## The feel of an interface

- Every press answers within a tenth of a second: \`wing.ui.button\` squashes and clicks; a drawn button does the same
  with \`game.tween\` and \`game.sfx.play('click')\`.
- Screens arrive and leave (a slide or a fade of 0.2 to 0.3 seconds); numbers count up to their value; a coin or a
  reward flies to the counter it adds to; something new pops with a burst; the primary action glows when the player
  should act.
- A readout that changes during play (a score, a clock, a speed) is made with \`retainLastText: true\`, as in
  \`game.text('', { x, y, size, retainLastText: true })\`: it shows its last words until the next are drawn. Without
  it the words are gone for a frame at every change, and those that change every frame are hardly seen. Words that say
  what a press does, and the captions of buttons, are made without it.
- Celebrate in proportion: a small gain pops, a level cleared gets a banner and a burst, a rare reward a slower reveal.
- Motion never holds the player: controls answer during a transition, and \`game.reducedMotion\` softens it.

## Screens most games have

Each line: the beat of the screen, its primary action, its secondary actions, and what the eye meets first.

- **Title (front).** Primary: Continue, or Start without a save. Secondary: Settings, Credits (Wing adds them). First:
  the game's name and a picture of its world.
- **In play (HUD).** The goal and the one resource that matters at the top; the actions within the thumb's reach;
  pause in a corner; nothing over the middle of the play.
- **A win.** Stars or the score first, then the rewards counting up, then the primary Next. Retry is secondary and
  never competes with Next. A rewarded ad to double sits beside the rewards, never over the way forward.
- **A loss.** What went wrong in one line, the primary Retry, Back as secondary, and an upgrade to suggest if one
  helps. No reward animation.
- **Level select or map.** The level to play next highlighted and glowing; locked ones dimmed with their lock and
  what opens them; stars under each played one. Primary: play the highlighted level.
- **Shop.** Each item shows its picture, price and what it gives; what the player cannot afford is dimmed and says
  what it lacks. The currencies sit at the top right. Primary: buy the selected item.
- **Upgrade.** The current and the next value side by side with an arrow (12 → 15), the cost on the primary button,
  MAX when there is no next.
- **Inventory or collection.** A grid with the colour of each rarity; a detail panel for the selected item; primary:
  use or equip it. Undiscovered entries show as silhouettes.
- **Choose one of three.** The three choices weigh the same (the choice is the content); the primary Take appears once
  one is chosen; skip is words alone.
- **Dialogue or story.** The speaker's name and portrait, the words in a box at the bottom, a tap anywhere goes on;
  skip is words alone at the top right.
- **Daily reward or sign-in.** Today's reward highlighted, past ones checked, future ones dimmed. Primary: claim.
- **A question.** The expected answer is primary; an answer that loses something is danger and is not primary.
- **Settings.** Groups (sound, display, language) of toggles and sliders; close is secondary.
- **Tutorial step.** One instruction at a time, pointing at the thing to touch, the rest dimmed.
- **A draw or a chest.** Anticipation (glow, shake), a reveal by rarity, a summary; primary: draw again or done.
- **Pause.** Resume is primary; the rest are secondary.
- **Loading.** Progress with a tip of the game; never an empty screen.

## What Wing measures

As it walks through the game, Wing opens each screen and reads its controls (their roles from \`wing.ui\`, their
sizes) and the words it shows, on a phone's screen. It reports a screen whose two to five controls weigh the same,
or with more than one primary action; a primary action in the top half of a phone held upright; controls under 44
CSS pixels and words under 12; and controls laid over each other. A screen that is itself a choice (one of three) is
reported as well: leave its choices alike. Readiness counts \`界面层次清楚\` once a walk has
measured the screens.
`;
