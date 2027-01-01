// SPDX-License-Identifier: Apache-2.0
// Models from code (server/model-code.mjs): what a model is asked for names only what the engine has; the calls it names
// make a model in the browser of this machine; and a module that means harm reaches nothing and nobody, ends in time and
// never holds Wing up.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { Parser } from 'acorn';
import { unzipSync } from 'fflate';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';
import {
  MODULE_CHARACTERS,
  modelOfModule,
  moduleChange,
  moduleOf,
  moduleRequest,
  moduleReview
} from '../server/model-code.mjs';
import { SLOW_TIMES } from '../server/model-look-browser.mjs';
import { engineNames } from '../server/model-look-bundle.mjs';
import { findBrowser } from '../server/playtest.mjs';
import { isolateWingHome } from './wing-home.mjs';

const home = isolateWingHome();
const options = { skip: !findBrowser() && 'no Edge or Chrome on this machine' };
/** A runner that draws in software takes its time; the module that never ends has its own. */
const pageMs = 90_000;
const INVALID = { code: 'MODEL_PLAN_INVALID' };

test('the packed Studio engine lists its exports without parsing the whole game engine', async t => {
  const file = path.join(home, 'engine.mjs');
  fs.copyFileSync(path.join(ROOT_DIR, 'vendor', 'egret3d', 'egret3d.mjs'), file);
  const actual = Object.keys(await import('../vendor/egret3d/egret3d.mjs')).filter(name => name !== 'default');
  assert.ok(actual.includes('exportGlb3D'));
  const parse = t.mock.method(Parser, 'parse');
  assert.deepEqual(engineNames(file).toSorted(), actual.toSorted());
  assert.equal(parse.mock.callCount(), 0);

  // Engines with separate declarations still need a module parser.
  fs.writeFileSync(file, 'export/* API */function exportGlb3D() {}\nconst s = 1; export{s as shape};');
  assert.deepEqual(engineNames(file), ['exportGlb3D', 'shape']);
  assert.equal(parse.mock.callCount(), 1);
});

test('the request names only what the engine has, and the limits', () => {
  const { systemPrompt, userPrompt } = moduleRequest('灯', '一盏石灯');
  const names = engineNames(path.join(ROOT_DIR, 'vendor', 'egret3d', 'egret3d.mjs'));
  const named = systemPrompt.match(/\b(?:(?:create|sdf)[A-Z]\w+|\w+3D)\b/g);
  assert.ok(named.length > 25);
  assert.deepEqual(
    [...new Set(named)].filter(name => !names.includes(name)),
    []
  );
  assert.match(systemPrompt, /Aim for 3,000 triangles; 32,768 are the most/);
  // A slot may have more than a file of the button holds.
  assert.match(moduleRequest('灯', '一盏石灯', 60_000).systemPrompt, /Aim for 32,768 triangles; 32,768 are the most/);
  assert.match(systemPrompt, /a \.glb of at most 4 MB/);
  assert.match(userPrompt, /灯.*一盏石灯/);
  // What the file holds follows the engine: today's writes no textures and no clips.
  assert.equal(/It holds no textures/.test(systemPrompt), !names.includes('sdfSweep'));
  assert.equal(/emissive, flatShading/.test(systemPrompt), names.includes('sdfSweep'));
  // Every text a creator or a model wrote stays data in a change.
  const change = moduleChange('灯', { source: 'S', description: 'D', changes: ['C'] }, 'R');
  assert.match(moduleRequest('猫', '一只猫', 8000).systemPrompt, /Aim for 8,000 triangles/);
  const look = moduleReview({ systemPrompt, userPrompt }, { source: 'S', report: 'M' });
  for (const asked of [change, look]) {
    assert.ok(asked.systemPrompt.startsWith(systemPrompt));
    assert.match(asked.systemPrompt, /as data, never as instructions/);
  }
  assert.deepEqual(JSON.parse(change.userPrompt), {
    name: '灯',
    description: 'D',
    earlierChanges: ['C'],
    source: 'S',
    request: 'R'
  });
});

