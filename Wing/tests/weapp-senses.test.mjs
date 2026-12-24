// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { anglesOf } from '../server/native-senses.mjs';
import { verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';
import { createAttitude } from '../server/weapp-senses.mjs';
import { createBrowserWakeLock } from '../vendor/egret2d/egret2d.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const near = (actual, expected, within, name) =>
  assert.ok(Math.abs(actual - expected) <= within, `${name} is ${actual} instead of ${expected}`);

/** Matrices from the axes of a phone to those of the earth, to check the quaternions with something else. */
const times = (a, b) => a.map(row => [0, 1, 2].map(at => row.reduce((sum, value, i) => sum + value * b[i][at], 0)));
function about(axis, angle) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  if (axis === 'x')
    return [
      [1, 0, 0],
      [0, c, -s],
      [0, s, c]
    ]; // prettier-ignore
  if (axis === 'y')
    return [
      [c, 0, s],
      [0, 1, 0],
      [-s, 0, c]
    ]; // prettier-ignore
  return [
    [c, -s, 0],
    [s, c, 0],
    [0, 0, 1]
  ]; // prettier-ignore
}
const G = 9.80665;

/** Turns a phone by hand about one axis of its own after another, at 50 samples a second. */
function turnByHand(attitude, turns, { bias = [0, 0, 0], hasGyroscope = true } = {}) {
  let real = about('x', 0);
  for (const [axis, angle, seconds] of turns) {
    const steps = Math.round(seconds * 50);
    for (let step = 0; step < steps; step++) {
      real = times(real, about(axis, angle / steps));
      const speed = ['x', 'y', 'z'].map((name, at) => (name === axis ? angle / seconds : 0) + bias[at]);
      if (hasGyroscope) attitude.spin(speed, 0.02);
      attitude.weigh(
        real[2].map(value => value * G),
        0.02 / (0.02 + (hasGyroscope ? 0.5 : 0.1))
      ); // prettier-ignore
    }
  }
  return real;
}

test('a phone knows how it is held from its accelerometer and its gyroscope alone', () => {
  const quarter = Math.PI / 2;
  const cases = [
    ['on a table', [['z', 0, 1]], { alpha: 0, beta: 0, gamma: 0 }],
    ['turned to the left on a table', [['z', quarter, 1]], { alpha: 90, beta: 0, gamma: 0 }],
    ['held to be read', [['x', quarter / 2, 0.5]], { alpha: 0, beta: 45, gamma: 0 }],
    ['with its right side down', [['y', quarter / 3, 0.5]], { alpha: 0, beta: 0, gamma: 30 }],
    [
      'turned, then held to be read',
      [
        ['z', quarter, 0.7],
        ['x', quarter / 2, 0.5]
      ],
      { alpha: 90, beta: 45, gamma: 0 }
    ] // prettier-ignore
  ];
  for (const [name, turns, expected] of cases) {
    const attitude = createAttitude();
    attitude.weigh([0, 0, G], 1);
    turnByHand(attitude, turns);
    const angles = anglesOf(attitude.turned);
    for (const key of ['alpha', 'beta', 'gamma'])
      near(((angles[key] - expected[key] + 540) % 360) - 180, 0, 0.5, name + ': ' + key);
  }
});

test('the way that is up corrects a gyroscope that drifts, and stands in for one that a phone has not', () => {
  const drifting = createAttitude();
  const turns = [
    ['x', 0.6, 1],
    ['y', -0.4, 1],
    ['z', 0, 60]
  ]; // prettier-ignore
  const real = turnByHand(drifting, turns, { bias: [0.01, -0.01, 0] });
  drifting.up.forEach((value, at) => near(value, real[2][at], 0.01, 'up ' + at));
  const without = createAttitude();
  const held = turnByHand(without, turns, { hasGyroscope: false });
  without.up.forEach((value, at) => near(value, held[2][at], 0.001, 'up ' + at));
});

