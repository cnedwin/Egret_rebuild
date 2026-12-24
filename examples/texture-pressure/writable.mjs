// SPDX-License-Identifier: Apache-2.0
// The one place that knows how an engine changes a part of a picture. It is given the game and the picture, and gives
// `{ lease, write(x, y, width, height, pixels) }`, or undefined when the engine has no such texture: then the page
// makes the whole picture anew for every change, and the report says so.
export async function writableOf(game, width, height, pixels) {
  if (typeof game.createWritableTexture !== 'function') return undefined;
  const lease = await game.createWritableTexture(width, height);
  lease.value.write({ x: 0, y: 0, width, height }, pixels);
  return {
    lease,
    write: (x, y, wide, tall, part) => lease.value.write({ x, y, width: wide, height: tall }, part)
  };
}
