// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentOrchestrator } from '../server/agent-orchestrator.mjs';
import {
  awaitSlotModel,
  modelDeliveryPending,
  modelSubmissionPending,
  reserveModelSubmission
} from '../server/model-delivery.mjs';
import { compileParametricModel } from '../server/parametric-model.mjs';

const bytes = compileParametricModel({ parts: [{ shape: 'sphere' }] }).glb;

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-delivery-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const dir = path.join(root, 'registered-name');
  const projectId = 'island';
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const read = () => JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8'));
  const save = doc => fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify(doc));
  const original = {
    kind: 'model3d',
    id: 'hero',
    taskId: 'task-1',
    taskProvider: 'tripo',
    file: 'assets/old.glb',
    glbUrl: '/games-live/island/assets/old.glb',
    prompt: 'old prompt',
    lastProvider: 'previous',
    rigBody: 'old rig',
    clips: ['idle'],
    modelStats: { parts: 3 },
    previewUrl: 'previous.svg'
  };
  save({ tag: 'custom', slots: [original, { id: 'sky', type: 'sprite2d', description: 'unchanged' }] });
  fs.writeFileSync(path.join(dir, 'assets', 'old.glb'), 'untouched');
  const current = { dir, id: projectId, storageSource: 'external' };
  const events = [];
  const stages = [];
  const byok = {
    modelFillingProvider: () => 'tripo',
    generateSlotAsset: async () => assert.fail('unexpected new paid submission'),
    awaitModelTask: async ({ projectDir, slotId, provider, taskId, rig }) => {
      assert.equal(slotId, 'hero');
      assert.equal(provider, 'tripo');
      assert.equal(taskId, 'task-1');
      stages.push(projectDir);
      fs.mkdirSync(path.join(projectDir, 'assets'), { recursive: true });
      fs.writeFileSync(path.join(projectDir, 'assets', 'result.glb'), bytes);
      return {
        glbUrl: '/games-live/' + path.basename(projectDir) + '/assets/result.glb',
        ...(rig ? { rig: 'biped', clips: ['walk'] } : {})
      };
    }
  };
  const opts = {
    byok,
    dir,
    projectId,
    slotId: 'hero',
    taskId: 'task-1',
    provider: 'tripo',
    providerLabel: 'Tripo 3D',
    prompt: 'new prompt',
    resolveProject: () => current,
    onSlot: slot => {
      assert.deepEqual(read().slots[0], slot);
      events.push(slot);
    }
  };
  const orchestrator = new AgentOrchestrator({ gamesRoot: root, byok, resolveProjectDir: () => current.dir });
  return { dir, read, save, byok, opts, current, events, stages, original, orchestrator };
}

test('manual delivery follows once, installs the staged GLB for the project ID and only updates its slot', async t => {
  const { dir, read, save, opts, events, stages } = setup(t);
  const pending = awaitSlotModel(opts);
  assert.equal(modelDeliveryPending(dir, 'hero'), true);
  assert.equal(modelSubmissionPending(dir, 'hero'), false, 'retrying a saved ID takes no submission lock');
  assert.equal((await awaitSlotModel(opts)).status, 'busy');
  const doc = read();
  doc.slots[1].description = 'other work';
  doc.extra = { value: 42 };
  save(doc);
  const result = await pending;
  assert.equal(result.status, 'ready');
  const slot = read().slots[0];
  assert.deepEqual({ ...read(), slots: [doc.slots[0], read().slots[1]] }, doc);
  assert.deepEqual(events, [slot]);
  assert.equal(slot.lastProvider, 'Tripo 3D');
  assert.equal(slot.prompt, 'new prompt');
  assert.deepEqual(slot.clips, ['walk']);
  assert.equal(slot.rigBody, 'biped');
  assert.match(slot.glbUrl, /^\/games-live\/island\/assets\/hero-\d+\.glb$/);
  assert.equal(slot.file, 'assets/' + path.basename(slot.glbUrl));
  assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', path.basename(slot.glbUrl))), bytes);
  assert.equal(fs.readFileSync(path.join(dir, 'assets', 'old.glb'), 'utf8'), 'untouched');
  for (const k of ['taskId', 'taskProvider', 'taskError', 'modelStats', 'previewUrl']) assert.ok(!(k in slot), k);
  assert.equal(modelDeliveryPending(dir, 'hero'), false);
  assert.equal((await awaitSlotModel(opts)).status, 'stale');
  assert.equal(stages.length, 1);
  assert.equal(fs.existsSync(stages[0]), false);
});

