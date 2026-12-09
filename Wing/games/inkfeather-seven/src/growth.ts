/** 收集经验羽、升级择艺、武器进化与满阶凝晶。 */
import { passive } from './artStats.ts';
import type { Content, Evolution } from './content.ts';
import { makeEvent, type CombatEvent } from './combat.ts';
import type { Enemy, Run } from './state.ts';

export function xpNeeded(r: Run, c: Content): number {
  if (r.level >= c.rules.maxLevel) return c.rules.overflowXpPerCrystal;
  return c.rules.xpBase + (r.level - 1) * c.rules.xpStep;
}
export function rank(r: Run, id: string): number {
  return r.weapons[id] ?? r.passives[id] ?? 0;
}

/** Both the recipe shelf and the deal use these same three requirements, in display order. */
export function evolutionProgress(r: Run, c: Content, recipe: Evolution) {
  const weaponCap = c.weaponRanks[c.weaponRanks.length - 1].rank;
  return [recipe.main, recipe.support, recipe.passive].map(id => {
    const weapon = c.weapons[id];
    return { id, rank: rank(r, id), required: weapon ? weaponCap : c.passives[id].maxRank,
      locked: !!weapon?.unlock && !r.unlocks.includes(weapon.unlock) };
  });
}
function evolutionReady(r: Run, c: Content, recipe: Evolution): boolean {
  return !r.evolutions[recipe.main] &&
    evolutionProgress(r, c, recipe).every(part => !part.locked && part.rank >= part.required);
}
function readyRecipes(r: Run, c: Content): string[] {
  return Object.values(c.evolutions).filter(recipe => evolutionReady(r, c, recipe)).map(recipe => recipe.id);
}

/** Each kill owns one origin in run.marks. Only loose quills combine in a dense cell. */
export function dropFeather(r: Run, c: Content, e: Enemy): void {
  const value = c.species[e.kind].xp;
  if (r.feathers.length >= c.rules.bundleThreshold) {
    const cell = c.rules.bundleCell;
    const cx = Math.floor(e.x / cell), cz = Math.floor(e.z / cell);
    const bundle = r.feathers.find(f => !f.flying && Math.floor(f.x / cell) === cx && Math.floor(f.z / cell) === cz);
    if (bundle) {
      bundle.value += value;
      return;
    }
  }
  r.feathers.push({ id: e.id, x: e.x, z: e.z, value, flying: false });
}

function eligible(r: Run, c: Content): string[] {
  const slotsFull = Object.keys(r.weapons).length >= c.wingNodes.length;
  const weapons = Object.values(c.weapons).filter(w =>
    (!w.unlock || r.unlocks.includes(w.unlock)) && w.minLevel <= r.level && (!slotsFull || r.weapons[w.id]) &&
    !r.evolutions[w.id] && rank(r, w.id) < c.weaponRanks[c.weaponRanks.length - 1].rank);
  return [...weapons.map(w => w.id),
    ...Object.values(c.passives).filter(p => rank(r, p.id) < p.maxRank).map(p => p.id)];
}
function draw(r: Run, pool: string[]): string {
  r.deckSeed = (Math.imul(r.deckSeed, 1664525) + 1013904223) >>> 0;
  return pool.splice(Math.floor(r.deckSeed / 4294967296 * pool.length), 1)[0];
}
function offerNext(r: Run, c: Content): boolean {
  if (r.offers.length || r.level >= c.rules.maxLevel || r.xp < xpNeeded(r, c))
    return false;
  r.xp -= xpNeeded(r, c);
  r.level++;
  const pool = eligible(r, c);
  const recipes = readyRecipes(r, c);
  if (recipes.length) {
    const reserved = r.evolutionPriority.find(id => recipes.includes(id)) ?? recipes[0];
    r.offers.push(reserved);
    pool.push(...recipes.filter(id => id !== reserved));
  }
  const equipped = pool.filter(id => rank(r, id) > 0);
  if (equipped.length && r.offers.length < c.rules.pickCount) {
    const upgrade = draw(r, equipped);
    r.offers.push(upgrade);
    pool.splice(pool.indexOf(upgrade), 1);
  }
  while (pool.length && r.offers.length < c.rules.pickCount)
    r.offers.push(draw(r, pool));
  return true;
}

/** Confirm one visible card. Banked experience can immediately deal the next hand. */
export function choose(r: Run, c: Content, id: string): boolean {
  if (r.outcome !== 'playing' || !r.offers.includes(id)) return false;
  const before = readyRecipes(r, c);
  if (c.evolutions[id]) {
    if (!before.includes(id)) return false;
    r.evolutions[c.evolutions[id].main] = id;
  } else if (!eligible(r, c).includes(id)) return false;
  else if (c.weapons[id]) r.weapons[id] = rank(r, id) + 1;
  else {
    r.passives[id] = rank(r, id) + 1;
    if (c.passives[id].effect === 'health') {
      const health = c.passives[id].amount;
      r.maxHp += health;
      r.hp = Math.min(r.hp + health, r.maxHp);
    }
  }
  const ready = readyRecipes(r, c);
  r.evolutionPriority = [...ready.filter(id => !before.includes(id)),
    ...r.evolutionPriority.filter(id => ready.includes(id))];
  r.offers = [];
  offerNext(r, c);
  return true;
}

/** A quill locks on at pickupRadius; only physical arrival credits the run. */
export function advanceGrowth(r: Run, c: Content, events: CombatEvent[]): void {
  if (r.outcome !== 'playing' || r.offers.length) return;
  const radius = c.rules.pickupRadius + passive(r,c,'pickup');
  const stride = c.rules.pickupSpeed / c.rules.ticksPerSecond;
  let kept = 0;
  for (const f of r.feathers) {
    const dx = r.x - f.x, dz = r.z - f.z;
    const distance2 = dx * dx + dz * dz;
    if (distance2 <= radius * radius) f.flying = true;
    if (f.flying) {
      const dist = Math.sqrt(distance2);
      if (dist <= stride) {
        r.xpCollected += f.value;
        r.xp += f.value;
        events.push(makeEvent('pickup', r, f.id, f.value));
        continue;
      }
      f.x += dx / dist * stride;
      f.z += dz / dist * stride;
    }
    r.feathers[kept++] = f;
  }
  r.feathers.length = kept;
  offerNext(r, c);
  if (r.level >= c.rules.maxLevel) {
    const cost = c.rules.overflowXpPerCrystal;
    const crystals = Math.floor(r.xp / cost);
    if (crystals > 0) {
      r.xp -= crystals * cost;
      r.overflowCrystals += crystals;
      const art = Object.keys(r.weapons).find(id => c.weapons[id].behavior === 'seven')
        ?? c.characters[r.characterId].weapon;
      const ticks = Math.round(crystals * c.rules.overflowChargeSeconds * c.rules.ticksPerSecond);
      r.artReady[art] = Math.max(r.tick, (r.artReady[art] ?? r.tick) - ticks);
      events.push({...makeEvent('inkCrystal', r, 0, crystals), chargedArt: art});
    }
  }
}
