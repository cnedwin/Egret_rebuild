// SPDX-License-Identifier: Apache-2.0
/**
 * Functions that `compare` runs inside a page. Each is sent as text, so it uses nothing outside itself.
 */

/**
 * Runs before the page's own scripts and gives it a clock that only `__compare.step` moves. A frame begins once every
 * load has ended, so a load takes no time, and two runs of a game see the same time, the same random numbers and the
 * same order of events. Sound is noted and not played.
 */
export function controlPage({ seed, epoch, storage }) {
  const realNow = performance.now.bind(performance),
    real = {
      setTimeout: setTimeout.bind(window),
      clearTimeout: clearTimeout.bind(window),
      requestAnimationFrame: requestAnimationFrame.bind(window),
      performance: { now: realNow }
    };
  let now = 0,
    lastId = 1000000,
    random = seed >>> 0;
  const timers = new Map(),
    frames = new Map(),
    sounds = [];

  Math.random = () => {
    random = (random + 0x6d2b79f5) >>> 0;
    let t = random;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const later = (run, ms, args, every) => {
    timers.set(++lastId, { at: now + Math.max(1, Number(ms) || 0), run, args, every });
    return lastId;
  };
  window.setTimeout = (run, ms, ...args) => later(run, ms, args);
  window.setInterval = (run, ms, ...args) => later(run, ms, args, Math.max(1, Number(ms) || 0));
  window.clearTimeout = window.clearInterval = id => void timers.delete(id);
  window.requestAnimationFrame = run => {
    frames.set(++lastId, run);
    return lastId;
  };
  window.cancelAnimationFrame = id => void frames.delete(id);
  performance.now = () => now;
  const RealDate = Date;
  function PageDate(...args) {
    if (!new.target) return new RealDate(epoch + now).toString();
    return Reflect.construct(RealDate, args.length ? args : [epoch + now], new.target);
  }
  PageDate.prototype = RealDate.prototype;
  PageDate.prototype.constructor = PageDate;
  PageDate.now = () => Math.floor(epoch + now);
  PageDate.parse = RealDate.parse;
  PageDate.UTC = RealDate.UTC;
  window.Date = PageDate;

  // Loads that have not ended. One that never ends stops counting after a while.
  let loading = 0;
  function hold(limit = 6000) {
    let held = true;
    loading++;
    const end = () => {
      if (held) loading--;
      held = false;
    };
    real.setTimeout(end, limit);
    return end;
  }
  const until = (target, names, limit) => {
    const end = hold(limit);
    for (const name of names) target.addEventListener(name, end, { once: true });
    return end;
  };
  const wrap = (owner, name, make) => {
    if (typeof owner?.[name] === 'function') owner[name] = make(owner[name]);
  };
  const promised = original =>
    function (...args) {
      const end = hold(),
        made = original.apply(this, args);
      made?.then?.(end, end);
      return made;
    };
  wrap(XMLHttpRequest.prototype, 'send', send => {
    return function (...args) {
      const end = until(this, ['loadend']);
      try {
        return send.apply(this, args);
      } catch (error) {
        end();
        throw error;
      }
    };
  });
  wrap(window, 'fetch', original => promised(original).bind(window));
  for (const name of ['arrayBuffer', 'json', 'text', 'blob']) wrap(Response.prototype, name, promised);
  wrap(window, 'createImageBitmap', original => promised(original).bind(window));
  wrap(HTMLImageElement.prototype, 'decode', promised);
  for (const { prototype } of [HTMLImageElement, HTMLScriptElement]) {
    const src = Object.getOwnPropertyDescriptor(prototype, 'src');
    Object.defineProperty(prototype, 'src', {
      ...src,
      set(value) {
        if (value) until(this, ['load', 'error']);
        src.set.call(this, value);
      }
    });
  }
  wrap(window.FontFace?.prototype, 'load', promised);
  if (window.WebSocket) {
    wrap(WebSocket.prototype, 'send', send => {
      return function (...args) {
        until(this, ['message', 'close', 'error'], 400);
        return send.apply(this, args);
      };
    });
    const dialled = new Map();
    window.WebSocket = new Proxy(WebSocket, {
      construct(target, args, made) {
        const socket = Reflect.construct(target, args, made),
          times = (dialled.get(socket.url) ?? 0) + 1;
        dialled.set(socket.url, times);
        // A game without its server dials again and again. No frame would ever begin.
        if (times <= 3) until(socket, ['open', 'close', 'error']);
        return socket;
      }
    });
  }

  // Sound keeps the page's time: it ends when its length has passed, whether or not this computer can play it.
  const note = (name, loop, volume) => sounds.push([Math.round(now), name, loop, Math.round(volume * 100) / 100]);
  const Player = window.HTMLAudioElement?.prototype;
  if (Player) {
    const players = new WeakMap(),
      whole = ['canplaythrough', 'error'];
    const stateOf = audio => {
      let state = players.get(audio);
      if (!state) players.set(audio, (state = { from: 0, position: 0, playing: false, timer: 0 }));
      return state;
    };
    const positionOf = (audio, state) =>
      state.position + (state.playing ? ((now - state.from) / 1000) * (audio.playbackRate || 1) : 0);
    const endLater = (audio, state) => {
      timers.delete(state.timer);
      if (!state.playing || audio.loop || !Number.isFinite(audio.duration)) return;
      const left = ((audio.duration - positionOf(audio, state)) * 1000) / (audio.playbackRate || 1);
      state.timer = later(() => {
        state.position = audio.duration;
        state.playing = false;
        audio.dispatchEvent(new Event('ended'));
      }, left);
    };
    const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src'),
      load = HTMLMediaElement.prototype.load;
    window.Audio = new Proxy(Audio, {
      construct(target, args, made) {
        const audio = Reflect.construct(target, args, made);
        if (args[0]) until(audio, whole);
        return audio;
      }
    });
    Player.load = function () {
      if (this.src) until(this, whole);
      return load.call(this);
    };
    Player.play = function () {
      const state = stateOf(this);
      if (state.playing) return Promise.resolve();
      if (state.position >= this.duration) state.position = 0;
      state.playing = true;
      state.from = now;
      note(decodeURIComponent((this.currentSrc || this.src).split('/').pop()), this.loop, this.volume);
      if (Number.isFinite(this.duration)) endLater(this, state);
      else {
        // A copy of a player loads again. Its length counts from the moment it was asked to play.
        const end = until(this, ['error']);
        const told = () => {
          if (!Number.isFinite(this.duration)) return;
          this.removeEventListener('durationchange', told);
          end();
          endLater(this, state);
        };
        this.addEventListener('durationchange', told);
      }
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    };
    Player.pause = function () {
      const state = stateOf(this);
      if (!state.playing) return;
      state.position = positionOf(this, state);
      state.playing = false;
      timers.delete(state.timer);
      this.dispatchEvent(new Event('pause'));
    };
    Object.defineProperties(Player, {
      src: {
        ...src,
        set: function (value) {
          if (value) until(this, whole);
          src.set.call(this, value);
        }
      },
      // The browser would play it in real time.
      autoplay: { configurable: true, get: () => false, set() {} },
      paused: {
        configurable: true,
        get: function () {
          return !stateOf(this).playing;
        }
      },
      ended: {
        configurable: true,
        get: function () {
          const state = stateOf(this);
          return !state.playing && state.position > 0 && state.position >= this.duration;
        }
      },
      currentTime: {
        configurable: true,
        get: function () {
          return positionOf(this, stateOf(this));
        },
        set: function (value) {
          const state = stateOf(this);
          state.position = Number(value) || 0;
          state.from = now;
          endLater(this, state);
        }
      }
    });
  }
  const AudioContexts = [window.AudioContext, window.webkitAudioContext].filter(Boolean);
  if (AudioContexts.length) {
    wrap(BaseAudioContext.prototype, 'decodeAudioData', original => {
      return function (data, done, failed) {
        const end = hold();
        const made = original.call(
          this,
          data,
          buffer => {
            end();
            done?.(buffer);
          },
          error => {
            end();
            failed?.(error);
          }
        );
        made?.then?.(end, end);
        return made;
      };
    });
    const nodes = new WeakMap();
    const finish = node => {
      timers.delete(nodes.get(node));
      nodes.delete(node);
      node.dispatchEvent(new Event('ended'));
    };
    AudioBufferSourceNode.prototype.start = function (_when, offset = 0) {
      const length = this.buffer?.duration ?? 0;
      note(`${Math.round(length * 1000)} ms`, this.loop, 1);
      if (this.loop) nodes.set(this, 0);
      else
        nodes.set(
          this,
          later(() => finish(this), ((length - offset) * 1000) / (this.playbackRate?.value || 1))
        );
    };
    AudioBufferSourceNode.prototype.stop = function () {
      if (!nodes.has(this)) return;
      timers.delete(nodes.get(this));
      nodes.set(
        this,
        later(() => finish(this), 1)
      );
    };
  }

  const turn = new MessageChannel(),
    waiting = [];
  turn.port1.onmessage = () => waiting.shift()?.();
  const breathe = () => new Promise(resolve => (waiting.push(resolve), turn.port2.postMessage(0)));
  // Egret 7 starts while the game already runs. For a comparison its start is one more load.
  const starting = () => window.egret7?.stage && window.egret7.status.state === 'loading';
  let patience = 20000;
  async function idle() {
    const from = realNow();
    do await breathe();
    while ((loading > 0 || starting()) && realNow() - from < patience);
    // A game that always loads something is not worth the wait a second time.
    if (loading > 0 && realNow() - from >= patience) patience = 100;
    await breathe();
  }
  function run(callback, ...args) {
    try {
      if (typeof callback === 'function') callback(...args);
      else (0, eval)(callback);
    } catch (error) {
      reportError(error);
    }
  }
  async function step(count) {
    for (let i = 0; i < count; i++) {
      await idle();
      now += 1000 / 60;
      for (;;) {
        let due;
        for (const [id, timer] of timers)
          if (timer.at <= now && (due === undefined || timer.at < timers.get(due).at)) due = id;
        if (due === undefined) break;
        const timer = timers.get(due);
        if (timer.every) timer.at += timer.every;
        else timers.delete(due);
        run(timer.run, ...(timer.args ?? []));
      }
      const asked = [...frames.values()];
      frames.clear();
      for (const callback of asked) run(callback, now);
    }
    await idle();
  }
  if (storage) for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
  window.open = () => null;
  window.__compare = {
    step,
    real,
    sounds,
    get now() {
      return now;
    },
    /** Waits until the browser shows what was last drawn. */
    async settle() {
      await window.egret7?.flush?.();
      await new Promise(resolve => real.requestAnimationFrame(() => real.requestAnimationFrame(resolve)));
    }
  };
}

/** What a player could press or drag now, with where it is in the page. Only what is on top there counts. */
export function findTargets() {
  const player = document.querySelector('.egret-player')?.['egret-player'];
  const stage = player?.stage ?? player?.player?.stage;
  const canvas = document.querySelector('.egret-player canvas');
  if (!stage || !canvas) return [];
  const box = canvas.getBoundingClientRect(),
    found = [],
    scrollers = ['eui.Scroller', 'egret.ScrollView'];
  // A page may turn the stage a quarter to fit the screen. The tour leaves such a page to a steps file.
  if (stage.stageWidth > stage.stageHeight !== box.width > box.height && box.width !== box.height) return [];
  const listens = object =>
    ['touchTap', 'touchBegin', 'touchEnd', 'change'].some(name => object.hasEventListener(name)) ||
    ['eui.Button', 'eui.ItemRenderer'].some(name => egret.is(object, name));
  const wordsOf = object => {
    const words = object.label ?? object.text ?? object.labelDisplay?.text;
    return typeof words === 'string' && words ? words.slice(0, 12) : object.name || '';
  };
  const place = (object, kind, name, reach) => {
    const { x, y } = object.localToGlobal(object.width / 2, object.height / 2);
    if (!(x > 0 && y > 0 && x < stage.stageWidth && y < stage.stageHeight)) return;
    let under = stage.$hitTest(x, y);
    while (under && under !== object) under = under.parent;
    if (!under) return;
    found.push({
      kind,
      name,
      label: (egret.getQualifiedClassName(object).split('.').pop() + ' ' + wordsOf(object)).trim(),
      x: Math.round(box.left + (x * box.width) / stage.stageWidth),
      y: Math.round(box.top + (y * box.height) / stage.stageHeight),
      ...(reach && { reach })
    });
  };
  (function visit(object, path, reachable) {
    if (found.length >= 200 || (object !== stage && (!object.visible || object.alpha === 0))) return;
    const name = path + '/' + egret.getQualifiedClassName(object) + ':' + (object.name || '') + ':' + wordsOf(object);
    if (reachable && object !== stage && object.width > 0 && object.height > 0) {
      if (scrollers.some(type => egret.is(object, type))) {
        const across = (object.viewport?.contentWidth ?? 0) > object.width;
        place(object, 'drag', name, across ? { x: -140, y: 0 } : { x: 0, y: -140 });
      } else if (object.touchEnabled && listens(object)) place(object, 'tap', name);
    }
    const children = object.$children;
    if (children) for (const child of children) visit(child, name, reachable && object.touchChildren !== false);
  })(stage, '', true);
  return found;
}

/** Where the middle of a display object is in the page. `source` is a function that gives the object. */
export function centerOf(source) {
  const object = (0, eval)('(' + source + ')')();
  if (!object?.stage) throw new Error('No object on the stage to press: ' + source);
  const { x, y } = object.localToGlobal(object.width / 2, object.height / 2),
    { stageWidth, stageHeight } = object.stage,
    box = document.querySelector('.egret-player canvas').getBoundingClientRect();
  return { x: box.left + (x * box.width) / stageWidth, y: box.top + (y * box.height) / stageHeight };
}
