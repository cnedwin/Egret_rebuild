// SPDX-License-Identifier: Apache-2.0
// The shared page of the open world examples: it opens the scene `?name=` asks for, on the backend, size, switches
// and moment the address gives, and steps it by a fixed amount so that one address always draws one picture.
// People use the buttons; scripts use `window.lab`. See README.md for the address and for how to add a scene.
import * as world3d from '@egret/engine/world3d';
import { createKit } from './kit/kit.mjs';

const STEP = 1 / 60;
/** Frames drawn at the end of a jump in time, for effects that look at the frames before. */
const SETTLE = 8;
const query = new URLSearchParams(location.search);
const element = id => document.getElementById(id);
const names = value => (value ?? '').split(',').filter(Boolean);
const nextFrame = () => new Promise(requestAnimationFrame);

/** A repeatable stream of numbers from 0 to 1: mulberry32, public domain, Tommy Ettinger. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const canvas = element('stage');
const errors = [];
const handle = {
  /** Settles once the scene is set up and drawn, or has failed: read `error` after it. */
  ready: undefined,
  error: undefined,
  /** Every failure the page saw, GPU validation and shader messages included. */
  errors,
  info: undefined,
  /** Milliseconds it took to build the scene, to compile its shaders and to draw the first frames. */
  opening: undefined,
  set,
  step,
  measure,
  shot
};
window.lab = handle;

function fail(message) {
  errors.push(message);
  handle.error ??= message;
  const box = element('failure');
  box.textContent = handle.error;
  box.hidden = false;
  element('status').textContent = 'Stopped / 已停止';
  running = false;
}

/** What to tell the reader when a scene asks for something this build of the engine does not have. */
function explain(error) {
  const text = String(error?.message ?? error);
  const missing =
    /does not provide an export named '([^']+)'/.exec(text)?.[1] ?? /\b(create\w+3D)\b.* is not a /.exec(text)?.[1];
  if (missing || error?.missing)
    return (
      `This scene needs ${error?.missing ?? missing}, which this build of the engine does not have. ` +
      'Build the branch that adds it (node node_modules/typescript/bin/tsc -b) and reload.\n' +
      `当前构建的引擎里没有 ${error?.missing ?? missing}。请先构建带有它的分支，再刷新本页。`
    );
  return String(error?.stack ?? text);
}

let running = false,
  busy = Promise.resolve();
let sample, scene, camera, renderer, web, draw, orbit;
let time = 0,
  frame = 0;
const frozen = query.has('time');
const state = {},
  frameCallbacks = [],
  toggleCallbacks = [],
  notes = {};

addEventListener('error', event => fail(explain(event.error ?? event.message)));
addEventListener('unhandledrejection', event => fail(explain(event.reason)));

function advance(dt) {
  time += dt;
  for (const callback of frameCallbacks) callback(dt, time, frame);
  frame++;
}

const channel = new MessageChannel(),
  paused = [];
channel.port1.onmessage = () => paused.shift()();
/** Lets the browser work, without the four milliseconds a nested timer takes. */
const pause = () =>
  new Promise(done => {
    paused.push(done);
    channel.port2.postMessage(0);
  });

/** Waits until the GPU has finished what it was given. */
async function gpuIdle() {
  if (handle.info.backend === 'webgpu') return renderer.device.queue.onSubmittedWorkDone();
  const gl = canvas.getContext('webgl2'),
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) await pause();
  gl.deleteSync(fence);
}

async function redraw() {
  for (let i = 0; i < SETTLE; i++) {
    advance(0);
    draw();
  }
  await gpuIdle();
}

/** One task at a time: a script's step must not run into its own measurement. */
function queued(work) {
  const result = busy.then(() => {
    if (handle.error) throw new Error(handle.error);
    return work();
  });
  busy = result.catch(() => {});
  return result;
}

function applyToggles(values) {
  for (const [key, on] of Object.entries(values)) {
    if (!Object.hasOwn(state, key))
      throw new Error(`No switch named "${key}"; this scene has: ${Object.keys(state).join(', ') || 'none'}`);
    if (state[key] === Boolean(on)) continue;
    state[key] = Boolean(on);
    for (const callback of toggleCallbacks) callback(key, state[key]);
  }
  for (const button of element('toggles').children) button.setAttribute('aria-pressed', String(state[button.name]));
}

/** Turns switches on or off, `{ shadows: false }`, and draws the picture again when time stands still. */
function set(values) {
  return queued(async () => {
    applyToggles(values);
    if (!running) await redraw();
    return { ...state };
  });
}

