// SPDX-License-Identifier: Apache-2.0
import { versionOf } from './node-version.mjs';

/**
 * The parts of the stage that the project's own classic renderer draws: filters, masks of other objects and recoloured
 * nodes. Here is what tells whether such a part must be drawn again and how far it reaches. `picture` has it drawn and
 * kept; `paintObject` and `paintNode` draw into what `picture` hands them; `versionOfPixels` tells of images that
 * change without a word.
 */
export function createParts({ egret, picture, paintObject, paintNode, versionOfPixels = () => 0 }) {
  function describeFilter(filter, into, left, top) {
    into.push(filter, filter.type);
    // The glow of the classic renderer has a grain that depends on where on the canvas it is.
    if (filter.type === 'glow') into.push(left, top);
    const uniforms = filter.$uniforms;
    if (uniforms)
      for (const key in uniforms) {
        const value = uniforms[key];
        if (typeof value === 'object' && value !== null) {
          into.push(value);
          for (const name in value) into.push(value[name]);
        } else into.push(value);
      }
  }

  function describeNode(node, into, left, top) {
    into.push(node, node.type);
    if (node.dirtyRender !== undefined) {
      into.push(versionOf(node));
      if (node.image === undefined && node.drawData?.length !== undefined && node.uvs === undefined) return;
    }
    const m = node.matrix;
    if (m) into.push(m.a, m.b, m.c, m.d, m.tx, m.ty);
    into.push(node.alpha, node.blendMode, node.smoothing, node.rotated);
    if (node.filter) describeFilter(node.filter, into, left, top);
    const image = node.image;
    if (image) {
      const source = image.texture ? image : image.source;
      into.push(image, source, image.$egret7Version | 0, source?.$egret7Version | 0, versionOfPixels(source));
    }
    if (node.vertices) for (const value of node.vertices) into.push(value);
    if (node.uvs) for (const value of node.uvs) into.push(value);
    const data = node.drawData;
    if (data)
      for (const value of data)
        if (typeof value === 'object' && value !== null && value.drawData !== undefined)
          describeNode(value, into, left, top);
        else into.push(value);
    if (node.sourceX !== undefined)
      into.push(node.sourceX, node.sourceY, node.sourceW, node.sourceH, node.drawX, node.drawY, node.drawW, node.drawH);
  }

  /** Values a subtree is drawn from, gathered in the order it is drawn, to tell whether it must be drawn again. */
  function describe(object, into, own, left, top) {
    if (!own) {
      into.push(object, object.$renderMode, object.$x, object.$y, object.$anchorOffsetX, object.$anchorOffsetY);
      into.push(object.$alpha, object.$blendMode, object.tint);
      if (object.$useTranslate) {
        const m = object.$getMatrix();
        into.push(m.a, m.b, m.c, m.d);
      }
      if (object.$renderMode === 1) return;
    }
    const { $scrollRect, $maskRect } = object;
    if ($scrollRect) into.push($scrollRect.x, $scrollRect.y, $scrollRect.width, $scrollRect.height);
    if ($maskRect) into.push($maskRect.x, $maskRect.y, $maskRect.width, $maskRect.height);
    if (object.$filters) for (const filter of object.$filters) describeFilter(filter, into, left, top);
    const mask = object.$mask;
    if (mask) {
      const m = egret.Matrix.create();
      m.copyFrom(mask.$getConcatenatedMatrix());
      mask.$getConcatenatedMatrixAt(object, m);
      into.push(m.a, m.b, m.c, m.d, m.tx, m.ty);
      egret.Matrix.release(m);
      describe(mask, into, true, left, top);
    }
    const cache = object.$displayList;
    const node = cache ? cache.$renderNode : object.$renderDirty ? object.$getRenderNode() : object.$renderNode;
    if (cache) into.push(object.$cacheDirty === true, object.$renderDirty === true);
    if (node) describeNode(node, into, left, top);
    if (!cache && object.$children) for (const child of object.$children) describe(child, into, false, left, top);
  }

  /** How far text reaches past the bounds of its object. The classic modules leave room for strokes around it. */
  function spill(object) {
    const node = object.$displayList ? undefined : object.$renderDirty ? object.$getRenderNode() : object.$renderNode;
    let most = node?.dirtyRender !== undefined && node.x < 0 ? Math.max(-node.x, -node.y) : 0;
    if (object.$children) for (const child of object.$children) most = Math.max(most, spill(child));
    return most;
  }

  return {
    /** An object under its filters or its mask. */
    ofObject(part) {
      const { object, x, y, filtered, a, b, c, d, tx, ty, clip, scissored, alpha, tint } = part;
      const bounds = object.$getOriginalBounds();
      if (!(bounds.width > 0 && bounds.height > 0)) return undefined;
      const reach = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
        more = filtered && object.$filters?.length === 1 ? spill(object) : 0;
      for (let i = 0; i < 4; i++) {
        const px = bounds.x + x + (i & 1 ? bounds.width + more : -more),
          py = bounds.y + y + (i & 2 ? bounds.height + more : -more);
        include(reach, a * px + c * py + tx, b * px + d * py + ty);
      }
      return picture(
        object,
        reach,
        clip,
        scissored,
        (now, left, top) => {
          now.push(filtered, a, b, c, d, a * x + c * y + tx - left, b * x + d * y + ty - top, alpha, tint);
          describe(object, now, true, left, top);
        },
        (...into) => {
          const blend = object.$blendMode;
          object.$blendMode = 0;
          try {
            paintObject(part, ...into);
          } finally {
            object.$blendMode = blend;
          }
        }
      );
    },
    /** Nodes the stage leaves to the classic renderer, such as recoloured bones, drawn one over the other. */
    ofNodes(items, clip, scissored) {
      const reach = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const { node, a, b, c, d, tx, ty, ox, oy } of items)
        reachOfNode(node, a, b, c, d, a * ox + c * oy + tx, b * ox + d * oy + ty, reach);
      if (!(reach.x1 >= reach.x0)) return undefined;
      return picture(
        items[0].node,
        reach,
        clip,
        scissored,
        (now, left, top) => {
          for (const { node, a, b, c, d, tx, ty, ox, oy, alpha, tint } of items) {
            now.push(a, b, c, d, a * ox + c * oy + tx - left, b * ox + d * oy + ty - top, alpha, tint);
            describeNode(node, now, left, top);
          }
        },
        (...into) => {
          for (const item of items) {
            const { node } = item,
              blend = node.blendMode;
            node.blendMode = null;
            try {
              paintNode(item, ...into);
            } finally {
              node.blendMode = blend;
            }
          }
        }
      );
    }
  };
}

