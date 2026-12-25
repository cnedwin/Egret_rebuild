// SPDX-License-Identifier: Apache-2.0
// CPU UNIT only. These private inputs establish no public frame or native authority.
import test from 'node:test';
import assert from 'node:assert/strict';
import { admitSharedWebGL2Options } from '../../packages/engine/dist/web/webgl2/sharedWebGL2Options.js';
import {
  qualifySharedWebGL2Alignment,
  planSharedWebGL2Arenas,
  checkSharedWebGL2ArenaCapacity,
  packSharedWebGL2Vertices,
  SharedWebGL2VertexUpload,
  packSharedWebGL2Uniforms,
  packSharedWebGL2RegionTable
} from '../../packages/engine/dist/web/webgl2/sharedWebGL2Arena.js';

const TOP = [
  'canvas',
  'onDiagnostic',
  'pixelRatio',
  'maxBackingPixels',
  'maxCommands',
  'maxClipRectangles',
  'maxPreparedVertices',
  'maxClipEdgeTests',
  'maxUploadBytes',
  'maxPendingUploadBytes',
  'maxPendingFrames',
  'maxReadbackBytes',
  'enableReadback',
  'maxSourceTriangles',
  'maxFrameGeometryBytes',
  'maxPendingGeometryBytes',
  'maxTupleComparisons',
  'enableEffects',
  'outputAlpha',
  'restoreTimeoutMs',
  'measureSharedFrames',
  'maxFrameRegions',
  'maxFramePageBytes',
  'maxReadyPageBytes',
  'blendSpace',
  'pageBatching',
  'preserveDrawingBuffer',
  'presentationResize',
  'prepareLayerPrograms',
  'sampling'
];
const DEFAULTS = Object.freeze({
  pixelRatio: 1,
  maxBackingPixels: 16777216,
  maxCommands: 65536,
  maxClipRectangles: 262144,
  maxPreparedVertices: 1048576,
  maxClipEdgeTests: 4194304,
  maxUploadBytes: 33554432,
  maxPendingUploadBytes: 67108864,
  maxPendingFrames: 2,
  maxReadbackBytes: 67108864,
  enableReadback: false,
  enableEffects: false,
  maxSourceTriangles: 65536,
  maxFrameGeometryBytes: 16777216,
  maxPendingGeometryBytes: 33554432,
  maxTupleComparisons: 4194304,
  outputAlpha: 'premultiplied',
  restoreTimeoutMs: 10000,
  maxFrameRegions: 4096,
  maxFramePageBytes: undefined,
  maxReadyPageBytes: undefined,
  blendSpace: 'linear',
  pageBatching: 'multi-page',
  preserveDrawingBuffer: false,
  presentationResize: 'direct',
  prepareLayerPrograms: false,
  sampling: 'exact'
});
const canvas = Object.freeze({
  getContext() {
    assert.fail('pure admission must not acquire a context');
  }
});
const admit = (extra = {}) => admitSharedWebGL2Options({ canvas, ...extra });
const numericCaps = Object.keys(DEFAULTS).filter(key => key.startsWith('max'));
const owner = (pendingVertexArenaBytes = 0, pendingUniformArenaBytes = 0) =>
  Object.freeze({ pendingVertexArenaBytes, pendingUniformArenaBytes });
function draw(vertexCount = 3, marker = 1, regionWindow = -1) {
  return Object.freeze({
    prepared: Object.freeze({ unitOnly: true }),
    data: new Float32Array(vertexCount * 13).fill(marker),
    vertexCount,
    uniform: new Uint8Array(128).fill(marker),
    regionWindow
  });
}

test('UNIT GLP01 options snapshot all named getters once and ignore unknown properties', () => {
  const trace = [],
    callback = () => {},
    values = { canvas, onDiagnostic: callback };
  const input = Object.defineProperties(
    {},
    Object.fromEntries(
      TOP.map(key => [
        key,
        {
          get() {
            trace.push(key);
            return values[key];
          }
        }
      ])
    )
  );
  for (const key of ['device', 'context', 'attributes', 'extension'])
    Object.defineProperty(input, key, {
      get() {
        assert.fail('unknown option read: ' + key);
      }
    });
  const result = admitSharedWebGL2Options(input);
  assert.deepEqual(trace, TOP);
  assert.equal(result.surface, canvas);
  assert.equal(result.callback, callback);
  assert.equal(result.measureSharedFrames, false);
  assert.deepEqual(result.configuration, DEFAULTS);
  assert.ok(Object.isFrozen(result.configuration));
  values.pixelRatio = 3;
  values.restoreTimeoutMs = 1;
  values.measureSharedFrames = true;
  values.pageBatching = 'single-page';
  values.prepareLayerPrograms = true;
  values.sampling = 'hardware';
  assert.equal(result.measureSharedFrames, false);
  assert.deepEqual(result.configuration, DEFAULTS);
  assert.deepEqual(trace, TOP, 'configuration reads must not reread caller getters');
});

