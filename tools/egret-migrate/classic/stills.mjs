// SPDX-License-Identifier: Apache-2.0
import { versionOf } from './node-version.mjs';
import { createBoardSource } from './pictures.mjs';

const whole = value => Math.abs(value - Math.round(value)) < 1 / 512;
/** How many pictures a text that moves may have, one for each part of a pixel that it can be off. */
const PHASES = 8;
/** The kind of path that a gradient fills. */
const GRADIENT = 2;

/**
 * For a project that asks for the canvas renderer of Egret 5. That renderer draws letters and curves on the pixels of
 * the stage itself, so they are sharp at every scale. Text and shapes at rest are drawn in the same way here, by the
 * same renderer and where the stage has them, and shown as pictures with one texel to a pixel.
 */
export function createStills({ egret, renderer, pages, stage }) {
  const TEXT = new egret.sys.TextNode().type,
    GRAPHICS = new egret.sys.GraphicsNode().type;

  /** What a node may touch, in canvas pixels: letters and thick lines reach past the size their node gives. */
  function reachOf(node, a, b, c, d, x, y) {
    let more = 0,
      right = node.width,
      bottom = node.height;
    if (node.type === TEXT)
      for (let i = 3; i < node.drawData.length; i += 4)
        more = Math.max(more, (node.drawData[i].size ?? node.size) / 2 + 2 * (node.drawData[i].stroke ?? node.stroke));
    else {
      right += node.x;
      bottom += node.y;
      for (const path of node.drawData) more = Math.max(more, 1 + 1.5 * (path.lineWidth || 0));
    }
    const reach = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (let i = 0; i < 4; i++) {
      const px = i & 1 ? right + more : node.x - more,
        py = i & 2 ? bottom + more : node.y - more;
      const X = a * px + c * py + x,
        Y = b * px + d * py + y;
      reach.x0 = Math.min(reach.x0, X);
      reach.x1 = Math.max(reach.x1, X);
      reach.y0 = Math.min(reach.y0, Y);
      reach.y1 = Math.max(reach.y1, Y);
    }
    return reach;
  }

  /** Whether parts of a node lie over each other, so that half of its alpha is not half of its colour. */
  function mixes(node) {
    if (node.type === GRAPHICS) return node.drawData.length > 1;
    if (node.stroke) return true;
    for (let i = 3; i < node.drawData.length; i += 4) if (node.drawData[i].stroke) return true;
    return false;
  }

  function paintOf(node, a, b, c, d, x, y, alpha, ox = 0, oy = 0) {
    return context => {
      context.setTransform(a, b, c, d, x - ox * a - oy * c, y - ox * b - oy * d);
      context.globalAlpha = alpha;
      context.$offsetX = ox;
      context.$offsetY = oy;
      if (node.type === TEXT) renderer.renderText(node, context);
      else renderer.renderGraphics(node, context);
    };
  }

  const place = (made, dx, dy, alpha) => ({
    source: made.source,
    left: made.left + dx,
    top: made.top + dy,
    alpha: made.alpha < 1 ? 1 : alpha
  });

  /** A picture of what the stage shows of a node under a matrix. */
  function paintAtRest(node, a, b, c, d, x, y, alpha, box, ox, oy) {
    const left = Math.max(box.x0, 0),
      top = Math.max(box.y0, 0),
      width = Math.min(box.x1, stage.width) - left,
      height = Math.min(box.y1, stage.height) - top;
    if (!(width > 0 && height > 0)) return undefined;
    return {
      ...{ x, y, left, top, alpha },
      // All of the node is in the picture, which may then be shown elsewhere.
      open: left === box.x0 && top === box.y0 && left + width === box.x1 && top + height === box.y1,
      source: createBoardSource(pages, {
        left,
        top,
        width,
        height,
        paint: paintOf(node, a, b, c, d, x, y, alpha, ox, oy)
      })
    };
  }

  /** A picture of all of a node that moves, painted whole pixels away where it reaches past the edge of the stage. */
  function paintOnTheWay(node, a, b, c, d, x, y, box) {
    const width = box.x1 - box.x0,
      height = box.y1 - box.y0;
    if (width > stage.width || height > stage.height) return undefined;
    const left = Math.min(Math.max(box.x0, 0), stage.width - width),
      top = Math.min(Math.max(box.y0, 0), stage.height - height),
      paint = paintOf(node, a, b, c, d, x + left - box.x0, y + top - box.y0, 1);
    return {
      ...{ x, y, left: box.x0, top: box.y0, alpha: 1, open: true },
      source: createBoardSource(pages, { left, top, width, height, paint })
    };
  }

  /**
   * The picture of a node under a matrix, where its corner goes, and the alpha that is left to give it. Undefined for
   * what the device draws from a picture of the node at its own size. `ox, oy` is how far `x, y` lies from where the
   * matrix starts: the canvas renderer moves the outline of a shape by it and leaves the colours of a gradient behind.
   */
  return function still(node, a, b, c, d, x, y, alpha, ox, oy) {
    if ((node.type !== TEXT && node.type !== GRAPHICS) || node.drawData.length === 0) return undefined;
    const { frame } = pages,
      version = versionOf(node),
      kept = (node.$egret7Still ??= { seen: -1, rest: true, steady: true, made: undefined });
    if (kept.seen !== frame) {
      const steady = kept.a === a && kept.b === b && kept.c === c && kept.d === d;
      kept.steady = steady && kept.version === version;
      kept.rest = (steady && kept.x === x && kept.y === y && kept.alpha === alpha) || kept.seen !== frame - 1;
      if (kept.version !== version)
        kept.gradient = node.type === GRAPHICS && node.drawData.some(path => path.type === GRADIENT);
      Object.assign(kept, { seen: frame, version, a, b, c, d, x, y, alpha });
    }
    if (!kept.gradient) ox = oy = 0;
    const { steady } = kept,
      rest = kept.rest || ox !== 0 || oy !== 0,
      inside = rest && alpha < 1 && mixes(node) ? alpha : 1;
    let { made } = kept;
    if (
      made !== undefined &&
      (made.version !== version ||
        made.a !== a ||
        made.b !== b ||
        made.c !== c ||
        made.d !== d ||
        made.ox !== ox ||
        made.oy !== oy ||
        made.alpha !== inside)
    ) {
      for (const one of made.pictures) one?.source.forget();
      made = kept.made = undefined;
    }
    // Letters take the pixels nearest to a fraction of one, so text that moves has a picture for each fraction.
    const phase = node.type === TEXT ? Math.floor((x - Math.floor(x)) * PHASES) : 0,
      known = made?.pictures[phase];
    if (known !== undefined) {
      const dx = x - known.x,
        dy = y - known.y;
      if (dx === 0 && dy === 0) return place(known, 0, 0, alpha);
      if (!rest && known.open && (node.type === TEXT || (whole(dx) && whole(dy))))
        return place(known, Math.round(dx), Math.round(dy), alpha);
    }
    if (!rest && (node.type !== TEXT || !steady)) return undefined;
    const reach = reachOf(node, a, b, c, d, x, y),
      box = {
        x0: Math.floor(reach.x0) - 1,
        y0: Math.floor(reach.y0) - 1,
        x1: Math.ceil(reach.x1) + 1,
        y1: Math.ceil(reach.y1) + 1
      };
    const fresh = rest
      ? paintAtRest(node, a, b, c, d, x, y, inside, box, ox, oy)
      : paintOnTheWay(node, a, b, c, d, x, y, box);
    if (fresh === undefined) return undefined;
    known?.source.forget();
    made ??= kept.made = { version, a, b, c, d, ox, oy, alpha: inside, pictures: [] };
    made.pictures[phase] = fresh;
    return place(fresh, 0, 0, alpha);
  };
}