function temporaryGame(t, code, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-senses-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'src'));
  const project = { id: 'test-senses', title: 'Senses', mode: '2d', aspect: '9:16', ...more };
  fs.writeFileSync(path.join(dir, 'wing.project.json'), JSON.stringify(project));
  fs.writeFileSync(path.join(dir, 'slots.json'), '{"slots":[]}');
  fs.writeFileSync(
    path.join(dir, 'src/main.ts'),
    `import { wingPlay } from '@egret/wing/runtime';
    ${code}
    await wingPlay({ width: 360, height: 640, setup(game) { game.rect(0, 0, 360, 640, 0x204060); } });`
  );
  return dir;
}
const packageOf = (projectDir, platform) =>
  exportWechatMiniGameZip({
    projectDir,
    platform,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
  });

/** The API of a platform as a phone answers it, and what the phone hears of the game. */
function createPhone({ allows = true, place, hasGyroscope = true } = {}) {
  const heard = [],
    listeners = { Accelerometer: new Set(), Gyroscope: new Set() },
    shown = [],
    hidden = [];
  const phone = {
    heard,
    now: 1e12,
    timers: [],
    place: place ?? {
      latitude: 39.9042,
      longitude: 116.4074,
      accuracy: 30,
      altitude: 0,
      verticalAccuracy: 0,
      speed: -1
    },
    feel(sensor, x, y, z) {
      for (const listener of listeners[sensor]) listener({ x, y, z });
    },
    hide: () => hidden.forEach(listener => listener()),
    show: () => shown.forEach(listener => listener({})),
    listening: () => Object.values(listeners).reduce((sum, set) => sum + set.size, 0)
  };
  phone.api = {
    createCanvas: () => ({
      getContext() {
        return this;
      }
    }),
    getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 3 }),
    onShow: listener => shown.push(listener),
    onHide: listener => hidden.push(listener),
    authorize({ scope, success, fail }) {
      heard.push('authorize ' + scope);
      if (allows) success({ errMsg: 'authorize:ok' });
      else fail({ errMsg: 'authorize:fail auth deny' });
    },
    getLocation({ type, isHighAccuracy, success, fail }) {
      heard.push(['getLocation', type, isHighAccuracy].join(' '));
      if (phone.place) success(phone.place);
      else fail({ errMsg: 'getLocation:fail system error' });
    }
  };
  for (const sensor of ['Accelerometer', 'Gyroscope']) {
    if (sensor === 'Gyroscope' && !hasGyroscope) continue;
    phone.api['start' + sensor] = ({ interval }) => heard.push('start' + sensor + ' ' + interval);
    phone.api['stop' + sensor] = () => heard.push('stop' + sensor);
    phone.api['on' + sensor + 'Change'] = listener => listeners[sensor].add(listener);
    phone.api['off' + sensor + 'Change'] = listener => listeners[sensor].delete(listener);
  }
  return phone;
}

/** The page that the adapter of a package makes on this phone. */
function open(zip, name, phone) {
  class Clock extends Date {
    static now() {
      return phone.now;
    }
  }
  const context = {
    [name]: phone.api,
    Date: Clock,
    console,
    clearTimeout() {},
    setTimeout(callback, wait, ...values) {
      return phone.timers.push({ wait, run: () => callback(...values) });
    }
  };
  vm.runInNewContext(strFromU8(unzipSync(zip)['egret7-weapp-adapter.js']), context);
  return context[name === 'wx' ? '__WING_WECHAT_HOST__' : '__WING_DOUYIN_HOST__'];
}
const settled = () => new Promise(resolve => setImmediate(resolve));

const uses = `
  window.addEventListener('deviceorientation', () => {});
  window.ondevicemotion = () => {};
  if ('geolocation' in navigator) navigator.geolocation.getCurrentPosition(() => {});
  if (typeof DeviceOrientationEvent === 'function') navigator.vibrate?.(30);
`;

