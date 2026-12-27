import { textRuns, type Graphics, type PlayGame, type PlayText, type SkinLabelLook, type Sprite, type TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { H, W } from '../stage.ts';
import { curtainPrint, hangPrint } from './curtain-art.ts';
import { paperUi } from './paper-ui.ts';
import { acrossScreen, onScreen } from './screen-fit.ts';

export const theme = {
  palette: {
    primary: 0xf5c468, onPrimary: 0x281b16, secondary: 0x722f25, onSecondary: 0xfff1d4,
    danger: 0x963f37, onDanger: 0xfff5e2, surface: 0x251f25, onSurface: 0xfaedd2, muted: 0xc7b9a7
  },
  font: { display: 48, title: 32, body: 24, caption: 21 },
  radius: 8, height: { primary: 96, secondary: 76, text: 76 }
};

export const gold = 0xf5c468, cream = 0xffedc8, ink = 0x321e1a, wine = 0x3f2023;
/** The dark edge of light words, and the red that marks the word or the number a line is about. */
export const edge = 0x2b0e10, mark = 0xa52a1c;

// The faces of the prints, each the one the game was drawn with first and then those of other systems: Microsoft YaHei
// for body words, SimSun for Chinese titles and Georgia for English ones.
const bodyFace = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const songFace = '"SimSun", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif';
const bookFace = 'Georgia, "Times New Roman", serif';
/** The face of a title, by the letters it holds. */
export const titleFace = (text: string) => /[\u3000-\u9fff]/.test(text) ? songFace : bookFace;

let sheet: Sprite | undefined;
/** The sheet that a scene lays its words, figures and buttons on. As one sprite it is softened as a whole while a panel
 * is open over it (`shell-layout.ts`). */
export const page = (game: PlayGame) => sheet && !sheet.isDisposed ? sheet : sheet = game.sprite(undefined, game.ui);

/** Light words lie on a picture or on a dark board, and wear a dark edge there; ink on paper needs none. A native app
 * draws the edge of words but not their shadow, so what must be read never relies on a shadow. The width is a whole
 * number of half units. */
export function edgeOf(color: number, size: number) {
  const light = .3 * (color >> 16) + .59 * (color >> 8 & 255) + .11 * (color & 255) > 150;
  return light ? { stroke: Math.min(4, Math.max(2, Math.round(size * .16) / 2)), strokeColor: edge } : {};
}

/** `readout` is for a number that changes in play: it shows the old digits until the new ones are drawn. */
export function label(game: PlayGame, text: string, x: number, y: number, size: number, color = cream,
    align: 'left' | 'right' | 'center' = 'left', display = false, layer: Sprite = page(game), readout = false) {
  size = Math.max(theme.font.caption, size);
  return game.text(text, {
    x, y, size, color, align, baseline: 'middle', layer, bold: display, retainLastText: readout, ...edgeOf(color, size),
    fontFamily: display ? titleFace(text) : bodyFace
  });
}

export function line(game: PlayGame, x1: number, y: number, x2: number, color = gold, alpha = .65) {
  return game.sprite(g => g.lineStyle(1, color, alpha).moveTo(x1, y).lineTo(x2, y), page(game));
}

/** Words in a box `width` by `height` about (x, y), which break into lines where the box ends. A word or a number that
 * the line is about can have a colour, a size and a weight of its own: `['Light damage ', { text: '14', color: mark }]`. */
export function passage(game: PlayGame, wing: WingContext, text: SkinLabelLook['text'], x: number, y: number,
    width: number, height: number, size: number, color = cream, look: SkinLabelLook & { layer?: Sprite } = {}) {
  size = Math.max(theme.font.caption, size);
  const { layer = page(game), ...rest } = look;
  return paperUi(game, wing).label({ in: layer, x: x - width / 2, y: y - height / 2, width, height, text, size, color,
    align: 'center', verticalAlign: 'middle', wordWrap: true, fontFamily: bodyFace, ...edgeOf(color, size), ...rest });
}

/** A line of the word table in which what is filled in stands out, wherever each language puts it:
 * `told(wing, 'starTotal', { n: 7, m: 27 }, gold)`. */
export function told(wing: WingContext, id: string, values: Record<string, string | number>, color: number): TextRun[] {
  const open = `<font color="#${color.toString(16).padStart(6, '0')}" bold="true">`;
  return textRuns(wing.text(id, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, open + value + '</font>']))));
}