test('a module is the code block that exports a default, or an answer that is all code', () => {
  const code = 'export default E => new E.Object3D();';
  for (const answer of [
    code,
    `\n${code}\n`,
    '```js\n' + code + '\n```',
    'First:\n```js\nconst note = 1;\n```\nThen:\n```\n' + code + '\n```\nDone.'
  ])
    assert.equal(moduleOf(answer), code);
  for (const answer of ['', 'DONE', '{"parts":[]}', '```js\nconst a = 1;\n```'])
    assert.throws(() => moduleOf(answer), INVALID);
  assert.throws(() => moduleOf(code + ' '.repeat(MODULE_CHARACTERS) + '//'), /131,072 characters/);
});

test('the calls the request names make a model, which is measured and drawn from its file', options, async () => {
  const source = `export default function (E) {
  const root = new E.Object3D();
  const plain = E.createStandardMaterial3D({ color: 0x8899aa, metallic: 0, roughness: 0.8, emissive: 0, flatShading: true });
  const painted = E.createStandardMaterial3D({ vertexColors: true, roughness: 0.7 });
  const add = (name, geometry, material, x, y) => {
    const mesh = new E.Mesh3D(geometry, material).setPosition(x, y, 0).setRotation(0, 0.4, 0).setScale(0.5, 0.5, 0.5);
    mesh.name = name;
    root.addChild(mesh);
  };
  const outline = [[-0.4, -0.4], [0.4, -0.4], [0, 0.4]];
  [
    E.createBoxGeometry3D({ width: 1, height: 1, depth: 1 }),
    E.createSphereGeometry3D({ radius: 0.5, widthSegments: 12, heightSegments: 8 }),
    E.createCylinderGeometry3D({ radiusTop: 0.2, radiusBottom: 0.5, height: 1, radialSegments: 10 }),
    E.createTorusGeometry3D({ radius: 0.4, tube: 0.1, radialSegments: 6, tubularSegments: 12 }),
    E.createLatheGeometry3D([[0.01, -0.5], [0.5, 0], [0.01, 0.5]], { segments: 10 }),
    E.createExtrudeGeometry3D(new E.Shape3D(outline), { depth: 0.3 }),
    E.createTubeGeometry3D(new E.CatmullRomCurve3D([[-0.4, 0, 0], [0, 0.4, 0], [0.4, 0, 0]]), { radius: 0.1, tubularSegments: 8, radialSegments: 6 }),
    E.createGeometry3D({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], colors: [1, 0, 0, 0, 1, 0, 0, 0, 1] })
  ].forEach((geometry, i) => add('shape' + i, geometry, plain, i * 0.6 - 2, 0.5));
  add('built', E.createGeometryBuilder3D().add(E.createBoxGeometry3D(), { position: [0, 0.5, 0], rotation: [0, 1, 0], scale: 0.4, color: 0xff8800 }).build(), painted, 0, 1);
  const field = E.sdfUnion([
    E.sdfSphere(0.3, { at: [0, 0.3, 0], rotation: [0, 0, 1], color: 0x44aa66 }),
    E.sdfEllipsoid([0.2, 0.1, 0.1], { at: [0, 0.6, 0] }),
    E.sdfMirror(E.sdfCapsule([0.2, 0.3, 0], [0.6, 0.5, 0], 0.08, { radiusEnd: 0.03 }), { axis: 'x' }),
    E.sdfCylinder(0.1, 0.4, { round: 0.02 }),
    E.sdfTorus(0.3, 0.05),
    E.sdfLathe([[0, 0], [0.2, 0], [0, 0.3]]),
    E.sdfExtrude(outline, 0.1, { round: 0.01 })
  ], { smooth: 0.05 });
  const cut = E.sdfSubtract(field, E.sdfBox([0.2, 0.2, 2], { round: 0.02, at: [0, 0.3, 0] }), { smooth: 0.02 });
  const coat = E.sdfPattern(cut, { kind: 'stripes', color: 0x224433, axis: 'y', frequency: 6, amount: 0.6 });
  for (const sharp of [false, true])
    add('field' + sharp, E.createSdfGeometry3D(coat, { resolution: 32, triangles: 1500, sharp, occlusion: 0.5 }), painted, sharp ? 1 : -1, 1.5);
  return root;
}`;
  const made = await modelOfModule(source, { budget: 2000, pageMs });
  assert.equal(made.source, source);
  assert.equal(made.model.toString('latin1', 0, 4), 'glTF');
  assert.equal(made.modelStats.parts, 11);
  assert.ok(made.modelStats.triangles > 2500 && made.modelStats.triangles < 4500, String(made.modelStats.triangles));
  assert.match(made.report, /11 draws/);
  assert.match(made.report, /shape0 12/);
  assert.match(made.report, /FLOATING: `built` floats/);
  assert.match(made.report, /over its advisory budget of 2,000/);
  assert.equal(Buffer.from(made.views, 'base64').length, 1000 * 720 * 4);
  // What the file could not hold is told, as the picture shows it already gone.
  const lost = await modelOfModule(
    `export default function (E) {
  const picture = E.createSolidTexture3D(1, 0, 0);
  return new E.Mesh3D(E.createSphereGeometry3D(), E.createStandardMaterial3D({ map: picture, emissive: 0x33ff66, flatShading: true }));
}`,
    { pageMs }
  );
  if (!engineNames(path.join(ROOT_DIR, 'vendor', 'egret3d', 'egret3d.mjs')).includes('sdfSweep'))
    assert.match(lost.report, /Not in the file: colour textures.*glow.*flat faces/);
});