for (const [platform, name] of [
  ['wechat', 'wx'],
  ['douyin', 'tt']
]) // prettier-ignore
  test(platform + ' gives a game the senses of its phone under the names of a page', async t => {
    const zip = packageOf(temporaryGame(t, uses, { locationPurpose: '在图上标出您的位置' }), platform);
    const files = unzipSync(zip);
    const { permission, requiredPrivateInfos } = JSON.parse(strFromU8(files['game.json']));
    assert.deepEqual(permission, { 'scope.userLocation': { desc: '在图上标出您的位置' } });
    assert.deepEqual(requiredPrivateInfos, platform === 'wechat' ? ['getLocation'] : undefined);
    assert.match(
      strFromU8(files['README-WECHAT.md']),
      /^- 游戏会读取手机的方向和加速度、位置：请在(?:微信|抖音)小游戏后台/m
    );
    // The game reads a bare name from its page as well.
    assert.match(strFromU8(files['wing-bundle.js']), /DeviceOrientationEvent[^}]*\}\s*=\s*globalThis/);

    const phone = createPhone();
    const { window } = open(zip, name, phone);
    const turns = [],
      moves = [],
      stop = new window.AbortController();
    window.addEventListener('deviceorientation', event => turns.push(event), { signal: stop.signal });
    await settled();
    assert.deepEqual(phone.heard, ['startAccelerometer game', 'startGyroscope game']);
    assert.equal(phone.listening(), 2);
    window.ondevicemotion = event => moves.push(event);
    await settled();
    // The sensors that work go on for what else the game wants of them.
    assert.equal(phone.heard.length, 2);
    async function feel(x, y, z, spin = [0, 0, 0]) {
      phone.now += 20;
      phone.feel('Gyroscope', ...spin);
      phone.feel('Accelerometer', x, y, z);
      await settled();
    }
    // On a table with its screen up, where a platform has -1 g and a page 9.8.
    await feel(0, 0, -1, [0, 0, Math.PI]);
    const [first] = turns;
    assert.ok(first instanceof window.DeviceOrientationEvent && first.target === window);
    assert.deepEqual([first.alpha, first.beta, first.gamma, first.absolute], [0, 0, 0, false]);
    const move = moves[0];
    near(move.accelerationIncludingGravity.z, G, 1e-9, 'gravity');
    near(move.acceleration.z, 0, 1e-9, 'acceleration');
    near(move.rotationRate.gamma, 180, 1e-9, 'rotation');
    assert.equal(move.interval, 20);
    // Half a turn a second to the left, for a quarter of a second.
    for (let count = 0; count < 13; count++) await feel(0, 0, -1, [0, 0, Math.PI]);
    near(turns.at(-1).alpha, 13 * 20 * 0.18, 0.01, 'alpha');
    // A push to the right of a phone at rest.
    await feel(-0.2, 0, -1);
    near(moves.at(-1).acceleration.x, 0.2 * G, 0.15, 'push');

    // Nothing works for a game that is not seen, and it all begins anew after that.
    const count = turns.length;
    phone.hide();
    await settled();
    assert.deepEqual(phone.heard.slice(2), ['stopAccelerometer', 'stopGyroscope']);
    assert.equal(phone.listening(), 0);
    phone.show();
    await settled();
    assert.equal(phone.heard.length, 6);
    // Upright, with the top of the phone up.
    await feel(0, -1, 0);
    assert.equal(turns.length, count + 1);
    near(turns.at(-1).beta, 90, 1e-6, 'beta');
    // Its right side down.
    phone.hide();
    phone.show();
    await settled();
    await feel(0.5, 0, -Math.sqrt(0.75));
    near(turns.at(-1).gamma, 30, 1e-6, 'gamma');
    stop.abort();
    assert.equal(window.ondeviceorientation, null);
    window.ondevicemotion = null;
    await settled();
    assert.equal(phone.listening(), 0);
    assert.deepEqual(phone.heard.slice(-2), ['stopAccelerometer', 'stopGyroscope']);
  });

for (const [platform, name] of [
  ['wechat', 'wx'],
  ['douyin', 'tt']
]) // prettier-ignore
  test(platform + ' keeps the screen of its phone awake by the wake lock of a page', async t => {
    const zip = packageOf(temporaryGame(t, ''), platform),
      phone = createPhone(),
      asked = [];
    let refuses = false;
    phone.api.setKeepScreenOn = ({ keepScreenOn, success, fail }) => {
      asked.push(keepScreenOn);
      if (refuses) fail({ errMsg: 'setKeepScreenOn:fail' });
      else success({ errMsg: 'setKeepScreenOn:ok' });
    };
    const told = async () => {
      for (let i = 0; i < 3; i++) await settled();
      return asked.splice(0);
    };
    const { document, navigator } = open(zip, name, phone),
      screen = createBrowserWakeLock({ document, navigator });
    assert.equal(await screen.keepAwake(true), 'held');
    assert.deepEqual(await told(), [true]);
    // A platform forgets the setting when its game leaves the screen.
    phone.hide();
    assert.equal(screen.status, 'hidden');
    assert.deepEqual(await told(), [false]);
    phone.show();
    assert.deepEqual([await told(), screen.status], [[true], 'held']);

    // The game has one of its own as well, and the screen stays awake for either.
    const own = await navigator.wakeLock.request('screen'),
      released = [];
    own.onrelease = event => released.push(event.type);
    assert.equal(await screen.keepAwake(false), 'off');
    assert.deepEqual(await told(), [true]);
    await own.release();
    await own.release();
    assert.deepEqual([own.released, released, await told()], [true, ['release'], [false]]);
    refuses = true;
    assert.equal(await screen.keepAwake(true), 'denied');

    const older = open(zip, name, createPhone());
    assert.equal('wakeLock' in older.navigator, false);
    assert.equal(await createBrowserWakeLock(older).keepAwake(true), 'unavailable');
  });

