// SPDX-License-Identifier: Apache-2.0
// Real-browser check that MotionForge output plays in an Egret Wing game with the official Spine runtime: MotionForge's
// original character is rigged here and played in an installed Edge by Wing's player (Spine Core 4.3.13 and the
// engine's Mesh2D) through the shared WebGL2 and WebGPU hosts. Its pixels are compared with the illustration at rest,
// with the blade where the official runtime puts it at the sampled time, y down, and with a control that expects the
// blade still at rest. No phone, other-device or performance claim.
// Usage: node tools/motionforge/verify-browser.mjs --playwright <installed playwright package> --output <new folder>
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { compileMotion } from './lib/motion.mjs';
import { drawCharacter } from './lib/procedural.mjs';
import { buildRig } from './lib/rig.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = path.resolve(here, '../..');
const { values } = parseArgs({ options: { playwright: { type: 'string' }, output: { type: 'string' } } });
if (!values.playwright || !values.output) throw new Error('Usage: --playwright <package folder> --output <new folder>');
const output = path.resolve(values.output);
if (fs.existsSync(output)) throw new Error('The output folder already exists');
if (!path.relative(root, output).startsWith('..')) throw new Error('Write the output outside the repository');
fs.mkdirSync(output, { recursive: true });

// The rig, at the illustration's own scale so canvas pixels and art pixels coincide.
const character = drawCharacter({ held: 'blade' });
const { width, height } = character.source;
const parts = character.manifest.parts;
const bones = ['root', ...parts.map(part => part.name), 'front_hand'];
const slots = Object.fromEntries(parts.map(part => [part.name, [part.name]]));
const motion = compileMotion(
  {
    roles: character.roles,
    events: { hit: {} },
    clips: [
      { name: 'idle', preset: 'idle', loop: true },
      {
        name: 'slash',
        duration: 0.7,
        keys: [
          { at: 0.3, pose: { arm: { rotate: 35 } }, ease: 'out' },
          { at: 0.42, pose: { arm: { rotate: -70 }, wrist: { rotate: -20 } }, ease: 'sharp', events: ['hit'] }
        ]
      }
    ]
  },
  { bones, slots, height, facing: 1 }
);
const stem = 'forge';
const rig = buildRig(character.manifest, file => character.images.get(file), motion, { scale: 1, stem });
const files = new Map();
for (const [file, bytes] of rig.files) if (file.startsWith('runtime/')) files.set('/rig/' + file.slice(8), bytes);
const until = 0.294;

// Expected pixels: opaque, evenly coloured spots of the art, sampled on a grid.
const pixel = (image, x, y) => image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4);
function even(image, x, y) {
  const centre = pixel(image, x, y);
  if (centre[3] !== 255) return false;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const px = x + dx,
        py = y + dy;
      if (px < 0 || py < 0 || px >= image.width || py >= image.height) return false;
      const other = pixel(image, px, py);
      if (other[3] !== 255 || [0, 1, 2].some(c => Math.abs(other[c] - centre[c]) > 2)) return false;
    }
  return true;
}
const rest = [];
for (let y = 4; y < height - 4; y += 9)
  for (let x = 4; x < width - 4; x += 9)
    if (even(character.source, x, y)) rest.push([x, y, [...pixel(character.source, x, y)]]);
