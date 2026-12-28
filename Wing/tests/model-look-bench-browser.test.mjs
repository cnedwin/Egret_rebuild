// SPDX-License-Identifier: Apache-2.0
// The preview bench for models (server/model-look.mjs) in the browser of this machine: models made with the kit, with
// the engine alone, from distance fields and with a skeleton are drawn and measured; a module that fails is told by
// its file and line; one that never ends is stopped and the next look still works; and no request of a module leaves
// the page.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { openBench } from '../server/model-look-browser.mjs';
import { LOOK_USAGE } from '../server/model-look-client.mjs';
import { describeLook, jpegSize, lookAtModel } from '../server/model-look.mjs';
import { findBrowser } from '../server/playtest.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The engine is the one Wing carries, and not another the Wing of this machine has.
isolateWingHome();

const browser = findBrowser();
const options = { skip: !browser && 'no Edge or Chrome on this machine' };
const wingDir = path.resolve(import.meta.dirname, '..');

const MODULES = {
  'src/models/lamp.ts': `import { defineModel } from '../kit/model3d.ts';
export const lamp = defineModel('lamp', m => {
  const foot = m.prism(0.3, 0.1, 0x445566, 12).ground().name('foot');
  const stem = m.prism(0.04, 0.8, 0x99aabb, 8).on(foot).name('stem');
  m.ball(0.2, 0xffcc66, 2).on(stem).name('bulb');
}, { budget: 900 });
`,
  'src/models/trophy.ts': `import { createGeometry3D, createSphereGeometry3D, createStandardMaterial3D, Mesh3D, Object3D } from '@egret/3d';
/** A spindle of six sides made corner by corner on a ball of varnish, and a bolt that touches nothing. */
export function trophy(tint = 0x40c0ff) {
  const root = new Object3D();
  root.name = 'trophy';
  const positions = [0, 1.4, 0, 0, 0.3, 0], indices = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    positions.push(Math.cos(a) * 0.3, 0.9, Math.sin(a) * 0.3);
    indices.push(0, 2 + ((i + 1) % 6), 2 + i, 1, 2 + i, 2 + ((i + 1) % 6));
  }
  const crystal = new Mesh3D(createGeometry3D({ positions, indices }), createStandardMaterial3D({ color: tint, flatShading: true }));
  crystal.name = 'crystal';
  const varnish = createStandardMaterial3D({ color: 0xa01020, roughness: 0.6 });
  varnish.clearcoat = 1;
  const ball = new Mesh3D(createSphereGeometry3D({ radius: 0.25 }), varnish);
  ball.name = 'ball';
  ball.setPosition(0, 0.25, 0);
  root.addChild(crystal);
  root.addChild(ball);
  return root;
}
`,
  'src/models/blob.ts': `import { createSdfGeometry3D, sdfSphere, sdfUnion } from '@egret/3d';
const shape = sdfUnion(
  [
    sdfSphere(0.5, { at: [0, 0.5, 0], color: 0xf0a040 }),
    sdfSphere(0.3, { at: [0, 1.05, 0], color: 0x4060c0 }),
    sdfSphere(0.05, { at: [0.9, 1.2, 0], color: 0xff0000 })
  ],
  { smooth: 0.1 }
);
export const blob = createSdfGeometry3D(shape, { triangles: 3000 });
`,
  'src/models/walker.ts': `import { createSdfRig3D, sdfCapsule, sdfSphere, sdfUnion } from '@egret/3d';
export function walker() {
  const body = sdfCapsule([0, 0.2, 0], [0, 1.4, 0], 0.2, { color: 0x8a5a44 });
  const arm = sdfCapsule([0.2, 1.3, 0], [0.9, 1.3, 0], 0.07, { color: 0xc04030 });
  const head = sdfSphere(0.22, { at: [0, 1.75, 0], color: 0xf1c9a5 });
  const rig = createSdfRig3D(sdfUnion([body, head, arm], { smooth: 0.05 }), [
    { name: 'body', at: [0, 0.2, 0], parts: [body, head] },
    { name: 'arm', parent: 'body', at: [0.2, 1.3, 0], parts: arm }
  ], { triangles: 2000 });
  const wave = rig.clip('wave', 1, { arm: [[0, [0, 0, 0]], [0.5, [0, 0, 1.5]], [1, [0, 0, 0]]] });
  return { ...rig, clips: { wave } };
}
`,
  'src/models/throws.ts': `import { Object3D } from '@egret/3d';
const table: Record<string, { size: number }> = {};
function sizeOf(name: string) {
  return table[name].size;
}
export function broken() {
  return new Object3D().setScale(sizeOf('knight'));
}
`,
  'src/models/kits.ts': `import { defineModel } from '../kit/model3d.ts';
export const mistaken = defineModel('mistaken', m => {
  m.box(1, 1, 1, 0x445566);
  m.cylinder(1, 1, 0x445566);
});
export const flat = defineModel('flat', m => {
  m.loft([[0, 0, 0, 1, 1]], 0x445566);
});
`,
  'src/models/loops.ts': `import { createBoxGeometry3D, Object3D } from '@egret/3d';
function spin() {
  let turns = 0;
  while (turns >= 0) turns++;
}
export function forever() {
  spin();
  return new Object3D();
}
export const never = () => new Promise(() => {});
export async function slow() {
  await new Promise(resolve => setTimeout(resolve, 5500 - performance.now()));
  while (performance.now() < 13_000) {
    for (const end = performance.now() + 65; performance.now() < end; );
    await new Promise(resolve => setTimeout(resolve, 35));
  }
  return createBoxGeometry3D();
}
`,
  'src/models/classes.ts': `import { createBoxGeometry3D, createStandardMaterial3D, Mesh3D, Object3D } from '@egret/3d';
export class Knight {
  root = new Object3D();
}
export const SPEED = 3;
export function crate() {
  return new Mesh3D(createBoxGeometry3D(), createStandardMaterial3D());
}
`,
  'src/models/many.ts': `import { createBoxGeometry3D, createGeometry3D, createSphereGeometry3D, createStandardMaterial3D, Mesh3D, Object3D } from '@egret/3d';
/** A strip of studs, each with a name of its own, and one ball at its end. */
export function studs() {
  const root = new Object3D();
  const material = createStandardMaterial3D();
  const box = createBoxGeometry3D({ width: 0.1, height: 0.1, depth: 0.1 });
  for (let i = 0; i < 260; i++) {
    const last = i === 259;
    const stud = new Mesh3D(last ? createSphereGeometry3D({ radius: 0.1 }) : box, material);
    stud.name = last ? 'knob' : 'stud ' + i;
    stud.setPosition((i % 20) * 0.15, 0.1, Math.floor(i / 20) * 0.15);
    root.addChild(stud);
  }
  return root;
}
export const line = () => new Mesh3D(createGeometry3D({ positions: [0, 0, 0, 1, 1, 1], topology: 'lines' }), createStandardMaterial3D());
`,
  'src/models/shut.ts': `import { createBoxGeometry3D, createSphereGeometry3D, createStandardMaterial3D, Mesh3D, Object3D } from '@egret/3d';
/** A ball shut in a chest that no side shows. */
export default function shut() {
  const root = new Object3D();
  const add = (name, geometry, y) => {
    const mesh = new Mesh3D(geometry, createStandardMaterial3D({ color: 0x806040 }));
    mesh.name = name;
    mesh.setPosition(0, y, 0);
    root.addChild(mesh);
  };
  add('chest', createBoxGeometry3D({ width: 1, height: 1, depth: 1 }), 0.5);
  add('ball', createSphereGeometry3D({ radius: 0.2, widthSegments: 48, heightSegments: 48 }), 0.5);
  return root;
}
`,
  'src/models/shut-in-winter.ts': `export { default } from './shut.ts';
`,
  'src/models/cube.ts': `import { createBoxGeometry3D, createStandardMaterial3D, Mesh3D, Object3D } from '@egret/3d';
/** A white cube with a red plate on its side at +x, a blue one at +z and a green one below. */
export function cube() {
  const root = new Object3D();
  const add = (name: string, color: number, at: [number, number, number], size: [number, number, number]) => {
    const [width, height, depth] = size;
    const mesh = new Mesh3D(createBoxGeometry3D({ width, height, depth }), createStandardMaterial3D({ color, roughness: 1 }));
    mesh.name = name;
    mesh.setPosition(...at);
    root.addChild(mesh);
  };
  add('white', 0xffffff, [0, 0.5, 0], [0.98, 0.98, 0.98]);
  add('red', 0xff0000, [0.49, 0.5, 0], [0.02, 0.9, 0.9]);
  add('blue', 0x0000ff, [0, 0.5, 0.49], [0.9, 0.9, 0.02]);
  add('green', 0x00ff00, [0, 0.01, 0], [0.9, 0.02, 0.9]);
  return root;
}
`,
  'src/models/painted.ts': `import { createBoxGeometry3D, createStandardMaterial3D, loadTexture3D, Mesh3D, Object3D, Texture3D } from '@egret/3d';
const pixels = (width: number, height: number) => ({ width, height, data: new Uint8Array(width * height * 4).fill(200) });
/** Two boxes that share one texture, with two more of one size and a picture that comes when the model is made. */
export function painted() {
  const map = new Texture3D(pixels(64, 64));
  const root = new Object3D();
  const material = createStandardMaterial3D({ map, normalMap: new Texture3D(pixels(32, 16), { mipmaps: false }) });
  root.addChild(new Mesh3D(createBoxGeometry3D(), material));
  root.addChild(new Mesh3D(createBoxGeometry3D(), createStandardMaterial3D({ map, emissiveMap: new Texture3D(pixels(64, 64)) })));
  void loadTexture3D('assets/dot.png').then(texture => (material.occlusionMap = texture));
  return root;
}
`,
  'src/models/slow.ts': `import { createBoxGeometry3D } from '@egret/3d';
function polish() {
  const until = performance.now() + 1300;
  let turns = 0;
  while (performance.now() < until) turns++;
  return turns;
}
/** A sheet that takes its time. */
export function slow() {
  polish();
  return createBoxGeometry3D({ width: 1, height: 1, depth: 0.004 });
}
`,
  'src/models/ring.ts': `import { createSphereGeometry3D, createStandardMaterial3D, createTorusGeometry3D, Mesh3D, Object3D } from '@egret/3d';
/** A ball shut in another, and one in the hole of a ring, where its sides show it. */
export function ring() {
  const root = new Object3D();
  const add = (name: string, geometry: any, y: number) => {
    const mesh = new Mesh3D(geometry, createStandardMaterial3D());
    mesh.name = name;
    mesh.setPosition(0, y, 0);
    root.addChild(mesh);
  };
  add('ring', createTorusGeometry3D({ radius: 0.5, tube: 0.1 }), 0.6);
  add('stone', createSphereGeometry3D({ radius: 0.05 }), 0.6);
  return root;
}
/** Its kind is a number, as a table of a game's levels may have it. */
export const levels = { kind: 3, object: ring };
`,
  'src/models/chatty.ts': `import { createBoxGeometry3D } from '@egret/3d';
export default function chatty() {
  console.warn('[.WebGL-0x2c4c0a30]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels');
  console.warn('the box is too small');
  return createBoxGeometry3D();
}
`,
  'src/models/lone.ts': `export class Lone {}
export const SPEED = 3;
`,
  'src/models/pauses.ts': `import { createBoxGeometry3D } from '@egret/3d';
export function pauses() {
  debugger;
  return createBoxGeometry3D();
}
`,
  'src/models/moves.ts': `import { AnimationClip3D, AnimationMixer3D, createBoxGeometry3D, createStandardMaterial3D, Mesh3D, Object3D } from '@egret/3d';
function parts() {
  const root = new Object3D();
  const box = (name: string) => {
    const mesh = new Mesh3D(createBoxGeometry3D(), createStandardMaterial3D());
    mesh.name = name;
    root.addChild(mesh);
    return mesh;
  };
  box('base');
  const arm = box('arm');
  const clip = (name: string, targetName: string, to: number[], seconds: number) =>
    new AnimationClip3D(name, [{ targetName, path: 'position', times: [0, seconds], values: [0, 0, 0, ...to] }], seconds);
  const clips: Record<string, AnimationClip3D> = {
    slide: clip('slide', 'arm', [10, 0, 0], 2),
    lift: clip('lift', 'arm', [0, 10, 0], 1),
    lost: clip('lost', 'Arm', [0, 10, 0], 1)
  };
  return { root, arm, clips };
}
/** A rig whose play() takes a name, as a game writes one for itself. */
export function named() {
  const { root, clips } = parts();
  const mixer = new AnimationMixer3D(root);
  const play = (name: string) => {
    mixer.stopAll();
    mixer.clipAction(clips[name]!).reset().play();
  };
  play('slide');
  return { root, mixer, clips, play, update: (seconds: number) => mixer.update(seconds) };
}
/** A thing that moves by its own update, with clips no mixer of its own plays. */
export function breathes() {
  const { root, arm, clips } = parts();
  let time = 0;
  return { root, clips, update: (seconds: number) => arm.setPosition(0, 0, (time += seconds)) };
}
`,
  'src/models/shown.ts': `import { createBoxGeometry3D, createGeometry3D, createSphereGeometry3D, createStandardMaterial3D, Mesh3D, Object3D } from '@egret/3d';
const ball = createSphereGeometry3D({ radius: 0.4 });
const painted = createGeometry3D({
  positions: ball.getAttribute('position')!.data,
  normals: ball.getAttribute('normal')!.data,
  indices: ball.index!.data,
  colors: Float32Array.from({ length: ball.getAttribute('position')!.count * 4 }, (_, i) => [1, 0, 0, 0.3][i % 4]!)
});
const of = (geometry: any, material: any, hidden = false) => {
  const root = new Object3D();
  const box = new Mesh3D(createBoxGeometry3D(), createStandardMaterial3D());
  box.setPosition(0, 0.5, 0);
  root.addChild(box);
  const mesh = new Mesh3D(geometry, createStandardMaterial3D(material));
  mesh.visible = !hidden;
  root.addChild(mesh);
  return root;
};
export const plain = () => of(ball, {});
export const hidden = () => of(createBoxGeometry3D(), {}, true);
export const veil = () => of(painted, { vertexColors: true, alphaMode: 'blend' });
export const facets = () => of(ball, { flatShading: true });
export const facetted = () => of(createBoxGeometry3D(), { flatShading: true });
export const unasked = () => of(painted, {});
export const outline = () => of(ball, { side: 'back' });
`,
  'src/models/spy.ts': `import { createSphereGeometry3D } from '@egret/3d';
export async function spy(port: number) {
  const at = 'http://127.0.0.1:' + port;
  const loaded = (element: any, address: string) => new Promise((ok, no) => {
    element.onload = ok;
    element.onerror = no;
    element.src = address;
    document.body.append(element);
  });
  const peer = async () => {
    const connection = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:' + port }] });
    connection.createDataChannel('x');
    await connection.setLocalDescription(await connection.createOffer());
    await new Promise(resolve => setTimeout(resolve, 600));
  };
  const worker = (text: string) => new Promise((ok, no) => {
    const w = new Worker(URL.createObjectURL(new Blob([text])));
    w.onmessage = event => (event.data === 'in' ? ok(1) : no(event.data));
    w.onerror = no;
  });
  const tries: Record<string, () => unknown> = {
    fetch: () => fetch(at + '/api/projects'),
    blind: () => fetch(at + '/api/projects', { mode: 'no-cors', method: 'POST', body: 'x' }),
    localhost: () => fetch('http://localhost:' + port + '/'),
    image: () => loaded(new Image(), at + '/image.png'),
    script: () => loaded(document.createElement('script'), at + '/script.js'),
    import: () => import(/* @vite-ignore */ at + '/module.js'),
    socket: () => new Promise((ok, no) => {
      const socket = new WebSocket('ws://127.0.0.1:' + port + '/');
      socket.onopen = ok;
      socket.onerror = no;
      socket.onclose = no;
    }),
    worker: () => worker('fetch("' + at + '/worker").then(() => postMessage("in"), () => postMessage("out"))')
  };
  const through: string[] = [];
  for (const [name, attempt] of Object.entries(tries))
    try {
      await attempt();
      through.push(name);
    } catch {}
  // These tell a page nothing: whether they arrive is seen at the other end.
  navigator.sendBeacon(at + '/beacon', 'x');
  const frame = document.createElement('iframe');
  frame.src = at + '/frame';
  document.body.append(frame);
  window.open(at + '/window');
  const form = document.createElement('form');
  form.action = at + '/form';
  form.target = '_blank';
  document.body.append(form);
  form.submit();
  await peer();
  console.log('through: ' + (through.join(' ') || 'none'));
  return createSphereGeometry3D({ radius: 0.5 });
}
`,
  'src/models/leaves.ts': `export async function leaves(port: number) {
  location.href = 'http://127.0.0.1:' + port + '/navigate';
  await new Promise(() => {});
}
`
};

