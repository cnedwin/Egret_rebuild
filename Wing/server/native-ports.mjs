// SPDX-License-Identifier: Apache-2.0
// Per-session Wing bindings. Game methods are lexically scoped in the compiled
// entry. No global object, prototype or native network service is modified.
import { nativeStems } from './native-stems.mjs';
import { createNativeAudio } from '@egret/native-audio';
import { copyImageData2DPixels } from '@egret/engine';
import * as codec from './native-codec.mjs';
import { awaits, CustomEvent, Event, EventTarget, events, fire, tell } from './native-events.mjs';
import { nativeNetwork, response } from './native-network.mjs';
import { createSenses } from './native-senses.mjs';
import { createSurface, canvasObservers, Path2D } from './native-surface.mjs';
import { unavailable, URL, URLSearchParams } from './native-url.mjs';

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

/** The bytes of a `data:` address, or undefined for any other address. */
function bytesIn(url) {
  const [, isBase64, data] = /^data:[^,]*?(;\s*base64)?,([^]*)$/i.exec(url) ?? [];
  if (data === undefined) return undefined;
  const text = data.includes('%') ? decodeURIComponent(data) : data;
  const bytes = isBase64 ? codec.bytesOf(text) : new codec.TextEncoder().encode(text);
  if (!bytes) throw new TypeError('The address holds no base64');
  return bytes;
}

/**
 * What every element of a page has. A native player shows none of them, for what a player of the game sees is its stage.
 */
function element(tag) {
  const attributes = new Map();
  const children = [];
  return {
    tagName: tag.toUpperCase(),
    id: '',
    className: '',
    parentElement: null,
    children,
    style: {
      cssText: '',
      setProperty(name, value) {
        this[name] = value;
      },
      removeProperty(name) {
        delete this[name];
      }
    },
    setAttribute(name, value) {
      attributes.set(name, String(value));
      if (name === 'src') this.src = value;
    },
    getAttribute: name => attributes.get(name) ?? null,
    hasAttribute: name => attributes.has(name),
    removeAttribute(name) {
      attributes.delete(name);
      if (name === 'src') this.src = '';
    },
    append(...items) {
      for (const item of items) {
        item.remove();
        item.parentElement = this;
        children.push(item);
      }
    },
    appendChild(item) {
      this.append(item);
      return item;
    },
    removeChild(item) {
      item.remove();
      return item;
    },
    contains(item) {
      while (item && item !== this) item = item.parentElement;
      return item === this;
    },
    remove() {
      const beside = this.parentElement?.children;
      if (beside) beside.splice(beside.indexOf(this), 1);
      this.parentElement = null;
    },
    focus() {},
    blur() {}
  };
}

