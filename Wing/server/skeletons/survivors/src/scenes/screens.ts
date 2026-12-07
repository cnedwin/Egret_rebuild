// The screens around the waves: the title, the market between waves (weapons for pearls, a weapon carried bought
// again to its next level, new offers for a price), and the end of the run with the record.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { loadData } from '../data.ts';
import { buy, nextWave, priceOf, reroll, startRun } from '../rules.ts';
import { state, weaponOf } from '../state.ts';
import { H, W } from '../stage.ts';

const KIND = { bolt: '自动射向最近的敌人', orbit: '环绕身边，碰到就伤', nova: '震伤身边所有敌人' };

/** Buys the offer at `index`, as its button does, and shows the market again. */
export function purchase(game: PlayGame, w: WingContext, index: number): void {
  game.sfx.play(buy(index) ? 'coin' : 'hurt');
  void w.scenes.goto('shop');
}

/** Leaves the market for the next wave, as the button does. */
export function sail(w: WingContext): void {
  nextWave();
  void w.scenes.goto('field');
}

export function registerScreens(wing: WingContext): void {
  wing.scenes.register('title', {
    pause: false,
    front: true,
    label: '标题',
    icon: '🌊',
    setup(game: PlayGame, w: WingContext) {
      game.rect(W / 2, H / 2, W, H, 0x1d3557);
      game.text('闹海', { x: W / 2, y: H * 0.22, size: 64, align: 'center', bold: true });
      game.text(`撑过 ${state.waves.length} 波 · 兵器自动出手 · 波间去集市`, {
        x: W / 2,
        y: H * 0.22 + 84,
        size: 20,
        align: 'center',
        color: 0xa8dadc
      });
      const { runs, wins, furthest } = state.record;
      if (runs) {
        game.text(`战绩：${runs} 局 · 通关 ${wins} 次 · 最远第 ${furthest} 波`, {
          x: W / 2,
          y: H * 0.22 + 120,
          size: 18,
          align: 'center',
          color: 0x8ecae6
        });
      }
      game.button('出海', { x: W / 2, y: H * 0.72, width: 200, height: 56, color: 0xe63946 }, () => {
        game.sfx.play('click');
        startRun();
        void w.scenes.goto('field');
      });
    }
  });

  wing.scenes.register('shop', {
    label: '集市',
    icon: '🐚',
    setup(game: PlayGame, w: WingContext) {
      game.rect(W / 2, H / 2, W, H, 0x14213d);
      game.text(`龙宫集市 · 第 ${state.wave + 1} 波之后`, { x: W / 2, y: 30, size: 34, align: 'center', bold: true });
      game.text(
        `珍珠 ${state.pearls} · 生命 ${state.hp}/${state.maxHp} · 兵器 ${state.owned
          .map(owned => `${weaponOf(owned.id)?.name ?? owned.id} ${owned.level} 级`)
          .join('、')}`,
        { x: W / 2, y: 84, size: 18, align: 'center', color: 0xa8dadc }
      );
      state.offers.forEach((id, index) => {
        const weapon = weaponOf(id);
        if (!weapon) return;
        const x = W / 2 + (index - (state.offers.length - 1) / 2) * 230;
        const carried = state.owned.some(owned => owned.id === id);
        game.button(
          `${weapon.name}${carried ? ' 升级' : ''} · ${priceOf(index)} 珠`,
          { x, y: H * 0.44, width: 210, height: 86, color: weapon.color },
          () => purchase(game, w, index)
        );
        game.text(KIND[weapon.kind], { x, y: H * 0.44 + 56, size: 15, align: 'center', color: 0xe9ecef });
      });
      game.button(`换一批 · ${state.rerollPrice} 珠`, { x: W / 2 - 130, y: H * 0.82, width: 200, height: 50, color: 0x457b9d }, () => {
        if (reroll(() => game.random.next())) void w.scenes.goto('shop');
      });
      game.button('下一波', { x: W / 2 + 130, y: H * 0.82, width: 200, height: 50, color: 0xe63946 }, () => sail(w));
    }
  });

  wing.scenes.register('end', {

    pause: false,
    label: '结局',
    icon: '🏁',
    setup(game: PlayGame, w: WingContext) {
      const won = state.outcome === 'won';
      w.emitEvent(won ? 'win' : 'fail', won ? '守住了陈塘关' : `倒在第 ${state.wave + 1} 波`);
      game.rect(W / 2, H / 2, W, H, 0x1d3557);
      game.text(won ? '守住了' : '倒下了', { x: W / 2, y: H * 0.22, size: 60, align: 'center', bold: true });
      game.text(`击退 ${state.kills} · 拾得珍珠 ${state.picked} · 买入 ${state.bought} 件`, {
        x: W / 2,
        y: H * 0.22 + 84,
        size: 20,
        align: 'center',
        color: 0xa8dadc
      });
      game.button('再来一局', { x: W / 2, y: H * 0.74, width: 200, height: 56, color: 0xe63946 }, () => {
        loadData(w);
        void w.scenes.goto('title');
      });
    }
  });
}