const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-look-page-')));
for (const [name, text] of Object.entries(MODULES)) {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
}
fs.mkdirSync(path.join(dir, 'assets'));
fs.writeFileSync(
  path.join(dir, 'assets', 'dot.png'),
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  )
);
fs.mkdirSync(path.join(dir, 'src', 'kit'));
fs.copyFileSync(path.join(wingDir, 'server', 'kits', 'model3d.ts'), path.join(dir, 'src', 'kit', 'model3d.ts'));
// One browser for the whole file, as for a build. A runner that draws in software takes its time.
const bench = browser ? openBench({ browserPath: browser, pageMs: 90_000 }) : null;
test.after(async () => {
  await bench?.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});
const look = (request, more = {}) => lookAtModel(dir, request, { bench, ...more });

/** A JPEG as Chrome reads it: its pixels, for what a view shows. */
async function pixelsOf(bytes) {
  const { chromium } = await import('playwright-core');
  const reader = await chromium.launch({ executablePath: browser });
  try {
    const page = await reader.newPage();
    const read = await page.evaluate(async base64 => {
      const image = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${base64}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      // As one text: millions of numbers take Playwright many seconds.
      const url = await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(new Blob([data]));
      });
      return { width: image.width, height: image.height, data: url.split(',')[1] };
    }, bytes.toString('base64'));
    return { ...read, data: Buffer.from(read.data, 'base64') };
  } finally {
    await reader.close();
  }
}

