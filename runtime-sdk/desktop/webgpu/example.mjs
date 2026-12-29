// SPDX-License-Identifier: Apache-2.0
// Runs one scene of examples/open-world without its page: the same `lab` object and the same settings of the renderer
// as examples/open-world/lab.mjs, but no buttons, and one fixed step for each frame that the canvas gets.
// The address may have `on=a,b`, `off=c`, `time=` in seconds before the first frame, and `pixelRatio=`.
import * as world3d from '@egret/engine/world3d';
import * as web from '@egret/engine/webgpu/world3d';
import {createKit} from '../../../examples/open-world/kit/kit.mjs';
import sample from 'egret-desktop:example';

const STEP = 1 / 60;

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

export async function start(canvas) {
  const query = new URLSearchParams(location.search), names = key => (query.get(key) ?? '').split(',').filter(Boolean);
  const state = {}, frames = [], switches = [], losses = [];
  for (const toggle of sample.toggles ?? []) state[toggle.key] = toggle.on === true;
  for (const [key, on] of [...names('on').map(name => [name, true]), ...names('off').map(name => [name, false])]) {
    if (!Object.hasOwn(state, key)) throw Error(`No switch named "${key}"; this scene has: ${Object.keys(state).join(', ') || 'none'}`);
    state[key] = on;
  }
  const density = () => Number(query.get('pixelRatio') ?? devicePixelRatio);
  let time = 0, frame = 0;
  const renderer = await web.createWebGPURenderer3D({canvas, antialias: true, toneMapping: 'aces', powerPreference: 'high-performance',
    shadowAtlasSize: 4096, onDeviceLost: message => {
      losses.push(message);
      console.warn(`The GPU device was lost (${message}); the scene asks for another`);
      const again = () => renderer.restoreDevice().then(watch);
      again().catch(() => setTimeout(() => again().catch(reportError), 500));
    }, ...sample.renderer});
  const watch = () => renderer.device.addEventListener('uncapturederror', event => reportError(Error(`WebGPU: ${event.error.message}`)));
  watch();
  const scene = new world3d.Scene3D();
  const camera = world3d.createPerspectiveCamera3D({fov: 50, near: 0.1, far: 2000, aspect: innerWidth / innerHeight});
  camera.setPosition(0, 1.7, 6);
  scene.addChild(camera);
  const fit = () => {
    renderer.setSize(innerWidth, innerHeight, density());
    camera.aspect = innerWidth / innerHeight;
  };
  fit();
  addEventListener('resize', fit);
  let draw = () => renderer.render(scene, camera);
  const find = key => world3d[key] ?? web[key];
  const lab = {
    scene, camera, renderer, backend: 'webgpu', canvas, world3d, web, dt: STEP, random: seeded(20260101), seeded,
    get time() { return time; },
    has: key => find(key) !== undefined,
    need(...keys) {
      const missing = keys.find(key => find(key) === undefined);
      if (missing) throw Error(`This scene needs ${missing}, which this build of the engine does not have`);
      return Object.fromEntries(keys.map(key => [key, find(key)]));
    },
    isOn: key => state[key] === true,
    onFrame: callback => void frames.push(callback),
    onToggle(callback) {
      switches.push(callback);
      for (const [key, on] of Object.entries(state)) callback(key, on);
    },
    look(position, target) { camera.setPosition(...position).lookAt(...target); },
    onDraw: callback => void (draw = callback),
    note: (key, value) => console.info(`${key}: ${value}`)
  };
  lab.kit = createKit(lab);
  await sample.setup(lab);
  const advance = dt => {
    time += dt;
    for (const callback of frames) callback(dt, time, frame);
    frame++;
  };
  const before = Math.round(Number(query.get('time') ?? 0) / STEP);
  for (let i = 0; i <= before; i++) advance(i === 0 ? 0 : STEP);
  let next = requestAnimationFrame(function tick() {
    next = requestAnimationFrame(tick);
    advance(STEP);
    draw();
  });
  return {
    lab, losses,
    /** Turns switches of the scene on or off. */
    set(values) {
      for (const [key, on] of Object.entries(values)) {
        state[key] = on;
        for (const callback of switches) callback(key, on);
      }
    },
    dispose() {
      cancelAnimationFrame(next);
      removeEventListener('resize', fit);
      renderer.dispose();
    }
  };
}
