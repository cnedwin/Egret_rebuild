// SPDX-License-Identifier: Apache-2.0
// What a renderer uploads for a texture's source on this device. BC5 and BC6H are stored for desktop graphics cards;
// elsewhere their blocks are decoded, so that a map drawn on a phone is a little softer and never missing.
import { decodeBlockTexture3D, decodeColorBlocks3D } from '../../rendering/world3d/BlockDecode3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import { isCompressedPixels3D, linearOnlyFormat3D } from '../../rendering/world3d/Texture3D.js';
import type {
  CompressedFormat3D,
  CompressedPixels3D,
  HalfFloatPixels3D,
  TextureColorSpace3D,
  TextureSource3D
} from '../../rendering/world3d/Texture3D.js';

/** The largest level decoded while a frame is drawn: larger ones would hold it up for hundreds of milliseconds. */
const DECODED_EDGE = 1024;

/**
 * The source itself, or its decoded pixels when it holds BC5 or BC6H blocks the device cannot sample. `streamed` says
 * that it is the small levels of a streamed texture, which are decoded from BC1, BC3 and BC7 as well.
 */
export function deviceSource3D(
  source: TextureSource3D,
  supported: (format: CompressedFormat3D) => boolean,
  streamed = false
): TextureSource3D {
  if (!isCompressedPixels3D(source) || supported(source.format)) return source;
  const { format, width, height, levels } = source;
  if (linearOnlyFormat3D(format)) return decodeBlockTexture3D(source, { maxEdge: DECODED_EDGE });
  if (streamed && (format === 'bc1' || format === 'bc3' || format === 'bc7'))
    return { width, height, data: decodeColorBlocks3D(format, width, height, levels[0]!) };
  return source;
}

/** Whether a device samples `format` in `colorSpace`, or in every colour space the format has when it is left out. */
export function samplesFormat3D(
  has: (format: CompressedFormat3D, srgb: boolean) => boolean,
  format: CompressedFormat3D,
  colorSpace: TextureColorSpace3D | undefined
): boolean {
  if (linearOnlyFormat3D(format)) return colorSpace !== 'srgb' && has(format, false);
  if (colorSpace !== undefined) return has(format, colorSpace === 'srgb');
  return has(format, false) && has(format, true);
}

/** Checks that a cube map holds six square faces stored alike, and gives them back. */
export function requireSameFaces3D<Face extends CompressedPixels3D | HalfFloatPixels3D>(
  faces: readonly Face[]
): readonly Face[] {
  const first = faces[0]!,
    levels = (face: Face): number =>
      isCompressedPixels3D(face) ? face.levels.length : 1 + ((face as HalfFloatPixels3D).mips?.length ?? 0),
    format = (face: Face): string => (isCompressedPixels3D(face) ? face.format : '');
  if (
    faces.length !== 6 ||
    faces.some(
      face =>
        format(face) !== format(first) ||
        face.width !== first.width ||
        face.height !== first.width ||
        levels(face) !== levels(first)
    )
  )
    throw new World3DError('WORLD3D_INPUT_INVALID', 'cube faces differ in size, format or levels');
  return faces;
}
