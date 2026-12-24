// SPDX-License-Identifier: Apache-2.0
import { versionOf } from './node-version.mjs';
import { onlyColour, repeatsOf } from './repeats.mjs';

/** Text and shapes the stage draws larger than their own size are painted at the first of these that is enough. */
const STRETCHES = [1, 1.5, 2, 3, 4, 6, 8];

/** Letters larger than this are outlines on the graphics card, which look different on a canvas kept in memory. */
const OUTLINED = 160;

function largestLetters({ size, drawData }) {
  let most = size;
  for (let i = 3; i < drawData.length; i += 4) most = Math.max(most, drawData[i]?.size ?? 0);
  return most;
}

/**
 * Text and vector shapes as sources, painted by the classic canvas renderer at the scale and with the cut the classic
 * WebGL renderer gives them, and kept until the node changes. `stretch` asks for more pixels than that renderer uses.
 */
export function createNodeSources({ egret, drawings, maxEdge = 16384 }) {
  const DisplayList = egret.sys.DisplayList;
  let painter;

  function drawing(node, width, height, scaleX, scaleY, render, plain) {
    const shiftX = node.x * scaleX,
      shiftY = node.y * scaleY;
    const source = drawings.make({
      width,
      height,
      owner: node,
      ...plain?.({ kx: scaleX, ky: scaleY, dx: -shiftX, dy: -shiftY }),
      slow: node.$egret7Kept?.slow,
      onSlow() {
        if (node.$egret7Kept) node.$egret7Kept.slow = true;
      },
      paint(context, atX, atY) {
        context.setTransform(scaleX, 0, 0, scaleY, atX - shiftX, atY - shiftY);
        context.$offsetX = context.$offsetY = 0;
        painter ??= new egret.CanvasRenderer();
        render(painter, node, context);
      }
    });
    return Object.assign(source, { x: node.x, y: node.y, kx: 1 / scaleX, ky: 1 / scaleY });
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

  const enough = stretch => STRETCHES.find(one => one >= stretch - 0.05) ?? STRETCHES.at(-1);

  return {
    text(node, stretch = 1) {
      const width = node.width - node.x,
        height = node.height - node.y;
      if (!(width > 0 && height > 0) || node.drawData.length === 0) return undefined;
      let scaleX = DisplayList.$canvasScaleX * enough(stretch),
        scaleY = DisplayList.$canvasScaleY * enough(stretch);
      if (width * scaleX > maxEdge) scaleX *= maxEdge / (width * scaleX);
      if (height * scaleY > maxEdge) scaleY *= maxEdge / (height * scaleY);
      return kept(node, scaleX, scaleY, () => {
        // A canvas cuts its size to whole pixels.
        const wide = Math.max(1, Math.trunc(width * scaleX)),
          tall = Math.max(1, Math.trunc(height * scaleY));
        const vector = largestLetters(node) * Math.max(scaleX, scaleY) > OUTLINED;
        return drawing(
          node,
          wide,
          tall,
          scaleX,
          scaleY,
          (by, of, context) => by.renderText(of, context),
          () => ({
            vector
          })
        );
      });
    },
    graphics(node, stretch = 1) {
      const { width, height } = node;
      if (!(width > 0 && height > 0) || node.drawData.length === 0) return undefined;
      let scaleX = DisplayList.$canvasScaleX * enough(stretch),
        scaleY = DisplayList.$canvasScaleY * enough(stretch);
      if (width * scaleX < 1 || height * scaleY < 1) scaleX = scaleY = 1;
      return kept(node, scaleX, scaleY, () => {
        // The shape is stretched to whole pixels, and drawn back to its own size.
        const wide = Math.ceil(width * scaleX),
          tall = Math.ceil(height * scaleY);
        const kx = scaleX * (wide / (width * scaleX)),
          ky = scaleY * (tall / (height * scaleY));
        const plain = map => {
          const repeats = repeatsOf(node.drawData, map, wide, tall),
            // A last row that the shape covers in part is not like the others.
            whole = repeats !== undefined && [repeats.across, repeats.down].every(([part, more]) => !more && part.flat);
          return { vector: true, repeats, colour: whole ? onlyColour(node.drawData) : undefined };
        };
        return drawing(node, wide, tall, kx, ky, (by, of, context) => by.renderGraphics(of, context), plain);
      });
    }
  };
}
