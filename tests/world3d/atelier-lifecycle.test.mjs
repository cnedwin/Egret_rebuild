// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { createActorStream } from '../../examples/open-world/atelier/stream.mjs';
import { preparePortrait, buffers } from '../../examples/open-world/atelier/prepare.mjs';
import { createActorLoader, assembleActor } from '../../examples/open-world/atelier/actor.mjs';
import { makeIdentity, shapeFace } from '../../examples/open-world/atelier/identity.mjs';
import { design } from '../../examples/open-world/atelier/sculpt.mjs';
import { prepareAtelierBody } from '../../examples/open-world/kit/figure.mjs';

function gate() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}
function piece(recipe) {
  return {
    recipe,
    releases: 0,
    dispose() {
      this.releases++;
    }
  };
}
test('only the current load can replace the visible actor, including late assembly and a late failure', async () => {
  const started = gate(),
    deferred = gate(),
    began = gate(),
    slow = gate();
  const input = { id: 1, face: { jaw: 0.34 } };
  const stream = createActorStream({
    preview: piece,
    produce(recipe, quality) {
      if (recipe.id === 2) {
        began.resolve();
        return slow.promise;
      }
      return { recipe, quality };
    },
    assemble({ recipe }) {
      if (recipe.id === 1) {
        started.resolve();
        return deferred.promise;
      }
      if (recipe.id === 3) throw new Error('assembly failed');
      return piece(recipe);
    }
  });
  const first = stream.load(input);
  const preview = stream.current;
  input.face.jaw = -1;
  assert.equal(preview.recipe.face.jaw, 0.34);
  await started.promise;
  assert.equal(stream.pending, true);
  await assert.rejects(stream.load({ id: 10 }), RangeError);
  await assert.rejects(stream.load({}, 'other'), RangeError);
  assert.equal(stream.pending, true);
  const second = stream.load({ id: 2 });
  await began.promise;
  const stale = piece(preview.recipe);
  deferred.resolve(stale);
  assert.equal(await first, false);
  assert.equal(stale.releases, 1);
  assert.equal(stream.pending, true);
  assert.equal(stream.current, preview);
  assert.equal(await stream.load({ id: 0 }, 'play'), true);
  const live = stream.current;
  assert.equal(preview.releases, 1);
  slow.reject(new Error('late failure'));
  assert.equal(await second, false);
  await assert.rejects(stream.load({ id: 3 }), /assembly failed/);
  assert.equal(stream.current, live);
  assert.equal(live.releases, 0);
  assert.equal(stream.pending, false);
  stream.dispose();
  stream.dispose();
  assert.equal(live.releases, 1);
  assert.equal(stream.current, undefined);
  await assert.rejects(stream.load({}), /Closed/);
});

test('closing the stream releases a late assembled actor and never publishes it', async () => {
  const pending = gate(),
    entered = gate(),
    next = piece(makeIdentity({}));
  const stream = createActorStream({
    produce: (recipe, quality) => ({ recipe, quality }),
    assemble() {
      entered.resolve();
      return pending.promise;
    }
  });
  const done = stream.load({});
  await entered.promise;
  stream.dispose();
  pending.resolve(next);
  assert.equal(await done, false);
  assert.equal(next.releases, 1);
  assert.equal(stream.pending, false);
  assert.equal(stream.current, undefined);
});

// A manually clocked worker port keeps cancellation, posted data and error delivery observable.
function ports() {
  const list = [];
  return {
    list,
    worker() {
      const port = {
        stops: 0,
        postMessage(data) {
          this.message = data;
          this.saved = this.onmessage;
        },
        terminate() {
          this.stops++;
        }
      };
      list.push(port);
      return port;
    }
  };
}
test('worker cancellation terminates one job and detaches stale delivery without interrupting a successor', async () => {
  const { worker, list } = ports();
  let assembled = 0;
  const stream = createActorStream({
    preview: piece,
    worker,
    assemble: job => {
      assembled++;
      return piece(job.recipe);
    }
  });
  const old = stream.load({ id: 0 }, 'hero');
  const current = stream.load({ id: 1 }, 'play');
  assert.equal(await old, false);
  assert.equal(list[0].stops, 1);
  for (const key of ['onmessage', 'onerror', 'onmessageerror']) assert.equal(list[0][key], null);
  list[0].saved({ data: { job: list[0].message } });
  assert.equal(assembled, 0);
  list[1].onmessage({ data: { job: list[1].message } });
  assert.equal(await current, true);
  assert.equal(assembled, 1);
  assert.equal(list[1].stops, 1);
  assert.equal(stream.current.recipe.id, 1);
  const live = stream.current;
  for (const fail of [
    port => port.onmessage({ data: { failure: 'build failed' } }),
    port => port.onerror({ message: 'load failed' }),
    port => port.onmessageerror()
  ]) {
    const result = stream.load({ id: 2 });
    const port = list.at(-1);
    fail(port);
    await assert.rejects(result, /failed/);
    assert.equal(port.stops, 1);
    assert.equal(stream.current, live);
    assert.equal(stream.pending, false);
  }
  const far = stream.load({ id: 2 }, 'far');
  assert.equal(await far, true);
  assert.equal(live.releases, 1);
  assert.equal(list.length, 5);
  const close = stream.load({ id: 3 });
  stream.dispose();
  assert.equal(await close, false);
  assert.ok(list.every(p => p.stops === 1));
  assert.equal(stream.current, undefined);
});

