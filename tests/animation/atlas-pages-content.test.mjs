// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { createEngine, createTexture, createImageData2D } from '@egret/engine';
import { createContentLoader } from '@egret/engine/resources';
import { createProjectStore } from '@egret/project';
import { buildContentProject } from '../../tools/content/build.mjs';
import { createAtlasPagesProject } from '../../examples/atlas-pages/author.mjs';
import { host, deferred, flush } from '../helpers/engine.mjs';
const sha = bytes => createHash('sha256').update(bytes).digest('hex'),
  get = r => {
    assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
    return r.value;
  };
async function project(t) {
  const owner = fs.realpathSync(os.tmpdir()),
    parent = fs.mkdtempSync(path.join(owner, 'egret-atlas-pages-'));
  t.after(() => {
    assert.equal(path.dirname(parent), owner);
    assert.ok(path.basename(parent).startsWith('egret-atlas-pages-'));
    fs.rmSync(parent, { recursive: true });
  });
  return createAtlasPagesProject(parent);
}
const find = (r, id) => r.manifest.entries.find(e => e.id === id);
test('actual multipage source builds deterministic artifacts, adopts and reuses warm cache', async t => {
  const f = await project(t),
    first = await buildContentProject(f.options),
    second = await buildContentProject({ ...f.options, transactionId: 't_warm' });
  assert.equal(first.status, 'adopted');
  assert.equal(second.status, 'adopted');
  assert.ok(first.receipt.resources.every(r => r.cache === 'miss'));
  assert.ok(second.receipt.resources.every(r => r.cache === 'hit'));
  assert.equal(second.receipt.work.scanlineBytes, 0);
  const artifact = JSON.parse(fs.readFileSync(path.join(f.runRoot, find(first, 'e_pages').artifact.path), 'utf8'));
  assert.deepEqual(
    artifact.pages.map(p => [p.name, p.pageDependency, p.width, p.height]),
    [
      ['characters', 0, 4, 2],
      ['effects', 1, 4, 2]
    ]
  );
  assert.equal(artifact.pages[1].frames[0].layout.packedRotation, 90);
  assert.equal(artifact.pages[1].frames[0].layout.trimX, 1);
  assert.equal(find(first, 'e_pages').buildKey, find(second, 'e_pages').buildKey);
});
test('one changed PNG rebuilds only that page and multipage metadata while original generation remains intact', async t => {
  const f = await project(t),
    a = await buildContentProject(f.options),
    old = fs.readFileSync(path.join(f.runRoot, find(a, 'e_second').artifact.path)),
    changed = PNG.sync.write(
      { width: 4, height: 2, data: Buffer.alloc(32, 255) },
      { colorType: 6, inputColorType: 6, bitDepth: 8 }
    );
  fs.writeFileSync(path.join(f.runRoot, 'sources/second.png'), changed);
  const snapshot = structuredClone(f.store.getSnapshot()),
    source = snapshot.files.find(f => f.id === 'f_second');
  source.sha256 = sha(changed);
  source.byteLength = changed.length;
  const b = await buildContentProject({
    ...f.options,
    projectStore: get(createProjectStore(snapshot)),
    transactionId: 't_changed'
  });
  assert.deepEqual(
    b.receipt.resources.map(r => [r.resourceId, r.cache]),
    [
      ['e_first', 'hit'],
      ['e_pages', 'miss'],
      ['e_second', 'miss']
    ]
  );
  assert.notEqual(find(a, 'e_pages').buildKey, find(b, 'e_pages').buildKey);
  assert.deepEqual(fs.readFileSync(path.join(f.runRoot, find(a, 'e_second').artifact.path)), old);
});
test('invalid metadata and duplicate JSON properties fail without adopting or damaging original source', async t => {
  for (const malformed of [
    s => s.replace('"format":', '"format":"duplicate", "format":'),
    s => s.replace('"effects"', '"characters"'),
    s => s.replace('"packedRotation": 90', '"packedRotation": 45')
  ]) {
    const f = await project(t),
      source = Buffer.from(malformed(f.metadata.toString('utf8')));
    fs.writeFileSync(path.join(f.runRoot, 'sources/pages.json'), source);
    const snapshot = structuredClone(f.snapshot),
      file = snapshot.files.find(x => x.id === 'f_pages');
    file.sha256 = sha(source);
    file.byteLength = source.length;
    const store = get(createProjectStore(snapshot));
    await assert.rejects(buildContentProject({ ...f.options, projectStore: store }));
    assert.equal(store.getSnapshot().revision, 0);
    assert.deepEqual(fs.readFileSync(path.join(f.runRoot, 'sources/pages.json')), source);
  }
});
test('pre-cancelled build leaves no adopted generation', async t => {
  const f = await project(t),
    abort = new AbortController();
  abort.abort();
  await assert.rejects(
    buildContentProject({ ...f.options, signal: abort.signal }),
    error => error.code === 'CONTENT_BUILD_CANCELLED'
  );
  assert.equal(f.store.getSnapshot().revision, 0);
});

