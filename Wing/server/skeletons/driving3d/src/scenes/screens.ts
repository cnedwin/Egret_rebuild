// The title and the end of a run, with its time and the record.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { startRun } from '../rules.ts';
import { state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerScreens(wing: WingContext<Play3DGame>): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🚙',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      game.look('dusk');
      game.ground(60, 0x6a994e);
      game.text('山道驰骋', { x: W / 2, y: H * 0.24, size: 56, align: 'center', bold: true });
      game.text(`跑 ${state.laps} 圈，依次穿过 ${state.gates.length} 道关口 · 限时 ${state.timeLimit} 秒`, {
        x: W / 2,
        y: H * 0.24 + 76,
        size: 20,
        align: 'center',
        color: 0xf1faee
      });
      if (state.record.best) {
        game.text(`最好成绩 ${state.record.best.toFixed(1)} 秒`, {
          x: W / 2,
          y: H * 0.24 + 112,
          size: 18,
          align: 'center',
          color: 0xffd166
        });
      }
      game.button('出发', { x: W / 2, y: H * 0.72, width: 200, height: 56, color: 0xbc4749 }, () => {
        game.sfx.play('click');
        startRun();
        void w.scenes.goto('road');
      });
    },
    update(_seconds: number, game: Play3DGame, w: WingContext<Play3DGame>) {
      if (game.keys.pressed('space', 'enter')) {
        startRun();
        void w.scenes.goto('road');
      }
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '终点',
    icon: '🏁',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '跑完全程' : '超时');
      game.look('dusk');
      game.ground(60, 0x6a994e);
      game.text(won ? '到达终点' : '超时了', { x: W / 2, y: H * 0.26, size: 56, align: 'center', bold: true });
      game.text(
        `用时 ${state.time.toFixed(1)} 秒 · 撞石 ${state.hits} 次 · 驶过 ${Math.round(state.distance)} 米${
          state.record.best ? ` · 最好 ${state.record.best.toFixed(1)} 秒` : ''
        }`,
        { x: W / 2, y: H * 0.26 + 76, size: 20, align: 'center', color: 0xf1faee }
      );
      game.button('再跑一趟', { x: W / 2, y: H * 0.72, width: 200, height: 56, color: 0xbc4749 }, () => {
        loadData(w);
        void w.scenes.goto('title');
      });
    }
  });
}
