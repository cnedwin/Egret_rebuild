// SPDX-License-Identifier: Apache-2.0

/** The last unlit cell is always playable, even after another single light. */
export function fireflyCounts(remaining: number, maxStep: number, noRepeat: boolean, last: number | null): number[] {
  const choices: number[] = [];
  for (let count = 1; count <= Math.min(remaining, maxStep); count++) {
    if (!noRepeat || count !== last || remaining === 1) choices.push(count);
  }
  return choices;
}
