// SPDX-License-Identifier: Apache-2.0
import { forgetClassic } from './node-version.mjs';

/**
 * Lets the project's classic renderer go on after the browser took its device away. It does not ask for the device
 * back and does not make again what it had there, so a classic page stays blank from then on. Here every texture,
 * render target, buffer and program is made again once the device returns, and what a display object keeps as a bitmap
 * is painted again. Install it before the first buffer is made.
 */
export function createRecovery({ egret }) {
  const web = egret.web,
    { DisplayList } = egret.sys,
    images = new Map(),
    targets = new Map(),
    caches = new Map();

  function keep(kept, value) {
    kept.set(value.hashCode, new WeakRef(value));
    if (kept.size % 256 === 0) for (const [key, one] of kept) if (one.deref() === undefined) kept.delete(key);
  }

  const alive = kept => [...kept.values()].map(one => one.deref()).filter(one => one !== undefined);

  web.WebGLRenderTarget = new Proxy(web.WebGLRenderTarget, {
    construct(target, args) {
      const made = Reflect.construct(target, args);
      keep(targets, made);
      return made;
    }
  });

  const { create } = DisplayList;
  DisplayList.create = (...args) => {
    const made = create.apply(DisplayList, args);
    if (made) keep(caches, made);
    return made;
  };

  /** Gives a render target the pixels that were last read of it. Both count their rows from the bottom. */
  function fill(gl, target, { bytes, stride, first, width, height }) {
    const pixels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const from = (first + y * stride) * 4;
      pixels.set(bytes.subarray(from, from + width * 4), y * width * 4);
    }
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  }

  function restore(context, pixelsOf) {
    const gl = context.context;
    context.vertexBuffer = gl.createBuffer();
    context.indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, context.vertexBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, context.indexBuffer);
    context.bindIndices = false;
    context.currentProgram = null;
    context._defaultEmptyTexture = null;
    if (web.EgretWebGLProgram) web.EgretWebGLProgram.programCache = {};
    for (const image of alive(images)) image.webGLTexture = null;
    images.clear();
    for (const target of alive(targets)) {
      // The stage itself never had a framebuffer. One that was asked for while the device was away is null.
      if (target.frameBuffer === undefined) continue;
      target.frameBuffer = null;
      target.texture = null;
      target.stencilBuffer = null;
      target.initFrameBuffer();
      const pixels = pixelsOf(target);
      if (pixels !== undefined) fill(gl, target, pixels);
    }
    for (const cache of alive(caches)) if (cache.root.$displayList === cache) cache.root.$cacheDirty = true;
    forgetClassic();
    // What was ordered while the device was away belongs to earlier frames. The renderer makes a buffer active only
    // when it changes to another one, and only then gives the device its framebuffer and the usual indices.
    context.drawCmdManager.clear();
    context.vao.clear();
    context.setGlobalCompositeOperation('source-over');
    if (context.currentBuffer) context.drawCmdManager.pushActivateBuffer(context.currentBuffer);
  }

  return {
    /** An image the classic renderer is about to put on the device. */
    uploading: image => keep(images, image),
    /** `pixelsOf` gives what was last read of a render target that did not change since, if anything was. */
    watch(context, pixelsOf) {
      const { surface, initWebGL } = context;
      surface.addEventListener('webglcontextlost', event => event.preventDefault());
      surface.addEventListener('webglcontextrestored', () => restore(context, pixelsOf));
      // The classic renderer starts anew with each return, and listens to its canvas once more each time. It would
      // handle every return twice as often as the one before: a million times after twenty of them.
      context.initWebGL = (...args) => {
        surface.addEventListener = () => {};
        try {
          return initWebGL.apply(context, args);
        } finally {
          delete surface.addEventListener;
        }
      };
    }
  };
}
