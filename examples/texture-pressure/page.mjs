// SPDX-License-Identifier: Apache-2.0
// The page side of the texture pressure comparison: makes one scene with createBrowserGame, runs a fixed number of
// steps on the game's own loop, times and counts every frame, and hands over the pixels of fixed steps.
// measure.mjs opens it with ?scene=, ?backend= and calls window.__pressure.
import * as engine from '@egret/engine';
import * as gameEntry from '@egret/engine/web/game';
import { sceneOf } from './catalog.mjs';
import { countCanvas, countGpu } from './counters.mjs';
import { MAKERS } from './scenes.mjs';
import { writableOf } from './writable.mjs';

const { createBrowserGame } = gameEntry,
  query = new URLSearchParams(location.search),
  scene = sceneOf(query.get('scene')),
  backend = query.get('backend') === 'webgpu' ? 'webgpu' : 'webgl2',
  canvas = document.querySelector('#scene');
const say = text => void (document.querySelector('#say').textContent = text);
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const codeOf = error => ({
  code: String(error?.code ?? error?.name ?? 'Error'),
  cause: error?.cause?.code === undefined ? undefined : String(error.cause.code),
  message: String(error?.message ?? error).slice(0, 300)
});
const urlOf = name => new URL('/assets/' + (name.includes('.') ? name : name + '.png'), location.href).href;

let game, counter, made, failure;
/** What the loop does on each turn; the parts below take turns in setting it. */
let onUpdate = () => {},
  onAfter = () => {},
  onTiming = () => {};
const warnings = new Map(),
  contextChanges = [],
  visibility = [];
document.addEventListener('visibilitychange', () => visibility.push([document.visibilityState, performance.now()]));

