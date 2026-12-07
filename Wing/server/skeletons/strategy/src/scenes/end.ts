// The end: who won, and a way to play again.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { faction, state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerEnd(wing: WingContext): void {
  wing.scenes.register('end', {
    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      const won = state.winner === state.player;
      w.emitEvent(won ? 'win' : 'fail', won ? '统一天下' : '势力覆灭');
      game.text(won ? '天下一统' : '大业未成', { x: W / 2, y: H * 0.3, size: 56, align: 'center', bold: true });
      game.text(`${faction(state.winner || '')?.name || ''} 胜 · 第 ${Math.min(state.turn, state.maxTurns)} 回合`, {
        x: W / 2,
        y: H * 0.3 + 76,
        size: 22,
        align: 'center',
        color: 0xc9d3e0
      });
      game.button('再来一局', { x: W / 2, y: H * 0.7, width: 200, height: 56, color: 0xb8342e }, () => {
        loadData(w);
        void w.scenes.goto('title');
      });
    }
  });
}
