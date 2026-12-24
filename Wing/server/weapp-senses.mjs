// SPDX-License-Identifier: Apache-2.0
// How a phone is held and moves, and where it is, for a WeChat or Douyin mini-game under the names of a page. The API of
// the platform answers here as the player of a native game does, and the page of such a game is the same from there on.
// Bundled into the games that use one of them.
import { EventTarget } from './native-events.mjs';
import { createSenses } from './native-senses.mjs';

/** One g in metres per second squared. */
const GRAVITY = 9.80665;
/** Milliseconds between two samples of what the platforms call `game`. */
const INTERVAL = 20;
/** The platforms answer twice within half a minute with the same place. */
const NEXT_PLACE = 30000;
const [DENIED, UNAVAILABLE] = [1, 2];

const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];
const dot = ([a, b, c], [x, y, z]) => a * x + b * y + c * z;
const unit = list => list.map(value => value / Math.hypot(...list));

/**
 * How a phone is turned, from its accelerometer and its gyroscope. The platforms have angles of their own, but in units
 * and with signs that differ between phones. What way is up and how fast a phone turns leave no such doubt: the turns add
 * up to where it points, and a part of the difference to the way that is up corrects that with each sample. Nothing knows
 * the north here, so a phone begins without a turn about the way that is up, as with the sensors of a phone for games.
 */
