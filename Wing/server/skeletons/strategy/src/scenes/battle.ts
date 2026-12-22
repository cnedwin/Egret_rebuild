// The battle: a stand-in that plays the waiting battle out in rounds. The core milestone replaces it with the real
// battle; it keeps reading `state.battle` and ends with `settleBattle(attackersLeft, defendersLeft)`.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { settleBattle } from '../rules.ts';
import { faction, region, state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerBattle(wing: WingContext): void {
  wing.scenes.register('battle', {
    label: '战斗',
    icon: '⚔️',
    setup(game: PlayGame, w: WingContext) {
      const battle = state.battle;
      if (!battle) {
        void w.scenes.goto('map');
        return;
      }
      let attackers = battle.attackers;
      let defenders = battle.defenders;
      game.rect(W / 2, H / 2, W, H, 0x2a1f1a);
      game.text(`${faction(battle.attacker)?.name} 进攻 ${region(battle.to)?.name}`, {
        x: W / 2,
        y: 40,
        size: 32,
        align: 'center',
        bold: true
      });
      const left = game.bar({ x: 80, y: H / 2, width: 300, value: attackers, max: attackers, color: faction(battle.attacker)?.color });
      const right = game.bar({ x: W - 380, y: H / 2, width: 300, value: defenders, max: Math.max(1, defenders), color: faction(battle.defender)?.color });
      const count = game.text('', { x: W / 2, y: H / 2 - 4, size: 22, align: 'center', retainLastText: true });
      const show = () => {
        left.value = attackers;
        right.value = defenders;
        count.text = `${attackers} : ${defenders}`;
      };
      show();
      const finish = () => {
        const won = settleBattle(attackers, defenders);
        game.sfx.play(won ? 'win' : 'lose');
        game.after(0.8, () => void w.scenes.goto(state.winner ? 'end' : 'map'));
      };
      game.button('冲锋', { x: W / 2 - 100, y: H - 70, width: 160, height: 52, color: 0xb8342e }, () => {
        if (attackers <= 0 || defenders <= 0) return;
        attackers = Math.max(0, attackers - game.random.int(1, 4));
        defenders = Math.max(0, defenders - game.random.int(2, 6));
        game.shake(5, 0.15);
        game.sfx.play('hit');
        show();
        if (attackers <= 0 || defenders <= 0) finish();
      });
      game.button('撤退', { x: W / 2 + 100, y: H - 70, width: 160, height: 52, color: 0x55606e }, () => {
        attackers = 0;
        show();
        finish();
      });
    }
  });
}
