// SPDX-License-Identifier: Apache-2.0
import { versionOf } from './node-version.mjs';
import { createBoardSource } from './pictures.mjs';

const whole = value => Math.abs(value - Math.round(value)) < 1 / 512;
/**
 * What moves is painted anew where it is, as the canvas renderer does, up to this many pixels in a frame. Past that,
 * pictures painted before are moved.
 */
const MOST_PAINTED = 1536 * 1024;
/** How many pictures a text that is moved may have, one for each part of a pixel that it can be off. */
const PHASES = 8;
/** The kind of path that a gradient fills. */
const GRADIENT = 2;

/** What is drawn of a node that lies past the edge of the stage. */
const NOTHING = Object.freeze({ source: undefined });

/**
 * For a project that asks for the canvas renderer of Egret 5. That renderer draws letters and curves on the pixels of
 * the stage itself, so they are sharp at every scale. Text and shapes are drawn in the same way here, by the same
 * renderer and where the stage has them, and shown as pictures with one texel to a pixel.
 */
export function createStills({ egret, renderer, pages, stage }) {
  const TEXT = new egret.sys.TextNode().type,
    GRAPHICS = new egret.sys.GraphicsNode().type;
  let painted = 0,
    paintedIn = -1;

  /** Whether that many more pixels may be painted anew in this frame. */
  function affords(room) {
    if (paintedIn !== pages.frame) {
      paintedIn = pages.frame;
      painted = 0;
    }
    if (painted + room > MOST_PAINTED) return false;
    painted += room;
    return true;
  }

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

  /**
   * Whether parts of a node lie over each other, so that half of its alpha is not half of its colour, and what it adds to
   * the stage is more than what shows of it alone.
   */
  function mixes(node) {
    if (node.type === GRAPHICS) return node.drawData.length > 1;
    if (node.stroke) return true;
    for (let i = 3; i < node.drawData.length; i += 4) if (node.drawData[i].stroke) return true;
    return false;
  }

  function paintOf(node, a, b, c, d, x, y, alpha, adds, ox = 0, oy = 0) {
    return (context, dx, dy) => {
      context.setTransform(a, b, c, d, x - ox * a - oy * c + dx, y - ox * b - oy * d + dy);
      context.globalAlpha = alpha;
      if (adds) context.globalCompositeOperation = 'lighter';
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

  /** The part of a box that the stage shows. */
  function shownOf(box) {
    const left = Math.max(box.x0, 0),
      top = Math.max(box.y0, 0);
    return {
      left,
      top,
      width: Math.min(box.x1, stage.width) - left,
      height: Math.min(box.y1, stage.height) - top
    };
  }

  /** A picture of what the stage shows of a node under a matrix. */
  function paintInPlace(node, a, b, c, d, x, y, alpha, adds, box, ox, oy, passing) {
    const shown = shownOf(box),
      { left, top, width, height } = shown;
    if (!(width > 0 && height > 0)) return undefined;
    return {
      ...{ x, y, left, top, alpha },
      // All of the node is in the picture, which may then be shown elsewhere.
      open: left === box.x0 && top === box.y0 && left + width === box.x1 && top + height === box.y1,
      source: createBoardSource(pages, {
        ...shown,
        paint: paintOf(node, a, b, c, d, x, y, alpha, adds, ox, oy),
        anywhere: true,
        passing
      })
    };
  }

  /** A picture of all of a node that moves, painted whole pixels away where it reaches past the edge of the stage. */
  function paintOnTheWay(node, a, b, c, d, x, y, adds, box) {
    const width = box.x1 - box.x0,
      height = box.y1 - box.y0;
    if (width > stage.width || height > stage.height) return undefined;
    const left = Math.min(Math.max(box.x0, 0), stage.width - width),
      top = Math.min(Math.max(box.y0, 0), stage.height - height),
      paint = paintOf(node, a, b, c, d, x + left - box.x0, y + top - box.y0, 1, adds);
    return {
      ...{ x, y, left: box.x0, top: box.y0, alpha: 1, open: true },
      source: createBoardSource(pages, { left, top, width, height, paint, anywhere: true })
    };
  }

  function drop(made) {
    for (const one of made.pictures) one?.source.forget();
    made.passing?.source.forget();
  }

  /**
   * The picture of a node under a matrix, where its corner goes, and the alpha that is left to give it; `between` tells
   * that it lies between pixels. Without a `source` nothing shows. Undefined for what the device draws from a picture
   * of the node at its own size. `ox, oy` is how far `x, y` lies from where the matrix starts: the canvas renderer moves
   * the outline of a shape by it and leaves the colours of a gradient behind. `adding` tells that the node is added to
   * what is below it, as the canvas renderer adds each of its lines and fillings.
   */
  return function still(node, a, b, c, d, x, y, alpha, ox, oy, adding = false) {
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
    const { rest, steady } = kept,
      layered = (alpha < 1 || adding) && mixes(node),
      inside = layered ? alpha : 1,
      adds = layered && adding;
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
        made.alpha !== inside ||
        made.adds !== adds)
    ) {
      drop(made);
      made = kept.made = undefined;
    }
    /** A picture painted before, if the node lies as many whole pixels from there. */
    const shift = known => {
      if (known === undefined) return undefined;
      const dx = x - known.x,
        dy = y - known.y;
      if (dx === 0 && dy === 0) return place(known, 0, 0, alpha);
      return !rest && known.open && whole(dx) && whole(dy)
        ? place(known, Math.round(dx), Math.round(dy), alpha)
        : undefined;
    };
    const phase = node.type === TEXT ? Math.floor((x - Math.floor(x)) * PHASES) : 0,
      known = made?.pictures[phase],
      shifted = shift(known) ?? shift(made?.passing);
    if (shifted !== undefined) return shifted;
    const reach = reachOf(node, a, b, c, d, x, y),
      box = {
        x0: Math.floor(reach.x0) - 1,
        y0: Math.floor(reach.y0) - 1,
        x1: Math.ceil(reach.x1) + 1,
        y1: Math.ceil(reach.y1) + 1
      },
      { width, height } = shownOf(box);
    if (!(width > 0 && height > 0)) return NOTHING;
    const start = () =>
      (kept.made ??= { version, a, b, c, d, ox, oy, alpha: inside, adds, pictures: [], passing: undefined });
    if (rest || affords(width * height)) {
      const fresh = paintInPlace(node, a, b, c, d, x, y, inside, adds, box, ox, oy, !rest);
      made = start();
      if (rest) {
        known?.source.forget();
        made.pictures[phase] = fresh;
      } else {
        made.passing?.source.forget();
        made.passing = fresh;
      }
      return place(fresh, 0, 0, alpha);
    }
    // Too much moves for that. Letters take the pixels nearest to a fraction of one, so a text that moves has a picture
    // for each fraction. A shape is moved by parts of a pixel, and what grows or turns is left to the device.
    if (!steady || ox !== 0 || oy !== 0 || inside < 1) return undefined;
    let mobile = known?.open ? known : undefined;
    if (mobile === undefined) {
      mobile = paintOnTheWay(node, a, b, c, d, x, y, adds, box);
      if (mobile === undefined) return undefined;
      known?.source.forget();
      start().pictures[phase] = mobile;
    }
    const dx = x - mobile.x,
      dy = y - mobile.y;
    return node.type === TEXT
      ? place(mobile, Math.round(dx), Math.round(dy), alpha)
      : { ...place(mobile, dx, dy, alpha), between: true };
  };
}
