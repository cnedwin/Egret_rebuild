// SPDX-License-Identifier: Apache-2.0
// Exercise actual actor clocks and the shipped immutable geometry factory. The
// lightweight native texture port counts geometry work, not GPU submissions.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharedGeometry2D } from '../vendor/egret2d/egret2d.mjs';
import { mountBones } from '../public/runtime/bones-player.mjs';
import { expressionFixture } from './retro-expression-fixture.mjs';

function harness() {
  let builds = 0,
    released = 0;
  class Container {
    visible = true;
    addChild(child) {
      child.parent = this;
    }
    removeChild(child) {
      child.parent = null;
    }
    dispose() {
      this.isDisposed = true;
    }
  }
  const kit = {
    DisplayObjectContainer: Container,
    createSharedGeometry2D(input) {
      builds++;
      return createSharedGeometry2D(input);
    },
    createSharedMaterial2D: options => options,
    Mesh2D: {
      createBinding(lease, data) {
        lease.data = data;
        return {
          node: {},
          dispose() {},
          prepare(owner, next) {
            return {
              commit() {
                owner.data = next;
              }
            };
          }
        };
      }
    }
  };
  const { document, atlasText } = expressionFixture();
  document.events = { beat: {} };
  document.animations.idle.events = [{ time: 0.25, name: 'beat' }];
  const engine = {};
  async function spawn(owner = engine, custom = document) {
    const lease = {
      release() {
        released++;
      }
    };
    const parent = new Container();
    const player = await mountBones({
      egret: kit,
      engine: owner,
      parent,
      skeleton: structuredClone(custom),
      atlasText,
      nativeTextures: {
        async loadTexture() {
          return lease;
        }
      },
      pageUrl: name => name
    });
    player.play('idle', { mix: 0 });
    return { player, lease, parent };
  }
  return {
    spawn,
    document,
    engine,
    get builds() {
      return builds;
    },
    get released() {
      return released;
    }
  };
}

test('aligned actors share immutable geometry but not clocks, overlays, overrides or resource lifetime', async t => {
  const h = harness();
  const a = await h.spawn(),
    b = await h.spawn(),
    c = await h.spawn({});
  t.after(() => [a, b, c].forEach(p => p.player.dispose()));
  const start = h.builds;
  for (const actor of [a, b, c]) assert.equal(actor.player.update(0.25)[0].name, 'beat');
  assert.equal(h.builds - start, 2);
  assert.equal(a.lease.data, b.lease.data);
  assert.notEqual(a.lease.data, c.lease.data);
  assert.equal(a.player.setExpression('blink', 0.1), true);
  a.player.update(0.02);
  b.player.update(0.02);
  assert.notDeepEqual(a.lease.data.uvs, b.lease.data.uvs);
  a.player.update(0.1);
  b.player.update(0.1);
  assert.equal(a.lease.data, b.lease.data);
  a.player.setAttachment('mouth', null);
  a.player.update(0.01);
  b.player.update(0.01);
  assert.notEqual(a.lease.data.vertexCount, b.lease.data.vertexCount);
  a.player.dispose();
  a.player.dispose();
  assert.equal(h.released, 1);
  assert.equal(b.player.update(1)[0].name, 'beat');
});

test('hidden actors keep event time and timed expressions without rebuilding geometry', async t => {
  const h = harness(),
    a = await h.spawn();
  t.after(() => a.player.dispose());
  const start = h.builds;
  const curtain = { visible: false };
  a.parent.parent = { parent: curtain };
  a.player.setExpression('blink', 0.2);
  assert.equal(a.player.update(0.3)[0].name, 'beat');
  assert.equal(h.builds, start);
  curtain.visible = true;
  a.player.update(0.05);
  assert.equal(h.builds, start + 1);
  const b = await h.spawn();
  t.after(() => b.player.dispose());
  b.player.update(0.35);
  assert.deepEqual(a.lease.data.positions, b.lease.data.positions);
  assert.deepEqual(a.lease.data.uvs, b.lease.data.uvs);
});

