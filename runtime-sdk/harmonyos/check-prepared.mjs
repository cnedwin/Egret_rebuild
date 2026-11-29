// SPDX-License-Identifier: Apache-2.0
// Run the real packaged game in a bare JS context, not a DOM. This validates the
// host protocol but does not substitute for JSVM, EGL, ArkTS or physical pixels.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { createScene, PAGE } from '../scene/scene.mjs';
import { encodeProjectFrame } from '../scene/project-frame.mjs';

const { values } = parseArgs({ options: { project: { type: 'string' }, atlas: { type: 'boolean' }, world3d: { type: 'boolean' } } });
if (!values.project || (values.atlas && values.world3d)) throw Error('Supply --project <prepared-project-directory> [--atlas | --world3d]');
const raw = path.resolve(values.project, 'entry/src/main/resources/rawfile');
const source = await readFile(path.join(raw, 'scene.js'), 'utf8');
const context = vm.createContext({});
vm.runInContext(source, context, { timeout: 10000 });
const files = [];
for (let tick = 0; tick < 20 && context.EgretHarmonyStatus.state === 'opening'; tick++) {
  context.EgretHarmonyTick(tick * 16);
  for (const { id, resource } of context.EgretHarmonyReadRequests(8)) {
    assert.match(resource, /^asset-[a-f0-9]{64}(-[0-9]+)?\.data$/);
    const data = await readFile(path.join(raw, resource));
    files.push(data.length);
    context.EgretHarmonyReadResult(id, Uint8Array.from(data).buffer);
  }
  await Promise.resolve();
  await new Promise(resolve => setImmediate(resolve));
}
assert.equal(context.EgretHarmonyStatus.state, 'ready', context.EgretHarmonyStatus.message);
const frames = [];
let pageBytes = 0;
const hash = value => createHash('sha256').update(Buffer.from(value)).digest('hex');
if (values.world3d) {
  assert.deepEqual(files.toSorted((a,b) => a-b), [256,908]);
  const pages = context.EgretHarmonyPages();
  assert.equal(pages.length, 1);
  const page = pages[0];
  assert.deepEqual([page.slot, page.width, page.height, page.worldColor], [1,8,8,true]);
  pageBytes = page.data.byteLength;
  const capture = () => {
    const packet = Buffer.from(context.EgretHarmonyFrame(7));
    assert.equal(packet.toString('ascii', 0, 4), 'E3D2');
    assert.equal(packet.readUInt32LE(12), 1); // Shared indexed geometry.
    assert.equal(packet.readUInt32LE(16), 2); // Textured near gate, then blue rear.
    const hud = packet.subarray(-packet.readUInt32LE(8));
    assert.equal(hud.toString('ascii', 0, 4), 'EGR2');
    assert.equal(hud[16], 0);
    return packet;
  };
  const before = capture();
  assert.equal(context.EgretHarmonyPointer('down', 1, 80, 60), true);
  const moved = capture();
  assert.notDeepEqual(moved, before);
  context.EgretHarmonyPause();
  assert.throws(capture, /unavailable/);
  context.EgretHarmonyResume();
  assert.deepEqual(capture(), moved);
  assert.equal(hash(context.EgretHarmonyPages()[0].data), hash(page.data));
  frames.push(hash(before), hash(moved));
} else if (values.atlas) {
  const scene = await createScene();
  try {
    const pages = context.EgretHarmonyPages();
    assert.equal(pages.length, 1);
    assert.deepEqual([pages[0].slot, pages[0].width, pages[0].height], [PAGE.id, PAGE.width, PAGE.height]);
    assert.deepEqual(Buffer.from(pages[0].data), Buffer.from(scene.pageBytes()));
    assert.equal(hash(context.EgretHarmonyPages()[0].data), hash(pages[0].data));
    pageBytes = pages[0].data.byteLength;
    for (const tick of [0, 7, 59, 60]) {
      const bytes = Buffer.from(context.EgretHarmonyFrame(tick));
      assert.deepEqual(bytes, Buffer.from(encodeProjectFrame(scene.capture(tick), tick, new Map([[scene.page, PAGE.id]]))));
      frames.push(hash(bytes));
    }
  } finally { await scene.close(); }
} else {
  assert.equal(context.EgretHarmonyPages().length, 0);
  const capture = () => Buffer.from(new Uint8Array(context.EgretHarmonyFrame(7)));
  const before = capture();
  assert.equal(context.EgretHarmonyPointer('down', 1, 20, 30), true);
  assert.equal(context.EgretHarmonyPointer('move', 1, 50, 80), true);
  const moved = capture();
  assert.notDeepEqual(moved, before);
  context.EgretHarmonyPause();
  assert.equal(context.EgretHarmonyPointer('move', 1, 140, 120), false);
  assert.throws(() => context.EgretHarmonyFrame(1), /unavailable/);
  context.EgretHarmonyResume();
  assert.equal(context.EgretHarmonyPointer('move', 1, 140, 120), false);
  // Use the same logical tick to exclude ordinary progression and packet sequence from the input comparison.
  assert.deepEqual(capture(), moved);
  frames.push(hash(before), hash(moved));
  for (const frame of [before, moved]) assert.equal(Buffer.from(frame).subarray(0,4).toString(), 'EGR2');
}
const dimensions = [context.EgretHarmonyStatus.width, context.EgretHarmonyStatus.height];
context.EgretHarmonyClose();
await new Promise(resolve => setImmediate(resolve));
assert.equal(context.EgretHarmonyStatus.state, 'closed');
assert.throws(() => context.EgretHarmonyFrame(0), /unavailable/);
console.log(JSON.stringify({ host: 'Node bare JS context', dimensions, files, pageBytes, frames, closed: true }, null, 2));