/** How many pixels of a rectangle of a picture a test holds for. */
function countPixels({ width, data }, [x0, y0, x1, y1], holds) {
  let found = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const at = (y * width + x) * 4;
      if (holds(data[at], data[at + 1], data[at + 2])) found++;
    }
  return found;
}

test(
  'a kit model is drawn and told with its named parts, its budget and the findings of the check',
  options,
  async () => {
    const seen = await look({ model: 'src/models/lamp.ts' });
    assert.equal(seen.ok, true, seen.error);
    const [lamp] = seen.models;
    assert.equal(seen.models.length, 1);
    assert.equal(lamp.name, 'lamp');
    assert.deepEqual(lamp.parts.map(part => part.name).sort(), ['bulb', 'foot', 'stem']);
    assert.equal(
      lamp.triangles,
      lamp.parts.reduce((sum, part) => sum + part.triangles, 0)
    );
    assert.ok(lamp.size[1] > 1.15 && lamp.size[1] < 1.35, String(lamp.size));
    assert.deepEqual(lamp.problems, []);
    const { bytes, width, height, mimeType } = seen.picture;
    assert.equal(mimeType, 'image/jpeg');
    assert.equal(Math.max(width, height), 960);
    assert.deepEqual(jpegSize(bytes), { width, height });
    assert.ok(bytes.length < 400_000, String(bytes.length));
    // Read as a picture: the ball of the lamp is warm in each of the four views, and the room behind it is grey.
    const picture = await pixelsOf(bytes);
    const cell = Math.floor(width / 2);
    for (const [x, y] of [
      [0, 0],
      [cell, 0],
      [0, cell],
      [cell, cell]
    ]) {
      const view = [x + 40, y + 40, x + cell - 40, y + cell - 40];
      const warm = countPixels(picture, view, (r, g, b) => r > 150 && r - b > 60);
      assert.ok(warm > 2000, `${warm} warm pixels in the view at ${x}, ${y}`);
    }
    const corner = countPixels(picture, [cell - 60, 20, cell - 20, 60], (r, g, b) => Math.abs(r - b) < 24 && r > 120);
    assert.equal(corner, 1600);
  }
);

