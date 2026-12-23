// SPDX-License-Identifier: Apache-2.0
import { versionOf } from './node-version.mjs';
import { createPixelSource, isKept } from './pictures.mjs';
import { createReadback } from './readback.mjs';

/** Render targets up to this many pixels are read together with the rest of the frame. */
const SHARED_TARGET = 512 * 512;

/**
 * What the project's own classic renderer draws for the stage: filters, masks of other objects, recoloured bones, and
 * the render targets the classic modules draw into themselves. It draws on a canvas the page never shows, where the
 * stage has it, so that every pixel is the one the classic renderer gives. A frame's parts are read back together.
 */
export function createSubtrees({ egret, renderer, stageBuffer, pages }) {
  const context = egret.web.WebGLRenderContext.getInstance();
  const readback = createReadback(context);
  const byTarget = new WeakMap(),
    byFirst = new WeakMap();
  /** The parts on the hidden canvas that are not on a sheet yet. None of them touch. */
  let shots = [],
    drawn = 0;
  context.surface.addEventListener('webglcontextrestored', () => readback.reset());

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
      into.push(image, source, image.$egret7Version | 0, source?.$egret7Version | 0);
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

  /** Whether two descriptions give the same pixels. Positions differ by the rounding of whole-pixel moves. */
  function same(one, other) {
    if (one.length !== other.length) return false;
    for (let i = 0; i < one.length; i++) {
      const a = one[i],
        b = other[i];
      if (a !== b && !(typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6) && !Object.is(a, b))
        return false;
    }
    return true;
  }

  /** Copies the parts on the hidden canvas to a sheet. */
  function develop() {
    if (shots.length === 0) return;
    context.$drawWebGL();
    const gl = context.context,
      bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const { left, top, width, height, into } of shots)
      readback.copy(left, stageBuffer.classic().height - top - height, width, height, into);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
    shots = [];
  }

  /**
   * The picture of something the classic renderer draws where the stage has it. `reach` is all it may touch, in canvas
   * pixels; `clip` is what the stage shows. It is drawn again only when its description changed.
   */
  function picture(first, reach, clip, scissored, tell, paint) {
    const wide = stageBuffer.width,
      tall = stageBuffer.height;
    const x0 = Math.max(Math.floor(reach.x0) - 1, 0),
      y0 = Math.max(Math.floor(reach.y0) - 1, 0),
      x1 = Math.min(Math.ceil(reach.x1) + 1, wide),
      y1 = Math.min(Math.ceil(reach.y1) + 1, tall);
    const left = Math.max(x0, Math.floor(clip.x0)),
      top = Math.max(y0, Math.floor(clip.y0));
    const width = Math.min(x1, Math.ceil(clip.x1)) - left,
      height = Math.min(y1, Math.ceil(clip.y1)) - top;
    if (!(width > 0 && height > 0)) return undefined;
    const { $canvasScaleX, $canvasScaleY } = egret.sys.DisplayList;
    const now = [width, height, scissored, $canvasScaleX, $canvasScaleY];
    tell(now, left, top);
    let kept = byFirst.get(first);
    if (kept !== undefined && !(same(kept.now, now) && kept.source.pictures.every(isKept))) {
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

  /** How far text reaches past the bounds of its object. The classic modules leave room for strokes around it. */
  function spill(object) {
    const node = object.$displayList ? undefined : object.$renderDirty ? object.$getRenderNode() : object.$renderNode;
    let most = node?.dirtyRender !== undefined && node.x < 0 ? Math.max(-node.x, -node.y) : 0;
    if (object.$children) for (const child of object.$children) most = Math.max(most, spill(child));
    return most;
  }

  return {
    /** Told of every draw into a render target, so that its picture is read again when the stage shows it. */
    changed(target) {
      target.$egret7Version = (target.$egret7Version | 0) + 1;
    },
    /** What a render target holds, read back when it changed. */
    sourceOf(target) {
      const width = Math.trunc(target.width),
        height = Math.trunc(target.height);
      if (!(width > 0 && height > 0)) return undefined;
      const version = target.$egret7Version | 0;
      let kept = byTarget.get(target);
      if (
        kept !== undefined &&
        kept.version === version &&
        kept.width === width &&
        kept.height === height &&
        kept.pictures.every(isKept)
      )
        return kept;
      if (kept !== undefined) for (const one of kept.pictures) pages.forget(one);
      kept = createPixelSource(width, height);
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
      let kept = byTarget.get(bitmapData);
      if (kept !== undefined && kept.version === version && kept.pictures.every(isKept)) return kept;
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
    /** An object under its filters or its mask. The alpha of a mask is left to the stage. */
    ofObject({ object, x, y, filtered, a, b, c, d, tx, ty, clip, scissored, alpha, tint }) {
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
        (buffer, m) => {
          m.setTo(a, b, c, d, tx, ty);
          buffer.globalAlpha = alpha;
          buffer.globalTintColor = tint;
          const blend = object.$blendMode;
          object.$blendMode = 0;
          try {
            if (filtered) renderer.drawWithFilter(object, buffer, x, y);
            else renderer.drawWithClip(object, buffer, x, y);
          } finally {
            object.$blendMode = blend;
          }
        }
      );
    },
    /** Nodes the stage leaves to the classic renderer, such as recoloured bones, drawn one over the other. */
    ofNodes(items, clip, scissored) {
      const reach = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const { node, a, b, c, d, tx, ty, ox, oy } of items) {
        const m = node.matrix ?? { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
        const at = (px, py) => {
          const qx = m.a * px + m.c * py + m.tx + ox,
            qy = m.b * px + m.d * py + m.ty + oy;
          include(reach, a * qx + c * qy + tx, b * qx + d * qy + ty);
        };
        const box = (dx, dy, dw, dh) => {
          at(dx, dy);
          at(dx + dw, dy);
          at(dx, dy + dh);
          at(dx + dw, dy + dh);
        };
        if (node.vertices)
          for (let i = 0; i + 1 < node.vertices.length; i += 2) at(node.vertices[i], node.vertices[i + 1]);
        else if (node.sourceX !== undefined) box(node.drawX, node.drawY, node.drawW, node.drawH);
        else for (let i = 0; i + 7 < node.drawData.length; i += 8) box(...node.drawData.slice(i + 4, i + 8));
      }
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
        (buffer, m) => {
          for (const { node, a, b, c, d, tx, ty, ox, oy, alpha, tint } of items) {
            m.setTo(a, b, c, d, tx, ty);
            buffer.globalAlpha = alpha;
            buffer.globalTintColor = tint;
            buffer.$offsetX = ox;
            buffer.$offsetY = oy;
            const blend = node.blendMode;
            node.blendMode = null;
            try {
              if (node.vertices) renderer.renderMesh(node, buffer);
              else if (node.sourceX !== undefined) renderer.renderNormalBitmap(node, buffer);
              else renderer.renderBitmap(node, buffer);
            } finally {
              node.blendMode = blend;
            }
          }
        }
      );
    },
    /** Reads what this frame needs. Call it once the whole stage was walked. */
    finish() {
      develop();
      readback.finish();
    },
    status: () => ({ drawn, ...readback.status() })
  };
}

function include(reach, x, y) {
  if (x < reach.x0) reach.x0 = x;
  if (x > reach.x1) reach.x1 = x;
  if (y < reach.y0) reach.y0 = y;
  if (y > reach.y1) reach.y1 = y;
}