test('a place, an answer of no, and no place, as a page has them', async t => {
  const zip = packageOf(temporaryGame(t, uses, { locationPurpose: '一'.repeat(31) }), 'wechat');
  const { permission } = JSON.parse(strFromU8(unzipSync(zip)['game.json']));
  // The platform has no room for more than 30 characters.
  assert.deepEqual(permission, { 'scope.userLocation': { desc: '只在需要位置的玩法里读取您的位置' } });

  const phone = createPhone();
  const { geolocation } = open(zip, 'wx', phone).navigator;
  const places = [],
    errors = [];
  const hear = [({ coords }) => places.push(coords), ({ code }) => errors.push(code)];
  const id = geolocation.watchPosition(...hear, { enableHighAccuracy: true });
  await settled();
  assert.deepEqual(phone.heard, ['authorize scope.userLocation', 'getLocation wgs84 true']);
  const { toJSON, ...place } = places[0];
  assert.deepEqual(
    { ...place },
    {
      latitude: 39.9042,
      longitude: 116.4074,
      accuracy: 30,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null
    }
  ); // prettier-ignore
  // The next one once the platform has another to give.
  phone.place = { ...phone.place, latitude: 40, altitude: 52, verticalAccuracy: 4, speed: 1.5 };
  const next = phone.timers.find(({ wait }) => wait === 30000);
  next.run();
  await settled();
  assert.deepEqual(
    [places[1].latitude, places[1].altitude, places[1].altitudeAccuracy, places[1].speed],
    [40, 52, 4, 1.5]
  );
  phone.place = undefined;
  phone.timers.findLast(({ wait }) => wait === 30000).run();
  await settled();
  assert.deepEqual(errors, [2]);
  geolocation.clearWatch(id);

  const refusing = createPhone({ allows: false });
  open(zip, 'wx', refusing).navigator.geolocation.getCurrentPosition(...hear);
  await settled();
  assert.deepEqual(errors, [2, 1]);
  assert.deepEqual(refusing.heard, ['authorize scope.userLocation']);
});

test('a phone without a gyroscope still knows which way is up', async t => {
  const zip = packageOf(temporaryGame(t, uses), 'wechat');
  const phone = createPhone({ hasGyroscope: false });
  const { window } = open(zip, 'wx', phone);
  let move, turn;
  window.addEventListener('devicemotion', event => (move = event));
  window.addEventListener('deviceorientation', event => (turn = event), { once: true });
  await settled();
  phone.feel('Accelerometer', 0, -1, 0);
  await settled();
  assert.equal(move.rotationRate, null);
  near(turn.beta, 90, 1e-6, 'beta');
  // What the platform of a check has none of is not there, and the game starts all the same.
  const report = await verify(zip);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
});

test('a mini-game that asks nothing of its phone has nothing of this in its package', t => {
  const files = unzipSync(packageOf(temporaryGame(t, 'navigator.vibrate?.(30);'), 'wechat'));
  const game = JSON.parse(strFromU8(files['game.json']));
  assert.deepEqual([game.permission, game.requiredPrivateInfos], [undefined, undefined]);
  for (const name of ['egret7-weapp-adapter.js', 'game.js', 'wing-bundle.js'])
    assert.doesNotMatch(strFromU8(files[name]), /DeviceOrientationEvent|startAccelerometer|getLocation/, name);
  assert.doesNotMatch(strFromU8(files['README-WECHAT.md']), /隐私保护指引/);
});