async function runtime(t, f, result, control = {}, engine) {
  const owns = !engine;
  engine ??= await createEngine({ host: host().adapter });
  const loads = [],
    disposed = [],
    textures = [];
  let gate;
  const loader = createContentLoader(engine, result.manifest, bindings => {
    const ids = new Map(bindings.map(b => [b.binding.ref.id, b.id]));
    return {
      textures: {
        async load(ref, context) {
          const id = ids.get(ref.id);
          loads.push(id);
          if (control.fail === id) throw Error('Assigned page failure');
          const e = find(result, id),
            png = PNG.sync.read(fs.readFileSync(path.join(f.runRoot, e.artifact.path))),
            texture = createTexture(
              createImageData2D({ width: png.width, height: png.height, pixels: new Uint8Array(png.data) })
            );
          textures.push(texture);
          if (control.hold === id) {
            gate = { ...deferred(), texture, context };
            return gate.promise;
          }
          return texture;
        },
        dispose(value) {
          disposed.push(value);
          value.dispose();
        }
      },
      metadata: {
        async load(ref) {
          const id = ids.get(ref.id);
          loads.push(id);
          return control.text ?? fs.readFileSync(path.join(f.runRoot, find(result, id).artifact.path), 'utf8');
        },
        dispose() {}
      }
    };
  });
  t.after(async () => {
    loader.dispose();
    gate?.resolve(gate.texture);
    if (owns) await engine.dispose();
  });
  return {
    engine,
    loader,
    loads,
    disposed,
    textures,
    get gate() {
      return gate;
    }
  };
}
test('public groups expose independently named sheets, share genuine textures and retire all pages', async t => {
  const f = await project(t),
    r = await buildContentProject(f.options),
    s = await runtime(t, f, r),
    a = s.loader.load(s.engine.createScope(), ['e_pages']),
    b = s.loader.load(s.engine.createScope(), ['e_pages']);
  assert.throws(() => a.getAtlasPages('e_pages'));
  await Promise.all([a.ready, b.ready]);
  assert.deepEqual(a.getAtlasPages('e_pages'), ['characters', 'effects']);
  assert.ok(Object.isFrozen(a.getAtlasPages('e_pages')));
  assert.equal(a.getAtlasPage('e_pages', 'characters').getRegion('idle').width, 2);
  assert.equal(a.getAtlasPage('e_pages', 'effects').getRegion('idle').layout.packedRotation, 90);
  assert.equal(a.getImage('e_first').value, b.getImage('e_first').value);
  assert.equal(s.loads.filter(x => x === 'e_first').length, 1);
  assert.throws(() => a.getAtlas('e_pages'));
  assert.throws(() => a.getAtlasPage('e_pages', 'missing'));
  assert.throws(() => a.getAtlasPages.call({ ...a }, 'e_pages'));
  const sheet = a.getAtlasPage('e_pages', 'effects');
  a.dispose();
  assert.equal(sheet.isDisposed, true);
  assert.equal(b.getImage('e_second').value.isDisposed, false);
  b.dispose();
  await flush();
  assert.ok(s.textures.every(t => t.isDisposed));
});
test('second-page failure releases first-page values and exposes no partial atlas', async t => {
  const f = await project(t),
    r = await buildContentProject(f.options),
    s = await runtime(t, f, r, { fail: 'e_second' }),
    g = s.loader.load(s.engine.createScope(), ['e_pages']);
  await assert.rejects(g.ready);
  await flush();
  assert.equal(g.isDisposed, true);
  assert.throws(() => g.getAtlasPages('e_pages'));
  assert.ok(s.textures.every(t => t.isDisposed));
});
for (const owner of ['group', 'scope', 'loader'])
  test('pending ' + owner + ' cancellation retires late second-page completion', async t => {
    const f = await project(t),
      r = await buildContentProject(f.options),
      s = await runtime(t, f, r, { hold: 'e_second' }),
      scope = s.engine.createScope(),
      g = s.loader.load(scope, ['e_pages']),
      rejected = assert.rejects(g.ready);
    for (let i = 0; i < 20 && !s.gate; i++) await flush();
    assert.ok(s.gate);
    if (owner === 'group') g.dispose();
    if (owner === 'scope') scope.dispose();
    if (owner === 'loader') s.loader.dispose();
    await rejected;
    s.gate.resolve(s.gate.texture);
    await flush();
    assert.ok(s.textures.every(t => t.isDisposed));
    assert.throws(() => g.getAtlasPage('e_pages', 'effects'));
  });