/** The company's name, its last line at `y`, so that a wrapped English name stays above the rule beneath it.
 * It is left out where its first line would reach up to `clear`, the foot of a control above it. */
export function troupeName(game: PlayGame, wing: WingContext, y: number, clear = 0) {
  const size = theme.font.caption;
  const name = paperUi(game, wing).label({ in: page(game), x: 54, width: 194, text: wing.text('company'), size,
    color: gold, align: 'center', lineSpacing: 3, wordWrap: true, fontFamily: bodyFace, ...edgeOf(gold, size) });
  name.y = y + size / 2 - name.height;
  name.visible = name.y >= clear;
}

export function box(game: PlayGame, x: number, y: number, w: number, h: number, color: number, alpha = 1) {
  return game.sprite(g => g.beginFill(color, alpha).drawRect(x, y, w, h).endFill(), page(game));
}

/** A small lacquered board: darker towards its foot, with a gold rim and a hairline inside it. */
export function board(g: Graphics, x: number, y: number, width: number, height: number, corner = 16, alpha = .94) {
  return g.lineStyle(2, 0xd7a04c, .96).beginLinearGradientFill(0, y, 0, y + height, [
    { offset: 0, color: 0x632326, alpha }, { offset: .5, color: 0x3d1518, alpha }, { offset: 1, color: 0x210a0e, alpha }
  ]).drawRoundRect(x, y, width, height, corner).endFill()
    .lineStyle(1, 0xffe3a6, .26).drawRoundRect(x + 4, y + 4, width - 8, height - 8, corner - 6).lineStyle();
}

/** The notice at each height of the screen. */
const standing = new Map<number, Sprite>();

/** A short notice about `y`, on a board as wide as its words. It leaves by itself, or as soon as the next one comes to
 * its place, so that two never print over each other. */
export function notice(game: PlayGame, wing: WingContext, words: string, y: number, seconds = 1.8) {
  const last = standing.get(y);
  if (last && !last.isDisposed) game.remove(last);
  const ui = paperUi(game, wing), size = theme.font.caption;
  const strip = ui.box({ in: page(game), layout: 'row', padding: [10, 24, 9, 24] });
  const ground = game.sprite(undefined, strip);
  ui.label({ in: strip, text: words, size, color: 0xffdf9c, fontFamily: bodyFace, ...edgeOf(gold, size) });
  board(ground.graphics, 0, 0, strip.width, strip.height, 14);
  strip.x = (W - strip.width) / 2;
  strip.y = y - strip.height / 2 + (game.reducedMotion ? 0 : 12);
  strip.alpha = 0;
  standing.set(y, strip);
  game.tween(strip).to({ alpha: 1, y: y - strip.height / 2 }, .16, 'quadOut').wait(seconds).to({ alpha: 0 }, .24)
    .call(() => { if (!strip.isDisposed) game.remove(strip); });
}

