// SPDX-License-Identifier: Apache-2.0
// The one place that knows how an engine changes a part of a picture. It is given the game and the picture, and gives
// `{ lease, write(x, y, width, height, pixels) }`, or undefined when the engine has no such texture: then the page
// makes the whole picture anew for every change, and the report says so.
import * as engine from '@egret/engine';

export async function writableOf(game, width, height, pixels) {
  const make = game.writableTexture ?? engine.createWritableTexture;
  if (typeof make !== 'function') return undefined;
  const made = await make.call(game, width, height, pixels);
  return {
    lease: made.lease ?? made,
    write: (x, y, wide, tall, part) => made.write({ x, y, width: wide, height: tall }, part)
  };
}
