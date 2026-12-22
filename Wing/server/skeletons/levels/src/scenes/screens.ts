// The title, where every game starts from its beginning, and the end.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerScreens(wing: WingContext): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🎬',
    setup(game: PlayGame, w: WingContext) {
      // The next game starts anew, whether the one before ended or was left in its middle from the pause menu.
      loadData(w);
      game.text('闯关', { x: W / 2, y: H * 0.28, size: 56, align: 'center', bold: true });
      game.text('方向键或按住屏幕移动，拾起宝物，躲开危险，走到终点', {
        x: W / 2,
        y: H * 0.28 + 76,
        size: 20,
        align: 'center',
        color: 0xd8d4c8
      });
      game.button('开始', { x: W / 2, y: H * 0.68, width: 200, height: 56, color: 0x3d405b }, () => {
        game.sfx.play('click');
        void w.scenes.goto('level');
      });
    },
    update(_seconds: number, game: PlayGame, w: WingContext) {
      if (game.keys.pressed('space', 'enter')) void w.scenes.goto('level');
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '通关' : '失败');
      game.text(won ? '全部通关' : '再接再厉', { x: W / 2, y: H * 0.3, size: 56, align: 'center', bold: true });
      game.text(`得分 ${state.score} · 拾取 ${state.picked}`, { x: W / 2, y: H * 0.3 + 76, size: 22, align: 'center', color: 0xd8d4c8 });
      game.button('再来一次', { x: W / 2, y: H * 0.7, width: 200, height: 56, color: 0x3d405b }, () => {
        void w.scenes.goto('title');
      });
    }
  });
}