test('UNIT GLP02 a getter cause precedes semantics and stops only later option reads', () => {
  for (const stop of [
    'restoreTimeoutMs',
    'maxUploadBytes',
    'pageBatching',
    'preserveDrawingBuffer',
    'presentationResize',
    'prepareLayerPrograms',
    'sampling'
  ]) {
    const trace = [],
      cause = Object.freeze({ stop });
    const input = Object.defineProperties(
      {},
      Object.fromEntries(
        TOP.map(key => [
          key,
          {
            get() {
              trace.push(key);
              if (key === stop) throw cause;
              return key === 'canvas' ? canvas : key === 'maxBackingPixels' ? -1 : undefined;
            }
          }
        ])
      )
    );
    assert.throws(
      () => admitSharedWebGL2Options(input),
      error => error === cause
    );
    assert.deepEqual(trace, TOP.slice(0, TOP.indexOf(stop) + 1));
  }
});

test('UNIT GLP03 option scalar domains preserve lowered caps without coercion', () => {
  for (const key of numericCaps) {
    for (const value of [1, DEFAULTS[key]]) assert.equal(admit({ [key]: value }).configuration[key], value, key);
    for (const value of [0, -1, 0.5, NaN, Infinity, -Infinity, DEFAULTS[key] + 1, '1', null])
      assert.throws(() => admit({ [key]: value }), key + ': ' + String(value));
  }
  for (const value of [0.25, 3.5, Number.MAX_VALUE])
    assert.equal(admit({ pixelRatio: value }).configuration.pixelRatio, value);
  for (const value of [0, -1, NaN, Infinity, '1', null]) assert.throws(() => admit({ pixelRatio: value }));
  for (const value of [false, true]) assert.equal(admit({ enableReadback: value }).configuration.enableReadback, value);
  for (const value of [0, 1, 'true', null]) assert.throws(() => admit({ enableReadback: value }));
  assert.equal(admit().measureSharedFrames, false);
  assert.equal(admit({ measureSharedFrames: true }).measureSharedFrames, true);
  assert.equal(admit({ measureSharedFrames: false }).measureSharedFrames, false);
  for (const value of [null, 0, 1, 'true'])
    assert.throws(() => admit({ measureSharedFrames: value }), { name: 'TypeError', message: 'measureSharedFrames' });
  assert.equal(admit().configuration.preserveDrawingBuffer, false);
  for (const value of [false, true])
    assert.equal(admit({ preserveDrawingBuffer: value }).configuration.preserveDrawingBuffer, value);
  for (const value of [null, 0, 1, 'true'])
    assert.throws(() => admit({ preserveDrawingBuffer: value }), {
      name: 'TypeError',
      message: 'preserveDrawingBuffer'
    });
  assert.equal(admit().configuration.prepareLayerPrograms, false);
  for (const value of [false, true])
    assert.equal(admit({ prepareLayerPrograms: value }).configuration.prepareLayerPrograms, value);
  for (const value of [null, 0, 1, 'true'])
    assert.throws(() => admit({ prepareLayerPrograms: value }), {
      name: 'TypeError',
      message: 'prepareLayerPrograms'
    });
  assert.equal(admit().configuration.presentationResize, 'direct');
  for (const value of ['direct', 'stable'])
    assert.equal(admit({ presentationResize: value }).configuration.presentationResize, value);
  for (const value of [null, false, 0, {}, 'auto'])
    assert.throws(() => admit({ presentationResize: value }), { name: 'TypeError', message: 'presentationResize' });
  assert.throws(() => admit({ presentationResize: 'stable', enableReadback: true }), {
    name: 'TypeError',
    message: 'presentationResize'
  });
  assert.equal(admit().configuration.pageBatching, 'multi-page');
  for (const value of ['multi-page', 'single-page'])
    assert.equal(admit({ pageBatching: value }).configuration.pageBatching, value);
  for (const value of [null, false, 1, {}, 'single', 'auto', 'unknown'])
    assert.throws(() => admit({ pageBatching: value }), { name: 'TypeError', message: 'pageBatching' });
  assert.equal(admit().configuration.sampling, 'exact');
  for (const value of ['exact', 'hardware']) assert.equal(admit({ sampling: value }).configuration.sampling, value);
  for (const value of [null, false, 1, {}, 'linear', 'auto', 'unknown'])
    assert.throws(() => admit({ sampling: value }), { name: 'TypeError', message: 'sampling' });
  assert.equal(admit().callback, undefined);
  const callback = () => {};
  assert.equal(admit({ onDiagnostic: callback }).callback, callback);
  for (const value of [null, 1, {}, 'callback']) assert.throws(() => admit({ onDiagnostic: value }));
  for (const value of [undefined, null, false, 1, 'options', () => {}])
    assert.throws(() => admitSharedWebGL2Options(value));
  for (const value of [undefined, null, false, 1, 'canvas', () => {}]) assert.throws(() => admit({ canvas: value }));
});

