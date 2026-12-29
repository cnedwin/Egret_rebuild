// SPDX-License-Identifier: Apache-2.0
/**
 * Functions that `compare` runs inside a page. Each is sent as text, so it uses nothing outside itself.
 */

/**
 * Runs before the page's own scripts and gives it a clock that only `__compare.step` moves. A frame begins once every
 * load has ended, so a load takes no time, and two runs of a game see the same time, the same random numbers and the
 * same order of events. Sound is noted and not played.
 *
 * With `isFine` the page hears the fractions of its clock. An engine that counts its frames by dividing the time by the
 * length of one leaves out every third of them where the clock only tells whole milliseconds. A ten millionth more keeps
 * such a division from ending just below the next whole number.
 */
export function controlPage({ seed, epoch, storage, online, isFine = false }) {
  const realNow = performance.now.bind(performance),
    real = {
      setTimeout: setTimeout.bind(window),
      clearTimeout: clearTimeout.bind(window),
      requestAnimationFrame: requestAnimationFrame.bind(window),
      performance: { now: realNow }
    };
  let now = 0,
    /** The same with its fractions. Egret 5 goes by whole milliseconds, so that is what every page here is told. */
    exact = 0,
    lastId = 1000000,
    random = seed >>> 0,
    /** How often a page of this game has met the other one. */
    meetings = 0;
  // What `leave` wrote before this page was loaded anew. What the game saved until then is not replaced.
  try {
    const before = JSON.parse(sessionStorage.getItem('__compare'));
    sessionStorage.removeItem('__compare');
    if (before) {
      ({ epoch, random, meetings } = before);
      storage = null;
    }
  } catch {
    // A page without storage of its own.
  }
  const timers = new Map(),
    frames = new Map(),
    sounds = [];
  let met = false;

  Math.random = () => {
    random = (random + 0x6d2b79f5) >>> 0;
    let t = random;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // A browser drops what is less than a millisecond: 33.8 waits as long as 33.
  const wait = ms => Math.max(1, ms | 0);
  const later = (run, ms, args, every) => {
    timers.set(++lastId, { at: now + wait(ms), run, args, every });
    return lastId;
  };
  window.setTimeout = (run, ms, ...args) => later(run, ms, args);
  window.setInterval = (run, ms, ...args) => later(run, ms, args, wait(ms));
  window.clearTimeout = window.clearInterval = id => void timers.delete(id);
  window.requestAnimationFrame = run => {
    frames.set(++lastId, run);
    return lastId;
  };
  window.cancelAnimationFrame = id => void frames.delete(id);
  const told = () => (isFine ? exact * (1 + 1e-7) : now);
  performance.now = told;
  // Both count from here, so that their milliseconds end at the same moments.
  Object.defineProperty(performance, 'timeOrigin', { get: () => epoch, configurable: true });
  const RealDate = Date,
    // A number this large is off by up to 0.0002 milliseconds, and a whole one would lose a millisecond.
    today = () => Math.floor(epoch + now + 0.001);
  function PageDate(...args) {
    if (!new.target) return new RealDate(today()).toString();
    return Reflect.construct(RealDate, args.length ? args : [today()], new.target);
  }
  PageDate.prototype = RealDate.prototype;
  PageDate.prototype.constructor = PageDate;
  PageDate.now = today;
  PageDate.parse = RealDate.parse;
  PageDate.UTC = RealDate.UTC;
  window.Date = PageDate;

  // Loads that have not ended, and when one last began or ended.
  const loads = new Set();
  let moved = 0;
  function hold(limit) {
    const load = {};
    loads.add(load);
    moved = realNow();
    const end = () => {
      if (loads.delete(load)) moved = realNow();
    };
    if (limit) real.setTimeout(end, limit);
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
  // Requests and pictures end in the order they began. The network and the decoders would end them in another each time.
  const queue = [];
  let busy = false;
  function next() {
    const start = queue.shift();
    busy = start !== undefined;
    start?.();
  }
  /** Starts a load once those before it have ended. `start` gets the function to call when this one has. */
  function inTurn(start) {
    const end = hold();
    queue.push(() => {
      let ended = false;
      const finish = () => {
        if (ended) return;
        ended = true;
        end();
        next();
      };
      real.setTimeout(finish, 10000);
      start(finish);
    });
    if (!busy) next();
  }
  const waitingSends = new WeakMap(),
    openSends = new WeakMap(),
    { open: openRequest, abort: abortRequest } = XMLHttpRequest.prototype,
    immediate = new WeakSet();
  XMLHttpRequest.prototype.open = function (...args) {
    waitingSends.delete(this);
    // A request opened again while its answer is read says nothing more about the first one.
    openSends.get(this)?.();
    if (args.length > 2 && !args[2]) immediate.add(this);
    else immediate.delete(this);
    return openRequest.apply(this, args);
  };
  XMLHttpRequest.prototype.abort = function () {
    waitingSends.delete(this);
    return abortRequest.call(this);
  };
  wrap(XMLHttpRequest.prototype, 'send', send => {
    return function (...args) {
      if (immediate.has(this) || this.readyState !== 1 || waitingSends.has(this)) return send.apply(this, args);
      const ticket = {};
      waitingSends.set(this, ticket);
      inTurn(finish => {
        if (waitingSends.get(this) !== ticket) return finish();
        waitingSends.delete(this);
        openSends.set(this, finish);
        this.addEventListener('loadend', finish, { once: true });
        send.apply(this, args);
      });
    };
  });
  wrap(window, 'fetch', original => promised(original).bind(window));
  for (const name of ['arrayBuffer', 'json', 'text', 'blob']) wrap(Response.prototype, name, promised);
  wrap(window, 'createImageBitmap', original => promised(original).bind(window));
  wrap(HTMLImageElement.prototype, 'decode', promised);
  const scriptSource = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src'),
    imageSource = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'),
    imageComplete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete'),
    waitingSources = new WeakMap();
  Object.defineProperty(HTMLImageElement.prototype, 'complete', {
    ...imageComplete,
    get() {
      return !waitingSources.has(this) && imageComplete.get.call(this);
    }
  });
  Object.defineProperty(HTMLScriptElement.prototype, 'src', {
    ...scriptSource,
    set(value) {
      if (value) until(this, ['load', 'error']);
      scriptSource.set.call(this, value);
    }
  });
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...imageSource,
    get() {
      return waitingSources.get(this)?.address ?? imageSource.get.call(this);
    },
    set(value) {
      waitingSources.delete(this);
      if (!value) return imageSource.set.call(this, value);
      let address = String(value);
      try {
        address = new URL(address, document.baseURI).href;
      } catch {
        // The browser keeps an address it cannot read as it was written.
      }
      const ticket = { address };
      waitingSources.set(this, ticket);
      inTurn(finish => {
        if (waitingSources.get(this) !== ticket) return finish();
        waitingSources.delete(this);
        for (const name of ['load', 'error']) this.addEventListener(name, finish, { once: true });
        imageSource.set.call(this, value);
      });
    }
  });
  wrap(window.FontFace?.prototype, 'load', promised);
  if (window.WebSocket) {
    wrap(WebSocket.prototype, 'send', send => {
      return function (...args) {
        until(this, ['message', 'close', 'error'], 400);
        return send.apply(this, args);
      };
    });
    /** A connection to a server that is out of reach. It fails in the page's time, however often a game tries again. */
    const lost = url => {
      const socket = Object.setPrototypeOf(new EventTarget(), WebSocket.prototype);
      let readyState = 0;
      const tell = event => {
        socket['on' + event.type]?.(event);
        socket.dispatchEvent(event);
      };
      const fail = () => {
        if (readyState === 3) return;
        readyState = 3;
        tell(new Event('error'));
        tell(new CloseEvent('close', { code: 1006 }));
      };
      Object.defineProperties(socket, {
        url: { value: url },
        readyState: { get: () => readyState },
        bufferedAmount: { value: 0 },
        extensions: { value: '' },
        protocol: { value: '' },
        send: {
          value() {
            if (readyState === 0) throw new DOMException('Still in CONNECTING state.', 'InvalidStateError');
          }
        },
        close: {
          value() {
            if (readyState === 0) readyState = 2;
          }
        }
      });
      for (const name of ['binaryType', 'onopen', 'onmessage', 'onerror', 'onclose'])
        Object.defineProperty(socket, name, { value: name === 'binaryType' ? 'blob' : null, writable: true });
      later(fail, 20);
      return socket;
    };
    const dialled = new Map();
    window.WebSocket = new Proxy(WebSocket, {
      construct(target, args, made) {
        let url;
        try {
          url = new URL(args[0], location.href);
        } catch {
          // The browser's own socket says what is wrong with the address.
        }
        // A server on this computer is no outside world: the steps may have brought one.
        if (!online && url && url.hostname !== '127.0.0.1') return lost(url.href.replace(/^http/, 'ws'));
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
  const note = (name, loop, volume, wait = 0) => {
    const row = [Math.round(now + wait), name, loop, Math.round(volume * 100) / 100];
    sounds.push(row);
    return row;
  };
  const fileName = address => {
    const name = address.split('/').pop();
    try {
      return decodeURIComponent(name);
    } catch {
      return name; // Such as `50%.mp3`.
    }
  };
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
      note(fileName(this.currentSrc || this.src), this.loop, this.volume);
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
  // Physics and skeletons may come as a module that the browser compiles in its own time.
  for (const name of ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming'])
    wrap(window.WebAssembly, name, promised);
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
    // A game reads from the clock of a context how far its music is, so that clock moves with the page as well.
    const clocks = new WeakMap(),
      clockOf = context => {
        if (!clocks.has(context)) clocks.set(context, { time: 0, from: now, runs: true });
        return clocks.get(context);
      },
      timeOf = ({ time, from, runs }) => time + (runs ? (now - from) / 1000 : 0);
    for (const { prototype } of new Set(AudioContexts)) {
      Object.defineProperty(prototype, 'currentTime', {
        configurable: true,
        get: function () {
          return timeOf(clockOf(this));
        }
      });
      for (const [name, runs] of Object.entries({ suspend: false, close: false, resume: true }))
        wrap(prototype, name, original => {
          return function () {
            const clock = clockOf(this);
            Object.assign(clock, { time: timeOf(clock), from: now, runs });
            return original.call(this);
          };
        });
    }
    const playing = new WeakMap(),
      Memory = window.OfflineAudioContext,
      // A context that draws sound into memory has a time of its own, and nobody hears it.
      isMemory = ({ context }) => Memory !== undefined && context instanceof Memory,
      /** Milliseconds from now to a moment of a context. */
      leftTo = ({ context }, moment) => Math.max(0, (moment - context.currentTime) * 1000);
    const finish = node => {
      playing.delete(node);
      node.dispatchEvent(new Event('ended'));
    };
    /** What sounds from a moment on, for so many seconds or until it is stopped. */
    const begin = (node, name, when, seconds) => {
      const wait = leftTo(node, when),
        length = wait + seconds * 1000,
        row = note(name, seconds === Infinity, 1, wait);
      const timer = seconds === Infinity ? 0 : later(() => finish(node), length);
      playing.set(node, { row, timer, began: now, from: now + wait, to: now + length });
    };
    const end = (node, when) => {
      const one = playing.get(node),
        to = now + leftTo(node, when);
      if (!one || to >= one.to) return;
      timers.delete(one.timer);
      Object.assign(one, { to, timer: later(() => finish(node), to - now) });
      // It was told at once when it ends, so it never goes round.
      if (one.began === now) Object.assign(one.row, { 2: false, 4: (to - one.from) / 1000 });
    };
    wrap(window.AudioBufferSourceNode?.prototype, 'start', original => {
      return function (when = 0, offset = 0, most = Infinity) {
        if (isMemory(this)) return original.apply(this, arguments);
        const length = this.buffer?.duration ?? 0,
          seconds = Math.min(this.loop ? Infinity : length - offset, most) / (this.playbackRate?.value || 1);
        begin(this, `${Math.round(length * 1000)} ms`, when, seconds);
      };
    });
    wrap(window.OscillatorNode?.prototype, 'start', original => {
      return function (when = 0) {
        if (isMemory(this)) return original.call(this, when);
        begin(this, `${this.type} ${Math.round(this.frequency.value)} Hz`, when, Infinity);
      };
    });
    for (const kind of [window.AudioBufferSourceNode, window.OscillatorNode])
      wrap(kind?.prototype, 'stop', original => {
        return function (when = 0) {
          if (isMemory(this)) return original.call(this, when);
          end(this, when);
        };
      });
    wrap(Memory?.prototype, 'startRendering', promised);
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
    let still;
    do {
      await breathe();
      still = realNow() - Math.max(from, moved);
    } while ((loads.size || starting()) && still < patience);
    if (still >= patience) {
      // What has not moved by now never will. A game that always waits for something is worth less time from then on.
      loads.clear();
      patience = Math.max(100, patience / 6);
    }
    await breathe();
  }
  /**
   * The graphics device works in real time as well. A frame it had no room for is drawn before the clock goes on, or a
   * slow device would leave out what a fast one shows.
   */
  async function drawn() {
    const shown = window.egret7?.flush?.();
    if (shown === undefined) return;
    let timer;
    const isLate = await Promise.race([
      shown.then(() => false),
      new Promise(resolve => {
        timer = real.setTimeout(() => resolve(true), patience);
      })
    ]);
    real.clearTimeout(timer);
    if (isLate) patience = Math.max(100, patience / 6);
  }
  function run(callback, ...args) {
    try {
      if (typeof callback === 'function') callback(...args);
      else (0, eval)(callback);
    } catch (error) {
      reportError(error);
    }
  }
  // A game may load its page anew by itself, as a button that says "try again" does. That would end the page in the
  // middle of a step, so it stays until the frame is over, and `step` says where it wants to go.
  let leaves = null;
  if (window.top === window)
    window.navigation?.addEventListener('navigate', event => {
      if (!event.cancelable || event.destination.sameDocument || typeof event.downloadRequest === 'string') return;
      event.preventDefault();
      leaves = event.destination.url;
    });
  // Transitions and animations of the page's own styles keep the page's time as well.
  const began = new WeakMap();
  function moveStyles() {
    for (const animation of document.getAnimations()) {
      if (animation.timeline !== document.timeline) continue;
      if (!began.has(animation)) {
        began.set(animation, now);
        animation.pause();
      }
      const age = now - began.get(animation);
      if (age < animation.effect.getComputedTiming().endTime) animation.currentTime = age;
      else animation.finish();
    }
  }
  /** Lets so many frames go by, each as long as those of a screen unless told otherwise. If the page wants to leave, it says where to, and how many of them are left. */
  async function step(count, length = 1000 / 60) {
    let left = count;
    while (left > 0 && leaves === null) {
      left--;
      await idle();
      await drawn();
      exact += length;
      now = Math.floor(exact + 0.001);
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
      for (const callback of asked) run(callback, told());
      moveStyles();
      for (const look of window.__compare.after)
        try {
          look();
        } catch {
          // Whoever looks on may ask an object of the game for something that it cannot tell. The game goes on.
        }
    }
    await idle();
    if (leaves === null) return undefined;
    const to = leaves;
    leaves = null;
    return { to, left };
  }
  if (storage) for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
  // The caret of a text field blinks in real time.
  const still = new CSSStyleSheet();
  still.replaceSync('* { caret-color: transparent !important }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
  window.open = () => null;
  window.__compare = {
    step,
    real,
    sounds,
    /** What looks at the page at the end of every frame. It changes nothing. */
    after: [],
    get now() {
      return now;
    },
    /**
     * The game shows what the steps waited for, for the first time since it was loaded. However many random numbers it
     * drew until then, both games draw the same ones now. Tells the time of day and which meeting this is, and nothing
     * when it was asked before.
     */
    meet() {
      if (met) return undefined;
      met = true;
      random = (seed ^ Math.imul(++meetings, 0x9e3779b9)) >>> 0;
      return { day: window.__compare.day, nth: meetings };
    },
    /**
     * What the clock is ahead of its whole milliseconds. It makes frames last 16, 17 and 17 of them in turn, and a finger
     * is faster by a sixteenth in a frame of 16, so that it throws a list farther.
     */
    get rest() {
      return exact - now;
    },
    set rest(given) {
      exact = now + given;
    },
    /** Where chance is now: whoever begins with the same number draws the same ones from there on. */
    get random() {
      return random;
    },
    set random(given) {
      random = given >>> 0;
    },
    /** The time of day, with its fractions. */
    get day() {
      return epoch + exact;
    },
    /**
     * Sets the time of day, and nothing that runs: a game that loads longer begins no later than the other one. From
     * here on the milliseconds of both games end at the same moments.
     */
    setDay(at) {
      const whole = Math.floor(at + 0.001);
      epoch = whole - now;
      exact = now + Math.max(0, at - whole);
    },
    /** Before the page is loaded anew: the time of day and the random numbers go on from here. */
    leave() {
      sessionStorage.setItem('__compare', JSON.stringify({ epoch: epoch + now, random, meetings }));
    },
    /** Before the window gets another size: `resized` settles once the page has heard of it. */
    expectResize() {
      window.__compare.resized = new Promise(resolve =>
        window.addEventListener('resize', () => resolve(), { once: true })
      );
    },
    /** Waits until the browser shows what was last drawn. */
    async settle() {
      await window.egret7?.flush?.();
      await new Promise(resolve => real.requestAnimationFrame(() => real.requestAnimationFrame(resolve)));
    }
  };
}

/**
 * Whether the stage has anything to draw now: `draws`, `empty`, or `none` without a stage. A page may show elements of
 * its own around a game that did not start or that stopped.
 */
export function stageState() {
  const player = document.querySelector('.egret-player')?.['egret-player'];
  const stage = player?.stage ?? player?.player?.stage;
  const holds = node => node && (node.renderCount > 0 || node.drawData?.length > 0 || Boolean(node.image));
  const draws = object =>
    object.visible && object.alpha > 0 && (holds(object.$renderNode) || (object.$children ?? []).some(draws));
  if (!stage) return 'none';
  // The stage itself warns when it is asked whether it is visible.
  return (stage.$children ?? []).some(draws) ? 'draws' : 'empty';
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
  // Scripts that another compiler wrote give their classes no name for Egret, which then takes a piece of the source.
  const classOf = object => {
    const own = Object.getPrototypeOf(object);
    return Object.hasOwn(own, '__class__') ? own.__class__ : own.constructor.name;
  };
  const wordsOf = object => {
    const words = object.label ?? object.text ?? object.labelDisplay?.text;
    return typeof words === 'string' && words ? words.slice(0, 12) : object.name || '';
  };
  const place = (object, kind, name, reach) => {
    const takesPress = ({ x, y }) => {
      if (!(x > 0 && y > 0 && x < stage.stageWidth && y < stage.stageHeight)) return false;
      let under = stage.$hitTest(x, y);
      while (under && under !== object) under = under.parent;
      return Boolean(under);
    };
    let at = object.localToGlobal(object.width / 2, object.height / 2);
    if (!takesPress(at)) {
      // A drawing may lie anywhere beside the corner of its object.
      const { x, y, width, height } = object.getBounds(undefined, false);
      at = object.localToGlobal(x + width / 2, y + height / 2);
      if (!takesPress(at)) return;
    }
    const { x, y } = at;
    found.push({
      kind,
      name,
      words: wordsOf(object),
      label: (classOf(object).split('.').pop() + ' ' + wordsOf(object)).trim(),
      x: Math.round(box.left + (x * box.width) / stage.stageWidth),
      y: Math.round(box.top + (y * box.height) / stage.stageHeight),
      ...(reach && { reach })
    });
  };
  (function visit(object, path, reachable) {
    if (found.length >= 200 || (object !== stage && (!object.visible || object.alpha === 0))) return;
    const name = path + '/' + classOf(object) + ':' + (object.name || '') + ':' + wordsOf(object);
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
