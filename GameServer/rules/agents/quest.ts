// SPDX-License-Identifier: Apache-2.0
type Strategy = "greedy" | "reserve";
export const strategy: Strategy = "greedy";
export interface Choice {
  readonly choice: number;
  readonly label: string;
  readonly points: number;
  readonly energy: number;
}

/** A bot uses the same legal options as the player it replaces. */
export function chooseQuestAction(choices: readonly Choice[], energy: number): Choice {
  const value = (move: Choice) => move.points + (strategy === "reserve" && energy < 3 ? Math.min(move.energy, 3) : 0);
  return choices.reduce((best, move) => value(move) > value(best) ? move : best);
}
