// SPDX-License-Identifier: Apache-2.0
import { createCanvasSubtrees } from './canvas-subtree.mjs';
import { createDrawList } from './draw-list.mjs';
import { createDrawings, drawnOnDevice } from './drawings.mjs';
import { createNodeSources } from './node-pictures.mjs';
import { markForClassic } from './node-version.mjs';
import { createPace } from './pace.mjs';
import { createPages } from './pages.mjs';
import { edgesOfCanvas } from './canvas-edges.mjs';
import { createImages, createPagePainter } from './pictures.mjs';
import { createRecovery } from './recovery.mjs';
import { createRootPass } from './root-pass.mjs';
import { createScene } from './scene.mjs';
import { createStills } from './stills.mjs';
import { createSubtrees } from './subtree.mjs';

/** What the pictures of one frame may take, below what the engine reads in a frame. */
const FRAME_BYTES = 48 * 1024 * 1024;
/** After this many frames, images left to the classic renderer are tried as pictures again. */
const RELIEF_FRAMES = 900;
/** Frames the classic renderer shows after one that Egret 7 could not draw. The next time it is twice as many. */
const COVER_FRAMES = 60;
/** How often that number is doubled at the most, and after how many good frames it starts anew. */
const MOST_DOUBLED = 4,
  GOOD_FRAMES = 600;
/**
 * A frame with more pictures than the engine takes, as while one scene replaces another, says nothing about the next
 * one. That is tried at once, then after 1, 3, 7 frames and so on, and after this many good frames from the start.
 */
const MOST_CROWDED = 9,
  ROOMY_FRAMES = 60;
/** Bytes a frame must gain by an image or drawing that the classic renderer draws instead. */
const LEAST_GAIN = 256 * 1024;

/**
 * Puts Egret 7 in the place of the classic web renderer. The project's own modules keep the display tree, layout,
 * animation, resources and events as they are; what the stage shows is drawn by Egret 7 on the canvas of the page.
 * Until Egret 7 is ready, and on a device it cannot run on, the project's own renderer shows the stage as before.
 * Egret 5 has two renderers that draw some things in their own way, and a page asks for one of them. The stage looks
 * as that one draws it. Call this after `egret.web.js` and before `egret.runEgret`.
 */