// The blade after the clip's strike, posed by the official runtime the game plays with: a rigid quad, so a point of its
// picture maps by its four posed corners, each found by its place in the atlas.
const spineCore = path.join(root, 'Wing/public/vendor/spine/spine-core-4.3.13.min.mjs');
const spine = await import(pathToFileURL(spineCore).href);
const blade = parts.find(part => part.name === 'held');
const bladeImage = character.images.get('held.png');
const official = (() => {
  const atlas = new spine.TextureAtlas(rig.files.get('runtime/' + stem + '.atlas'));
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(rig.skeleton);
  const skeleton = new spine.Skeleton(data);
  skeleton.setupPose();
  const state = new spine.AnimationState(new spine.AnimationStateData(data));
  state.setAnimation(0, 'slash', false);
  state.update(until);
  state.apply(skeleton);
  skeleton.updateWorldTransform(spine.Physics.update);
  const slot = skeleton.findSlot('held');
  const attachment = slot.appliedPose.attachment;
  const out = new Float32Array(8);
  if (attachment instanceof spine.RegionAttachment)
    attachment.computeWorldVertices(slot, attachment.getOffsets(slot.appliedPose), out, 0, 2);
  else {
    assert.equal(attachment.worldVerticesLength, 8, 'the blade is a rigid quad');
    attachment.computeWorldVertices(skeleton, slot, 0, 8, out, 0, 2);
  }
  // Spine 4.3 keeps an attachment's region and UVs in its sequence, which has one region here.
  const index = attachment.sequence.resolveIndex(slot.appliedPose);
  const region = attachment.sequence.regions[index];
  const uvs = attachment.sequence.getUVs(index);
  assert.equal(region.degrees ?? 0, 0, 'the blade is not rotated in the atlas');
  const corner = (u, v) => {
    let best = 0;
    for (let k = 1; k < 4; k++)
      if (Math.hypot(uvs[k * 2] - u, uvs[k * 2 + 1] - v) < Math.hypot(uvs[best * 2] - u, uvs[best * 2 + 1] - v))
        best = k;
    return [out[best * 2], out[best * 2 + 1]];
  };
  return [
    corner(region.u, region.v),
    corner(region.u2, region.v),
    corner(region.u2, region.v2),
    corner(region.u, region.v2)
  ];
})();
const place = (u, v) => {
  const [p0, p1, p2, p3] = official;
  const x = (1 - u) * (1 - v) * p0[0] + u * (1 - v) * p1[0] + u * v * p2[0] + (1 - u) * v * p3[0];
  const y = (1 - u) * (1 - v) * p0[1] + u * (1 - v) * p1[1] + u * v * p2[1] + (1 - u) * v * p3[1];
  return [width / 2 + x, height - y];
};
const posed = [],
  still = [];
for (let y = 3; y < bladeImage.height - 3; y += 3)
  for (let x = 3; x < bladeImage.width - 3; x += 3) {
    if (!even(bladeImage, x, y)) continue;
    const [cx, cy] = place((x + 0.5) / bladeImage.width, (y + 0.5) / bladeImage.height);
    const color = [...pixel(bladeImage, x, y)];
    if (cx >= 0 && cy >= 0 && cx < width && cy < height) posed.push([Math.floor(cx), Math.floor(cy), color]);
    still.push([blade.left + x, blade.top + y, color]);
  }
assert.ok(rest.length >= 40 && posed.length >= 6, 'too few sample points');