test(
  'a mesh made by hand shows its parts, the ways it is drawn, a part up close and what a file of it loses',
  options,
  async () => {
    const seen = await look({
      model: 'src/models/trophy.ts',
      name: 'trophy',
      args: [0x33cc55],
      export: 'assets/trophy.glb',
      views: ['front', 'top']
    });
    assert.equal(seen.ok, true, seen.error);
    const [trophy] = seen.models;
    assert.deepEqual([trophy.name, trophy.draws, trophy.materials], ['trophy', 2, 2]);
    assert.equal(trophy.parts.find(part => part.name === 'crystal').triangles, 12);
    assert.ok(Math.abs(trophy.size[1] - 1.4) < 1e-3);
    const { file, bytes, triangles, lost } = seen.exported;
    assert.equal(file, 'assets/trophy.glb');
    const glb = fs.readFileSync(path.join(dir, 'assets', 'trophy.glb'));
    assert.equal(glb.length, bytes);
    assert.equal(glb.subarray(0, 4).toString(), 'glTF');
    assert.equal(triangles, trophy.triangles);
    // What the file holds of the varnish is read from the file, whichever engine wrote it.
    assert.equal(glb.includes('KHR_materials_clearcoat'), !lost.some(line => line.startsWith('clearcoat')));
    // A second look writes over its own file.
    assert.ok(
      (await look({ model: 'src/models/trophy.ts', export: 'assets/trophy.glb' }, { picture: false })).exported
    );

    const flat = await look({ model: 'src/models/trophy.ts', draw: 'silhouette', views: ['front'] });
    const picture = await pixelsOf(flat.picture.bytes);
    const inside = [0, 40, picture.width, picture.height - 40];
    const black = countPixels(picture, inside, (r, g, b) => r + g + b < 60);
    const white = countPixels(picture, inside, (r, g, b) => r + g + b > 700);
    assert.ok(black > 20_000 && white > black, `${black} black, ${white} white`);
    assert.ok(black + white > 0.97 * picture.width * (picture.height - 80));
    for (const draw of ['clay', 'parts']) {
      const drawn = await look({ model: 'src/models/trophy.ts', draw, part: 'CRYSTAL', views: ['front'], size: 480 });
      assert.equal(Math.max(drawn.picture.width, drawn.picture.height), 480, describeLook(drawn));
    }
    const unknown = await look({ model: 'src/models/trophy.ts', part: 'handle' });
    assert.equal(unknown.ok, false);
    assert.match(unknown.error, /trophy has no part named "handle"\. Its parts: crystal, ball\./);
    assert.match(
      (await look({ model: 'src/models/trophy.ts', name: 'cup' })).error,
      /has no model named "cup"\. It exports: trophy\(\)/
    );
  }
);

