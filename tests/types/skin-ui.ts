// SPDX-License-Identifier: Apache-2.0
import type { PlayGame } from '@egret/engine/play';
import * as engine from '@egret/engine';
import { createSkinUi, textRuns } from '@egret/engine/web/skin';
import type { Skin, SkinBox, SkinBoxOptions, SkinButtonOptions, SkinPart, SkinPressState, SkinRowParts, SkinUi, TextRun } from '@egret/engine/web/skin';

declare const game: PlayGame;
interface Goods {
  readonly name: string;
  readonly price: number;
}

const ui: SkinUi = createSkinUi(game, {
  picture: name => `assets/${name}.png`,
  slices: { panel: [20, 20, 20, 20] },
  neverFirst: /[!),.]/,
  measureText: words => ({ width: words.length * 10, actualBoundingBoxAscent: 8 }),
  onView: (root: SkinBox, parts: Readonly<Record<string, SkinPart>>) => void [root.name, parts['title']?.area.width]
});

/** The look of a button, and what its caller can still reach. */
function buySkin(ui: SkinUi, root: SkinBox) {
  root.natural({ width: 120, height: 48 });
  const back = ui.picture({ in: root, width: '100%', height: '100%', picture: 'btn_up' }),
    label = ui.label({ in: root, centerX: 0, centerY: 0, size: 24, color: 0xffffff });
  return { label, show: (state: SkinPressState) => back.set({ picture: state === 'down' ? 'btn_down' : 'btn_up' }) };
}
function goodsSkin(ui: SkinUi, root: SkinBox) {
  const lblName = ui.label({ in: root, x: 12, centerY: 0 }),
    btnBuy = ui.button({ in: root, right: 12, centerY: 0, skin: buySkin });
  return { lblName, btnBuy, update: ({ name, price }: Goods) => (lblName.set({ text: name }), btnBuy.set({ text: price })) };
}
const row: Skin<SkinRowParts<Goods>> = goodsSkin;

function shopSkin(ui: SkinUi, root: SkinBox) {
  const title = ui.label({ in: root, top: 20, centerX: 0, text: 'Shop', size: 40 }),
    goods = ui.list({ in: root, left: 20, right: 20, top: 80, bottom: 20, items: [] as readonly Goods[], item: goodsSkin });
  return { title, goods };
}

const shop = ui.view(shopSkin, { in: ui.screen({ area: 'safe' }), name: 'Shop' });
shop.title.color = 0xffcc00;
shop.goods.items = [{ name: 'Lamp', price: 30 }];
shop.goods.onTap = (item, index) => void [item.price + index];
shop.goods.row(0)?.parts.btnBuy.set({ enabled: false });
const words: TextRun[] = textRuns('<font color="#ff0000">Red</font> words');
shop.title.set({ text: words });
const place: SkinBoxOptions = { in: shop.root, layout: 'grid', columns: 3, gap: 8, padding: [4, 8, 4, 8] };
ui.box(place);
/** A control of the game's own takes what the one it is made of takes. */
function createPriceButton(ui: SkinUi, { price, ...options }: SkinButtonOptions & { readonly price: number }) {
  return ui.button({ skin: buySkin, text: `${price}`, ...options });
}
createPriceButton(ui, { in: shop.root, price: 5 }).onTap = () => {};
void row;

// @ts-expect-error the main entry stays independent of the interface
engine.createSkinUi(game);
// @ts-expect-error every part is put somewhere
ui.label({ text: 'nowhere' });
// @ts-expect-error a skin names its parts, and the view has no others
void shop.lblTitle;
// @ts-expect-error the rows are goods
shop.goods.items = [{ name: 'Lamp' }];
// @ts-expect-error a length is a number or a share, not a size in pixels
ui.shape({ in: shop.root, width: '12px' });
// @ts-expect-error what a part measures is read, not written
shop.root.area.width = 3;
