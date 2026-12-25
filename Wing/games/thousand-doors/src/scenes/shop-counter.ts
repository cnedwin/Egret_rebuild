import type { PlayGame, Skin, SkinLabelLook, SkinRowParts, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { fireFlower } from './fight-effects.ts';
import { paperUi } from './paper-ui.ts';
import { onScreen, page, shifts } from './screen-fit.ts';
import { soften } from './shell.ts';
import { board, cream, edge, edgeOf, gold, uiFont } from './street.ts';

/** What the counter says of one thing for sale. */
export interface Ware {
  readonly id: string;
  readonly name: string;
  /** The slot of its print. */
  readonly print: string;
  /** How its print lies in the frame: a keeper stands, a street fills it, a tool is a square. */
  readonly shape: 'keeper' | 'street' | 'tool';
  readonly text: SkinLabelLook['text'];
  /** The ranks bought and all there are; none for what is bought once. */
  readonly rank: number;
  readonly ranks: number;
  /** The price, or what has been settled already. */
  readonly tag: string;
  readonly tone: 'price' | 'short' | 'owned' | 'worn';
  /** What a screen reader says for it. */
  readonly spoken: string;
}

/** The colour of what a purchase leads to, and those of the tag at the foot of a row. */
export const gain = 0xa6ff9c;
const tones = { price: gold, short: 0xff9d86, owned: cream, worn: gain };
const wide = 394, high = 122, gap = 10, margin = 6;

/** A row of the counter: the print in a frame, the name and the ranks, what the thing does and, at its foot, the price.
 * All of its look is here. */
const row = (game: PlayGame): Skin<SkinRowParts<Ware>> => (ui, root) => {
  root.natural({ width: wide, height: high });
  const ground = game.sprite(undefined, root);
  const frame = ui.box({ in: root, x: 9, y: 9, width: 88, height: high - 18, clip: true });
  game.sprite(g => g.beginRadialGradientFill(44, 46, 74, [{ offset: 0, color: 0x6a4a3c }, { offset: 1, color: 0x141d2f }])
    .drawRect(0, 0, 88, high - 18).endFill(), frame);
  const print = ui.picture({ in: frame });
  ui.shape({ in: root, x: 9, y: 9, width: 88, height: high - 18, opacity: 0, stroke: 1.5, strokeColor: 0xcf9a52, radius: 4 });
  const name = ui.label({ in: root, x: 110, y: 11, size: 22, bold: true, color: gold, fontFamily: uiFont, stroke: 1.5, strokeColor: edge });
  const text = ui.label({ in: root, x: 110, y: 42, width: wide - 122, size: 18, lineSpacing: 3, maxLines: 2, wordWrap: true,
    color: cream, fontFamily: uiFont, stroke: 1.5, strokeColor: edge });
  const pips = game.sprite(undefined, root);
  pips.y = 24;
  // The coin keeps to the left of the price. The two hang from the right side of the row, and words that would reach the
  // print are drawn narrower.
  const hook = game.sprite(undefined, root);
  hook.x = wide - 14; hook.y = high - 35;
  const foot = ui.box({ in: hook, height: 28, layout: 'row', align: 'center', gap: 6 });
  const coin = ui.picture({ in: foot, width: 20, height: 20, picture: 'ui-coin' });
  const tag = ui.label({ in: foot, size: 19, bold: true, fontFamily: uiFont, stroke: 1.5, strokeColor: edge });
  const held = ui.shape({ in: root, width: '100%', height: '100%', color: 0x05080f, opacity: .34, radius: 8 });
  return {
    update({ name: words, print: picture, shape, text: lines, rank, ranks, tag: price, tone }) {
      name.set({ text: words });
      text.set({ text: lines });
      print.set({ picture, ...(shape === 'street' ? { x: 0, y: -30, width: 88, height: 156 }
        : shape === 'keeper' ? { x: 10, y: 1, width: 68, height: 104 } : { x: 6, y: 14, width: 76, height: 76 }) });
      pips.x = wide - 20 - (ranks - 1) * 19;
      pips.graphics.clear();
      for (let i = 0; i < ranks; i++) pips.graphics.lineStyle(1.4, 0xe0ad62).beginFill(i < rank ? 0xffcf72 : 0x1a2336)
        .moveTo(i * 19, -6).lineTo(i * 19 + 6, 0).lineTo(i * 19, 6).lineTo(i * 19 - 6, 0).lineTo(i * 19, -6).endFill();
      tag.set({ text: price, color: tones[tone] });
      const priced = tone === 'price' || tone === 'short';
      coin.set({ width: priced ? 20 : 0 });
      coin.visible = priced;
      foot.x = -foot.width;
      hook.scaleX = Math.min(1, (wide - 124) / foot.width);
    },
    show(state, selected = false) {
      const g = ground.graphics.clear();
      if (selected) g.beginRadialGradientFill(wide / 2, high / 2, wide * .56, [{ offset: 0, color: 0xffb347, alpha: .75 },
        { offset: 1, color: 0xff8a2a, alpha: 0 }], high * .72).drawRect(-6, -8, wide + 12, high + 16).endFill();
      g.lineStyle(selected ? 2.6 : 1.4, selected ? 0xffdc8c : 0x8f6a45)
        .beginLinearGradientFill(0, 0, 0, high, selected
          ? [{ offset: 0, color: 0x7e3128 }, { offset: .5, color: 0x4d1d22 }, { offset: 1, color: 0x260f18 }]
          : [{ offset: 0, color: 0x2d425d, alpha: .96 }, { offset: .5, color: 0x18253a, alpha: .96 }, { offset: 1, color: 0x0c1423, alpha: .96 }])
        .drawRoundRect(0, 0, wide, high, 16).endFill();
      held.visible = state === 'down';
    }
  };
};

/** The counter as a list that scrolls between the tabs and the buttons. The space between them is as high as the screen
 * leaves it, and rows are kept only for what is in sight, however much a table puts up for sale. */
export function counterList(game: PlayGame, w: WingContext, top: number, bottom: number, choose: (index: number) => void) {
  const ui = paperUi(game, w);
  const view = ui.scroll({ in: page(game), x: 225 - wide / 2 - margin, y: top, width: wide + 2 * margin + 10, height: bottom - top,
    horizontal: false });
  let sale = 0, room = 0;
  // The cord is there only while something on it is out of sight.
  const cord = () => { view.parts.barY!.alpha = 2 * margin + sale * (high + gap) - gap > room ? 1 : 0; };
  onScreen(() => {
    const { head, foot } = shifts();
    room = bottom + foot - top - head;
    view.set({ y: top + head, height: room });
    cord();
  });
  const list = ui.list<Ware>({ in: view, items: [], item: row(game), layout: 'column', gap, padding: margin,
    onTap: (_, index) => choose(index) });
  // A row shows one thing after another while the list scrolls, but a screen reader needs a button for each. These lie
  // under the rows and scroll with them; a finger never reaches them.
  const spoken = game.sprite(undefined, view.content);
  view.content.setChildIndex(spoken, 0);
  return {
    list,
    fill(wares: readonly Ware[], selected: number, seconds = 0) {
      list.items = wares;
      list.selected = selected;
      sale = wares.length;
      cord();
      while (spoken.numChildren > 0) game.remove(spoken.getChildAt(0) as Sprite);
      wares.forEach((ware, i) => {
        const place = game.sprite(g => g.beginFill(0, .001).drawRect(0, 0, wide, high).endFill(), spoken);
        place.x = margin; place.y = margin + i * (high + gap);
        game.onTap(place, activation => { if (activation.source === 'semantic') choose(i); }, { name: ware.spoken });
      });
      list.scrollToItem(selected, seconds, 'center');
    }
  };
}

/** What was just bought, before a shop out of focus: the print in a flower of fire, and what it changed. The window grows
 * in, and leaves by itself, at a tap or at the next key. */
export function counterWindows(game: PlayGame, w: WingContext) {
  const ui = paperUi(game, w), calm = game.reducedMotion;
  const windows = ui.popups({ shade: 0x050b17, dim: .4, ...(calm ? { enter: { alpha: 0, seconds: .12 }, leave: { alpha: 0, seconds: .12 } }
    : { enter: { scale: .6, alpha: 0, seconds: .3, ease: 'backOut' }, leave: { y: -46, alpha: 0, seconds: .2, ease: 'quadIn' } }) });
  return {
    get open() { return windows.stack.length > 0; },
    close() { windows.closeAll(); },
    celebrate(ware: Ware, seconds = 1.9) {
      const popup = windows.open({ layout: 'column', align: 'center', gap: 8, padding: [26, 34, 26, 34], minWidth: 330 }), { body } = popup;
      const sharpen = soften(game);
      const ground = game.sprite(undefined, body);
      const draw = () => { ground.graphics.clear(); board(ground.graphics, 0, 0, body.width, body.height, 28, .98); };
      const stage = ui.box({ in: body, width: 220, height: 214 });
      const flower = fireFlower(game, stage, 0xffa838, 40, 100);
      flower.x = 110; flower.y = 107;
      const [width, height] = ware.shape === 'keeper' ? [128, 196] : ware.shape === 'street' ? [108, 192] : [150, 150];
      ui.picture({ in: stage, centerX: 0, centerY: 0, width, height, picture: ware.print });
      if (ware.shape === 'street') ui.shape({ in: stage, centerX: 0, centerY: 0, width, height, opacity: 0, stroke: 2, strokeColor: gold });
      ui.label({ in: body, text: ware.name, size: 30, bold: true, color: gold, fontFamily: uiFont, ...edgeOf(gold, 30) });
      ui.label({ in: body, text: ware.text, size: 20, maxWidth: 300, wordWrap: true, align: 'center', color: cream, fontFamily: uiFont,
        lineSpacing: 4, ...edgeOf(cream, 20) });
      ui.label({ in: body, text: ware.tag, size: 19, bold: true, color: tones[ware.tone], fontFamily: uiFont, ...edgeOf(gold, 19) });
      draw();
      body.onSize(draw);
      let age = 0;
      const clock = ui.time.follow(dt => {
        age += dt;
        // The flower opens with the window and goes on turning slowly.
        const open = calm ? 1 : 1 - (1 - Math.min(1, age / .5)) ** 3;
        flower.scaleX = flower.scaleY = .3 + .7 * open;
        if (!calm) flower.rotation = age * 9;
        flower.alpha = calm ? .7 : .75 + .25 * Math.sin(age * 5);
        if (age >= seconds) popup.close();
      });
      void popup.closed.then(() => { clock.stop(); sharpen(); });
      body.own(() => { clock.stop(); sharpen(); });
    }
  };
}