test('failed replacement keeps previously ready same-ID group live', async t => {
  const f = await project(t),
    r = await buildContentProject(f.options),
    old = await runtime(t, f, r),
    a = old.loader.load(old.engine.createScope(), ['e_pages']);
  await a.ready;
  const value = a.getImage('e_second').value,
    next = await runtime(t, f, r, { text: '{}' }, old.engine),
    b = next.loader.load(old.engine.createScope(), ['e_pages']);
  await assert.rejects(b.ready);
  assert.equal(value.isDisposed, false);
  assert.equal(a.getAtlasPage('e_pages', 'effects').isDisposed, false);
});

test('canonical runtime artifacts reject invalid page ordinals, duplicate names, dimensions, layout and extra fields', async t => {
  const f = await project(t),
    r = await buildContentProject(f.options),
    original = JSON.parse(fs.readFileSync(path.join(f.runRoot, find(r, 'e_pages').artifact.path), 'utf8'));
  const canonical = v =>
    v === null || typeof v !== 'object'
      ? JSON.stringify(v)
      : Array.isArray(v)
        ? '[' + v.map(canonical).join(',') + ']'
        : '{' +
          Object.keys(v)
            .sort()
            .map(k => JSON.stringify(k) + ':' + canonical(v[k]))
            .join(',') +
          '}';
  const mutations = [
    v => v.pages.reverse(),
    v => (v.pages[1].name = v.pages[0].name),
    v => v.pages[1].frames.push(v.pages[1].frames[0]),
    v => (v.pages[1].width = 5),
    v => (v.pages[1].frames[0].layout.trimX = 4),
    v => (v.pages[1].frames[0].layout.packedRotation = 45),
    v => (v.extra = true)
  ];
  for (const mutate of mutations) {
    const artifact = structuredClone(original);
    mutate(artifact);
    const s = await runtime(t, f, r, { text: canonical(artifact) }),
      g = s.loader.load(s.engine.createScope(), ['e_pages']);
    await assert.rejects(g.ready);
    assert.equal(g.isDisposed, true);
    assert.throws(() => g.getAtlasPages('e_pages'));
    await flush();
    assert.ok(s.textures.every(t => t.isDisposed));
  }
  const s = await runtime(t, f, r, {
      text: canonical(original).replace('"format":', '"format":"duplicate","format":')
    }),
    g = s.loader.load(s.engine.createScope(), ['e_pages']);
  await assert.rejects(g.ready);
});

// Break caught: a page of a multipage artifact is still held to the earlier 1,048,576-pixel area.
// The real pages are small, so a described size within the bound reaches the dimension comparison.
test('a multipage artifact may describe pages of the largest image area and no larger', async t => {
  const f = await project(t),
    r = await buildContentProject(f.options),
    original = JSON.parse(fs.readFileSync(path.join(f.runRoot, find(r, 'e_pages').artifact.path), 'utf8'));
  const canonical = v =>
    v === null || typeof v !== 'object'
      ? JSON.stringify(v)
      : Array.isArray(v)
        ? '[' + v.map(canonical).join(',') + ']'
        : '{' +
          Object.keys(v)
            .sort()
            .map(k => JSON.stringify(k) + ':' + canonical(v[k]))
            .join(',') +
          '}';
  for (const [width, height, code] of [
    [2048, 2048, 'CONTENT_DIMENSIONS_FAILED'],
    [4096, 1024, 'CONTENT_DIMENSIONS_FAILED'],
    [2049, 2048, 'CONTENT_ARTIFACT_FAILED'],
    [4096, 1025, 'CONTENT_ARTIFACT_FAILED']
  ]) {
    const artifact = structuredClone(original);
    artifact.pages[1].width = width;
    artifact.pages[1].height = height;
    const s = await runtime(t, f, r, { text: canonical(artifact) }),
      g = s.loader.load(s.engine.createScope(), ['e_pages']);
    await assert.rejects(g.ready, { code }, width + ' x ' + height);
    await flush();
    assert.ok(s.textures.every(t => t.isDisposed));
  }
});

