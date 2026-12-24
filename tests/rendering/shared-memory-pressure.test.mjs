// SPDX-License-Identifier: Apache-2.0
// What both shared Hosts do when the system wants memory back and when their page goes out of view: public Engine,
// Hosts and entry on test-owned ports. These cases state which textures go and which stay, not what a system frees. The
// UNIT case also loads the private module a second time, as a page with two copies of the engine does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportMemoryPressure } from '@egret/engine/web/game';
import { backends, MiB } from '../fixtures/texture-pressure.mjs';

const key = Symbol.for('egret.engine.memoryPressure');
/** A page the canvas of a Host lies in, as far as a Host listens to it. */
function fakePage() {
  const listeners = new Set();
  return {
    visibilityState: 'visible',
    listeners,
    addEventListener: (type, listener) => type === 'visibilitychange' && listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    show(state) {
      this.visibilityState = state;
      for (const listener of [...listeners]) listener();
    }
  };
}
const seen = held => [...held.values()].filter(({ width, height }) => width === height).length;

for (const [name, pressure] of backends) {
  // Break caught: a warning of the system freed nothing, or freed what the scene draws, which was uploaded again.
  test(`MP01 ${name}: a warning lets go of what no scene draws and keeps the scene`, () =>
    pressure({}, async ({ page, draw, idle, held, host, images }) => {
      const nodes = [];
      for (let i = 0; i < 6; i++) nodes.push(await page(512));
      draw(...nodes);
      await idle();
      for (let i = 0; i < 121; i++) {
        draw(nodes[0], nodes[1]);
        await idle();
      }
      assert.equal(seen(held), 6);
      reportMemoryPressure('sometimes');
      assert.equal(seen(held), 6, 'another word does nothing');
      const targets = held.size - 6;
      assert.ok(targets > 0, 'a target is kept for reuse');
      reportMemoryPressure('moderate');
      assert.deepEqual([seen(held), held.size - seen(held)], [2, targets]);
      reportMemoryPressure('critical');
      assert.deepEqual([seen(held), held.size], [2, 2], 'the targets kept for reuse go too');
      assert.equal(images().readyBytes, 2 * MiB);
      assert.deepEqual(draw(nodes[0], nodes[1]), { ok: true, pages: 2, uploaded: 0 });
      await idle();
      assert.equal(draw(...nodes).uploaded, 4 * MiB);
      await idle();
      assert.equal(host.getStatus().state, 'active');
    }));

  // Break caught: a texture a frame still draws was deleted under it.
  test(`MP02 ${name}: a warning while a frame is in flight waits for nothing it draws`, () =>
    pressure({}, async ({ page, draw, idle, hold, release, held, host }) => {
      const a = await page(512),
        b = await page(512);
      draw(a);
      await idle();
      hold();
      draw(b);
      reportMemoryPressure('critical');
      assert.ok(seen(held) >= 1);
      release();
      await idle();
      assert.equal(draw(b).uploaded, 0);
      await idle();
      assert.equal(host.getStatus().firstFailure, null);
    }));

  // Break caught: coming back from the background uploaded the scene again.
  test(`MP03 ${name}: a page out of view keeps its scene, and gives back what it kept for others`, () =>
    pressure(
      {},
      async ({ page, draw, idle, held, ports }) => {
        const view = ports.canvas.ownerDocument;
        const nodes = [];
        for (let i = 0; i < 14; i++) nodes.push(await page(1024));
        draw(...nodes);
        await idle();
        for (let i = 0; i < 121; i++) {
          draw(nodes[0]);
          await idle();
        }
        assert.equal(seen(held), 14);
        view.show('hidden');
        assert.equal(seen(held), 8);
        assert.equal(held.size, 8);
        view.show('visible');
        assert.equal(draw(nodes[0]).uploaded, 0);
        await idle();
      },
      { ownerDocument: fakePage() }
    ));
}

test('UNIT MP04 the call reaches every Host of the page and leaves nothing behind when the last one closes', async () => {
  assert.equal(globalThis[key], undefined);
  const other = [];
  await backends[0][1]({}, async ({ page, draw, idle, held }) => {
    const hub = globalThis[key];
    assert.equal(typeof hub, 'function');
    assert.equal(Object.getOwnPropertyDescriptor(globalThis, key).enumerable, false);
    // Another copy of the engine in the page joins the same function, and leaves it.
    const second = await import('../../packages/engine/dist/web/shared/memoryPressure.js?second-copy');
    const watch = new second.MemoryWatch({}, call => other.push(call));
    watch.open();
    assert.equal(globalThis[key], hub);
    const nodes = [await page(512), await page(512)];
    draw(...nodes);
    await idle();
    for (let i = 0; i < 121; i++) {
      draw(nodes[0]);
      await idle();
    }
    second.reportMemoryPressure('moderate');
    assert.deepEqual([other.splice(0), seen(held)], [['moderate'], 1]);
    reportMemoryPressure('critical');
    assert.deepEqual(other.splice(0), ['critical'], 'once to each');
    globalThis[key]('moderate');
    assert.deepEqual(other.splice(0), ['moderate']);
    watch.close();
    reportMemoryPressure('moderate');
    assert.deepEqual(other, []);
    assert.equal(globalThis[key], hub);
  });
  assert.equal(globalThis[key], undefined);
  assert.equal(key in globalThis, false);
  reportMemoryPressure('critical');
});