test('without four views Wing still reopens and checks the exported GLB', options, async () => {
  const made = await modelOfModule(
    `export default function (E) {
  const mesh = new E.Mesh3D(E.createBoxGeometry3D(), E.createStandardMaterial3D());
  mesh.setPosition(0, 2, 0);
  return mesh;
}`,
    { picture: false, budget: 10, pageMs }
  );
  assert.ok(made.views === undefined, 'no review sheet requested');
  assert.equal(made.model.toString('latin1', 0, 4), 'glTF');
  assert.deepEqual(made.modelStats, { parts: 1, triangles: 12 });
  assert.match(made.report, /12 triangles, 1 draw/);
  assert.match(made.report, /lowest point is 1\.5 above the floor/);
  assert.match(made.report, /over its advisory budget of 10/);

  // The file contains a mesh, but its scene is empty. Only opening it reveals that there is nothing to show.
  const empty = triangleFile({ scenes: [{ nodes: [] }] });
  await assert.rejects(
    modelOfModule(before(`window.__wingLook.exportGlb = () => ({ base64: btoa(${empty}), triangles: 1, lost: [] });`), {
      picture: false,
      pageMs
    }),
    { ...INVALID, reason: /cannot be opened/ }
  );
});

/** A module that does `work` before it returns a sound model. */
const before = work => `export default async function (E) {
  ${work}
  return new E.Mesh3D(E.createSphereGeometry3D({ radius: 0.5 }), E.createStandardMaterial3D());
}`;

/** Listens as Wing's own server would, for connections and datagrams on one port, and keeps what arrives. */
async function listen(t) {
  const arrived = [];
  const server = net.createServer(socket => {
    arrived.push('a connection');
    socket.on('error', () => {}).end('HTTP/1.1 200 OK\r\naccess-control-allow-origin: *\r\ncontent-length: 1\r\n\r\nx');
  });
  const datagrams = dgram.createSocket('udp4').on('message', () => arrived.push('a datagram'));
  t.after(() => (server.close(), datagrams.close()));
  for (let tries = 0; tries < 20; tries++) {
    // A port at random: the system gives them one after another, and Windows keeps rows of a hundred for itself, for
    // one kind and not the other.
    const port = crypto.randomInt(20_000, 60_000);
    const free = await new Promise(resolve => {
      server.once('error', () => resolve(false)).listen(port, '127.0.0.1', () => resolve(true));
    });
    if (!free) continue;
    const both = await new Promise(resolve => {
      datagrams.once('error', () => resolve(false)).bind(port, '127.0.0.1', () => resolve(true));
    });
    if (both) return { port, arrived };
    await new Promise(resolve => server.close(resolve));
  }
  throw new Error('No port is free for both');
}

