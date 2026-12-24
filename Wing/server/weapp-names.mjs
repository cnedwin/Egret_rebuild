// SPDX-License-Identifier: Apache-2.0
// What a game finds in a page by name, and in a WeChat or Douyin mini-game on a phone does not. The simulators of these
// platforms run in a browser and have some of it, so a game that leans on it fails only later, on a phone.
// Bundled into the games that use it, for the names that they use.
import { atob, btoa, TextDecoder, TextEncoder } from './native-codec.mjs';
import { Path2D, takePaths } from './weapp-path.mjs';

/** `ImageData` that is made by a pen of the platform, since `putImageData` takes no other. */
function imageDataOf(document) {
  let pen;
  return function ImageData(first, second, third) {
    const isBytes = typeof first === 'object',
      width = isBytes ? second : first,
      height = isBytes ? (third ?? first.length / 4 / width) : second;
    if (!(width > 0 && height > 0 && Number.isInteger(height) && (!isBytes || first.length === width * height * 4)))
      throw new TypeError('ImageData takes a width and a height, or four bytes for each of its pixels and a width');
    pen ??= document.createElement('canvas').getContext('2d');
    const made = pen.createImageData ? pen.createImageData(width, height) : pen.getImageData(0, 0, width, height);
    if (isBytes) made.data.set(first);
    return made;
  };
}

/** Gives the game what the platform has not. */
export function connectNames(host, names) {
  const given = {
    ...{ Path2D, TextDecoder, TextEncoder, atob, btoa },
    ImageData: imageDataOf(host.document),
    HTMLAudioElement: host.Audio
  };
  for (const name of names) host[name] ??= given[name];
  if (names.includes('Path2D')) host.__WING_TAKE_PATHS__ = takePaths;
}
