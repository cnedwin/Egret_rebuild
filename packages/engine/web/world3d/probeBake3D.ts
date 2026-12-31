// SPDX-License-Identifier: Apache-2.0
// Runs a bake of light between frames, so that the game goes on.
import type { BakeTask3D } from '../../rendering/world3d/BakeTask3D.js';
import { requirePositive3D } from '../../rendering/world3d/core3D.js';
import type { Material3D } from '../../rendering/world3d/Material3D.js';
import { srgbToLinear } from '../../rendering/world3d/math3D.js';
import type { Texture3D } from '../../rendering/world3d/Texture3D.js';

/** How a bake shares the time with the game. */
export interface BackgroundBakeOptions3D {
  /** Milliseconds of each frame the bake may take. 1.6 by default, so that with its last small piece it stays under 2; a loading screen can give it more. */
  readonly milliseconds?: number;
  /** Stops the bake when aborted; the promise is then rejected with the signal's reason. */
  readonly signal?: AbortSignal;
  /** Called after each frame's work, with the share done, 0 to 1. */
  readonly onProgress?: (progress: number) => void;
}

/**
 * Runs a bake a little in every frame until it is done, and resolves with what it made. Without frames, as in a
 * hidden tab, it waits.
 */
export function bakeInBackground3D<T>(task: BakeTask3D<T>, options: BackgroundBakeOptions3D = {}): Promise<T> {
  const milliseconds = requirePositive3D(options.milliseconds ?? 1.6, 'bake milliseconds'),
    { signal, onProgress } = options,
    now = (): number => performance.now();
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      task.cancel();
      reject(signal!.reason);
    };
    if (signal?.aborted) return stop();
    let frame = 0;
    const abort = (): void => {
      cancelAnimationFrame(frame);
      stop();
    };
    const work = (): void => {
      try {
        const done = task.step(milliseconds, now);
        onProgress?.(task.progress);
        if (!done) {
          // The callback above may have stopped it.
          if (!signal?.aborted) frame = requestAnimationFrame(work);
          return;
        }
      } catch (error) {
        signal?.removeEventListener('abort', abort);
        reject(error);
        return;
      }
      signal?.removeEventListener('abort', abort);
      resolve(task.result!);
    };
    signal?.addEventListener('abort', abort, { once: true });
    frame = requestAnimationFrame(work);
  });
}

const EDGE = 16;
let paper: CanvasRenderingContext2D | null | undefined;
const seen = new WeakMap<Texture3D, { version: number; mean: readonly number[] | undefined }>();
/** The mean linear colour of a picture the browser decoded, or undefined for one that a page may not read. */
function meanOfPicture(texture: Texture3D): readonly number[] | undefined {
  const known = seen.get(texture);
  if (known && known.version === texture.version) return known.mean;
  let mean: number[] | undefined;
  try {
    if (paper === undefined) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = EDGE;
      paper = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (paper) {
      paper.clearRect(0, 0, EDGE, EDGE);
      paper.drawImage(texture.source as CanvasImageSource, 0, 0, EDGE, EDGE);
      const { data } = paper.getImageData(0, 0, EDGE, EDGE),
        sum = [0, 0, 0];
      let weight = 0;
      for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3]!;
        weight += alpha;
        for (let c = 0; c < 3; c++) {
          const value = data[i + c]! / 255;
          sum[c]! += alpha * (texture.colorSpace === 'srgb' ? srgbToLinear(value) : value);
        }
      }
      if (weight > 0) mean = sum.map(value => value / weight);
    }
  } catch {
    // Not a picture a canvas can draw, or one from another site: the bake then goes by the material's colour alone.
  }
  seen.set(texture, { version: texture.version, mean });
  return mean;
}
/**
 * The colour a material sends light back in, when its map is a picture the browser decoded. A bake cannot see into
 * those by itself and takes them for white; pass this as its `albedo` option.
 */
export function pictureAlbedo3D(material: Material3D): readonly number[] | undefined {
  const { map, color } = material;
  if (!map || map.isDisposed || 'data' in (map.source as object) || 'levels' in (map.source as object))
    return undefined;
  return meanOfPicture(map)?.map((value, c) => value * color[c]!);
}