/** Moves the scene `count` fixed steps on, drawing each. */
function step(count = 1) {
  return queued(async () => {
    for (let i = 0; i < count; i++) {
      advance(STEP);
      draw();
      if (i % 8 === 7) await gpuIdle();
    }
    await gpuIdle();
    return time;
  });
}

/** The canvas as a PNG data URL, at its own pixels and without the buttons. */
function shot() {
  return queued(async () => {
    // A WebGPU canvas holds its picture only until the task that drew it ends.
    advance(0);
    draw();
    return canvas.toDataURL('image/png');
  });
}

const samePasses = (one, two) =>
  one.length === two.length &&
  one.every((pass, i) => ['view', 'kind', 'width', 'height'].every(key => pass[key] === two[i][key]));
function gpuOf(metrics) {
  const passes = metrics.allPasses ?? metrics.passes;
  if (passes.length === 0) return { status: 'unavailable' };
  let sum = 0,
    status = 'ready';
  for (const pass of passes) {
    if (pass.gpuTime.status === 'ready') sum += pass.gpuTime.milliseconds;
    // Two equal stamps are a pass too short for the clock, not a missing one.
    else if (pass.gpuTime.status !== 'equal') status = pass.gpuTime.status;
  }
  // The whole frame's span; the engine gives none when passes ran over one another, as they do on tile-based GPUs.
  const span = passes.length === 1 && status === 'ready' ? sum : metrics.gpuTime?.milliseconds;
  return { status, sum, span };
}

/**
 * Times the scene as it stands. `frames` are timed plainly; `gpuFrames` more are then drawn with the engine's own GPU
 * timing, apart, because the timing itself costs a little. The first `warm` frames count for nothing.
 */
function measure({ frames = 60, warm = 8, gpuFrames = 12 } = {}) {
  return queued(async () => {
    const wasRunning = running;
    running = false;
    const interval = [],
      update = [],
      render = [];
    let last = 0,
      before = gpuIdle();
    await before;
    for (let i = -warm; i < frames; i++) {
      // Without this the page would hand over frames faster than the GPU draws them, and time only the handing over.
      const done = i === -warm ? before : gpuIdle();
      await before;
      before = done;
      await nextFrame();
      const start = performance.now();
      advance(STEP);
      const middle = performance.now();
      draw();
      const end = performance.now();
      if (i >= 0) {
        interval.push(start - last);
        update.push(middle - start);
        render.push(end - middle);
      }
      last = start;
    }
    await gpuIdle();
    const gpu = [],
      span = [],
      alone = [];
    // The passes of the last frame. `gpu` of each holds its times in all the frames before it that drew the same ones.
    let passes = [],
      totals = { triangles: renderer.info.triangles, drawCalls: renderer.info.drawCalls },
      gpuStatus = 'disabled';
    for (let i = 0; i < gpuFrames; i++) {
      await nextFrame();
      advance(STEP);
      const start = performance.now(),
        metrics = renderer.measureFrame(draw, { gpuTiming: true });
      await gpuIdle();
      alone.push(performance.now() - start);
      const submitted = metrics.allPasses ?? metrics.passes;
      const pending = () => {
        renderer.pollFrameTimings();
        return submitted.some(pass => pass.gpuTime.status === 'pending');
      };
      for (let wait = 0; wait < 120 && pending(); wait++) await nextFrame();
      const result = gpuOf(metrics);
      gpuStatus = result.status;
      totals = { triangles: metrics.triangles, drawCalls: metrics.drawCalls };
      if (result.status === 'ready') {
        gpu.push(result.sum);
        if (result.span !== undefined) span.push(result.span);
      }
      const earlier = passes;
      passes = submitted.map(pass => ({
        view: pass.view,
        kind: pass.stage ?? pass.kind,
        width: pass.width,
        height: pass.height,
        drawCalls: pass.drawCalls,
        triangles: pass.triangles,
        gpu: pass.gpuTime.status === 'ready' ? [pass.gpuTime.milliseconds] : []
      }));
      if (samePasses(earlier, passes)) passes.forEach((pass, i) => pass.gpu.unshift(...earlier[i].gpu));
    }
    if (gpu.length > 0) gpuStatus = 'ready';
    if (wasRunning) loop();
    return {
      interval,
      update,
      render,
      alone,
      gpuPasses: gpu,
      gpu: span,
      gpuStatus,
      ...totals,
      passes,
      notes: { ...notes }
    };
  });
}

