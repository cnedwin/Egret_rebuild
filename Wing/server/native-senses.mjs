// SPDX-License-Identifier: Apache-2.0
// What a native game has of its phone under the names of a page: the vibration, how it is held and moves, where it is,
// and a screen that stays awake. A player declares each that it has. A game finds no name of any other, as in a page
// that has none.
import { awaits, Event, EventTarget, fire } from './native-events.mjs';

const DEGREES = 180 / Math.PI;

/**
 * The angles of a page for a phone that this quaternion turns from the axes of the earth: x to the east, y to the north,
 * z up. They are those of R = Rz(alpha)·Rx(beta)·Ry(gamma), of which the last row is (-cosβ·sinγ, sinβ, cosβ·cosγ).
 */
export function anglesOf([x, y, z, w]) {
  // A turn that is smaller than a sensor can tell is none. It would make an angle of a phone that stands upright.
  const near = value => (Math.abs(value) < 1e-6 ? 0 : value);
  const r01 = near(2 * (x * y - z * w)),
    r11 = near(1 - 2 * (x * x + z * z)),
    r20 = near(2 * (x * z - y * w)),
    r21 = near(2 * (y * z + x * w)),
    r22 = near(1 - 2 * (x * x + y * y));
  // Gamma goes from -90 to 90, so its cosine is never below zero, and the sign of cosβ is the one of cosβ·cosγ. At -90,
  // where that is zero, it is the one of -cosβ·sinγ. It is zero itself in a phone that stands upright, where alpha and
  // gamma turn about one axis: a page gives the whole turn to alpha.
  const side = Math.sign(r22 || r20);
  const turn = (sin, cos) => Math.atan2(sin, cos) * DEGREES + 0;
  const alpha = side ? turn(-side * r01, side * r11) : turn(2 * (x * y + z * w), 1 - 2 * (y * y + z * z));
  const beta = turn(r21, side * Math.hypot(r20, r22));
  return { alpha: (alpha + 360) % 360, beta: beta < 180 ? beta : -180, gamma: turn(-side * r20, side * r22) };
}

export class DeviceOrientationEvent extends Event {
  constructor(type, { alpha = null, beta = null, gamma = null, absolute = false, ...options } = {}) {
    super(type, options);
    Object.assign(this, { alpha, beta, gamma, absolute });
  }
}
export class DeviceMotionEvent extends Event {
  constructor(
    type,
    { acceleration = null, accelerationIncludingGravity = null, rotationRate = null, interval = 0, ...options } = {}
  ) {
    super(type, options);
    Object.assign(this, { acceleration, accelerationIncludingGravity, rotationRate, interval });
  }
}

const [DENIED, UNAVAILABLE, TIMEOUT] = [1, 2, 3];
export class GeolocationPositionError {
  constructor(code, message) {
    Object.assign(this, { code, message });
  }
}
for (const owner of [GeolocationPositionError, GeolocationPositionError.prototype])
  Object.assign(owner, { PERMISSION_DENIED: DENIED, POSITION_UNAVAILABLE: UNAVAILABLE, TIMEOUT });

/** A pattern as a page takes it: 99 times of up to ten seconds, of which the last is no pause. */
export function vibrationPattern(pattern) {
  const times = typeof pattern === 'object' && pattern !== null ? [...pattern] : [pattern];
  const list = times.slice(0, 99).map(time => Math.min(time >>> 0, 10000));
  if (list.length % 2 === 0) list.pop();
  return list.some((time, at) => at % 2 === 0 && time > 0) ? list : [];
}

const why = error => String(error?.message ?? error);

/** An error of the game in one of its functions stops nothing else. The log of the player has it. */
function tell(listener, value) {
  try {
    listener?.(value);
  } catch (error) {
    if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
    else console.error(error);
  }
}

/**
 * A player refuses a question while it has too many others, and a platform while its developer has not enabled it. It is
 * asked again after half a second, and after twice as long each time from then on, up to 32 seconds: a page that asks at
 * once, and again at once, does nothing else any more.
 */
const again = failures => new Promise(done => setTimeout(done, 500 * 2 ** Math.min(failures, 6)));

/** Asks a player for one thing after another: it answers when it has a newer one than the last that it gave. */
function conversation(call, action) {
  let current;
  /** Asks this from now on, and without a question lets the player rest. `onLost` hears once why there is no answer. */
  return async (question, hear, onLost) => {
    current?.abort();
    const { signal } = (current = new AbortController());
    let after = 0,
      failures = 0;
    while (!signal.aborted)
      try {
        const answer = await call(action, question ? { ...question, after } : { stop: true }, signal);
        if (!question || signal.aborted) return;
        [after, failures] = [answer.at, 0];
        hear(answer);
      } catch (error) {
        if (signal.aborted) return;
        if (!failures) onLost?.(error);
        after = 0;
        await again(failures++);
      }
  };
}

