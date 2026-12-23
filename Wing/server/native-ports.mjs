// SPDX-License-Identifier: Apache-2.0
// Per-session Wing bindings. Game methods are lexically scoped in the compiled
// entry. No global object, prototype or native network service is modified.
import { nativeStems } from './native-stems.mjs';
import { createNativeAudio } from '@egret/native-audio';
import { copyImageData2DPixels } from '@egret/engine';
import { createSurface, canvasObservers } from './native-surface.mjs';

const unavailable = message => Object.assign(new Error(message), { name: 'NotSupportedError' });

// Bare JS runtimes may lack structuredClone. Save snapshots are value data,
// and retain shared subtrees, typed arrays and cycles across a restore.
function copyState(value, seen = new Map()) {
  if (typeof value === 'function' || typeof value === 'symbol')
    throw new TypeError('Cannot clone functions or symbols');
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  if (value instanceof ArrayBuffer) {
    const result = value.slice(0);
    seen.set(value, result);
    return result;
  }
  if (ArrayBuffer.isView(value)) {
    const result = new value.constructor(
      copyState(value.buffer, seen),
      value.byteOffset,
      value.length ?? value.byteLength
    );
    seen.set(value, result);
    return result;
  }
  const result = Array.isArray(value)
    ? new Array(value.length)
    : value instanceof Date
      ? new Date(value.getTime())
      : value instanceof Map
        ? new Map()
        : value instanceof Set
          ? new Set()
          : {};
  seen.set(value, result);
  if (value instanceof Map) {
    for (const [key, item] of value) result.set(copyState(key, seen), copyState(item, seen));
  } else if (value instanceof Set) {
    for (const item of value) result.add(copyState(item, seen));
  } else {
    for (const key of Object.keys(value))
      Object.defineProperty(result, key, {
        writable: true,
        enumerable: true,
        configurable: true,
        value: copyState(value[key], seen)
      });
  }
  return result;
}

function events() {
  const groups = new Map();
  const removeEventListener = (type, listener) => groups.get(type)?.delete(listener);
  return {
    addEventListener(type, listener, options) {
      if (!listener || options?.signal?.aborted) return;
      if (!groups.has(type)) groups.set(type, new Map());
      groups.get(type).set(listener, Boolean(options?.once));
      options?.signal?.addEventListener('abort', () => removeEventListener(type, listener), { once: true });
    },
    removeEventListener,
    dispatchEvent(event) {
      const group = groups.get(event.type);
      if (group)
        for (const [listener, once] of [...group]) {
          if (!group.has(listener)) continue;
          if (once) group.delete(listener);
          if (typeof listener === 'function') listener.call(this, event);
          else listener.handleEvent(event);
        }
      return !event.defaultPrevented;
    }
  };
}

