// SPDX-License-Identifier: Apache-2.0
import { createDrawList } from './draw-list.mjs';
import { createNodeSources } from './node-pictures.mjs';
import { markForClassic } from './node-version.mjs';
import { createPages } from './pages.mjs';
import { createImages, createPagePainter } from './pictures.mjs';
import { createRecovery } from './recovery.mjs';
import { createRootPass } from './root-pass.mjs';
import { createScene } from './scene.mjs';
import { createSubtrees } from './subtree.mjs';

/** What the pictures of one frame may take, below what the engine reads in a frame. */
const FRAME_BYTES = 48 * 1024 * 1024;
/** After this many frames, images left to the classic renderer are tried as pictures again. */
const RELIEF_FRAMES = 900;

/**
 * Puts Egret 7 in the place of the classic web renderer. The project's own modules keep the display tree, layout,
 * animation, resources and events as they are; what the stage shows is drawn by Egret 7 on the canvas of the page.
 * Call it after `egret.web.js` and before `egret.runEgret`.
 */
export function installClassicRenderer({ egret, loadSdk, backend = 'auto' }) {
  const web = egret.web,
    sys = egret.sys;
  const ClassicBuffer = web.WebGLRenderBuffer,
    ClassicRenderer = web.WebGLRenderer;
  const status = { state: 'loading', frames: 0, behind: 0, errors: 0, calls: 0, passMs: 0, showMs: 0 };
  let renderer, classicRender, stageBuffer, subtrees, images;

  const recovery = createRecovery({ egret });

  /** The device still draws earlier frames and takes no more for now. */
  const isBehind = cause =>
    [cause?.code, cause?.cause?.code].some(code => typeof code === 'string' && code.endsWith('_BACKPRESSURE'));

  function report(cause) {
    if (isBehind(cause)) return;
    status.errors++;
    if (status.errors <= 5) console.error('[egret7]', cause);
  }

  class StageBuffer extends egret.HashObject {
    constructor() {
      super();
      this.surface = document.createElement('canvas');
      this.root = true;
      this.width = this.surface.width;
      this.height = this.surface.height;
      this.$drawCalls = 0;
      this.$hidden = undefined;
      const painter = createPagePainter((width, height) =>
        Object.assign(document.createElement('canvas'), { width, height })
      );
      let sdk,
        game,
        scene,
        busy = false;
      const pages = createPages({
        paint: painter,
        lease: (width, height, bytes) => game.textureFromPixels(width, height, bytes),
        copy: lease => sdk.copyImageData2DPixels(lease.value.imageData),
        onTrouble: report
      });
      images = createImages(pages);
      const list = createDrawList();
      subtrees = createSubtrees({ egret, renderer, stageBuffer: this, pages });
      recovery.watch(this.context);
      const heavy = new Set();
      let relieved = 0;
      const pass = createRootPass({
        egret,
        list,
        images,
        nodes: createNodeSources({ egret, pages }),
        classic: subtrees,
        heavy
      });
      /** The pictures of the list. */
      const listed = () => {
        const pictures = new Set();
        for (let i = 0; i < list.length; i++) pictures.add(list.draws[i].picture);
        return [...pictures];
      };
      /**
       * Images that take more than one frame may hold are drawn by the classic renderer, which gives back no more
       * than what shows. First the ones of which the least shows. Returns whether the stage must be walked again.
       */
      const relieve = pictures => {
        let bytes = 0;
        const images = new Map();
        for (const picture of pictures) {
          const size = (picture.width + 2) * (picture.height + 2) * 4;
          bytes += size;
          if (picture.owner !== undefined) images.set(picture.owner, (images.get(picture.owner) ?? 0) + size);
        }
        if (bytes <= FRAME_BYTES || images.size === 0) return false;
        for (let i = 0; i < list.length; i++) {
          const { picture } = list.draws[i];
          if (picture.owner !== undefined)
            images.set(
              picture.owner,
              images.get(picture.owner) - Math.min(list.areaOf(i), this.width * this.height) * 4
            );
        }
        for (const [image, gain] of [...images].sort((one, other) => other[1] - one[1])) {
          if (bytes <= FRAME_BYTES) break;
          heavy.add(image);
          bytes -= Math.max(gain, 0);
        }
        relieved = pages.frame;
        return true;
      };
      let owed = false,
        missed,
        ready = Promise.resolve();
      const show = () => {
        const from = performance.now();
        scene.show(list);
        owed = false;
        try {
          if (game.drawFrame({ width: this.width, height: this.height, clearColor: 0, clearAlpha: 0 })) status.frames++;
        } catch (cause) {
          if (!isBehind(cause)) throw cause;
          // The next frame of the classic ticker takes its place, or this one is drawn again if none comes.
          owed = true;
          status.behind++;
          requestAnimationFrame(again);
        }
        pages.sweep();
        status.showMs = performance.now() - from;
      };
      const again = () => {
        if (owed && !busy) show();
      };
      /** Settles once what was last drawn has been given to the device. For tools that compare frames. */
      this.flush = async () => {
        const turn = new MessageChannel();
        while (busy || owed) {
          await ready;
          again();
          if (busy || owed)
            await new Promise(resolve => {
              turn.port1.onmessage = resolve;
              turn.port2.postMessage(0);
            });
        }
        turn.port1.close();
      };
      /** Draws the stage. Pages for new pictures are ready before the browser shows the frame. */
      this.draw = (root, matrix) => {
        this.$shown = [root, matrix];
        if (busy) {
          // Asked twice in one turn of the page: the last state of the stage is drawn once the pages are ready.
          missed = [root, matrix];
          return status.calls;
        }
        const from = performance.now();
        pages.begin();
        if (heavy.size > 0 && pages.frame - relieved > RELIEF_FRAMES) heavy.clear();
        status.calls = pass(root, matrix, this.width, this.height);
        let pictures = listed();
        for (let round = 0; round < 3 && relieve(pictures); round++) {
          status.calls = pass(root, matrix, this.width, this.height);
          pictures = listed();
        }
        subtrees.finish();
        status.passMs = performance.now() - from;
        if (game === undefined) return status.calls;
        try {
          const made = pages.place(pictures);
          if (made.length === 0) show();
          else {
            busy = true;
            ready = Promise.all(made.map(page => page.ready))
              .then(show)
              .catch(report)
              .then(() => {
                busy = false;
                if (missed === undefined) return;
                const next = missed;
                missed = undefined;
                this.draw(...next);
              });
          }
        } catch (cause) {
          report(cause);
        }
        return status.calls;
      };
      status.list = list;
      status.pages = pages.status;
      status.subtrees = subtrees.status;
      status.scene = () => scene?.status();
      loadSdk()
        .then(async loaded => {
          const made = await loaded.createBrowserGame({
            canvas: this.surface,
            width: Math.max(1, this.width),
            height: Math.max(1, this.height),
            backend,
            pixelRatio: 1,
            blendSpace: 'srgb',
            clearColor: 0,
            clearAlpha: 0,
            fit: 'none',
            autoStart: false,
            pointer: false,
            keyboard: false,
            onError: report
          });
          sdk = loaded;
          game = made;
          scene = createScene(sdk, game.stage);
          status.state = 'running';
          status.game = game;
        })
        .catch(cause => {
          status.state = 'failed';
          report(cause);
        });
    }
    get context() {
      return web.WebGLRenderContext.getInstance();
    }
    /** A classic buffer of the stage's size that the page never shows, for what the classic renderer still draws. */
    classic() {
      const hidden = (this.$hidden ??= new ClassicBuffer(undefined, undefined, true));
      if (hidden.width !== this.width || hidden.height !== this.height) hidden.resize(this.width, this.height);
      return hidden;
    }
    resize(width, height) {
      this.width = Math.max(1, Math.trunc(width) || 1);
      this.height = Math.max(1, Math.trunc(height) || 1);
    }
    clear() {}
    onRenderFinish() {}
    destroy() {
      status.game?.dispose();
    }
    getPixels(x, y, width = 1, height = 1) {
      const hidden = this.classic();
      if (this.$shown !== undefined) classicRender.call(renderer, this.$shown[0], hidden, this.$shown[1]);
      return hidden.getPixels(x, y, width, height);
    }
    toDataURL(type, quality) {
      return this.surface.toDataURL(type, quality);
    }
  }

  function takeOver(made) {
    renderer = made;
    const { render, renderText, renderGraphics, drawNodeToBuffer } = made;
    classicRender = render;
    made.render = function (object, buffer, matrix, ...rest) {
      if (buffer instanceof StageBuffer) return buffer.draw(object, matrix);
      const calls = render.call(this, object, buffer, matrix, ...rest);
      if (buffer.rootRenderTarget) subtrees?.changed(buffer.rootRenderTarget);
      return calls;
    };
    made.renderText = function (node, ...rest) {
      markForClassic(node);
      return renderText.call(this, node, ...rest);
    };
    made.renderGraphics = function (node, ...rest) {
      markForClassic(node);
      return renderGraphics.call(this, node, ...rest);
    };
    made.drawNodeToBuffer = function (node, buffer, ...rest) {
      drawNodeToBuffer.call(this, node, buffer, ...rest);
      if (buffer.rootRenderTarget) subtrees?.changed(buffer.rootRenderTarget);
    };
    return made;
  }

  web.WebGLRenderBuffer = new Proxy(ClassicBuffer, {
    construct: (target, args) => (args[2] ? (stageBuffer = new StageBuffer()) : Reflect.construct(target, args))
  });
  web.WebGLRenderer = new Proxy(ClassicRenderer, {
    construct: (target, args) => takeOver(Reflect.construct(target, args))
  });

  // The classic renderer lets go of an image once it is on its own texture. The stage still reads it.
  const { getWebGLTexture } = web.WebGLRenderContext.prototype;
  web.WebGLRenderContext.prototype.getWebGLTexture = function (bitmapData) {
    const deleteSource = bitmapData.$deleteSource;
    bitmapData.$deleteSource = false;
    if (!bitmapData.webGLTexture) recovery.uploading(bitmapData);
    try {
      return getWebGLTexture.call(this, bitmapData);
    } finally {
      bitmapData.$deleteSource = deleteSource;
    }
  };
  // Projects and the classic video player take the classic texture from an image whose pixels they replaced. That is
  // the sign to read the image again.
  const textures = new WeakMap();
  Object.defineProperty(egret.BitmapData.prototype, 'webGLTexture', {
    configurable: true,
    enumerable: true,
    get() {
      return textures.get(this) ?? null;
    },
    set(texture) {
      if (texture) textures.set(this, texture);
      else {
        textures.delete(this);
        this.$egret7Version = (this.$egret7Version | 0) + 1;
      }
    }
  });
  const { $dispose } = egret.BitmapData.prototype;
  egret.BitmapData.prototype.$dispose = function (...args) {
    images?.forget(this);
    return $dispose.apply(this, args);
  };

  // The stage needs the WebGL renderer of the project for filters and masks, whatever mode the page asks for.
  const { runEgret } = egret;
  egret.runEgret = function (options, ...rest) {
    return runEgret.call(this, { ...options, renderMode: 'webgl' }, ...rest);
  };

  return {
    status,
    flush: () => stageBuffer?.flush() ?? Promise.resolve(),
    get stage() {
      return stageBuffer;
    }
  };
}