/** Whether two descriptions give the same pixels. Positions differ by the rounding of whole-pixel moves. */
export function sameDescription(one, other) {
  if (one.length !== other.length) return false;
  for (let i = 0; i < one.length; i++) {
    const a = one[i],
      b = other[i];
    if (a !== b && !(typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6) && !Object.is(a, b))
      return false;
  }
  return true;
}

function include(reach, x, y) {
  if (x < reach.x0) reach.x0 = x;
  if (x > reach.x1) reach.x1 = x;
  if (y < reach.y0) reach.y0 = y;
  if (y > reach.y1) reach.y1 = y;
}

/** Widens `reach` by what an image node covers under a matrix. */
export function reachOfNode(node, a, b, c, d, tx, ty, reach) {
  const m = node.matrix;
  const at = (px, py) => {
    const qx = m ? m.a * px + m.c * py + m.tx : px,
      qy = m ? m.b * px + m.d * py + m.ty : py;
    include(reach, a * qx + c * qy + tx, b * qx + d * qy + ty);
  };
  const box = (dx, dy, dw, dh) => {
    at(dx, dy);
    at(dx + dw, dy);
    at(dx, dy + dh);
    at(dx + dw, dy + dh);
  };
  if (node.vertices) for (let i = 0; i + 1 < node.vertices.length; i += 2) at(node.vertices[i], node.vertices[i + 1]);
  else if (node.sourceX !== undefined) box(node.drawX, node.drawY, node.drawW, node.drawH);
  else if (node.image === undefined && node.width !== undefined) {
    // Text is measured from the corner of its object, a shape from its own.
    const text = node.fontFamily !== undefined;
    box(node.x, node.y, node.width - (text ? node.x : 0), node.height - (text ? node.y : 0));
  } else for (let i = 0; i + 7 < node.drawData.length; i += 8) box(...node.drawData.slice(i + 4, i + 8));
  return reach;
}

/** The whole pixels of the canvas that a part covers and the clip shows, with one more around what it reaches. */
export function shownPart(reach, clip, wide, tall) {
  const x0 = Math.max(Math.floor(reach.x0) - 1, 0),
    y0 = Math.max(Math.floor(reach.y0) - 1, 0),
    x1 = Math.min(Math.ceil(reach.x1) + 1, wide),
    y1 = Math.min(Math.ceil(reach.y1) + 1, tall);
  const left = Math.max(x0, Math.floor(clip.x0)),
    top = Math.max(y0, Math.floor(clip.y0));
  const width = Math.min(x1, Math.ceil(clip.x1)) - left,
    height = Math.min(y1, Math.ceil(clip.y1)) - top;
  return width > 0 && height > 0 ? { x0, y0, x1, y1, left, top, width, height } : undefined;
}
