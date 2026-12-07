// The title and the end of a mission, with its numbers and the record.
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { startMission } from '../rules.ts';
import { state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerScreens(wing: WingContext<Play3DGame>): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🎯',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      game.look('night');
      game.ground(60, 0x37474f);
      game.text('断流行动', { x: W / 2, y: H * 0.24, size: 56, align: 'center', bold: true });
      game.text(`守住 ${state.objectives.length} 处目标，再到撤离点`, {
        x: W / 2,
        y: H * 0.24 + 76,
        size: 20,
        align: 'center',
        color: 0xcfd8dc
      });
      if (state.record.best) {
        game.text(`最快 ${Math.round(state.record.best)} 秒完成`, {
          x: W / 2,
          y: H * 0.24 + 112,
          size: 18,
          align: 'center',
          color: 0xffd54f
        });
      }
      game.button('开始任务', { x: W / 2, y: H * 0.72, width: 200, height: 56, color: 0x2e7d32 }, () => {
        game.sfx.play('click');
        startMission();
        void w.scenes.goto('mission');
      });
    },
    update(_seconds: number, game: Play3DGame, w: WingContext<Play3DGame>) {
      if (game.keys.pressed('enter')) {
        startMission();
        void w.scenes.goto('mission');
      }
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '撤离成功' : '任务失败');
      game.pointer.unlock();
      game.look('night');
      game.ground(60, 0x37474f);
      game.text(won ? '撤离成功' : '任务失败', { x: W / 2, y: H * 0.26, size: 56, align: 'center', bold: true });
      game.text(
        `完成目标 ${state.done}/${state.objectives.length} · 击倒 ${state.kills} · 命中 ${state.hits}/${state.shots} · ${Math.round(state.time)} 秒`,
        { x: W / 2, y: H * 0.26 + 76, size: 20, align: 'center', color: 0xcfd8dc }
      );
      game.button('再来一次', { x: W / 2, y: H * 0.72, width: 200, height: 56, color: 0x2e7d32 }, () => {
        loadData(w);
        void w.scenes.goto('title');
      });
    }
  });
}
