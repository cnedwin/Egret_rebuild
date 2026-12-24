// SPDX-License-Identifier: Apache-2.0
// The vibration, the motion and the place of a phone, as a page has them, on a player that a test plays.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { events } from '../server/native-events.mjs';
import { nativeProject, sensesOf } from '../server/native-project.mjs';
import { anglesOf, createSenses, vibrationPattern } from '../server/native-senses.mjs';

const radians = Math.PI / 180;
/** Turns about z, then x, then y, as W3C Device Orientation builds the attitude of a device from its three angles. */
function attitude(alpha, beta, gamma) {
  const [[ca, sa], [cb, sb], [cg, sg]] = [alpha, beta, gamma].map(angle => [
    Math.cos((angle * radians) / 2),
    Math.sin((angle * radians) / 2)
  ]);
  const times = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz
  ];
  return times(times([0, 0, sa, ca], [sb, 0, 0, cb]), [0, sg, 0, cg]);
}
/** What an axis of the phone points to on the earth: east, north and up. */
function toEarth([x, y, z, w], [a, b, c]) {
  const t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)];
  return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]];
}
const close = (actual, expected, message, by = 1e-4) => {
  for (const [name, value] of Object.entries(expected))
    assert.ok(Math.abs(actual[name] - value) < by, `${message} ${name}: ${actual[name]}, not ${value}`);
};

test('a phone in each posture has the angles and the gravity of W3C Device Orientation', () => {
  const half = Math.SQRT1_2;
  // Written out by hand: the quaternion of the posture, the angles, and what holds the phone up against its axes.
  for (const [posture, turned, angles, up] of [
    ['flat on a table with its screen up', [0, 0, 0, 1], { alpha: 0, beta: 0, gamma: 0 }, [0, 0, 1]],
    ['upright with its top up', [half, 0, 0, half], { alpha: 0, beta: 90, gamma: 0 }, [0, 1, 0]],
    ['upright on its head', [-half, 0, 0, half], { alpha: 0, beta: -90, gamma: 0 }, [0, -1, 0]],
    ['on its left edge', [0, -half, 0, half], { alpha: 0, beta: 0, gamma: -90 }, [1, 0, 0]],
    ['on its table with the screen down', [1, 0, 0, 0], { alpha: 0, beta: -180, gamma: 0 }, [0, 0, -1]],
    ['flat with its top to the west', [0, 0, half, half], { alpha: 90, beta: 0, gamma: 0 }, [0, 0, 1]],
    ['flat with its top to the east', [0, 0, -half, half], { alpha: 270, beta: 0, gamma: 0 }, [0, 0, 1]]
  ]) {
    close(anglesOf(turned), angles, posture);
    // The third row of the matrix of the angles, which is what an accelerometer reads of a phone at rest, divided by g.
    const { beta, gamma } = anglesOf(turned),
      [cb, sb, cg, sg] = [
        Math.cos(beta * radians),
        Math.sin(beta * radians),
        Math.cos(gamma * radians),
        Math.sin(gamma * radians)
      ];
    close([-cb * sg, sb, cb * cg], up, posture);
    close(
      [0, 1, 2].map(
        axis =>
          toEarth(
            turned,
            [0, 1, 2].map(at => Number(at === axis))
          )[2]
      ),
      up,
      posture
    );
  }
  // Gamma has no 90 of its own. On its right edge a phone is a turn of 180 degrees about x away from its left one.
  const edge = anglesOf([0, half, 0, half]);
  close(edge, { alpha: 180, beta: -180, gamma: -90 }, 'on its right edge');
  close(anglesOf(attitude(0, 0, 89.9)), { alpha: 0, beta: 0, gamma: 89.9 }, 'almost on its right edge');
});

test('the angles of any attitude are in the ranges of a page and build the same attitude again', () => {
  let seed = 5;
  const pick = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let round = 0; round < 5000; round++) {
    const [alpha, beta, gamma] = [pick() * 360, pick() * 360 - 180, pick() * 180 - 90],
      turned = attitude(alpha, beta, gamma),
      angles = anglesOf(turned);
    assert.ok(angles.alpha >= 0 && angles.alpha < 360, 'alpha ' + angles.alpha);
    assert.ok(angles.beta >= -180 && angles.beta < 180, 'beta ' + angles.beta);
    assert.ok(angles.gamma >= -90 && angles.gamma < 90, 'gamma ' + angles.gamma);
    const again = attitude(angles.alpha, angles.beta, angles.gamma);
    for (const axis of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1]
    ])
      close(toEarth(again, axis), toEarth(turned, axis), [alpha, beta, gamma].join(' '));
  }
});

