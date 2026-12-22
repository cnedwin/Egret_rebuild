// The arena: the hero, the foes of the wave chasing them, a strike with Space and a dash with Shift. The core
// milestone makes the hero, the foes and the place the game's own: their models, moves and attacks.
import type { Play3DGame, PlayText, PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { steer } from '../autoplay.ts';
import { foeModel, heroModel } from '../models.ts';
import { clearWave, strike, wound } from '../rules.ts';
import { state } from '../state.ts';
import { W } from '../stage.ts';

interface Foe {
  body: PlayThing3D;
  hp: number;
}

export function registerArena(wing: WingContext<Play3DGame>): void {
  let hero: PlayThing3D | null = null;
  let foes: Foe[] = [];
  let hud: PlayText | null = null;
  let cooldown = 0;
  let hurtFor = 0;

  wing.scenes.register('arena', {
    label: '战场',
    icon: '⚔️',
    setup(game: Play3DGame, w: WingContext<Play3DGame>) {
      const wave = state.waves[state.wave];
      if (!wave) {
        void w.scenes.goto('end');
        return;
      }
      game.look('dusk');
      game.ground(30, 0x5c6b73);
      // The hero's model stands in until the slot holds one; it stands on y = 0 and faces +z, as the turn below takes it.
      hero = w.slot3d('hero', { label: '主角', width: 0.8, height: 1.4, depth: 0.8, fallback: () => heroModel.add(game) });
      w.tag(hero, { id: 'hero', label: '主角', role: 'player', tunableKeys: ['speed'] });
      game.follow(hero, { y: 9, z: 11 });
      foes = [];
      for (let index = 0; index < wave.count; index++) {
        const angle = (index / wave.count) * Math.PI * 2;
        const body = foeModel(wave.hp > 6).add(game, { x: Math.cos(angle) * 10, z: Math.sin(angle) * 10 });
        foes.push({ body, hp: wave.hp });
      }
      hud = game.text('', { x: 16, y: 12, size: 20, retainLastText: true });
      game.text(wave.name, { x: W - 16, y: 12, size: 20, align: 'right' });
      cooldown = 0;
      hurtFor = 1;
    },
    update(seconds: number, game: Play3DGame, w: WingContext<Play3DGame>) {
      if (!hero) return;
      const wave = state.waves[state.wave];
      // While Wing checks the game, it plays itself: toward the nearest foe, striking when in reach.
      const auto = w.autoplay ? steer(hero, foes.map(foe => foe.body)) : null;
      const move = auto || game.keys.axis();
      const dash = game.keys.pressed('shift') ? 4 : 1;
      const speed = w.tune('speed', 6) * dash;
      hero.x = Math.max(-14, Math.min(14, hero.x + move.x * speed * seconds));
      hero.z = Math.max(-14, Math.min(14, hero.z + move.y * speed * seconds));
      if (move.x || move.y) hero.rotationY = (Math.atan2(move.x, move.y) * 180) / Math.PI;

      cooldown -= seconds;
      if ((game.keys.pressed('space') || auto?.strike) && cooldown <= 0) {
        cooldown = 0.35;
        game.sfx.play('hit');
        for (const foe of [...foes]) {
          if (!game.near(hero, foe.body, 2.2)) continue;
          game.burst(foe.body.x, foe.body.y + 0.5, foe.body.z, { color: 0xc77dff });
          if (strike(foe)) {
            game.remove(foe.body);
            foes = foes.filter(entry => entry !== foe);
            w.emitEvent('hit', '击倒');
          }
        }
      }
      for (const foe of foes) {
        const dx = hero.x - foe.body.x;
        const dz = hero.z - foe.body.z;
        const length = Math.hypot(dx, dz) || 1;
        foe.body.x += (dx / length) * (wave?.speed || 2) * seconds;
        foe.body.z += (dz / length) * (wave?.speed || 2) * seconds;
      }
      hurtFor -= seconds;
      if (hurtFor <= 0 && foes.some(foe => game.near(hero as PlayThing3D, foe.body, 1.2))) {
        hurtFor = 1;
        game.shake(0.3, 0.2);
        game.sfx.play('hurt');
        w.emitEvent('miss', '受伤');
        if (wound()) void w.scenes.goto('end');
      }
      if (!foes.length && state.outcome === 'playing' && w.scenes.current === 'arena') {
        const outcome = clearWave();
        w.emitEvent('milestone', '清空一波');
        void w.scenes.goto(outcome === 'won' ? 'end' : 'arena');
      }
      if (hud) hud.text = `第 ${state.wave + 1}/${state.waves.length} 波 · 体力 ${state.hp}/${state.maxHp} · 分 ${state.score}`;
    }
  });
}