// The native game can only resolve entries in its own immutable asset table.
// A path in the package is never passed through as a network or filesystem URL.
class Query {
  #fields = new Map();
  constructor(search = '') {
    for (const pair of search.replace(/^\?/, '').split('&')) {
      if (!pair) continue;
      const [name, ...rest] = pair.split('=');
      this.set(decodeURIComponent(name), decodeURIComponent(rest.join('=')));
    }
  }
  get(name) {
    return this.#fields.get(name) ?? null;
  }
  has(name) {
    return this.#fields.has(name);
  }
  set(name, value) {
    this.#fields.set(name, String(value));
  }
  toString() {
    return [...this.#fields].map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  }
}
class PackagedURL {
  origin = 'wing:';
  constructor(value, base = '/') {
    const [raw, search = ''] = String(value).split('#', 1)[0].split('?');
    if (/^[a-zA-Z][\w+.-]*:|^\/\/|[\\\x00-\x1f]/.test(raw)) throw unavailable('Wing native URL must be a local asset');
    const parts = raw.startsWith('/') ? [] : String(base).split('/').slice(0, -1).filter(Boolean);
    for (const segment of raw.split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') {
        if (!parts.length) throw new RangeError('Wing asset outside the game');
        parts.pop();
      } else parts.push(segment);
    }
    this.pathname = '/' + parts.join('/') + (parts.length && raw.endsWith('/') ? '/' : '');
    this.searchParams = new Query(search);
  }
  get search() {
    const query = String(this.searchParams);
    return query ? '?' + query : '';
  }
  get href() {
    return this.pathname.slice(1) + this.search;
  }
  toString() {
    return this.href;
  }
}

function playback(host, pathFor, ranges) {
  const player = createNativeAudio(host, { buses: ['music', 'voice', 'sfx'], ranges });
  const { mixer } = player;
  const active = new Set();
  // The native mixer is owned by the whole session. Re-entering a scene
  // releases its local decoded clips, never another scene's mixer or voices.
  function audioClient() {
    const clips = new Set();
    let disposed = false;
    const descriptors = Object.getOwnPropertyDescriptors(mixer);
    const keep = sound => {
      if (disposed) {
        sound.release();
        throw new Error('Wing audio client closed');
      }
      clips.add(sound);
      return sound;
    };
    descriptors.decode.value = async bytes => keep(await mixer.decode(bytes));
    descriptors.stream.value = async url => keep(await mixer.stream(pathFor(url)));
    const stems = nativeStems(host, mixer, descriptors.decode.value);
    // A host that cannot suspend individual buses keeps its transport on
    // lifecycle events. Pause only the current music voice for game menus.
    if (!player.limitations.gamePause) {
      descriptors.suspend.value = () => {
        stems.mute(true);
        mixer.music?.pause();
      };
      descriptors.resume.value = () => {
        stems.mute(false);
        mixer.music?.resume();
      };
    }
    return {
      mixer: Object.freeze(Object.defineProperties({}, descriptors)),
      context: stems.context,
      createInput: stems.createInput,
      dispose() {
        disposed = true;
        stems.dispose();
        for (const clip of clips) clip.release();
        clips.clear();
      }
    };
  }
  class Audio {
    #id = 0;
    #gain = 1;
    #muted = false;
    #path = '';
    loop = false;
    currentTime = 0;
    constructor(url = '') {
      Object.assign(this, events());
      this.src = url;
    }
    get src() {
      return this.#path;
    }
    set src(url) {
      this.pause();
      this.#path = url ? pathFor(url) : '';
      this.currentTime = 0;
    }
    get volume() {
      return this.#gain;
    }
    set volume(value) {
      this.#gain = Math.max(0, Math.min(1, value));
      this.#refresh();
    }
    get muted() {
      return this.#muted;
    }
    set muted(value) {
      this.#muted = Boolean(value);
      this.#refresh();
    }
    #refresh() {
      if (this.#id) host.audio.gain(this.#id, this.#muted ? 0 : this.#gain);
    }
    get paused() {
      return !this.#id || !host.audio.alive(this.#id);
    }
    pause() {
      if (this.#id) host.audio.stop(this.#id);
      this.#id = 0;
      active.delete(this);
    }
    async play() {
      host.signal.throwIfAborted();
      if (!this.paused) return;
      const id = host.audio.play(this.#path, { loop: this.loop, gain: this.#muted ? 0 : this.#gain });
      if (!id) {
        this.onerror?.();
        this.dispatchEvent({ type: 'error' });
        throw new Error('Cannot play packaged audio ' + this.#path);
      }
      this.#id = id;
      active.add(this);
      this.onplaying?.();
      this.dispatchEvent({ type: 'playing' });
    }
    removeAttribute(name) {
      if (name === 'src') this.src = '';
    }
    load() {
      this.pause();
      this.currentTime = 0;
    }
    finish() {
      if (!this.paused) return;
      this.#id = 0;
      active.delete(this);
      this.onended?.();
      this.dispatchEvent({ type: 'ended' });
    }
  }
  const untick = host.audio.onTick(() => {
    for (const clip of [...active]) clip.finish();
  });
  host.signal.addEventListener(
    'abort',
    () => {
      untick();
      active.clear();
    },
    { once: true }
  );
  return { player, Audio, audioClient };
}

export async function createWingPorts(
  { play, play3d, services, egret, hostPorts },
  boot,
  { width, height, assets, ranges }
) {
  const host = hostPorts.host;
  // The stage is the design, unless the game has the whole surface of its player.
  const stage = hostPorts.canvas ?? { width, height };
  const paths = new Map(Object.entries(assets));
  // Only the compiler's private part table can name an additional native text asset.
  const bonesTextParts = new Map(Object.entries(boot.bonesTextParts ?? {}).map(([file, parts]) => [file, [...parts]]));
  for (const path of Object.values(assets)) paths.set(path, path);
  const pathFor = input => {
    const url = new PackagedURL(input).pathname.slice(1);
    const path = paths.get(url) ?? paths.get(decodeURIComponent(url));
    if (!path) throw new Error('Missing Wing asset: ' + url);
    return path;
  };
  const { player, Audio, audioClient } = playback(host, pathFor, ranges);
  // Load the declared bank before play() asks the mixer to decode its presets.
  // The native mixer checks exact PCM equality for every requested cue.
  await player.readBytes(ranges[0].path);
  const { signal } = host;
  async function fetch(input, options = {}) {
    signal.throwIfAborted();
    if (options.signal?.aborted) throw options.signal.reason;
    if (options.method && options.method !== 'GET') throw unavailable('Native packaged assets are read-only');
    const name = new PackagedURL(input).pathname.slice(1);
    const data = {
      'boot.json': boot,
      'tables.json': boot.tables,
      'layout.json': boot.layout,
      'tuning.json': { parameters: Object.entries(boot.tuning).map(([key, value]) => ({ key, value })) }
    };
    const inline = Object.hasOwn(data, name);
    const path = inline ? undefined : pathFor(name);
    const chunks = bonesTextParts.get(path);
    const arrayBuffer = async () => {
      if (inline) throw unavailable('Use the text reader for a Wing project table');
      if (chunks) {
        // Preserve the packaged bytes and the native reader's 16 MiB limit.
        // Only ordinary, unsplit reads need the mixer's PCM provenance.
        const parts = [];
        let size = 0;
        for (const file of chunks) {
          signal.throwIfAborted();
          if (options.signal?.aborted) throw options.signal.reason;
          const part = await host.assets.readBytes(file, options.signal ?? signal);
          signal.throwIfAborted();
          if (options.signal?.aborted) throw options.signal.reason;
          if (!(part instanceof Uint8Array) || !part.length || part.length > 16 * 1024 * 1024 - size)
            throw RangeError('Invalid Wing binary asset part or size');
          parts.push(part);
          size += part.length;
        }
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const part of parts) {
          bytes.set(part, offset);
          offset += part.length;
        }
        return bytes.buffer;
      }
      const result = await player.readBytes(path);
      if (options.signal?.aborted) throw options.signal.reason;
      return result;
    };
    const text = async () => {
      if (inline) return JSON.stringify(data[name]);
      if (!chunks) return host.assets.readText(path, options.signal ?? signal);
      const text = [];
      for (const file of chunks) text.push(await host.assets.readText(file, options.signal ?? signal));
      return text.join('');
    };
    return { ok: true, status: 200, text, json: async () => JSON.parse(await text()), arrayBuffer, blob: arrayBuffer };
  }
  async function createImageBitmap(input) {
    const image = await host.images.decode(new Uint8Array(input), signal);
    return {
      width: image.width,
      height: image.height,
      data: copyImageData2DPixels(image),
      close() {
        this.data = undefined;
      }
    };
  }
  class ImageData {
    constructor(data, width, height) {
      if (!ArrayBuffer.isView(data) || data.length !== width * height * 4) throw new Error('Invalid Wing pixel buffer');
      Object.assign(this, { data, width, height });
    }
  }
  class Image {
    #pending;
    #url = '';
    set src(url) {
      this.#url = url;
      if (!url) {
        this.#pending = undefined;
        return;
      }
      const pending = fetch(url)
        .then(r => r.arrayBuffer())
        .then(createImageBitmap);
      this.#pending = pending;
      pending.then(
        image => {
          if (this.#pending !== pending || signal.aborted) return;
          Object.assign(this, image, { naturalWidth: image.width, naturalHeight: image.height, complete: true });
          this.onload?.();
        },
        error => {
          if (this.#pending === pending && !signal.aborted) this.onerror?.(error);
        }
      );
    }
    get src() {
      return this.#url;
    }
    async decode() {
      if (!this.#pending) throw Error('Missing image source');
      await this.#pending;
    }
  }

  const frames = new Map(),
    intervals = new Map();
  let serial = 0;
  const requestAnimationFrame = callback => {
    frames.set(++serial, callback);
    return serial;
  };
  const cancelAnimationFrame = id => frames.delete(id);
  const setInterval = (callback, delay = 0, ...args) => {
    const interval = Math.max(1, Number(delay) || 0);
    intervals.set(++serial, { callback, args, interval, next: performance.now() + interval });
    return serial;
  };
  const clearInterval = id => intervals.delete(id);
  signal.addEventListener(
    'abort',
    () => {
      frames.clear();
      intervals.clear();
    },
    { once: true }
  );
  const location = new PackagedURL('/game.mjs');
  const canvases = canvasObservers(hostPorts.canvas, signal);
  const createCanvas = (w, h) => canvases.track(createSurface(host.raster, w, h, copyImageData2DPixels));
  const links = new Set();
  const document = {
    ...events(),
    baseURI: '/',
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    head: {
      appendChild(item) {
        if (item.rel !== 'icon') throw unavailable('Expected a game icon');
        links.add(item);
        return item;
      }
    },
    createElement(tag) {
      if (tag === 'canvas') return createCanvas();
      if (tag === 'link')
        return {
          remove() {
            links.delete(this);
          }
        };
      throw unavailable('Native game cannot create an HTML ' + tag + ' element');
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    }
  };
  class CustomEvent {
    constructor(type, options = {}) {
      this.type = type;
      this.detail = options.detail;
    }
  }
  // The session says of every other name of the browser why a native game has none and what there is instead.
  const kit = { ...egret, play, play3d, createBrowserAudio: audioClient };
  // A desktop host has a mouse and a keyboard instead of a touch screen, so
  // games choose their desktop presentation and picture quality there.
  const desk = host?.keyboardAndMouse === true;
  const navigator = { maxTouchPoints: desk ? 0 : 1, userActivation: { hasBeenActive: false } };
  const record =
    level =>
    (...args) => {
      if (!signal.aborted) services.state({ wingLog: { level, message: args.map(String).join(' ').slice(0, 1024) } });
    };
  const window = {
    ...events(),
    __WING_NATIVE__: true,
    __WING_INLINE_BOOT__: boot,
    __WING_STANDALONE_EGRET__: true,
    Egret: kit,
    get innerWidth() {
      return stage.width;
    },
    get innerHeight() {
      return stage.height;
    },
    devicePixelRatio: 1,
    document,
    navigator,
    localStorage: services.storage,
    location,
    CustomEvent,
    URL: PackagedURL,
    URLSearchParams: Query,
    Audio,
    Image,
    ImageData,
    // The native player exposes the stage of the game and touch input, or a
    // mouse on a desktop host. A window is as large as the stage.
    matchMedia(query) {
      const { width, height } = stage;
      const media = String(query);
      const matches = media
        .toLowerCase()
        .split(',')
        .some(group =>
          group.split(/\s+and\s+/).every(part => {
            const rule = part.replace(/\s+/g, '');
            if (/^\((any-)?(pointer:coarse|hover:none)\)$/.test(rule)) return !desk;
            if (/^\((any-)?(pointer:fine|hover:hover)\)$/.test(rule)) return desk;
            if (rule === '(orientation:landscape)') return width > height;
            if (rule === '(orientation:portrait)') return width <= height;
            if (rule === 'screen' || rule === 'all') return true;
            const size = /^\((min|max)-(width|height):(\d+(?:\.\d+)?)px\)$/.exec(rule);
            if (!size) return false;
            const extent = size[2] === 'width' ? width : height;
            return size[1] === 'min' ? extent >= +size[3] : extent <= +size[3];
          })
        );
      const listener = events();
      return {
        ...listener,
        media,
        matches,
        addListener: fn => listener.addEventListener('change', fn),
        removeListener: fn => listener.removeEventListener('change', fn)
      };
    },
    HTMLCanvasElement: canvases.HTMLCanvasElement,
    ResizeObserver: canvases.ResizeObserver,
    createImageBitmap,
    fetch,
    requestAnimationFrame,
    cancelAnimationFrame,
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    performance,
    structuredClone: globalThis.structuredClone ?? (value => copyState(value)),
    console: globalThis.console ?? {
      debug: record('debug'),
      info: record('info'),
      log: record('log'),
      warn: record('warn'),
      error: record('error')
    }
  };
  Object.assign(window, { window, self: window, parent: window, top: window, globalThis: window });
  const emit = (type, detail = {}) => {
    if (signal.aborted) return;
    if (type === 'tick') {
      canvases.flush();
      const now = performance.now();
      for (const [id, callback] of [...frames]) if (frames.delete(id)) callback(now);
      for (const [id, timer] of [...intervals])
        if (intervals.has(id) && timer.next <= now) {
          timer.next = now + timer.interval;
          timer.callback(...timer.args);
        }
      return;
    }
    if (type === 'blur' || type === 'focus') {
      document.hidden = type === 'blur';
      document.visibilityState = document.hidden ? 'hidden' : 'visible';
      document.dispatchEvent({ type: 'visibilitychange' });
      window.dispatchEvent({ type: document.hidden ? 'pagehide' : 'pageshow' });
    }
    if (type === 'pointerdown') navigator.userActivation.hasBeenActive = true;
    window.dispatchEvent({ ...detail, type });
  };
  Object.assign(hostPorts, { document, createCanvas, audio: player.mixer, events: { emit } });
  return window;
}