test('a pattern of a page is cut to what a page takes', () => {
  for (const [pattern, times] of [
    [60, [60]],
    ['60', [60]],
    [0, []],
    [[], []],
    [[0, 500, 0], []],
    [undefined, []],
    [[100, 50], [100]],
    [
      [100, 50, 200],
      [100, 50, 200]
    ],
    [
      [0, 50, 200.9],
      [0, 50, 200]
    ],
    [99999, [10000]]
  ])
    assert.deepEqual(vibrationPattern(pattern), times);
  assert.equal(vibrationPattern(new Array(150).fill(10)).length, 99);
});

const rest = async (turns = 6) => {
  for (let i = 0; i < turns; i++) await new Promise(setImmediate);
};
/** A phone that a test holds: what the page asks of it, and what it answers. */
function phone(t, capabilities = ['host.vibrate', 'host.motion', 'host.location']) {
  const life = new AbortController(),
    log = [],
    open = new Map(),
    errors = [],
    // Set, it refuses every question: it has too many others.
    load = { isFull: false };
  const { reportError } = globalThis;
  t.after(() => {
    life.abort();
    globalThis.reportError = reportError;
  });
  globalThis.reportError = error => errors.push(error.message);
  const host = {
    signal: life.signal,
    sharedGameCapabilities: capabilities,
    host: {
      call(action, value, signal) {
        if (life.signal.aborted) return Promise.reject(life.signal.reason);
        const name = action.replace('egret.', '');
        log.push(name + ' ' + JSON.stringify(value));
        if (load.isFull) return Promise.reject(new Error('Host request capacity reached'));
        if (value.stop || name === 'vibrate') return Promise.resolve(true);
        return new Promise((resolve, reject) => {
          const ask = { value, resolve, reject };
          open.set(value.permission ? 'permission' : name, ask);
          for (const over of [signal, life.signal])
            over?.addEventListener('abort', () => reject(over.reason), { once: true });
        });
      }
    }
  };
  const document = { hidden: false },
    senses = createSenses(host, document),
    window = { ...events(), ...senses.window };
  return {
    life,
    window,
    errors,
    load,
    navigator: senses.navigator,
    /** What it has been asked since the last time. */
    asked: () => log.splice(0),
    frame: () => senses.update(window),
    async answer(name, value) {
      open.get(name).resolve(value);
      await rest();
    },
    async refuse(name, message) {
      open.get(name).reject(new Error(message));
      await rest();
    },
    async show(isShown) {
      document.hidden = !isShown;
      senses.show(window);
      await rest();
    }
  };
}

test('a player that declares nothing leaves the page as it is', t => {
  for (const { navigator, window } of [
    phone(t, []),
    phone(t, null),
    { ...createSenses(undefined, {}) },
    { ...createSenses({ sharedGameCapabilities: ['host.vibrate'] }, {}) }
  ]) {
    assert.deepEqual(Object.keys(navigator), []);
    assert.equal('DeviceOrientationEvent' in window || 'ondevicemotion' in window, false);
  }
  const one = phone(t, ['host.vibrate']);
  assert.deepEqual(Object.keys(one.navigator), ['vibrate']);
  assert.equal(one.window.DeviceMotionEvent, undefined);
});

test('a phone vibrates for a page that is seen', async t => {
  const { navigator, asked, show } = phone(t);
  assert.deepEqual(
    [navigator.vibrate(60), navigator.vibrate([100, 50, 100]), navigator.vibrate(0)],
    [true, true, true]
  );
  assert.deepEqual(asked(), ['vibrate {"pattern":[60]}', 'vibrate {"pattern":[100,50,100]}', 'vibrate {"pattern":[]}']);
  await show(false);
  assert.equal(navigator.vibrate(60), false);
  assert.deepEqual(asked(), []);
});

