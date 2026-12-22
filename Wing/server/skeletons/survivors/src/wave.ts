// A wave as it is fought, from moment to moment: the foes coming from beyond the edges and closing in, the weapons
// firing by themselves, the pearls, and the hero hurt by what touches it. It asks nothing of the engine, so a rule test
// plays whole runs with `startWave` and `stepWave`, once as a fair player (`steer` in autoplay.ts) and once as a lazy
// one, who stands still and does not last half as long.
import { atLevel, defeat, hurt, pickPearls, waveTick } from './rules.ts';
import { H, W } from './stage.ts';
import { type Foe, type Owned, type Spot, state, type Weapon } from './state.ts';

const BOLT_SPEED = 420;

/** What came of a step, for the field to show and sound. */
export interface Happened {
  /** The novas set off round the hero. */
  novas: Weapon[];
  /** The foes defeated, where they stood. */
  defeated: Foe[];
  /** How many pearls were taken. */
  taken: number;
  hurt: boolean;
  /** The wave has run its time, or the hero is down. */
  over: boolean;
}

export function distance(a: Spot, b: Spot): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The place nearest to a spot that the hero may stand on: clear of the edges, and of the line of words at the top. */
export function within({ x, y }: Spot): Spot {
  return { x: Math.max(20, Math.min(W - 20, x)), y: Math.max(44, Math.min(H - 20, y)) };
}

/** Clears the field for the wave: the hero in the middle, safe for a second, with the orbiting weapons it carries. */
export function startWave(): void {
  const hero = { x: W / 2, y: H / 2 };
  const orbits = state.owned.flatMap(owned => {
    const weapon = atLevel(owned);
    return weapon?.kind === 'orbit' ? [{ ...hero, id: weapon.id, color: weapon.color }] : [];
  });
  state.waveTime = 0;
  state.field = { hero, safeFor: 1, foes: [], spawned: 0, ready: {}, bolts: [], orbits, pearls: [] };
}

/**
 * The wave goes on for `seconds`, the hero heading `move`, a direction of length 1 at most. A long frame is taken in
 * short steps, in none of which a bolt flies past a foe.
 */
export function stepWave(seconds: number, move: Spot, random: () => number): Happened {
  const happened: Happened = { novas: [], defeated: [], taken: 0, hurt: false, over: false };
  const steps = Math.max(1, Math.ceil(seconds * 30));
  for (let i = 0; i < steps && !happened.over; i++) advance(seconds / steps, move, random, happened);
  return happened;
}

function advance(seconds: number, move: Spot, random: () => number, happened: Happened): void {
  const { field } = state;
  const { hero } = field;
  comeIn(random);
  const far = state.speed * seconds;
  Object.assign(hero, within({ x: hero.x + move.x * far, y: hero.y + move.y * far }));
  for (const foe of field.foes) go(foe, hero, foe.speed * seconds);
  for (const owned of state.owned) fire(owned, seconds, happened);
  turnOrbits();
  flyBolts(seconds);

  // A defeated foe drops its pearls; pearls near the hero are drawn in and taken.
  for (const foe of field.foes.filter(entry => entry.hp <= 0)) {
    const count = defeat(foe.boss);
    for (let i = 0; i < count; i++) field.pearls.push({ x: foe.x + (i - count / 2) * 8, y: foe.y });
    happened.defeated.push(foe);
  }
  field.foes = field.foes.filter(foe => foe.hp > 0);
  field.pearls = field.pearls.filter(pearl => {
    const away = distance(pearl, hero);
    if (away < 90) go(pearl, hero, 300 * seconds);
    if (away >= 18) return true;
    pickPearls(1);
    happened.taken += 1;
    return false;
  });

  // A foe touching the hero hurts it, at most twice a second.
  field.safeFor -= seconds;
  const touching = field.foes.find(foe => distance(foe, hero) < (foe.boss ? 38 : 24));
  if (touching && field.safeFor <= 0) {
    field.safeFor = 0.5;
    hurt(touching.boss ? 12 : 5);
    happened.hurt = true;
  }
  happened.over = waveTick(seconds) || state.outcome !== 'playing';
}