/** A slot with a bar of light in it. The part that is full is uncovered by a clip, so both of its ends keep their shape. */
export function gauge(game: PlayGame, layer: Sprite, x: number, y: number, width: number, height: number, light: number, dark: number) {
  const track = game.sprite(g => g.lineStyle(1.5, 0xd7a04c, .75).beginFill(0x16070a).drawRoundRect(0, 0, width, height, 12).endFill().lineStyle(), layer);
  track.x = x; track.y = y;
  const bar = game.sprite(g => g.beginLinearGradientFill(0, 2, 0, height - 2, [
    { offset: 0, color: light }, { offset: .45, color: dark }, { offset: 1, color: dark }
  ]).drawRoundRect(2, 2, width - 4, height - 4, 10).endFill()
    .beginFill(0xffffff, .2).drawRoundRect(5, 4, width - 10, 5, 5).endFill(), track);
  return { track, fill(share: number) { bar.mask = { x: 0, y: 0, width: 2 + (width - 4) * Math.max(0, Math.min(1, share)), height }; } };
}

/** A lacquered rail from one side of the screen to the other. One that starts at the `'head'` or ends at the `'foot'`
 * reaches that edge of the screen, whatever its shape. */
export function band(game: PlayGame, from: number | 'head', to: number | 'foot', alpha = .95) {
  return acrossScreen(game, page(game), ({ graphics }, x, y, width, height) => {
    const top = from === 'head' ? y : from, bottom = to === 'foot' ? y + height : to;
    graphics.beginLinearGradientFill(0, top, 0, bottom, [
      { offset: 0, color: from === 'head' ? 0x240c0f : 0x55191b, alpha }, { offset: 1, color: from === 'head' ? 0x4b1719 : 0x1f090c, alpha }
    ]).drawRect(x, top, width, bottom - top).endFill();
    for (const y of [from, to]) if (typeof y === 'number') graphics.lineStyle(1.5, gold, .8).moveTo(x, y).lineTo(x + width, y);
  });
}

/** The lamp shines past the edges of the leather. One filter on the sprite that holds the puppets lights them all. */
export const rim = { glow: { color: 0xfff3c4, blur: 5, strength: 1.5, alpha: .95 } };

/** The lamp behind a whole cloth. The cloth is pale yellow, and a light as yellow as that would turn it lemon: this one is
 * redder, so that the middle of the cloth comes out a warm white. */
export const lampColor = 0xff7c62;

/** Light on the cloth. It is added to what lies under it, so the cloth itself grows brighter, as before a lamp. A
 * gradient of any size costs the same few triangles, and one sprite of light needs no filter. */
export function lampLight(game: PlayGame, layer: Sprite, x: number, y: number, across: number, down: number,
    strength: number, color = 0xff9250) {
  const light = game.sprite(g => g.beginRadialGradientFill(0, 0, across, [
    { offset: 0, color, alpha: strength }, { offset: .4, color, alpha: strength * .56 }, { offset: 1, color, alpha: 0 }
  ], down).drawEllipse(-across, -down, 2 * across, 2 * down).endFill(), layer);
  light.blendMode = 'add';
  light.x = x; light.y = y;
  return light;
}

/** The picture of a screen, W units wide. Where the screen is longer or squarer, its mirror images stand beside it, above
 * it and below it like the next bays of the house, darker the farther they are from the lamp. */
export function house(game: PlayGame, wing: WingContext, id: string, y = H / 2, height = H) {
  const bays = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => {
    const bay = hangPrint(game, wing, id, game.world, W, height);
    bay.x = W / 2 + dx * W; bay.y = y + dy * height;
    bay.scaleX = dx ? -1 : 1; bay.scaleY = dy ? -1 : 1;
    return { bay, beside: dx !== 0 };
  });
  onScreen(() => {
    for (const { bay, beside } of bays) bay.visible = beside ? game.screen.width > W : game.screen.height > height;
  });
  const middle = hangPrint(game, wing, id, game.world, W, height);
  middle.x = W / 2; middle.y = y;
  acrossScreen(game, game.world, ({ graphics: g }, left, top, width, rise) => {
    const right = left + width, bottom = top + rise, foot = y + height / 2, head = y - height / 2;
    const dusk = [{ offset: 0, color: 0x14060a, alpha: .12 }, { offset: .3, color: 0x14060a, alpha: .55 }, { offset: 1, color: 0x0c0307, alpha: .9 }];
    if (left < 0) g.beginLinearGradientFill(0, 0, left, 0, dusk).drawRect(left, top, -left, rise).endFill()
      .beginLinearGradientFill(W, 0, right, 0, dusk).drawRect(W, top, right - W, rise).endFill();
    if (top < head) g.beginLinearGradientFill(0, head, 0, top, dusk).drawRect(0, top, W, head - top).endFill();
    if (bottom > foot) g.beginLinearGradientFill(0, foot, 0, bottom, dusk).drawRect(0, foot, W, bottom - foot).endFill();
  });
  return middle;
}