function createMotion(call) {
  const ask = conversation(call, 'egret.motion');
  const axes = ([x, y, z]) => ({ x, y, z });
  let asked = '';
  /** The sensors work for a page that is seen and listens to them. */
  return (window, isHidden) => {
    const [orientation, motion] = ['deviceorientation', 'devicemotion'].map(type => !isHidden && awaits(window, type));
    const next = orientation || motion ? orientation + '/' + motion : '';
    if (next === asked) return;
    asked = next;
    const send = event => tell(() => window.dispatchEvent(event));
    ask(next && { orientation, motion }, ({ turned, acceleration, gravity, spin, interval }) => {
      if (turned) send(new DeviceOrientationEvent('deviceorientation', anglesOf(turned)));
      if (!gravity) return;
      // The browsers of phones give the turns about x, y and z in this order.
      const [alpha, beta, gamma] = (spin ?? []).map(speed => speed * DEGREES);
      send(
        new DeviceMotionEvent('devicemotion', {
          acceleration: acceleration ? axes(acceleration) : null,
          accelerationIncludingGravity: axes(gravity),
          rotationRate: spin ? { alpha, beta, gamma } : null,
          interval
        })
      );
    });
  };
}

/** The longest time that a page takes, which it also takes for none given. A timer knows none as long as this one. */
const FOREVER = 0xffffffff,
  LONGEST_TIMER = 0x7fffffff;
const timeOf = (value, otherwise) =>
  value === undefined ? otherwise : Math.min(Math.max(Math.trunc(Number(value)) || 0, 0), FOREVER);

function createGeolocation(call, document) {
  const ask = conversation(call, 'egret.location');
  const requests = new Map();
  let serial = 0,
    asked = '',
    latest,
    allowing;

  function positionOf({ latitude, longitude, accuracy, timestamp, ...given }) {
    const [altitude, altitudeAccuracy, heading, speed] = ['altitude', 'altitudeAccuracy', 'heading', 'speed'].map(
      name => given[name] ?? null
    );
    const coords = { latitude, longitude, accuracy, altitude, altitudeAccuracy, heading, speed };
    return { coords: { ...coords, toJSON: () => coords }, timestamp, toJSON: () => ({ coords, timestamp }) };
  }
  /** The time that a request has left goes by while the page is seen. That of the question to the player is no part of it. */
  function run(item) {
    if (item.timer !== undefined || !item.isWaiting || item.left > LONGEST_TIMER) return;
    item.since = performance.now();
    item.timer = setTimeout(() => fail(item, TIMEOUT, 'Timeout expired'), item.left);
  }
  function hold(item) {
    if (item.timer === undefined) return;
    clearTimeout(item.timer);
    item.timer = undefined;
    item.left = Math.max(0, item.left - (performance.now() - item.since));
  }
  function answer(item, listener, value) {
    hold(item);
    item.isWaiting = false;
    if (item.isOnce || value.code === DENIED) requests.delete(item.id);
    tell(listener, value);
  }
  function fail(item, code, message) {
    if (!requests.has(item.id)) return;
    answer(item, item.failure, new GeolocationPositionError(code, message));
    follow();
  }
  /** One conversation serves every request, and ends with the last. A fresh one begins it anew, for a place of now. */
  function follow(isFresh = false) {
    const open = [...requests.values()].filter(item => item.isAllowed);
    const next = document.hidden || open.length === 0 ? '' : open.some(item => item.isExact) ? 'exact' : 'near';
    if (next === asked && !(isFresh && next)) return;
    asked = next;
    ask(next && { highAccuracy: next === 'exact' }, hear, error => hear({ error: UNAVAILABLE, message: why(error) }));
  }
  function hear({ error, message = '', ...place }) {
    const open = [...requests.values()].filter(item => item.isAllowed);
    if (!error) latest = { position: positionOf(place), isExact: asked === 'exact' };
    for (const item of open) {
      if (error) fail(item, error, message);
      else if (requests.has(item.id)) answer(item, item.success, latest.position);
    }
    follow();
  }
  async function begin(item) {
    item.hasBegun = true;
    let isAllowed;
    try {
      // One question to the player for all that wait for its answer.
      allowing ??= call('egret.location', { permission: true }).finally(() => {
        allowing = undefined;
      });
      isAllowed = (await allowing).granted === true;
    } catch (error) {
      if (item.isWaiting) fail(item, UNAVAILABLE, why(error));
      await again(item.failures++);
      // A watch is still there after an error, and begins anew.
      item.hasBegun = false;
      if (requests.has(item.id) && !document.hidden) begin(item);
      return;
    }
    if (!requests.has(item.id)) return;
    if (!isAllowed) return fail(item, DENIED, 'User denied Geolocation');
    // While another waits, the phone looks for a place of now already. It would never find one for a game that asks more
    // often than that takes, if each of them began it anew.
    const isFresh = ![...requests.values()].some(other => other.isAllowed && other.isWaiting);
    item.isAllowed = true;
    const isKnown = latest?.position.timestamp > Date.now() - item.maximumAge && (latest.isExact || !item.isExact);
    if (isKnown) answer(item, item.success, latest.position);
    if (!requests.has(item.id)) return;
    if (!document.hidden) run(item);
    follow(isFresh);
  }
  function request(success, failure, options, isOnce) {
    if (typeof success !== 'function') throw new TypeError('A place needs a function that takes it');
    if (failure !== undefined && failure !== null && typeof failure !== 'function')
      throw new TypeError('An error of a place needs a function that takes it');
    const item = {
      id: ++serial,
      success,
      failure,
      isOnce,
      isWaiting: true,
      failures: 0,
      isExact: Boolean(options?.enableHighAccuracy),
      maximumAge: timeOf(options?.maximumAge, 0),
      left: timeOf(options?.timeout, FOREVER)
    };
    requests.set(item.id, item);
    // A page that is not seen asks its user for nothing.
    if (!document.hidden) begin(item);
    return item.id;
  }
  return {
    geolocation: {
      getCurrentPosition(success, failure, options) {
        request(success, failure, options, true);
      },
      watchPosition: (success, failure, options) => request(success, failure, options, false),
      clearWatch(id) {
        const item = requests.get(id);
        if (!item || item.isOnce) return;
        hold(item);
        requests.delete(id);
        follow();
      }
    },
    pause() {
      for (const item of requests.values()) hold(item);
      follow();
    },
    resume() {
      for (const item of [...requests.values()]) {
        if (!item.hasBegun) begin(item);
        else if (item.isAllowed) run(item);
      }
      follow();
    }
  };
}

