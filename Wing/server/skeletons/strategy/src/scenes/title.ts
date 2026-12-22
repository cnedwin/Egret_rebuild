// The first screen: the game's name and a way in.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { H, W } from '../stage.ts';

export function registerTitle(wing: WingContext): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🏯',
    setup(game: PlayGame, w: WingContext) {
      // Returning from the pause menu bypasses the end screen. Every route through the title starts a fresh run.
      loadData(w);
      game.text('天下之争', { x: W / 2, y: H * 0.28, size: 56, align: 'center', bold: true });
      game.text('经营城池、调兵遣将，统一天下', { x: W / 2, y: H * 0.28 + 76, size: 22, align: 'center', color: 0xc9d3e0 });
      game.button('开始', { x: W / 2, y: H * 0.68, width: 200, height: 56, color: 0xb8342e }, () => {
        game.sfx.play('click');
        void w.scenes.goto('map');
      });
    }
  });
}
