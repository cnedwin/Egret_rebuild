// The fight: a stand-in in turns, attack or rest. The core milestone may replace it with the real fight; it keeps
// reading `state.fight` and ends through the rules.
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { round } from '../rules.ts';
import { foe, state } from '../state.ts';
import { H, W } from '../stage.ts';

export function registerBattle(wing: WingContext): void {
  wing.scenes.register('battle', {
    label: '战斗',
    icon: '⚔️',
    setup(game: PlayGame, w: WingContext) {
      const fight = state.fight;
      const met = fight ? foe(fight.foe) : undefined;
      if (!fight || !met) {
        void w.scenes.goto('world');
        return;
      }
      game.rect(W / 2, H / 2, W, H, 0x1b1b2f);
      const body = game.circle(W * 0.68, H * 0.42, 60, met.color);
      game.text(met.name, { x: W * 0.68, y: H * 0.42 - 100, size: 26, align: 'center', bold: true });
      const foeBar = game.bar({ x: W * 0.68 - 100, y: H * 0.42 + 76, width: 200, value: fight.hp, max: met.hp, color: 0xe63946 });
      const heroBar = game.bar({ x: 60, y: H - 130, width: 240, value: state.hero.hp, max: state.hero.maxHp, color: 0x2a9d8f });
      const status = game.text('', { x: 60, y: H - 160, size: 18, retainLastText: true });
      const show = () => {
        foeBar.value = Math.max(0, state.fight?.hp ?? 0);
        heroBar.value = state.hero.hp;
        status.text = `体力 ${state.hero.hp}/${state.hero.maxHp}`;
      };
      show();
      const act = (resting: boolean) => {
        const result = round(game, resting);
        game.sfx.play(resting ? 'powerup' : 'hit');
        if (!resting) game.shake(4, 0.12);
        show();
        if (result === 'won') {
          game.burst(body.x, body.y, { color: met.color });
          game.after(0.6, () => void w.scenes.goto(state.outcome === 'won' ? 'end' : 'world'));
        } else if (result === 'lost') {
          game.after(0.6, () => void w.scenes.goto('end'));
        }
      };
      game.button('攻击', { x: W * 0.55, y: H - 60, width: 150, height: 50, color: 0xb8342e }, () => act(false));
      game.button('休整', { x: W * 0.75, y: H - 60, width: 150, height: 50, color: 0x457b9d }, () => act(true));
    }
  });
}