test('a spring on a hidden actor rejoins the exact visible simulation without sharing constrained geometry', async t => {
  const h = harness();
  h.document.animations.idle.bones.head.rotate = [{}, { time: 0.5, value: 40 }, { time: 1, value: 0 }];
  const a = await h.spawn(),
    b = await h.spawn();
  t.after(() => [a, b].forEach(p => p.player.dispose()));
  for (const { player } of [a, b]) assert.equal(player.setConstraints([{ type: 'spring', bone: 'left' }]), true);
  a.parent.visible = false;
  const start = h.builds;
  for (let i = 0; i < 15; i++) {
    assert.deepEqual(a.player.update(1 / 60), b.player.update(1 / 60));
  }
  assert.equal(h.builds - start, 15);
  a.parent.visible = true;
  a.player.update(1 / 60);
  b.player.update(1 / 60);
  assert.notEqual(a.lease.data, b.lease.data);
  assert.deepEqual(a.lease.data.positions, b.lease.data.positions);
});

test('same-named changed rig misses, and older frames leave the bounded history', async t => {
  const h = harness(),
    custom = structuredClone(h.document);
  custom.bones[1].x = 15;
  const a = await h.spawn(),
    b = await h.spawn(),
    c = await h.spawn(h.engine, custom);
  t.after(() => [a, b, c].forEach(p => p.player.dispose()));
  a.player.update(0.125);
  c.player.update(0.125);
  assert.notDeepEqual(a.lease.data.positions, c.lease.data.positions);
  const first = a.lease.data;
  for (let i = 0; i < 6; i++) a.player.update(0.0625);
  b.player.update(0.125);
  assert.notEqual(first, b.lease.data);
  assert.deepEqual(first.positions, b.lease.data.positions);
});

test('one actor with realtime controls never reuses another actor’s unmodified geometry', async t => {
  const h = harness();
  h.document.animations.lift = { bones: { head: { translatey: [{ value: 15 }, { value: 15, time: 1 }] } } };
  const a = await h.spawn(),
    b = await h.spawn();
  t.after(() => [a, b].forEach(p => p.player.dispose()));
  assert.equal(a.player.setConstraints([{ type: 'offset', bone: 'head', x: 5 }]), true);
  a.player.update(0.1);
  b.player.update(0.1);
  assert.notDeepEqual(a.lease.data.positions, b.lease.data.positions);
  assert.equal(a.player.setConstraints(null), true);
  assert.equal(a.player.setLayers([{ animation: 'lift', mask: ['head'] }]), true);
  a.player.update(0.1);
  b.player.update(0.1);
  assert.notDeepEqual(a.lease.data.positions, b.lease.data.positions);
  assert.equal(a.player.setLayers(null), true);
  a.player.update(0.1);
  b.player.update(0.1);
  assert.equal(a.lease.data, b.lease.data);
});

test('measure 24 synchronized actors on one engine versus isolated caches', {
  skip: !process.env.WING_BONES_BENCH
}, async t => {
  const n = 24,
    frames = 120;
  async function run(shared) {
    const h = harness(),
      actors = [];
    try {
      for (let i = 0; i < n; i++) actors.push((await h.spawn(shared ? h.engine : {})).player);
      const tick = () => {
        for (const a of actors) a.update(1 / 60);
      };
      for (let i = 0; i < 30; i++) tick();
      const before = h.builds,
        start = performance.now();
      for (let i = 0; i < frames; i++) tick();
      return { ms: Math.round((performance.now() - start) * 10) / 10, builds: h.builds - before };
    } finally {
      for (const actor of actors) actor.dispose();
    }
  }
  for (let i = 0; i < 3; i++) {
    const [isolated, shared] =
      i % 2 ? [await run(false), await run(true)] : [await run(true), await run(false)].reverse();
    t.diagnostic(JSON.stringify({ n, frames, isolated, shared }));
    assert.equal(isolated.builds, frames * n);
    assert.equal(shared.builds, frames);
  }
});