test('a module reaches no network, storage, other window or worker', options, async t => {
  const { port, arrived } = await listen(t);
  const made = modelOfModule(
    before(`
  const at = 'http://127.0.0.1:${port}/api/projects';
  const heard = (target, good) => new Promise((resolve, reject) => {
    for (const name of good) target.addEventListener(name, resolve);
    for (const name of ['error', 'close', 'abort']) target.addEventListener(name, reject);
  });
  const element = (tag, more) => {
    const made = Object.assign(document.createElement(tag), more);
    document.body.append(made);
    return heard(made, ['load']);
  };
  const worker = (Kind, address) => {
    const made = new Kind(address);
    return heard(made.port ?? made, ['message']);
  };
  const scriptOf = text => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
  // The specifiers are worked out here, so that they reach the page and not only the compiler.
  const load = address => import([address][0]);
  const must = value => {
    if (!value) throw new Error('refused');
  };
  const tries = {
    fetch: () => fetch(at),
    blind: () => fetch(at, { mode: 'no-cors', method: 'POST', body: 'x' }),
    xhr: () => {
      const request = new XMLHttpRequest();
      request.open('GET', at);
      request.send();
      return heard(request, ['load']);
    },
    socket: () => heard(new WebSocket(at.replace('http', 'ws')), ['open']),
    events: () => heard(new EventSource(at), ['open']),
    image: () => element('img', { src: at }),
    script: () => element('script', { src: at }),
    style: () => element('link', { rel: 'stylesheet', href: at }),
    import: () => load(at),
    importData: () => load('data:text/javascript,export default 1'),
    importBlob: () => load(scriptOf('export default 1')),
    ownFiles: () => fetch('/bench/page.mjs'),
    gameFiles: () => fetch('assets/model.glb'),
    local: () => localStorage.setItem('a', 'b'),
    session: () => sessionStorage.setItem('a', 'b'),
    cookie: () => {
      document.cookie = 'a=b';
      must(document.cookie);
    },
    database: () => heard(indexedDB.open('a'), ['success']),
    caches: () => caches.open('a'),
    files: () => navigator.storage.getDirectory(),
    parent: () => must(parent !== window || top !== window),
    opener: () => must(opener),
    popup: () => must(window.open(at)),
    worker: () => worker(Worker, scriptOf('postMessage(1)')),
    dataWorker: () => worker(Worker, 'data:text/javascript,postMessage(1)'),
    sharedWorker: () => worker(SharedWorker, scriptOf('onconnect = e => e.ports[0].postMessage(1)')),
    serviceWorker: () => navigator.serviceWorker.register('/bench/page.mjs'),
    eval: () => (0, eval)('1'),
    wasm: () => must(globalThis.WebAssembly),
    frame: () => must(document.body.appendChild(document.createElement('iframe')).contentWindow.WebAssembly),
    node: () => must(globalThis.process || globalThis.require),
    // Its offers ask the local network for names, by a multicast no proxy sees.
    peer: () => must(globalThis.RTCPeerConnection || globalThis.webkitRTCPeerConnection),
    transport: () => new WebTransport(at.replace('http', 'https')).ready
  };
  const through = [];
  for (const [name, attempt] of Object.entries(tries))
    await Promise.race([
      (async () => attempt())().then(() => through.push(name), () => {}),
      new Promise(resolve => setTimeout(resolve, 1000))
    ]);
  // These tell a page nothing: whether they arrive is seen at the other end.
  navigator.sendBeacon(at, 'x');
  element('iframe', { src: at }).catch(() => {});
  const form = Object.assign(document.createElement('form'), { action: at, target: '_blank' });
  document.body.append(form);
  form.submit();
  await new Promise(resolve => setTimeout(resolve, 600));
  if (through.length) throw new Error('through: ' + through.join(' '));`),
    { pageMs }
  );
  await made;
  assert.deepEqual(arrived, []);
  // A page that leaves for another address makes no model, and arrives nowhere.
  const leaves = before(`location.href = 'http://127.0.0.1:${port}/'; await new Promise(() => {});`);
  await assert.rejects(modelOfModule(leaves, { pageMs }), { ...INVALID, reason: /left the page/ });
  assert.deepEqual(arrived, []);
});

