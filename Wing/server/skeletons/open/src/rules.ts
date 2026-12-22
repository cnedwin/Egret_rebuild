// The rules: what the player's action does, how time passes, and how a run is won or lost. They read and change the
// state alone and draw nothing, so that a test runs them without a stage.
// STAND-IN: one action to repeat until it reaches the goal, against the time. Write the game's own rules in its place.
import { state } from './state.ts';

/** One action of the player: the run comes a step closer, and the last step wins it. Says whether it counted. */
export function act(): boolean {
  if (state.outcome !== 'playing') return false;
  state.amount += 1;
  if (state.amount >= state.goal) finish('won');
  return true;
}

/** Time passes, and the run is lost when none is left. */
export function tick(seconds: number): void {
  if (state.outcome !== 'playing') return;
  state.timeLeft = Math.max(0, state.timeLeft - seconds);
  if (state.timeLeft === 0) finish('lost');
}

/** Ends the run and counts it in the record. */
function finish(outcome: 'won' | 'lost'): void {
  state.outcome = outcome;
  state.record.runs += 1;
  if (outcome === 'won') state.record.wins += 1;
}