test('the sensors work while a page listens to them and is seen', async t => {
  const { window, frame, asked, answer, show, errors } = phone(t),
    told = [];
  frame();
  assert.deepEqual(asked(), []);
  const off = new AbortController();
  window.addEventListener('deviceorientation', event => told.push(event), { signal: off.signal });
  frame();
  frame();
  assert.deepEqual(asked(), ['motion {"orientation":true,"motion":false,"after":0}']);
  await answer('motion', { at: 7, turned: attitude(30, 20, 10) });
  const [turn] = told.splice(0);
  assert.ok(turn instanceof window.DeviceOrientationEvent);
  assert.deepEqual([turn.type, turn.target === window, turn.absolute], ['deviceorientation', true, false]);
  close(turn, { alpha: 30, beta: 20, gamma: 10 }, 'the event');
  assert.deepEqual(asked(), ['motion {"orientation":true,"motion":false,"after":7}']);
  // A second kind of event is asked for with the first.
  window.ondevicemotion = event => told.push(event);
  frame();
  assert.deepEqual(asked(), ['motion {"orientation":true,"motion":true,"after":0}']);
  await answer('motion', {
    at: 8,
    turned: attitude(0, 0, 0),
    acceleration: [0.5, 0, 0],
    gravity: [0.5, 0, 9.8],
    spin: [Math.PI, 0, -Math.PI / 2],
    interval: 16
  });
  const [, move] = told.splice(0);
  assert.ok(move instanceof window.DeviceMotionEvent);
  assert.deepEqual(
    [move.acceleration, move.accelerationIncludingGravity, move.interval],
    [{ x: 0.5, y: 0, z: 0 }, { x: 0.5, y: 0, z: 9.8 }, 16]
  );
  close(move.rotationRate, { alpha: 180, beta: 0, gamma: -90 }, 'degrees in a second');
  // A phone without a gyroscope says so with null, as in a page.
  await answer('motion', { at: 9, gravity: [0, 0, 9.8], interval: 16 });
  assert.deepEqual([told[0].acceleration, told.splice(0)[0].rotationRate], [null, null]);
  // An error of the game in its listener does not end the events.
  window.ondevicemotion = () => {
    throw new Error('of the game');
  };
  await answer('motion', { at: 10, turned: attitude(0, 0, 0), gravity: [0, 0, 9.8], interval: 16 });
  assert.deepEqual([told.splice(0).length, errors.splice(0)], [1, ['of the game']]);
  asked();
  await show(false);
  assert.deepEqual(asked(), ['motion {"stop":true}']);
  frame();
  assert.deepEqual(asked(), []);
  await show(true);
  assert.deepEqual(asked(), ['motion {"orientation":true,"motion":true,"after":0}']);
  window.ondevicemotion = null;
  off.abort();
  frame();
  assert.deepEqual(asked(), ['motion {"stop":true}']);
  await answer('motion', { at: 11, turned: attitude(0, 0, 0) });
  assert.deepEqual(told, []);
});

test('sensors that a phone cannot open leave the page without events, and it is not asked again and again', async t => {
  const { window, frame, asked, refuse, errors } = phone(t);
  window.addEventListener('devicemotion', () => assert.fail('no event'));
  frame();
  await refuse('motion', 'No accelerometer');
  for (let i = 0; i < 5; i++) frame();
  assert.deepEqual([asked().length, errors], [1, []]);
});

test('sensors that a player had no room to ask are asked again in a while, from the start', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { window, load, frame, asked, answer } = phone(t),
    told = [];
  window.ondeviceorientation = event => told.push(event.alpha);
  frame();
  load.isFull = true;
  await answer('motion', { at: 4, turned: attitude(30, 0, 0) });
  assert.deepEqual(asked().slice(1), ['motion {"orientation":true,"motion":false,"after":4}']);
  load.isFull = false;
  frame();
  t.mock.timers.tick(499);
  await rest();
  assert.deepEqual(asked(), []);
  t.mock.timers.tick(1);
  await rest();
  assert.deepEqual(asked(), ['motion {"orientation":true,"motion":false,"after":0}']);
  await answer('motion', { at: 5, turned: attitude(60, 0, 0) });
  assert.deepEqual(told.map(Math.round), [30, 60]);
  // That it may rest is a question like the others.
  load.isFull = true;
  window.ondeviceorientation = null;
  frame();
  await rest();
  load.isFull = false;
  t.mock.timers.tick(500);
  await rest();
  assert.deepEqual(asked().slice(1), ['motion {"stop":true}', 'motion {"stop":true}']);
  t.mock.timers.tick(5000);
  await rest();
  assert.deepEqual(asked(), []);
});

const here = { latitude: 31.2, longitude: 121.5, accuracy: 20 };

