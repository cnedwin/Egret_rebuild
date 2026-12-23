// SPDX-License-Identifier: Apache-2.0
import { forgetClassic } from './node-version.mjs';

/**
 * Lets the project's classic renderer go on after the browser took its device away. It does not ask for the device
 * back and does not make again what it had there, so a classic page stays blank from then on. Here every texture,
 * render target, buffer and program is made again once the device returns. Install it before the first buffer is made.
 */
export function createRecovery({ egret }) {
  const web = egret.web,
    images = new Map(),
    targets = new Map();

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

  function restore(context) {
    const gl = context.context;
    context.vertexBuffer = gl.createBuffer();
    context.indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, context.vertexBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, context.indexBuffer);
    context.bindIndices = false;
    context.currentProgram = null;
    context._defaultEmptyTexture = null;
    context.setGlobalCompositeOperation('source-over');
    if (web.EgretWebGLProgram) web.EgretWebGLProgram.programCache = {};
    for (const image of alive(images)) image.webGLTexture = null;
    images.clear();
    for (const target of alive(targets)) {
      if (!target.frameBuffer) continue;
      target.frameBuffer = null;
      target.texture = null;
      target.stencilBuffer = null;
      target.initFrameBuffer();
    }
    forgetClassic();
  }

  return {
    /** An image the classic renderer is about to put on the device. */
    uploading: image => keep(images, image),
    watch(context) {
      context.surface.addEventListener('webglcontextlost', event => event.preventDefault());
      context.surface.addEventListener('webglcontextrestored', () => restore(context));
    }
  };
}