export function installClassicRenderer({ egret, loadSdk, backend = 'webgl2' }) {
  const web = egret.web,
    sys = egret.sys;
  const { WebGLRenderBuffer, CanvasRenderBuffer, WebGLRenderer } = web;
  const status = {
    state: 'loading',
    /** Which renderer the player sees now. */
    shown: 'classic',
    frames: 0,
    covered: 0,
    /** How often the classic renderer took over because Egret 7 took too long. */
    rests: 0,
    behind: 0,
    errors: 0,
    calls: 0,
    passMs: 0,
    showMs: 0
  };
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
    constructor(painted) {
      super();
      this.surface = document.createElement('canvas');
      this.root = true;
      this.$painted = painted;
      this.width = this.surface.width;
      this.height = this.surface.height;
      this.$drawCalls = 0;
      this.$hidden = undefined;
      const createCanvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height }),
        canvas = edgesOfCanvas(createCanvas),
        inBytes = !painted && typeof egret.WebGLUtils?.premultiplyTint === 'function',
        painter = createPagePainter(createCanvas, this, canvas !== 'sharp');
      let sdk,
        game,
        scene,
        busy = false;
      const pages = createPages({
          paint: painter,
          lease: (width, height, bytes) => game.textureFromPixels(width, height, bytes),
          copy: lease => sdk.copyImageData2DPixels(lease.value.imageData),
          onTrouble: report
        }),
        drawings = createDrawings({ pages, createCanvas, onDevice: drawnOnDevice(createCanvas) }),
        list = createDrawList();
      images = createImages(pages, { live: painted, createCanvas });
      if (painted) {
        takeOverPainter(sys.systemRenderer);
        subtrees = createCanvasSubtrees({ egret, renderer, stageBuffer: this, pages });
      } else {
        subtrees = createSubtrees({ egret, renderer, stageBuffer: this, pages });
        recovery.watch(this.context, subtrees.pixelsOf);
      }
      const heavy = new Set(),
        pace = createPace(),
        looked = new WeakSet();
      let relieved = 0,
        gained = 0;
      const pass = createRootPass({
        egret,
        list,
        images,
        nodes: createNodeSources({ egret, drawings }),
        classic: subtrees,
        heavy,
        still: painted ? createStills({ egret, renderer, pages, stage: this }) : undefined,
        canvas,
        inBytes
      });
      /** The pictures of the list. */
      const listed = () => {
        const pictures = new Set();
        for (let i = 0; i < list.length; i++) pictures.add(list.draws[i].picture);
        return [...pictures];
      };
      /**
       * Images and drawings that take more than one frame may hold are drawn by the classic renderer, which gives back
       * no more than what shows. First the ones that gain the most. Returns whether the stage must be walked again.
       */
      const relieve = pictures => {
        let bytes = 0;
        const owners = new Map();
        for (const picture of pictures) {
          const size = (picture.width + 2) * (picture.height + 2) * 4;
          bytes += size;
          if (picture.owner !== undefined) owners.set(picture.owner, (owners.get(picture.owner) ?? 0) + size);
        }
        if (heavy.size > 0 && bytes + gained < 0.8 * FRAME_BYTES) {
          heavy.clear();
          gained = 0;
        }
        if (bytes <= FRAME_BYTES || owners.size === 0) return false;
        for (let i = 0; i < list.length; i++) {
          const { picture } = list.draws[i];
          if (picture.owner !== undefined)
            owners.set(
              picture.owner,
              owners.get(picture.owner) - Math.min(list.areaOf(i), this.width * this.height) * 4
            );
        }
        let some = false;
        for (const [owner, gain] of [...owners].sort((one, other) => other[1] - one[1])) {
          if (bytes <= FRAME_BYTES || gain < LEAST_GAIN) break;
          heavy.add(owner);
          gained += gain;
          bytes -= gain;
          some = true;
        }
        if (some) relieved = pages.frame;
        return some;
      };
      let owed = false,
        missed,
        ready = Promise.resolve(),
        covering = false,
        coverFrames = 0,
        coverStyle,
        opacity = '',
        failures = 0,
        crowded = 0,
        good = 0,
        workMs = 0,
        work = 0;
      /**
       * The project's own renderer shows the stage, on its canvas above this one: while Egret 7 loads, on a device
       * without WebGPU and WebGL 2, after a frame Egret 7 could not draw, and where it would take too long. The canvas
       * below still takes the input, so it keeps the size of the stage; what it drew last must not shine through.
       */
      const cover = (root, matrix) => {
        const below = this.surface,
          above = this.classic().surface;
        if (below.width !== this.width) below.width = this.width;
        if (below.height !== this.height) below.height = this.height;
        if (below.parentNode && above.parentNode !== below.parentNode) below.after(above);
        if (!covering) opacity = below.style.opacity;
        if (!covering || coverStyle !== below.style.cssText) {
          above.style.cssText = below.style.cssText;
          above.style.opacity = opacity;
          above.style.pointerEvents = 'none';
          below.style.opacity = '0';
          coverStyle = below.style.cssText;
        }
        covering = true;
        status.shown = 'classic';
        status.covered++;
        return this.classicFrame(root, matrix);
      };
      const uncover = () => {
        status.shown = 'egret7';
        if (!covering) return;
        covering = false;
        this.surface.style.opacity = opacity;
        this.classic().surface.remove();
      };
      const giveUpFrame = () => {
        coverFrames = COVER_FRAMES * 2 ** Math.min(failures++, MOST_DOUBLED);
        good = 0;
        cover(...this.$shown);
      };
      const leaveOut = () => {
        coverFrames = 2 ** Math.min(crowded++, MOST_CROWDED) - 1;
        good = 0;
        cover(...this.$shown);
        drawings.rest();
        pages.sweep();
      };
      /** Walks the stage without drawing it, to see how much of it changes. */
      const look = (root, matrix) => {
        const from = performance.now();
        let changed = 0;
        pages.begin();
        subtrees.look.begin();
        try {
          pass(root, matrix, this.width, this.height);
        } finally {
          changed = subtrees.look.end();
        }
        for (const picture of listed())
          if (picture.page === undefined && !looked.has(picture)) {
            looked.add(picture);
            changed += picture.width * picture.height;
          }
        pace.looked(performance.now() - from, changed);
      };
      const show = () => {
        const from = performance.now();
        let drawn = false;
        scene.show(list, this.height);
        owed = false;
        try {
          if (game.drawFrame({ width: this.width, height: this.height, clearColor: 0, clearAlpha: 0 })) {
            status.frames++;
            drawn = true;
            if (missed === undefined) uncover();
            if (++good >= GOOD_FRAMES) failures = 0;
            if (good >= ROOMY_FRAMES) crowded = 0;
          } else giveUpFrame();
        } catch (cause) {
          if (!isBehind(cause)) throw cause;
          // The next frame of the classic ticker takes its place, or this one is drawn again if none comes.
          owed = true;
          status.behind++;
          requestAnimationFrame(again);
        }
        drawings.rest();
        pages.sweep();
        status.showMs = performance.now() - from;
        if (!drawn) return;
        pace.took(workMs + status.showMs, work);
        if (pace.resting) status.rests++;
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
        if (game === undefined || coverFrames > 0) {
          coverFrames = Math.max(coverFrames - 1, 0);
          return (status.calls = cover(root, matrix));
        }
        if (pace.resting && pace.due()) look(root, matrix);
        if (pace.resting) return (status.calls = cover(root, matrix));
        if (busy) {
          // Asked twice in one turn of the page: the last state of the stage is drawn once the pages are ready.
          missed = [root, matrix];
          if (covering) cover(root, matrix);
          return status.calls;
        }
        const from = performance.now();
        pages.begin();
        if (heavy.size > 0 && pages.frame - relieved > RELIEF_FRAMES) {
          heavy.clear();
          gained = 0;
        }
        status.calls = pass(root, matrix, this.width, this.height);
        let pictures = listed();
        for (let round = 0; round < 3 && relieve(pictures); round++) {
          status.calls = pass(root, matrix, this.width, this.height);
          pictures = listed();
        }
        subtrees.finish();
        status.passMs = performance.now() - from;
        // The classic canvas also held the parts drawn for this pass, so what it shows is drawn after them.
        if (covering) cover(root, matrix);
        try {
          const placing = performance.now(),
            { painted } = pages,
            made = pages.place(pictures),
            next = pages.crowded(pictures) ? leaveOut : show;
          workMs = status.passMs + performance.now() - placing;
          work = pages.painted - painted;
          if (made.length === 0) next();
          else {
            busy = true;
            ready = Promise.all(made.map(page => page.ready))
              .then(next)
              .catch(cause => {
                report(cause);
                giveUpFrame();
              })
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
          giveUpFrame();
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
          scene = createScene(sdk, game.stage, { rowsDown: game.backend === 'webgpu', inBytes });
          status.state = 'running';
          status.game = game;
        })
        .catch(cause => {
          status.state = 'classic';
          console.warn('[egret7] Egret 7 did not start, so the classic renderer goes on.', cause);
        });
    }
    get context() {
      return this.$painted ? this.classic().context : web.WebGLRenderContext.getInstance();
    }
    /** A classic buffer of the stage's size that the page never shows, for what the classic renderer still draws. */
    classic() {
      const hidden = (this.$hidden ??= new (this.$painted ? CanvasRenderBuffer : WebGLRenderBuffer)(
        undefined,
        undefined,
        true
      ));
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
    /** Draws the stage with the classic renderer, on the canvas the page does not show. */
    classicFrame(root, matrix) {
      const hidden = this.classic();
      hidden.clear();
      const calls = classicRender.call(renderer, root, hidden, matrix);
      hidden.onRenderFinish?.();
      return calls;
    }
    getPixels(x, y, width = 1, height = 1) {
      if (this.$shown !== undefined) this.classicFrame(...this.$shown);
      return this.classic().getPixels(x, y, width, height);
    }
    toDataURL(type, quality) {
      return (status.shown === 'classic' ? this.classic() : this).surface.toDataURL(type, quality);
    }
  }

  /** Has the stage read the pixels of a canvas or a render target again. */
  function redrawn(pixels) {
    if (pixels) pixels.$egret7Version = (pixels.$egret7Version | 0) + 1;
  }

  /** Takes the canvas renderer of a page that asks for it. */
  function takeOverPainter(made) {
    renderer = made;
    classicRender = made.render;
    for (const name of ['render', 'drawNodeToBuffer', 'drawDisplayToBuffer']) {
      const original = made[name];
      if (typeof original !== 'function') continue;
      made[name] = function (subject, buffer, ...rest) {
        if (name === 'render' && buffer instanceof StageBuffer) return buffer.draw(subject, rest[0]);
        const calls = original.call(this, subject, buffer, ...rest);
        redrawn(buffer.surface);
        return calls;
      };
    }
  }

  function takeOver(made) {
    renderer = made;
    const { render, renderText, renderGraphics, drawNodeToBuffer } = made;
    classicRender = render;
    made.render = function (object, buffer, matrix, ...rest) {
      if (buffer instanceof StageBuffer) return buffer.draw(object, matrix);
      const calls = render.call(this, object, buffer, matrix, ...rest);
      redrawn(buffer.rootRenderTarget);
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
      redrawn(buffer.rootRenderTarget);
    };
    return made;
  }

  web.WebGLRenderBuffer = new Proxy(WebGLRenderBuffer, {
    construct: (target, args) => (args[2] ? (stageBuffer = new StageBuffer(false)) : Reflect.construct(target, args))
  });
  web.CanvasRenderBuffer = new Proxy(CanvasRenderBuffer, {
    construct: (target, args) => (args[2] ? (stageBuffer = new StageBuffer(true)) : Reflect.construct(target, args))
  });
  web.WebGLRenderer = new Proxy(WebGLRenderer, {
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

  return {
    status,
    flush: () => stageBuffer?.flush() ?? Promise.resolve(),
    get stage() {
      return stageBuffer;
    }
  };
}
