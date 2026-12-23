// SPDX-License-Identifier: Apache-2.0
import { openTo, PIECE } from './pictures.mjs';

/** Drawings up to this many pixels become pictures whole; of larger ones, what the stage shows does. */
const WHOLE_DRAWING = 512 * 512;
/** The most pixels of a drawing that is made in one go and then cut into pictures. */
const WHOLE_SHEET = 4096 * 4096;
/** Milliseconds after which a drawing that keeps changing is no longer made whole. */
const SLOW_SHEET = 4;

/** What is painted on a 2D canvas, as sources that give pictures of the parts the stage shows. */
export function createDrawings({ pages, createCanvas }) {
  let sheet, onSheet;

  return {
    /**
     * A source of `width` by `height` pixels. `paint(context, atX, atY)` draws it with its corner at `atX, atY`, now or
     * when its pictures were let go. `slow` tells that making it whole took too long before, and `onSlow` that it does.
     */
    make({ width, height, paint, slow = false, onSlow }) {
      // A curve that a canvas cuts off gets slightly other edges, so what is cut into pictures is drawn whole first.
      const cut =
        !slow && (width > PIECE || height > PIECE || width * height > WHOLE_DRAWING) && width * height <= WHOLE_SHEET;
      const draw = (context, atX, atY) => {
        if (!cut) return paint(context, atX, atY);
        if (onSheet !== source) {
          const from = performance.now();
          sheet ??= createCanvas(width, height);
          sheet.width = width;
          sheet.height = height;
          const whole = sheet.getContext('2d', { willReadFrequently: true });
          paint(whole, 0, 0);
          // The browser draws once a canvas is read.
          whole.getImageData(0, 0, 1, 1);
          if (performance.now() - from > SLOW_SHEET) onSlow?.();
          onSheet = source;
        }
        context.drawImage(sheet, atX, atY);
      };
      let area, pictures;
      const source = {
        width,
        height,
        forget() {
          for (const picture of pictures ?? []) pages.forget(picture);
          area = pictures = undefined;
        },
        pieces(u, v, w, h, s0, t0, s1, t1) {
          let x0 = 0,
            y0 = 0,
            x1 = width,
            y1 = height;
          if (width * height > WHOLE_DRAWING) {
            x0 = Math.max(0, Math.floor(s0) - 1);
            y0 = Math.max(0, Math.floor(t0) - 1);
            x1 = Math.min(width, Math.ceil(s1) + 1);
            y1 = Math.min(height, Math.ceil(t1) + 1);
            if (!(x1 > x0 && y1 > y0)) return [];
          }
          if (area !== undefined) {
            if (area.x0 <= x0 && area.y0 <= y0 && area.x1 >= x1 && area.y1 >= y1) return pictures;
            // The same drawing seen elsewhere, as while a list scrolls: paint further than this frame shows.
            x0 = Math.max(0, x0 - 256);
            y0 = Math.max(0, y0 - 256);
            x1 = Math.min(width, x1 + 256);
            y1 = Math.min(height, y1 + 256);
            source.forget();
          }
          area = { x0, y0, x1, y1 };
          pictures = [];
          for (let y = y0; y < y1; y += PIECE)
            for (let x = x0; x < x1; x += PIECE) {
              const r = Math.min(x + PIECE, x1),
                b = Math.min(y + PIECE, y1);
              pictures.push({
                x: 0,
                y: 0,
                left: x,
                top: y,
                width: r - x,
                height: b - y,
                open: openTo(source, x, y, r, b),
                draw
              });
            }
          return pictures;
        }
      };
      return source;
    },
    /** Lets go of the sheet once the pictures of a frame are on their pages. */
    rest() {
      if (onSheet === undefined) return;
      onSheet = undefined;
      sheet.width = sheet.height = 0;
    }
  };
}
