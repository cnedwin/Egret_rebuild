// SPDX-License-Identifier: Apache-2.0
// The seeded generator the shared 2D capture, preparation and golden tests build their random scenes with. A seed
// always gives the same sequence, so a recorded scene or digest stays reproducible.
export function random(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return state >>> 8;
  };
  const below = bound => next() % bound;
  return {
    below,
    pick: values => values[below(values.length)],
    chance: (numerator, denominator) => below(denominator) < numerator
  };
}