test('UNIT GLP04 output alpha is one of two values and restore timeout has a distinct maximum', () => {
  assert.equal(admit().configuration.outputAlpha, 'premultiplied');
  assert.equal(admit({ outputAlpha: 'opaque' }).configuration.outputAlpha, 'opaque');
  for (const value of [null, 'opaque-ish', 1]) assert.throws(() => admit({ outputAlpha: value }));
  assert.equal(admit().configuration.restoreTimeoutMs, 10000);
  for (const value of [1, 10000, 10001, 30000])
    assert.equal(admit({ restoreTimeoutMs: value }).configuration.restoreTimeoutMs, value);
  for (const value of [0, -1, 0.5, 30001, NaN, Infinity, '10000', null])
    assert.throws(() => admit({ restoreTimeoutMs: value }));
});

test('UNIT GLP05 original payloads use literal whole-record ranges including final UBO padding', () => {
  const draws = Object.freeze([draw(3, 7), draw(6, 9)]);
  const before = draws.flatMap(d => [Array.from(d.data), Array.from(d.uniform)]);
  const cases = [
    [4, 128, 256, [0, 128]],
    [12, 132, 264, [0, 132]],
    [16, 128, 256, [0, 128]],
    [256, 256, 512, [0, 256]]
  ];
  for (const [alignment, sharedStride, uniformBytes, sharedOffsets] of cases) {
    assert.deepEqual(qualifySharedWebGL2Alignment(alignment), { sharedStride });
    const plan = planSharedWebGL2Arenas(draws, alignment);
    assert.equal(plan.vertexBytes, 468);
    assert.equal(plan.uniformBytes, uniformBytes);
    assert.equal(plan.regionTable, undefined);
    assert.deepEqual(
      plan.sharedRanges.map(r => [r.vertexOffset, r.firstVertex, r.uniformOffset, r.uniformSize]),
      [
        [0, 0, sharedOffsets[0], 128],
        [156, 3, sharedOffsets[1], 128]
      ]
    );
    for (let i = 0; i < draws.length; i++) assert.equal(plan.sharedRanges[i].draw, draws[i]);
  }
  assert.deepEqual(
    draws.flatMap(d => [Array.from(d.data), Array.from(d.uniform)]),
    before
  );
});

test('UNIT GLP06 a record without draws is planned, and an alignment outside the finite domain refuses', () => {
  const empty = planSharedWebGL2Arenas([], 12);
  assert.deepEqual(
    [empty.vertexBytes, empty.uniformBytes, empty.sharedRanges, empty.regionTable],
    [0, 0, [], undefined]
  );
  for (const value of [3, 0, -4, 6, 257, 12.5, NaN, Infinity, '12']) {
    assert.throws(() => qualifySharedWebGL2Alignment(value));
    assert.throws(() => planSharedWebGL2Arenas([], value));
  }
  // Individual native block-size qualification belongs to Host startup. U above
  // 128 bytes is valid metadata; MAX_UNIFORM_BLOCK_SIZE is not an arena cap.
});

test('UNIT GLP07 finite draw and byte arithmetic refuses overflow without large payload copies', () => {
  const unit = draw();
  const full = planSharedWebGL2Arenas(Array(65536).fill(unit), 256);
  assert.equal(full.vertexBytes, 10223616);
  assert.equal(full.uniformBytes, 16777216);
  assert.equal(full.sharedRanges.length, 65536);
  assert.equal(full.sharedRanges[65535].uniformOffset, 16776960);
  assert.throws(() => planSharedWebGL2Arenas(Array(65537).fill(unit), 256));
  for (const bad of [
    { ...unit, vertexCount: 0 },
    { ...unit, vertexCount: 4 },
    { ...unit, uniform: new Uint8Array(127) }
  ])
    assert.throws(() => planSharedWebGL2Arenas([bad], 12));
  // Numeric-only UNIT metadata, deliberately not uploadable SDK/native payloads.
  // The nominal V cap is not 52/156-byte aligned; no valid exact-cap frame is claimed.
  const numericDraw = bytes => ({
    prepared: {},
    data: { byteLength: bytes },
    vertexCount: bytes / 52,
    uniform: { byteLength: 128 }
  });
  assert.equal(planSharedWebGL2Arenas([numericDraw(33554352)], 4).vertexBytes, 33554352);
  for (const bytes of [33554508, Number.MAX_SAFE_INTEGER, Infinity, -156])
    assert.throws(() => planSharedWebGL2Arenas([numericDraw(bytes)], 4));
});