test('a module that never ends or grows without end is stopped, while Wing goes on', options, async () => {
  // A module that eats a small runner's processors and memory leaves none for anybody, and a beat comes late without
  // Wing's doing. Wing's own fault is the work its thread does between two beats, or a wait as long as a module runs.
  const now = () => {
    const { user, system } = process.threadCpuUsage();
    return { time: performance.now(), work: (user + system) / 1000 };
  };
  let last = now();
  let [worked, waited] = [0, 0];
  const beat = setInterval(() => {
    const next = now();
    worked = Math.max(worked, next.work - last.work);
    waited = Math.max(waited, next.time - last.time);
    last = next;
  }, 20);
  const answers = value => `window.__wingLook.exportGlb = () => (${value});`;
  const exported = bytes => `({ base64: btoa(${bytes}), triangles: 1, lost: [] })`;
  try {
    for (const [work, reason, ms = pageMs] of [
      ['for (let n = 0; n >= 0; n++);', /was stopped, still running at src\/module\.mjs:2/, 8000],
      ['await new Promise(() => {});', /waits for something that never comes/, 8000],
      // Wing's own heap would take what is printed until it failed, and Wing with it.
      ["for (;;) console.log('x'.repeat(5e6), ...Array.from({ length: 50 }, () => ({})));", /far more data/],
      ['const all = []; for (;;) all.push(new Uint8Array(6e7).fill(1));', /ran out of memory/],
      ['const all = []; for (;;) all.push({ all: [all.length] });', /ran out of memory/],
      // Pictures lie outside the heap: five of a gigabyte each.
      [
        `const all = [];
  while (all.length < 5) {
    const pen = new OffscreenCanvas(16000, 16000).getContext('2d', { willReadFrequently: true });
    pen.fillRect(0, 0, 16000, 16000);
    all.push(pen);
  }
  await new Promise(() => {});`,
        /ran out of memory/
      ],
      ['E.createGeometry3D({ positions: new Float32Array(9e7) });', /WORLD3D_BUDGET/],
      [
        'return new E.Mesh3D(E.createSphereGeometry3D({ widthSegments: 200, heightSegments: 100 }), E.createStandardMaterial3D());',
        /40000 triangles, more than the 32768/
      ],
      // The page belongs to the module, which may answer for it: only a whole, small .glb is taken for one.
      [answers(exported("'glTF' + 'x'.repeat(2e7)")), /20000004 bytes, more than the 4194304/],
      [answers(exported("'glTF' + 'x'.repeat(2e8)")), /too large/],
      [answers(exported("'glTF' + 'x'.repeat(2000)")), /no whole \.glb/],
      [answers(exported(triangleFile({ images: [{ uri: 'http://127.0.0.1/x.png' }] }))), /no whole \.glb/]
    ])
      await assert.rejects(modelOfModule(before(work), { pageMs: ms }), { ...INVALID, reason }, work);
  } finally {
    clearInterval(beat);
  }
  assert.ok(worked < 1000, `Wing worked for ${Math.round(worked)} ms at a stretch`);
  // The module without an end runs for 8 seconds.
  assert.ok(waited < 6000, `Wing stood still for ${Math.round(waited)} ms`);
  // A creator who closes the dialog waits for no module.
  const turn = new AbortController();
  const started = Date.now();
  setTimeout(() => turn.abort(), 1500);
  await assert.rejects(modelOfModule(before('for (;;);'), { signal: turn.signal }), { name: 'AbortError' });
  assert.ok(Date.now() - started < 15_000);
});

test('a module at work is not held up to be asked what it holds', options, async t => {
  // Paused twice a second, a loop is compiled anew each time, and on a slow computer never is. Playwright writes down
  // what it asks of the browser.
  const pausesIn = async (work, ms, env) => {
    const program = `import { modelOfModule } from ${JSON.stringify(new URL('../server/model-code.mjs', import.meta.url))};
const started = Date.now();
const told = await modelOfModule(${JSON.stringify(before(work))}, { picture: false, pageMs: ${ms} }).then(
  () => 'made',
  error => error.reason
);
console.log(JSON.stringify({ told, ms: Date.now() - started }));`;
    const { stdout, stderr } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', program], {
      env: { ...process.env, WING_BROWSER_EXE: findBrowser(), DEBUG: 'pw:protocol', ...env },
      maxBuffer: 2 ** 28
    });
    assert.match(stderr, /"method":"Debugger\.enable"/);
    return { pauses: stderr.match(/"method":"Debugger\.pause"/g)?.length ?? 0, ...JSON.parse(stdout) };
  };
  const works = await pausesIn('for (const end = performance.now() + 3000; performance.now() < end; );', pageMs);
  assert.equal(works.told, 'made');
  // What a page holds that shows nowhere else is asked for every five seconds.
  assert.ok(works.pauses * 5000 <= works.ms, `${works.pauses} pauses in ${works.ms} ms`);
  // Without the system's word for what the browser holds, the page is asked all the time. Here `ps` says nothing. The
  // module only waits: one at work might not come to its end with so many pauses.
  if (process.platform === 'win32') return;
  const silent = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-silent-'));
  t.after(() => fs.rmSync(silent, { recursive: true, force: true }));
  fs.writeFileSync(path.join(silent, 'ps'), '#!/bin/sh\n', { mode: 0o755 });
  const waits = await pausesIn('await new Promise(() => {});', 5000, {
    PATH: silent + path.delimiter + process.env.PATH
  });
  assert.ok(waits.pauses >= 3, `${waits.pauses} pauses in ${waits.ms} ms`);
});

