// SPDX-License-Identifier: Apache-2.0
// The helpers of the engine that read a page, and what a browser game tells of its page, for a game in a native player.
// They keep their names and their answers. What they read comes from the player: its pictures, its saves and its touches.
import {EgretError, copyImageData2DPixels, isTexture} from '@egret/engine';
import * as helpers from '@egret/native-play3d-session';
import {refusal} from './wing-names.mjs';

const invalid = () => new EgretError('BROWSER_GAME_OPTIONS_INVALID');

/** `ports` is what the session shares with the page environment of the game, which adds `createCanvas` once it is made. */
export function wingPage({services, surface, ports, textInputs}) {
  const {signal, images, storage} = services;
  const pictures = {
    createCanvas(width, height) {
      if (typeof ports.createCanvas !== 'function') throw refusal('A canvas', 'this player gives the game none', 'game.browser.textureFromPixels takes pixels');
      return ports.createCanvas(width, height);
    },
    async decode(bytes) {
      const image = await images.decode(bytes, signal), {width, height} = image;
      const data = copyImageData2DPixels(image);
      images.release?.(image);
      return {source:{width, height, data}, width, height};
    }
  };
  const withPictures = options => ({...options, ports:options?.ports ?? pictures});
  return {
    textureFromCanvas:(source, options) => helpers.textureFromCanvas(source, withPictures(options)),
    decodeBrowserImage:(bytes, options) => helpers.decodeBrowserImage(bytes, withPictures(options)),
    createBrowserImageTextureProvider:options => helpers.createBrowserImageTextureProvider(options && withPictures(options)),
    createBrowserTextInput:options => textInputs.create(options),
    /** It keeps the screen of the player awake, by the page of the game. */
    createBrowserWakeLock:(options = {}) =>
      helpers.createBrowserWakeLock(options && {document:ports.document, navigator:ports.navigator ?? {}, ...options}),
    /** Saves of a database, in the saves of the player. Each is there as soon as it is set. */
    async openIndexedDBSaveStorage(options) {
      if (!options || typeof options.database !== 'string' || options.database === '') throw new EgretError('BROWSER_STORAGE_OPTIONS_INVALID');
      const name = key => options.database + '/' + key;
      let closed = false;
      function write(action) {
        if (closed) throw new EgretError('BROWSER_STORAGE_CLOSED');
        action();
      }
      return {
        getItem:key => storage.getItem(name(key)),
        setItem(key, value) { write(() => storage.setItem(name(key), String(value))); },
        removeItem(key) { write(() => storage.removeItem(name(key))); },
        async flush() {},
        close() { closed = true; }
      };
    },
    /** Keys, mouse buttons and gamepads for named actions, from the surface that the player's input arrives on. */
    bindBrowserInputActions(actions, options = {}) {
      const {pointerTarget, ...rest} = options;
      const bound = helpers.bindBrowserInputActions(actions, {...rest, keyTarget:rest.keyTarget ?? surface});
      const removers = [];
      function listen(target, type, handler) {
        target.addEventListener(type, handler);
        removers.push(() => target.removeEventListener(type, handler));
      }
      // The player goes to the background as a page loses the focus.
      listen(surface, 'blur', () => actions.releaseAll());
      if (pointerTarget) {
        const turn = (action, {pointerType, button}) => { if (pointerType !== 'touch') actions[action]('Mouse:' + button); };
        listen(pointerTarget, 'pointerdown', event => turn('press', event));
        listen(surface, 'pointerup', event => turn('release', event));
        // A press that is taken back, as when the window has another size, has no button of its own: all of them go up.
        listen(surface, 'pointercancel', event => { for (let button = 0; button < 5; button++) turn('release', {...event, button}); });
        // A button that goes down or up while the mouse holds another is told as a move. Other moves have none.
        const held = ({button, buttons}) => (buttons & [1, 4, 2, 8, 16][button]) !== 0;
        listen(pointerTarget, 'pointermove', event => { if (event.button >= 0 && held(event)) turn('press', event); });
        listen(surface, 'pointermove', event => { if (event.button >= 0 && !held(event)) turn('release', event); });
      }
      return {
        poll() { bound.poll(); },
        dispose() {
          for (const remove of removers.splice(0)) remove();
          bound.dispose();
        }
      };
    }
  };
}