test('a new genuine generation coexists with its live predecessor and releases independently', async t => {
  const f = await project(t),
    first = await buildContentProject(f.options),
    s = await runtime(t, f, first),
    a = s.loader.load(s.engine.createScope(), ['e_pages']);
  await a.ready;
  const changed = PNG.sync.write(
    { width: 4, height: 2, data: Buffer.alloc(32, 255) },
    { colorType: 6, inputColorType: 6, bitDepth: 8 }
  );
  fs.writeFileSync(path.join(f.runRoot, 'sources/second.png'), changed);
  const snapshot = structuredClone(f.store.getSnapshot()),
    file = snapshot.files.find(x => x.id === 'f_second');
  file.sha256 = sha(changed);
  file.byteLength = changed.length;
  const second = await buildContentProject({
      ...f.options,
      projectStore: get(createProjectStore(snapshot)),
      transactionId: 't_new_runtime'
    }),
    next = await runtime(t, f, second, {}, s.engine),
    b = next.loader.load(s.engine.createScope(), ['e_pages']);
  await b.ready;
  assert.notEqual(first.generationId, second.generationId);
  assert.notEqual(a.getImage('e_second').value, b.getImage('e_second').value);
  a.dispose();
  assert.equal(b.getAtlasPage('e_pages', 'effects').isDisposed, false);
  assert.equal(b.getImage('e_second').value.isDisposed, false);
  b.dispose();
  await flush();
  assert.ok([...s.textures, ...next.textures].every(t => t.isDisposed));
});

test('producer and runtime preserve the existing SpriteSheet per-page name budget at32768 units', async t => {
  const f = await project(t),
    source = JSON.parse(f.metadata),
    frame = source.pages[0].frames[0];
  source.pages[0].frames = Array.from({ length: 256 }, (_, i) => ({ ...frame, name: String(i).padEnd(128, 'x') }));
  async function build(value, transactionId) {
    const bytes = Buffer.from(JSON.stringify(value)),
      snapshot = structuredClone(f.snapshot),
      file = snapshot.files.find(x => x.id === 'f_pages');
    file.sha256 = sha(bytes);
    file.byteLength = bytes.length;
    fs.writeFileSync(path.join(f.runRoot, 'sources/pages.json'), bytes);
    return buildContentProject({ ...f.options, projectStore: get(createProjectStore(snapshot)), transactionId });
  }
  const built = await build(source, 't_budget'),
    s = await runtime(t, f, built),
    group = s.loader.load(s.engine.createScope(), ['e_pages']);
  await group.ready;
  assert.equal(group.getAtlasPage('e_pages', 'characters').names.length, 256);
  source.pages[0].frames.push({ ...frame, name: 'extra' });
  await assert.rejects(build(source, 't_over_budget'), error => error.code === 'CONTENT_IMPORT_PROFILE');
  const artifact = JSON.parse(fs.readFileSync(path.join(f.runRoot, find(built, 'e_pages').artifact.path), 'utf8'));
  artifact.pages[0].frames.push({ ...frame, name: 'extra' });
  const canonical = v =>
    v === null || typeof v !== 'object'
      ? JSON.stringify(v)
      : Array.isArray(v)
        ? '[' + v.map(canonical).join(',') + ']'
        : '{' +
          Object.keys(v)
            .sort()
            .map(k => JSON.stringify(k) + ':' + canonical(v[k]))
            .join(',') +
          '}';
  const invalid = await runtime(t, f, built, { text: canonical(artifact) }),
    candidate = invalid.loader.load(invalid.engine.createScope(), ['e_pages']);
  await assert.rejects(
    candidate.ready,
    error => error.code === 'CONTENT_ARTIFACT_FAILED' && error.cause.stage === 'ARTIFACT'
  );
  assert.equal(group.getAtlasPage('e_pages', 'characters').isDisposed, false);
});