test('timeout preserves the original slot and task ID, strips service text and retries without submission or rigging', async t => {
  const { dir, read, opts, events, byok, original } = setup(t);
  const follow = byok.awaitModelTask;
  byok.awaitModelTask = async () => {
    throw Error('timeout https://private/file?secret=token');
  };
  const failed = await awaitSlotModel(opts);
  assert.equal(failed.status, 'failed');
  assert.equal(events.length, 1);
  const { taskError, ...kept } = read().slots[0];
  assert.match(taskError, /超时/);
  assert.doesNotMatch(taskError, /private|token/);
  assert.deepEqual(kept, original);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'assets')), ['old.glb']);
  byok.awaitModelTask = follow;
  const retry = await awaitSlotModel({ ...opts, rig: false });
  assert.equal(retry.status, 'ready');
  for (const k of ['taskError', 'taskId', 'taskProvider', 'clips', 'rigBody']) assert.ok(!(k in retry.slot), k);
  assert.equal(events.length, 2);
});

test('a late success or failure cannot overwrite edits or a project switched under the same identifier', async t => {
  for (const change of ['edit', 'fail', 'task', 'duplicate', 'redirect', 'replace', 'source']) {
    const { dir, read, save, current, opts, events, stages } = setup(t);
    if (change === 'fail')
      opts.byok.awaitModelTask = async () => {
        throw Error('HTTP 403');
      };
    const pending = awaitSlotModel(opts);
    const doc = read();
    if (change === 'edit' || change === 'fail') doc.slots[0].label = 'new label';
    if (change === 'task') doc.slots[0].taskId = 'task-2';
    if (change === 'duplicate') doc.slots.push(doc.slots[0]);
    if (change === 'source') current.storageSource = 'workspace';
    save(doc);
    if (change === 'redirect') {
      fs.cpSync(dir, dir + '-other', { recursive: true });
      current.dir = dir + '-other';
    }
    if (change === 'replace') {
      fs.renameSync(dir, dir + '-old');
      fs.cpSync(dir + '-old', dir, { recursive: true });
    }
    assert.equal((await pending).status, 'stale', change);
    assert.deepEqual(read(), doc);
    assert.deepEqual(events, []);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'assets')), ['old.glb']);
    for (const stage of stages) assert.equal(fs.existsSync(stage), false);
  }
});

test('automatic batches claim once, retain a failed task for manual recovery and skip previously submitted slots', async t => {
  const { dir, read, save, opts, byok, orchestrator } = setup(t);
  save({
    slots: [
      { id: 'hero', kind: 'model3d', prompt: 'hero' },
      { id: 'city', kind: 'model3d', taskId: 'already-submitted' }
    ]
  });
  let submits = 0;
  byok.generateSlotAsset = async () => {
    submits++;
    return { taskId: 'task-1', providerId: 'tripo', provider: 'Tripo 3D' };
  };
  const follow = byok.awaitModelTask;
  byok.awaitModelTask = async input => {
    assert.equal(input.rig, true);
    assert.equal(read().slots[0].taskId, 'task-1');
    assert.equal(modelDeliveryPending(dir, 'hero'), true);
    assert.equal(modelSubmissionPending(dir, 'hero'), false, 'the receipt is on disk before downloading');
    throw Error('HTTP 502 private response');
  };
  const first = orchestrator.fillModelSlots('island');
  assert.equal(modelDeliveryPending(dir, 'hero'), true);
  assert.equal(modelSubmissionPending(dir, 'hero'), true);
  assert.deepEqual(await orchestrator.fillModelSlots('island'), []);
  const tried = await first;
  assert.equal(tried.length, 1);
  assert.match(tried[0].error, /HTTP 502/);
  assert.equal(read().slots[0].taskProvider, 'tripo');
  assert.deepEqual(await orchestrator.fillModelSlots('island'), []);
  byok.awaitModelTask = follow;
  assert.equal((await awaitSlotModel({ ...opts, rig: false })).status, 'ready');
  assert.equal(submits, 1);
});

