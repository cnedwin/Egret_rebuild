// The title and the end.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerScreens(wing: WingContext<Play3DGame>): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🗡️',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      // Returning from the pause menu bypasses the end screen. Every route through the title starts a fresh run.
      loadData(w);
      game.look('night');
      game.ground(30, 0x34495e);
      game.text('神殿试炼', { x: W / 2, y: H * 0.26, size: 56, align: 'center', bold: true });
      game.text('方向键移动 · 空格攻击 · Shift 冲刺', { x: W / 2, y: H * 0.26 + 76, size: 20, align: 'center', color: 0xdee2e6 });
      game.button('开始', { x: W / 2, y: H * 0.7, width: 200, height: 56, color: 0x6a4c93 }, () => {
        game.sfx.play('click');
        void w.scenes.goto('arena');
      });
    },
    update(_seconds: number, game: Play3DGame, w: WingContext<Play3DGame>) {
      if (game.keys.pressed('space', 'enter')) void w.scenes.goto('arena');
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '通过试炼' : '倒下了');
      game.look('night');
      game.ground(30, 0x34495e);
      game.text(won ? '试炼通过' : '试炼失败', { x: W / 2, y: H * 0.3, size: 56, align: 'center', bold: true });
      game.text(`得分 ${state.score} · 击倒 ${state.defeated}`, { x: W / 2, y: H * 0.3 + 76, size: 22, align: 'center', color: 0xdee2e6 });
      game.button('再来一次', { x: W / 2, y: H * 0.7, width: 200, height: 56, color: 0x6a4c93 }, () => {
        void w.scenes.goto('title');
      });
    }
  });
}
