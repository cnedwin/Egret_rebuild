// SPDX-License-Identifier: Apache-2.0
// The actual Play browser entry, driven by a scripted standard pad owned by this fixture.
// This tests sampled channels and routing, not a physical controller, platform support or timing.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createFloatingStickServer, route } from '../../examples/play/verify-floating-stick.mjs';

const [library, output, executablePath] = process.argv.slice(2);
if (![library, output, executablePath].every(file => file && path.isAbsolute(file)))
  throw Error('Usage: node tests/web/play-gamepad-browser.mjs <Playwright index.mjs> <new output directory> <Chrome executable>');
await mkdir(output, { recursive: false });
const { chromium } = await import(pathToFileURL(library).href);
const { server, origin } = await createFloatingStickServer();
let browser;
const report = { pass: false, checks: [], errors: [], samples: [] };
try {
  browser = await chromium.launch({
    executablePath,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  report.browser = browser.version();
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', error => report.errors.push(String(error)));
  await page.goto(origin + route);
  const fixture = await page.evaluateHandle(async () => {
    const { play } = await import('@egret/engine/play');
    const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
    const pad = {
      index: 2, id: 'Scripted Play controller', mapping: 'standard', connected: true,
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0]
    };
    let readCount = 0, version = 0, failed = false, connected = true, taps = 0, initial, modal, saved;
    const samples = [];
    const faults = [];
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => {
      readCount++;
      if (failed) throw Error('Fixture read failed');
      return connected ? [null, null, pad] : [];
    } });
    const named = ['a', 'l2', 'r2', 'l3', 'r3'];
    let game;
    try {
      game = await play({ width: 640, height: 360, backend: 'webgl2', audio: false,
        onError: error => faults.push(String(error)),
        setup(g) { initial = typeof g.keys.gamepad === 'function' ? g.keys.gamepad() === undefined : null; },
        update(_dt, g) {
          if (typeof g.keys.gamepad !== 'function') return;
          const readsBefore = readCount;
          const raw = g.keys.gamepad();
          const same = raw === g.keys.gamepad();
          const read = raw === undefined ? null : {
            index: raw.index, id: raw.id, standard: raw.standard, frozen: Object.isFrozen(raw),
            buttonCount: raw.buttonCount, axisCount: raw.axisCount,
            trigger: [raw.value(6), raw.value(7)], rawAxis: [raw.axis(0), raw.axis(1)],
            stick: raw.stick('left')
          };
          const logicalAxis = g.keys.axis(), look = g.keys.look();
          samples.push({ version, read, same, extraPolls: readCount - readsBefore,
            down: named.filter(name => g.keys.down('pad:' + name)),
            pressed: named.filter(name => g.keys.pressed('pad:' + name)),
            released: named.filter(name => g.keys.released('pad:' + name)), logicalAxis, look });
          if (raw !== undefined) saved = raw;
        }
      });
    } catch (error) {
      if (original === undefined) delete navigator.getGamepads;
      else Object.defineProperty(navigator, 'getGamepads', original);
      throw error;
    }
    return {
      supported: () => typeof game.keys.gamepad === 'function',
      initial: () => initial,
      set({ buttons = {}, axes = [0, 0, 0, 0], mapping = 'standard', present = true, fail = false }) {
        for (const [index, button] of pad.buttons.entries()) {
          const state = buttons[index] ?? { pressed: false, value: 0 };
          button.pressed = state.pressed;
          button.value = state.value;
        }
        pad.axes = axes;
        pad.mapping = mapping;
        connected = present;
        failed = fail;
        return ++version;
      },
      samples: v => samples.filter(sample => sample.version === v),
      current: () => ({ absent: game.keys.gamepad() === undefined, readCount, taps, faults,
        savedValues: saved === undefined ? null : [saved.value(6), saved.axis(0)] }),
      blur() { window.dispatchEvent(new Event('blur')); },
      focus() { window.dispatchEvent(new Event('focus')); },
      openModal() {
        modal = game.show({ label: 'Pad ownership', modal: true,
          root: { type: 'button', name: 'act', text: 'Act', x: 100, y: 100, width: 100, height: 44 }
        }, { bind: { act: { tap: () => { taps++; } } } });
      },
      closeModal() { modal.close(); },
      async close() {
        try {
          await game.dispose();
          return game.keys.gamepad() === undefined;
        } finally {
          if (original === undefined) delete navigator.getGamepads;
          else Object.defineProperty(navigator, 'getGamepads', original);
        }
      }
    };
  });
  const frames = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
  const set = async options => {
    const version = await fixture.evaluate((f, value) => f.set(value), options);
    await page.waitForFunction(([f, v]) => f.samples(v).length > 0, [fixture, version]);
    await frames();
    const samples = await fixture.evaluate((f, v) => f.samples(v), version);
    assert.ok(samples.every(sample => sample.same && sample.extraPolls === 0), 'raw access never polls the host');
    report.samples.push({ version, samples });
    return samples;
  };
  const on = value => ({ pressed: true, value });
  const partial = value => ({ pressed: false, value });
  const check = (name, condition) => {
    assert.ok(condition, name);
    report.checks.push(name);
  };
  try {
    check('PlayKeys exposes the existing sampled pad', await fixture.evaluate(f => f.supported()));
    check('no sample during initial setup', await fixture.evaluate(f => f.initial()));
    const pressed = await set({ buttons: { 6: partial(0.49), 7: partial(0.5), 10: on(1), 11: on(1) }, axes: [0.34, 0.35, 0, 0] });
    const first = pressed[0];
    check('raw channels and immutable read-only interface', first.read.index === 2 && first.read.standard && first.read.frozen && first.read.buttonCount === 17 && first.read.axisCount === 4);
    assert.deepEqual(first.read.trigger, [0.49, 0.5]);
    assert.deepEqual(first.read.rawAxis, [0.34, 0.35]);
    check('raw axes retain thresholds independently of normalized movement', first.read.stick.x !== first.read.rawAxis[0] && first.logicalAxis.x === first.read.stick.x);
    check('L3 and R3 press edges and hold; analog values do not invent trigger presses',
      pressed.filter(s => s.pressed.includes('l3')).length === 1 && pressed.filter(s => s.pressed.includes('r3')).length === 1 &&
      pressed.every(s => s.down.includes('l3') && s.down.includes('r3') && !s.down.includes('l2') && !s.down.includes('r2')));
    const released = await set({});
    check('stick click release edges', released.filter(s => s.released.includes('l3')).length === 1 && released.filter(s => s.released.includes('r3')).length === 1);
    await fixture.evaluate(f => f.openModal());
    const modal = await set({ buttons: { 0: on(1) } });
    check('modal activation keeps existing routed ownership', modal.every(s => !s.pressed.includes('a') && !s.down.includes('a')) && (await fixture.evaluate(f => f.current())).taps === 1);
    await fixture.evaluate(f => f.closeModal());
    await set({});
    const nonstandard = await set({ mapping: '', buttons: { 6: partial(0.42), 10: on(1) }, axes: [0.3, -0.2, 0, 0] });
    check('nonstandard mapping keeps numeric raw readings only', nonstandard[0].read.standard === false && nonstandard[0].read.trigger[0] === 0.42 && nonstandard[0].read.rawAxis[0] === 0.3 && nonstandard.every(s => !s.down.includes('l3') && s.logicalAxis.x === 0));
    await set({ buttons: { 6: partial(0.5), 10: on(1) }, axes: [0.7, 0.2, 0, 0] });
    const missing = await set({ present: false });
    check('disconnect has no current sample and retires stick click', missing.every(s => s.read === null && !s.down.includes('l3') && s.logicalAxis.x === 0) && missing.some(s => s.released.includes('l3')));
    const connected = await set({ buttons: { 6: partial(0.5), 10: on(1) }, axes: [0.7, 0.2, 0, 0] });
    check('reconnected pad reports its own new sample', connected[0].read !== null && connected[0].pressed.includes('l3'));
    const failed = await set({ fail: true });
    check('failed host read cannot publish stale raw or logical values', failed.every(s => s.read === null && !s.down.includes('l3') && s.logicalAxis.x === 0 && s.look.x === 0));
    assert.deepEqual((await fixture.evaluate(f => f.current())).savedValues, [0, 0]);
    await set({ buttons: { 6: partial(0.5), 10: on(1) }, axes: [0.6, 0.2, 0, 0] });
    await fixture.evaluate(f => f.blur());
    const blurred = await fixture.evaluate(f => f.current());
    await frames();
    const stillBlurred = await fixture.evaluate(f => f.current());
    check('blur releases live raw face and pauses polling', blurred.absent && stillBlurred.absent && blurred.readCount === stillBlurred.readCount);
    assert.deepEqual(stillBlurred.savedValues, [0, 0]);
    await fixture.evaluate(f => f.focus());
    const focused = await set({ axes: [0.35, 0.34, 0, 0] });
    check('focus obtains a fresh sample', focused[0].read.rawAxis[0] === 0.35);
    check('no application faults', (await fixture.evaluate(f => f.current())).faults.length === 0);
  } finally {
    const supported = await fixture.evaluate(f => f.supported());
    if (supported) check('disposed game no longer supplies the pad', await fixture.evaluate(f => f.close()));
    else await fixture.evaluate(f => f.close()).catch(() => {});
  }
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ pass: report.pass, browser: report.browser, checks: report.checks, errors: report.errors, failure: report.failure }));
}