test('UNIT GLP08 pending arena checks are pure and must be repeated for a changed owner snapshot', () => {
  const plan = planSharedWebGL2Arenas([draw(3), draw(6)], 12);
  const snapshot = { vertexBytes: plan.vertexBytes, uniformBytes: plan.uniformBytes };
  assert.deepEqual(snapshot, { vertexBytes: 468, uniformBytes: 264 });
  checkSharedWebGL2ArenaCapacity(plan, owner());
  // Exact-fit/+1 are arithmetic-only counter controls, not reachable Host frames.
  const exact = owner(67108864 - 468, 33554432 - 264);
  checkSharedWebGL2ArenaCapacity(plan, exact);
  assert.throws(() => checkSharedWebGL2ArenaCapacity(plan, owner(exact.pendingVertexArenaBytes + 1, 0)));
  assert.throws(() => checkSharedWebGL2ArenaCapacity(plan, owner(0, exact.pendingUniformArenaBytes + 1)));
  for (const bad of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => checkSharedWebGL2ArenaCapacity(plan, owner(bad, 0)));
    assert.throws(() => checkSharedWebGL2ArenaCapacity(plan, owner(0, bad)));
  }
  assert.deepEqual(exact, owner(67108864 - 468, 33554432 - 264));
  assert.deepEqual({ vertexBytes: plan.vertexBytes, uniformBytes: plan.uniformBytes }, snapshot);
  // Host controls must separately prove the final recheck happens before serial,
  // owner and native commit. This unit only establishes the reusable pure check.
});

test('UNIT GLP09 the region table is planned in whole windows at aligned offsets, only for a record with a sampled draw', () => {
  const rows = count => Uint32Array.from({ length: 12 * count }, (_value, index) => index + 1);
  // No draw with a region: no table, whether or not rows are offered.
  assert.equal(planSharedWebGL2Arenas([draw(3, 1)], 256, rows(5)).regionTable, undefined);
  assert.equal(planSharedWebGL2Arenas([], 256, rows(5)).regionTable, undefined);
  // One window is always the whole 16,368-byte block, however few regions it holds.
  for (const alignment of [4, 12, 16, 256]) {
    const table = rows(5),
      plan = planSharedWebGL2Arenas([draw(3, 1), draw(3, 2, 0)], alignment, table);
    assert.deepEqual(
      [plan.regionTable.bytes, plan.regionTable.windows.length, plan.regionTable.windows[0].offset],
      [16368, 1, 0]
    );
    assert.deepEqual(Array.from(plan.regionTable.windows[0].data), Array.from(table));
    // The table is its own buffer and no part of the uniform arena.
    assert.equal(plan.uniformBytes, 2 * Math.ceil(128 / alignment) * alignment);
  }
  // 341 regions fill one window; the 342nd starts the next, at the next aligned offset.
  for (const [alignment, stride] of [
    [4, 16368],
    [12, 16368],
    [16, 16368],
    [32, 16384],
    [256, 16384]
  ]) {
    const table = rows(700),
      plan = planSharedWebGL2Arenas([draw(3, 1, 0), draw(3, 2, 2)], alignment, table);
    assert.equal(plan.regionTable.stride, stride);
    assert.equal(plan.regionTable.bytes, 2 * stride + 16368);
    assert.deepEqual(
      plan.regionTable.windows.map(part => [part.offset, part.data.length / 12]),
      [
        [0, 341],
        [stride, 341],
        [2 * stride, 18]
      ]
    );
    assert.equal(plan.regionTable.windows[1].data[0], 12 * 341 + 1);
    assert.equal(plan.regionTable.windows[2].data[12 * 18 - 1], 12 * 700);
  }
  assert.deepEqual(
    planSharedWebGL2Arenas([draw(3, 1, 0)], 256, rows(341)).regionTable.windows.map(part => part.data.length / 12),
    [341]
  );
  assert.equal(planSharedWebGL2Arenas([draw(3, 1, 12)], 256, rows(4096)).regionTable.bytes, 12 * 16384 + 16368);
  // A sampled draw needs the rows, and its window must be one the rows reach.
  assert.throws(() => planSharedWebGL2Arenas([draw(3, 1, 0)], 256));
  assert.throws(() => planSharedWebGL2Arenas([draw(3, 1, 0)], 256, rows(0)));
  assert.throws(() => planSharedWebGL2Arenas([draw(3, 1, 1)], 256, rows(341)));
  assert.throws(() => planSharedWebGL2Arenas([draw(3, 1, 0)], 256, rows(4097)));
  assert.throws(() => planSharedWebGL2Arenas([draw(3, 1, 0)], 256, new Uint32Array(13)));
});

