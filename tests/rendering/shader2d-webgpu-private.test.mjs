// SPDX-License-Identifier: Apache-2.0
// UNIT: the program cache and the templates of custom 2D shaders on WebGPU, and the plan of the copies that shaders read.
// Private imports are the built web/webgpu/webgpuShader2D.js and web/shared/sharedScreenReads2D.js. The device is the
// test's own object: it compiles nothing, and nothing here says how a browser or a graphics device behaves.
import assert from 'node:assert/strict';
import test from 'node:test';
import { customShaderWGSL2D, WebGPUShaderPrograms2D } from '../../packages/engine/dist/web/webgpu/webgpuShader2D.js';
import {
  SHARED_SCREEN_COPIES_2D,
  sharedDrawPlace2D,
  SharedScreenReads2D
} from '../../packages/engine/dist/web/shared/sharedScreenReads2D.js';
import { lintWgsl } from '../../tools/shader-variants/wgsl-lint.mjs';
import { withPorts } from '../fixtures/gpu-shared-rendering.mjs';

const FRAGMENT = 'fn s2d_fragment(x1: vec4f, y1: vec2f) -> vec4f {\n  return x1;\n}\n',
  VERTEX = 'fn s2d_vertex(x1: vec2f, y1: vec2f) -> vec2f {\n  return x1;\n}\n';
/** What an entry makes of a source, without the entry. */
function shader(id, more = {}) {
  const heard = [];
  const one = {
    id,
    name: id,
    drawing: 'direct',
    alpha: 'straight',
    appliesTint: false,
    rowVectors: 1,
    usesTime: false,
    usesLocal: false,
    usesScreen: false,
    vertex: false,
    reach: 0,
    grid: [1, 1],
    textures: [],
    heard,
    text: (_target, part = 'fragment') =>
      part === 'vertex' && !one.vertex
        ? undefined
        : { text: part === 'vertex' ? VERTEX : FRAGMENT, bridge: [], lines: [1, 2, 3, 0] },
    prepare: async () => {},
    compiled: () => heard.push('compiled'),
    report: (_host, finding) => heard.push(finding),
    ...more
  };
  return one;
}
const picture = (kind, name = kind) => ({ name, kind, wrap: 'clamp', filter: 'linear' });
const settle = () => new Promise(resolve => setImmediate(resolve));
function device() {
  const made = { pipelines: [], open: 0 };
  return {
    made,
    module: ({ code }) => ({ code, getCompilationInfo: async () => ({ messages: [] }) }),
    pipeline: async descriptor => (made.pipelines.push(descriptor), { descriptor }),
    groupLayout: descriptor => ({ descriptor }),
    pipelineLayout: descriptor => ({ descriptor }),
    push: () => made.open++,
    pop: async () => (made.open--, null)
  };
}
const DRAW = { material: { blend: 'normal' }, solid: false };
/** Programs on a device, with a clock the test moves and a device that has held what it has as long as the test says. */
async function programsOf(...shaders) {
  const clock = { now: 0 },
    watched = [],
    hold = () => watched.splice(0).forEach(([isDone, over]) => isDone() || over()),
    programs = new WebGPUShaderPrograms2D(
      {},
      true,
      () => clock.now,
      (...one) => watched.push(one)
    );
  programs.attach(device());
  for (const one of shaders) programs.admit(one, DRAW);
  await settle();
  return { programs, clock, hold };
}

test('the modules of every way to draw a shader have no word WGSL reserves, and begin with the text of the author', () => {
  let count = 0;
  for (const alpha of ['straight', 'premultiplied'])
    for (const kind of ['solid', 'sampled', 'filter'])
      for (const coded of [false, true])
        for (const flags of [
          {},
          { usesScreen: true, textures: [picture('color'), picture('data')] },
          { usesLocal: true, vertex: kind !== 'filter', reach: 8, textures: Array(4).fill(picture('data')) },
          { appliesTint: true }
        ]) {
          const one = shader('any', { alpha, drawing: kind === 'filter' ? 'offscreen' : 'direct', ...flags }),
            code = customShaderWGSL2D(one, kind, coded);
          assert.ok(code.fragment.startsWith(FRAGMENT));
          assert.equal(code.vertex.startsWith(VERTEX), one.vertex);
          for (const part of ['vertex', 'fragment']) {
            // The author's functions are called by names the template must have declared exactly once.
            assert.deepEqual(lintWgsl(code[part]), [], `${kind} ${coded} ${part}`);
            count++;
          }
          assert.equal(code.fragment.includes('@location(8)'), kind !== 'filter');
        }
  assert.equal(count, 96);
});

test('one source is compiled once, whoever has it, and each shader with it is told', async () => {
  const first = shader('same'),
    second = shader('same'),
    { programs } = await programsOf(first);
  assert.equal(programs.admit(second, DRAW), true);
  assert.deepEqual([first.heard, second.heard], [['compiled'], ['compiled']]);
  assert.equal(programs.status().programs, 1);
  programs.close();
});

