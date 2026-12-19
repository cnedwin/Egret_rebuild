// SPDX-License-Identifier: Apache-2.0
// The bytes a shared 2D page holds for straight sRGB pixels, `egret.alpha8-capped-srgb-pma8/1`: each colour is
// premultiplied by alpha in linear light, encoded back to sRGB and capped by the largest code whose light does not
// exceed alpha, and a transparent pixel is zero. The Hosts upload these bytes for every page made from an image, and
// a build tool that compresses an image for a page starts from the same bytes, so both apply one rule.
import { copyImageData2DPixels } from './ImageData2D.js';
import type { ImageData2D } from './ImageData2D.js';

const decode = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const encode = (value: number): number => (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055);
// Built on first use: an application that never converts a page does not pay for the table.
let table: Uint8Array<ArrayBuffer> | undefined;

function premultipliedTable(): Uint8Array<ArrayBuffer> {
  if (table !== undefined) return table;
  const built = new Uint8Array(256 * 256);
  for (let alpha = 0; alpha < 256; alpha++) {
    let cap = 0;
    while (cap < 255 && decode((cap + 1) / 255) <= alpha / 255) cap++;
    const a = alpha / 255;
    for (let code = 0; code < 256; code++)
      built[(alpha << 8) | code] = Math.min(cap, Math.floor(255 * encode(a * decode(code / 255)) + 0.5));
  }
  return (table = built);
}

// Four separated neighbouring pairs select a loop. Every pixel in the chosen loop still uses its own alpha.
function hasEndpointRuns(source: Uint8Array, start: number, end: number): boolean {
  if (end - start < 32) return false;
  const stride = Math.floor((end - start) / 16) * 4;
  for (let sample = 0; sample < 4; sample++) {
    const offset = start + sample * stride + 3;
    const alpha = source[offset]!;
    if ((alpha !== 0 && alpha !== 255) || source[offset + 4] !== alpha) return false;
  }
  return true;
}

/**
 * The bytes a 2D page holds for an image: RGBA, eight bits a channel, rows from the top, colour premultiplied as
 * `egret.alpha8-capped-srgb-pma8/1` says. With `output`, its first `image.byteLength` bytes are written and it is
 * returned; it must hold at least that many bytes. Without it, a new array of exactly that length is returned.
 */
export function premultiplyImageData2D(image: ImageData2D, output?: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const source = copyImageData2DPixels(image);
  if (output !== undefined && (!(output instanceof Uint8Array) || output.byteLength < source.byteLength))
    throw new RangeError('Page output must hold the whole image');
  const target = output ?? new Uint8Array(source.byteLength);
  const premultiplied = premultipliedTable();
  const sourceWords = new Uint32Array(source.buffer, source.byteOffset, source.length / 4);
  // A word view needs an aligned start; an unaligned caller array is written byte by byte.
  const outputWords =
    target.byteOffset % 4 === 0 ? new Uint32Array(target.buffer, target.byteOffset, sourceWords.length) : undefined;
  const write = (offset: number, alpha: number): void => {
    const row = alpha << 8;
    target[offset] = premultiplied[row | source[offset]!]!;
    target[offset + 1] = premultiplied[row | source[offset + 1]!]!;
    target[offset + 2] = premultiplied[row | source[offset + 2]!]!;
    target[offset + 3] = alpha;
  };
  const blockBytes = 1024 * 4;
  for (let start = 0; start < source.length; start += blockBytes) {
    const end = Math.min(start + blockBytes, source.length);
    if (!hasEndpointRuns(source, start, end)) {
      for (let offset = start; offset < end; offset += 4) write(offset, source[offset + 3]!);
      continue;
    }
    for (let offset = start; offset < end; offset += 4) {
      const alpha = source[offset + 3]!;
      // Transparent black is zero. Whole-word copying preserves byte order on either endianness.
      if (alpha === 0) {
        if (output !== undefined) target[offset] = target[offset + 1] = target[offset + 2] = target[offset + 3] = 0;
      } else if (alpha === 255 && outputWords !== undefined) outputWords[offset / 4] = sourceWords[offset / 4]!;
      else write(offset, alpha);
    }
  }
  return target;
}