test('a failed submission releases both write protection and the duplicate order guard', async t => {
  const { dir, save, byok, orchestrator } = setup(t);
  save({ slots: [{ id: 'hero', kind: 'model3d', prompt: 'hero' }] });
  byok.generateSlotAsset = async () => {
    throw Error('HTTP 503');
  };
  const results = await orchestrator.fillModelSlots('island');
  assert.match(results[0].error, /503/);
  assert.equal(modelSubmissionPending(dir, 'hero'), false);
  assert.equal(modelDeliveryPending(dir, 'hero'), false);
  const release = reserveModelSubmission(dir, 'hero');
  assert.equal(typeof release, 'function');
  release();
});

test('an out-of-band manifest edit during the automatic submission wins before any download', async t => {
  const { read, save, byok, orchestrator, stages } = setup(t);
  save({ slots: [{ id: 'hero', kind: 'model3d', prompt: 'hero' }] });
  byok.generateSlotAsset = async () => ({ taskId: 'task-1', providerId: 'tripo' });
  const pending = orchestrator.fillModelSlots('island');
  const doc = read();
  doc.slots[0].glbUrl = '/games-live/island/assets/user.glb';
  save(doc);
  await pending;
  assert.deepEqual(read(), doc);
  assert.deepEqual(stages, []);
});

test('malformed, incomplete or meshless service responses cannot replace a usable model', async t => {
  const { dir, opts, byok, read, original } = setup(t);
  const change = (offset, word) => {
    const copy = Buffer.from(bytes);
    copy.writeUInt32LE(word, offset);
    return copy;
  };
  const end = 20 + bytes.readUInt32LE(12);
  const json = bytes.subarray(20, end).toString('utf8');
  const meshless = Buffer.from(bytes);
  meshless.write(json.replace('"meshes":', '"unused":'), 20);
  const outside = Buffer.from(bytes);
  outside.write(json.replace('"byteOffset":0', '"byteOffset":9').replace('"buffer":0', '"buffer":2'), 20);
  const link = byok.awaitModelTask;
  for (const bad of [
    Buffer.from('glTF'),
    change(4, 1),
    change(8, bytes.length - 4),
    change(16, 123),
    change(12, 0xffffffff),
    change(20, 0),
    change(end, 0),
    change(end + 4, 0),
    meshless,
    outside
  ]) {
    byok.awaitModelTask = async input => {
      const file = await link(input);
      fs.writeFileSync(path.join(input.projectDir, 'assets', 'result.glb'), bad);
      return file;
    };
    const result = await awaitSlotModel(opts);
    assert.equal(result.status, 'failed');
    const { taskError, ...slot } = read().slots[0];
    assert.match(taskError, /GLB/);
    assert.deepEqual(slot, original);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'assets')), ['old.glb']);
  }
});