function hardware(backend) {
  if (backend === 'webgpu') {
    const info = renderer.device.adapterInfo ?? {};
    const text = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ');
    return {
      name: text || 'unknown',
      software: info.isFallbackAdapter === true || /swiftshader|llvmpipe|software|basic render/i.test(text)
    };
  }
  const gl = canvas.getContext('webgl2'),
    debug = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return { name, software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) };
}

function loop() {
  running = true;
  let last = performance.now(),
    owed = 0,
    smooth = 0,
    cpu = 0,
    shown = 0;
  const tick = now => {
    if (!running) return;
    requestAnimationFrame(tick);
    const passed = Math.max(now - last, 0);
    last = now;
    // A slow page falls behind the clock instead of taking ever more steps a frame.
    owed = Math.min(owed + passed / 1000, STEP * 4);
    const start = performance.now();
    try {
      while (owed >= STEP) {
        advance(STEP);
        owed -= STEP;
      }
      draw();
    } catch (error) {
      fail(explain(error));
      return;
    }
    smooth += (passed - smooth) * 0.1;
    cpu += (performance.now() - start - cpu) * 0.1;
    if (now - shown > 250) {
      shown = now;
      status(`${smooth.toFixed(1)} ms · CPU ${cpu.toFixed(1)} ms`);
    }
  };
  requestAnimationFrame(tick);
}

function status(timing) {
  const lines = [
    `${handle.info.backend} · ${canvas.width} × ${canvas.height} · ${timing}`,
    `${renderer.info.triangles.toLocaleString('en')} triangles in view / 视野内三角形 · ${renderer.info.drawCalls} draws / 绘制`
  ];
  for (const [key, value] of Object.entries(notes)) lines.push(`${key}: ${value}`);
  element('status').textContent = lines.join('\n');
}

function buttons(toggles) {
  for (const toggle of toggles) {
    const button = document.createElement('button');
    button.type = 'button';
    button.name = toggle.key;
    button.textContent = toggle.label ?? toggle.key;
    button.setAttribute('aria-pressed', String(state[toggle.key]));
    button.onclick = () =>
      set({ [toggle.key]: !state[toggle.key] }).then(
        () => running || status('paused / 已停住'),
        error => fail(explain(error))
      );
    element('toggles').append(button);
  }
}