function resources(actor) {
  const used = new Set(Object.values(actor.head.images));
  actor.object.traverse(node => {
    if (!node.geometry) return;
    used.add(node.geometry);
    used.add(node.material);
    if (node.material.map) used.add(node.material.map);
  });
  return [...used];
}

const input = { id: 0, face: { eyes: 0.75, width: -0.45 }, shape: { height: 1.69, shoulders: 0.91 } };
// The default port speaks the original full seven-control wire format for these inputs.
function originalRecipe(recipe) {
  const { width, jaw, nose, spacing, mouth, cheek, eyes } = recipe.face;
  return { ...recipe, face: { width, jaw, nose, spacing, mouth, cheek, eyes } };
}
let transferred;
function prepared() {
  if (!transferred) {
    const job = preparePortrait(input, 'play');
    const transfer = buffers(job);
    assert.equal(new Set(transfer).size, transfer.length);
    assert.ok(transfer.length > 0 && transfer.every(a => a.byteLength > 0));
    transferred = structuredClone(job, { transfer });
    assert.ok(transfer.every(a => a.byteLength === 0));
  }
  return transferred;
}

test('prepared mesh transfer, silhouette upgrade, animation, clothing, expressions and disposal share one live rig', async t => {
  const { worker, list } = ports();
  const loader = createActorLoader(W, { worker, prepareBody: true });
  t.after(() => loader.dispose());
  const loaded = loader.load(input, 'play');
  assert.equal(list[0].message.prepareBody, true);
  const far = loader.current;
  assert.equal(far.quality, 'far');
  assert.equal(far.figure.skeleton.bones.length, 64);
  far.update(1 / 60);
  const scene = new W.Scene3D();
  scene.addChild(far.object);
  const job = prepared();
  assert.deepEqual(originalRecipe(job.recipe), list[0].message.recipe);
  assert.deepEqual(job.recipe, makeIdentity(list[0].message.recipe));
  list[0].onmessage({ data: { job } });
  assert.equal(await loaded, true);
  assert.equal(far.object.parent, undefined);
  assert.ok(far.figure.meshes.coat.geometry.isDisposed);
  const actor = loader.current;
  scene.addChild(actor.object);
  const { recipe, figure, head, dress, actions } = actor;
  assert.equal(actor.quality, 'play');
  assert.equal(figure.skeleton.bones.length, 160);
  assert.deepEqual(recipe, makeIdentity(input));
  assert.ok(Object.isFrozen(recipe.face));
  const rig = figure.skeleton,
    plain = dress.get('plain');
  assert.equal(plain, figure.meshes.coat);
  actions.set('spear');
  actor.options.expression = { smile: 0.63, jaw: 0.25 };
  actor.options.speech = { jaw: 0.47 };
  actor.update(0.41);
  const pose = head.poses.find(({ keys }) => keys.includes('jaw') && keys.includes('smile'));
  const weights = pose.mesh.morphWeights.slice();
  assert.ok(Math.abs(weights[pose.keys.indexOf('jaw')] - 0.47) < 1e-6);
  assert.ok(Math.abs(weights[pose.keys.indexOf('smile')] - 0.63) < 1e-6);
  const h = figure.bones.handR.getWorldPosition();
  const face = pose.mesh.geometry.getAttribute('position').data.slice();
  actor.ornaments(false);
  assert.equal(await actor.outfit(true), true);
  const outer = dress.get('overcoat');
  assert.equal(plain.visible, false);
  assert.equal(outer.skeleton, rig);
  assert.equal(actions.prop.parent, figure.bones.handR);
  assert.deepEqual(figure.bones.handR.getWorldPosition(), h);
  assert.deepEqual(pose.mesh.morphWeights, weights);
  assert.deepEqual(pose.mesh.geometry.getAttribute('position').data, face);
  assert.equal(await actor.outfit(false), true);
  actor.ornaments(true);
  assert.equal(plain.visible, true);
  assert.ok(outer.geometry.isDisposed && outer.material.isDisposed && outer.material.map.isDisposed);
  assert.equal(actor.recipe, recipe);
  assert.equal(figure.skeleton, rig);
  assert.equal(actor.head, head);
  actor.update(0.04);
  assert.ok(actions.handGap < 1e-4);
  assert.equal(await actor.outfit(true), true);
  const all = resources(actor);
  assert.ok(all.length > 30);
  assert.ok(all.every(x => !x.isDisposed));
  assert.equal(await loader.load({ id: 2 }, 'far'), true);
  assert.equal(actor.object.parent, undefined);
  assert.ok(all.every(x => x.isDisposed));
  assert.equal(loader.current.recipe.id, 2);
  assert.equal(list.length, 1);
  actor.dispose();
});