/**
 * The `wakeLock` of a page for a screen that `turn(true)` keeps awake and `turn(false)` lets dim. As in a browser, a page
 * that is not seen has no lock, and loses those that it holds. It uses only what it is given: a mini-game has its text.
 */
export function createWakeLock({ document, turn, EventTarget, tell }) {
  const held = new Set();
  // With the questions that wait for an answer. The screen may dim once there is none of either.
  let wanted = 0;
  const leave = () => {
    if (--wanted === 0) turn(false).catch(() => {});
  };
  class WakeLockSentinel extends EventTarget {
    get type() {
      return 'screen';
    }
    get released() {
      return !held.has(this);
    }
    async release() {
      if (!held.delete(this)) return;
      leave();
      tell(this);
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) for (const lock of [...held]) lock.release();
  });
  return {
    async request(type = 'screen') {
      if (type !== 'screen') throw new TypeError("A wake lock is one of the 'screen'");
      const refusal = why => Object.assign(new Error('The screen may dim: ' + why), { name: 'NotAllowedError' });
      if (document.hidden) throw refusal('the game is not seen');
      wanted++;
      try {
        await turn(true);
        if (document.hidden) throw new Error('the game is not seen any more');
      } catch (error) {
        leave();
        throw refusal(error.message);
      }
      const lock = new WakeLockSentinel();
      lock.onrelease = null;
      held.add(lock);
      return lock;
    }
  };
}

/** What a player that declares its senses adds to the page of a game: names of `navigator` and of `window`. */
export function createSenses(host, document) {
  const has = name =>
    host?.sharedGameCapabilities?.includes('host.' + name) === true && typeof host.host?.call === 'function';
  // A game that has ended hears no more of what it asked, and of no error either.
  const call = async (action, value, signal) => {
    try {
      return await host.host.call(action, value, signal);
    } catch (error) {
      if (host.signal?.aborted) return new Promise(() => {});
      throw error;
    }
  };
  const navigator = {},
    window = {};
  if (has('vibrate'))
    navigator.vibrate = pattern => {
      const list = vibrationPattern(pattern);
      if (document.hidden) return false;
      call('egret.vibrate', { pattern: list }).catch(() => {});
      return true;
    };
  if (has('keepAwake'))
    navigator.wakeLock = createWakeLock({
      document,
      turn: on => call('egret.keepAwake', { on }),
      EventTarget,
      tell: lock => fire(lock, 'release')
    });
  const move = has('motion') ? createMotion(call) : undefined;
  if (move)
    Object.assign(window, {
      DeviceOrientationEvent,
      DeviceMotionEvent,
      ondeviceorientation: null,
      ondevicemotion: null
    });
  const place = has('location') ? createGeolocation(call, document) : undefined;
  if (place) {
    navigator.geolocation = place.geolocation;
    window.GeolocationPositionError = GeolocationPositionError;
  }
  return {
    navigator,
    window,
    /** Once a frame: what the game listens to by then. */
    update: page => move?.(page, document.hidden),
    /** The page is seen, or not any more. */
    show(page) {
      move?.(page, document.hidden);
      if (document.hidden) place?.pause();
      else place?.resume();
    }
  };
}
