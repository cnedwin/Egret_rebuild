// The battle: a stand-in that plays the waiting battle out in rounds, two armies facing on a field. Each soldier is a
// stand-in of the slot `soldier`, so one model made for it stands in every soldier; a fallen soldier is removed with
// its model. The core milestone replaces it with the real battle; it keeps reading `state.battle` and ends with
// `settleBattle(attackersLeft, defendersLeft)`.
import type { Play3DGame, PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { soldierModel } from '../models.ts';
import { settleBattle } from '../rules.ts';
import { faction, region, state } from '../state.ts';
import { H, W } from '../stage.ts';

/** How many soldiers stand for an army: one for every three men, at most twelve. */
const shownOf = (men: number) => Math.min(12, Math.ceil(men / 3));

export function registerBattle(wing: WingContext<Play3DGame>): void {
  wing.scenes.register('battle', {
    label: '战斗',
    icon: '⚔️',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      const battle = state.battle;
      if (!battle) {
        void w.scenes.goto('map');
        return;
      }
      let attackers = battle.attackers;
      let defenders = battle.defenders;
      game.look('day');
      const field = game.ground(30, 0x7a8a4f);
      game.follow(field, { y: 9, z: 12, smooth: 0 });
      const army = (men: number, side: number, color: number) =>
        Array.from({ length: shownOf(men) }, (_, index) => {
          const soldier = w.slot3d('soldier', {
            label: '士兵',
            width: 0.6,
            height: 1.3,
            depth: 0.6,
            // A soldier in the colour of its side (src/models.ts), until the slot holds a model.
            fallback: () =>
              soldierModel(color).add(game, {
                // The attackers on the left, the defenders on the right, in ranks of four facing each other.
                x: side * (2.2 + Math.floor(index / 4) * 1.1),
                z: (index % 4) * 1.1 - 1.2
              })
          });
          soldier.rotationY = -side * 90;
          return soldier;
        });
      const left: PlayThing3D[] = army(attackers, -1, faction(battle.attacker)?.color || 0xd9534f);
      const right: PlayThing3D[] = army(defenders, 1, faction(battle.defender)?.color || 0x4a90d9);
      game.text(`${faction(battle.attacker)?.name} 进攻 ${region(battle.to)?.name}`, {
        x: W / 2,
        y: 40,
        size: 32,
        align: 'center',
        bold: true
      });
      const count = game.text('', { x: W / 2, y: 86, size: 22, align: 'center', retainLastText: true });
      const show = () => {
        count.text = `${attackers} : ${defenders}`;
        // Soldiers fall as the men they stand for do.
        for (const [men, rank] of [
          [attackers, left],
          [defenders, right]
        ] as const) {
          while (rank.length > shownOf(men)) {
            const fallen = rank.pop() as PlayThing3D;
            game.burst(fallen.x, fallen.y + 0.6, fallen.z, { color: 0x9b2226 });
            game.remove(fallen);
          }
        }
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
        game.shake(0.25, 0.15);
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
