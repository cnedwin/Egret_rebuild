// Node 22.18+, adb, USB-authorized physical phone, Chrome open in landscape.
// node checks/profile-android.mjs --ram-gb=2 --stage=<local-Wing-preview-URL>
// Optional --serial=... --adb=... --out=... --surface=<exact Chrome buffer-layer name>.
// --desktop-port=... validates the same sampler at 4× CPU in a disposable local Chrome profile.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { frameWindow, phaseWindows } from './frame-window.mjs';
import { launch } from '../tests/fixtures.ts';
import { step, chooseCard } from '../src/rules.ts';
import { snapshot } from '../src/state.ts';
import { steer, chooseAutoplayCard } from '../src/autoplay.ts';

const opts = Object.fromEntries(
  process.argv.slice(2).map(s => {
    const i = s.indexOf('=');
    return [s.slice(2, i), s.slice(i + 1)];
  })
);
if (process.argv.includes('--help')) {
  console.log(
    'node checks/profile-android.mjs --stage=<Wing preview URL> --ram-gb=2|3 [--serial=<USB serial>] [--adb=<adb>] [--surface=<Chrome surface>] [--out=<directory>]'
  );
  console.log(
    'Desktop: node checks/profile-android.mjs --stage=<Wing preview URL> --desktop-port=<Chromium debug port> [--out=<directory>]'
  );
  console.log(
    'List exact Chrome buffer-layer names with adb shell dumpsys SurfaceFlinger --list. A missing surface leaves physical FPS unverified.'
  );
  process.exit(0);
}
if (!opts.stage) throw Error('Pass --stage=<your local Wing preview URL>.');
const stage = new URL(opts.stage);
stage.searchParams.delete('autoplay');
const output = resolve(opts.out ?? join(tmpdir(), 'fogharbor-frames-' + Date.now()));
const wait = ms => new Promise(ok => setTimeout(ok, ms));
const save = (name, value) => writeFileSync(join(output, name + '.json'), JSON.stringify(value, null, 2));
const isPhone = !opts['desktop-port'];
let serial = opts.serial,
  debugPort = opts['desktop-port'],
  reversePort,
  tab,
  cdp,
  surface;
