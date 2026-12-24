// SPDX-License-Identifier: Apache-2.0
// Lets a game that Egret Wing exported play itself for 45 seconds, for games.mjs, with a picture every three seconds.
// The same seed and clock make the same moves, so a round is the same round on both engines.
export const query = 'autoplay=1&lang=zh';

export default async player => {
  for (let second = 0; second < 45; second += 3) {
    await player.step(180);
    await player.shot(`after ${second + 3} seconds`);
  }
};
/** More of the same, for the memory. */
export const soak = (player, frames) => player.step(frames);
