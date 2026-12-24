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
/** Rectangles remembered of an image. Past it two that follow one another are remembered as the one around them. */
const REMEMBERED = 32;
/** The most rectangles sent at once: of more, those are joined that bring the fewest other pixels with them. */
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
/** What sending one rectangle around two costs in pixels, over sending both. */
const waste = (a: ImageRect2D, b: ImageRect2D): number => area(around(a, b)) - area(a) - area(b);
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
  while (merged.length > MOST_RECTS) {
    let first = 0,
      second = 1,
      least = Infinity;
    for (let i = 0; i < merged.length; i++)
      for (let j = i + 1; j < merged.length; j++) {
        const cost = waste(merged[i]!, merged[j]!);
        if (cost < least) [first, second, least] = [i, j, cost];
      }
    merged[first] = around(merged[first]!, merged.splice(second, 1)[0]!);
  }
  return merged;
}

/** The writes of one image. */
export class ImageWrites2D {
  private version = 1;
  /** The oldest first; the version of one is that of the last write in it. */
  private readonly log: { readonly version: number; readonly rect: ImageRect2D }[] = [];

  public add(rect: ImageRect2D): void {
    const { log } = this;
    log.push({ version: ++this.version, rect });
    if (log.length <= REMEMBERED) return;
    let at = 1,
      least = Infinity;
    for (let i = 1; i < log.length; i++) {
      const cost = waste(log[i - 1]!.rect, log[i]!.rect);
      if (cost < least) [at, least] = [i, cost];
    }
    // A host that has seen the older of the two is sent it again: more than it needs, and never less.
    const { version, rect: later } = log[at]!;
    log.splice(at - 1, 2, { version, rect: around(log[at - 1]!.rect, later) });
  }
  public since(version: number): ImageChanges2D {
    return {
      version: this.version,
      rects: version < 1 ? undefined : merge(this.log.filter(entry => entry.version > version).map(({ rect }) => rect))
    };
  }
}
