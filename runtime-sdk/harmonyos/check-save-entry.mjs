// SPDX-License-Identifier: Apache-2.0
// Run the shipped entry across independent JS contexts. Rust tests separately
// cover actual filesystem commits, process exit and journal recovery.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const [project] = process.argv.slice(2);
if (!project) throw Error('Supply the prepared Harmony save-lantern project directory');
const script = await readFile(path.join(project, 'entry/src/main/resources/rawfile/scene.js'), 'utf8');
const committed = new Map();
async function launch() {
  const context = vm.createContext({ EgretHarmonySave: {
    read: key => committed.get(key) ?? null,
    write(key, value) { committed.set(key, value); return true; },
    remove(key) { committed.delete(key); return true; }
  } });
  vm.runInContext(script, context, { timeout: 10000 });
  for (let tick = 0; tick < 24 && context.EgretHarmonyStatus.state === 'opening'; tick++) {
    context.EgretHarmonyTick(tick * 16);
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(context.EgretHarmonyStatus.state, 'ready', context.EgretHarmonyStatus.message);
  return {
    capture: () => createHash('sha256').update(Buffer.from(context.EgretHarmonyFrame(0))).digest('hex'),
    tap: () => assert.equal(context.EgretHarmonyPointer('down', 1, 80, 60), true),
    async close() {
      context.EgretHarmonyClose();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(context.EgretHarmonyStatus.state, 'closed', context.EgretHarmonyStatus.message);
    }
  };
}
const first = await launch();
const dark = first.capture();
first.tap();
const lit = first.capture();
assert.notEqual(lit, dark);
assert.equal(committed.get('营地/灯笼'), '已点亮🏮');
await first.close();
const second = await launch();
assert.equal(second.capture(), lit);
second.tap();
assert.equal(committed.size, 0);
await second.close();
const third = await launch();
assert.equal(third.capture(), dark);
await third.close();
console.log(JSON.stringify({ host: 'three bare Node VMs; save bridge double', dark, lit, restored: true, removed: true }));