test('a program that takes the place of another is compiled for every draw the other had', async () => {
  const old = shader('old'),
    next = shader('next', { replaces: 'old' }),
    { programs } = await programsOf(old),
    drawsAs = blend => ({ material: { blend }, solid: false });
  programs.admit(old, drawsAs('add-preserve'));
  await settle();
  await programs.prepare([next]);
  assert.deepEqual(
    ['normal', 'add-preserve'].map(blend => programs.admit(next, drawsAs(blend))),
    [true, true]
  );
  assert.equal(programs.status().programs, 4, 'and for no other');
  programs.close();
});

test('a lost device compiles its programs again, and prepare waits across the loss', async () => {
  const one = shader('one'),
    { programs, clock } = await programsOf(one);
  programs.drew([one], Promise.resolve());
  await settle();
  clock.now = 5000;
  programs.detach(true);
  let ready = false;
  programs.prepare([one]).then(() => (ready = true));
  assert.equal(programs.admit(one, DRAW), false);
  await settle();
  assert.equal(ready, false);
  programs.attach(device());
  await settle();
  assert.deepEqual([ready, programs.admit(one, DRAW)], [true, true]);
  assert.ok(one.heard.every(word => word === 'compiled'));
  programs.close();
});

// Start at the private lost state with no device. Only the test's adapter request runs; no native loss is simulated.
for (const timeout of [false, true])
  test(`shader preparation ends when recovery ${timeout ? 'times out' : 'runs out of attempts'}`, () =>
    withPorts(async f => {
      const host = f.sharedHost({
          device: { kind: 'acquire' },
          recovery: { mode: 'manual', timeoutMs: timeout ? 25 : 10000 }
        }),
        adapter = Promise.withResolvers(),
        one = shader('waiting');
      navigator.gpu.requestAdapter = () => (timeout ? adapter.promise : Promise.resolve(null));
      host.state = 'lost';
      // Load the lazy module first so the next call waits for a device, not the import.
      await host.prepareShaders2D([]);
      let done = false;
      const preparation = host.prepareShaders2D([one]).then(() => (done = true));
      try {
        await settle();
        assert.equal(done, false);
        assert.ok(host.getSharedStatus().resources.shaders.compiling > 0);
        if (!timeout)
          for (let i = 0; i < 2; i++) {
            await assert.rejects(host.recover(), { code: 'WEBGPU_RECOVERY_FAILED' });
            await settle();
            assert.equal(host.getSessionStatus().state, 'lost');
            assert.equal(done, false, 'a retry can still compile the shader');
          }
        await assert.rejects(host.recover(), { code: timeout ? 'WEBGPU_RECOVERY_TIMEOUT' : 'WEBGPU_RECOVERY_LIMIT' });
        await settle();
        assert.equal(host.getSessionStatus().state, 'failed');
        assert.equal(done, true, 'a terminal failure leaves no shader waiting for a device');
        await preparation;
        assert.deepEqual(one.heard, [], 'no driver compiled or refused the shader');
      } finally {
        adapter.resolve(null);
      }
    }));

test('what a device that is gone answers late takes nothing from the next one', async () => {
  const one = shader('one', { usesScreen: true }),
    programs = new WebGPUShaderPrograms2D(
      {},
      true,
      () => 0,
      () => {}
    ),
    slow = device();
  let answer;
  slow.pipeline = () => new Promise(resolve => (answer = resolve));
  programs.attach(slow);
  programs.admit(one, DRAW);
  await settle();
  programs.detach(true);
  // Gone again before it was there, and then there.
  programs.detach(true);
  programs.attach(device());
  await settle();
  const { copy } = programs;
  assert.ok(copy !== undefined && programs.admit(one, DRAW));
  answer({});
  await settle();
  assert.equal(programs.copy, copy);
  assert.equal(programs.admit(one, DRAW), true);
  programs.close();
});

test('a shader whose first frame holds the device and loses it is off; the others go on', async () => {
  const good = shader('good'),
    bad = shader('bad'),
    { programs, clock, hold } = await programsOf(good, bad);
  programs.drew([good], Promise.resolve());
  await settle();
  clock.now = 9000;
  programs.drew([good, bad], new Promise(() => {}));
  hold();
  programs.detach(true);
  programs.attach(device());
  await settle();
  assert.deepEqual([programs.admit(good, DRAW), programs.admit(bad, DRAW)], [true, false]);
  assert.equal(bad.heard.at(-1).stage, 'device');
  assert.equal(programs.status().refused, 1);
  programs.close();
});