function playback(host, pathFor, ranges) {
  // Every mixer that a game asks for is this one, and a game may ask for one with room for many sounds.
  const player = createNativeAudio(host, { buses: ['music', 'voice', 'sfx'], ranges, maxSounds: 4096 });
  const { mixer } = player;
  // A player with voices goes to any place in a file, at any speed.
  const { voices } = host.audio;
  // What plays through an element of its own, with what each does as time goes by.
  const active = new Map();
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
    // The mixer goes on for the next scene, so what this one suspended does not outlive it.
    const held = new Set();
    if (player.limitations.gamePause) {
      descriptors.suspend.value = (reason = 'game') => {
        mixer.suspend(reason);
        held.add(reason);
      };
      descriptors.resume.value = (reason = 'game') => {
        mixer.resume(reason);
        held.delete(reason);
      };
    } else {
      // A host that cannot suspend individual buses keeps its transport on
      // lifecycle events. Pause only the current music voice for game menus.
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
        for (const reason of held) mixer.resume(reason);
        held.clear();
      }
    };
  }
  const lengths = new Map();
  /** How long a file is and how many frames a second of it has. It is read once, and only for a game that needs it. */
  function lengthOf(path) {
    if (!lengths.has(path)) {
      const reading = mixer.stream(path).then(sound => {
        sound.release();
        return { seconds: sound.duration, rate: sound.sampleRate };
      });
      lengths.set(path, reading);
    }
    return lengths.get(path);
  }
  const READY = ['loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough'];
  class Audio {
    #file = { path: '', seconds: Number.NaN, rate: 0 };
    #id = 0;
    /** Each time that it begins or stops, so that what was begun before is known to be over. */
    #turn = 0;
    #isPlaying = false;
    /** Whether the player itself goes round and round, which it does with all of a file. */
    #goesRound = false;
    /** The second of the sound that is heard now, or with which it begins. */
    #at = 0;
    #gain = 1;
    #muted = false;
    #rate = 1;
    loop = false;
    constructor(url = '') {
      Object.assign(this, element('audio'), events());
      if (url) this.src = url;
    }
    get src() {
      return this.#file.path;
    }
    set src(url) {
      this.pause();
      this.#at = 0;
      const file = (this.#file = { path: '', seconds: Number.NaN, rate: 0 });
      if (!url) return;
      let problem;
      try {
        file.path = pathFor(url);
      } catch (error) {
        problem = error;
      }
      // A game says what it waits for after it has named the file.
      void Promise.resolve().then(async () => {
        try {
          if (problem) throw problem;
          if (this.#file === file && READY.some(type => awaits(this, type))) await this.#read();
        } catch (error) {
          if (this.#file === file) this.#fail(error);
        }
      });
    }
    load() {
      const { src } = this;
      this.src = src;
    }
    get duration() {
      if (this.#file.path) this.#read().catch(() => {});
      return this.#file.seconds;
    }
    async #read() {
      const file = this.#file;
      if (file.rate) return;
      const found = await lengthOf(file.path);
      if (file.rate) return;
      Object.assign(file, found);
      if (this.#file === file) for (const type of READY) fire(this, type);
    }
    #fail(error) {
      if (!host.signal.aborted) fire(this, 'error', { error, message: String(error?.message ?? error) });
    }
    get currentTime() {
      const place = this.#id && voices ? voices.position(this.#id) : -1;
      return place >= 0 ? place : this.#at;
    }
    set currentTime(seconds) {
      const wasPlaying = this.#isPlaying;
      this.#halt();
      this.#at = Math.max(0, Number(seconds) || 0);
      if (wasPlaying) this.play().catch(() => {});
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
    /** How fast it plays, from 0.25 to 4. The pitch follows, whatever a page would keep. */
    get playbackRate() {
      return this.#rate;
    }
    set playbackRate(value) {
      if (!Number.isFinite(value)) throw new TypeError('playbackRate is a number');
      this.#rate = value;
      if (this.#id && voices) voices.rate(this.#id, this.#speed);
    }
    get #speed() {
      return Math.max(0.25, Math.min(4, this.#rate));
    }
    get paused() {
      return !this.#isPlaying;
    }
    #halt() {
      if (this.#id) host.audio.stop(this.#id);
      this.#id = 0;
      this.#isPlaying = false;
      this.#turn++;
      active.delete(this);
    }
    pause() {
      if (!this.#isPlaying) return;
      this.#at = this.currentTime;
      this.#halt();
      fire(this, 'pause');
    }
    async play() {
      host.signal.throwIfAborted();
      if (this.#isPlaying) return;
      // That the file is missing was told when it was named.
      if (!this.#file.path) throw unavailable('The sound has no file in the package');
      this.#isPlaying = true;
      const turn = ++this.#turn;
      try {
        // Without its length a file is heard from its beginning.
        if (this.#at > 0) await this.#read().catch(() => {});
        if (this.#turn !== turn)
          throw Object.assign(new Error('The sound was stopped before it began'), { name: 'AbortError' });
        this.#begin();
      } catch (error) {
        if (this.#turn === turn) {
          this.#halt();
          this.#fail(error);
        }
        throw error;
      }
      fire(this, 'playing');
    }
    #begin() {
      const { path, seconds, rate } = this.#file,
        gain = this.#muted ? 0 : this.#gain;
      if (voices) {
        if (seconds) this.#at %= seconds;
        this.#goesRound = this.loop;
        this.#id = voices.play(path, { start: this.#at, loop: this.loop, gain, rate: this.#speed });
        voices.begin();
      } else {
        // An older player begins at a place in a WAV file alone. What begins there is heard to its end before it goes round.
        const first = /\.wav$/i.test(path) && rate ? Math.floor((this.#at % seconds) * rate) : 0;
        this.#at = first && first / rate;
        this.#goesRound = this.loop && !first;
        this.#id = host.audio.play(path, {
          ...(first && { first, count: Math.round(seconds * rate) - first }),
          loop: this.#goesRound,
          gain
        });
      }
      if (!this.#id) throw new Error('Cannot play packaged audio ' + path);
      active.set(this, passed => this.#step(passed));
    }
    #step(passed) {
      if (host.audio.alive(this.#id)) {
        this.#at += passed * (voices ? this.#speed : 1);
        if (this.loop && this.#at > this.#file.seconds) this.#at %= this.#file.seconds;
        return;
      }
      this.#at = 0;
      if (this.loop && !this.#goesRound) {
        this.#begin();
        return;
      }
      this.#halt();
      fire(this, 'ended');
    }
  }
  let heard = performance.now();
  const untick = host.audio.onTick(() => {
    const now = performance.now();
    // Nothing is heard of a game that is away.
    const passed = Math.min(0.25, Math.max(0, now - heard) / 1000);
    heard = now;
    for (const step of [...active.values()]) step(passed);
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
  const stage = {
    get width() {
      return hostPorts.canvas?.clientWidth ?? width;
    },
    get height() {
      return hostPorts.canvas?.clientHeight ?? height;
    }
  };
  const paths = new Map(Object.entries(assets));
  // Only the compiler's private part table can name an additional native text asset.
  const bonesTextParts = new Map(Object.entries(boot.bonesTextParts ?? {}).map(([file, parts]) => [file, [...parts]]));
  for (const path of Object.values(assets)) paths.set(path, path);
  const pathFor = input => {
    const { host: server, pathname } = new URL(input);
    if (server) throw unavailable('A native game plays and shows the files of its package, not ' + input);
    const url = pathname.slice(1);
    const path = paths.get(url) ?? paths.get(decodeURIComponent(url));
    if (!path) throw new Error('Missing Wing asset: ' + url);
    return path;
  };
  const { player, Audio, audioClient } = playback(host, pathFor, ranges);
  // Load the declared bank before play() asks the mixer to decode its presets.
  // The native mixer checks exact PCM equality for every requested cue.
  await player.readBytes(ranges[0].path);
  const { signal } = host;
  const record =
    level =>
    (...args) => {
      if (!signal.aborted) services.state({ wingLog: { level, message: args.map(String).join(' ').slice(0, 1024) } });
    };
  const console = globalThis.console ?? {
    debug: record('debug'),
    info: record('info'),
    log: record('log'),
    warn: record('warn'),
    error: record('error')
  };
  const { WebSocket, request } = nativeNetwork({ network: services.network, signal, warn: text => console.warn(text) });
  let hasWarned = false;
  async function fetch(input, options = {}) {
    signal.throwIfAborted();
    if (options.signal?.aborted) throw options.signal.reason;
    const url = String(input);
    const held = bytesIn(url);
    if (held) return response({ url, arrayBuffer: async () => held.slice().buffer });
    if (/^https?:/i.test(url)) return request(url, options);
    if (options.method && options.method !== 'GET') throw unavailable('Native packaged assets are read-only');
    const name = new URL(url).pathname.slice(1);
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
    return response({ url: name, text, arrayBuffer });
  }
  /** `input` is a file as `blob()` gives it, or pixels: a canvas, an image or another of these. */
  async function createImageBitmap(input, x, y, width, height) {
    let image = input;
    if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
      const file = await host.images.decode(new Uint8Array(input), signal);
      image = { width: file.width, height: file.height, data: copyImageData2DPixels(file) };
      // The bitmap has the pixels from here on. A player that keeps them for its graphics card has no use for them.
      host.images.release?.(file);
    } else if (!input?.data) throw new TypeError('A bitmap is made of a picture that is there');
    if (width !== undefined) {
      const pen = createCanvas(width, height).getContext('2d');
      pen.drawImage(image, -x, -y);
      image = pen.canvas;
    }
    return {
      width: image.width,
      height: image.height,
      data: image === input ? image.data.slice() : image.data,
      close() {
        this.data = undefined;
      }
    };
  }
  class ImageData {
    constructor(data, width, height) {
      if (typeof data === 'number') [data, width, height] = [new Uint8ClampedArray(data * width * 4), data, width];
      height ??= data.length / 4 / width;
      if (!ArrayBuffer.isView(data) || !Number.isInteger(height) || data.length !== width * height * 4)
        throw new Error('Invalid Wing pixel buffer');
      Object.assign(this, { data, width, height });
    }
  }
  class Image {
    #pending;
    #url = '';
    naturalWidth = 0;
    naturalHeight = 0;
    complete = true;
    constructor(width = 0, height = 0) {
      Object.assign(this, element('img'), events(), { width, height });
    }
    set src(url) {
      this.#url = String(url);
      this.data = undefined;
      this.complete = !url;
      if (!url) {
        this.#pending = undefined;
        return;
      }
      const pending = fetch(url)
        .then(r => r.arrayBuffer())
        .then(createImageBitmap);
      this.#pending = pending;
      const over = (type, fields, detail) => {
        if (this.#pending !== pending || signal.aborted) return;
        Object.assign(this, fields, { complete: true });
        fire(this, type, detail);
      };
      pending.then(
        ({ width, height, data }) => over('load', { width, height, data, naturalWidth: width, naturalHeight: height }),
        error => over('error', {}, { error, message: String(error?.message ?? error) })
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

  /**
   * An error that nothing in the game catches stops what threw it alone, as in a page. The window hears of it, the log of
   * the player has it unless the game prevents that, and the game goes on.
   */
  function uncaught(error) {
    const message = String(error),
      event = new Event('error', { cancelable: true });
    Object.assign(event, { error, message, filename: '', lineno: 0, colno: 0, parts: [message, '', 0, 0, error] });
    if (window.dispatchEvent(event)) console.error(error);
  }
  /** What the player calls by itself, with nothing of the game around it. */
  const guarded =
    callback =>
    (...values) => {
      try {
        callback(...values);
      } catch (error) {
        uncaught(error);
      }
    };
  const setTimeout = (callback, ...rest) => globalThis.setTimeout(guarded(callback), ...rest);
  const queueMicrotask = callback => globalThis.queueMicrotask(guarded(callback));
  const frames = new Map(),
    intervals = new Map();
  let serial = 0;
  const requestAnimationFrame = callback => {
    frames.set(++serial, guarded(callback));
    return serial;
  };
  const cancelAnimationFrame = id => frames.delete(id);
  const setInterval = (callback, delay = 0, ...args) => {
    const interval = Math.max(1, Number(delay) || 0);
    intervals.set(++serial, { callback: guarded(callback), args, interval, next: performance.now() + interval });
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
  const location = new URL('/game.mjs');
  const canvases = canvasObservers(hostPorts.canvas, signal, uncaught);
  const createCanvas = (w, h) =>
    Object.assign(
      canvases.track(createSurface(host.raster, w, h, copyImageData2DPixels, hostPorts.measureText)),
      element('canvas'),
      events()
    );
  // The canvas of the game is an element of its page too. The session has given it its size and its events.
  if (hostPorts.canvas) for (const [name, value] of Object.entries(element('canvas'))) hostPorts.canvas[name] ??= value;
  /** An element that is as large as the page. */
  const whole = tag => ({
    ...element(tag),
    ...events(),
    get clientWidth() {
      return stage.width;
    },
    get clientHeight() {
      return stage.height;
    }
  });
  // What the page of a Wing game asks for. A game may ask for something else there, as it may in a page.
  const viewport = {
    ...element('meta'),
    name: 'viewport',
    get content() {
      return this.getAttribute('content');
    },
    set content(value) {
      this.setAttribute('content', value);
    }
  };
  viewport.content = 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover';
  const covers = () => /\bviewport-fit\s*=\s*cover\b/i.test(viewport.content);
  const querySelector = selector =>
    /^\s*meta\[name=(["']?)viewport\1\]\s*$/i.test(selector) && viewport.parentElement ? viewport : null;
  const document = {
    ...events(),
    baseURI: '/',
    readyState: 'complete',
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    documentElement: whole('html'),
    head: Object.assign(whole('head'), { querySelector }),
    body: whole('body'),
    createElement(tag) {
      const name = String(tag).toLowerCase();
      if (name === 'canvas') return createCanvas();
      if (name === 'img') return new Image();
      if (name === 'audio') return new Audio();
      if (name === 'link') return { ...element(name), ...events() };
      if (name === 'a')
        return {
          ...element(name),
          ...events(),
          click() {
            throw unavailable('A native player opens no address and saves no file of a link');
          }
        };
      throw unavailable('Native game cannot create an HTML ' + tag + ' element');
    },
    getElementById: id => document.body.children.find(item => item.id === id) ?? null,
    querySelector,
    querySelectorAll() {
      return [];
    }
  };
  document.head.append(viewport);
  const { append } = document.body;
  document.body.append = function (...items) {
    if (!hasWarned)
      console.warn('A native player shows the stage of the game alone. What is added to its page is not seen.');
    hasWarned = true;
    append.apply(this, items);
  };
  // The session says of every other name of the browser why a native game has none and what there is instead.
  const kit = { ...egret, play, play3d, createBrowserAudio: audioClient };
  // A desktop host has a mouse and a keyboard instead of a touch screen, so
  // games choose their desktop presentation and picture quality there.
  const desk = host?.keyboardAndMouse === true;
  const senses = createSenses(host, document);
  const navigator = {
    maxTouchPoints: desk ? 0 : 1,
    userActivation: { hasBeenActive: false },
    // A page that asks here whether it is on a phone, or on which, looks for these words.
    userAgent: `EgretPlayer (${desk ? 'Desktop' : [host?.platform, 'Mobile'].filter(Boolean).join('; ')})`,
    get language() {
      return navigator.languages[0];
    },
    get languages() {
      if (host?.languages?.length > 0) return host.languages;
      try {
        return [Intl.DateTimeFormat().resolvedOptions().locale || 'en'];
      } catch {
        // A script engine without the languages of the world, in a host that does not tell those of its system.
        return ['en'];
      }
    },
    onLine: services.network !== undefined,
    getGamepads: () => globalThis.navigator?.getGamepads?.() ?? [],
    ...senses.navigator
  };
  const held = new Map();
  /** Kept as long as the game is open, as in a page. */
  const sessionStorage = {
    get length() {
      return held.size;
    },
    key: at => [...held.keys()][at] ?? null,
    getItem: key => held.get(String(key)) ?? null,
    setItem: (key, value) => void held.set(String(key), String(value)),
    removeItem: key => void held.delete(String(key)),
    clear: () => held.clear()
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
    /** How many pixels of the display a unit of the stage takes: a canvas that the game makes this much larger is as sharp as it. */
    get devicePixelRatio() {
      const { width, clientWidth } = hostPorts.canvas ?? {};
      return width / clientWidth || 1;
    },
    document,
    navigator,
    localStorage: services.storage,
    sessionStorage,
    location,
    Event,
    CustomEvent,
    EventTarget,
    URL,
    URLSearchParams,
    WebSocket,
    Audio,
    HTMLAudioElement: Audio,
    Image,
    HTMLImageElement: Image,
    ImageData,
    Path2D,
    // Those of the player where its script engine has them.
    ...Object.fromEntries(
      ['TextEncoder', 'TextDecoder', 'atob', 'btoa'].map(name => [name, globalThis[name] ?? codec[name]])
    ),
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
    queueMicrotask,
    AbortController: globalThis.AbortController,
    structuredClone: globalThis.structuredClone ?? (value => copyState(value)),
    console,
    ...senses.window
  };
  Object.assign(window, { window, self: window, parent: window, top: window, globalThis: window });
  const emit = (type, event = new Event(type)) => {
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
      senses.update(window);
      return;
    }
    if (type === 'blur' || type === 'focus') {
      document.hidden = type === 'blur';
      document.visibilityState = document.hidden ? 'hidden' : 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event(document.hidden ? 'pagehide' : 'pageshow'));
      senses.show(window);
    }
    if (type === 'pointerdown') navigator.userActivation.hasBeenActive = true;
    if (captured !== event) tell(window, event, true);
    tell(window, event, false);
  };
  /** What happens to the canvas, before the canvas is told of it. */
  let captured;
  const capture = event => {
    captured = event;
    if (!signal.aborted) tell(window, event, true);
  };
  Object.assign(hostPorts, {
    document,
    navigator,
    createCanvas,
    covers,
    audio: player.mixer,
    events: { emit, capture }
  });
  return window;
}