test('a page is told once where it is, after its user has allowed it', async t => {
  const { navigator, asked, answer } = phone(t),
    told = [],
    now = Date.now();
  assert.throws(() => navigator.geolocation.getCurrentPosition(), TypeError);
  assert.throws(() => navigator.geolocation.getCurrentPosition(() => {}, 'no function'), TypeError);
  assert.equal(
    navigator.geolocation.getCurrentPosition(
      position => told.push(position),
      () => assert.fail('no error'),
      { enableHighAccuracy: true }
    ),
    undefined
  );
  assert.deepEqual([asked(), told], [['location {"permission":true}'], []]);
  await answer('permission', { granted: true });
  assert.deepEqual(asked(), ['location {"highAccuracy":true,"after":0}']);
  await answer('location', { at: 1, ...here, altitude: 4, speed: 0, timestamp: now });
  assert.equal(told.length, 1);
  const { latitude, longitude, accuracy, altitude, altitudeAccuracy, heading, speed } = told[0].coords;
  assert.deepEqual(
    [latitude, longitude, accuracy, altitude, altitudeAccuracy, heading, speed, told[0].timestamp],
    [31.2, 121.5, 20, 4, null, null, 0, now]
  );
  assert.equal(JSON.parse(JSON.stringify(told[0])).coords.latitude, 31.2);
  assert.deepEqual(asked(), ['location {"stop":true}']);
  // A place that is not too old for the page needs no new one.
  navigator.geolocation.getCurrentPosition(position => told.push(position), null, { maximumAge: 60000 });
  await answer('permission', { granted: true });
  assert.deepEqual([told.length, asked()], [2, ['location {"permission":true}']]);
  // One that asks for the exact place is not given another's.
  navigator.geolocation.getCurrentPosition(position => told.push(position));
  await answer('permission', { granted: true });
  assert.deepEqual(asked(), ['location {"permission":true}', 'location {"highAccuracy":false,"after":0}']);
  await answer('location', { at: 1, ...here, timestamp: Date.now() });
  asked();
  navigator.geolocation.getCurrentPosition(position => told.push(position), null, {
    maximumAge: 60000,
    enableHighAccuracy: true
  });
  await answer('permission', { granted: true });
  assert.deepEqual([told.length, asked().at(-1)], [3, 'location {"highAccuracy":true,"after":0}']);
});

test('a user who does not allow it is error 1, and the page is not told more', async t => {
  const { navigator, asked, answer } = phone(t),
    told = [];
  const no = error => told.push(error);
  navigator.geolocation.getCurrentPosition(() => assert.fail('no place'), no, { timeout: 5 });
  const watch = navigator.geolocation.watchPosition(() => assert.fail('no place'), no);
  assert.equal(typeof watch, 'number');
  // One question to the user for both, and the time of it is none of theirs.
  assert.deepEqual(asked(), ['location {"permission":true}']);
  await new Promise(done => setTimeout(done, 20));
  assert.deepEqual(told, []);
  await answer('permission', { granted: false });
  assert.deepEqual(
    told.map(error => [error.code, error.code === error.PERMISSION_DENIED, error.message]),
    [
      [1, true, 'User denied Geolocation'],
      [1, true, 'User denied Geolocation']
    ]
  );
  navigator.geolocation.clearWatch(watch);
  assert.deepEqual(asked(), []);
  // Without a function for errors nothing happens.
  navigator.geolocation.getCurrentPosition(() => {});
  await answer('permission', { granted: false });
});

test('a place that does not come in time is error 3, and a watch goes on after it', async t => {
  const { window, navigator, asked, answer } = phone(t),
    told = [];
  navigator.geolocation.getCurrentPosition(
    () => assert.fail('no place'),
    ({ code }) => told.push('once ' + code),
    { timeout: 20 }
  );
  await answer('permission', { granted: true });
  await new Promise(done => setTimeout(done, 40));
  assert.deepEqual(told.splice(0), ['once ' + window.GeolocationPositionError.TIMEOUT]);
  assert.equal(asked().at(-1), 'location {"stop":true}');
  const watch = navigator.geolocation.watchPosition(
    ({ coords }) => told.push(coords.latitude),
    error => told.push(error.code),
    { timeout: 20 }
  );
  await answer('permission', { granted: true });
  await new Promise(done => setTimeout(done, 40));
  await answer('location', { at: 1, ...here, timestamp: 1 });
  await answer('location', { at: 2, ...here, latitude: 32, timestamp: 2 });
  assert.deepEqual(told.splice(0), [3, 31.2, 32]);
  // Once it has a place, no time runs out any more.
  await new Promise(done => setTimeout(done, 40));
  asked();
  navigator.geolocation.clearWatch(watch);
  await rest();
  assert.deepEqual([told, asked()], [[], ['location {"stop":true}']]);
});

