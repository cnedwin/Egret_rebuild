import { readFileSync } from 'node:fs';
import { beforeEach } from 'node:test';
import { content, installTables } from '../src/data.ts';
import { state } from '../src/state.ts';
import { claimUpgrade,fireShot,newRun,retireProjectile,settleShot } from '../src/rules.ts';

installTables(JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8')));

// Wing can run several suites in one process. Each scenario gets a fresh
// player, while successive runs inside a scenario still share their purse.
const unusedProfile = structuredClone(state);
beforeEach(() => { Object.assign(state, structuredClone(unusedProfile)); });

/** Coins left after buying the two default permits from the welcome purse. */
export function openingBalance() {
  const {defaultHero,defaultArena,openingPurse}=content.rules;
  return openingPurse-content.heroes[defaultHero].price-content.arenas[defaultArena].price;
}

/** Keep the original one-street payout scenarios independent of later waves. */
export function firstStreet(seed=1) {
  newRun(seed);
  state.runLength=1;
}
export function takeFirstSign() {
  if(state.phase==='draft') claimUpgrade(state.draftOffers[0]);
}

export function miss() {
  const shot = fireShot(0)!;
  for (const p of [...shot.projectiles]) retireProjectile(p.id);
  settleShot();
}
