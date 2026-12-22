// The title and the end.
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
    icon: '📜',
    setup(game: PlayGame, w: WingContext) {
      // Returning from the pause menu bypasses the end screen. Every route through the title starts a fresh run.
      loadData(w);
      game.text('远行记', { x: W / 2, y: H * 0.28, size: 56, align: 'center', bold: true });
      game.text(state.quests.map(quest => quest.name).join(' · '), {
        x: W / 2,
        y: H * 0.28 + 76,
        size: 20,
        align: 'center',
        color: 0xcad2c5
      });
      game.button('启程', { x: W / 2, y: H * 0.68, width: 200, height: 56, color: 0x2a9d8f }, () => {
        game.sfx.play('click');
        void w.scenes.goto('world');
      });
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '完成了所有任务' : '倒下了');
      game.text(won ? '旅途圆满' : '旅途中断', { x: W / 2, y: H * 0.3, size: 56, align: 'center', bold: true });
      game.text(`Lv${state.hero.level} · 任务 ${state.done.length}/${state.quests.length}`, {
        x: W / 2,
        y: H * 0.3 + 76,
        size: 22,
        align: 'center',
        color: 0xcad2c5
      });
      game.button('重新启程', { x: W / 2, y: H * 0.7, width: 200, height: 56, color: 0x2a9d8f }, () => {
        void w.scenes.goto('title');
      });
    }
  });
}