/** What `game.browser` has besides its engine, its stage and its loaders: a browser game tells it of its canvas. */
export function wingBrowser({screen, createAtlasLabel, labels, usage, isDrawing, shaders, prepare}) {
  const refuse = (name, why, instead) => () => { throw refusal('game.browser.' + name, why, instead); };
  const refuseFrame = refuse('drawFrame', 'the player draws every frame itself and no canvas holds one', 'what is on the stage is drawn with the next frame');
  // The surface has its size before the game begins, and the player draws from then on.
  const timing = Object.freeze({backendSelectMs:0, backendModuleMs:0, hostCreateMs:0, engineOpenMs:0, setupMs:0, readyMs:0, firstSubmitMs:0});
  /** Units of the stage in a point of the screen, as a page has them in one of its pixels. */
  const unit = () => 1 / (screen().scale || 1);
  return {
    backend:'native', stats:undefined,
    host:Object.freeze({getStatus:() => ({pendingFrames:0}), whenIdle:async () => {},
      ...(shaders && {prepareShaders2D:programs => shaders.prepareShaders2D(programs)})}),
    invalidate() {},
    getStartupTiming:() => timing,
    onContextChange(listener) {
      if (typeof listener !== 'function') throw invalid();
      // The player makes its device again by itself, and draws the pictures of the game on it.
      return () => {};
    },
    async prepareTextures(textures, options = {}) {
      if (!Array.isArray(textures) || options === null || typeof options !== 'object') throw invalid();
      // A player draws no smaller copies of a picture on the stage, so there are none to prepare.
      return prepare(textures.map(item => {
        const texture = isTexture(item) ? item : item?.value;
        if (!isTexture(texture)) throw invalid();
        return texture.compressedImageData ?? texture.imageData;
      }));
    },
    createLabel:createAtlasLabel,
    getLabelStatus() {
      const {labels:count, pages, queued, refusals} = labels();
      return {drawing:0, queued, refusals, releasedRasters:0, cache:undefined, atlasLabels:count, atlasPages:pages, atlasPending:queued};
    },
    getFrameUsage:usage,
    get unitsPerCssPixel(){return unit();},
    padHitArea(node, cssPixels = 44) {
      if (node === null || typeof node !== 'object' || typeof node.getBounds !== 'function' ||
          !(typeof cssPixels === 'number' && cssPixels >= 0 && Number.isFinite(cssPixels))) throw invalid();
      const bounds = node.getBounds(), half = cssPixels / 2 * unit();
      let {width, height} = bounds;
      if (cssPixels > 0) {
        const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2, center = node.localToGlobal(x, y);
        try {
          for (const down of [-half, half]) {
            const corner = node.globalToLocal(center.x + half, center.y + down);
            width = Math.max(width, 2 * Math.abs(corner.x - x));
            height = Math.max(height, 2 * Math.abs(corner.y - y));
          }
        } catch (cause) {
          if (cause?.code !== 'COORDINATE_TRANSFORM_SINGULAR') throw cause;
          // A node without extent cannot be hit. Its area is a finite one until it is shown again.
          width = Math.max(width, 2 * half / (Math.abs(node.scaleX) || 1));
          height = Math.max(height, 2 * half / (Math.abs(node.scaleY) || 1));
        }
      }
      return node.hitArea = Object.freeze({x:bounds.x - (width - bounds.width) / 2, y:bounds.y - (height - bounds.height) / 2, width, height});
    },
    createParagraphLabel:refuse('createParagraphLabel', 'a page lays out these words', 'game.text and the labels of createSkinUi break their lines'),
    textureFromStaticGraphics:refuse('textureFromStaticGraphics', 'the canvas of a page draws this texture', 'the shapes themselves can stay on the stage'),
    // The loop of the game draws with it. What it draws is the stage, which the player takes from there.
    drawFrame:frame => isDrawing() ? frame : refuseFrame()
  };
}

const waiting = new Map();
let users = 0, serial = 0, tell;
const given = {
  requestAnimationFrame(callback) { waiting.set(++serial, callback); return serial; },
  cancelAnimationFrame(id) { waiting.delete(id); },
  reportError(error) { tell(error); }
};

/**
 * The frames of a page, while a session is open, and its `reportError`. A menu moves by the first when the clock of its
 * game stands still, and the engine tells the second of a mistake that stops nothing, such as one in an observer of
 * touches. A player that runs in a page has them already.
 */
export function pageFrames(report) {
  if (globalThis.requestAnimationFrame !== undefined && globalThis.requestAnimationFrame !== given.requestAnimationFrame)
    return {draw() {}, dispose() {}};
  tell = report;
  if (users++ === 0) for (const name in given) globalThis[name] ??= given[name];
  let isOpen = true;
  return {
    draw(now) {
      for (const [id, callback] of [...waiting]) {
        if (!waiting.delete(id)) continue;
        try { callback(now); } catch (error) { report(error); }
      }
    },
    dispose() {
      if (!isOpen) return;
      isOpen = false;
      if (--users > 0) return;
      waiting.clear();
      for (const name in given) if (globalThis[name] === given[name]) delete globalThis[name];
    }
  };
}