// Serve the built engine, Wing's player with the official runtime, and the rig.
const require = createRequire(path.join(root, 'package.json'));
const aliases = {};
for (const name of ['contracts', 'runtime', 'engine']) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'packages', name, 'package.json'), 'utf8'));
  for (const [key, value] of Object.entries(pkg.exports))
    aliases[pkg.name + (key === '.' ? '' : key.slice(1))] = '/packages/' + name + '/' + value.import.slice(2);
  for (const [key, value] of Object.entries(pkg.imports ?? {}))
    aliases[key] = '/packages/' + name + '/' + value.import.slice(2);
}
const predicates = path.dirname(
  createRequire(path.join(root, 'packages/engine/package.json')).resolve('robust-predicates')
);
aliases['robust-predicates'] = '/vendor/robust-predicates/index.js';
void require;
const served = new Map();
function physical(route) {
  if (route.startsWith('/packages/') && /\/dist\//.test(route)) return path.join(root, route.slice(1));
  if (route.startsWith('/vendor/robust-predicates/'))
    return path.join(predicates, route.slice('/vendor/robust-predicates/'.length));
  if (route === '/tools/motionforge/browser-page.mjs' || route === '/Wing/public/runtime/spine-player.mjs')
    return path.join(root, route.slice(1));
  if (route === '/Wing/public/vendor/spine/spine-core-4.3.13.min.mjs') return spineCore;
  return undefined;
}
const page = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>Wing Spine player</title><script type="importmap">${JSON.stringify({ imports: aliases })}</script><script type="module">import {run} from '/tools/motionforge/browser-page.mjs';globalThis.runCase=run;</script>`;
const server = http.createServer((request, response) => {
  const route = new URL(request.url, 'http://local').pathname;
  let body,
    type = 'text/javascript; charset=utf-8';
  if (route === '/index.html') {
    body = Buffer.from(page);
    type = 'text/html; charset=utf-8';
  } else if (files.has(route)) {
    body = Buffer.from(files.get(route));
    type = route.endsWith('.png') ? 'image/png' : route.endsWith('.json') ? 'application/json' : 'text/plain';
  } else {
    const file = physical(route);
    if (file && fs.existsSync(file) && fs.statSync(file).isFile()) body = fs.readFileSync(file);
  }
  if (!body) {
    response.writeHead(404).end();
    return;
  }
  served.set(route, { bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') });
  response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const playwright = fs.realpathSync(values.playwright);
const { chromium } = await import(pathToFileURL(path.join(playwright, 'index.mjs')).href);
const version = JSON.parse(fs.readFileSync(path.join(playwright, 'package.json'), 'utf8')).version;
const report = {
  format: 'egret.wing-spine-player-browser/1',
  runtime: 'Spine Core 4.3.13',
  startedAt: new Date().toISOString(),
  environment: { node: process.version, playwright: version, channel: 'msedge', headless: true },
  cases: [],
  errors: []
};
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  report.environment.browser = browser.version();
  const tab = await browser.newPage();
  tab.on('pageerror', error => report.errors.push(String(error)));
  await tab.goto('http://127.0.0.1:' + server.address().port + '/index.html');
  await tab.waitForFunction(() => !!globalThis.runCase);
  const compare = (bytes, points) =>
    points.map(([x, y, expected]) => {
      const actual = bytes.slice((y * width + x) * 4, (y * width + x) * 4 + 4);
      return { x, y, expected, actual, pass: expected.every((value, c) => Math.abs(value - actual[c]) <= 4) };
    });
  for (const backend of ['webgl2', 'webgpu']) {
    const result = await tab.evaluate(
      ([backend, plan]) => globalThis.runCase(backend, plan),
      [backend, { width, height, stem, clip: 'slash', until }]
    );
    const restSamples = compare(result.rest, rest);
    const posedSamples = compare(result.posed, posed);
    const stillSamples = compare(result.posed, still);
    const row = {
      backend,
      adapter: result.adapter,
      diagnostics: result.diagnostics,
      events: result.events,
      clips: result.clips,
      closed: result.closed,
      rest: { points: rest.length, passed: restSamples.filter(sample => sample.pass).length },
      posed: { points: posed.length, passed: posedSamples.filter(sample => sample.pass).length },
      control: {
        name: 'blade-still-at-rest',
        points: still.length,
        matched: stillSamples.filter(sample => sample.pass).length
      }
    };
    row.status =
      row.closed &&
      row.rest.passed === row.rest.points &&
      row.posed.passed === row.posed.points &&
      row.control.matched < row.control.points / 2 &&
      JSON.stringify(row.events) === JSON.stringify(['hit'])
        ? 'PASS'
        : 'FAIL';
    if (row.status !== 'PASS')
      row.failures = {
        rest: restSamples.filter(s => !s.pass).slice(0, 5),
        posed: posedSamples.filter(s => !s.pass).slice(0, 5)
      };
    report.cases.push(row);
    fs.writeFileSync(path.join(output, backend + '-posed.rgba'), Buffer.from(result.posed));
  }
} catch (error) {
  report.errors.push(String(error?.stack ?? error));
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
report.served = Object.fromEntries([...served].sort());
report.status =
  !report.errors.length && report.cases.length === 2 && report.cases.every(row => row.status === 'PASS')
    ? 'PASS'
    : 'FAIL';
report.endedAt = new Date().toISOString();
fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify(
    {
      status: report.status,
      environment: report.environment,
      cases: report.cases.map(({ backend, status, rest, posed, control, events, adapter }) => ({
        backend,
        status,
        rest,
        posed,
        control,
        events,
        adapter
      })),
      errors: report.errors
    },
    null,
    2
  )
);
if (report.status !== 'PASS') process.exitCode = 1;
