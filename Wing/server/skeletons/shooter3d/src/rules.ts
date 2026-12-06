// The rules, apart from the mission that shows them: the clip and reloading, shots and hits, the player hurt, foes
// defeated, holding an objective until it is done, the exit, and the record. A later system (more weapons, grenades,
// loot, crouching) changes these rules here.
import { goal, state } from './state.ts';

/** Starts a mission: full health, a full clip, the first objective. */
export function startMission(): void {
  state.record.runs += 1;
  state.done = 0;
  state.held = 0;
  state.hp = state.maxHp;
  state.ammo = state.clip;
  state.kills = 0;
  state.shots = 0;
  state.hits = 0;
  state.time = 0;
  state.outcome = 'playing';
}

/** Fires a round, when the clip holds one. */
export function fire(): boolean {
  if (state.ammo <= 0 || state.outcome !== 'playing') return false;
  state.ammo -= 1;
  state.shots += 1;
  return true;
}

export function reload(): void {
  state.ammo = state.clip;
}

/** A round hit a foe of `hp`: returns its health after the round's `damage`, counting the hit and a foe defeated. */
export function hit(hp: number, damage: number): number {
  state.hits += 1;
  const left = hp - damage;
  if (left <= 0) state.kills += 1;
  return left;
}

/** The player is hurt; at no health the mission is lost. */
export function hurt(amount: number): void {
  if (state.outcome !== 'playing') return;
  state.hp = Math.max(0, state.hp - amount);
  if (state.hp <= 0) state.outcome = 'lost';
}

/**
 * The player at `x`, `z` for `seconds`: holding the next objective while near it until it is done, and leaving by the
 * exit once every objective is. Returns whether an objective was done now.
 */
export function advance(x: number, z: number, seconds: number, reach: number): boolean {
  if (state.outcome !== 'playing') return false;
  state.time += seconds;
  const at = goal();
  const near = Math.hypot(x - at.x, z - at.z) <= reach;
  if (state.done >= state.objectives.length) {
    if (near) {
      state.outcome = 'won';
      state.record.wins += 1;
      state.record.best = state.record.best ? Math.min(state.record.best, state.time) : state.time;
    }
    return false;
  }
  state.held = near ? state.held + seconds : Math.max(0, state.held - seconds / 2);
  if (state.held < state.holdSeconds) return false;
  state.done += 1;
  state.held = 0;
  return true;
}
