/**
 * What is seen while the first pictures and fonts are loaded. `setup` returns at once, because nothing moves on a screen
 * whose setup still waits. The look of the original's own loading screen takes the place of this bar.
 */
import type { SkinBar } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { prepareFirstPictures } from '../app/first-pictures.ts';
import { loadSounds } from '../app/sound.ts';
import { theUi } from '../app/ui.ts';
import { FIRST_PICTURES, GROUPS } from '../data/pictures.ts';
import { prepareEffects } from '../kit/effects.ts';

/** The screen that follows. */
const NEXT = 'gallery';

export function registerLoading(wing: WingContext): void {
  let bar: SkinBar,
    part = 0,
    shown = 0,
    left = false;
  wing.scenes.register('loading', {
    label: 'Loading',
    pause: false,
    front: { customControls: true },
    setup(game) {
      const ui = theUi(),
        screen = ui.screen(),
        { pictures, fonts, sounds } = GROUPS.first;
      left = false;
      part = shown = 0;
      bar = ui.bar({ in: screen, centerX: 0, centerY: 0, width: '56%', height: 18, seconds: 0 });
      // Small pictures share pages with those they are loaded with, so they come in few large parts.
      const steps = Array.from({ length: Math.ceil(pictures.length / 64) }, (_, i) => pictures.slice(i * 64, (i + 1) * 64));
      // What cannot be had is told, and its place stays empty: the game begins all the same.
      const load = (names: readonly string[], faces: readonly string[] = []): Promise<void> => ui.load(names, faces).catch(error => console.error(error));
      let done = 0;
      void (async () => {
        // The shaders of `setEffect`, before the first thing is shown grey.
        await Promise.all([load([], fonts), prepareEffects(game)]);
        for (const names of steps) {
          await load(names);
          part = ++done / (steps.length + 1);
        }
        await Promise.all([loadSounds(sounds), prepareFirstPictures(game, ui, FIRST_PICTURES)]);
        part = 1;
      })();
    },
    update(seconds) {
      // The bar runs after what is loaded.
      shown = Math.min(part, shown + seconds * 2.5);
      bar.value = shown * 100;
      if (shown < 1 || left) return;
      left = true;
      void wing.scenes.goto(NEXT);
    }
  });
}