test('the assembled eye uses the same shaped iris as its generator', async t => {
  const actor = await assembleActor(W, prepared());
  t.after(() => actor.dispose());
  const expected = shapeFace(design(input.id), input.face).iris / 36;
  const eyes = [];
  actor.object.traverse(node => {
    if (node.material?.kind === 'eye') eyes.push(node.material);
  });
  assert.ok(eyes.length > 0);
  for (const material of eyes) assert.ok(Math.abs(material.get('irisRadius') - expected) < 1e-6, 'iris recipe drift');
});

test('throwing equipment listeners cannot skip disposal of the current actor or outer coat', async () => {
  const actor = await assembleActor(W, prepared());
  const scene = new W.Scene3D();
  scene.addChild(actor.object);
  actor.actions.set('work');
  await actor.outfit(true);
  const retained = resources(actor);
  actor.actions.prop.children[0].geometry.onDispose(() => {
    throw new Error('tool');
  });
  actor.dress.get('overcoat').material.onDispose(() => {
    throw new Error('coat');
  });
  assert.throws(() => actor.dispose(), AggregateError);
  assert.ok(
    retained.every(item => item.isDisposed),
    'live resources after disposal'
  );
  assert.ok(!actor.object.parent);
  actor.dispose();
});

// Use the actual worker entry on a Node thread. Only the message port is adapted.
test('real thread exits on cancellation and returns the same geometry, expression data and maps as inline preparation', async t => {
  const children = [];
  function worker() {
    const node = new Worker(
      `import {workerData,parentPort} from 'node:worker_threads';
      globalThis.self={postMessage:(data,transfer)=>parentPort.postMessage(data,transfer)};
      await import(workerData);
      parentPort.on('message',data=>self.onmessage({data}));`,
      {
        eval: true,
        execArgv: ['--input-type=module'],
        workerData: new URL('../../examples/open-world/atelier/worker.mjs', import.meta.url).href
      }
    );
    const port = {
      postMessage: data => node.postMessage(data),
      terminate: () => {
        port.stopped = node.terminate();
      }
    };
    node.on('message', data => port.onmessage?.({ data }));
    node.on('error', error => port.onerror?.(error));
    node.on('messageerror', error => port.onmessageerror?.(error));
    children.push(port);
    return port;
  }
  const stream = createActorStream({
    worker,
    prepareBody: true,
    powerOfTwo: true,
    assemble: job => {
      const local = preparePortrait(input, 'play', { powerOfTwo: true });
      assert.equal(job.powerOfTwo, true);
      assert.deepEqual(job.recipe, local.recipe);
      assert.equal(job.quality, local.quality);
      assert.deepEqual(job.body, prepareAtelierBody(local.recipe.shape));
      assert.deepEqual(job.face, local.face);
      assert.deepEqual(job.images, local.images);
      assert.deepEqual(job.collar, local.collar);
      assert.deepEqual(job.locks, local.locks);
      assert.deepEqual(job.ornaments, local.ornaments);
      return piece(job.recipe);
    }
  });
  t.after(async () => {
    stream.dispose();
    for (const port of children) {
      if (!port.stopped) port.terminate();
      await port.stopped;
    }
  });
  const old = stream.load({ id: 3 });
  const live = stream.load(input, 'play');
  assert.equal(await old, false);
  assert.equal(await live, true);
  assert.equal(children.length, 2);
  for (const port of children) {
    assert.ok(port.stopped);
    await port.stopped;
  }
});

