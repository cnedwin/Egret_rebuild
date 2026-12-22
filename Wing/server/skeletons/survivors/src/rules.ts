// The rules, apart from the field that shows them: a run and its waves, what a weapon does at its level, hurting the
// hero and defeating a foe, the pearls it drops, and the market between waves. How a wave is fought from moment to
// moment is in wave.ts. A later system (forms of the hero, treasures, two weapons fused into one, sea states) changes
// these rules here.
import { note, type Owned, state, type Weapon, weaponOf } from './state.ts';

/** Starts a run: full health, the first weapon, the first wave. */
export function startRun(): void {
  state.record.runs += 1;
  state.owned = state.starter ? [{ id: state.starter, level: 1 }] : [];
  state.hp = state.maxHp;
  state.wave = 0;
  state.waveTime = 0;
  state.pearls = 0;
  state.kills = 0;
  state.picked = 0;
  state.bought = 0;
  state.offers = [];
  state.outcome = 'playing';
  note(`第 1 波：${state.waves[0]?.name ?? ''}`);
}

/** A weapon as the hero carries it: each level beyond the first adds two fifths of its damage and fires a tenth sooner. */
export function atLevel(owned: Owned): Weapon | undefined {
  const weapon = weaponOf(owned.id);
  if (!weapon) return undefined;
  const more = owned.level - 1;
  return { ...weapon, damage: weapon.damage * (1 + 0.4 * more), cooldown: weapon.cooldown * 0.9 ** more };
}

/** The hero is hurt; at no health the run is lost. */
export function hurt(amount: number): void {
  if (state.outcome !== 'playing') return;
  state.hp = Math.max(0, state.hp - amount);
  if (state.hp <= 0) {
    state.outcome = 'lost';
    state.record.furthest = Math.max(state.record.furthest, state.wave + 1);
  }
}

/** A foe defeated; returns the pearls it drops: one, or five for a boss. */
export function defeat(boss: boolean): number {
  state.kills += 1;
  return boss ? 5 : 1;
}

export function pickPearls(count: number): void {
  state.pearls += count;
  state.picked += count;
}

/** The time of a wave passes; when it has run its length the wave is survived. Returns whether it ended now. */
export function waveTick(seconds: number): boolean {
  if (state.outcome !== 'playing') return false;
  state.waveTime += seconds;
  if (state.waveTime < state.waveLength) return false;
  state.record.furthest = Math.max(state.record.furthest, state.wave + 1);
  if (state.wave + 1 >= state.waves.length) {
    state.outcome = 'won';
    state.record.wins += 1;
  }
  return true;
}

/** Three weapons the market offers. */
export function restock(random: () => number): void {
  const ids = state.weapons.map(weapon => weapon.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  state.offers = ids.slice(0, 3);
}

/** What the weapon offered at `index` costs: its price, and more for each level it already has. */
export function priceOf(index: number): number {
  const id = state.offers[index];
  const weapon = weaponOf(id ?? '');
  const level = state.owned.find(owned => owned.id === id)?.level ?? 0;
  return weapon ? weapon.price * (level + 1) : Infinity;
}

/** Buys the offer at `index`: a new weapon, or the next level of one carried. */
export function buy(index: number): boolean {
  const id = state.offers[index];
  const price = priceOf(index);
  if (!id || price > state.pearls) return false;
  state.pearls -= price;
  state.bought += 1;
  const owned = state.owned.find(entry => entry.id === id);
  if (owned) owned.level += 1;
  else state.owned.push({ id, level: 1 });
  state.offers = state.offers.filter((_, at) => at !== index);
  note(`${weaponOf(id)?.name ?? id} ${owned ? `升到 ${owned.level} 级` : '到手'}`);
  return true;
}

/** New offers, for a price. */
export function reroll(random: () => number): boolean {
  if (state.pearls < state.rerollPrice) return false;
  state.pearls -= state.rerollPrice;
  restock(random);
  return true;
}

/** On to the next wave. */
export function nextWave(): void {
  state.wave += 1;
  state.waveTime = 0;
  note(`第 ${state.wave + 1} 波：${state.waves[state.wave]?.name ?? ''}`);
}

/** The offer a player would buy now: the cheapest they can pay for, a level of a carried weapon first; -1 for none. */
export function choosePurchase(): number {
  const affordable = state.offers
    .map((id, index) => ({ index, price: priceOf(index), carried: state.owned.some(owned => owned.id === id) }))
    .filter(entry => entry.price <= state.pearls)
    .sort((a, b) => Number(b.carried) - Number(a.carried) || a.price - b.price);
  return affordable[0]?.index ?? -1;
}
