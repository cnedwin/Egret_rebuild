// The field on the stage: the hero in a replaceable picture slot, the foes, the bolts, the orbiting weapons and the
// pearls, each shown where the state has it. It reads where the hero heads, from the keys, a finger or the mouse, has
// the wave (src/wave.ts) play the moment, and shows and sounds what came of it. Later systems (forms of the hero, sea
// states, treasures, fused weapons) go into the rules or the wave, and are drawn here.
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { steer } from '../autoplay.ts';
import { restock, startRun } from '../rules.ts';
import { type Spot, state } from '../state.ts';
import { H, W } from '../stage.ts';
import { startWave, stepWave } from '../wave.ts';

export function registerField(wing: WingContext): void {
  /** What shows each thing on the field: made as it comes, removed as it goes. */
  let sprites = new Map<Spot, Sprite>();
  let hud: PlayText | null = null;

  wing.scenes.register('field', {
    label: '海面',
    icon: '🌊',
    setup(game: PlayGame, w: WingContext) {
      // The creator may open this screen from Wing's list with no run going: one starts.
      if (state.outcome !== 'playing' || state.hp <= 0) startRun();
      startWave();
      game.rect(W / 2, H / 2, W, H, 0x1d3557);
      const { hero } = state.field;
      const picture = w.slot2d('hero', {
        x: hero.x,
        y: hero.y,
        width: 44,
        height: 44,
        label: '主角',
        role: 'player',
        tunableKeys: ['speed'],
        fallbackDraw: graphics => graphics.beginFill(0xf1faee).drawCircle(0, 0, 18).endFill()
      });
      sprites = new Map([[hero, picture]]);
      hud = game.text('', { x: 16, y: 10, size: 20, retainLastText: true });
    },
    update(seconds: number, game: PlayGame, w: WingContext) {
      const wave = state.waves[state.wave];
      if (!wave) return;
      const { field } = state;
      const { hero } = field;
      state.speed = w.tune('speed', state.speed);
      state.maxFoes = w.tune('maxFoes', state.maxFoes);
      let move = game.keys.axis();
      if (game.pointer.down) {
        const dx = game.pointer.x - hero.x;
        const dy = game.pointer.y - hero.y;
        const length = Math.hypot(dx, dy);
        if (length > 6) move = { x: dx / length, y: dy / length };
      }
      // While Wing checks the game, it plays itself.
      if (w.autoplay) move = steer(field);

      const { novas, defeated, taken, hurt, over } = stepWave(seconds, move, () => game.random.next());
      for (const { range, color } of novas) {
        const pulse = game.circle(hero.x, hero.y, range, color);
        pulse.alpha = 0.25;
        game.after(0.2, () => game.remove(pulse));
      }
      for (const foe of defeated) {
        game.burst(foe.x, foe.y, { color: 0xe76f51, count: foe.boss ? 24 : 6 });
        w.emitEvent('hit', foe.boss ? '击退首领' : '击退');
      }
      for (let i = 0; i < taken; i++) game.sfx.play('coin');
      if (hurt) {
        game.sfx.play('hurt');
        w.emitEvent('miss', '受伤');
      }

      // What has come gets a sprite, every sprite goes where its thing is, and those of things gone are removed.
      const add = (thing: Spot, radius: number, color: number) => {
        if (!sprites.has(thing)) sprites.set(thing, game.circle(thing.x, thing.y, radius, color));
      };
      for (const orbit of field.orbits) add(orbit, 10, orbit.color);
      for (const foe of field.foes) add(foe, foe.boss ? 26 : 11, foe.boss ? 0x9d0208 : 0xe76f51);
      for (const bolt of field.bolts) add(bolt, 5, bolt.color);
      for (const pearl of field.pearls) add(pearl, 5, 0xbde0fe);
      const here = new Set<Spot>([hero, ...field.orbits, ...field.foes, ...field.bolts, ...field.pearls]);
      for (const [thing, sprite] of sprites) {
        if (here.has(thing)) {
          sprite.x = thing.x;
          sprite.y = thing.y;
        } else {
          game.remove(sprite);
          sprites.delete(thing);
        }
      }
      if (hud) {
        hud.text = `第 ${state.wave + 1}/${state.waves.length} 波 ${wave.name} · 还剩 ${Math.max(0, Math.ceil(state.waveLength - state.waveTime))} 秒 · 生命 ${state.hp}/${state.maxHp} · 珍珠 ${state.pearls} · 击退 ${state.kills}`;
      }

      // Last, as a change of screen ends the sprites of this one.
      if (!over) return;
      if (state.outcome === 'playing') {
        restock(() => game.random.next());
        void w.scenes.goto('shop');
      } else void w.scenes.goto('end');
    }
  });
}
