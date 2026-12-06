import { data, pairedItem, maxWeaponLevel, weaponLevel, type Upgrade } from './data.ts';
import { random } from './random.ts';
import { pendingDraftSave, state, type Run } from './state.ts';
import { blocksDraft, checkRecipes } from './evolutions.ts';

function canEquip(run: Run, card: Upgrade): boolean {
  if (card.kind === 'weapon') {
    const rank = run.owned[card.id] ?? 0;
    return (rank > 0 || Object.keys(run.owned).length < data.rules.weaponSlots)
      && Boolean(weaponLevel(card.id, rank + 1));
  }
  if (card.kind === 'passive') {
    const rank = run.passives[card.id] ?? 0;
    const part = data.passives.find(p => p.id === card.id);
    return !!part && rank < part.maxRank
      && (rank > 0 || Object.keys(run.passives).length < data.rules.passiveSlots);
  }
  return false;
}

/** Deal unique choices, reserving the recipe seat before unrestricted draws can take it. */
export function draft(run: Run): void {
  const pool = data.upgrades.filter(row => canEquip(run, row));
  const pairs = new Set(data.weapons.filter(w => run.owned[w.id]).map(w => pairedItem(w.id)));
  function draw(candidates: Upgrade[]) {
    if (!candidates.length) return undefined;
    const row = candidates[Math.floor(random(run) * candidates.length)];
    pool.splice(pool.indexOf(row), 1);
    return row.id;
  }
  const carried = draw(pool.filter(c => c.kind === 'weapon' && run.owned[c.id]));
  const paired = draw(pool.filter(c => c.kind === 'passive' && !run.passives[c.id] && pairs.has(c.id)));
  const supplies = data.upgrades.filter(c => c.kind !== 'weapon' && c.kind !== 'passive');
  if(supplies.length>3){
    const start=Math.floor(random(run)*supplies.length);
    supplies.push(...supplies.splice(0,start));
  }
  const slots = [carried, paired, undefined];
  run.cards = slots.map(slot => slot ?? draw(pool) ?? supplies.shift()!.id);
  run.phase = 'draft';
}

export function draftBatchSize(run: Run): number {
  if (run.phase !== 'draft' || run.pendingDrafts <= 1 || run.cards.length !== 3) return 1;
  const supplies = run.cards.every(id => data.upgrades.some(card => card.id === id &&
    (card.kind === 'coins' || card.kind === 'heal' || card.kind === 'regen')));
  // Archived supply hands can precede equipment introduced by later versions.
  return supplies && !data.upgrades.some(card => canEquip(run, card)) ? run.pendingDrafts : 1;
}

export function chooseCard(index: number): boolean {
  const run = state.run;
  if (!run || pendingDraftSave(run) || run.phase !== 'draft' || run.pendingDrafts < 1 || !Number.isInteger(index)) return false;
  const card = data.upgrades.find(row => row.id === run.cards[index]);
  if (!card) return false;
  const count = draftBatchSize(run);
  if (card.kind === 'weapon' || card.kind === 'passive') {
    if (!canEquip(run, card)) return false;
    const equipment = card.kind === 'weapon' ? run.owned : run.passives;
    equipment[card.id] = (equipment[card.id] ?? 0) + 1;
    if (card.kind === 'weapon') run.cooldowns[card.id] ??= 0;
    if ((card.kind==='weapon' && equipment[card.id]===maxWeaponLevel(card.id)) || (card.kind==='passive' && equipment[card.id]===1))
      checkRecipes(run);
  } else if (card.kind === 'heal') {
    run.hp = Math.min(run.maxHp, run.hp + card.amount! * count);
  } else if (card.kind === 'coins') {
    const coins = card.amount! * count;
    run.coins += coins;
    run.cardCoins += coins;
  } else if (card.kind === 'regen') {
    const seconds=card.seconds! * count;
    const previous=run.oilRate??data.upgrades.find(row=>row.kind==='regen')!.amount!;
    run.oilRate=(previous*run.oilLeft+card.amount!*seconds)/(run.oilLeft+seconds);
    run.oilLeft+=seconds;
  }
  run.pendingDrafts -= count;
  run.cards = [];
  if (run.pendingDrafts > 0 && !blocksDraft(run)) draft(run);
  else run.phase = 'field';
  return true;
}