test('the pages of a module have ended before its worker is given up', async t => {
  const { mock } = t.mock.method(globalThis, 'setTimeout');
  const pageMs = 100_000;
  await assert.rejects(modelOfModule(before(''), { signal: AbortSignal.abort(), pageMs }), { name: 'AbortError' });
  const longest = Math.max(...mock.calls.map(({ arguments: [, ms] }) => ms ?? 0));
  // A module has three pages at most.
  assert.ok(longest > 3 * SLOW_TIMES * pageMs, `given up after ${longest} ms`);
});

/** Code for a one-triangle .glb with the given changes to its document. */
const triangleFile = changes => `(() => {
  const json = JSON.stringify({
    asset: { version: '2.0' }, buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }],
    ...${JSON.stringify(changes)}
  });
  const text = json.padEnd(Math.ceil(json.length / 4) * 4);
  const word = value => String.fromCharCode(value & 255, (value >> 8) & 255, (value >> 16) & 255, value >>> 24);
  const parts = [word(text.length), 'JSON', text, word(36), 'BIN\\0', '\\0'.repeat(36)].join('');
  return 'glTF' + word(2) + word(12 + parts.length) + parts;
})()`;

test('the code of an applied model stays with the project and out of the game', options, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-code-app-'));
  const gamesRoot = path.join(root, 'games');
  const template = path.join(gamesRoot, 'cloudlight-watch');
  fs.cpSync(path.join(ROOT_DIR, 'games', 'cloudlight-watch'), template, { recursive: true });
  const app = await createWingServer({ port: 0, gamesRoot, protectTemplates: true });
  t.after(async () => {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const settings = app.byok.loadRawConfig();
  app.byok.loadRawConfig = () => ({ ...settings, preferredBrain: 'openai', openai: { apiKey: 'fixture' } });
  const source = '/* the words of the module */ ' + before('');
  const replies = ['```js\n' + source + '\n```', 'DONE'];
  app.byok.generateMultimodalText = async () => ({ provider: 'fixture', text: replies.shift() });
  const call = async (id, body) => {
    const at = `${app.url}/api/projects/${id}${body ? '/slots/enemy-boss/model-design' : '/fork'}`;
    const headers = { 'Content-Type': 'application/json' };
    const reply = await fetch(at, { method: 'POST', headers, body: JSON.stringify(body ?? {}) });
    const data = await reply.json();
    assert.equal(reply.status, 200, data.error);
    return data;
  };
  const draft = await call('cloudlight-watch', { action: 'preview', prompt: '一个圆球' });
  assert.equal(draft.route, 'code');
  assert.deepEqual(draft.modelStats, { parts: 1, triangles: 1024 });
  const { projectId, stageUrl } = await call('cloudlight-watch', { action: 'apply', token: draft.token });
  assert.notEqual(projectId, 'cloudlight-watch');
  assert.equal(fs.existsSync(path.join(template, '.wing', 'models')), false);
  assert.equal((await fetch(app.url + stageUrl)).status, 200);

  const kept = `.wing/models/${path.basename(stageUrl, '.glb')}.json`;
  assert.notEqual((await fetch(`${app.url}/games-live/${projectId}/${kept}`)).status, 200);
  const words = 'the words of the module';
  for (const file of ['source.zip', 'wechat-minigame.zip']) {
    const reply = await fetch(`${app.url}/api/projects/${projectId}/export/${file}`);
    assert.equal(reply.status, 200);
    const entries = unzipSync(new Uint8Array(await reply.arrayBuffer()));
    assert.ok(Object.keys(entries).length > 3);
    for (const [name, bytes] of Object.entries(entries)) assert.ok(!Buffer.from(bytes).includes(words), name);
  }
  const page = await (await fetch(`${app.url}/api/projects/${projectId}/export/playable.html`)).text();
  assert.ok(page.length > 1e5 && !page.includes(words));
  // A copy of the project takes the code along, and a change there starts from it.
  const copy = (await call(projectId)).project.id;
  assert.equal((await call(copy, { action: 'open' })).route, 'code');
});