test('the body transfer matches the inline rig through a bow and a costume change', async t => {
  const job = prepared();
  assert.equal(job.body, undefined);
  const body = prepareAtelierBody(job.recipe.shape);
  const transfer = buffers(body);
  assert.equal(new Set(transfer).size, transfer.length);
  assert.ok(transfer.length > 0 && transfer.every(a => a.byteLength > 0));
  const copy = structuredClone(body, { transfer });
  assert.ok(transfer.every(a => a.byteLength === 0));
  await assert.rejects(assembleActor(W, { ...job, body }), /prepared figure/);
  const plain = await assembleActor(W, job);
  t.after(() => plain.dispose());
  const ready = await assembleActor(W, { ...job, body: copy });
  t.after(() => ready.dispose());
  for (const actor of [plain, ready]) {
    await actor.outfit(true);
    actor.ornaments(true);
    actor.actions.set('bow');
    for (let i = 0; i < 28; i++) actor.update(1 / 40);
  }
  function identical(mesh, ref) {
    assert.notEqual(mesh.geometry, ref.geometry);
    for (const attr of ['position', 'normal', 'uv', 'tangent', 'joints', 'weights']) {
      assert.deepEqual(mesh.geometry.getAttribute(attr).data, ref.geometry.getAttribute(attr).data, attr);
    }
    assert.deepEqual(mesh.geometry.index.data, ref.geometry.index.data);
  }
  assert.deepEqual(Object.keys(ready.figure.meshes), Object.keys(plain.figure.meshes));
  for (const [key, mesh] of Object.entries(plain.figure.meshes)) identical(ready.figure.meshes[key], mesh);
  identical(ready.dress.get('overcoat'), plain.dress.get('overcoat'));
  assert.deepEqual(Object.keys(ready.figure.bones), Object.keys(plain.figure.bones));
  for (const [key, bone] of Object.entries(plain.figure.bones)) {
    assert.deepEqual(ready.figure.bones[key].getWorldPosition(), bone.getWorldPosition());
  }
  const owned = resources(ready);
  ready.dispose();
  assert.ok(owned.every(x => x.isDisposed));
  assert.ok(resources(plain).every(x => !x.isDisposed));
});

test('bad body data cannot retire a live actor and worker bodies require explicit opt-in', async t => {
  const { worker, list } = ports();
  const loader = createActorLoader(W, { worker });
  t.after(() => loader.dispose());
  const job = prepared();
  const done = loader.load(input, 'play');
  assert.deepEqual(list[0].message, { recipe: originalRecipe(job.recipe), quality: 'play' });
  list[0].onmessage({ data: { job } });
  assert.equal(await done, true);
  const live = loader.current;
  const valid = prepareAtelierBody(job.recipe.shape);
  for (const spoil of [
    b => b.version++,
    b => (b.shape = { ...b.shape, waist: 0 }),
    b => delete b.parts.skin,
    b => (b.parts.boots.normals = new Float32Array(0)),
    b => (b.parts.coat.joints[0] = 160),
    b => b.parts.skin.weights.fill(0, 0, 4),
    b => b.parts.trousers.weights.set([-0.125, 0.625, 0.5, 0]),
    b => (b.parts.boots.weights[0] = NaN),
    b => (b.parts.boots.normals[0] = Infinity),
    b => b.parts.coat.uvs.fill(0),
    b => {
      const uv = b.parts.coat.uvs;
      for (let i = 0; i < uv.length; i += 2) uv[i] = 0;
    },
    b => (b.parts.coat.indices[2] = b.parts.coat.positions.length / 3 - 1),
    b => (b.parts.trousers.indices[0] = 0xffffffff)
  ]) {
    const body = structuredClone(valid);
    spoil(body);
    const result = loader.load(input, 'play');
    const port = list.at(-1);
    port.onmessage({ data: { job: { ...job, body } } });
    await assert.rejects(result, /prepared figure/);
    assert.equal(port.stops, 1);
    assert.equal(loader.current, live);
    assert.equal(loader.pending, false);
  }
});

test('a throwing worker shutdown cannot strand a cancelled request or keep the preview alive', async () => {
  const { worker, list } = ports();
  const stream = createActorStream({ worker, preview: piece, assemble: piece });
  const pending = stream.load(input);
  const preview = stream.current;
  const error = new Error('worker shutdown failed');
  list[0].terminate = () => {
    throw error;
  };
  stream.dispose();
  assert.equal(await pending, false);
  assert.equal(stream.lastReleaseError, error);
  assert.equal(stream.current, undefined);
  assert.equal(preview.releases, 1);
});

