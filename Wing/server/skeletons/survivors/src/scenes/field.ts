// The field: the hero in a replaceable picture slot, moved by the keys, a finger or the mouse; the wave's foes coming
// from the edges and closing in; the hero's weapons firing by themselves; and the pearls defeated foes drop, drawn in
// as the hero comes near. Later systems (forms of the hero, sea states, treasures, fused weapons) plug in here.
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { steer } from '../autoplay.ts';
import { atLevel, defeat, hurt, pickPearls, restock, waveTick } from '../rules.ts';
import { state } from '../state.ts';
import { H, W } from '../stage.ts';

interface Foe {
  body: Sprite;
  hp: number;
  speed: number;
  boss: boolean;
  /** When each orbiting weapon may strike this foe again, by the field's clock. */
  struck: Record<string, number>;
}

interface Bolt {
  body: Sprite;
  dx: number;
  dy: number;
  damage: number;
  life: number;
}

const BOLT_SPEED = 420;

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function registerField(wing: WingContext): void {
  let hero: Sprite | null = null;
  let foes: Foe[] = [];
  let bolts: Bolt[] = [];
  let pearls: Sprite[] = [];
  let orbits: { body: Sprite; id: string }[] = [];
  let pulses: { body: Sprite; life: number }[] = [];
  let hud: PlayText | null = null;
  let spawned = 0;
  let clock = 0;
  let hurtFor = 0;
  let ready: Record<string, number> = {};

  wing.scenes.register('field', {
    label: '海面',
    icon: '🌊',
    setup(game: PlayGame, w: WingContext) {
      foes = [];
      bolts = [];
      pearls = [];
      orbits = [];
      pulses = [];
      ready = {};
      spawned = 0;
      clock = 0;
      hurtFor = 1;
      game.rect(W / 2, H / 2, W, H, 0x1d3557);
      hero = w.slot2d('hero', {
        x: W / 2,
        y: H / 2,
        width: 44,
        height: 44,
        label: '主角',
        role: 'player',
        tunableKeys: ['speed'],
        fallbackDraw: graphics => graphics.beginFill(0xf1faee).drawCircle(0, 0, 18).endFill()
      });
      for (const owned of state.owned) {
        const weapon = atLevel(owned);
        if (weapon?.kind === 'orbit') orbits.push({ body: game.circle(hero.x, hero.y, 10, weapon.color), id: owned.id });
      }
      hud = game.text('', { x: 16, y: 10, size: 20 });
    },
    update(seconds: number, game: PlayGame, w: WingContext) {
      const wave = state.waves[state.wave];
      if (!hero || !wave) return;
      if (state.outcome !== 'playing') {
        if (w.scenes.current === 'field') void w.scenes.goto('end');
        return;
      }
      clock += seconds;

      // The wave's foes come over the first two thirds of its time, from beyond the edges; a boss comes first.
      const due = Math.min(wave.count, Math.ceil((state.waveTime / (state.waveLength * 0.66)) * wave.count));
      const most = w.tune('maxFoes', 120);
      while (spawned < due && foes.length < most) {
        spawned += 1;
        const boss = wave.boss && spawned === 1;
        const angle = game.random.next() * Math.PI * 2;
        const body = game.circle(
          W / 2 + Math.cos(angle) * W * 0.6,
          H / 2 + Math.sin(angle) * H * 0.7,
          boss ? 26 : 11,
          boss ? 0x9d0208 : 0xe76f51
        );
        foes.push({ body, hp: wave.hp * (boss ? 12 : 1), speed: wave.speed * (boss ? 0.7 : 1), boss, struck: {} });
      }

      // The hero goes by the keys, a finger or the mouse, or by the self-play; the foes close in.
      let move = game.keys.axis();
      if (game.pointer.down) {
        const dx = game.pointer.x - hero.x;
        const dy = game.pointer.y - hero.y;
        const length = Math.hypot(dx, dy);
        if (length > 6) move = { x: dx / length, y: dy / length };
      }
      if (w.autoplay) move = steer(hero, foes.map(foe => foe.body), pearls);
      const speed = w.tune('speed', 180);
      hero.x = Math.max(20, Math.min(W - 20, hero.x + move.x * speed * seconds));
      hero.y = Math.max(44, Math.min(H - 20, hero.y + move.y * speed * seconds));
      for (const foe of foes) {
        const length = distance(hero, foe.body) || 1;
        foe.body.x += ((hero.x - foe.body.x) / length) * foe.speed * seconds;
        foe.body.y += ((hero.y - foe.body.y) / length) * foe.speed * seconds;
      }

      // The weapons fire by themselves: a bolt at the nearest foe in reach, a nova at every foe near.
      for (const owned of state.owned) {
        const weapon = atLevel(owned);
        if (!weapon || weapon.kind === 'orbit') continue;
        ready[owned.id] = (ready[owned.id] ?? 0) - seconds;
        if (ready[owned.id] > 0) continue;
        const near = foes.filter(foe => distance(foe.body, hero as Sprite) <= weapon.range);
        if (!near.length) continue;
        ready[owned.id] = weapon.cooldown;
        if (weapon.kind === 'bolt') {
          const target = near.sort((a, b) => distance(a.body, hero as Sprite) - distance(b.body, hero as Sprite))[0];
          const length = distance(target.body, hero) || 1;
          bolts.push({
            body: game.circle(hero.x, hero.y, 5, weapon.color),
            dx: ((target.body.x - hero.x) / length) * BOLT_SPEED,
            dy: ((target.body.y - hero.y) / length) * BOLT_SPEED,
            damage: weapon.damage,
            life: weapon.range / BOLT_SPEED + 0.2
          });
        } else {
          for (const foe of near) foe.hp -= weapon.damage;
          const pulse = game.circle(hero.x, hero.y, weapon.range, weapon.color);
          pulse.alpha = 0.25;
          pulses.push({ body: pulse, life: 0.2 });
        }
      }
      // An orbit circles the hero and strikes each foe it touches, once in its cooldown.
      orbits.forEach((orbit, index) => {
        const owned = state.owned.find(entry => entry.id === orbit.id);
        const weapon = owned ? atLevel(owned) : undefined;
        if (!weapon || !hero) return;
        const angle = clock * 3 + (index / orbits.length) * Math.PI * 2;
        orbit.body.x = hero.x + Math.cos(angle) * weapon.range;
        orbit.body.y = hero.y + Math.sin(angle) * weapon.range;
        for (const foe of foes) {
          if (distance(foe.body, orbit.body) > (foe.boss ? 34 : 20) || (foe.struck[orbit.id] ?? 0) > clock) continue;
          foe.hp -= weapon.damage;
          foe.struck[orbit.id] = clock + weapon.cooldown;
        }
      });
      for (const bolt of [...bolts]) {
        bolt.body.x += bolt.dx * seconds;
        bolt.body.y += bolt.dy * seconds;
        bolt.life -= seconds;
        const hit = foes.find(foe => distance(foe.body, bolt.body) < (foe.boss ? 30 : 15));
        if (hit) {
          hit.hp -= bolt.damage;
          bolt.life = 0;
        }
        if (bolt.life <= 0) {
          game.remove(bolt.body);
          bolts = bolts.filter(entry => entry !== bolt);
        }
      }
      for (const pulse of [...pulses]) {
        pulse.life -= seconds;
        if (pulse.life <= 0) {
          game.remove(pulse.body);
          pulses = pulses.filter(entry => entry !== pulse);
        }
      }

      // A defeated foe drops its pearls; pearls near the hero are drawn in and taken.
      for (const foe of [...foes]) {
        if (foe.hp > 0) continue;
        const count = defeat(foe.boss);
        for (let i = 0; i < count; i++) {
          pearls.push(game.circle(foe.body.x + (i - count / 2) * 8, foe.body.y, 5, 0xbde0fe));
        }
        game.burst(foe.body.x, foe.body.y, { color: 0xe76f51, count: foe.boss ? 24 : 6 });
        game.remove(foe.body);
        foes = foes.filter(entry => entry !== foe);
        w.emitEvent('hit', foe.boss ? '击退首领' : '击退');
      }
      for (const pearl of [...pearls]) {
        const away = distance(pearl, hero);
        if (away < 90) {
          pearl.x += ((hero.x - pearl.x) / (away || 1)) * 300 * seconds;
          pearl.y += ((hero.y - pearl.y) / (away || 1)) * 300 * seconds;
        }
        if (away < 18) {
          game.remove(pearl);
          pearls = pearls.filter(entry => entry !== pearl);
          pickPearls(1);
          game.sfx.play('coin');
        }
      }

      // A foe touching the hero hurts it, at most twice a second.
      hurtFor -= seconds;
      const touching = foes.find(foe => distance(foe.body, hero as Sprite) < (foe.boss ? 38 : 24));
      if (touching && hurtFor <= 0) {
        hurtFor = 0.5;
        hurt(touching.boss ? 12 : 5);
        game.sfx.play('hurt');
        w.emitEvent('miss', '受伤');
      }
      state.alive = foes.length;
      if (hud) {
        hud.text = `第 ${state.wave + 1}/${state.waves.length} 波 ${wave.name} · 还剩 ${Math.max(0, Math.ceil(state.waveLength - state.waveTime))} 秒 · 生命 ${state.hp}/${state.maxHp} · 珍珠 ${state.pearls} · 击退 ${state.kills}`;
      }
      if (waveTick(seconds) && w.scenes.current === 'field') {
        if (state.outcome === 'playing') {
          restock(() => game.random.next());
          void w.scenes.goto('shop');
        } else void w.scenes.goto('end');
      }
    }
  });
}
