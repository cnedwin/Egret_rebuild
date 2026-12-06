// The screens around the table: the title, the result of a hand, and the end with the standings and the record.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { afterHand, standings, startHand } from '../rules.ts';
import { state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerScreens(wing: WingContext): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🀄',
    setup(game: PlayGame, w: WingContext) {
      game.text('雨夜牌桌', { x: W / 2, y: H * 0.26, size: 56, align: 'center', bold: true });
      game.text(`${state.seats.length} 人一桌 · 打 ${state.handsPerGame} 局`, {
        x: W / 2,
        y: H * 0.26 + 76,
        size: 22,
        align: 'center',
        color: 0xe8d8c3
      });
      const { games, firsts, handsWon } = state.record;
      if (games) {
        game.text(`战绩：${games} 场 · 第一 ${firsts} 次 · 赢 ${handsWon} 局`, {
          x: W / 2,
          y: H * 0.26 + 116,
          size: 18,
          align: 'center',
          color: 0xb8a990
        });
      }
      game.button('开局', { x: W / 2, y: H * 0.7, width: 200, height: 56, color: 0x8c2f39 }, () => {
        game.sfx.play('click');
        startHand(() => game.random.next());
        void w.scenes.goto('table');
      });
    }
  });

  wing.scenes.register('result', {

    pause: false,
    label: '一局结果',
    icon: '🧾',
    setup(game: PlayGame, w: WingContext) {
      const winner = state.lastWinner >= 0 ? state.seats[state.lastWinner].name : '';
      game.text(winner ? `${winner} 赢了第 ${state.hand} 局` : `第 ${state.hand} 局流局`, {
        x: W / 2,
        y: H * 0.22,
        size: 40,
        align: 'center',
        bold: true
      });
      game.text(standings().map(entry => `${entry.name}  ${entry.score}`).join('\n'), {
        x: W / 2,
        y: H * 0.22 + 64,
        size: 22,
        align: 'center',
        color: 0xe8d8c3
      });
      game.button('下一局', { x: W / 2, y: H * 0.8, width: 200, height: 56, color: 0x3a6ea5 }, () => {
        afterHand(() => game.random.next());
        void w.scenes.goto(state.outcome === 'playing' ? 'table' : 'end');
      });
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '排名第一' : '没有拿到第一');
      game.text(won ? '雀神' : '下次再来', { x: W / 2, y: H * 0.2, size: 56, align: 'center', bold: true });
      game.text(standings().map((entry, place) => `${place + 1}. ${entry.name}  ${entry.score}`).join('\n'), {
        x: W / 2,
        y: H * 0.2 + 76,
        size: 22,
        align: 'center',
        color: 0xe8d8c3
      });
      game.button('再来一场', { x: W / 2, y: H * 0.82, width: 200, height: 56, color: 0x8c2f39 }, () => {
        loadData(w);
        void w.scenes.goto('title');
      });
    }
  });
}