test('a page that is not seen has no place, and its time does not run', async t => {
  const { navigator, asked, answer, show } = phone(t),
    told = [],
    later = time => new Promise(done => setTimeout(done, time)),
    ask = (options = { timeout: 300 }) =>
      navigator.geolocation.watchPosition(
        ({ timestamp }) => told.push(timestamp),
        ({ code }) => told.push('error ' + code),
        options
      );
  await show(false);
  ask();
  await rest();
  assert.deepEqual(asked(), []);
  await show(true);
  // The question of the system covers the page, as a page of its own.
  assert.deepEqual(asked(), ['location {"permission":true}']);
  await show(false);
  await answer('permission', { granted: true });
  await later(400);
  assert.deepEqual([asked(), told], [[], []]);
  await show(true);
  assert.deepEqual(asked(), ['location {"highAccuracy":false,"after":0}']);
  await later(20);
  await show(false);
  assert.deepEqual(asked(), ['location {"stop":true}']);
  await later(400);
  assert.deepEqual(told, []);
  await show(true);
  await answer('location', { at: 3, ...here, timestamp: 5 });
  assert.deepEqual(told, [5]);
});

test('a phone that finds no place is error 2, and one error of a page stops no other', async t => {
  const { life, navigator, asked, answer, refuse, errors } = phone(t),
    told = [];
  navigator.geolocation.watchPosition(
    () => {
      throw new Error('of the game');
    },
    ({ code, message }) => told.push([code, message])
  );
  navigator.geolocation.watchPosition(
    ({ coords }) => told.push(coords.accuracy),
    ({ code }) => told.push(code)
  );
  await answer('permission', { granted: true });
  await answer('location', { at: 1, error: 2, message: 'Location is off' });
  assert.deepEqual(told.splice(0), [[2, 'Location is off'], 2]);
  await answer('location', { at: 2, ...here, timestamp: 1 });
  assert.deepEqual([told.splice(0), errors.splice(0)], [[20], ['of the game']]);
  await refuse('location', 'No provider');
  assert.deepEqual(told.splice(0), [[2, 'No provider'], 2]);
  asked();
  // The game is over: nobody hears that its questions have no answer.
  navigator.geolocation.getCurrentPosition(
    () => assert.fail('no place'),
    () => assert.fail('no error')
  );
  life.abort(new Error('closed'));
  await rest();
  assert.deepEqual([told, errors], [[], []]);
});

test('a watch goes on when a player had no room to ask, and hears of it once each time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { navigator, load, asked, answer } = phone(t),
    told = [];
  const wait = async (time = 500) => {
    t.mock.timers.tick(time);
    await rest();
  };
  load.isFull = true;
  navigator.geolocation.watchPosition(
    ({ coords }) => told.push(coords.latitude),
    ({ code }) => told.push('error ' + code)
  );
  navigator.geolocation.getCurrentPosition(
    () => assert.fail('no place'),
    ({ code }) => told.push('once ' + code)
  );
  await rest();
  await wait();
  assert.deepEqual(told.splice(0), ['error 2', 'once 2']);
  load.isFull = false;
  asked();
  // Twice as long after each time that it was refused.
  await wait(999);
  assert.deepEqual(asked(), []);
  await wait(1);
  assert.deepEqual(asked(), ['location {"permission":true}']);
  load.isFull = true;
  await answer('permission', { granted: true });
  await wait();
  load.isFull = false;
  assert.deepEqual(asked(), new Array(2).fill('location {"highAccuracy":false,"after":0}'));
  await wait(1000);
  await answer('location', { at: 1, ...here, timestamp: 1 });
  assert.deepEqual(told, ['error 2', 31.2]);
});

