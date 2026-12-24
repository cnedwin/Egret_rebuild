// SPDX-License-Identifier: Apache-2.0
// The browser half of compare-browser.mjs. The page opens the portable game
// the desktop host ran and steps it as the host's --fixed-step run does: one
// fixed step a frame, due timers fired at the start of each frame, the same
// touches at the same frames. It reads back the last frame and sends the
// pixels, with what it found about the browser, to the tool that served it.
//
// The game sees a virtual clock. performance.now(), setTimeout() and
// clearTimeout() follow the frame steps, and requestAnimationFrame is
// withheld, since the desktop host has none. Date and Math.random() come from
// fixed-step.js, which the page loads first, as the host does. The render
// host keeps the real timers it bound before the clock was installed.
//
// The browser reads and decodes in its own time; the page holds each result
// until the host would have it. The host decodes an image while it is asked
// to, so a decode here finishes before anything else happens on the clock. It
// reads an asset on its next turn: what is asked for in a frame arrives after
// the next frame's timers, one read at a time, in the order asked. While the
// game opens, the clock moves only when there is nothing left to run, as in
// the host's wait for the scene.
//
// Sound plays into a muted
// output: the comparison is about pixels. Voices also live as long as the
// desktop host's silent P0 mixer lets them: a one-shot voice ends at the next
// frame boundary, a loop when it is stopped, so a game that waits for a sound
// to end waits as long in both. The run starts with a press of the Start
// button, which lets the page's audio start.
import {createSharedWebGL2Host} from '@egret/engine/webgl2';
import {createSharedWebGPUHost} from '@egret/engine/webgpu';
import {openGame} from 'egret-shared:game';
import project from 'egret-shared:manifest';
import {createReferenceBrowserHost} from '../examples/shared-game/browser-host.mjs';

const query = new URLSearchParams(location.search);
const backend = query.get('backend'), token = query.get('token');
const frames = Number(query.get('frames')), step = Number(query.get('step'));
const taps = (query.get('taps') ?? '').split(',').filter(Boolean).map(text => {
  const [frame, x, y] = text.split(':').map(Number);
  return {frame, x, y};
});
const snapshots = new Set((query.get('snapshots') ?? '').split(',').filter(Boolean).map(Number));
const status = document.querySelector('#status'), start = document.querySelector('#start');
const real = {setTimeout: globalThis.setTimeout.bind(globalThis), now: performance.now.bind(performance)};
const sleep = ms => new Promise(resolve => real.setTimeout(resolve, ms));
// A new task runs only once every pending promise reaction has run.
const settle = () => new Promise(resolve => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
  channel.port2.postMessage(0);
});

let now = 0, serial = 0;
const timers = new Map();
function installClock() {
  globalThis.setTimeout = (callback, delay = 0, ...args) => {
    const id = ++serial;
    timers.set(id, {id, due: now + Math.max(0, Math.trunc(Number(delay)) || 0), callback, args});
    return id;
  };
  globalThis.clearTimeout = id => { timers.delete(id); };
  Object.defineProperty(performance, 'now', {configurable: true, value: () => now});
  for (const name of ['requestAnimationFrame', 'cancelAnimationFrame'])
    Object.defineProperty(globalThis, name, {configurable: true, writable: true, value: undefined});
}
function nextDue() {
  let next;
  for (const timer of timers.values())
    if (timer.due <= now && (!next || timer.due < next.due || (timer.due === next.due && timer.id < next.id))) next = timer;
  return next;
}
// Results the page holds: decodes, delivered at once, and reads, delivered on
// the host's next turn.
const decodes = [], reads = [];
function hold(queue, work) {
  let release;
  const result = new Promise((resolve, reject) => { release = () => work.then(resolve, reject); });
  queue.push({done: Promise.resolve(work).then(() => {}, () => {}), release});
  return result;
}
/** Let the work just started run, with the decodes it asks for. */
async function quiet() {
  await settle();
  while (decodes.length) {
    const entry = decodes.shift();
    await entry.done;
    entry.release();
    await settle();
  }
}
/** The host's asset completions: one read at a time, each with the work it starts. */
async function deliverReads() {
  let delivered = 0;
  while (reads.length) {
    const entry = reads.shift();
    await entry.done;
    entry.release();
    delivered++;
    await quiet();
  }
  return delivered;
}
/** The reference host, with its reads and decodes held as above. */
function heldHost(base) {
  const assets = Object.freeze({...base.assets,
    readChunks(name, signal) {
      const source = base.assets.readChunks(name, signal);
      return {
        [Symbol.asyncIterator]() { return this; },
        next: value => hold(reads, source.next(value)),
        // An early end cancels at once on the host.
        return: value => hold(decodes, source.return(value)),
        throw: error => hold(decodes, source.throw(error))
      };
    },
    readBytes: (name, signal) => hold(reads, base.assets.readBytes(name, signal)),
    readText: (name, signal) => hold(reads, base.assets.readText(name, signal))
  });
  const raster = Object.freeze({...base.raster, loadPng: (...values) => hold(reads, base.raster.loadPng(...values))});
  const images = base.images && Object.freeze({...base.images, decode: (bytes, signal) => hold(decodes, base.images.decode(bytes, signal))});
  return Object.freeze({...base, assets, raster, ...(images && {images}),
    decodeViewImage: (bytes, signal) => hold(decodes, base.decodeViewImage(bytes, signal))});
}

