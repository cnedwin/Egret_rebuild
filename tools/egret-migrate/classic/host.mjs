// SPDX-License-Identifier: Apache-2.0
import { createRenderDiagnostics } from '../compat/render-diagnostics.mjs';
import { createCanvasSubtrees } from './canvas-subtree.mjs';
import { deviceOf, drawnBy } from './device-cuts.mjs';
import { createDrawList } from './draw-list.mjs';
import { createDrawings, drawnOnDevice } from './drawings.mjs';
import { createNodeSources } from './node-pictures.mjs';
import { drawAsClassic } from './node-version.mjs';
import { createPace, createPatience } from './pace.mjs';
import { createPages, roomOf } from './pages.mjs';
import { edgesOfCanvas } from './canvas-edges.mjs';
import { createImages, createPagePainter } from './pictures.mjs';
import { createRecovery } from './recovery.mjs';
import { createRootPass } from './root-pass.mjs';
import { createScene } from './scene.mjs';
import { createStills } from './stills.mjs';
import { createSubtrees } from './subtree.mjs';
import { createTints } from './tints.mjs';

/** The engine draws no canvas of more pixels. A phone has as many on a page that does not tell it the page is for phones. */
const MOST_PIXELS = 4096 * 4096;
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
/**
 * A stage that stays as it is is drawn for this many frames more, as some browsers show the frame before the last one,
 * and then once in so many frames, in case the browser lost its picture.
 */
const LAST_FRAMES = 3,
  REFRESH_FRAMES = 60;