test('UNIT GLP10 each buffer of a record is one block: rows one after another, blocks at their stride, the table up to its last row', () => {
  const rows = count => Uint32Array.from({ length: 12 * count }, (_value, index) => index + 1);
  const draws = Object.freeze([draw(3, 7, 0), draw(6, 9, 0)]);
  const plan = planSharedWebGL2Arenas(draws, 256, rows(700));
  const vertices = packSharedWebGL2Vertices(plan);
  assert.equal(vertices.length, 9 * 13);
  assert.deepEqual([...vertices.subarray(0, 39)], Array(39).fill(7));
  assert.deepEqual([...vertices.subarray(39)], Array(78).fill(9));
  // Blocks at 0 and 256, the bytes between them zero; nothing after the last block.
  const uniforms = packSharedWebGL2Uniforms(plan);
  assert.equal(uniforms.length, 256 + 128);
  assert.deepEqual([...uniforms.subarray(0, 128)], Array(128).fill(7));
  assert.deepEqual([...uniforms.subarray(128, 256)], Array(128).fill(0));
  assert.deepEqual([...uniforms.subarray(256)], Array(128).fill(9));
  // An alignment of twelve gives a stride of 132.
  const packed = packSharedWebGL2Uniforms(planSharedWebGL2Arenas(draws, 12, rows(700)));
  assert.equal(packed.length, 132 + 128);
  assert.deepEqual([...packed.subarray(128, 136)], [0, 0, 0, 0, 9, 9, 9, 9]);
  // Three windows at a stride of 16,384: two whole, the last up to its eighteenth row.
  const table = packSharedWebGL2RegionTable(plan.regionTable);
  assert.equal(table.byteLength, 2 * 16384 + 18 * 48);
  assert.equal(table[0], 1);
  assert.equal(table[16384 / 4], 12 * 341 + 1);
  assert.equal(table[table.length - 1], 12 * 700);
  assert.deepEqual([...table.subarray(16368 / 4, 16384 / 4)], [0, 0, 0, 0]);
  // A record of one draw uploads its rows as they are, and a table of one window its rows as they are.
  const one = planSharedWebGL2Arenas([draws[0]], 256, rows(20));
  assert.equal(packSharedWebGL2Vertices(one), draws[0].data);
  assert.equal(packSharedWebGL2RegionTable(one.regionTable), one.regionTable.windows[0].data);
  // The draws' own arrays are not written.
  assert.deepEqual([...draws[1].uniform], Array(128).fill(9));
});

test('Immediate vertex uploads reuse bounded storage, never the staged or single-draw rows', () => {
  const upload = new SharedWebGL2VertexUpload();
  const large = planSharedWebGL2Arenas([draw(9, 3), draw(6, 5)], 256);
  const small = planSharedWebGL2Arenas([draw(3, 8), draw(3, 9)], 256);
  const staged = packSharedWebGL2Vertices(large);
  let first;
  upload.write(large, data => {
    first = data.buffer;
    assert.notEqual(first, staged.buffer);
    upload.write(small, inner => {
      assert.notEqual(inner.buffer, first);
      assert.deepEqual(inner, packSharedWebGL2Vertices(small));
    });
    assert.deepEqual(data, staged);
  });
  assert.throws(
    () =>
      upload.write(large, () => {
        throw Error('lost');
      }),
    /lost/
  );
  upload.write(small, data => {
    assert.equal(data.buffer, first);
    assert.equal(data.byteLength, small.vertexBytes);
    assert.deepEqual(data, packSharedWebGL2Vertices(small));
  });
  const one = draw(3);
  upload.write(planSharedWebGL2Arenas([one], 256), data => assert.equal(data, one.data));
  const huge = planSharedWebGL2Arenas([draw(30000), draw(30000)], 256);
  upload.write(huge, data => assert.equal(data.byteLength, huge.vertexBytes));
  upload.write(large, data => assert.equal(data.buffer, first));
  upload.clear();
  upload.write(large, data => assert.notEqual(data.buffer, first));
  assert.deepEqual(staged, packSharedWebGL2Vertices(large));
});