/** Fire due timers in deadline order, each followed by the work it started, as the host's pump does. */
async function fireDue() {
  let fired = 0;
  for (let timer = nextDue(); timer; timer = nextDue()) {
    timers.delete(timer.id);
    if (typeof timer.callback === 'function') timer.callback(...timer.args);
    fired++;
    await quiet();
  }
  return fired;
}

/**
 * Open the game as the host waits for its scene: each turn fires the due
 * timers and delivers the reads, and when a turn runs nothing the clock moves
 * to the next timer, at least a millisecond.
 */
async function openOnClock(host, sound) {
  let done = false;
  // The render host draws the frames as they are captured. A Wing game changes its own for a native player.
  const capabilities = [...host.capabilities, ...(project.blendSpace === 'srgb' ? ['ui.srgbBlend'] : [])];
  const opening = openGame(host, {capabilities, present: frame => frame})
    .finally(() => { done = true; });
  await quiet();
  while (!done) {
    const ran = (await fireDue()) + (await deliverReads());
    sound?.settle();
    if (done || ran) continue;
    const next = Math.min(...[...timers.values()].map(timer => timer.due));
    now = Math.max(now + 1, Number.isFinite(next) ? next : now + 1);
    if (now > 120000) throw Error('The game did not open within two minutes of the fixed-step clock');
    await settle();
  }
  return opening;
}

/** The adapter's audio with the desktop host's voice lifetimes. */
function frameAudio(base) {
  const voices = new Map();
  const audio = Object.freeze({
    get state() { return base.state; },
    subscribe: listener => base.subscribe(listener),
    onTick: listener => base.onTick(listener),
    play(name, options = {}) {
      const id = base.play(name, options);
      if (id) voices.set(id, options?.loop === true);
      return id;
    },
    gain(id, value) {
      if (!voices.has(id)) return false;
      base.gain(id, value);
      return true;
    },
    stop(id) {
      if (!voices.delete(id)) return false;
      base.stop(id);
      return true;
    },
    alive: id => voices.has(id),
    master: value => base.master(value)
  });
  /** Retire one-shot voices, as the host does at the end of each pump. */
  function settle() {
    for (const [id, looped] of [...voices]) if (!looped) { voices.delete(id); base.stop(id); }
  }
  return {audio, settle};
}

async function describeGpu() {
  if (backend === 'webgpu') {
    const adapter = await navigator.gpu?.requestAdapter();
    const info = adapter?.info;
    return info ? {vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description,
      fallback: info.isFallbackAdapter ?? null} : null;
  }
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return null;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  const vendor = gl.getParameter(debug ? debug.UNMASKED_VENDOR_WEBGL : gl.VENDOR);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return {vendor, renderer};
}

async function sendFrame(index, readback) {
  await fetch('/frame?' + new URLSearchParams({token, backend, index: String(index), width: String(readback.width),
    height: String(readback.height)}), {method: 'POST', headers: {'content-type': 'application/octet-stream'}, body: readback.bytes});
}

async function send(meta, bytes) {
  await fetch('/result?' + new URLSearchParams({token, backend}), {method: 'POST',
    headers: {'content-type': 'application/octet-stream', 'x-egret-compare': encodeURIComponent(JSON.stringify(meta))},
    body: bytes ?? new Uint8Array(0)});
}

function muteAudio() {
  const Base = globalThis.AudioContext;
  if (typeof Base !== 'function') return;
  globalThis.AudioContext = class extends Base {
    #muted;
    get destination() {
      if (!this.#muted) {
        this.#muted = this.createGain();
        this.#muted.gain.value = 0;
        this.#muted.connect(super.destination);
      }
      return this.#muted;
    }
  };
}