test('of several that may have lost the device, each is tried alone until the one is found', async () => {
  const good = shader('good'),
    bad = shader('bad'),
    { programs, hold } = await programsOf(good, bad);
  programs.drew([good, bad], new Promise(() => {}));
  hold();
  programs.detach(true);
  programs.attach(device());
  await settle();
  programs.begin();
  assert.deepEqual([programs.admit(good, DRAW), programs.admit(bad, DRAW)], [true, false]);
  programs.drew([good], Promise.resolve());
  await settle();
  programs.begin();
  assert.deepEqual([programs.admit(good, DRAW), programs.admit(bad, DRAW)], [true, true]);
  programs.drew([good, bad], new Promise(() => {}));
  hold();
  programs.detach(true);
  programs.attach(device());
  await settle();
  assert.equal(programs.admit(good, DRAW), true);
  assert.equal(programs.admit(bad, DRAW), false);
  assert.equal(bad.heard.at(-1).stage, 'device');
  assert.ok(good.heard.every(word => word === 'compiled'));
  programs.close();
});

// Break caught: a device that went twice in a row turned off for good a shader that was just drawn again.
test('a shader that was just drawn again when the device went once more stays on, unless that happens twice', async () => {
  const both = [shader('one'), shader('two')],
    { programs, clock } = await programsOf(...both);
  const lose = async () => {
    programs.detach(true);
    programs.attach(device());
    await settle();
  };
  /** Draws what may be drawn in a frame, which the device then has or is done with. */
  const draw = async done => {
    programs.begin();
    const drawn = both.filter(one => programs.admit(one, DRAW));
    programs.drew(drawn, done);
    await settle();
    return drawn.length;
  };
  for (let round = 0; round < 3; round++) {
    await draw(Promise.resolve());
    await draw(Promise.resolve());
    assert.equal(await draw(Promise.resolve()), 2, 'both, after each was drawn alone');
    // Right after both were drawn, and again while the first of them is.
    await lose();
    assert.equal(await draw(new Promise(() => {})), 1);
    await lose();
    assert.equal(programs.status().refused, 0);
    clock.now += 100;
  }
  // Without a frame that was done in between it is the same one again.
  assert.equal(await draw(new Promise(() => {})), 1);
  await lose();
  assert.deepEqual([programs.status().refused, both[0].heard.at(-1).stage], [1, 'device']);
  assert.ok(both[1].heard.every(word => word === 'compiled'));
  programs.close();
});

test('a frame that failed says nothing of the device a while later', async () => {
  const one = shader('one'),
    { programs, clock, hold } = await programsOf(one);
  programs.drew([one], Promise.reject(Error('refused')));
  await settle();
  hold();
  clock.now = 60000;
  programs.detach(true);
  assert.equal(programs.status().refused, 0);
  programs.close();
});

test('a program nothing has asked for in a minute of frames is let go, and compiles again when it is', async () => {
  const kept = shader('kept'),
    idle = shader('idle'),
    { programs } = await programsOf(kept, idle);
  for (let i = 0; i < 4800; i++) {
    programs.begin();
    programs.admit(kept, DRAW);
  }
  assert.equal(programs.status().programs, 1);
  assert.equal(programs.admit(idle, DRAW), false);
  await settle();
  assert.equal(programs.admit(idle, DRAW), true);
  programs.close();
});

test('the copy a frame reads: all of it first, then what was drawn since, up to a number of times', () => {
  const reads = new SharedScreenReads2D();
  reads.need(0, { width: 100, height: 50 });
  reads.drew(0, false, () => assert.fail('nothing is copied yet'));
  assert.deepEqual(reads.read(0), { x: 0, y: 0, width: 100, height: 50 });
  reads.drew(0, true, () => ({ x: 10, y: 10, width: 10, height: 10 }));
  assert.equal(reads.read(0), undefined, 'readers in a row share a copy');
  reads.drew(0, false, () => ({ x: 30.5, y: -4, width: 4, height: 10 }));
  assert.deepEqual(reads.read(0), { x: 10, y: 0, width: 25, height: 20 });
  for (let i = 0; i < 40; i++) {
    reads.drew(0, false, () => ({ x: 0, y: 0, width: 1, height: 1 }));
    reads.read(0);
  }
  assert.equal(reads.copies, SHARED_SCREEN_COPIES_2D);
  assert.equal(reads.skipped, 42 - SHARED_SCREEN_COPIES_2D);
  // A group that begins again has nothing of the last one, however many copies there were.
  reads.need(1, { width: 20, height: 20 });
  reads.read(1);
  reads.cleared(1);
  assert.deepEqual(reads.read(1), { x: 0, y: 0, width: 20, height: 20 });
  assert.deepEqual(
    sharedDrawPlace2D(new Float32Array([5, 6, ...Array(11).fill(0), 9, 8, ...Array(11).fill(0)]), { x: 1, y: 2 }),
    { x: 4, y: 4, width: 4, height: 2 }
  );
});