test('a game that asks where it is again and again does not send the phone back to its start', async t => {
  const { navigator, asked, answer } = phone(t),
    told = [];
  const ask = async options => {
    navigator.geolocation.getCurrentPosition(({ coords }) => told.push(coords.latitude), null, options);
    await answer('permission', { granted: true });
    return asked().slice(1);
  };
  assert.deepEqual(await ask(), ['location {"highAccuracy":false,"after":0}']);
  assert.deepEqual([await ask(), await ask()], [[], []]);
  assert.deepEqual(await ask({ enableHighAccuracy: true }), ['location {"highAccuracy":true,"after":0}']);
  await answer('location', { at: 1, ...here, timestamp: 1 });
  assert.deepEqual([told.length, asked()], [4, ['location {"stop":true}']]);
  // A watch that has its place does not keep the next request from one of now.
  navigator.geolocation.watchPosition(() => {});
  await answer('permission', { granted: true });
  await answer('location', { at: 2, ...here, timestamp: 2 });
  asked();
  assert.deepEqual(await ask(), ['location {"highAccuracy":false,"after":0}']);
});

test('what a game asks of a phone is read from its code', () => {
  for (const [code, senses] of [
    ['navigator.vibrate?.(60)', ['vibrate']],
    ['window.navigator["vibrate"]([1,2,3])', ['vibrate']],
    ['const { vibrate } = navigator', ['vibrate']],
    ['if ("vibrate" in navigator) go()', ['vibrate']],
    ['const pad = navigator; pad.vibrate(5)', ['vibrate']],
    ['settings.vibrate = true; if (navigator.onLine) go(settings.vibrate)', []],
    ['const save = { vibrate: true, geolocation: 1 }; typeof navigator; window.navigator.language', []],
    ['for (const name of ["vibrate", "webkitVibrate"]) navigator[name]?.(60)', ['vibrate']],
    ['const has = name => name in navigator; if (has("geolocation")) go()', ['location']],
    ['go(navigator[name]); settings.set("vibration", true)', []],
    ['const pad = navigator; settings.get("vibrate")', []],
    ['window.addEventListener("deviceorientation", go)', ['motion']],
    ['addEventListener(`devicemotion`, go)', ['motion']],
    ['window.ondeviceorientation = go', ['motion']],
    ['say("deviceorientation is a word")', []],
    ['const geo = navigator.geolocation; geo?.watchPosition(go)', ['location']],
    [
      'navigator.vibrate(1); navigator.geolocation; ondevicemotion; on("devicemotion")',
      ['vibrate', 'motion', 'location']
    ]
  ])
    assert.deepEqual(sensesOf(code), senses, code);
});

test('a package names what its game asks of a phone, on the platforms of phones', async t => {
  const wing = path.resolve(import.meta.dirname, '..'),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-senses-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'src'));
  const manifest = async (target, code, project = {}) => {
    fs.writeFileSync(
      path.join(dir, 'wing.project.json'),
      JSON.stringify({ id: 'held', title: 'Held', width: 320, height: 400, mode: '2d', ...project })
    );
    fs.writeFileSync(
      path.join(dir, 'src/main.ts'),
      `import {wingPlay} from '@egret/wing/runtime';await wingPlay({width:320,height:400,setup(){${code}}});`
    );
    const { entries } = await nativeProject(
      {
        projectDir: dir,
        vendorDir: path.join(wing, 'vendor'),
        sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs'),
        rsdkRoot: path.dirname(wing)
      },
      target
    );
    assert.ok(entries['native-senses.mjs']);
    return JSON.parse(entries['project.json']);
  };
  const asks =
    "navigator.vibrate(9);addEventListener('devicemotion',(event:DeviceMotionEvent)=>console.log(event));navigator.geolocation.getCurrentPosition(console.log)";
  for (const target of ['android', 'ios', 'harmonyos', 'pc']) {
    const { nativeSenses, locationPurpose } = await manifest(target, asks, { locationPurpose: '在图上标出您的位置' });
    const isPhone = target !== 'pc';
    assert.deepEqual(nativeSenses, isPhone ? ['vibrate', 'motion', 'location'] : undefined, target);
    assert.equal(locationPurpose, isPhone ? '在图上标出您的位置' : undefined, target);
    const plain = await manifest(target, 'console.log(navigator.language)', { locationPurpose: '没有用到' });
    assert.equal('nativeSenses' in plain || 'locationPurpose' in plain, false, target);
  }
  assert.equal('locationPurpose' in (await manifest('ios', asks)), false);
  // In a page these are names of their own as well as of `window`.
  assert.deepEqual((await manifest('android', 'ondevicemotion = console.log')).nativeSenses, ['motion']);
});
