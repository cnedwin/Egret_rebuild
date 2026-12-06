// The game's entry: the flow of its screens and its state, loaded once. Each screen is a scene in src/scenes/.
import { wingPlay } from '@egret/wing/runtime';
import { autoplay } from './autoplay.ts';
import { loadData } from './data.ts';
import { registerScreens } from './scenes/screens.ts';
import { registerTable } from './scenes/table.ts';
import { H, W } from './stage.ts';
import { report } from './state.ts';

let loaded = false;

await wingPlay({
  width: W,
  height: H,
  background: 0x0b2a21,
  async setup(game, wing) {
    // A scene change runs setup again: the state is loaded once and kept.
    if (!loaded) {
      loadData(wing);
      loaded = true;
    }
    registerScreens(wing);
    registerTable(wing);
    await wing.scenes.start('title', game);
  },
  update(seconds, game, wing) {
    wing.scenes.step(seconds, game);
    autoplay(seconds, game, wing);
    wing.state({ scene: wing.scenes.current, ...report() });
  }
});
