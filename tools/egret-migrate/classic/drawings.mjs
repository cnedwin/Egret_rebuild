// SPDX-License-Identifier: Apache-2.0
import { openTo, PIECE } from './pictures.mjs';
import { cellsOf } from './repeats.mjs';

/** Drawings up to this many pixels become pictures whole; of larger ones, what the stage shows does. */
const WHOLE_DRAWING = 512 * 512;
/** The most pixels of a drawing that is made in one go and then cut into pictures. */
const WHOLE_SHEET = 4096 * 4096;
/** Milliseconds after which a drawing that keeps changing is no longer made whole. */
const SLOW_SHEET = 4;
/** How many plain colours are remembered. */
const COLOURS = 256;

/**
 * What is painted on a 2D canvas, as sources that give pictures of the parts the stage shows. With `onDevice` the browser
 * paints canvases on the graphics card, and shapes are painted there.
 */
export function createDrawings({ pages, createCanvas, onDevice = false }) {
  const colours = new Map(),
    sheets = { device: undefined, memory: undefined };
  let onSheet;

  /** The one pixel that all drawings of a plain colour share. */
  function pixelOf(colour) {
    let picture = colours.get(colour);
    if (picture === undefined) {
      const draw = (context, atX, atY) => {
        context.fillStyle = colour;
        context.fillRect(atX, atY, 1, 1);
      };
      picture = { x: 0, y: 0, left: 0, top: 0, width: 1, height: 1, open: undefined, draw };
      colours.set(colour, picture);
      if (colours.size > COLOURS) colours.delete(colours.keys().next().value);
    }
    return picture;
  }

  /**
   * How the pictures of a drawing are painted. A curve that a canvas cuts off gets slightly other edges, so what is cut
   * into pictures is painted whole first. A graphics card also rounds the edges of a shape by how large the canvas is
   * and where it is on it, so there each shape is painted on a canvas of its own size, as the classic renderer does.
   */
  function painterOf(drawing) {
    const { width, height, paint, slow = false, onSlow, vector = false } = drawing,
      device = onDevice && vector,
      cut = !slow && (width > PIECE || height > PIECE || width * height > WHOLE_DRAWING);
    if (!(device || cut) || width * height > WHOLE_SHEET) return paint;
    const kind = device ? 'device' : 'memory';
    return (context, atX, atY) => {
      sheets[kind] ??= createCanvas(width, height);
      const sheet = sheets[kind];
      if (onSheet !== drawing) {
        const from = performance.now();
        sheet.width = width;
        sheet.height = height;
        const whole = sheet.getContext('2d', { willReadFrequently: !device });
        if (device && whole.isContextLost?.() === true) return paint(context, atX, atY);
        paint(whole, 0, 0);
        if (!device) {
          // The browser draws once a canvas is read.
          whole.getImageData(0, 0, 1, 1);
          if (performance.now() - from > SLOW_SHEET) onSlow?.();
        }
        onSheet = drawing;
      }
      context.drawImage(sheet, atX, atY);
    };
  }

  function inOne(drawing) {
    const { width, height, owner, vector = false } = drawing,
      draw = painterOf(drawing);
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
              owner,
              open: openTo(source, x, y, r, b),
              vector,
              draw
            });
          }
        return pictures;
      }
    };
    return source;
  }

  /** A source of which equal columns and rows are kept once. */
  function inCells(drawing) {
    const { width, height, repeats, colour, vector } = drawing,
      // Only what is on the graphics card is painted whole: these are often as large as the stage.
      draw = vector && onDevice ? painterOf(drawing) : drawing.paint,
      single = repeats.across.length === 1 && repeats.down.length === 1;
    let cells, whole;
    const source = {
      width,
      height,
      forget() {
        if (colour === undefined) for (const { picture } of cells ?? []) pages.forget(picture);
        whole?.forget();
        cells = whole = undefined;
      },
      pieces(u, v, w, h, s0, t0, s1, t1, straight) {
        if (!straight && !single) {
          // Corners between the ends of a slanting edge would move its steps, so a drawing that is turned stays whole.
          whole ??= inOne(drawing);
          return whole.pieces(u, v, w, h, s0, t0, s1, t1);
        }
        whole?.forget();
        whole = undefined;
        cells ??= cellsOf(repeats, PIECE).map(({ left, top, across, down, width: wide, height: tall }) => {
          const open = openTo(source, left, top, left + wide, top + tall),
            picture =
              colour === undefined
                ? { x: 0, y: 0, left, top, width: wide, height: tall, open, vector, draw }
                : pixelOf(colour);
          return { left, top, across, down, picture };
        });
        return cells;
      }
    };
    return source;
  }

  return {
    /**
     * A source of `width` by `height` pixels. `paint(context, atX, atY)` draws it with its corner at `atX, atY`, now or
     * when its pictures were let go. `slow` tells that making it whole took too long before, and `onSlow` that it does.
     * `repeats` tells which columns and rows are the same, and `colour` is the only one of a plain drawing. `owner` is
     * what the classic renderer can draw in its place. `vector` tells a shape from text.
     */
    make: drawing => (drawing.repeats === undefined ? inOne(drawing) : inCells(drawing)),
    /** Lets go of the sheet once the pictures of a frame are on their pages. */
    rest() {
      if (onSheet === undefined) return;
      onSheet = undefined;
      for (const sheet of [sheets.device, sheets.memory]) if (sheet !== undefined) sheet.width = sheet.height = 0;
    }
  };
}
