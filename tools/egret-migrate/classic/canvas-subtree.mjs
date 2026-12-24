// SPDX-License-Identifier: Apache-2.0
import { createLook } from './pace.mjs';
import { createParts, sameDescription, shownPart } from './parts.mjs';
import { createBoardSource, isKept, isLive } from './pictures.mjs';

/**
 * What the project's own canvas renderer draws for the stage in a project that asks for that renderer: filters, masks
 * of other objects and recoloured nodes. It draws them on the pixels the stage has them.
 */
export function createCanvasSubtrees({ egret, renderer, stageBuffer, pages }) {
  const byFirst = new WeakMap(),
    look = createLook(sameDescription);
  const TEXT = new egret.sys.TextNode().type,
    GRAPHICS = new egret.sys.GraphicsNode().type;
  let drawn = 0,
    looked = 0;

  function picture(first, reach, clip, scissored, tell, paint) {
    const part = shownPart(reach, clip, stageBuffer.width, stageBuffer.height);
    if (part === undefined) return undefined;
    const { left, top, width, height } = part,
      now = [width, height];
    tell(now, left, top);
    if (look.on) {
      look.see(first, now, width * height);
      return undefined;
    }
    let kept = byFirst.get(first);
    if (kept !== undefined && !(sameDescription(kept.now, now) && kept.source.pictures.every(isKept))) {
      kept.source.forget();
      kept = undefined;
    }
    if (kept === undefined) {
      const source = createBoardSource(pages, {
        ...{ left, top, width, height },
        paint(context) {
          drawn++;
          paint(context);
        }
      });
      kept = { now, source };
      byFirst.set(first, kept);
    }
    return { source: kept.source, left, top };
  }

  function start(context, { a, b, c, d, tx, ty, alpha }) {
    context.setTransform(a, b, c, d, tx, ty);
    context.globalAlpha = alpha;
    // The classic renderer remembers this setting here, which a restored context does not.
    context.$imageSmoothingEnabled = null;
    context.$offsetX = context.$offsetY = 0;
  }

  return {
    look,
    ...createParts({
      egret,
      picture,
      versionOfPixels: image => (image && isLive(image) ? ++looked : 0),
      paintObject(part, context) {
        start(context, part);
        if (part.filtered) renderer.drawWithFilter(part.object, context, part.x, part.y);
        else renderer.drawWithClip(part.object, context, part.x, part.y);
      },
      paintNode(part, context) {
        const { node } = part;
        start(context, part);
        context.$offsetX = part.ox;
        context.$offsetY = part.oy;
        if (node.type === TEXT) renderer.renderText(node, context);
        else if (node.type === GRAPHICS) renderer.renderGraphics(node, context);
        else if (node.vertices) renderer.renderMesh(node, context);
        else if (node.sourceX !== undefined) renderer.renderNormalBitmap(node, context);
        else renderer.renderBitmap(node, context);
        context.$offsetX = context.$offsetY = 0;
      }
    }),
    // Every image of this renderer has a source of its own that is read as it is.
    sourceOf: () => undefined,
    sourceOfTexture: () => undefined,
    finish() {},
    status: () => ({ drawn })
  };
}
