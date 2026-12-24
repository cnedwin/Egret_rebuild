import type { PlayGame, Skin, SkinRowParts } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { cream, edge, page, theme, titleFace } from './chrome.ts';
import { smallPrint } from './curtain-art.ts';
import { paperGlyph } from './paper-glyph.ts';
import { paperUi } from './paper-ui.ts';

/** What the playbill says of a scene. */
export interface Billing {
  readonly name: string;
  /** The act, on the first card of each. */
  readonly act: string;
  /** The slot of its print. */
  readonly print: string;
  readonly open: boolean;
  readonly stars: number;
  /** Which of its wicks were found, in the order they hang in the scene. */
  readonly wicks: readonly boolean[];
  /** What a screen reader says for it. */
  readonly spoken: string;
}

const wide = 188, high = 110, gap = 12, columns = 3, margin = 10, unwon = 0xa99c98;

/** A card of the playbill: the print of the scene, its name, and the seals and the wicks won there. One that is not open
 * yet hangs in the dark behind a lock. All of its look is here. */
const card = (game: PlayGame, wing: WingContext): Skin<SkinRowParts<Billing>> => (ui, root) => {
  root.natural({ width: wide, height: high });
  const chosen = ui.shape({ in: root, x: -5, y: -5, width: wide + 10, height: high + 10, color: 0xb3261b, radius: 13 });
  ui.shape({ in: root, width: '100%', height: '100%', color: 0x2a0f12, radius: 9 });
  const print = ui.picture({ in: root, x: 3, y: 3, width: wide - 6, height: high - 6 });
  // The foot of the print is darkened, so that light words read on any picture.
  game.sprite(g => {
    g.beginLinearGradientFill(0, 24, 0, high - 3, [
      { offset: 0, color: 0x16060a, alpha: 0 }, { offset: .5, color: 0x16060a, alpha: .74 }, { offset: 1, color: 0x16060a, alpha: .93 }
    ]).drawRect(3, 24, wide - 6, high - 27).endFill();
  }, root);
  const name = ui.label({ in: root, x: 8, width: wide - 16, y: 26, height: 48, size: 22, bold: true, color: cream,
    stroke: 2, strokeColor: edge, align: 'center', verticalAlign: 'bottom', wordWrap: true });
  const seals = [0, 1, 2].map(i => ui.picture({ in: root, x: 11 + i * 26, y: high - 33, width: 25, height: 25, picture: 'star-seal' }));
  const wicks = [0, 1, 2].map(i => ui.picture({ in: root, x: wide - 93 + i * 28, y: high - 30, width: 30, height: 20, picture: 'wick' }));
  const lock = paperGlyph(game, wing, root, 'ui-marks', 1, wide / 2, high - 20, 30);
  const rim = ui.shape({ in: root, width: '100%', height: '100%', opacity: 0, radius: 9 });
  // The tag of an act hangs on the upper edge of its first card, clear of a name of two lines.
  const tag = ui.box({ in: root, x: 6, y: -9, layout: 'row', padding: [4, 11, 2, 9] });
  ui.shape({ in: tag, loose: true, width: '100%', height: '100%', color: 0x8a1f1a, stroke: 1.5, strokeColor: 0xe2ad58, radius: 3 });
  const act = ui.label({ in: tag, size: theme.font.caption, color: cream });
  const held = ui.shape({ in: root, width: '100%', height: '100%', color: 0x0d0306, opacity: .38, radius: 9 });
  let place = '';
  return {
    update({ name: words, act: number, print: picture, open, stars, wicks: found }) {
      name.set({ text: words, fontFamily: titleFace(words), size: words.length > 6 ? 20 : 22, color: open ? cream : 0xcdb9a6 });
      place = picture;
      print.set({ picture: undefined, tint: open ? 0xffffff : 0x9b8b8e });
      void smallPrint(game, wing, picture).then(art => { if (place === picture && !print.isDisposed) print.set({ picture: art }); });
      tag.visible = number !== '';
      act.set({ text: number });
      lock.visible = !open;
      // What is still to be won stands there as a dark shape.
      seals.forEach((seal, i) => seal.set({ visible: open, tint: i < stars ? 0xffffff : unwon, alpha: i < stars ? 1 : .6 }));
      wicks.forEach((wick, i) => wick.set({ visible: open && i < found.length, tint: found[i] ? 0xffffff : unwon, alpha: found[i] ? 1 : .6 }));
    },
    show(state, selected = false) {
      chosen.visible = selected;
      rim.set({ stroke: selected ? 3 : 2, strokeColor: selected ? 0xffd670 : 0x9c6a34 });
      held.visible = state === 'down';
    }
  };
};

/** The playbill as a list that scrolls. However many scenes there are, it keeps cards only for those in sight. */
export function sceneCards(game: PlayGame, wing: WingContext, bills: readonly Billing[], selected: number,
    choose: (index: number) => void) {
  const ui = paperUi(game, wing);
  const view = ui.scroll({ in: page(game), x: 285, y: 88, width: columns * (wide + gap) - gap + 2 * margin + 10, height: 302, horizontal: false });
  // A card shows one scene after another while the list scrolls, but a screen reader needs a button for each. These lie
  // under the cards and scroll with them; a finger never reaches them.
  bills.forEach((bill, i) => {
    const place = game.sprite(g => g.beginFill(0, .001).drawRect(0, 0, wide, high).endFill(), view.content);
    place.x = margin + i % columns * (wide + gap); place.y = margin + Math.floor(i / columns) * (high + gap);
    game.onTap(place, activation => { if (activation.source === 'semantic') choose(i); }, { name: bill.spoken });
  });
  return ui.list({ in: view, items: bills, item: card(game, wing), selected, layout: 'grid', columns, gap,
    padding: margin, onTap: (_, index) => choose(index) });
}
