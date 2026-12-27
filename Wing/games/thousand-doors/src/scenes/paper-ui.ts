import { createSkinUi, textRuns, type PlayGame, type PlayText, type Skin, type SkinLabelLook, type SkinScrollParts, type SkinUi, type Sprite,
  type TextRun } from '@egret/2d';
import type { WingContext, WingUiButtonOptions } from '@egret/wing/runtime';
import { W } from '../stage.ts';
import { page } from './screen-fit.ts';
import { aura } from './light.ts';
import { board, cream, edgeOf, plate, theme, uiFont } from './street.ts';

/** A cord along the right edge of a list, with a bead that shows where the list is. */
const Cord: Skin<SkinScrollParts> = (ui, root) => ({
  barY: ui.scrollBar({
    in: root, vertical: true, stays: true, right: 0, top: 6, bottom: 6, width: 5,
    skin(ui, root) {
      ui.shape({ in: root, width: '100%', height: '100%', color: 0xf2c06a, opacity: .2, radius: 2 });
      return { thumb: ui.shape({ in: root, width: 5, height: 80, color: 0xf2c06a, radius: 2 }) };
    }
  })
});

let kit: SkinUi | undefined;
/** The kit behind the counters of the shop, its windows and every passage of words: it scrolls, keeps rows only for what
 * is in sight and breaks lines. One serves all scenes. Its pictures are the slots of the template, by their names. */
export const paperUi = (game: PlayGame, w: WingContext) => kit ??= createSkinUi(game, {
  picture: name => w.asset(name) ?? undefined, skins: { scroll: Cord }
});

/** Words in a box `width` by `height` about (x, y), which break into lines where the box ends. A number that the line is
 * about can have a colour, a size and a weight of its own: `['Direct damage ', { text: '14', color: gold }]`. */
export function passage(game: PlayGame, w: WingContext, text: SkinLabelLook['text'], x: number, y: number, width: number,
    height: number, size: number, color = cream, look: SkinLabelLook & { layer?: Sprite } = {}) {
  size = Math.max(theme.font.caption, size);
  const { layer = page(game), ...rest } = look;
  return paperUi(game, w).label({ in: layer, x: x - width / 2, y: y - height / 2, width, height, text, size, color,
    align: 'center', verticalAlign: 'middle', wordWrap: true, lineSpacing: 5, fontFamily: uiFont, ...edgeOf(color, size), ...rest });
}

/** The one action of a page. Wing gives it its press, its sound and its name for a screen reader, and here it gets its look:
 * a gold plate on a dark foot, and behind it a light that is added to the street and breathes. While it cannot act it is
 * unlit, and a press tells why in the notice of the game. */
export function mainButton(game: PlayGame, w: WingContext, words: string,
    look: Omit<WingUiButtonOptions, 'role' | 'disabled' | 'why'> & { width: number; height: number }, tap: () => void) {
  const { width, height } = look, x = -width / 2, y = -height / 2;
  let why = '', off = false;
  const control = w.ui.button(words, { ...look, role: 'primary' }, () => {
    if (off) notice(game, w, why, look.y - height / 2 - 34, 1.7, look.layer);
    else tap();
  });
  const holder = control.sprite as Sprite & { label?: PlayText }, { label } = holder;
  // Firing and striking the drum use the same plate, excluding its halo.
  holder.hitArea = { x, y, width, height };
  holder.touchChildren = false;
  // The first child is the glow that Wing lays around the button; it fades in and out by itself.
  const glow = holder.getChildAt(0);
  if (label && glow !== label) {
    const light = glow as Sprite;
    light.graphics.clear();
    aura(game, light, 0xffa030, .95, x, y + 3, width, height, 24);
  }
  const face = game.sprite(undefined, holder);
  holder.setChildIndex(face, label ? holder.getChildIndex(label) : holder.numChildren - 1);
  function draw() {
    holder.graphics.clear();
    if (label) { label.color = off ? 0xcbb894 : theme.palette.onPrimary; if (glow !== label) glow.visible = !off; }
    plate(face.graphics.clear().beginFill(off ? 0x141217 : 0x74330f).drawRoundRect(x, y + 5, width, height, 22).endFill(),
      off ? 'unlit' : 'gold', x, y, width, height, 22)
      .lineStyle(1, off ? 0xd9bf8e : 0x8a3d10, off ? .25 : .5).drawRoundRect(x + 5, y + 5, width - 10, height - 10, 14).lineStyle();
  }
  draw();
  return {
    sprite: holder,
    get text() { return control.text; },
    set text(next: string) { control.text = next; },
    get why() { return why; },
    get disabled() { return off; },
    disable(reason: string) { why = reason; if (!off) { off = true; draw(); } },
    enable() { if (off) { off = false; draw(); } },
    remove() { control.remove(); }
  };
}

const tag = (color: number) => `<font color="#${color.toString(16).padStart(6, '0')}" bold="true">`;
/** The figures of a line in a colour of their own; of a comparison (`6 → 8`) only what it comes to. */
export const figures = (words: string, color: number): TextRun[] =>
  textRuns(words.replace(/(→\s*)?\d+(\.\d+)?°?/g, (figure, arrow: string | undefined, _part, at: number, line: string) =>
    !arrow && /^\s*→/.test(line.slice(at + figure.length)) ? figure
      : (arrow ?? '') + tag(color) + figure.slice(arrow?.length ?? 0) + '</font>'));

/** The notice at each height of the screen. */
const standing = new Map<number, Sprite>();

/** A short notice about `y`, on a board as wide as its words. It leaves by itself, or as soon as the next one comes to
 * its place, so that two never print over each other. */
export function notice(game: PlayGame, w: WingContext, words: string, y = 600, seconds = 1.7, layer: Sprite = page(game)) {
  if (!words) return;
  const last = standing.get(y);
  if (last && !last.isDisposed) game.remove(last);
  const ui = paperUi(game, w), size = theme.font.caption + 1;
  const strip = ui.box({ in: layer, layout: 'row', padding: [11, 24, 10, 24] });
  const ground = game.sprite(undefined, strip);
  const text = ui.label({ in: strip, text: words, size, color: 0xffe2a4, fontFamily: uiFont, ...edgeOf(cream, size) });
  const draw = () => {
    if (strip.isDisposed) return;
    ground.graphics.clear();
    board(ground.graphics, 0, 0, strip.width, strip.height, 18, .98);
    strip.x = (W - strip.width) / 2;
  };
  draw();
  void text.ready.then(draw, draw);
  strip.y = y - strip.height / 2 + (game.reducedMotion ? 0 : 12);
  strip.alpha = 0;
  standing.set(y, strip);
  game.tween(strip).to({ alpha: 1, y: y - strip.height / 2 }, .14, 'quadOut').wait(seconds).to({ alpha: 0 }, .22)
    .call(() => { if (!strip.isDisposed) game.remove(strip); });
}

/** A figure that leaps up where something is lost or paid, and fades as it rises. */
export function leap(game: PlayGame, words: string, x: number, y: number, size: number, color: number, layer: Sprite = page(game)) {
  const figure = game.text(words, { x, y, size, color, bold: true, align: 'center', baseline: 'middle', layer, fontFamily: uiFont,
    stroke: 3.5, strokeColor: 0x3a0d14 });
  if (!game.reducedMotion) {
    figure.scaleX = figure.scaleY = 1.7;
    game.tween(figure).to({ scaleX: 1, scaleY: 1 }, .16, 'backOut');
  }
  game.tween(figure).wait(.18).to({ y: y - (game.reducedMotion ? 0 : 34), alpha: 0 }, .8, 'quadIn').call(() => game.remove(figure));
}