async function open() {
  const name = query.get('name') ?? 'empty';
  if (!/^[a-z0-9][\w-]*$/i.test(name) || name === 'lab') throw new Error(`Not the name of a scene: ${name}`);
  const backend = query.get('backend') ?? 'webgpu';
  if (backend !== 'webgpu' && backend !== 'webgl2') throw new Error(`backend is webgpu or webgl2, not "${backend}"`);
  element('hud').hidden = query.get('hud') === '0';
  const size = key => {
    const value = Number(query.get(key));
    if (!Number.isSafeInteger(value) || value < 16 || value > 8192) throw new Error(`${key} is 16 to 8192 pixels`);
    return value;
  };
  const sized = query.has('width') || query.has('height');
  if (!sized) canvas.classList.add('fit');
  canvas.width = sized ? size('width') : Math.round(innerWidth * devicePixelRatio);
  canvas.height = sized ? size('height') : Math.round(innerHeight * devicePixelRatio);
  if (sized) canvas.style.width = canvas.width / devicePixelRatio + 'px';

  const address = `./${name}.mjs`;
  if (!(await fetch(address, { method: 'HEAD' })).ok) throw new Error(`There is no scene ${name}.mjs in this folder.`);
  sample = (await import(address)).default;
  if (typeof sample?.setup !== 'function')
    throw new Error(`${name}.mjs must have a default export { title, toggles, setup(lab) }.`);
  document.title = sample.title ?? name;
  element('title').textContent = sample.title ?? name;
  const toggles = sample.toggles ?? [];
  for (const toggle of toggles) state[toggle.key] = toggle.on === true;
  for (const [list, on] of [
    [names(query.get('on')), true],
    [names(query.get('off')), false]
  ])
    for (const key of list) {
      if (!Object.hasOwn(state, key))
        throw new Error(`No switch named "${key}"; this scene has: ${Object.keys(state)}`);
      state[key] = on;
    }
  buttons(toggles);
  const other = new URLSearchParams(query);
  other.set('backend', backend === 'webgpu' ? 'webgl2' : 'webgpu');
  Object.assign(element('other'), {
    href: '?' + other,
    textContent: backend === 'webgpu' ? 'Open in WebGL2' : 'Open in WebGPU'
  });

  web = await (backend === 'webgpu' ? import('@egret/engine/webgpu/world3d') : import('@egret/engine/webgl2/world3d'));
  const options = {
    canvas,
    antialias: true,
    toneMapping: 'aces',
    powerPreference: 'high-performance',
    shadowAtlasSize: 4096,
    ...sample.renderer
  };
  if (backend === 'webgpu') {
    if (!navigator.gpu)
      throw new Error('This browser has no WebGPU; open the scene with backend=webgl2. / 浏览器没有 WebGPU。');
    renderer = await web.createWebGPURenderer3D({
      ...options,
      onDeviceLost: message => fail('The GPU device was lost / 设备丢失: ' + message)
    });
    renderer.device.addEventListener('uncapturederror', event => fail('WebGPU: ' + event.error.message));
  } else
    renderer = web.createWebGL2Renderer3D({ ...options, onContextLost: () => fail('The WebGL2 context was lost') });
  handle.info = { name, backend, width: canvas.width, height: canvas.height, toggles, hardware: hardware(backend) };

  scene = new world3d.Scene3D();
  camera = world3d.createPerspectiveCamera3D({
    fov: 50,
    near: 0.1,
    far: 2000,
    aspect: canvas.width / canvas.height
  });
  camera.setPosition(0, 1.7, 6);
  scene.addChild(camera);
  draw = () => renderer.render(scene, camera);

  const find = key => world3d[key] ?? web[key];
  const lab = {
    scene,
    camera,
    renderer,
    backend,
    canvas,
    world3d,
    web,
    /** The fixed step in seconds. */
    dt: STEP,
    /** Repeatable numbers from 0 to 1. `seeded(n)` gives a stream of its own. */
    random: seeded(20260101),
    seeded,
    get time() {
      return time;
    },
    has: key => find(key) !== undefined,
    /** Engine names by name, from the scene entry or the backend's; the page says so when the build has not got one. */
    need(...keys) {
      const out = {};
      for (const key of keys) {
        out[key] = find(key);
        if (out[key] === undefined) throw Object.assign(new Error('missing ' + key), { missing: key });
      }
      return out;
    },
    isOn: key => state[key] === true,
    /** Runs `callback(dt, time, frame)` before each frame is drawn; dt is 0 when only the picture is drawn again. */
    onFrame: callback => void frameCallbacks.push(callback),
    /** Runs `callback(key, on)` for every switch once now, and again when one changes. */
    onToggle(callback) {
      toggleCallbacks.push(callback);
      for (const [key, on] of Object.entries(state)) callback(key, on);
    },
    /** Places the camera. Dragging on the page then turns it around `target`. */
    look(position, target) {
      camera.setPosition(...position).lookAt(...target);
      orbit = target;
    },
    /** Replaces the drawing of a frame, for scenes that draw several views. */
    onDraw: callback => void (draw = callback),
    /** Shows a line under the timing and puts it in the report, as for an effect that could not be turned on. */
    note(key, value) {
      notes[key] = value;
    }
  };
  lab.kit = createKit(lab);
  const began = performance.now();
  await sample.setup(lab);
  handle.context = lab;
  const built = performance.now();
  // Compiled here, the shaders come side by side; the first frame would wait for one after another.
  if ('preparePipelines' in renderer) await renderer.preparePipelines(scene, camera);
  const prepared = performance.now();

  const target = frozen ? Number(query.get('time')) : 0;
  if (!(target >= 0 && target <= 600)) throw new Error('time is 0 to 600 seconds');
  const steps = Math.round(target / STEP),
    first = sample.history === true ? 0 : steps - SETTLE;
  for (let i = 0; i <= steps; i++) {
    advance(i === 0 ? 0 : STEP);
    if (i < first) continue;
    draw();
    if (i % 8 === 7) await gpuIdle();
  }
  await gpuIdle();
  handle.opening = { scene: built - began, shaders: prepared - built, frames: performance.now() - prepared };
  // Validation messages arrive just after the work they are about.
  await nextFrame();
  if (handle.error) return;
  if (frozen) status(`t = ${target} s`);
  else loop();
  // Controls are made on the first touch of the canvas, so that they never move a camera nobody took hold of.
  const take = event => {
    if (!orbit) return;
    canvas.removeEventListener('pointerdown', take);
    canvas.removeEventListener('wheel', take);
    const controls = web.createOrbitControls3D(camera, canvas, { target: orbit, damping: 0, maxPolarAngle: 1.54 });
    frameCallbacks.push(() => controls.update());
    canvas.dispatchEvent(new event.constructor(event.type, event));
    if (frozen) loop();
  };
  canvas.addEventListener('pointerdown', take);
  canvas.addEventListener('wheel', take, { passive: true });
}

handle.ready = open().catch(error => fail(explain(error)));