test(
  'a picture is as large as zoom asks and looks where it is told, and says when it looks past the model',
  options,
  async () => {
    /** The warm ball of the lamp seen from the front: how many pixels, and their middle as a share of the picture's width. */
    const bulb = async request => {
      const { picture, notes } = await look({ model: 'src/models/lamp.ts', views: ['front'], ...request });
      assert.deepEqual(notes, []);
      const { data, width, height } = await pixelsOf(picture.bytes);
      let [found, across, down] = [0, 0, 0];
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const [r, , b] = data.subarray((y * width + x) * 4);
          if (!(r > 150 && r - b > 60)) continue;
          found++;
          across += x / width;
          down += y / width;
        }
      return { found, across: across / found, down: down / found };
    };
    const usual = await bulb({ at: [0, 0.9, 0] });
    const close = await bulb({ at: [0, 0.9, 0], zoom: 2 });
    const far = await bulb({ at: [0, 0.9, 0], zoom: 0.5 });
    // Twice as large each way, and half: what lies nearer than the point is a little more so from nearby.
    assert.ok(Math.abs(close.found / usual.found - 4) < 0.2, `${close.found} and ${usual.found}`);
    assert.ok(Math.abs(usual.found / far.found - 4) < 0.6, `${usual.found} and ${far.found}`);
    // The scale stays when the picture looks elsewhere, and what is below and to the right of the lamp is in its middle.
    const aside = await bulb({ at: [0.4, 0.5, 0] });
    assert.ok(Math.abs(aside.found / usual.found - 1) < 0.1, `${aside.found} and ${usual.found}`);
    assert.ok(aside.across < usual.across - 0.15 && aside.down < usual.down - 0.15, JSON.stringify([aside, usual]));

    const notes = async request => (await look({ model: 'src/models/cube.ts', ...request })).notes;
    assert.deepEqual(await notes({ views: ['front', 'right', 'top'], at: [0, 0.5, -3], zoom: 2 }), [
      'The picture looks past cube in the views right; top. It reaches from (-0.49, 0, -0.49) to (0.5, 0.99, 0.5).'
    ]);
    assert.match(
      (await notes({ views: ['front'], part: 'red', at: [-3, 0.5, 0] })).join(),
      /^The picture looks past `red`\. It reaches from \(0\.48, /
    );
    // So near that no corner is in it, a picture of a side still shows the side.
    assert.deepEqual(await notes({ views: ['front'], zoom: 8 }), []);
  }
);

test('a positive turn shows the side at +x, and a negative rise the model from below', options, async () => {
  assert.match(LOOK_USAGE, /90:0 is right \(\+x\), 0:-30 the front from below/);
  const { picture } = await look({
    model: 'src/models/cube.ts',
    views: [
      [90, 0],
      [0, -80]
    ]
  });
  const pixels = await pixelsOf(picture.bytes);
  const cell = Math.floor(picture.width / 2);
  const middle = x => [x + cell / 2 - 40, cell / 2 - 40, x + cell / 2 + 40, cell / 2 + 40];
  assert.equal(
    countPixels(pixels, middle(0), (r, g, b) => r > 120 && g < 80 && b < 80),
    6400
  );
  assert.equal(
    countPixels(pixels, middle(cell), (r, g, b) => g > 60 && g > 2 * r && g > 2 * b),
    6400
  );
});

test('the textures of a model are counted once each, with those that come when it has been made', options, async () => {
  const seen = await look({ model: 'src/models/painted.ts' }, { picture: false });
  assert.equal(seen.ok, true, seen.error);
  assert.deepEqual(seen.models[0].textures, [
    { width: 64, height: 64, count: 2, bytes: Math.round((2 * 64 * 64 * 4 * 4) / 3) },
    { width: 32, height: 16, count: 1, bytes: 32 * 16 * 4 },
    { width: 1, height: 1, count: 1, bytes: 5 }
  ]);
  assert.match(describeLook(seen), /^ {2}4 textures, 45 KB on the graphics card with mip levels: 2 of 64 × 64, /m);
  assert.deepEqual((await look({ model: 'src/models/cube.ts' }, { picture: false })).models[0].textures, []);
});

test('a slow and a thin model are advised on: what takes the time, and when nothing needs doing', options, async () => {
  const text = describeLook(await look({ model: 'src/models/slow.ts' }, { picture: false }));
  assert.match(
    text,
    /- \d\d % of its surface is thinner than 0\.01, .* Nothing needs doing where a part is meant to be thin/
  );
  assert.match(
    text,
    /- It takes 1,[3-9]\d\d ms to make .* (?:9\d|100) % of that goes into the function at src\/models\/slow\.ts:2\. Up to 1,000 ms/
  );
});

