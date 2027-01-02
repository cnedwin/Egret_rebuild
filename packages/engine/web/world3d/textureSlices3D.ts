// SPDX-License-Identifier: Apache-2.0
// A candidate has no draw binding until the last row and device checks have completed.
import { World3DError } from '../../rendering/world3d/core3D.js';
import {
  checkSource,
  compressedChainLayout3D,
  halfFloatLevels3D,
  isBlockPixels3D,
  isHalfFloatPixels3D,
  type BlockPixels3D,
  type HalfFloatPixels3D,
  type TexturePixels3D
} from '../../rendering/world3d/Texture3D.js';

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
