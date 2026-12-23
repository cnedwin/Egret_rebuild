// SPDX-License-Identifier: Apache-2.0
import { createLook } from './pace.mjs';
import { createParts, sameDescription, shownPart } from './parts.mjs';
import { createPixelSource, isKept } from './pictures.mjs';
import { createReadback } from './readback.mjs';

/** Render targets up to this many pixels are read together with the rest of the frame. */
const SHARED_TARGET = 512 * 512;

/**
 * What the project's own WebGL renderer draws for the stage: filters, masks of other objects, recoloured bones, and
 * the render targets the classic modules draw into themselves. It draws on a canvas the page never shows, where the
 * stage has it, so that every pixel is the one the classic renderer gives. A frame's parts are read back together.
 */
export function createSubtrees({ egret, renderer, stageBuffer, pages }) {
  const context = egret.web.WebGLRenderContext.getInstance();
  const readback = createReadback(context);
  const TEXT = new egret.sys.TextNode().type,
    GRAPHICS = new egret.sys.GraphicsNode().type;
  const byTarget = new WeakMap(),
    byFirst = new WeakMap(),
    look = createLook(sameDescription);
  /** The parts on the hidden canvas that are not on a sheet yet. None of them touch. */
  let shots = [],
    drawn = 0;
  context.surface.addEventListener('webglcontextlost', () => readback.doubt());
  context.surface.addEventListener('webglcontextrestored', () => readback.reset());

  /** Whether what was read is still what the classic renderer would draw. */
  const isGood = source => !source.pixels.lost && source.pictures.every(isKept);

  /** Copies the parts on the hidden canvas to a sheet. */
  function develop() {
    if (shots.length === 0) return;
    context.$drawWebGL();
    const gl = context.context,
      bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const { left, top, width, height, into } of shots)
      readback.copy(left, stageBuffer.height - top - height, width, height, into);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
    shots = [];
  }

  /**
   * The picture of something the classic renderer draws where the stage has it. `reach` is all it may touch, in canvas
   * pixels; `clip` is what the stage shows. It is drawn again only when its description changed.
   */
  function picture(first, reach, clip, scissored, tell, paint) {
    const part = shownPart(reach, clip, stageBuffer.width, stageBuffer.height);
    if (part === undefined) return undefined;
    const { x0, y0, x1, y1, left, top, width, height } = part;
    const { $canvasScaleX, $canvasScaleY } = egret.sys.DisplayList;
    const now = [width, height, scissored, $canvasScaleX, $canvasScaleY];
    // On a canvas that is a little smaller than the stage, what moves by whole pixels falls between them.
    if (stageBuffer.wide !== stageBuffer.width || stageBuffer.high !== stageBuffer.height) now.push(left, top);
    tell(now, left, top);
    if (look.on) {
      look.see(first, now, width * height);
      return undefined;
    }
    let kept = byFirst.get(first);
    if (kept !== undefined && !(sameDescription(kept.now, now) && isGood(kept.source))) {
      for (const one of kept.source.pictures) pages.forget(one);
      kept = undefined;
    }
    if (kept === undefined) {
      if (shots.some(shot => x0 < shot.x1 && x1 > shot.x0 && y0 < shot.y1 && y1 > shot.y0)) develop();
      const buffer = stageBuffer.classic(),
        m = buffer.globalMatrix;
      context.pushBuffer(buffer);
      if (shots.length === 0) buffer.clear();
      buffer.$hasScissor = scissored;
      try {
        paint(buffer, m);
      } finally {
        buffer.$hasScissor = false;
        buffer.globalAlpha = 1;
        buffer.globalTintColor = 0xffffff;
        buffer.$offsetX = buffer.$offsetY = 0;
        m.identity();
        context.popBuffer();
      }
      drawn++;
      kept = { now, source: createPixelSource(width, height) };
      shots.push({ x0, y0, x1, y1, left, top, width, height, into: kept.source.pixels });
      byFirst.set(first, kept);
    }
    return { source: kept.source, left, top };
  }

  const parts = createParts({
    egret,
    picture,
    paintObject({ object, x, y, filtered, a, b, c, d, tx, ty, alpha, tint }, buffer, m) {
      m.setTo(a, b, c, d, tx, ty);
      buffer.globalAlpha = alpha;
      buffer.globalTintColor = tint;
      if (filtered) renderer.drawWithFilter(object, buffer, x, y);
      else renderer.drawWithClip(object, buffer, x, y);
    },
    paintNode({ node, a, b, c, d, tx, ty, ox, oy, alpha, tint }, buffer, m) {
      m.setTo(a, b, c, d, tx, ty);
      buffer.globalAlpha = alpha;
      buffer.globalTintColor = tint;
      buffer.$offsetX = ox;
      buffer.$offsetY = oy;
      if (node.type === TEXT) renderer.renderText(node, buffer);
      else if (node.type === GRAPHICS) renderer.renderGraphics(node, buffer);
      else if (node.vertices) renderer.renderMesh(node, buffer);
      else if (node.sourceX !== undefined) renderer.renderNormalBitmap(node, buffer);
      else renderer.renderBitmap(node, buffer);
    }
  });

  /** Has a render target read with the rest of the frame. */
  function readTarget(target, width, height, into) {
    const gl = context.context,
      { useFrameBuffer } = target;
    context.$drawWebGL();
    const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    target.useFrameBuffer = true;
    target.activate();
    target.useFrameBuffer = useFrameBuffer;
    if (width * height <= SHARED_TARGET) readback.copy(0, 0, width, height, into);
    else readback.whole(gl.getParameter(gl.FRAMEBUFFER_BINDING), width, height, into);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
  }

  return {
    ...parts,
    /** While it is on, nothing is drawn: it counts the pixels that would have to be. */
    look,
    /** What a render target holds, read back when it changed. */
    sourceOf(target) {
      const width = Math.trunc(target.width),
        height = Math.trunc(target.height);
      if (!(width > 0 && height > 0)) return undefined;
      const version = target.$egret7Version | 0;
      if (look.on) {
        look.see(target, [version, width, height], width * height);
        return undefined;
      }
      let kept = byTarget.get(target);
      if (
        kept !== undefined &&
        kept.version === version &&
        kept.width === width &&
        kept.height === height &&
        isGood(kept)
      )
        return kept;
      if (kept !== undefined) for (const one of kept.pictures) pages.forget(one);
      // A project draws a render target once and shows it for long. Its pixels fill it again after a lost device.
      kept = createPixelSource(width, height, true);
      kept.target = true;
      kept.version = version;
      byTarget.set(target, kept);
      readTarget(target, width, height, kept.pixels);
      return kept;
    },
    /** An image the classic modules hold only as a texture, such as a compressed one, drawn once at its own size. */
    sourceOfTexture(bitmapData) {
      const { width, height } = bitmapData,
        version = bitmapData.$egret7Version | 0;
      if (!(width > 0 && height > 0)) return undefined;
      if (look.on) {
        look.see(bitmapData, [version], width * height);
        return undefined;
      }
      let kept = byTarget.get(bitmapData);
      if (kept !== undefined && kept.version === version && isGood(kept)) return kept;
      if (kept !== undefined) for (const one of kept.pictures) pages.forget(one);
      kept = createPixelSource(width, height);
      kept.version = version;
      byTarget.set(bitmapData, kept);
      const buffer = new egret.web.WebGLRenderBuffer(width, height);
      context.pushBuffer(buffer);
      buffer.clear();
      context.drawImage(bitmapData, 0, 0, width, height, 0, 0, width, height, width, height, false, true);
      context.popBuffer();
      readTarget(buffer.rootRenderTarget, width, height, kept.pixels);
      return kept;
    },
    /** What was last read of a render target that did not change since. */
    pixelsOf(target) {
      const kept = byTarget.get(target);
      if (kept === undefined || kept.version !== (target.$egret7Version | 0) || !kept.pixels.bytes) return undefined;
      return kept.width === target.width && kept.height === target.height ? kept.pixels : undefined;
    },
    /** Reads what this frame needs. Call it once the whole stage was walked. */
    finish() {
      develop();
      readback.finish();
    },
    status: () => ({ drawn, ...readback.status() })
  };
}
