// The first screen: the game's name and a way in, over the land.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { H, W } from '../stage.ts';

export function registerTitle(wing: WingContext<Play3DGame>): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🏯',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      // Returning from the pause menu bypasses the end screen. Every route through the title starts a fresh run.
      loadData(w);
      game.look('dusk');
      const land = game.ground(40, 0x6b8f4e);
      game.follow(land, { y: 10, z: 16, smooth: 0 });
      game.text('天下之争', { x: W / 2, y: H * 0.28, size: 56, align: 'center', bold: true });
      game.text('经营城池、调兵遣将，统一天下', { x: W / 2, y: H * 0.28 + 76, size: 22, align: 'center', color: 0xf1f3f5 });
      game.button('开始', { x: W / 2, y: H * 0.68, width: 200, height: 56, color: 0xb8342e }, () => {
        game.sfx.play('click');
        void w.scenes.goto('map');
      });
    },
    update(_seconds: number, game: Play3DGame, w: WingContext<Play3DGame>) {
      if (game.keys.pressed('enter')) void w.scenes.goto('map');
    }
  });
}
