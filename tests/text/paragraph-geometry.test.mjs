// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, createImageData2D, CancellationController } from '@egret/engine';
import { createParagraph, createParagraphCache } from '@egret/engine/paragraph';
import { createUiRoot } from '@egret/engine/ui';
import { host, deferred, flush } from '../helpers/engine.mjs';
const request = (changes = {}) => ({
  text: 'AB',
  width: 40,
  fontFamilies: ['Unit'],
  fontSize: 16,
  locale: 'und',
  direction: 'ltr',
  fillColor: 0xffffff,
  density: 1,
  textGeometry: true,
  ...changes
});
function data(input) {
  return {
    metrics: {
      width: input.width,
      height: 20,
      lines: [{ start: 0, end: input.text.length, baseline: 15, ascent: 15, descent: 5, height: 20, width: 20 }]
    },
    image: createImageData2D({ width: 2, height: 2, pixels: new Uint8Array(16).fill(255) }),
    offsetX: -1,
    offsetY: -2,
    geometry: {
      lines: [{ start: 0, end: input.text.length, left: 0, right: 20, top: 0, bottom: 20 }],
      clusters: [
        { start: 0, end: 1, lineIndex: 0, direction: 'ltr', left: 0, right: 10, top: 0, bottom: 20 },
        { start: 1, end: input.text.length, lineIndex: 0, direction: 'ltr', left: 10, right: 20, top: 0, bottom: 20 }
      ]
    }
  };
}
async function setup(t, options = {}) {
  const engine = await createEngine({ host: host().adapter });
  t.after(() => engine.dispose());
  let calls = 0,
    hook;
  const provider = {
    identity: 'unit.geometry/1',
    capabilities: { textGeometry: true },
    async prepare(input, context) {
      calls++;
      return hook ? hook(input, context) : data(input);
    }
  };
  const cache = createParagraphCache(engine.assets, { provider, ...options });
  return {
    engine,
    scope: engine.createScope(),
    cache,
    provider,
    get calls() {
      return calls;
    },
    set hook(value) {
      hook = value;
    }
  };
}
const code = value => error => error?.code === value;
test('text geometry immutable queries share the exact committed raster and logical coordinates', async t => {
  const s = await setup(t),
    p = createParagraph(s.engine, s.scope, s.cache);
  p.setRequest(request());
  await p.prepare();
  const status = p.getStatus(),
    g = status.geometry;
  assert.equal(g.text, 'AB');
  assert.equal(g.getCaret(0).x, 0);
  assert.equal(g.getCaret(1).x, 10);
  assert.equal(g.getCaret(2).x, 20);
  assert.equal(g.hitTest(2, 8).offset, 0);
  assert.equal(g.hitTest(8, 8).offset, 1);
  assert.equal(g.hitTest(8, 8).affinity, 'upstream');
  assert.equal(g.hitTest(-1, 8).inside, false);
  assert.equal(g.hitTest(2, 30).inside, false);
  assert.deepEqual(g.getSelectionRects(0, 2), [
    { start: 0, end: 2, lineIndex: 0, direction: 'ltr', left: 0, right: 20, top: 0, bottom: 20 }
  ]);
  assert.equal(p.getChildAt(0).x, -1);
  assert.ok(Object.isFrozen(g) && Object.isFrozen(g.clusters) && Object.isFrozen(g.clusters[0]));
  assert.throws(() => (g.clusters[0].left = 999));
  assert.equal(await p.prepare(), status.metrics);
  assert.equal(s.calls, 1);
});
test('default and false geometry reuse the legacy request; unsupported requests refuse before provider work', async t => {
  const s = await setup(t);
  const a = await s.cache.acquire(request({ textGeometry: undefined })),
    b = await s.cache.acquire(request({ textGeometry: false }));
  assert.equal(a.geometry, undefined);
  assert.equal(b.geometry, undefined);
  assert.equal(s.calls, 1);
  a.lease.release();
  b.lease.release();
  const e = await createEngine({ host: host().adapter });
  t.after(() => e.dispose());
  let calls = 0;
  const c = createParagraphCache(e.assets, {
    provider: {
      identity: 'old',
      async prepare(input) {
        calls++;
        return data(input);
      }
    }
  });
  await assert.rejects(c.acquire(request()), code('PARAGRAPH_FEATURE_UNSUPPORTED'));
  assert.equal(calls, 0);
  assert.equal(c.getStatus().entries, 0);
});
test('geometry capability and request reject malformed values', async t => {
  const s = await setup(t);
  await assert.rejects(s.cache.acquire(request({ textGeometry: 'yes' })), code('PARAGRAPH_REQUEST_INVALID'));
  const e = await createEngine({ host: host().adapter });
  t.after(() => e.dispose());
  assert.throws(
    () =>
      createParagraphCache(e.assets, {
        provider: { identity: 'bad', capabilities: { textGeometry: 1 }, async prepare() {} }
      }),
    code('PARAGRAPH_PROVIDER_INVALID')
  );
});
test('grapheme interior source positions and selections expand to declared boundaries', async t => {
  const s = await setup(t);
  s.hook = input => {
    const r = data(input);
    r.geometry.clusters = [
      { start: 0, end: 2, lineIndex: 0, direction: 'ltr', left: 0, right: 10, top: 0, bottom: 20 },
      { start: 2, end: 3, lineIndex: 0, direction: 'ltr', left: 10, right: 20, top: 0, bottom: 20 }
    ];
    return r;
  };
  for (const text of ['e\u0301B', '\ud83d\ude00B']) {
    const p = await s.cache.acquire(request({ text })),
      g = p.geometry;
    assert.equal(g.getCaret(1, 'upstream').offset, 0);
    assert.equal(g.getCaret(1, 'downstream').offset, 2);
    assert.equal(g.getSelectionRects(1, 2)[0].start, 0);
    assert.equal(g.getSelectionRects(1, 1).length, 0);
    assert.equal(g.hitTest(8, 8).offset, 2);
    p.lease.release();
  }
});
test('bidi and soft-wrap shared offsets preserve affinity and selection direction', async t => {
  const s = await setup(t);
  s.hook = input => {
    const r = data(input);
    r.geometry.clusters[1] = { ...r.geometry.clusters[1], direction: 'rtl', left: 20, right: 30 };
    return r;
  };
  const p = await s.cache.acquire(request()),
    g = p.geometry;
  assert.equal(g.getCaret(1, 'upstream').x, 10);
  assert.equal(g.getCaret(1, 'downstream').x, 30);
  assert.equal(g.hitTest(21, 8).offset, 2);
  assert.equal(g.getSelectionRects(0, 2).length, 2);
  p.lease.release();
  s.hook = input => {
    const r = data(input);
    r.metrics.height = 40;
    r.metrics.lines = [
      { ...r.metrics.lines[0], end: 1 },
      { ...r.metrics.lines[0], start: 1, baseline: 35 }
    ];
    r.geometry.lines = [
      { ...r.geometry.lines[0], end: 1 },
      { start: 1, end: 2, left: 0, right: 10, top: 20, bottom: 40 }
    ];
    r.geometry.clusters[1] = { ...r.geometry.clusters[1], lineIndex: 1, left: 0, right: 10, top: 20, bottom: 40 };
    return r;
  };
  const q = await s.cache.acquire(request({ width: 41 }));
  assert.equal(q.geometry.getCaret(1, 'upstream').lineIndex, 0);
  assert.equal(q.geometry.getCaret(1, 'downstream').lineIndex, 1);
  q.lease.release();
});
test('geometry copies provider arrays and refuses invalid source/line/box results', async t => {
  const s = await setup(t);
  let output;
  s.hook = input => (output = data(input));
  const p = await s.cache.acquire(request());
  output.geometry.clusters[0].left = 100;
  output.geometry.lines.length = 0;
  assert.equal(p.geometry.clusters[0].left, 0);
  assert.equal(p.geometry.lines.length, 1);
  p.lease.release();
  for (const mutate of [
    r => delete r.geometry,
    r => (r.geometry.clusters[0].end = 999),
    r => (r.geometry.clusters[0].lineIndex = 1),
    r => (r.geometry.clusters[0].right = -1),
    r => (r.geometry.lines[0].top = NaN),
    r => (r.geometry.clusters[0].direction = 'auto')
  ]) {
    s.cache.invalidate();
    s.hook = input => {
      const r = data(input);
      mutate(r);
      return r;
    };
    await assert.rejects(
      s.cache.acquire(request()),
      error => error?.code === 'ASSET_LOAD_FAILED' && error.cause?.code === 'PARAGRAPH_PROVIDER_RESULT_INVALID'
    );
  }
});
test('geometry budgets retain pinned generations and drain only on final release', async t => {
  const fee = 2 * 2 + 112 + 2 * 160,
    s = await setup(t, { maxGeometryBytes: fee });
  const p = await s.cache.acquire(request());
  await flush();
  assert.equal(s.cache.getStatus().geometryBytes, fee);
  s.cache.invalidate();
  assert.equal(s.cache.getStatus().geometryBytes, fee);
  await assert.rejects(s.cache.acquire(request({ width: 41 })), code('ASSET_LOAD_FAILED'));
  p.lease.release();
  await flush();
  const q = await s.cache.acquire(request({ width: 42 }));
  assert.equal(s.cache.getStatus().geometryBytes, fee);
  q.lease.release();
  s.cache.dispose();
  await flush();
  assert.equal(s.cache.getStatus().geometryBytes, 0);
});
test('pending, failed and superseded preparation keep the painted geometry snapshot', async t => {
  const s = await setup(t),
    p = createParagraph(s.engine, s.scope, s.cache);
  p.setRequest(request());
  await p.prepare();
  const prior = p.getStatus().geometry,
    image = p.getChildAt(0),
    gate = deferred();
  s.hook = input => (input.width === 41 ? gate.promise : data(input));
  p.setRequest(request({ width: 41 }));
  const pending = p.prepare(),
    rejected = assert.rejects(pending);
  assert.equal(p.getStatus().geometry, prior);
  p.setRequest(request({ width: 42 }));
  await p.prepare();
  const latest = p.getStatus().geometry;
  gate.resolve(data(request({ width: 41 })));
  await rejected;
  await flush();
  assert.equal(p.getStatus().geometry, latest);
  assert.notEqual(latest, prior);
  assert.equal(image.isDisposed, true);
  s.hook = () => {
    throw Error('refused');
  };
  p.setRequest(request({ width: 43 }));
  await assert.rejects(p.prepare());
  assert.equal(p.getStatus().geometry, latest);
  s.scope.dispose();
  await flush();
  assert.equal(p.getStatus().geometry, undefined);
  assert.equal(s.cache.getStatus().callerLeases, 0);
});
test('queries refuse nonfinite coordinates and invalid ranges without touching committed state', async t => {
  const s = await setup(t),
    p = await s.cache.acquire(request()),
    g = p.geometry;
  for (const offset of [-1, 3, NaN, Infinity, 0.5])
    assert.throws(() => g.getCaret(offset), code('PARAGRAPH_GEOMETRY_POSITION_INVALID'));
  assert.throws(() => g.getCaret(1, 'sideways'), code('PARAGRAPH_GEOMETRY_POSITION_INVALID'));
  assert.throws(() => g.getSelectionRects(2, 1), code('PARAGRAPH_GEOMETRY_POSITION_INVALID'));
  assert.throws(() => g.hitTest(NaN, 0), code('PARAGRAPH_GEOMETRY_POINT_INVALID'));
  assert.equal(g.getCaret(1).x, 10);
  p.lease.release();
});
test('geometry cancellation shares existing leases and managed UI commits the same measured content', async t => {
  const s = await setup(t),
    gate = deferred(),
    cancel = new CancellationController();
  s.hook = input => gate.promise.then(() => data(input));
  const a = s.cache.acquire(request(), { signal: cancel.signal }),
    b = s.cache.acquire(request());
  const rejected = assert.rejects(a);
  cancel.abort();
  gate.resolve();
  await rejected;
  const p = await b;
  assert.equal(p.geometry.text, 'AB');
  p.lease.release();
  let node;
  const ui = createUiRoot({
    engine: s.engine,
    scope: s.scope,
    id: 'geometry-unit',
    viewport: { width: 40, height: 100 },
    density: 1,
    tree: {
      kind: 'column',
      id: 'column',
      children: [
        {
          kind: 'leaf',
          id: 'text',
          content: {
            revision: 1,
            async prepare(context) {
              node = createParagraph(s.engine, context.scope, s.cache);
              node.setRequest(request({ width: context.width }));
              const metrics = await node.prepare();
              return { content: node, measuredHeight: metrics.height };
            }
          }
        }
      ]
    }
  });
  for (let i = 0; i < 8; i++) {
    const prep = await ui.prepare();
    if (prep.status === 'pending') {
      await flush();
      continue;
    }
    assert.ok(['committed', 'unchanged'].includes(ui.commit(prep).kind));
    break;
  }
  assert.equal(ui.snapshot().boxes.find(b => b.id === 'text').height, node.getStatus().metrics.height);
  assert.equal(node.getStatus().geometry.text, 'AB');
  ui.dispose();
  s.cache.dispose();
  await flush();
  assert.equal(s.cache.getStatus().geometryBytes, 0);
});

test('provider array iteration has no authority over bounded geometry copying', async t => {
  const s = await setup(t);
  s.hook = input => {
    const r = data(input);
    Object.defineProperty(r.geometry.clusters, Symbol.iterator, {
      get() {
        throw Error('ITERATOR_MUST_NOT_BE_READ');
      }
    });
    return r;
  };
  const p = await s.cache.acquire(request());
  assert.equal(p.geometry.clusters.length, 2);
  p.lease.release();
});
