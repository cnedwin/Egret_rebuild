// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import * as W from '@egret/engine/world3d';
import { atelierRevision, castIdentity } from '../../examples/open-world/atelier/identity.mjs';
import { createActorStream } from '../../examples/open-world/atelier/stream.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';
import { prepareActorTextures, actorLod, createActorRoster } from '../../examples/open-world/atelier/roster.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));

function ports() {
  const list = [];
  return {
    list,
    worker() {
      const port = {
        stops: 0,
        postMessage(message) {
          this.message = message;
          this.deliver = this.onmessage;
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

test('a twelve-person queue starts visible and focused actors first, cancelling only superseded work', t => {
  const { list, worker } = ports();
  const roster = createActorRoster(W, { worker, maxActive: 2 });
  t.after(() => roster.dispose());
  const cast = Array.from({ length: 12 }, (_, index) => castIdentity(3759, index));
  for (const [i, recipe] of cast.entries()) {
    roster.set(i, recipe, { focus: i === 11, visible: i !== 0, distance: i });
  }
  assert.equal(roster.pending, 12);
  roster.update(0);
  assert.deepEqual(
    list.map(p => p.message.recipe),
    [cast[11], cast[1]]
  );
  roster.set(11, structuredClone(cast[11]));
  roster.view(2, { focus: true });
  roster.update(0);
  assert.equal(list.length, 2);
  roster.remove(1);
  assert.equal(list[1].stops, 1);
  list[1].deliver({ data: { failure: 'late' } });
  roster.update(0);
  assert.deepEqual(list[2].message.recipe, cast[2]);
  assert.throws(() => roster.set(11, { id: 4 }), RangeError);
  assert.throws(() => roster.view(11, { distance: -1 }), RangeError);
  roster.view(11, { quality: 'hero' });
  assert.equal(list[0].stops, 1);
  roster.update(0);
  assert.equal(list[3].message.quality, 'hero');
  roster.dispose();
  assert.ok(list.every(p => p.stops === 1));
  assert.equal(roster.pending, 0);
  assert.throws(() => roster.set(0, {}), /Closed/);
});

test('hysteresis tracks requested detail before arrival, with no extra workers at either boundary', t => {
  assert.deepEqual(
    [4, 4.8, 5, 17, 19, 20, 17, 16, 4.1, 4].reduce((lod, d) => {
      lod.push(actorLod(d, lod.at(-1)));
      return lod;
    }, []),
    ['hero', 'hero', 'play', 'play', 'play', 'far', 'far', 'play', 'play', 'hero']
  );
  const { list, worker } = ports();
  const roster = createActorRoster(W, { worker });
  t.after(() => roster.dispose());
  roster.set('lead', {}, { quality: 'auto', distance: 3 });
  for (const distance of [3, 4.8, 4, 4.9, 5, 7, 19, 16, 17, 4.1]) {
    roster.view('lead', { distance });
    roster.update(0);
  }
  assert.deepEqual(
    list.map(p => p.message.quality),
    ['hero', 'play']
  );
  assert.deepEqual(
    list.map(p => p.stops),
    [1, 0]
  );
  for (const invalid of [
    { perFrame: 0 },
    { maxActive: Infinity },
    { strictWorker: 'false' },
    { splitAssembly: 'false' }
  ])
    assert.throws(() => createActorRoster(W, invalid));
});

test('strict workers must reply with their own revision and the requested body, legacy ports stay usable', async () => {
  const { list, worker } = ports();
  const assemble = job => ({ ...job, dispose() {} });
  const stream = createActorStream({ worker, assemble, strictWorker: true, prepareBody: true });
  for (const revision of [undefined, 'older', atelierRevision]) {
    const load = stream.load({}, 'play');
    const port = list.at(-1);
    assert.equal(port.message.atelierRevision, atelierRevision);
    port.deliver({ data: { job: port.message, atelierRevision: revision } });
    await assert.rejects(load, revision === atelierRevision ? /body/ : /revision/);
    assert.equal(port.stops, 1);
  }
  stream.dispose();
  const legacy = createActorStream({ worker, assemble });
  const load = legacy.load({}, 'play');
  const port = list.at(-1);
  assert.deepEqual(Object.keys(port.message), ['recipe', 'quality']);
  port.deliver({ data: { job: port.message } });
  assert.equal(await load, true);
  legacy.dispose();
});

test('the real worker refuses a stale sender and tags its own transferred result', async t => {
  const child = new Worker(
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
  t.after(() => child.terminate());
  const request = { recipe: { id: 1 }, quality: 'play' };
  child.postMessage({ ...request, atelierRevision: 'older' });
  const [rejected] = await once(child, 'message');
  assert.match(rejected.failure, /revision/);
  child.postMessage({ ...request, atelierRevision, prepareBody: true });
  const [accepted] = await once(child, 'message');
  assert.equal(accepted.atelierRevision, atelierRevision);
  assert.equal(accepted.job.recipe.id, 1);
  assert.ok(accepted.job.body);
});

test('two simultaneous replies share a per-frame build and publication limit, with live priorities', async t => {
  const { list, worker } = ports();
  const events = [];
  const roster = createActorRoster(W, {
    worker,
    maxActive: 2,
    perFrame: 1,
    stage(key) {
      events.push('build ' + key);
    },
    commit(key) {
      events.push('attach ' + key);
    }
  });
  t.after(() => roster.dispose());
  for (const key of ['a', 'b']) roster.set(key, {});
  roster.update(0);
  const prepared = preparePortrait({}, 'play');
  for (const port of list) port.deliver({ data: { job: structuredClone(prepared), atelierRevision } });
  await settle();
  assert.deepEqual(events, []);
  roster.view('b', { focus: true });
  for (const event of ['build b', 'attach b', 'build a', 'attach a']) {
    roster.update(0);
    await settle();
    assert.deepEqual(events.splice(0), [event]);
  }
  assert.equal(roster.pending, 0);
  const a = roster.get('a'),
    b = roster.get('b');
  roster.update(0.01);
  assert.equal(a.actions.time, 0);
  assert.equal(b.actions.time, 0.01);
  roster.update(0.01);
  assert.equal(a.actions.time, 0.02);
  roster.view('a', { visible: false });
  roster.update(2);
  assert.equal(a.actions.time, 0.02);
  roster.view('a', { visible: true, focus: true });
  roster.update(0.01);
  assert.equal(a.actions.time, 0.03);
});

test('late staging, a wrong worker and a failed swap keep the live proxy and release every candidate', async t => {
  const { list, worker } = ports();
  const scene = new W.Scene3D();
  const reports = [];
  const gate = Promise.withResolvers();
  let stale, cancelled, failed;
  const roster = createActorRoster(W, {
    worker,
    stage(key, actor, check) {
      if (actor.recipe.id === 1) {
        stale = actor;
        cancelled = check;
        return gate.promise;
      }
    },
    commit(key, actor) {
      if (actor.recipe.id === 2) {
        failed = actor;
        throw Error('bad placement');
      }
      scene.addChild(actor.object);
    },
    onError(key, error) {
      reports.push(error.message);
    }
  });
  t.after(() => roster.dispose());
  roster.set('a', {}, { quality: 'far' });
  roster.update(0);
  await settle();
  roster.update(0);
  const first = roster.get('a');
  assert.equal(first.object.parent, scene);
  roster.set('a', { id: 1 });
  roster.update(0);
  await settle();
  assert.equal(cancelled(), false);
  roster.set('a', {});
  assert.equal(cancelled(), true);
  assert.ok(stale.figure.meshes.coat.geometry.isDisposed);
  gate.reject(Error('late'));
  await settle();
  assert.equal(roster.pending, 0);
  assert.equal(roster.get('a'), first);
  roster.set('a', { id: 2 });
  roster.update(0);
  await settle();
  roster.update(0);
  assert.ok(failed.figure.meshes.coat.geometry.isDisposed);
  assert.match(roster.error('a').message, /placement/);
  roster.update(0);
  roster.view('a', { quality: 'play' });
  roster.update(0);
  list[0].deliver({ data: { job: list[0].message } });
  await settle();
  roster.update(0);
  roster.set('a', { id: 2 });
  roster.update(0);
  assert.equal(list.length, 1, 'no repeated retry every frame');
  assert.equal(roster.get('a'), first);
  assert.equal(first.object.parent, scene);
  assert.deepEqual(reports, ['bad placement', 'Incompatible portrait worker revision']);
  roster.retry('a');
  roster.update(0);
  assert.equal(list.length, 2);
  roster.view('a', { quality: 'far' });
  assert.equal(list[1].stops, 1);
  roster.remove('a');
  assert.ok(first.figure.meshes.coat.geometry.isDisposed);
  assert.equal(scene.children.length, 0);
});

test('offscreen work cannot strand a transition, even during an unfinished fitting', async t => {
  const { list, worker } = ports();
  const gate = Promise.withResolvers();
  let staging, cancelled;
  const roster = createActorRoster(W, {
    worker,
    stage(key, actor, check) {
      if (key === 'hidden') {
        staging = actor;
        cancelled = check;
        return gate.promise;
      }
    }
  });
  t.after(() => roster.dispose());
  roster.set('hidden', {}, { visible: false, focus: true });
  roster.update(0);
  assert.equal(list.length, 1);
  roster.set('enter', { id: 2 });
  roster.update(0);
  assert.equal(list[0].stops, 1);
  assert.equal(list[1].message.recipe.id, 2);
  roster.remove('enter');
  roster.view('hidden', { quality: 'far' });
  roster.update(0);
  await settle();
  assert.ok(staging);
  roster.set('foreground', {}, { quality: 'far' });
  roster.update(0);
  assert.ok(cancelled());
  assert.ok(staging.figure.meshes.coat.geometry.isDisposed);
  await settle();
  roster.update(0);
  assert.equal(roster.get('foreground').quality, 'far');
  assert.equal(roster.pending, 1);
  gate.resolve();
  roster.remove('hidden');
  assert.equal(roster.pending, 0);
});

test('a play-to-hero handoff samples the live bow and speech after fitting, retaining the old rig until commit', async t => {
  const scene = new W.Scene3D();
  const prop = new W.Object3D();
  const gate = Promise.withResolvers();
  const speech = { jaw: 0.63 };
  let fitting, time;
  const roster = createActorRoster(W, {
    async stage(key, next) {
      if (next.quality !== 'hero') return;
      if (!(await next.outfit(true))) throw Error('coat');
      fitting = next;
      await gate.promise;
    },
    commit(key, next, previous) {
      if (previous) {
        assert.equal(previous.object.parent, scene);
        assert.equal(prop.parent, previous.figure.bones.handR);
        assert.ok(next.dress.get('overcoat'));
        time = previous.actions.time;
        next.actions.set(previous.actions.name);
        next.options.speech = previous.options.speech;
        next.update(time);
      }
      scene.addChild(next.object);
      next.figure.bones.handR.addChild(prop);
    }
  });
  t.after(() => roster.dispose());
  roster.set('traveller', { id: 1 }, { focus: true });
  for (let i = 0; i < 3; i++) {
    roster.update(0);
    await settle();
  }
  const play = roster.get('traveller');
  play.actions.set('bow');
  play.options.speech = speech;
  roster.view('traveller', { quality: 'hero' });
  for (let i = 0; i < 3; i++) {
    roster.update(0.15);
    await settle();
  }
  assert.ok(fitting);
  assert.equal(fitting.object.parent, undefined);
  assert.equal(roster.get('traveller'), play);
  assert.equal(play.object.parent, scene);
  gate.resolve();
  await settle();
  roster.update(0.25);
  assert.equal(roster.error('traveller'), undefined);
  assert.equal(roster.get('traveller'), fitting);
  assert.equal(fitting.actions.name, 'bow');
  assert.ok(Math.abs(time - 0.7) < 1e-9);
  assert.equal(fitting.actions.time, time);
  assert.equal(fitting.options.speech, speech);
  assert.equal(prop.parent, fitting.figure.bones.handR);
  assert.equal(scene.children.length, 1);
  assert.equal(fitting.object.parent, scene);
  assert.ok(play.figure.meshes.coat.geometry.isDisposed);
  prop.removeFromParent();
});

test('cancellation between delivery and the build grant, and a refused fitting, cannot replace a live actor', async t => {
  const { list, worker } = ports();
  let refused;
  const roster = createActorRoster(W, {
    worker,
    stage(key, actor) {
      if (actor.recipe.id === 2) {
        refused = actor;
        return false;
      }
    }
  });
  t.after(() => roster.dispose());
  roster.set('a', {}, { quality: 'far' });
  roster.update(0);
  await settle();
  roster.update(0);
  const first = roster.get('a');
  roster.view('a', { quality: 'play' });
  roster.update(0);
  // A data-only response reaches the build gate. It must never reach the renderer.
  list[0].deliver({ data: { job: list[0].message, atelierRevision } });
  await settle();
  roster.view('a', { quality: 'far' });
  await settle();
  assert.equal(roster.pending, 0);
  assert.equal(roster.error('a'), undefined);
  assert.equal(roster.get('a'), first);
  roster.set('a', { id: 2 });
  roster.update(0);
  await settle();
  assert.match(roster.error('a').message, /staging/);
  assert.ok(refused.figure.meshes.coat.geometry.isDisposed);
  assert.equal(roster.get('a'), first);
  assert.equal(first.figure.meshes.coat.geometry.isDisposed, false);
  first.figure.meshes.coat.geometry.onDispose(() => {
    throw Error('listener');
  });
  roster.dispose();
  assert.ok(roster.lastReleaseError);
  assert.equal(roster.get('a'), undefined);
});

// Inspect only instances constructed by this example with the test's SDK.
function splitKit() {
  const owned = new Set();
  class Mesh3D extends W.Mesh3D {
    constructor(...args) {
      super(...args);
      owned.add(this.geometry);
      owned.add(this.material);
    }
  }
  class Texture3D extends W.Texture3D {
    constructor(...args) {
      super(...args);
      owned.add(this);
    }
  }
  return { kit: { ...W, Mesh3D, Texture3D }, owned };
}

let fitted;
function deliverFit(port, changes = {}) {
  fitted ??= preparePortrait({}, 'play', { prepareBody: true, prepareOutfit: true });
  port.deliver({ data: { job: { ...fitted, ...changes }, atelierRevision } });
}

test('split assembly shares one grant across all parts, fitting and publication, reprioritizing between parts', async t => {
  const { list, worker } = ports();
  const { kit, owned } = splitKit();
  const events = [];
  let tick = 0;
  const roster = createActorRoster(kit, {
    worker,
    maxActive: 2,
    perFrame: 1,
    splitAssembly: true,
    prepareBody: true,
    prepareOutfit: true,
    async stage(key, next) {
      events.push([tick, key, 'stage']);
      assert.ok(await next.outfit(true));
    },
    commit(key, next) {
      assert.ok(next.dress.get('atelierRobe').visible);
      events.push([tick, key, 'commit']);
    }
  });
  t.after(() => roster.dispose());
  roster.set('a', {});
  roster.set('b', {});
  roster.update(0);
  for (const port of list) deliverFit(port);
  await settle();
  assert.equal(owned.size, 0);
  for (tick = 1; tick <= 14; tick++) {
    if (tick === 2) roster.view('b', { focus: true });
    const before = owned.size;
    roster.update(0);
    await settle();
    assert.equal(roster.error('a') ?? roster.error('b'), undefined);
    // First a's body, then all of b, then the remainder of a. These
    // grants actually construct the rig, face, hair and trim respectively.
    if ([1, 2, 3, 4, 5, 9, 10, 11].includes(tick)) assert.ok(owned.size > before, 'construction grant ' + tick);
    assert.equal(!!roster.get('b'), tick >= 8);
    assert.equal(!!roster.get('a'), tick >= 14);
  }
  assert.deepEqual(events, [
    [7, 'b', 'stage'],
    [8, 'b', 'commit'],
    [13, 'a', 'stage'],
    [14, 'a', 'commit']
  ]);
  assert.equal(roster.pending, 0);
  roster.dispose();
  assert.ok([...owned].every(r => r.isDisposed));
});

test('every suspended build can be retired without another update or a leaked mesh', async t => {
  for (let stop = 1; stop <= 5; stop++) {
    const { list, worker } = ports();
    const { kit, owned } = splitKit();
    let stages = 0;
    const roster = createActorRoster(kit, {
      worker,
      splitAssembly: true,
      prepareBody: true,
      prepareOutfit: true,
      stage() {
        stages++;
      }
    });
    t.after(() => roster.dispose());
    roster.set(0, {});
    roster.update(0);
    deliverFit(list[0]);
    await settle();
    for (let i = 0; i < stop; i++) {
      roster.update(0);
      await settle();
    }
    assert.ok(owned.size && [...owned].every(r => !r.isDisposed));
    if (stop === 2)
      [...owned][0].onDispose(() => {
        throw Error('failed cleanup observer');
      });
    // Also cover a grant consumed by update but cancelled before the
    // continuation gets a turn to run.
    if (stop === 3) roster.update(0);
    const count = owned.size;
    roster.remove(0);
    await settle();
    assert.equal(owned.size, count);
    assert.ok(
      [...owned].every(r => r.isDisposed),
      'cancel after grant ' + stop
    );
    assert.equal(stages, 0);
    assert.equal(roster.pending, 0);
    assert.equal(!!roster.lastReleaseError, stop === 2);
  }
});

test('a cancellation inside the final plain-coat transaction reports late cleanup failures', async t => {
  const { list, worker } = ports();
  const { kit, owned } = splitKit();
  const roster = createActorRoster(kit, { worker, splitAssembly: true, prepareBody: true, prepareOutfit: true });
  t.after(() => roster.dispose());
  roster.set(0, {});
  roster.update(0);
  deliverFit(list[0]);
  await settle();
  for (let i = 0; i < 4; i++) {
    roster.update(0);
    await settle();
  }
  [...owned][0].onDispose(() => {
    throw Error('late cleanup observer');
  });
  // Grant five starts the plain-coat transaction before removal.
  roster.update(0);
  queueMicrotask(() => roster.remove(0));
  await settle();
  assert.ok([...owned].every(r => r.isDisposed));
  assert.ok(roster.lastReleaseError);
  assert.equal(roster.pending, 0);
  assert.equal(roster.get(0), undefined);
});

test('a late split failure keeps the live actor and a retry resumes after visible preemption', async t => {
  const { list, worker } = ports();
  const { kit, owned } = splitKit();
  const reports = [];
  const roster = createActorRoster(kit, {
    worker,
    splitAssembly: true,
    prepareBody: true,
    prepareOutfit: true,
    onError(key, error) {
      reports.push([key, error]);
    }
  });
  t.after(() => roster.dispose());
  async function grants(count) {
    for (let i = 0; i < count; i++) {
      roster.update(0);
      await settle();
    }
  }
  roster.set('lead', {}, { quality: 'far' });
  await grants(2);
  const live = roster.get('lead');
  assert.ok(live);
  owned.clear();
  roster.view('lead', { quality: 'play' });
  roster.update(0);
  deliverFit(list[0], { locks: null });
  await settle();
  await grants(3);
  assert.ok(roster.error('lead') instanceof TypeError);
  assert.equal(roster.get('lead'), live);
  assert.ok(owned.size && [...owned].every(r => r.isDisposed));
  await grants(1);
  assert.deepEqual(reports, [['lead', roster.error('lead')]]);
  roster.retry('lead');
  roster.update(0);
  deliverFit(list[1]);
  await settle();
  await grants(2);
  roster.view('lead', { visible: false });
  roster.set('near', {}, { quality: 'far' });
  await grants(2);
  assert.equal(roster.get('near').quality, 'far');
  assert.equal(roster.get('lead'), live);
  assert.equal(live.figure.meshes.coat.geometry.isDisposed, false);
  roster.view('lead', { visible: true });
  await grants(1);
  assert.equal(list.length, 3);
  deliverFit(list[2]);
  await settle();
  await grants(6);
  assert.equal(roster.get('lead').quality, 'play');
  assert.ok(live.figure.meshes.coat.geometry.isDisposed);
  assert.equal(reports.length, 1);
  assert.equal(roster.pending, 0);
});

test('texture staging draws bounded batches to an isolated target and only releases the helper resources', async () => {
  for (const mode of ['complete', 'cancel', 'refuse', 'throw']) {
    const textures = Array.from({ length: 6 }, () => new W.Texture3D({ width: 1, height: 1, data: new Uint8Array(4) }));
    const actor = {
      head: { images: [...textures.slice(0, 5), textures[0]] },
      dress: { get: () => ({ material: { map: textures[5] } }) }
    };
    let grants = 0,
      target,
      material,
      geometry;
    const seen = [];
    const renderer = {
      async preparePipelines(scene, camera, t) {
        target = t;
        return false;
      },
      render(scene, eye, t) {
        assert.equal(t, target);
        const plane = scene.children.find(o => o.kind === 'mesh');
        material = plane.material;
        geometry = plane.geometry;
        seen.push(material.map);
        if (mode === 'throw') throw Error('upload failure');
      }
    };
    const run = prepareActorTextures(
      W,
      renderer,
      actor,
      () => mode === 'cancel' && grants === 2,
      async () => ++grants !== 2 || mode !== 'refuse',
      2
    );
    if (mode === 'throw') await assert.rejects(run, /upload failure/);
    else assert.equal(await run, mode === 'complete');
    assert.equal(seen.length, mode === 'throw' ? 1 : mode === 'complete' ? 6 : 2);
    assert.ok(seen.every((map, i) => map === textures[i]));
    assert.ok(target.isDisposed && geometry.isDisposed && material.isDisposed);
    for (const map of textures) {
      assert.equal(map.isDisposed, false);
      map.dispose();
    }
  }
});