/** The wave's foes come over the first two thirds of its time, from beyond the edges; a boss comes first. */
function comeIn(random: () => number): void {
  const { field } = state;
  const wave = state.waves[state.wave];
  if (!wave) return;
  const due = Math.min(wave.count, Math.ceil((state.waveTime / (state.waveLength * 0.66)) * wave.count));
  while (field.spawned < due && field.foes.length < state.maxFoes) {
    field.spawned += 1;
    const boss = wave.boss && field.spawned === 1;
    const angle = random() * Math.PI * 2;
    field.foes.push({
      x: W / 2 + Math.cos(angle) * W * 0.6,
      y: H / 2 + Math.sin(angle) * H * 0.7,
      hp: wave.hp * (boss ? 12 : 1),
      speed: wave.speed * (boss ? 0.7 : 1),
      boss,
      struck: {}
    });
  }
}

/** Moves a thing toward another. */
function go(thing: Spot, to: Spot, far: number): void {
  const length = distance(thing, to) || 1;
  thing.x += ((to.x - thing.x) / length) * far;
  thing.y += ((to.y - thing.y) / length) * far;
}

/** A weapon fires by itself once it is ready: a bolt at the nearest foe in reach, a nova at every foe near. */
function fire(owned: Owned, seconds: number, happened: Happened): void {
  const { hero, foes, ready, bolts } = state.field;
  const weapon = atLevel(owned);
  if (!weapon || weapon.kind === 'orbit') return;
  ready[owned.id] = (ready[owned.id] ?? 0) - seconds;
  if (ready[owned.id] > 0) return;
  const near = foes.filter(foe => distance(foe, hero) <= weapon.range);
  if (!near.length) return;
  ready[owned.id] = weapon.cooldown;
  if (weapon.kind === 'nova') {
    for (const foe of near) foe.hp -= weapon.damage;
    happened.novas.push(weapon);
    return;
  }
  const target = near.sort((a, b) => distance(a, hero) - distance(b, hero))[0];
  const length = distance(target, hero) || 1;
  bolts.push({
    ...hero,
    dx: ((target.x - hero.x) / length) * BOLT_SPEED,
    dy: ((target.y - hero.y) / length) * BOLT_SPEED,
    damage: weapon.damage,
    color: weapon.color,
    life: weapon.range / BOLT_SPEED + 0.2
  });
}

/** An orbit circles the hero and strikes each foe it touches, once in its cooldown. */
function turnOrbits(): void {
  const { hero, foes, orbits } = state.field;
  orbits.forEach((orbit, index) => {
    const owned = state.owned.find(entry => entry.id === orbit.id);
    const weapon = owned && atLevel(owned);
    if (!weapon) return;
    const angle = state.waveTime * 3 + (index / orbits.length) * Math.PI * 2;
    orbit.x = hero.x + Math.cos(angle) * weapon.range;
    orbit.y = hero.y + Math.sin(angle) * weapon.range;
    for (const foe of foes) {
      if (distance(foe, orbit) > (foe.boss ? 34 : 20) || (foe.struck[orbit.id] ?? 0) > state.waveTime) continue;
      foe.hp -= weapon.damage;
      foe.struck[orbit.id] = state.waveTime + weapon.cooldown;
    }
  });
}

/** A bolt flies on until it hits a foe, or its time is up. */
function flyBolts(seconds: number): void {
  const { field } = state;
  field.bolts = field.bolts.filter(bolt => {
    bolt.x += bolt.dx * seconds;
    bolt.y += bolt.dy * seconds;
    bolt.life -= seconds;
    const hit = field.foes.find(foe => distance(foe, bolt) < (foe.boss ? 30 : 15));
    if (hit) hit.hp -= bolt.damage;
    return !hit && bolt.life > 0;
  });
}