test('manual and automatic submission share a temporary lock and the automatic pass still stops at eight', async t => {
  const { dir, read, save, byok, orchestrator } = setup(t);
  const slot = { id: 'hero', kind: 'model3d', prompt: 'hero' };
  save({ slots: [slot] });
  const release = reserveModelSubmission(dir, 'hero');
  assert.equal(reserveModelSubmission(dir, 'hero'), null);
  assert.deepEqual(await orchestrator.fillModelSlots('island'), []);
  assert.deepEqual(read().slots, [slot]);
  release();
  const newer = reserveModelSubmission(dir, 'hero');
  release();
  assert.equal(modelDeliveryPending(dir, 'hero'), true);
  newer();
  save({ slots: Array.from({ length: 11 }, (_, i) => ({ ...slot, id: 'city-' + i })) });
  const submitted = [];
  byok.generateSlotAsset = async ({ slotId }) => {
    submitted.push(slotId);
    return { taskId: slotId, providerId: 'tripo' };
  };
  byok.awaitModelTask = async () => {
    throw Error('HTTP 403');
  };
  const tried = await orchestrator.fillModelSlots('island');
  assert.equal(tried.length, 8);
  assert.equal(submitted.length, 8);
  assert.equal(read().slots.filter(s => s.taskId).length, 8);
  assert.equal((await orchestrator.fillModelSlots('island')).length, 3);
  assert.equal(new Set(submitted).size, 11);
  assert.equal(submitted.length, 11);
});
test('the HTTP endpoint follows manually submitted tasks and can resume the same ID after a restart', async t => {
  const { createWingServer } = await import('../server/index.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-manual-model-'));
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'island');
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (previous === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = previous;
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id: 'island', title: 'test', mode: '3d', revision: 1, width: 960, height: 540 })
  );
  const original = {
    id: 'hero',
    kind: 'model3d',
    rig: true,
    prompt: 'old',
    glbUrl: '/games-live/island/assets/old.glb',
    clips: ['idle']
  };
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [original] }));
  fs.writeFileSync(path.join(dir, 'assets', 'old.glb'), bytes);
  const slot = () => JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots[0];
  const post = body =>
    fetch(app.url + '/api/projects/island/slots/hero/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  let submits = 0;
  const calls = [];
  for (const resume of [false, true]) {
    app = await createWingServer({ gamesRoot, port: 0 });
    const pending = Promise.withResolvers();
    app.byok.generateSlotAsset = async () => {
      submits++;
      return { providerId: 'tripo', provider: 'Tripo 3D', taskId: 'task-1', status: 'submitted' };
    };
    app.byok.awaitModelTask = async ({ taskId, provider, rig }) => {
      calls.push({ taskId, provider, rig });
      await pending.promise;
      throw Error('HTTP 504 private service text');
    };
    const body = resume ? { resume: true } : { provider: 'tripo', prompt: 'new' };
    try {
      const response = await post(body);
      assert.equal(response.status, 200, await response.text());
      assert.equal(slot().taskPrompt, 'new');
      assert.equal(slot().taskId, 'task-1');
      assert.equal(slot().taskError, undefined);
      const conflict = await post(body);
      assert.equal(conflict.status, 409, await conflict.text());
    } finally {
      pending.resolve();
    }
    for (let i = 0; i < 100 && !slot().taskError; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.match(slot().taskError, /HTTP 504/);
    assert.doesNotMatch(slot().taskError, /private/);
    assert.equal(slot().glbUrl, original.glbUrl);
    assert.equal(slot().prompt, original.prompt);
    assert.deepEqual(slot().clips, original.clips);
    await app.close();
    app = undefined;
  }
  assert.equal(submits, 1);
  assert.deepEqual(calls, [
    { taskId: 'task-1', provider: 'tripo', rig: true },
    { taskId: 'task-1', provider: 'tripo', rig: false }
  ]);
});