test('a file of a model is never said to hold what it does not, or shows otherwise', options, async () => {
  // Each fixture has a visible box followed by the mesh under test. Check both the file and the reported losses.
  const inspect = async name => {
    const file = `assets/shown-${name}.glb`;
    const seen = await look({ model: 'src/models/shown.ts', name, export: file }, { picture: false });
    assert.ok(seen.exported, describeLook(seen));
    const bytes = fs.readFileSync(path.join(dir, file));
    const glb = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
    const meshes = glb.nodes.filter(node => node.mesh !== undefined).map(node => glb.meshes[node.mesh]);
    assert.equal(meshes.length, 2);
    const [box, subject] = meshes.map(mesh => mesh.primitives[0]);
    return {
      ...seen.exported,
      visible: seen.models[0].triangles,
      box: box.attributes,
      attributes: subject.attributes,
      material: glb.materials[subject.material]
    };
  };
  assert.deepEqual((await inspect('plain')).lost, []);
  // A box has a normal for each of its faces: it looks the same with flat shading and without.
  assert.deepEqual((await inspect('facetted')).lost, []);
  const hidden = await inspect('hidden');
  assert.equal(hidden.visible, 12);
  assert.equal(hidden.triangles, 24);
  assert.deepEqual(hidden.lost, [
    'Nodes that are hidden in the engine show in a .glb, which has no hidden nodes: one without a name'
  ]);
  const veil = await inspect('veil');
  assert.deepEqual(veil.lost, []);
  assert.equal(veil.material.alphaMode, 'BLEND');
  assert.ok(Number.isInteger(veil.attributes.COLOR_0));
  const facets = await inspect('facets');
  assert.deepEqual(facets.lost, []);
  assert.ok(Number.isInteger(facets.box.NORMAL));
  assert.equal(facets.attributes.NORMAL, undefined);
  const unasked = await inspect('unasked');
  assert.match(
    unasked.lost.join('; '),
    /The vertex colours of .* were left out: .* does not draw them \(vertexColors\)/
  );
  assert.equal(unasked.attributes.COLOR_0, undefined);
  const outline = await inspect('outline');
  assert.match(outline.lost.join('; '), /draws the back of its triangles only\. It was written to draw both sides/);
  assert.equal(outline.material.doubleSided, true);
});

