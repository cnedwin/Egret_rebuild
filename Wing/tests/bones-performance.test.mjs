// SPDX-License-Identifier: Apache-2.0
// Exercise actual actor clocks and the shipped immutable geometry factory. The
// lightweight native texture port counts geometry work, not GPU submissions.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createSharedGeometry2D } from '../vendor/egret2d/egret2d.mjs';
import { mountBones, prepareBones } from '../public/runtime/bones-player.mjs';
import { expressionFixture } from './retro-expression-fixture.mjs';

function harness(fixture) {
  let builds = 0,
    released = 0;
  class Container {
    visible = true;
    scaleX = 1;
    scaleY = 1;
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
          node: (lease.mesh = { x: 0, y: 0, scaleX: 1, scaleY: 1 }),
          dispose() {},
          prepare(owner, next) {
            return {
              commit() {
                owner.data = next;
                owner.commits = (owner.commits ?? 0) + 1;
              }
            };
          }
        };
      }
    }
  };
  const { document, atlasText } = fixture ?? expressionFixture();
  if (!fixture) {
    document.events = { beat: {} };
    document.animations.idle.events = [{ time: 0.25, name: 'beat' }];
  }
  const engine = {};
  async function spawn(owner = engine, custom = document, mount = mountBones) {
    const lease = {
      release() {
        released++;
      }
    };
    const parent = new Container();
    const player = await mount({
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
    kit,
    spawn,
    atlasText,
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

test('actors prepared from one response keep separate clocks, poses and texture leases', async t => {
  const h = harness();
  const mount = prepareBones(h.document, h.atlasText);
  const [a, b, c] = await Promise.all([h.engine, h.engine, {}].map(owner => h.spawn(owner, h.document, mount)));
  t.after(() => [a, b, c].forEach(actor => actor.player.dispose()));
  assert.equal(a.player.update(0.25)[0].name, 'beat');
  assert.deepEqual(b.player.update(0.125), []);
  assert.equal(b.player.update(0.125)[0].name, 'beat');
  assert.equal(c.player.update(0.25)[0].name, 'beat');
  assert.equal(a.lease.data, b.lease.data);
  assert.notEqual(a.lease.data, c.lease.data);
  a.player.setAttachment('mouth', null);
  a.player.update(0.01);
  b.player.update(0.01);
  assert.notEqual(a.lease.data.vertexCount, b.lease.data.vertexCount);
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

const crowded = { width: 1280, height: 720, actors: 24, busy: false };
function projectedBounds({ lease }) {
  const { positions, indices } = lease.data,
    m = lease.mesh;
  const xs = indices.map(i => positions[i * 2] * m.scaleX + m.x),
    ys = indices.map(i => positions[i * 2 + 1] * m.scaleY + m.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

test('aligned actors prefer the shared exact frame even when small enough for reuse', async t => {
  const h = harness(),
    a = await h.spawn(),
    b = await h.spawn();
  t.after(() => {
    a.player.dispose();
    b.player.dispose();
  });
  for (const item of [a, b]) item.parent.scaleX = item.parent.scaleY = 0.4;
  for (let i = 0; i < 8; i++) {
    a.player.update(1 / 60, crowded);
    b.player.update(1 / 60, crowded);
    assert.equal(a.lease.data, b.lease.data);
  }
});

test('24 staggered small actors reuse geometry without changing bounds, clock or hit markers', async t => {
  const h = harness(),
    control = harness(),
    actors = [],
    exact = [];
  t.after(() => [...actors, ...exact].forEach(a => a.player.dispose()));
  for (let i = 0; i < 24; i++) {
    for (const [port, list] of [
      [h, actors],
      [control, exact]
    ]) {
      const a = await port.spawn();
      list.push(a);
      a.parent.scaleX = -0.4;
      a.parent.scaleY = 0.4;
      a.player.update(i * 0.00612);
    }
  }
  const before = h.builds,
    baseline = control.builds;
  for (let frame = 0; frame < 120; frame++) {
    const start = h.builds;
    for (let i = 0; i < 24; i++) {
      const events = actors[i].player.update(1 / 60, crowded);
      assert.deepEqual(events, exact[i].player.update(1 / 60));
      if (events.length) assert.deepEqual(actors[i].lease.data.positions, exact[i].lease.data.positions);
      const bounds = projectedBounds(actors[i]);
      assert.deepEqual(bounds, projectedBounds(exact[i]));
    }
    if (frame > 1) assert.ok(h.builds - start <= 19, 'do not synchronize all rebuilds');
  }
  const builds = h.builds - before,
    full = control.builds - baseline;
  t.diagnostic(JSON.stringify({ full, builds }));
  assert.equal(full, 2880);
  assert.ok(builds < full * 0.65);
});

test('LOD restores exact geometry on zoom, rotated parents, controls, sparse scenes and unknown viewports', async t => {
  const h = harness(),
    a = await h.spawn();
  t.after(() => a.player.dispose());
  const ancestor = { scaleX: 0.4, scaleY: 0.4, alpha: 0.01 };
  a.parent.parent = ancestor;
  function steps(view = crowded) {
    const before = h.builds;
    for (let i = 0; i < 8; i++) a.player.update(1 / 60, view);
    return h.builds - before;
  }
  assert.ok(steps() < 8);
  ancestor.scaleX = 2;
  assert.equal(steps(), 8);
  ancestor.scaleX = 0.4;
  ancestor.rotation = 45;
  assert.equal(steps(), 8);
  ancestor.rotation = 0;
  assert.equal(steps({ ...crowded, width: NaN }), 8);
  assert.equal(steps({ ...crowded, actors: 1 }), 8);
  a.player.setExpression('blink');
  assert.equal(steps(), 8);
  a.player.setExpression(null);
  assert.ok(steps() < 8);
  ancestor.alpha = 0;
  assert.equal(steps(), 8);
  assert.equal(a.player.visibleRig, false);
  ancestor.alpha = 0.01;
  const before = h.builds;
  a.player.update(1 / 60, crowded);
  assert.equal(h.builds, before + 1);
  assert.equal(a.lease.mesh.y, 0);
  a.player.setAttachment('mouth', null);
  assert.equal(steps(), 8);
});

test('fast internal movement never reuses geometry even if the outer bounds stay fixed', async t => {
  const h = harness();
  h.document.animations.idle.bones.left = { translatey: [{}, { time: 0.2, value: 30 }, { time: 0.4, value: 0 }] };
  const a = await h.spawn();
  t.after(() => a.player.dispose());
  a.parent.scaleX = a.parent.scaleY = 0.4;
  const before = h.builds;
  for (let i = 0; i < 20; i++) a.player.update(1 / 60, crowded);
  assert.equal(h.builds - before, 20);
});

test('a falling frame rate admits slightly larger extras and recovery restores the normal cutoff', async t => {
  const h = harness(),
    a = await h.spawn();
  t.after(() => a.player.dispose());
  a.parent.scaleX = a.parent.scaleY = 0.78;
  function ticks(busy) {
    const start = h.builds;
    for (let i = 0; i < 24; i++) a.player.update(1 / 30, { ...crowded, busy });
    return h.builds - start;
  }
  assert.equal(ticks(false), 24);
  assert.ok(ticks(true) < 24);
  assert.equal(ticks(false), 24);
  a.player.play('idle', { loop: false, mix: 0 });
  assert.equal(ticks(true), 24);
});

test('attachment keys and animated tint always replace stale vertex attributes', async t => {
  const h = harness();
  h.document.animations.idle.slots = {
    left: {
      attachment: [
        { time: 0.05, name: 'closed' },
        { time: 0.12, name: 'open' }
      ]
    },
    face: {
      alpha: [
        { time: 0.16, value: 1 },
        { time: 0.32, value: 0.3 }
      ]
    }
  };
  const a = await h.spawn(),
    b = await h.spawn({});
  t.after(() => {
    a.player.dispose();
    b.player.dispose();
  });
  a.parent.scaleX = a.parent.scaleY = 0.4;
  for (let i = 0; i < 24; i++) {
    a.player.update(1 / 60, crowded);
    b.player.update(1 / 60);
    assert.deepEqual(a.lease.data.uvs, b.lease.data.uvs);
    assert.deepEqual(a.lease.data.lightColors, b.lease.data.lightColors);
  }
});

test('measure 24 staggered idle actors with and without adaptive mesh reuse', {
  skip: !process.env.WING_BONES_BENCH
}, async t => {
  const source = process.env.WING_BONES_BENCH_RIG;
  const fixture = source
    ? {
        document: JSON.parse(readFileSync(source + '.bones.json', 'utf8')),
        atlasText: readFileSync(source + '.atlas', 'utf8')
      }
    : undefined;
  const frames = 120;
  async function run(view) {
    const port = harness(fixture),
      actors = [];
    try {
      for (let i = 0; i < crowded.actors; i++) {
        const actor = await port.spawn();
        actors.push(actor.player);
        actor.parent.scaleX = actor.parent.scaleY = 68 / port.document.skeleton.height;
        actor.player.update(i * 0.00612);
      }
      const tick = () => {
        for (const a of actors) a.update(1 / 60, view);
      };
      for (let i = 0; i < 30; i++) tick();
      const start = performance.now(),
        before = port.builds;
      for (let i = 0; i < frames; i++) tick();
      return { ms: Math.round((performance.now() - start) * 10) / 10, builds: port.builds - before };
    } finally {
      for (const a of actors) a.dispose();
    }
  }
  for (let i = 0; i < 3; i++) {
    const [exact, adaptive] = i % 2 ? [await run(), await run(crowded)] : [await run(crowded), await run()].reverse();
    t.diagnostic(JSON.stringify({ frames, exact, adaptive }));
    if (!source) assert.ok(adaptive.builds < exact.builds * 0.65);
  }
});

test('Wing chooses ordinary crowd loops automatically, keeping the hero, tagged boss and taps exact', async t => {
  const { document, atlasText } = expressionFixture();
  const { wingPlay } = await import('../public/runtime/wing-sdk.mjs');
  const h = harness(),
    leases = [],
    actors = [];
  const original = {
    window: globalThis.window,
    Egret: globalThis.Egret,
    __WING_STANDALONE_EGRET__: globalThis.__WING_STANDALONE_EGRET__
  };
  t.after(() => Object.assign(globalThis, original));
  let tick, stage;
  const game = {
    keys: { down: () => false, pressed: () => false, released: () => false, axis: () => ({ x: 0, y: 0 }) },
    pointer: { x: 0, y: 0, down: false },
    sfx: { play() {} },
    time: 0,
    engine: h.engine,
    screen: { width: 1280, height: 720, x: 0, y: 0 },
    browser: {
      async loadTexture() {
        const lease = { release() {} };
        leases.push(lease);
        return lease;
      }
    },
    sprite(draw, parent) {
      const container = new h.kit.DisplayObjectContainer();
      parent?.addChild(container);
      return container;
    },
    remove() {},
    onTap() {}
  };
  globalThis.window = {
    location: { search: '' },
    addEventListener() {},
    parent: { postMessage() {} },
    __WING_NATIVE__: true,
    __WING_INLINE_BOOT__: { tuning: {}, slots: {}, tables: {}, layout: {} }
  };
  globalThis.__WING_STANDALONE_EGRET__ = true;
  globalThis.Egret = {
    ...h.kit,
    async play(options) {
      tick = options.update;
      await options.setup(game);
      return game;
    }
  };
  await wingPlay({
    pauseButton: false,
    setup(g, wing) {
      stage = g;
      for (let i = 0; i < 16; i++)
        actors.push(wing.slot2d('unit-' + i, { role: i === 0 ? 'hero' : 'enemy', height: 54 }));
      wing.tag(actors[1], { role: 'boss' });
      g.onTap(actors[2], () => {});
    }
  });
  t.after(() => actors.forEach(a => stage.remove(a)));
  document._wingBonesMeta.atlasUrl = 'data:text/plain,' + encodeURIComponent(atlasText);
  const url = 'data:application/json,' + encodeURIComponent(JSON.stringify(document)) + '#sprite.bones.json';
  for (let i = 0; i < actors.length; i++) {
    await globalThis.window.__wingController.setSlot('unit-' + i, url);
    tick(0.00612);
  }
  assert.equal(leases.length, 16);
  function measure() {
    const start = leases.map(l => l.commits ?? 0);
    for (let i = 0; i < 12; i++) tick(1 / 60);
    return leases.map((l, i) => (l.commits ?? 0) - start[i]);
  }
  const commits = measure();
  assert.deepEqual(commits.slice(0, 3), [12, 12, 12]);
  assert.ok(
    commits.slice(3).every(n => n >= 5 && n <= 8),
    String(commits)
  );
  for (const a of actors.slice(7)) a.visible = false;
  tick(1 / 60);
  const sparse = measure();
  assert.ok(sparse.slice(0, 7).every(n => n === 12));
  assert.ok(sparse.slice(7).every(n => n === 0));

  // All holders share one pending request. The same URL may name new bytes
  // on the next hot replacement, even before the first response arrives.
  let docs = 0,
    atlases = 0,
    broken = false,
    hold = false;
  const waiting = Promise.withResolvers();
  const within = promise =>
    Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(Error('hot reload timed out')), 6000).unref())
    ]);
  const server = createServer((req, res) => {
    if (req.url === '/unit.bones.json') {
      docs++;
      if (hold) {
        waiting.resolve(res);
        return;
      }
      if (broken) {
        res.writeHead(404).end();
        return;
      }
      res.end(
        JSON.stringify({ ...document, _wingBonesMeta: { ...document._wingBonesMeta, atlasUrl: base + '/unit.atlas' } })
      );
    } else if (req.url === '/unit.atlas') {
      atlases++;
      res.end(atlasText);
    } else res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const load = () =>
    Promise.all(
      actors
        .slice(0, 12)
        .map((_, i) => globalThis.window.__wingController.setSlot('unit-' + i, base + '/unit.bones.json'))
    );
  await load();
  assert.deepEqual([docs, atlases, leases.length], [1, 1, 28]);
  broken = true;
  await load();
  assert.deepEqual([docs, atlases, leases.length], [2, 1, 28]);
  broken = false;
  await load();
  assert.deepEqual([docs, atlases, leases.length], [3, 2, 40]);
  hold = true;
  const old = globalThis.window.__wingController.setSlot('unit-0', base + '/unit.bones.json');
  const reply = await within(waiting.promise);
  hold = false;
  const fresh = globalThis.window.__wingController.setSlot('unit-0', base + '/unit.bones.json');
  await within(fresh);
  reply.end(JSON.stringify(document));
  await old;
  assert.deepEqual([docs, atlases, leases.length], [5, 3, 41]);
  const replace = () => globalThis.window.__wingController.setSlot('unit-0', base + '/unit.bones.json');
  await within(Promise.all([replace(), replace()]));
  assert.deepEqual([docs, atlases, leases.length], [7, 5, 42]);
});