export function createAttitude() {
  // From the axes of the phone (x to the right, y to the top, z out of the screen) to those of the earth, of which z is up.
  let turned;
  const turn = (axis, w) => {
    const [x, y, z, s] = turned,
      [a, b, c] = axis;
    const own = cross([x, y, z], axis);
    turned = unit([
      s * a + w * x + own[0],
      s * b + w * y + own[1],
      s * c + w * z + own[2],
      s * w - dot([x, y, z], [a, b, c])
    ]);
  };
  /** The way that is up in the axes of the phone: the last row of the matrix of the turn. */
  const up = () => {
    const [x, y, z, w] = turned;
    return [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  };
  return {
    /** Radians a second about each axis, for so many seconds. */
    spin(speed, seconds) {
      const rate = Math.hypot(...speed),
        half = (rate * seconds) / 2;
      if (turned && half)
        turn(
          speed.map(value => (value / rate) * Math.sin(half)),
          Math.cos(half)
        );
    },
    /** The acceleration with gravity, which is up in a phone at rest, and how much of it to believe: all of the first. */
    weigh(acceleration, trust) {
      if (!Math.hypot(...acceleration)) return;
      const share = turned ? trust : 1,
        seen = unit(acceleration);
      turned ??= [0, 0, 0, 1];
      const known = up(),
        w = 1 + dot(seen, known);
      // Two ways that are opposite have no axis of their own between them.
      const [x, y, z, s] = w > 1e-6 ? unit([...cross(seen, known), w]) : [1, 0, 0, 0];
      turn([x * share, y * share, z * share], 1 - share + s * share);
    },
    get turned() {
      return turned;
    },
    get up() {
      return turned && up();
    }
  };
}

/** Answers with the newest, once it is newer than what the game has. */
function createFeed() {
  let newest, waiting;
  let count = 0;
  const tell = () => {
    if (!waiting || !newest || count <= waiting.after) return;
    const { resolve } = waiting;
    waiting = undefined;
    resolve({ ...newest, at: count });
  };
  return {
    publish(fields) {
      newest = fields;
      count++;
      tell();
    },
    answer: after =>
      new Promise(resolve => {
        waiting = { after, resolve };
        tell();
      }),
    clear() {
      newest = waiting = undefined;
    }
  };
}

function createMotion(api) {
  const feed = createFeed();
  let attitude, spin, last, wanted;
  const onSpin = ({ x, y, z }) => {
    spin = [x, y, z];
  };
  // In g, and with the signs of an iPhone on every phone: a phone that lies on a table has -1 for z, and a page 9.8.
  const onAcceleration = ({ x, y, z }) => {
    if (!wanted) return;
    const gravity = [x, y, z].map(value => -value * GRAVITY),
      time = Date.now(),
      seconds = Math.min(Math.max(time - (last ?? time), 0), 100) / 1000;
    last = time;
    if (spin) attitude.spin(spin, seconds);
    // A phone without a gyroscope has only this to follow, and one that is shaken hears little of which way is up.
    const calm = Math.max(0, 1 - 2 * Math.abs(Math.hypot(...gravity) / GRAVITY - 1));
    attitude.weigh(gravity, (seconds / (seconds + (spin ? 0.5 : 0.1))) * calm);
    const { turned, up } = attitude;
    if (!turned) return;
    feed.publish({
      interval: INTERVAL,
      ...(wanted.orientation && { turned }),
      ...(wanted.motion && { gravity, acceleration: gravity.map((value, at) => value - up[at] * GRAVITY), spin })
    });
  };
  const quiet = options => ({ ...options, fail() {} });
  function stop() {
    if (!wanted) return;
    wanted = undefined;
    feed.clear();
    api.offAccelerometerChange?.(onAcceleration);
    api.offGyroscopeChange?.(onSpin);
    api.stopAccelerometer?.(quiet());
    api.stopGyroscope?.(quiet());
  }
  return async question => {
    if (question.stop) return stop();
    if (!question.after) feed.clear();
    if (!wanted) {
      attitude = createAttitude();
      spin = last = undefined;
      // A listener begins an accelerometer that has not begun, with five samples a second. So this comes first.
      api.startAccelerometer?.(quiet({ interval: 'game' }));
      api.startGyroscope?.(quiet({ interval: 'game' }));
      api.onAccelerometerChange(onAcceleration);
      api.onGyroscopeChange?.(onSpin);
    }
    wanted = question;
    return feed.answer(question.after);
  };
}

function createLocation(api) {
  const feed = createFeed(),
    scope = 'scope.userLocation';
  let timer,
    serial = 0;
  const ask = (method, options) =>
    new Promise((resolve, reject) =>
      api[method]({
        ...options,
        success: resolve,
        fail: error => reject(Error(error?.errMsg ?? method + ' failed'))
      })
    );
  const isRefused = ({ message }) => /den(?:y|ied)/i.test(message);
  /** The platform asks its user once. From then on it says what the answer was. */
  async function permit() {
    if (typeof api.authorize !== 'function') return { granted: true };
    try {
      await ask('authorize', { scope });
      return { granted: true };
    } catch (error) {
      if (!isRefused(error)) throw error;
      return { granted: false };
    }
  }
  async function locate(isExact) {
    const own = ++serial;
    timer = undefined;
    let answer;
    try {
      const { latitude, longitude, accuracy, altitude, verticalAccuracy, speed } = await ask('getLocation', {
        type: 'wgs84',
        altitude: isExact,
        isHighAccuracy: isExact
      });
      answer = { latitude, longitude, accuracy, timestamp: Date.now() };
      // What the phone does not know is a zero here, or a speed below it.
      if (verticalAccuracy > 0) answer.altitudeAccuracy = verticalAccuracy;
      if (altitude || verticalAccuracy > 0) answer.altitude = altitude;
      if (speed >= 0) answer.speed = speed;
    } catch (error) {
      answer = { error: isRefused(error) ? DENIED : UNAVAILABLE, message: error.message };
    }
    if (own === serial) feed.publish(answer);
  }
  function stop() {
    clearTimeout(timer);
    timer = undefined;
    serial++;
    feed.clear();
  }
  return async ({ permission, highAccuracy, after, stop: isOver }) => {
    if (permission) return permit();
    if (isOver) return stop();
    if (!after) {
      stop();
      locate(highAccuracy);
    } else timer ??= setTimeout(locate, NEXT_PLACE, highAccuracy);
    return feed.answer(after);
  };
}

/** Gives the page of a mini-game what this platform has of `names`. */
export function connectSenses(api, host, names) {
  const { window: view, document } = host;
  const types = ['deviceorientation', 'devicemotion'];
  const senses = {
    motion: typeof api.onAccelerometerChange === 'function' && createMotion(api),
    location: typeof api.getLocation === 'function' && createLocation(api)
  };
  const found = names.filter(name => senses[name]);
  if (!found.length) return;
  const { navigator, window, update, show } = createSenses(
    {
      sharedGameCapabilities: found.map(name => 'host.' + name),
      host: { call: (action, question) => senses[action.replace('egret.', '')](question) }
    },
    document
  );
  Object.assign(view.navigator, navigator);
  // The page of the adapter does not say who listens to it, so these events have a target of their own.
  const page = new EventTarget();
  const follow = () => update(page);
  document.addEventListener('visibilitychange', () => show(page));
  for (const [name, value] of Object.entries(window)) if (value) view[name] = value;
  if (!found.includes('motion')) return;
  const { addEventListener, removeEventListener } = view,
    { dispatchEvent } = page;
  page.dispatchEvent = event => {
    event.target = view;
    const isKept = dispatchEvent.call(page, event);
    // A listener may have asked for one event alone.
    follow();
    return isKept;
  };
  view.addEventListener = function (type, listener, options) {
    if (!types.includes(type)) return addEventListener.call(this, type, listener, options);
    page.addEventListener(type, listener, options);
    options?.signal?.addEventListener('abort', follow);
    follow();
  };
  view.removeEventListener = function (type, listener, options) {
    if (!types.includes(type)) return removeEventListener.call(this, type, listener, options);
    page.removeEventListener(type, listener);
    follow();
  };
  for (const type of types)
    Object.defineProperty(view, 'on' + type, {
      configurable: true,
      get: () => page['on' + type] ?? null,
      set(listener) {
        page['on' + type] = listener;
        follow();
      }
    });
}