export function stage(game: PlayGame, wing: WingContext) {
  game.view.x = 0;
  game.view.y = 0;
  house(game, wing, 'title-stage');
}

/** Playbill portraits use the same replaceable actors as the level, mounted in local coordinates. */
export function puppet(game: PlayGame, wing: WingContext, slot: string, x: number, y: number,
    width: number, height: number, name: string, tapped?: () => void, layer: Sprite = page(game)) {
  const frame = game.sprite(undefined, layer);
  frame.x = x;
  frame.y = y;
  const opts = { width, height, layer: frame, label: name, role: 'actor', fallbackDraw: curtainPrint(wing,slot,width,height) };
  const actor = wing.slot2d('hero-' + slot.slice(5), opts);
  if (tapped) {
    const target = game.sprite(g => g.beginFill(ink, .001).drawRect(-width/2, -height/2, width, height).endFill(), frame);
    game.onTap(target, tapped, { name });
  }
  return { frame, actor };
}

export function button(game: PlayGame, wing: WingContext, text: string, x: number, y: number,
    width: number, action: () => void, primary = false) {
  const height = primary ? theme.height.primary : theme.height.secondary;
  const b = wing.ui.button(text, {
    x, y, width, height, role: primary ? 'primary' : 'secondary',
    size: primary ? theme.font.body : theme.font.caption, layer: page(game)
  }, () => { game.sfx.play('click'); action(); });
  // The eight rings of light extend past the playable edge of the key.
  b.sprite.hitArea = { x: -width / 2, y: -height / 2, width, height };
  b.sprite.touchChildren = false;
  const color = primary ? ink : gold;
  const words = (b.sprite as typeof b.sprite & { label?: PlayText }).label;
  if (words && !primary) { words.stroke = 2; words.strokeColor = edge; }
  // The first child of a primary button is the glow that Wing fades in and out over it: one flat sheet, whose edge shows on
  // a dark rail. Rings of light around the key, each one fainter than the last, leave its face as it is.
  const glow = b.sprite.getChildAt(0) as Sprite;
  if (primary && words && glow !== words) {
    glow.graphics.clear();
    for (let ring = 0; ring < 8; ring++) {
      const reach = 1.5 + 3 * ring;
      glow.graphics.lineStyle(3.2, 0xff9a36, .6 * (1 - ring / 8) ** 1.6)
        .drawRoundRect(-width/2-reach, -height/2-reach, width+2*reach, height+2*reach, 2*(theme.radius+reach));
    }
    glow.blendMode = 'add';
  }
  game.sprite(g => g.lineStyle(1, color, .55)
    .drawRoundRect(-width/2+4, -height/2+4, width-8, height-8, 6), b.sprite);
  return b;
}

export function sidebar(game: PlayGame, wing: WingContext, heading: string, sub: SkinLabelLook['text'], clear = 0) {
  troupeName(game,wing,122,clear);
  line(game, 66, 149, 235);
  const titleSize = wing.language === 'zh' ? 52 : heading.length > 15 ? 24 : 31;
  passage(game, wing, heading, 149, 217, 226, 120, titleSize, cream, { bold: true, fontFamily: titleFace(heading) });
  line(game, 77, 285, 225);
  passage(game, wing, sub, 151, 340, 220, 90, theme.font.caption, cream, { lineSpacing: 9 });
}
