// The screens around the battles: the title, the reward after a won battle (one card of three for the deck), and the
// end of the run with the record.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { startRun, takeReward } from '../rules.ts';
import { cardOf, state } from '../state.ts';
import { H, W } from '../stage.ts';

const WHAT = { attack: '伤害', block: '格挡', draw: '摸牌' };

/** Takes the reward at `index`, or none for -1, and goes on to the next battle, as the buttons do. */
export function chooseReward(game: PlayGame, w: WingContext, index: number): void {
  takeReward(index, () => game.random.next());
  void w.scenes.goto('battle');
}

export function registerScreens(wing: WingContext): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🃏',
    setup(game: PlayGame, w: WingContext) {
      game.text('牌阵', { x: W / 2, y: H * 0.22, size: 60, align: 'center', bold: true });
      game.text(`${state.battles} 场战斗 · 每回合 ${state.maxEnergy} 点能量 · 起手 ${state.handSize} 张`, {
        x: W / 2,
        y: H * 0.22 + 80,
        size: 20,
        align: 'center',
        color: 0xd5dbdb
      });
      const { runs, wins, furthest } = state.record;
      if (runs) {
        game.text(`战绩：${runs} 局 · 通关 ${wins} 次 · 最远第 ${furthest} 战`, {
          x: W / 2,
          y: H * 0.22 + 116,
          size: 18,
          align: 'center',
          color: 0xaab7b8
        });
      }
      game.button('开战', { x: W / 2, y: H * 0.72, width: 200, height: 56, color: 0x922b21 }, () => {
        game.sfx.play('click');
        startRun(() => game.random.next());
        void w.scenes.goto('battle');
      });
    }
  });

  wing.scenes.register('reward', {
    label: '奖励',
    icon: '🎁',
    setup(game: PlayGame, w: WingContext) {
      game.text(`第 ${state.battle} 战胜利`, { x: W / 2, y: 40, size: 40, align: 'center', bold: true });
      game.text('选一张牌放进牌组', { x: W / 2, y: 100, size: 20, align: 'center', color: 0xd5dbdb });
      state.rewards.forEach((id, index) => {
        const card = cardOf(id);
        if (!card) return;
        const x = W / 2 + (index - 1) * 220;
        game.button(`${card.name} · ${card.cost}`, { x, y: H * 0.48, width: 190, height: 110, color: card.color }, () =>
          chooseReward(game, w, index)
        );
        game.text(`${WHAT[card.kind]} ${card.value}`, {
          x,
          y: H * 0.48 + 70,
          size: 18,
          align: 'center',
          color: 0xd5dbdb
        });
      });
      game.button('跳过', { x: W / 2, y: H * 0.86, width: 160, height: 48, color: 0x566573 }, () =>
        chooseReward(game, w, -1)
      );
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '打完所有战斗' : `倒在第 ${state.battle} 战`);
      game.text(won ? '全胜' : '败北', { x: W / 2, y: H * 0.2, size: 60, align: 'center', bold: true });
      game.text(
        `打出 ${state.played} 张牌 · 造成 ${state.dealt} 点伤害 · 受到 ${state.taken} 点伤害\n牌组 ${state.deck.length} 张`,
        { x: W / 2, y: H * 0.2 + 84, size: 20, align: 'center', color: 0xd5dbdb }
      );
      game.button('再来一局', { x: W / 2, y: H * 0.8, width: 200, height: 56, color: 0x922b21 }, () => {
        loadData(w);
        void w.scenes.goto('title');
      });
    }
  });
}
