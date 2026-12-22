// The screens around the days: the title, the summary of a day, and the end.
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
    icon: '🏪',
    setup(game: PlayGame, w: WingContext) {
      // Returning from the pause menu bypasses the end screen. Every route through the title starts a fresh run.
      loadData(w);
      game.text('海边小店', { x: W / 2, y: H * 0.28, size: 56, align: 'center', bold: true });
      game.text(`${state.maxDays} 天内赚到 ${state.goal}`, { x: W / 2, y: H * 0.28 + 76, size: 22, align: 'center', color: 0xe8d8c3 });
      game.button('开张', { x: W / 2, y: H * 0.68, width: 200, height: 56, color: 0xb8342e }, () => {
        game.sfx.play('click');
        void w.scenes.goto('prepare');
      });
    }
  });

  wing.scenes.register('summary', {
    label: '日结',
    icon: '🧾',
    setup(game: PlayGame, w: WingContext) {
      game.text(`第 ${state.day - 1} 天结束`, { x: W / 2, y: H * 0.25, size: 40, align: 'center', bold: true });
      game.text(state.log.join('\n'), { x: W / 2, y: H * 0.25 + 64, size: 20, align: 'center', color: 0xe8d8c3 });
      game.button('准备下一天', { x: W / 2, y: H * 0.75, width: 220, height: 56, color: 0x3a6ea5 }, () => {
        void w.scenes.goto('prepare');
      });
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '达成目标' : '没有达成目标');
      game.text(won ? '生意兴隆' : '关门大吉', { x: W / 2, y: H * 0.3, size: 56, align: 'center', bold: true });
      game.text(`第 ${state.day} 天 · 钱 ${state.money} · 服务 ${state.served} 位客人`, {
        x: W / 2,
        y: H * 0.3 + 76,
        size: 22,
        align: 'center',
        color: 0xe8d8c3
      });
      game.button('再来一局', { x: W / 2, y: H * 0.7, width: 200, height: 56, color: 0xb8342e }, () => {
        void w.scenes.goto('title');
      });
    }
  });
}