test('the HTTP workbench reserves just the submitting model until its paid task ID is saved', async t => {
  const { createWingServer } = await import('../server/index.mjs');
  const { writeParametricModel } = await import('../server/multimodal-byok.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-reservation-'));
  const old = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  let app;
  t.after(async () => {
    try {
      await app?.close();
    } finally {
      if (old === undefined) delete process.env.EGRET_WING_HOME;
      else process.env.EGRET_WING_HOME = old;
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  const gamesRoot = path.join(home, 'games');
  const dir = path.join(gamesRoot, 'island');
  const slotsFile = path.join(dir, 'slots.json');
  const read = () => JSON.parse(fs.readFileSync(slotsFile, 'utf8')).slots;
  for (const id of ['island', 'copy']) {
    const folder = path.join(gamesRoot, id);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'wing.project.json'),
      JSON.stringify({ id, mode: '3d', title: id, revision: 1, width: 960, height: 540 })
    );
    const slots = ['hero', 'tree'].map(id => ({ id, kind: 'model3d', prompt: id }));
    fs.writeFileSync(path.join(folder, 'slots.json'), JSON.stringify({ slots }));
  }
  app = await createWingServer({ gamesRoot, port: 0, modelModules: false });
  const post = async (tail, body, id = 'island') => {
    const res = await fetch(app.url + '/api/projects/' + id + '/' + tail, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return { ...(await res.json()), status: res.status };
  };
  const design = (action, token) => post('slots/hero/model-design', { action, token, prompt: 'test' });
  const entered = Promise.withResolvers(),
    grant = Promise.withResolvers(),
    delivery = Promise.withResolvers();
  let submits = 0;
  app.byok.generateSlotAsset = async input => {
    if (input.providerOverride === 'agent-model')
      return writeParametricModel({ ...input, answer: { parts: [{ shape: 'sphere' }] }, provider: 'fixture' });
    submits++;
    entered.resolve();
    await grant.promise;
    return { providerId: 'tripo', provider: 'Tripo 3D', taskId: 'paid', status: 'submitted' };
  };
  app.byok.awaitModelTask = async () => {
    await delivery.promise;
    throw Error('test delivery ended');
  };
  const first = await design('preview');
  const done = await design('apply', first.token);
  assert.equal(done.status, 200);
  const next = await design('preview');
  const submission = post('slots/hero/generate', { provider: 'tripo' });
  try {
    assert.ok(
      await Promise.race([entered.promise.then(() => true), submission.then(() => false)]),
      'reached the service'
    );
    assert.equal((await design('undo', done.undoToken)).status, 409);
    assert.equal((await design('apply', next.token)).status, 409);
    assert.equal((await post('slots/hero/upload', { clear: true })).status, 409);
    assert.equal(
      (
        await post('slots/hero/upload', {
          dataUrl: 'data:model/gltf-binary;base64,' + bytes.toString('base64'),
          fileName: 'user.glb'
        })
      ).status,
      409
    );
    assert.equal(
      (
        await post('assets/import', {
          targetSlotId: 'hero',
          files: [{ name: 'icon.svg', dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' }]
        })
      ).status,
      409
    );
    assert.equal((await post('slots/hero/generate', { provider: 'tripo' })).status, 409);
    assert.equal((await design('discard', next.token)).status, 200, 'refused apply did not consume its token');
    const browse = await design('preview');
    assert.equal(browse.status, 200);
    assert.equal((await design('discard', browse.token)).status, 200);
    assert.equal((await post('slots/tree/upload', { clear: true })).status, 200, 'other slot');
    assert.equal((await post('slots/hero/upload', { clear: true }, 'copy')).status, 200, 'other project');
    assert.equal(read()[0].glbUrl, done.stageUrl);
    grant.resolve();
    assert.equal((await submission).status, 200);
    assert.equal(read()[0].taskId, 'paid');
    assert.equal(read()[1].url, null, 'kept the concurrent tree edit');
    assert.equal(submits, 1);
    assert.equal((await post('slots/hero/upload', { clear: true })).status, 200, 'a known task can still be set aside');
    const replacement = await post('slots/hero/upload', {
      dataUrl: 'data:model/gltf-binary;base64,' + bytes.toString('base64'),
      fileName: 'hero.glb'
    });
    assert.equal(replacement.status, 200, 'clearing the saved ID must not turn the download into a fresh submission');
    assert.equal(
      (await post('slots/hero/generate', { provider: 'tripo' })).status,
      409,
      'never submit a second order while the earlier delivery is running'
    );
  } finally {
    grant.resolve();
    delivery.resolve();
    await submission;
  }
  for (let i = 0; i < 100 && modelDeliveryPending(dir, 'hero'); i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(modelDeliveryPending(dir, 'hero'), false);
  assert.equal(read()[0].glbUrl, null);
  assert.match(read()[0].url, /hero-upload-\d+\.glb$/);
  assert.equal(read()[0].file, 'assets/' + path.basename(read()[0].url));
  assert.equal(read()[0].taskError, undefined, 'late result left the replacement alone');
});