/**
 * The custom shaders of a frame, built as the desktop host has them when it runs without a window: before they are
 * drawn. Which of them a frame draws in which way a page sees when it draws it, so the last frame has all of them once
 * the frames before it had the same ones.
 */
async function built(hud, shaders) {
  if (shaders === undefined) return;
  await Promise.race([hud.prepareShaders2D(shaders), sleep(20000)]);
  for (let i = 0; i < 2000 && hud.getSharedStatus().resources.shaders?.compiling > 0; i++) await sleep(5);
}

async function run() {
  if (!['webgpu', 'webgl2'].includes(backend)) throw Error('Choose webgpu or webgl2');
  if (!Number.isInteger(frames) || frames < 1 || !(step > 0)) throw Error('Expected frames and a step');
  if (project.nativeCapabilities.required.includes('world3d')) throw Error('World3D games are not compared yet');
  const canvas = document.querySelector('#hud');
  // The desktop host always draws effects; a game may use them without declaring them.
  const options = {canvas, pixelRatio: 1, outputAlpha: 'opaque', blendSpace: project.blendSpace, enableEffects: true, enableReadback: true};
  const hud = backend === 'webgpu' ? createSharedWebGPUHost(options) : createSharedWebGL2Host(options);
  await hud.start();
  // Bind the render host's own timers while the real ones are still in place.
  hud.setTimeout(() => {}, 0)();
  const life = new AbortController();
  // Each run starts from an empty save, as the host's runs do. The page's
  // origin is the tool's own local server, so nothing else is stored there.
  localStorage.clear();
  muteAudio();
  installClock();
  const adapter = await createReferenceBrowserHost(project, life.signal, new URL('./', location.href), backend);
  const sound = adapter.host.audio ? frameAudio(adapter.host.audio) : undefined;
  const held = heldHost(adapter.host);
  const host = sound ? Object.freeze({...held, audio: sound.audio}) : held;
  const game = await openOnClock(host, sound);
  const virtualReadyMs = now;
  const contacts = new Map();
  const began = real.now();
  let readback;
  for (let index = 0; index < frames; index++) {
    now += step;
    await fireDue();
    await deliverReads();
    sound?.settle();
    for (const tap of taps) {
      const type = index === tap.frame ? 'down' : index === tap.frame + 2 ? 'up' : undefined;
      if (!type || tap.x < 0 || tap.y < 0 || tap.x >= project.width || tap.y >= project.height) continue;
      // The host's touch rules: one contact per id, an up only after its down.
      if (type === 'down' ? contacts.has(1) : !contacts.has(1)) continue;
      const previous = contacts.get(1) ?? tap;
      if (type === 'down') contacts.set(1, tap); else contacts.delete(1);
      game.input?.({type, id: 1, x: tap.x, y: tap.y, dx: tap.x - previous.x, dy: tap.y - previous.y});
      await quiet();
    }
    const ticket = index === frames - 1 || snapshots.has(index) ? hud.requestReadback() : undefined;
    adapter.tick();
    const frame = game.present?.(index) ?? game.capture(index);
    await built(hud, frame.shaders);
    hud.renderSharedFrame(frame);
    await built(hud, frame.shaders);
    await quiet();
    await hud.whenIdle();
    if (ticket) {
      readback = await ticket;
      if (snapshots.has(index) && index !== frames - 1) await sendFrame(index, readback);
    }
  }
  const {bytes, ...frame} = readback;
  const realMs = Math.round(real.now() - began);
  const meta = {backend, blendSpace: project.blendSpace, userAgent: navigator.userAgent, gpu: await describeGpu(), virtualReadyMs, frames, realMs,
    frame: {width: frame.width, height: frame.height, format: frame.format, sourceFormat: frame.sourceFormat,
      colorSpace: frame.colorSpace, alphaMode: frame.alphaMode, frameId: frame.frameId}};
  await send(meta, bytes);
  status.textContent = `${backend}: sent`;
  // Best effort: the page is about to be closed or left.
  const closing = (async () => {
    await game.close();
    life.abort();
    await adapter.close();
    await hud.close();
  })();
  await Promise.race([closing.catch(() => {}), sleep(5000)]);
}

start.addEventListener('click', () => { start.disabled = true; status.textContent = 'Running'; void run().catch(async error => {
  status.textContent = String(error);
  console.error(error);
  const cause = error?.cause ? `\nCaused by: ${error.cause?.stack ?? error.cause}` : '';
  try { await send({backend, userAgent: navigator.userAgent, failure: String(error?.stack ?? error) + cause}); } catch {}
}); }, {once: true});