function adb(...args) {
  return execFileSync(opts.adb ?? 'adb', [...(serial ? ['-s', serial] : []), ...args], {
    encoding: 'utf8',
    timeout: 7000,
    windowsHide: true
  }).trim();
}
const device = { type: isPhone ? 'usb-android' : 'desktop-surrogate', declaredRamGB: Number(opts['ram-gb']) || null };
function phone() {
  const list = adb('devices', '-l')
    .split(/\r?\n/)
    .map(s => s.trim().split(/\s+/))
    .filter(s => s[1] === 'device');
  if (!serial && list.length === 1) serial = list[0][0];
  if (!serial || !list.some(s => s[0] === serial)) throw Error('Select one USB-authorized phone with --serial.');
  if (!list.find(s => s[0] === serial).some(v => v.startsWith('usb:')) && !adb('get-devpath').startsWith('usb:')) {
    const usbSerial = execFileSync(opts.adb ?? 'adb', ['-d', 'get-serialno'], {
      encoding: 'utf8',
      timeout: 7000,
      windowsHide: true
    }).trim();
    if (usbSerial !== serial) throw Error('Could not confirm a USB hardware transport for this device.');
  }
  const prop = key => adb('shell', 'getprop', key);
  const ram = /MemTotal:\s*(\d+) kB/.exec(adb('shell', 'cat', '/proc/meminfo'));
  if (!ram) throw Error('Could not read physical usable RAM.');
  Object.assign(device, {
    manufacturer: prop('ro.product.manufacturer'),
    model: prop('ro.product.model'),
    android: prop('ro.build.version.release'),
    usableRamKiB: Number(ram[1])
  });
  const virtual = [prop('ro.kernel.qemu'), prop('ro.boot.qemu')].includes('1') || serial.startsWith('emulator-');
  const gb = device.declaredRamGB,
    usable = device.usableRamKiB / 1048576;
  if (virtual || ![2, 3].includes(gb) || usable < gb * 0.7 || usable > gb * 1.04)
    throw Error(
      'Physical device and marketed RAM of 2 or 3 GB must match measured MemTotal: ' + JSON.stringify(device)
    );
  if (!['localhost', '127.0.0.1'].includes(stage.hostname)) throw Error('Use a local Wing stage URL for USB reverse.');
  if (opts.surface && !/^[\w\s.()/#:@\-,\[\]]+$/.test(opts.surface))
    throw Error('Unexpected characters in SurfaceFlinger layer name.');
  // An ephemeral reverse port gives this test its own browser storage origin.
  reversePort = Number(adb('reverse', 'tcp:0', 'tcp:' + (stage.port || 80)));
  if (!reversePort) throw Error('adb reverse tcp:0 did not allocate a port.');
  stage.hostname = '127.0.0.1';
  stage.port = String(reversePort);
  debugPort = Number(adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote'));
  if (!debugPort) throw Error('Could not allocate a Chrome debug port.');
}
async function connect(endpoint) {
  const ws = new WebSocket(endpoint),
    pending = new Map();
  let id = 0;
  await new Promise((ok, fail) => {
    ws.addEventListener('open', ok, { once: true });
    ws.addEventListener('error', fail, { once: true });
  });
  ws.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data),
      reply = pending.get(msg.id);
    if (!reply) return;
    pending.delete(msg.id);
    if (msg.error) reply.fail(Error(msg.error.message));
    else reply.ok(msg.result);
  });
  return {
    close: () => ws.close(),
    send(method, params = {}) {
      return new Promise((ok, fail) => {
        const n = ++id,
          timer = setTimeout(() => {
            pending.delete(n);
            fail(Error('CDP timed out: ' + method));
          }, 20000);
        pending.set(n, {
          ok: r => {
            clearTimeout(timer);
            ok(r);
          },
          fail: e => {
            clearTimeout(timer);
            fail(e);
          }
        });
        ws.send(JSON.stringify({ id: n, method, params }));
      });
    }
  };
}
const local = key => 'http://127.0.0.1:' + debugPort + '/json/' + key;
async function evaluate(expression) {
  const v = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (v.exceptionDetails) throw Error(v.exceptionDetails.exception?.description ?? v.exceptionDetails.text);
  return v.result.value;
}
async function until(check, ms = 17000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await check()) return;
    await wait(100);
  }
  throw Error('Stage did not reach the required state within ' + ms + ' ms.');
}
function checkpoint() {
  const r = launch(83);
  let next = 0,
    move = { x: 0, y: 0 };
  while (r.time < 205) {
    if (r.phase === 'draft') {
      chooseCard(chooseAutoplayCard(r));
      continue;
    }
    if (r.phase === 'end' || r.phase === 'rescue') break;
    if (r.time >= next) {
      next = r.time + 0.18 - 1e-9;
      move = steer(r);
    }
    const events = step(1 / 30, move);
    if (events.some(e => e.type === 'evolutionStart') && r.time > 174) return snapshot();
  }
  throw Error('Seed 83 did not generate its expected evolution.');
}
function sampler() {
  const h = (window.fogharborPerf = { rows: [], draws: 0, hooks: [] });
  const hook = (proto, key, label) => {
    const original = proto?.[key];
    if (!original) return;
    proto[key] = function (...a) {
      h.draws++;
      h.backend = label;
      return original.apply(this, a);
    };
    h.hooks.push(label);
  };
  hook(window.GPUQueue?.prototype, 'submit', 'WebGPU');
  for (const p of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype]) {
    for (const key of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'])
      hook(p, key, 'WebGL');
  }
  let previous = 0;
  function frame(t) {
    const r = h.state?.run;
    if (r && window.__wingController?.wing.scenes.current === 'field') {
      const evolution = r.evolutionScene?.elapsed ?? -1;
      if (h.start == null && evolution >= 0.06) h.start = t;
      if (h.start != null && t < h.start + 30000)
        h.rows.push({
          t,
          phase: r.phase,
          at: r.time,
          hp: r.hp,
          evolution,
          stagesSeen: r.formations?.length,
          visible: r.visibleFoes,
          stage: r.discharge?.stage ?? '',
          cursor: r.discharge?.cursor ?? 0,
          rendered: h.swarm?.visible ?? 0,
          slots: h.swarm?.slots ?? 0,
          quads: h.swarm?.quads ?? 0,
          submittedQuads: h.swarm?.submittedQuads ?? 0,
          reassigned: h.swarm?.slotReassignments ?? 0,
          kills: r.bestDischargeKills,
          stars: r.galaxy?.pending ?? 0,
          xp: r.lastGalaxyValue,
          credited: r.lastGalaxyCredited,
          drew: h.draws !== previous
        });
      if (h.start != null && t >= h.start + 30000) h.done = true;
    }
    previous = h.draws;
    if (!h.done) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
function readSurface(set) {
  // Android's middle timestamp is actual presentation time (CLOCK_MONOTONIC).
  const raw = adb('shell', "dumpsys SurfaceFlinger --latency '" + surface + "'");
  for (const line of raw.split(/\r?\n/).slice(1)) {
    const values = line.trim().split(/\s+/);
    if (values.length !== 3 || !/^\d+$/.test(values[1])) continue;
    const t = BigInt(values[1]);
    if (t > 0n && t < 9223372036854775807n) set.add(t.toString());
  }
}
async function sample(label, fixture) {
  tab = await (await fetch(local('new?about:blank'), { method: 'PUT' })).json();
  cdp = await connect(tab.webSocketDebuggerUrl);
  try {
    await cdp.send('Page.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + sampler.toString() + ')()' });
    await cdp.send('Page.navigate', { url: stage.href });
    await until(() => evaluate("window.__wingController?.wing?.scenes.current==='title'"));
    await evaluate(
      'window.fogharborReload=true;__wingController.wing.progress.save("auto",' + JSON.stringify(fixture) + ')'
    );
    await cdp.send('Page.reload', { ignoreCache: false });
    await until(() =>
      evaluate("!window.fogharborReload && window.__wingController?.wing?.scenes.current==='title'").catch(() => false)
    );
    const display = await evaluate(
      '({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,chrome:navigator.userAgent})'
    );
    if (display.width <= display.height) throw Error('Rotate the physical phone to landscape before profiling.');
    if (!isPhone) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await evaluate(
      '(async()=>{const url=id=>performance.getEntriesByType("resource").find(e=>e.name.includes("/src/"+id+".ts")).name;' +
        'const h=window.fogharborPerf;h.state=(await import(url("state"))).state;h.pick=(await import(url("autoplay"))).chooseAutoplayCard;' +
        'h.swarm=(await import(url("scenes/swarm"))).profileSwarm();' +
        'const s=await import(url("session")),c=window.__wingController;s.resumeGame(c.runtime.rawGame,c.wing);})()'
    );
    await until(() => evaluate('window.fogharborPerf.start!=null'));
    if (isPhone && opts.surface && !surface) {
      const layers = adb('shell', 'dumpsys', 'SurfaceFlinger', '--list').split(/\r?\n/);
      if (!layers.includes(opts.surface) || !/(chrome|chromium)/i.test(opts.surface))
        throw Error('Requested Chrome buffer surface not found in dumpsys SurfaceFlinger --list.');
      surface = opts.surface;
    }
    const present = new Set();
    let lastRead = 0;
    await until(async () => {
      if (surface && Date.now() - lastRead > 700) {
        readSurface(present);
        lastRead = Date.now();
      }
      const state = await evaluate(
        '(()=>{const h=window.fogharborPerf,r=h.state.run;return {done:h.done,key:r.phase==="draft"?h.pick(r)+1:0};})()'
      );
      if (state.key) {
        const key = String(state.key),
          params = { key, code: 'Digit' + key, windowsVirtualKeyCode: 48 + state.key };
        await cdp.send('Input.dispatchKeyEvent', { ...params, type: 'keyDown' });
        await wait(60);
        await cdp.send('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
      }
      return state.done;
    }, 45000);
    if (surface) readSurface(present);
    const h = await evaluate('(()=>{const {rows,start,backend}=fogharborPerf;return {rows,start,backend}})()');
    const metrics = frameWindow(
        h.rows.filter(r => r.drew).map(r => r.t),
        h.start
      ),
      phases = phaseWindows(h.rows);
    const peak = key => Math.max(...h.rows.map(r => r[key] ?? 0));
    const scores = {
      visible: peak('visible'),
      rendered: peak('rendered'),
      peakSlotActors: peak('slots'),
      peakBatchedQuads: peak('quads'),
      peakSubmittedQuads: peak('submittedQuads'),
      slotReassignments: peak('reassigned'),
      kills: peak('kills'),
      stars: peak('stars'),
      xp: peak('xp'),
      credited: peak('credited')
    };
    // Map the page clock onto device monotonic time using a timestamp from
    // the Chrome process itself (CDP Performance uses timeTicks on Android).
    let presented = null;
    if (surface && present.size) {
      await cdp.send('Performance.enable', { timeDomain: 'timeTicks' });
      const before = await evaluate('performance.now()'),
        performance = await cdp.send('Performance.getMetrics'),
        after = await evaluate('performance.now()');
      const tick = performance.metrics.find(x => x.name === 'Timestamp')?.value;
      if (tick != null) {
        const offset = tick * 1000 - (before + after) / 2;
        presented = {
          clockUncertaintyMs: (after - before) / 2,
          ...frameWindow(
            [...present].map(s => Number(BigInt(s) / 1000n) / 1000 - offset),
            h.start
          )
        };
      }
    }
    const summary = {
      label,
      display,
      backend: h.backend,
      submitted: metrics,
      phases,
      scores,
      presented,
      requiredContent:
        scores.rendered >= 200 &&
        scores.kills >= 200 &&
        scores.stars > 0 &&
        scores.xp > 0 &&
        scores.credited === scores.xp &&
        phases.firstRelease.ms > 0
    };
    save(label, { ...summary, rows: h.rows, surface, actualPresentNs: [...present] });
    return summary;
  } finally {
    cdp.close();
    cdp = null;
    await fetch(local('close/' + tab.id)).catch(() => {});
    tab = null;
  }
}
try {
  mkdirSync(output, { recursive: true });
  if (isPhone) phone();
  save('device', device);
  const fixture = checkpoint();
  save('fixture', {
    seed: 83,
    at: fixture.run.time,
    level: fixture.run.level,
    sha256: createHash('sha256').update(JSON.stringify(fixture)).digest('hex'),
    logicalStage: [960, 540],
    gameSpeed: 1,
    cpuThrottle: isPhone ? 1 : 4
  });
  console.log('Profile directory', output);
  const runs = [];
  for (const label of ['warmup', 'run1', 'run2', 'run3']) {
    const result = await sample(label, fixture);
    console.log(
      label,
      result.scores,
      result.submitted.worstSliding,
      result.presented?.worstSliding ?? 'no presentation timestamps'
    );
    if (label !== 'warmup') runs.push(result);
  }
  const qualified =
    isPhone &&
    runs.every(
      r =>
        r.requiredContent &&
        r.presented?.worstSliding >= 30 &&
        r.presented.p95Ms <= 33.3 &&
        r.submitted.worstSliding >= 30 &&
        r.submitted.p95Ms <= 33.3
    );
  save('summary', {
    device,
    qualified,
    runs: runs.map(({ submitted, presented, phases, scores, backend }) => ({
      backend,
      scores,
      phases,
      submitted: { ...submitted, gapsMs: undefined },
      presented: presented ? { ...presented, gapsMs: undefined } : null
    }))
  });
  console.log(qualified ? 'Physical presentation target reached' : 'Physical presentation target unverified or missed');
} catch (error) {
  save('failure', { message: error.message, device, qualified: false });
  throw error;
} finally {
  if (isPhone && debugPort)
    try {
      adb('forward', '--remove', 'tcp:' + debugPort);
    } catch {}
  if (reversePort)
    try {
      adb('reverse', '--remove', 'tcp:' + reversePort);
    } catch {}
}
