// SPDX-License-Identifier: Apache-2.0
import { versionOf } from './node-version.mjs';
import { openTo, PIECE } from './pictures.mjs';

/** Text and shapes up to this many pixels become pictures whole; of larger ones, what the stage shows does. */
const WHOLE_DRAWING = 512 * 512;
/** The most pixels of a drawing that is made in one go and then cut into pictures. */
const WHOLE_SHEET = 4096 * 4096;
/** Milliseconds after which a drawing that keeps changing is no longer made whole. */
const SLOW_SHEET = 4;

/**
 * Text and vector shapes as sources, painted by the classic canvas renderer at the scale and with the cut the classic
 * WebGL renderer gives them, and kept until the node changes.
 */
export function createNodeSources({ egret, pages, createCanvas, maxEdge = 16384 }) {
  const DisplayList = egret.sys.DisplayList;
  let painter, sheet, onSheet;

  function drawing(node, width, height, scaleX, scaleY, render) {
    const shiftX = node.x * scaleX,
      shiftY = node.y * scaleY;
    const paint = (context, atX, atY) => {
      context.setTransform(scaleX, 0, 0, scaleY, atX - shiftX, atY - shiftY);
      context.$offsetX = context.$offsetY = 0;
      painter ??= new egret.CanvasRenderer();
      render(painter, node, context);
    };
    // A curve that a canvas cuts off gets slightly other edges, so what is cut into pictures is drawn whole first.
    const cut =
      (width > PIECE || height > PIECE || width * height > WHOLE_DRAWING) &&
      width * height <= WHOLE_SHEET &&
      !node.$egret7Kept?.slow;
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
        if (performance.now() - from > SLOW_SHEET && node.$egret7Kept) node.$egret7Kept.slow = true;
        onSheet = source;
      }
      context.drawImage(sheet, atX, atY);
    };
    let area, pictures;
    const source = {
      width,
      height,
      x: node.x,
      y: node.y,
      kx: 1 / scaleX,
      ky: 1 / scaleY,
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
  }

  /** The source of a node as it is now, made by `make` when the node or the scale of the stage changed. */
  function kept(node, scaleX, scaleY, make) {
    const version = versionOf(node),
      last = node.$egret7Kept;
    if (last !== undefined && last.version === version && last.scaleX === scaleX && last.scaleY === scaleY)
      return last.source;
    last?.source.forget();
    const source = make();
    node.$egret7Kept = { version, scaleX, scaleY, source, slow: last?.slow === true };
    return source;
  }

  return {
    /** Lets go of the sheet once the pictures of a frame are on their pages. */
    rest() {
      if (onSheet === undefined) return;
      onSheet = undefined;
      sheet.width = sheet.height = 0;
    },
    text(node) {
      const width = node.width - node.x,
        height = node.height - node.y;
      if (!(width > 0 && height > 0) || node.drawData.length === 0) return undefined;
      let scaleX = DisplayList.$canvasScaleX,
        scaleY = DisplayList.$canvasScaleY;
      if (width * scaleX > maxEdge) scaleX *= maxEdge / (width * scaleX);
      if (height * scaleY > maxEdge) scaleY *= maxEdge / (height * scaleY);
      return kept(node, scaleX, scaleY, () => {
        // A canvas cuts its size to whole pixels.
        const wide = Math.max(1, Math.trunc(width * scaleX)),
          tall = Math.max(1, Math.trunc(height * scaleY));
        return drawing(node, wide, tall, scaleX, scaleY, (by, of, context) => by.renderText(of, context));
      });
    },
    graphics(node) {
      const { width, height } = node;
      if (!(width > 0 && height > 0) || node.drawData.length === 0) return undefined;
      let scaleX = DisplayList.$canvasScaleX,
        scaleY = DisplayList.$canvasScaleY;
      if (width * scaleX < 1 || height * scaleY < 1) scaleX = scaleY = 1;
      return kept(node, scaleX, scaleY, () => {
        // The shape is stretched to whole pixels, and drawn back to its own size.
        const wide = Math.ceil(width * scaleX),
          tall = Math.ceil(height * scaleY);
        const kx = scaleX * (wide / (width * scaleX)),
          ky = scaleY * (tall / (height * scaleY));
        return drawing(node, wide, tall, kx, ky, (by, of, context) => by.renderGraphics(of, context));
      });
    }
  };
}
