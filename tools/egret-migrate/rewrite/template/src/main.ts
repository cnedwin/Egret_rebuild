/** The entry: the stage, the screens, and what Wing reads of the game in every frame. */
import { wingPlay } from '@egret/wing/runtime';
import { dressPage } from './app/page.ts';
import { sharpness } from './app/sharpness.ts';
import { openSound } from './app/sound.ts';
import { engineIsReady, openUi } from './app/ui.ts';
import { spareFrame } from './kit/frames.ts';
import { registerGallery } from './scenes/gallery.ts';
import { registerLoading } from './scenes/loading.ts';
import { STAGE } from './stage.ts';

dressPage();
await wingPlay({
  ...STAGE,
  // As many pixels as the screen shows, as the original draws. Engines before 7.5.0 take numbers alone.
  pixelRatio: engineIsReady ? sharpness() : 1,
  // In a window of another shape a frame may hold more than the engine draws. It then goes without its largest effect.
  beforeRender: spareFrame,
  // Whoever plays reads that the game can go on after an error. What it was stands in the console.
  onError: error => console.error(error),
  // The original has menus of its own. With `pause: false` on every screen, nothing of Wing's is drawn over them.
  pauseButton: false,
  async setup(game, wing) {
    // Told in words: on an error Wing 1.7.0 would begin to mend the project.
    if (!engineIsReady) {
      game.text('Egret 7.5+ · createSkinUi …', { x: STAGE.width / 2, y: STAGE.height / 2, align: 'center', size: 32 });
      return;
    }
    // Every change of screen runs this again. What is loaded once is kept in the modules of src/app.
    openUi(game, wing);
    openSound(game, wing);
    registerLoading(wing);
    registerGallery(wing);
    await wing.scenes.start('loading', game);
  },
  update(seconds, game, wing) {
    if (!engineIsReady) return;
    wing.scenes.step(seconds, game);
    wing.state({ scene: wing.scenes.current, outcome: 'playing' });
  }
});
