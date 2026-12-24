// SPDX-License-Identifier: Apache-2.0
// What was written to an image whose pixels change, so that a host sends a device those rectangles and no others.

export interface ImageRect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** The writes a host has not seen, and the version it holds once it has sent them. */
export interface ImageChanges2D {
  readonly version: number;
  /** Rectangles that hold every pixel written since; undefined when the whole image is to be sent. */
  readonly rects: readonly ImageRect2D[] | undefined;
}
/** Writes remembered one by one. A host that is further behind sends the whole image. */
const REMEMBERED = 32;
/** More rectangles than this are sent as the one around them. */
const MOST_RECTS = 8;

const area = ({ width, height }: ImageRect2D): number => width * height;
function around(a: ImageRect2D, b: ImageRect2D): ImageRect2D {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y
  };
}
/** Joins rectangles where one around two holds few pixels that neither does: an upload costs something of its own. */
function merge(rects: readonly ImageRect2D[]): ImageRect2D[] {
  const merged: ImageRect2D[] = [];
  for (let rect of rects) {
    for (let i = 0; i < merged.length; ) {
      const joined = around(rect, merged[i]!);
      if (area(joined) <= 1.25 * (area(rect) + area(merged[i]!))) {
        rect = joined;
        merged.splice(i, 1);
        // The larger one may reach others it did not before.
        i = 0;
      } else i++;
    }
    merged.push(rect);
  }
  return merged.length > MOST_RECTS ? [merged.reduce(around)] : merged;
}

/** The writes of one image. */
export class ImageWrites2D {
  private version = 1;
  private readonly log: { readonly version: number; readonly rect: ImageRect2D }[] = [];

  public add(rect: ImageRect2D): void {
    const { log } = this;
    this.version++;
    log.push({ version: this.version, rect });
    if (log.length > REMEMBERED) log.shift();
  }
  public since(version: number): ImageChanges2D {
    const { log } = this,
      missed = this.version - version;
    return {
      version: this.version,
      rects:
        version < 1 || missed > log.length ? undefined : merge(log.slice(log.length - missed).map(({ rect }) => rect))
    };
  }
}