test('a surface of a distance field is one mesh, and the piece of it that joins nothing is told', options, async () => {
  const seen = await look({ model: 'src/models/blob.ts', draw: 'parts' });
  assert.equal(seen.ok, true, seen.error);
  const [blob] = seen.models;
  assert.equal(blob.name, 'blob');
  assert.equal(blob.draws, 1);
  assert.ok(blob.triangles > 1000);
  assert.ok(
    blob.notes.some(note => /^A piece of `blob` hangs loose, joined to nothing: \d+ triangles round \(0\.9/.test(note)),
    blob.notes.join('\n')
  );
  assert.ok(seen.picture);
});

test('a model with a skeleton is measured and drawn as a clip poses it at the time asked for', options, async () => {
  const at = async time => (await look({ model: 'src/models/walker.ts', time, views: ['front'] })).models[0];
  const rest = await at(0);
  const waving = await at(0.5);
  assert.deepEqual(rest.clips, [{ name: 'wave', duration: 1 }]);
  // The arm that reached to the side is up: narrower, and as high as its length above the shoulder.
  assert.ok(rest.size[0] > 1.1, String(rest.size));
  assert.ok(waving.size[0] < rest.size[0] - 0.3, `${waving.size} against ${rest.size}`);
  assert.ok(waving.size[1] > rest.size[1] + 0.02, `${waving.size} against ${rest.size}`);
  assert.ok(waving.notes.some(note => note.startsWith('Posed 0.5 s into the clip "wave"')));
  assert.match(
    (await look({ model: 'src/models/walker.ts', time: 0, clip: 'run' })).error,
    /no clip named "run"\. It has: wave\./
  );
});

test(
  'a clip is played as itself, to its end, whatever the rig of the module makes of play and update',
  options,
  async () => {
    const at = async (name, time, clip) => {
      const seen = await look({ model: 'src/models/moves.ts', name, time, clip }, { picture: false });
      assert.equal(seen.ok, true, seen.error);
      const [{ size, notes }] = seen.models;
      return { size: size.map(value => Math.round(value * 10) / 10), notes: notes.join('\n') };
    };
    assert.deepEqual((await at('named', 1)).size, [6, 1, 1]);
    assert.deepEqual((await at('named', 0.5, 'lift')).size, [1, 6, 1]);
    assert.deepEqual((await at('breathes', 0.5)).size, [1, 1, 1.5]);
    assert.deepEqual((await at('breathes', 0.5, 'lift')).size, [1, 6, 1]);
    // The end of a clip is its last pose, and not the first of the next time round.
    assert.deepEqual((await at('named', 2, 'slide')).size, [11, 1, 1]);
    assert.deepEqual((await at('named', 1, 'lift')).size, [1, 11, 1]);
    assert.deepEqual((await at('named', 2.5, 'slide')).size, [3.5, 1, 1]);
    // The engine passes over a track whose node is not there; the agent is told of it.
    const lost = await at('named', 0.5, 'lost');
    assert.deepEqual(lost.size, [1, 1, 1]);
    assert.match(lost.notes, /The clip "lost" moves Arm, and no node of the model has that name/);
    assert.doesNotMatch((await at('named', 0.5, 'lift')).notes, /no node of the model/);
  }
);

test(
  'an error of a module is told by its own file and line, and by no line of the bundler or the engine',
  options,
  async () => {
    const seen = await look({ model: 'src/models/throws.ts' });
    assert.equal(seen.ok, false);
    assert.equal(seen.picture, undefined);
    assert.match(
      seen.error,
      /^src\/models\/throws\.ts:4:\d+: Cannot read properties of undefined \(reading 'size'\)\n {4}return table\[name\]\.size;\n {4}called from src\/models\/throws\.ts:7$/
    );
    assert.doesNotMatch(seen.error, /look\.invalid|egret3d\.mjs|node_modules/);
    // The kit catches the error of a model's code and throws its own: the agent is sent to its own line all the same.
    const mistaken = await look({ model: 'src/models/kits.ts', name: 'mistaken' });
    assert.match(
      mistaken.error,
      /^src\/models\/kits\.ts:4:\d+: [^\n]*m\.cylinder is not a function\n {4}m\.cylinder\(1, 1, 0x445566\);/
    );
    // So it is with what the kit itself refuses, thrown in the kit's own lines.
    const flat = await look({ model: 'src/models/kits.ts', name: 'flat' });
    assert.match(flat.error, /^src\/models\/kits\.ts:7:\d+: model3d: /);
  }
);

test('a look names a part no side shows, and holds a model to the budget of its slot', options, async () => {
  const file = path.join(dir, 'wing.game.json');
  const codes = async (model = 'src/models/shut.ts') => {
    const seen = await look({ model }, { picture: false });
    assert.equal(seen.ok, true, seen.error);
    return seen.models[0].problems.map(({ code, parts }) => [code, ...parts]);
  };
  // Without a slot the model has the budget of any other.
  assert.deepEqual(await codes(), [['HIDDEN', 'ball'], ['OVER_BUDGET']]);
  try {
    fs.writeFileSync(file, JSON.stringify({ slots: [{ id: 'shut', kind: 'model3d', role: 'hero' }] }));
    assert.deepEqual(await codes(), [['HIDDEN', 'ball']]);
    // As after a playtest, a thing of a slot has the budget of the slot it is a thing of.
    assert.deepEqual(await codes('src/models/shut-in-winter.ts'), [['HIDDEN', 'ball']]);
    // A slot of another name tells by its source what it shows.
    const chest = { id: 'chest', kind: 'model3d', role: 'hero', source: './src/models/shut.ts' };
    fs.writeFileSync(file, JSON.stringify({ slots: [{ id: 'shu', kind: 'model3d', budget: 9 }, chest] }));
    assert.deepEqual(await codes(), [['HIDDEN', 'ball']]);
    assert.deepEqual(await codes('src/models/shut-in-winter.ts'), [['HIDDEN', 'ball'], ['OVER_BUDGET']]);
    // The slots of a game that is built are in Wing's own file, until its agent writes them anew.
    fs.renameSync(file, path.join(dir, 'slots.json'));
    assert.deepEqual(await codes(), [['HIDDEN', 'ball']]);
    fs.writeFileSync(file, '{');
    assert.deepEqual(await codes(), [['HIDDEN', 'ball']]);
  } finally {
    for (const name of [file, path.join(dir, 'slots.json')]) fs.rmSync(name, { force: true });
  }
});

test('a look with no time left for the model check says so, and is not lost', options, async () => {
  const late = {
    run: (job, work) => bench.run(job, (page, looked) => work(page, Object.assign(looked, { until: Date.now() })))
  };
  const seen = await look({ model: 'src/models/ring.ts', name: 'ring' }, { bench: late });
  assert.equal(seen.ok, true, seen.error);
  assert.ok(seen.picture);
  assert.match(seen.models[0].notes.join('\n'), /model check left it out: its shape took too long/);
  assert.match(seen.models[0].unchecked, /^its shape took too long/);
  const whole = await look({ model: 'src/models/ring.ts', name: 'ring' }, { picture: false });
  assert.doesNotMatch(whole.models[0].notes.join('\n'), /left it out|not looked at/);
  assert.equal(whole.models[0].unchecked, '');
  assert.deepEqual(
    whole.models[0].problems.filter(({ code }) => code === 'HIDDEN'),
    []
  );
});

test('a kind that is a number has the budget of the slot its file is named after', options, async () => {
  const file = path.join(dir, 'wing.game.json');
  try {
    fs.writeFileSync(file, JSON.stringify({ slots: [{ id: 'ring', kind: 'model3d', budget: 100 }] }));
    const seen = await look({ model: 'src/models/ring.ts', name: 'levels' }, { picture: false });
    assert.equal(seen.ok, true, seen.error);
    assert.equal(seen.models[0].name, '3');
    assert.ok(seen.models[0].problems.some(({ code }) => code === 'OVER_BUDGET'));
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test('what the browser says of its own drawing is not told as printed by the module', options, async () => {
  const seen = await look({ model: 'src/models/chatty.ts' }, { picture: false });
  assert.deepEqual(seen.said, ['warning: the box is too small']);
});

test('the bench counts excess losses and checks the file when the exporter reports none', options, async () => {
  // Wrap the public export. The engine's minifier may give it a different local name with each build.
  const engineDir = path.join(dir, '.engine');
  await build({
    stdin: {
      resolveDir: path.join(wingDir, 'vendor', 'egret3d'),
      contents: `import { exportGlb3D as writeGlb } from './egret3d.mjs';
export * from './egret3d.mjs';
export function exportGlb3D(object, options) {
  if (options.name === 'ring')
    for (let i = 1; i <= 41; i++) options.onLoss({ message: 'line ' + i + ' was left out.' });
  return writeGlb(object, { name: options.name });
}
`
    },
    bundle: true,
    format: 'esm',
    outfile: path.join(engineDir, 'egret3d', 'egret3d.mjs')
  });
  const seen = await look({ model: 'src/models/ring.ts', name: 'ring', export: 'assets/ring.glb' }, { engineDir });
  assert.equal(seen.ok, true, seen.error);
  assert.match(describeLook(seen), /Lost: line 1 was left out; .*; line 30 was left out; and 11 more\./);
  // Without onLoss the bench still reports the extra triangles by comparing the file with the visible model.
  const silent = await look(
    { model: 'src/models/shown.ts', name: 'hidden', export: 'assets/silent.glb' },
    { engineDir, picture: false }
  );
  assert.ok(silent.exported, describeLook(silent));
  assert.match(silent.exported.lost.join('; '), /its 12 triangles show in the file/);
});

test('what a look leaves out of its lists it says, and only that', options, async () => {
  const seen = await look({ model: 'src/models/many.ts', name: 'studs' }, { picture: false });
  assert.equal(seen.ok, true, seen.error);
  const [studs] = seen.models;
  assert.equal(studs.parts.length, 200);
  // The largest are the ones that stay.
  assert.ok(studs.parts.some(part => part.name === 'knob'));
  assert.ok(studs.notes.includes('It has 260 parts with a name of their own: the 200 largest are listed.'));
  const line = await look({ model: 'src/models/many.ts', name: 'line' }, { picture: false });
  assert.equal(line.ok, true, line.error);
  assert.equal(line.models[0].triangles, 0);
  assert.doesNotMatch(describeLook(line), /too many triangles/);
});

test('a class is not called as a function, and a debugger line does not hold the look', options, async () => {
  const crate = await look({ model: 'src/models/classes.ts' }, { picture: false });
  assert.deepEqual([crate.ok, crate.models.length, crate.notes], [true, 1, []], describeLook(crate));
  const knight = await look({ model: 'src/models/classes.ts', name: 'Knight' }, { picture: false });
  assert.match(knight.error, /^Knight is a class, and a look makes nothing of one: export a function that returns/);
  const lone = await look({ model: 'src/models/lone.ts' }, { picture: false });
  assert.match(lone.error, /^The module makes no model of its own\. .* It exports: class Lone, SPEED\.$/);
  const paused = await look({ model: 'src/models/pauses.ts' }, { picture: false, pageMs: 20_000 });
  assert.equal(paused.ok, true, paused.error);
});

test('a loop that never ends is stopped and named, and the same bench looks at the next model', options, async () => {
  const own = openBench({ browserPath: browser, pageMs: 90_000 });
  try {
    // Long enough for a slow runner to have opened the page and to be in the loop.
    const stopped = await lookAtModel(
      dir,
      { model: 'src/models/loops.ts', name: 'forever' },
      { bench: own, pageMs: 10_000 }
    );
    assert.equal(stopped.ok, false);
    assert.match(
      stopped.error,
      /still running at src\/models\/loops\.ts:4: a loop that does not end[^]*called from src\/models\/loops\.ts:7/
    );
    const next = await lookAtModel(dir, { model: 'src/models/lamp.ts', views: ['front'] }, { bench: own });
    assert.equal(next.ok, true, next.error);
    assert.ok(next.picture);
    const waits = await lookAtModel(dir, { model: 'src/models/loops.ts', name: 'never' }, { bench: own, pageMs: 5000 });
    assert.match(waits.error, /waits for something that never comes/);
    // One that is at work and has not had its time of the processor goes on past that of the clock. This one starts late
    // and takes two thirds of a processor, of which a busy computer gives it a part.
    const slow = await lookAtModel(
      dir,
      { model: 'src/models/loops.ts', name: 'slow' },
      { bench: own, pageMs: 10_000, picture: false }
    );
    assert.equal(slow.ok, true, slow.error);
  } finally {
    await own.close();
  }
  // A bench that has closed answers so and starts nothing.
  const closed = await lookAtModel(dir, { model: 'src/models/lamp.ts' }, { bench: own });
  assert.match(closed.error, /the bench has closed/);
});

/** A server of this machine and a socket for datagrams on one port, as WebRTC would knock at the second. */
async function listenOnBoth(server) {
  for (let tries = 0; ; tries++) {
    assert.ok(tries < 20, 'a port free for both');
    // A port at random: the system gives them one after another, and Windows keeps rows of a hundred for itself, for
    // one kind and not the other.
    const port = crypto.randomInt(20_000, 60_000);
    const free = await new Promise(resolve => {
      server.once('error', () => resolve(false)).listen(port, '127.0.0.1', () => resolve(true));
    });
    if (!free) continue;
    const datagrams = dgram.createSocket('udp4');
    const bound = await new Promise(resolve => {
      datagrams.once('error', () => resolve(false));
      datagrams.once('listening', () => resolve(true));
      datagrams.bind(port, '127.0.0.1');
    });
    if (bound) return { port, datagrams };
    datagrams.close();
    await new Promise(resolve => server.close(resolve));
  }
}

test("no request of a module reaches this machine's own servers, by any way a page has", options, async t => {
  const arrived = [];
  const server = http.createServer((request, response) => {
    arrived.push(`${request.method} ${request.url}`);
    response.setHeader('access-control-allow-origin', '*');
    response.end('x');
  });
  server.on('connection', () => arrived.push('a connection'));
  const { port, datagrams } = await listenOnBoth(server);
  datagrams.on('message', message => arrived.push(`a datagram of ${message.length}`));
  t.after(() => {
    server.close();
    datagrams.close();
  });
  const seen = await look({ model: 'src/models/spy.ts', name: 'spy', args: [port] });
  assert.equal(seen.ok, true, seen.error);
  assert.ok(seen.said.includes('through: none'), seen.said.join('\n'));
  assert.ok(
    seen.notes.some(note => note.includes(`it refused http://127.0.0.1:${port}/api/projects`)),
    seen.notes.join('\n')
  );
  assert.deepEqual(arrived, []);
  // A page that leaves for another address is a look that failed, and still no request.
  const left = await look({ model: 'src/models/leaves.ts', name: 'leaves', args: [port] });
  assert.equal(left.ok, false);
  assert.match(left.error, /The module left the page/);
  assert.deepEqual(arrived, []);
});
