// SPDX-License-Identifier: Apache-2.0
// What a renderer uploads for a texture's source on this device. BC5 and BC6H are stored for desktop graphics cards;
// elsewhere their blocks are decoded, so that a map drawn on a phone is a little softer and never missing.
import { decodeBlockTexture3D, decodeColorBlocks3D } from '../../rendering/world3d/BlockDecode3D.js';
import { World3DError } from '../../rendering/world3d/core3D.js';
import {
  checkSource,
  compressedChainLayout3D,
  halfFloatLevels3D,
  isBlockPixels3D,
  isHalfFloatPixels3D,
  linearOnlyFormat3D
} from '../../rendering/world3d/Texture3D.js';
import type {
  BlockFormat3D,
  BlockPixels3D,
  HalfFloatPixels3D,
  TexturePixels3D,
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
  supported: (format: BlockFormat3D) => boolean,
  streamed = false
): TextureSource3D {
  if (!isBlockPixels3D(source) || supported(source.format)) return source;
  const { format, width, height, levels } = source;
  if (linearOnlyFormat3D(format)) return decodeBlockTexture3D(source, { maxEdge: DECODED_EDGE });
  if (streamed && (format === 'bc1' || format === 'bc3' || format === 'bc7'))
    return { width, height, data: decodeColorBlocks3D(format, width, height, levels[0]!) };
  return source;
}

/** Whether a device samples `format` in `colorSpace`, or in every colour space the format has when it is left out. */
export function samplesFormat3D(
  has: (format: BlockFormat3D, srgb: boolean) => boolean,
  format: BlockFormat3D,
  colorSpace: TextureColorSpace3D | undefined
): boolean {
  if (linearOnlyFormat3D(format)) return colorSpace !== 'srgb' && has(format, false);
  if (colorSpace !== undefined) return has(format, colorSpace === 'srgb');
  return has(format, false) && has(format, true);
}

/** Checks that a cube map holds six square faces stored alike, and gives them back. */
export function requireSameFaces3D<Face extends BlockPixels3D | HalfFloatPixels3D>(
  faces: readonly Face[]
): readonly Face[] {
  const first = faces[0]!,
    levels = (face: Face): number =>
      isBlockPixels3D(face) ? face.levels.length : 1 + ((face as HalfFloatPixels3D).mips?.length ?? 0),
    format = (face: Face): string => (isBlockPixels3D(face) ? face.format : '');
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

// A candidate has no draw binding until the last row and device checks have completed.
export type TextureImage3D = BlockPixels3D | TexturePixels3D | HalfFloatPixels3D;

export interface TextureStage3D {
  /** Allocation dimensions, including any base-level padding required by the device. */
  readonly width: number;
  readonly height: number;
  /** One synchronous batch. A first row can exceed the budget to ensure progress. */
  advance(bytes: number, until: number): number;
  poll(): 'writing' | 'pending' | 'ready' | 'failed';
  finish(commit: boolean): void;
}

export interface TextureRow3D {
  readonly level: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly bytesPerRow: number;
  readonly rows: number;
  readonly data: Uint8Array | Uint16Array;
}

/** Both devices use the same boundaries, including a single block for the last small mips. */
export function textureRows3D(image: TextureImage3D, wholeBlocks: boolean, flip: boolean) {
  checkSource(image);
  const blocks = isBlockPixels3D(image) ? compressedChainLayout3D(image, wholeBlocks) : undefined;
  const levels = isBlockPixels3D(image)
    ? image.levels
    : isHalfFloatPixels3D(image)
      ? halfFloatLevels3D(image)
      : [image.data];
  let row = 0,
    level = 0;
  return {
    width: blocks?.width ?? image.width,
    height: blocks?.height ?? image.height,
    levels: levels.length,
    get done(): boolean {
      return level === levels.length;
    },
    write(bytes: number, until: number, upload: (part: TextureRow3D) => void): number {
      let sent = 0;
      while (level < levels.length) {
        const part = blocks?.levels[level],
          source = levels[level]!,
          width = part?.uploadWidth ?? Math.max(1, image.width >> level),
          height = part?.uploadHeight ?? Math.max(1, image.height >> level),
          total = part?.rows ?? height,
          bytesPerRow = part?.bytesPerRow ?? width * 4 * source.BYTES_PER_ELEMENT,
          top = part ? row * 4 : row,
          fit = Math.floor(Math.min(256 * 1024, bytes - sent) / bytesPerRow);
        if (sent && (!fit || performance.now() >= until)) break;
        if (source.byteLength !== bytesPerRow * total)
          throw new World3DError('WORLD3D_RESOURCE_FAILED', 'texture source changed during upload');
        const rows = Math.min(total - row, Math.max(1, fit));
        const stride = bytesPerRow / source.BYTES_PER_ELEMENT;
        let data = source.subarray(row * stride, (row + rows) * stride);
        if (flip && !part) {
          data = source instanceof Uint16Array ? new Uint16Array(rows * stride) : new Uint8Array(rows * stride);
          for (let i = 0; i < rows; i++) {
            const end = (total - row - i) * stride;
            data.set(source.subarray(end - stride, end), i * stride);
          }
        }
        upload({ level, top, width, height: part ? Math.min(height - top, rows * 4) : rows, bytesPerRow, rows, data });
        sent += rows * bytesPerRow;
        row += rows;
        if (row === total) {
          row = 0;
          level++;
        }
        if (sent >= bytes) break;
      }
      return sent;
    }
  };
}
