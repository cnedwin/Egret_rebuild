// SPDX-License-Identifier: Apache-2.0
// A single player scene. Number keys change the effect without changing any instances or the camera clock.
import * as W from '@egret/engine/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { createKit } from './kit/kit.mjs';
import cove from './rock-cove.mjs';

// The same Mulberry32 sequence (Tommy Ettinger, public domain) as the open-world lab.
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
  const renderer = await createWebGPURenderer3D({
    canvas,
    antialias: false,
    shadowAtlasSize: 1024,
    toneMapping: 'aces',
    powerPreference: 'high-performance'
  });
  renderer.setSize(1600, 1000, 1);
  const scene = new W.Scene3D();
  const camera = scene.addChild(W.createPerspectiveCamera3D({ fov: 50, aspect: 1.6, near: 0.1, far: 2000 }));
  const state = Object.fromEntries(cove.toggles.map(s => [s.key, s.on]));
  const frames = [];
  const lab = {
    scene,
    camera,
    renderer,
    world3d: W,
    canvas,
    backend: 'webgpu',
    seeded,
    random: seeded(123),
    isOn: key => state[key] === true,
    onFrame: callback => frames.push(callback),
    onToggle(callback) {
      for (const [k, v] of Object.entries(state)) callback(k, v);
    },
    look(p, target) {
      camera.setPosition(...p).lookAt(...target);
    }
  };
  lab.kit = createKit(lab);
  const { sea } = cove.setup(lab);
  const materials = new Set();
  function collect(node) {
    if (!node.visible) return;
    const m = node.material;
    if (node !== sea && node.receiveShadow && m?.alphaMode === 'opaque' && m.shading === 'standard') materials.add(m);
    for (const child of node.children) collect(child);
  }
  collect(scene);
  const rays = W.createLiveRays3D(scene, {
    host: globalThis.EgretDesktop?.liveRays,
    sun: scene.children.find(o => o.lightType === 'directional'),
    water: sea.material,
    receivers: [...materials],
    filter: m => m !== sea,
    now: () => performance.now(),
    budgetMs: 3,
    sunRadius: 0.042
  });
  const render = () => renderer.render(scene, camera);
  const options = ['base', 'reflect', 'shadow', 'both'];
  let mode = options.findIndex(key => location.search.includes('mode=' + key));
  if (mode === -1) mode = 3;
  const fixed = location.search.includes('fixed');
  function input(e) {
    const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
    if (n !== -1) mode = n;
  }
  function position(time) {
    const s = fixed ? 0 : time * 0.45;
    lab.look(
      [-2.65 + 0.44 * Math.sin(s), 0.86 + 0.08 * Math.sin(s * 2), 3.25 + 0.24 * (1 - Math.cos(s))],
      [-9, 0.53, -1.75]
    );
  }
  position(0);
  if (mode) rays.warmup(camera, render, { level: sea.position[1] });
  const views = options.map((_, i) => ({ reflections: !!(i & 1), shadows: !!(i & 2), level: sea.position[1] }));
  let frame = 0,
    request,
    previous;
  function draw() {
    const time = 2 + (fixed ? 0 : frame / 60);
    position(time - 2);
    for (const fn of frames) fn(1 / 60, time, frame);
    rays.update(camera, views[mode]);
    render();
    const key = mode + rays.stats.tier + rays.stats.reason;
    if (key !== previous) {
      console.log('COVE_RAYS ' + JSON.stringify({ frame, mode: options[mode], ...rays.stats }));
      previous = key;
    }
    frame++;
    request = requestAnimationFrame(draw);
  }
  window.addEventListener('keydown', input);
  draw();
  return {
    dispose() {
      cancelAnimationFrame(request);
      window.removeEventListener('keydown', input);
      rays.dispose();
      renderer.dispose();
    }
  };
}