test('invalid preparation flags fail before dispatch or sampling', () => {
  for (const key of ['powerOfTwo', 'prepareBody']) {
    assert.throws(() => createActorLoader(W, { [key]: 'false' }), TypeError);
    assert.throws(() => preparePortrait(input, 'play', { [key]: 1 }), TypeError);
  }
});

const settleAssembly = () => new Promise(resolve => setImmediate(resolve));

test('manual assembly grants are opt-in, never banked and cannot leak to a successor', async t => {
  const produce = (recipe, quality) => ({ recipe, quality });
  const standard = createActorStream({
    produce,
    assemble(job) {
      assert.equal(arguments.length, 1);
      return piece(job.recipe);
    }
  });
  t.after(() => standard.dispose());
  assert.ok(await standard.load({}));
  assert.equal(standard.advance(), false);
  assert.throws(() => createActorLoader(W, { splitAssembly: 1 }), TypeError);
  let calls = 0,
    held;
  const stream = createActorStream({
    produce,
    splitAssembly: true,
    async assemble(job, schedule) {
      calls++;
      held = schedule;
      if (job.recipe.id === 2) throw Error('assembly fault');
      if (!(await schedule.grant()) || schedule.cancelled()) return;
      return piece(job.recipe);
    }
  });
  t.after(() => stream.dispose());
  const skipped = stream.load({});
  assert.equal(stream.advance(), false);
  await settleAssembly();
  assert.equal(stream.advance(), true);
  assert.equal(stream.advance(), false);
  const second = stream.load({ id: 1 });
  assert.equal(await skipped, false);
  assert.equal(calls, 0);
  await settleAssembly();
  assert.equal(stream.advance(), true);
  await settleAssembly();
  assert.equal(calls, 1);
  const old = held;
  const third = stream.load({ id: 3 });
  assert.equal(await second, false);
  assert.ok(old.cancelled());
  await settleAssembly();
  assert.equal(await old.grant(), false);
  assert.equal(stream.advance(), true);
  await settleAssembly();
  assert.equal(stream.advance(), true);
  assert.ok(await third);
  assert.equal(stream.current.recipe.id, 3);
  assert.equal(stream.advance(), false);
  const failed = stream.load({ id: 2 });
  await settleAssembly();
  assert.equal(stream.advance(), true);
  await assert.rejects(failed, /assembly fault/);
  assert.equal(stream.current.recipe.id, 3);
  assert.equal(stream.pending, false);
  const waiting = stream.load({});
  await settleAssembly();
  stream.dispose();
  assert.equal(await waiting, false);
  assert.equal(stream.advance(), false);
});

test('single actor loader and custom assembly each take five grants and release a half-built portrait on cancellation', async t => {
  const job = { ...prepared(), body: prepareAtelierBody(prepared().recipe.shape) };
  for (const custom of [false, true]) {
    const images = [];
    class Texture3D extends W.Texture3D {
      constructor(...args) {
        super(...args);
        images.push(this);
      }
    }
    const kit = { ...W, Texture3D };
    const { worker, list } = ports();
    const options = { worker, prepareBody: true, splitAssembly: true };
    const stream = custom
      ? createActorStream({ ...options, assemble: (job, schedule) => assembleActor(kit, job, { schedule }) })
      : createActorLoader(kit, options);
    t.after(() => stream.dispose());
    const load = () => {
      const pending = stream.load(input, 'play');
      assert.equal(stream.advance(), false);
      list.at(-1).onmessage({ data: { job } });
      return pending;
    };
    const initial = load();
    const previous = stream.current;
    if (!custom) assert.equal(previous.quality, 'far');
    await settleAssembly();
    for (let step = 1; step <= 5; step++) {
      assert.equal(stream.current, previous);
      assert.ok(stream.pending);
      assert.equal(stream.advance(), true);
      assert.equal(stream.advance(), false);
      await settleAssembly();
      assert.equal(!!images.length, step >= 2);
    }
    assert.ok(await initial);
    const live = stream.current;
    assert.equal(live.quality, 'play');
    assert.equal(stream.advance(), false);
    const count = images.length;
    const next = load();
    await settleAssembly();
    for (let step = 0; step < 2; step++) {
      assert.ok(stream.advance());
      await settleAssembly();
    }
    assert.equal(stream.current, live);
    assert.equal(images.length, 2 * count);
    const firstPartial = images[count];
    firstPartial.onDispose(() => {
      throw Error('discard observer');
    });
    stream.dispose();
    assert.equal(await next, false);
    assert.ok(images.every(x => x.isDisposed));
    assert.match(stream.lastReleaseError.message, /discard observer/);
    assert.equal(stream.advance(), false);
  }
});