/** A canvas keeps a size for this many frames before a new game is made for it. A phone turns in several steps. */
const STEADY_FRAMES = 10;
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
  // In a comparison the structured report carries each finding. A second console warning would count as a game error.
  const record = createRenderDiagnostics(globalThis.__compare?.step ? { everyFrame: true, warn: () => {} } : {});
  const status = {
    get diagnostics() {
      return record.snapshot();
    },
    /** `loading`, `running`, `resizing` until the canvas keeps a new size, or `classic` where Egret 7 did not start. */
    state: 'loading',
    /** Which renderer the player sees now. */
    shown: 'classic',
    frames: 0,
    covered: 0,
    /**
     * How many of the covered frames each reason took: `loading`, `unsupported` where Egret 7 did not start,
     * `canvas-size` over what it draws, `failed`, `pictures` over what one frame may hold, and `slow`.
     */
    reasons: {},
    /** How often the classic renderer took over because Egret 7 took too long. */
    rests: 0,
    behind: 0,
    errors: 0,
    calls: 0,
    passMs: 0,
    showMs: 0,
    /** What Egret 7 draws with, once it runs. */
    backend: null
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
      this.resize(this.surface.width, this.surface.height);
      this.$drawCalls = 0;
      this.$hidden = undefined;
      // The canvas of Egret 7 is empty again once the browser has shown it. A page that saves a picture reads this.
      this.surface.toDataURL = (...all) => this.toDataURL(...all);
      this.surface.toBlob = (...all) => this.whole().toBlob(...all);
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
          onTrouble: report,
          room: () => roomOf(sdk)
        }),
        drawings = createDrawings({ pages, createCanvas, onDevice: drawnOnDevice(createCanvas) }),
        tints = createTints(pages),
        list = createDrawList(tints);
      images = createImages(pages, { live: painted, createCanvas });
      if (painted) {
        takeOverPainter(sys.systemRenderer);
        subtrees = createCanvasSubtrees({ egret, renderer, stageBuffer: this, pages });
      } else {
        subtrees = createSubtrees({ egret, renderer, stageBuffer: this, pages });
        recovery.watch(this.context, subtrees.pixelsOf);
        drawnBy(deviceOf(this.context.context));
      }
      const heavy = new Set(),
        pace = createPace(() => this.$shown?.[0].frameRate),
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
        const { relief } = roomOf(sdk);
        let bytes = 0;
        const owners = new Map();
        for (const picture of pictures) {
          const size = (picture.width + 2) * (picture.height + 2) * 4;
          bytes += size;
          if (picture.owner !== undefined) owners.set(picture.owner, (owners.get(picture.owner) ?? 0) + size);
        }
        if (heavy.size > 0 && bytes + gained < 0.8 * relief) {
          heavy.clear();
          gained = 0;
        }
        if (bytes <= relief || owners.size === 0) return false;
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
          if (bytes <= relief || gain < LEAST_GAIN) break;
          heavy.add(owner);
          gained += gain;
          bytes -= gain;
          some = true;
        }
        if (some) relieved = pages.frame;
        return some;
      };
      let owed = false,
        asked = false,
        missed,
        ready = Promise.resolve(),
        covering = false,
        coverFrames = 0,
        coverStyle,
        opacity = '',
        failures = 0,
        patience = createPatience(),
        crowded = 0,
        good = 0,
        workMs = 0,
        work = 0,
        reason = 'loading',
        warned = false,
        /** The size of the last frame this game drew, and how many times it has shown what the stage looks like now. */
        held,
        still = 0,
        /** The size a new game is made for, for how many frames the canvas has had it, and the end of the last game. */
        renewal;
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
        status.reasons[reason] = (status.reasons[reason] ?? 0) + 1;
        return this.classicFrame(root, matrix);
      };
      const uncover = () => {
        status.shown = 'egret7';
        if (!covering) return;
        covering = false;
        this.surface.style.opacity = opacity;
        this.classic().surface.remove();
      };
      const isTooLarge = () => {
        if (this.width * this.height <= MOST_PIXELS) return false;
        if (!warned) {
          warned = true;
          console.warn(
            `[egret7] The canvas of ${this.width} x ${this.height} pixels is larger than Egret 7 draws, so the classic ` +
              'renderer goes on. A page for phones needs a viewport tag.'
          );
        }
        return true;
      };
      const giveUpFrame = () => {
        patience.done();
        reason = 'failed';
        coverFrames = COVER_FRAMES * 2 ** Math.min(failures++, MOST_DOUBLED);
        good = 0;
        cover(...this.$shown);
      };
      /** Lets go of what the frame no longer needs. */
      const rest = () => {
        drawings.rest();
        tints.sweep();
        pages.sweep();
      };
      const leaveOut = () => {
        reason = 'pictures';
        coverFrames = 2 ** Math.min(crowded++, MOST_CROWDED) - 1;
        good = 0;
        cover(...this.$shown);
        rest();
      };
      /** Walks the stage without drawing it, to see how much of it changes. */
      const look = (root, matrix) => {
        const from = performance.now();
        let changed = 0;
        pages.begin();
        subtrees.look.begin();
        try {
          pass(root, matrix, this.width, this.height, this.wide, this.high);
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
      const isHeld = size => size?.width === this.width && size.height === this.height;
      /** The next frame of the classic ticker takes the place of this one, or it is drawn again if none comes. */
      const drawLater = () => {
        owed = true;
        status.behind++;
        if (asked) return;
        asked = true;
        requestAnimationFrame(() => {
          asked = false;
          again();
        });
      };
      const show = () => {
        const from = performance.now(),
          refused = patience.refusedOf(game);
        let drawn = false;
        if (scene.show(list) || covering || !isHeld(held)) still = 0;
        owed = false;
        try {
          if (still > LAST_FRAMES && still % REFRESH_FRAMES > 0) drawn = true;
          else if (game.drawFrame({ width: this.width, height: this.height, clearColor: 0, clearAlpha: 0 })) {
            status.frames++;
            record.frame(game);
            drawn = true;
            held = { width: this.width, height: this.height };
            if (missed === undefined) uncover();
          } else if (patience.isLate(game, refused)) {
            // More than 64 MiB of new pictures go to the device over a few frames, for a quarter of a second at most.
            drawLater();
          } else giveUpFrame();
          if (drawn) {
            patience.done();
            still++;
            if (++good >= GOOD_FRAMES) failures = 0;
          }
          if (good >= ROOMY_FRAMES) crowded = 0;
        } catch (cause) {
          if (isBehind(cause)) {
            drawLater();
          } else if (held !== undefined && !isHeld(held)) return renew();
          else throw cause;
        }
        rest();
        status.showMs = performance.now() - from;
        if (!drawn) return;
        pace.took(workMs + status.showMs, work);
        if (pace.resting) status.rests++;
      };
      const again = () => {
        if (!owed || busy) return;
        try {
          show();
        } catch (cause) {
          report(cause);
          giveUpFrame();
        }
      };
      /**
       * In a WebKit browser the engine keeps the canvas as large as in its first frame and draws no other, while the
       * classic modules give it the size of the window. So a game of that size takes the place of the last one.
       */
      const renew = () => {
        renewal = { frames: 0, ended: game.dispose().catch(report) };
        game = scene = held = undefined;
        status.state = 'resizing';
        reason = 'loading';
        pages.clear();
        cover(...this.$shown);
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
        if (renewal !== undefined) {
          if (!isHeld(renewal)) renewal = { ...renewal, width: this.width, height: this.height, frames: 0 };
          else if (++renewal.frames >= STEADY_FRAMES && !isTooLarge()) {
            status.state = 'loading';
            renewal.ended.then(open);
            renewal = undefined;
          }
        }
        if (game === undefined || coverFrames > 0) {
          coverFrames = Math.max(coverFrames - 1, 0);
          return (status.calls = cover(root, matrix));
        }
        if (isTooLarge()) {
          reason = 'canvas-size';
          return (status.calls = cover(root, matrix));
        }
        if (pace.resting && pace.due()) look(root, matrix);
        if (pace.resting) {
          reason = 'slow';
          return (status.calls = cover(root, matrix));
        }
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
        status.calls = pass(root, matrix, this.width, this.height, this.wide, this.high);
        let pictures = listed();
        for (let round = 0; round < 3 && relieve(pictures); round++) {
          status.calls = pass(root, matrix, this.width, this.height, this.wide, this.high);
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
      // For a look into the renderer. A page that prints or copies its status does not want megabytes of these.
      Object.defineProperties(status, {
        list: { value: list },
        pages: { value: pages.status },
        subtrees: { value: subtrees.status },
        scene: { value: () => scene?.status() },
        game: { get: () => game }
      });
      const open = async () => {
        try {
          sdk ??= await loadSdk();
          const made = await sdk.createBrowserGame({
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
            onWarning: warning => {
              record.warning(warning);
              // A device can report a lost frame after drawFrame returned. Even a motionless stage needs another draw.
              if (warning.code === 'TEXTURE_MEMORY_SHORT') still = 0;
            },
            onError: cause => {
              if (held === undefined || isHeld(held)) report(cause);
            }
          });
          game = made;
          scene = createScene(sdk, game.stage, { rowsDown: game.backend === 'webgpu', inBytes });
          status.state = 'running';
          status.backend = game.backend;
        } catch (cause) {
          status.state = 'classic';
          reason = 'unsupported';
          console.warn('[egret7] Egret 7 did not start, so the classic renderer goes on.', cause);
        }
      };
      open();
      const drawAnew = () => (still = 0);
      for (const change of ['webglcontextlost', 'webglcontextrestored'])
        this.surface.addEventListener(change, drawAnew);
      document.addEventListener('visibilitychange', drawAnew);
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
      if (hidden.width !== this.wide || hidden.height !== this.high) hidden.resize(this.wide, this.high);
      return hidden;
    }
    /**
     * A stage may be scaled to a part of a pixel, as Egret 5.2 does on most phones. A canvas has whole ones, and what the
     * classic WebGL renderer draws gets as much narrower and lower. `wide` and `high` are what it reckons with.
     */
    resize(width, height) {
      this.width = Math.max(1, Math.trunc(width) || 1);
      this.height = Math.max(1, Math.trunc(height) || 1);
      this.wide = !this.$painted && width >= 1 ? width : this.width;
      this.high = !this.$painted && height >= 1 ? height : this.height;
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
    /** The canvas of the classic renderer with all the stage shows now. */
    whole() {
      if (this.$shown !== undefined) this.classicFrame(...this.$shown);
      return this.classic().surface;
    }
    getPixels(x, y, width = 1, height = 1) {
      this.whole();
      return this.classic().getPixels(x, y, width, height);
    }
    toDataURL(type, quality) {
      return this.whole().toDataURL(type, quality);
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
      return drawAsClassic(node, () => renderText.call(this, node, ...rest));
    };
    made.renderGraphics = function (node, ...rest) {
      return drawAsClassic(node, () => renderGraphics.call(this, node, ...rest));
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
