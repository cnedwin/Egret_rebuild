/**
 * Every interface that came over from the original, one at a time: press the arrows on the screen or on the keyboard. It
 * is here to look at them. Once the screens of the game are written, this file and src/skins/all.ts are no longer needed.
 */
import type { WingContext } from '@egret/wing/runtime';
import { theUi } from '../app/ui.ts';
import { ALL_SKINS } from '../skins/all.ts';

const FOOT = 84;
let at = 0;

export function registerGallery(wing: WingContext): void {
  let go: (by: number) => void = () => {};
  wing.scenes.register('gallery', {
    label: 'Gallery',
    pause: false,
    front: { customControls: true },
    setup() {
      const ui = theUi(),
        screen = ui.screen(),
        names = Object.keys(ALL_SKINS) as (keyof typeof ALL_SKINS)[],
        room = ui.box({ in: screen, left: 0, right: 0, top: 0, bottom: FOOT, clip: true }),
        foot = ui.box({ in: screen, left: 0, right: 0, bottom: 0, height: FOOT });
      ui.shape({ in: foot, width: '100%', height: '100%', color: 0x10182c });
      const words = ui.label({ in: foot, centerX: 0, centerY: 0, size: 24, color: 0xffffff, text: 'No EXML skins in the original' });
      let shown: { remove(): void } | undefined;
      const show = (): void => {
        const name = names[at]!;
        shown?.remove();
        const { root } = ui.view(ALL_SKINS[name] as Parameters<typeof ui.view>[0], { in: room, centerX: 0, centerY: 0 });
        shown = { remove: () => root.dispose() };
        // What is larger than the room is shown smaller.
        const scale = Math.min(1, room.width / Math.max(1, root.width), room.height / Math.max(1, root.height));
        root.place({ scale });
        words.set({ text: `${at + 1} / ${names.length}  ${name}`, scale: 1 });
        // On a narrow stage a long name is wider than the room between the buttons.
        words.set({ scale: Math.min(1, (foot.width - 224) / Math.max(1, words.width)) });
        wing.state({ scene: 'gallery', skin: name });
      };
      if (names.length === 0) return;
      go = by => {
        at = (at + by + names.length) % names.length;
        show();
      };
      ui.button({ in: foot, left: 12, centerY: 0, width: 88, height: 60, text: '<', onTap: () => go(-1) });
      ui.button({ in: foot, right: 12, centerY: 0, width: 88, height: 60, text: '>', onTap: () => go(1) });
      show();
    },
    update(_, game) {
      if (game.keys.pressed('left')) go(-1);
      if (game.keys.pressed('right')) go(1);
    }
  });
}