/** The time between two frames of this display, from frames in which the page does nothing. */
async function displayInterval() {
  const times = [];
  for (let index = 0; index < 31; index++) times.push(await new Promise(requestAnimationFrame));
  const gaps = times
    .slice(1)
    .map((time, index) => time - times[index])
    .sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

/** The canvas as it is at the end of this turn, before the browser shows it. */
const copy = Object.assign(document.createElement('canvas'), { width: scene?.width, height: scene?.height }),
  copied = copy.getContext('2d', { willReadFrequently: true });
function grab(name) {
  copied.clearRect(0, 0, copy.width, copy.height);
  copied.drawImage(canvas, 0, 0);
  const { data } = copied.getImageData(0, 0, copy.width, copy.height);
  return fetch('/shot?name=' + encodeURIComponent(name) + '&width=' + copy.width + '&height=' + copy.height, {
    method: 'POST',
    body: data
  }).then(response => {
    if (!response.ok) throw new Error('Could not save ' + name + ': HTTP ' + response.status);
  });
}
/**
 * Waits for the turn on which something is drawn for the `times`th time, and copies the canvas on it when `name` is
 * given: `true` then, `false` when the time ran out or the game stopped.
 */
async function drawnFrame({ times = 1, limit = 8000, name } = {}) {
  let sent;
  const seen = await new Promise(resolve => {
    const ends = performance.now() + limit;
    let left = times;
    const end = value => {
      clearInterval(timer);
      onAfter = () => {};
      resolve(value);
    };
    const timer = setInterval(() => {
      if (failure !== undefined || performance.now() >= ends) end(false);
    }, 50);
    onAfter = () => {
      if (counter.tally.drawsSoFar() === 0 || --left > 0) return;
      if (name !== undefined) sent = grab(name);
      end(true);
    };
  });
  await sent;
  return seen;
}

/** Makes the game and the scene, and draws its first frame. */
async function load(manual = false) {
  const refresh = manual ? undefined : await displayInterval();
  canvas.width = scene.width;
  canvas.height = scene.height;
  canvas.style.width = scene.width + 'px';
  canvas.style.height = scene.height + 'px';
  counter =
    backend === 'webgpu'
      ? countGpu(navigator.gpu)
      : countCanvas(canvas, { mark: query.has('cold') ? Number(query.get('cold')) : undefined });
  const began = performance.now();
  game = await createBrowserGame({
    canvas,
    width: scene.width,
    height: scene.height,
    backend,
    pixelRatio: 1,
    clearColor: 0x101820,
    autoStart: false,
    pointer: false,
    keyboard: false,
    measureSharedFrames: true,
    ...(scene.effects && { effects: true }),
    ktx2: { transcoderUrl: '/basis/basis_transcoder.js', wasmUrl: '/basis/basis_transcoder.wasm' },
    update: () => onUpdate(),
    afterFrame: () => onAfter(),
    // The counts of one turn are taken at its end, so that each turn starts from nothing.
    onFrameTiming: sample => onTiming(sample, counter.tally.take()),
    onWarning: ({ code }) => warnings.set(code, (warnings.get(code) ?? 0) + 1),
    onError: error => void (failure ??= codeOf(error))
  });
  game.onContextChange(change => contextChanges.push([change, performance.now()]));
  const opened = performance.now();
  try {
    const leases = [];
    // At most this many are asked for at once: the engine lets 256 pictures wait and refuses more.
    for (let index = 0; index < scene.pictures.length; index += 128)
      leases.push(
        ...(await Promise.all(scene.pictures.slice(index, index + 128).map(name => game.loadTexture(urlOf(name)))))
      );
    made = await MAKERS[scene.name]({
      game,
      stage: game.stage,
      leases,
      load: name => game.loadTexture(urlOf(name)),
      pixelsOf: async name => new Uint8Array(await (await fetch('/pixels/' + name)).arrayBuffer()),
      writable: writableOf
    });
    made.pose(0);
    await made.settled?.();
    made.pose(0);
  } catch (error) {
    if (manual || typeof error?.code !== 'string') throw error;
    return { refresh, openMs: opened - began, refused: codeOf(error) };
  }
  if (manual) return;
  // The startup picture has pose zero. Hold shader time there too, even if the GPU takes several turns to draw.
  if (scene.timed) game.engine.clock.setTimeScale(0);
  const loaded = performance.now();
  let first;
  onTiming = (sample, counts) => {
    if (counts.draws > 0 && !first)
      first = {
        cpuMs: sample.callbackEndMs - sample.callbackStartMs,
        cumulative: counter.tally.totals().writtenBytes,
        ...counts
      };
  };
  counter.tally.take();
  game.loop.start();
  const drawn = await drawnFrame({ limit: 3000 });
  const shown = performance.now();
  if (drawn) await game.host.whenIdle();
  const idle = performance.now();
  // The picture the page shows first, to compare with the same step once everything has had its time.
  if (drawn) await drawnFrame({ name: 'first' });
  onTiming = () => {};
  // Programs may be on their way after the first frame; they count as part of the start.
  const ends = performance.now() + 5000;
  while (counter.tally.programs().waiting > 0 && performance.now() < ends) await pause(20);
  return {
    programs: counter.tally.programs(),
    refresh,
    renderer: counter.describe(),
    openMs: opened - began,
    loadMs: loaded - opened,
    firstFrameMs: drawn ? shown - loaded : undefined,
    firstFrameIdleMs: drawn ? idle - loaded : undefined,
    firstFrameCpuMs: first?.cpuMs,
    firstFrameUploadBytes: first?.writtenBytes,
    throughFirstFrameUploadBytes: first?.cumulative,
    startMs: drawn ? idle - began : undefined,
    drawn,
    usage: game.getFrameUsage(),
    failure
  };
}

/** Runs `steps` steps from step `from` on, one on each turn of the loop, and gives one row for each turn. */
async function run(steps, from = 0) {
  const rows = [];
  let step = 0,
    done;
  const finished = new Promise(resolve => (done = resolve));
  if (from === 0) {
    counter.tally.restartPeak();
    if (scene.timed) game.engine.clock.setTimeScale(1);
  }
  onUpdate = () => {
    if (step < steps) made.pose(from + step++);
  };
  onTiming = (sample, counts) => {
    const usage = game.getFrameUsage();
    rows.push({
      at: sample.rafTimestampMs,
      cpu: sample.callbackEndMs - sample.callbackStartMs,
      render: sample.renderMs,
      outcome: sample.outcome,
      batches: sample.preparation?.batches,
      pages: usage.pages,
      // The first turn of a part comes after a pause that the measuring made.
      fresh: rows.length === 0,
      ...counts
    });
    if (step >= steps || sample.outcome === 'failed') done();
  };
  const began = performance.now(),
    limit = setTimeout(() => done('timeout'), steps * 60 + 30000),
    // A game that stopped before this has no turns to wait for.
    end = failure === undefined ? await finished : undefined;
  clearTimeout(limit);
  onUpdate = onTiming = () => {};
  return {
    steps: step,
    asked: steps,
    timeout: end === 'timeout',
    seconds: (performance.now() - began) / 1000,
    rows,
    textures: counter.tally.textures(),
    scene: made.counts?.(),
    failure
  };
}

/** A fresh game has a fresh clock. Drive it by step only here, outside the measurement of the real loop. */
async function timedShots(steps) {
  await load(true);
  const seen = {};
  let frame = 0;
  game.engine.advanceTime(0);
  for (const step of steps) {
    while (frame < step) game.engine.advanceTime(++frame / 60);
    made.pose(step);
    await game.host.whenIdle();
    if (game.drawFrame(game.frame) === undefined) throw new Error('Could not draw step ' + step);
    await grab('step-' + step);
    seen[step] = true;
  }
  return { seen, failure };
}

/** The canvas at fixed steps, each once its pictures have come and some frames have been drawn. */
async function shots(steps = scene.shots, prefix = 'step') {
  const seen = {};
  for (const step of steps) {
    made.pose(step);
    try {
      await made.settled?.();
      made.pose(step);
      await made.settled?.();
    } catch (error) {
      seen[step] = codeOf(error);
      continue;
    }
    // A few frames and a moment more, for an engine that brings pictures in over several frames.
    await drawnFrame({ times: 4, limit: 2000 });
    await pause(100);
    seen[step] = await drawnFrame({ name: prefix + '-' + step, limit: 2000 });
  }
  return { seen, failure };
}

/** Takes the device away, gives it back, and measures until something is drawn again. */
async function lose() {
  const native = counter.device(),
    began = performance.now();
  let uploadBytes = 0;
  onTiming = (_sample, counts) => void (uploadBytes += counts.writtenBytes);
  if (native.context !== undefined) {
    const extension = native.context.getExtension('WEBGL_lose_context');
    extension.loseContext();
    await pause(200);
    extension.restoreContext();
  } else {
    native.device.destroy();
    await native.device.lost;
    await pause(50);
  }
  const restored = () => contextChanges.find(([change, at]) => change === 'restored' && at > began)?.[1];
  while (restored() === undefined && failure === undefined && performance.now() - began < 10000) await pause(10);
  const drawn = await drawnFrame({ times: 2 });
  onTiming = () => {};
  return {
    drawn: drawn && restored() !== undefined,
    ms: (restored() ?? NaN) - began,
    uploadBytes,
    changes: contextChanges.map(([change, at]) => [change, Math.round(at - began)]),
    failure
  };
}

/** Tells the engine that the device is short of memory, and what it let go and what it had to send again. */
async function press() {
  if (gameEntry.reportMemoryPressure === undefined) return { told: false };
  const before = counter.tally.textures();
  let uploadBytes = 0;
  onTiming = (_sample, counts) => void (uploadBytes += counts.writtenBytes);
  gameEntry.reportMemoryPressure('critical');
  const drawn = await drawnFrame({ times: 10 }),
    after = counter.tally.textures();
  // A recent peak can protect the large scene for 120 frames. Keep only the four visible atlases in use,
  // record the quiet period separately, then check what a second warning actually releases.
  const quiet = drawn && (await drawnFrame({ times: 130, limit: 30000 })),
    rested = counter.tally.textures();
  if (quiet) gameEntry.reportMemoryPressure('critical');
  const redrawn = quiet && (await drawnFrame({ times: 10 })),
    repeated = counter.tally.textures();
  onTiming = () => {};
  return {
    told: true,
    redrawn,
    secondTold: quiet,
    quietBytes: quiet ? rested.pageBytes + rested.targetBytes : undefined,
    repeatedBytes: redrawn ? repeated.pageBytes + repeated.targetBytes : undefined,
    beforeBytes: before.pageBytes + before.targetBytes,
    afterBytes: after.pageBytes + after.targetBytes,
    uploadBytes,
    failure
  };
}

window.__pressure = {
  check: async () => (await import('./count-check.mjs')).check(backend),
  load,
  run,
  shots,
  timedShots,
  lose,
  press,
  hidden: () => ({ visibility, state: document.visibilityState, loop: game.loop.state, failure }),
  status: () => ({
    warnings: Object.fromEntries(warnings),
    usage: game?.getFrameUsage(),
    loop: game?.loop.state,
    loopCounts: game && (({ steps, frames, skipped }) => ({ steps, frames, skipped }))(game.loop.snapshot()),
    textures: counter?.tally.textures(),
    totals: counter?.tally.totals(),
    programs: counter?.tally.programs(),
    // What the engine says of itself, where it does: its cache of textures, and the shaders of the application.
    engineTextures: game?.host.getTextureStatus?.(),
    engineShaders: game?.host.getSharedStatus?.().resources?.shaders,
    engine: Object.keys(engine).length,
    failure
  }),
  dispose: () => game?.dispose()
};
say(scene === undefined ? 'No such scene.' : scene.zh + ' / ' + scene.en);
document.documentElement.dataset.ready = 'yes';
