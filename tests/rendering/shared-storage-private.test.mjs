// SPDX-License-Identifier: Apache-2.0
// CPU UNIT: synthetic already-prepared metadata verifies fees and ordering.
// Genuine public ImageData2D supplies the bounded cold-copy witnesses.
// Missing new helper availability is RED, not a native or SDK acceptance result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createImageData2D } from '@egret/engine';
import {
  SharedStorageError2D,
  planSharedStorageFees2D,
  withSharedReadbackLayout2D,
  checkSharedCapacity2D,
  materializeSharedPages2D,
  sharedPageNeeds2D
} from '../../packages/engine/dist/web/shared/sharedSubmissionStorage2D.js';
import { canonicalPage } from '../../tools/shared-rendering/oracle.mjs';
import * as gpu from '../../packages/engine/dist/web/shared/prepareSharedSubmission2D.js';

const MiB = 1024 * 1024;
const limits = Object.freeze({
  maxUploadBytes: 32 * MiB,
  maxPendingUploadBytes: 64 * MiB,
  maxPendingFrames: 2,
  maxReadbackBytes: 64 * MiB,
  maxPendingGeometryBytes: 32 * MiB
});
const owner = () => ({
  pendingFrames: 0,
  pendingUploadBytes: 0,
  pendingReadbackBytes: 0,
  pendingTextureBytes: 0,
  pendingGeometryBytes: 0,
  pendingColorBytes: 0,
  pendingCanonicalBytes: 0,
  serial: 0
});
const prepared = (changes = {}) => ({
  width: 65,
  height: 2,
  upload: 8,
  pageBytes: 8,
  geometryBytes: 44,
  entries: [],
  frame: { pages: [] },
  effects: { groups: [], depth: 0, targetCount: 0, uniformBytes: 0 },
  ...changes
});
const hardware = (changes = {}) => ({ maxTextureDimension2D: 16384, maxBufferSize: 128 * MiB, ...changes });
const reason = expected => error => error instanceof SharedStorageError2D && error.reason === expected;
const tight = (p = prepared(), options = limits) => {
  const fees = planSharedStorageFees2D(p, options);
  return {
    ...withSharedReadbackLayout2D(fees, {
      rowPitch: 4 * p.width,
      staging: 4 * p.width * p.height,
      output: 4 * p.width * p.height
    }),
    projectionPlan: { views: [], commandViews: [], projectionBytes: p.pageBytes, scratchBytes: 0 }
  };
};

test('UNIT SST01 shared fee identity survives the WebGPU compatibility facade', () => {
  assert.equal(gpu.SharedStorageError2D, SharedStorageError2D);
  assert.equal(gpu.checkSharedCapacity2D, checkSharedCapacity2D);
  assert.equal(gpu.materializeSharedPages2D, materializeSharedPages2D);
  const p = prepared(),
    fees = planSharedStorageFees2D(p, limits);
  assert.equal(fees.prepared, p);
  assert.equal(fees.options, limits);
  assert.equal(fees.upload, 8);
  assert.equal(fees.colorBytes, 520);
});

test('UNIT SST02 concrete GL tight rows and original WebGPU 256-byte rows have distinct fees', () => {
  const p = prepared(),
    gl = tight(p),
    w = gpu.planSharedSubmission2D(p, limits, hardware(), owner(), true);
  assert.deepEqual([gl.rowPitch, gl.staging, gl.output], [260, 520, 520]);
  assert.deepEqual([w.rowPitch, w.staging, w.output], [512, 1024, 520]);
  assert.equal(gl.upload, w.upload);
  assert.equal(gl.colorBytes, w.colorBytes);
  const none = gpu.planSharedSubmission2D(p, limits, hardware(), owner(), false);
  assert.deepEqual([none.rowPitch, none.staging, none.output], [0, 0, 0]);
  assert.equal(none.prepared, p);
  assert.equal(none.options, limits);
  const fees = planSharedStorageFees2D(p, { ...limits, maxReadbackBytes: 1040 });
  assert.doesNotThrow(() => withSharedReadbackLayout2D(fees, { rowPitch: 260, staging: 520, output: 520 }));
  assert.throws(
    () =>
      withSharedReadbackLayout2D(planSharedStorageFees2D(p, { ...limits, maxReadbackBytes: 1039 }), {
        rowPitch: 260,
        staging: 520,
        output: 520
      }),
    reason('budget')
  );
});

test('UNIT SST03 logical upload and color caps retain exact-fit and plus-one refusal', () => {
  assert.equal(planSharedStorageFees2D(prepared({ width: 4096, height: 4096 }), limits).colorBytes, 64 * MiB);
  assert.throws(() => planSharedStorageFees2D(prepared({ width: 4097, height: 4096 }), limits), reason('budget'));
  assert.equal(planSharedStorageFees2D(prepared({ upload: 32 * MiB }), limits).upload, 32 * MiB);
  assert.throws(() => planSharedStorageFees2D(prepared({ upload: 32 * MiB + 1 }), limits), reason('budget'));
});

test('UNIT SST04 all pending dimensions retain exact remaining capacity and serial priority', () => {
  const s = tight(prepared(), limits);
  const cases = [
    ['pendingFrames', 'pending-frames', 2, 1],
    ['pendingUploadBytes', 'pending-upload', 64 * MiB, 8],
    ['pendingReadbackBytes', 'pending-readback', 64 * MiB, 1040],
    ['pendingGeometryBytes', 'pending-geometry', 32 * MiB, 44],
    ['pendingColorBytes', 'pending-color', 128 * MiB, 520]
  ];
  for (const [key, expected, cap, amount] of cases) {
    assert.doesNotThrow(() => checkSharedCapacity2D(s, { ...owner(), [key]: cap - amount }), key + ' exact fit');
    assert.throws(
      () => checkSharedCapacity2D(s, { ...owner(), [key]: cap - amount + 1 }),
      error => {
        assert.ok(reason('backpressure')(error));
        const { details } = error;
        assert.equal(details.reason, expected);
        assert.equal(details.requestedBytes ?? details.requestedFrames, cap + 1);
        assert.equal(details.limitBytes ?? details.limitFrames, cap);
        return true;
      },
      key + ' plus one'
    );
  }
  assert.doesNotThrow(() => checkSharedCapacity2D(s, { ...owner(), serial: Number.MAX_SAFE_INTEGER - 1 }));
  assert.throws(() => checkSharedCapacity2D(s, { ...owner(), serial: Number.MAX_SAFE_INTEGER }), reason('serial'));
  assert.throws(
    () => checkSharedCapacity2D(s, { ...owner(), pendingFrames: 2, serial: Number.MAX_SAFE_INTEGER }),
    reason('backpressure')
  );
  for (const invalid of [-1, NaN, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => checkSharedCapacity2D(s, { ...owner(), pendingFrames: invalid }), reason('backpressure'));
});

test('UNIT pending color uses the recorded effect charge regardless of backing size', () => {
  const storage = { ...tight(), effectBytes: 48 };
  const held = { ...owner(), pendingColorBytes: 128 * MiB - storage.colorBytes - 48 };
  assert.doesNotThrow(() => checkSharedCapacity2D(storage, held));
  assert.throws(
    () => checkSharedCapacity2D(storage, { ...held, pendingColorBytes: held.pendingColorBytes + 1 }),
    error => {
      assert.ok(reason('backpressure')(error));
      assert.equal(error.details.reason, 'pending-color');
      assert.equal(error.details.requestedBytes, 128 * MiB + 1);
      assert.equal(error.details.limitBytes, 128 * MiB);
      return true;
    }
  );
});

test('UNIT SST05 the bytes of pages and of their conversion never hold a frame back', () => {
  const s = tight(prepared({ pageBytes: 16 * MiB }));
  for (const key of ['pendingTextureBytes', 'pendingCanonicalBytes'])
    assert.doesNotThrow(() => checkSharedCapacity2D(s, { ...owner(), [key]: 512 * MiB }), key);
});

test('UNIT SST06 WebGPU wrapper keeps fee then native limit then pending precedence', () => {
  let deviceReads = 0,
    pendingReads = 0;
  const badDevice = {
    get maxTextureDimension2D() {
      deviceReads++;
      return 64;
    },
    get maxBufferSize() {
      deviceReads++;
      return 1;
    }
  };
  const busy = {
    ...owner(),
    get pendingFrames() {
      pendingReads++;
      return 2;
    }
  };
  assert.throws(
    () => gpu.planSharedSubmission2D(prepared({ upload: 32 * MiB + 1 }), limits, badDevice, busy, true),
    reason('budget')
  );
  assert.equal(deviceReads, 0);
  assert.equal(pendingReads, 0);
  assert.throws(() => gpu.planSharedSubmission2D(prepared(), limits, badDevice, busy, true), reason('device'));
  assert.ok(deviceReads > 0);
  assert.equal(pendingReads, 0);
  assert.throws(() => gpu.planSharedSubmission2D(prepared(), limits, hardware(), busy, true), reason('backpressure'));
  assert.equal(pendingReads, 1);
  assert.throws(
    () => gpu.planSharedSubmission2D(prepared(), limits, hardware({ maxBufferSize: 1023 }), owner(), true),
    reason('device')
  );
  assert.doesNotThrow(() =>
    gpu.planSharedSubmission2D(prepared(), limits, hardware({ maxBufferSize: 1024 }), owner(), true)
  );
  assert.throws(
    () =>
      gpu.planSharedSubmission2D(
        prepared({ entries: [{ kind: 'draw', vertexReservation: 3 }] }),
        limits,
        hardware({ maxBufferSize: 131 }),
        owner(),
        false
      ),
    reason('device')
  );
});

test('UNIT SST07 cold materialization retains actual page identity and independently owned canonical bytes', () => {
  const image = createImageData2D({ width: 2, height: 1, pixels: new Uint8Array([255, 0, 0, 128, 0, 255, 0, 255]) });
  const p = prepared({ frame: { pages: [{ source: image }] } });
  const s = gpu.planSharedSubmission2D(p, limits, hardware(), owner(), false);
  assert.equal(s.projectionPlan.views[0].image, image);
  assert.deepEqual(s.projectionPlan.views[0].region, { x: 0, y: 0, width: 2, height: 1 });
  const ready = materializeSharedPages2D(s, new Set());
  assert.deepEqual(ready, { projections: [undefined], canonicalBytes: 0, unread: [] });
  const cold = materializeSharedPages2D(s, new Set([0]));
  assert.equal(cold.canonicalBytes, 8);
  assert.deepEqual([...cold.projections[0]], [187, 0, 0, 128, 0, 255, 0, 255]);
  cold.projections[0].fill(0);
  const again = materializeSharedPages2D(s, new Set([0]));
  assert.notEqual(again.projections[0], cold.projections[0]);
  assert.deepEqual([...again.projections[0]], [187, 0, 0, 128, 0, 255, 0, 255]);
  assert.throws(
    () =>
      gpu.planSharedSubmission2D(
        prepared({ width: 1, height: 1, frame: { pages: [{ source: image }] } }),
        limits,
        hardware({ maxTextureDimension2D: 1 }),
        owner(),
        false
      ),
    reason('device')
  );
});

test('UNIT SST08 a page the Host holds is not read', () => {
  let imageReads = 0;
  const s = {
    ...tight(),
    projectionPlan: {
      views: [
        {
          byteLength: 8,
          get image() {
            imageReads++;
            throw new Error('unexpected source read');
          }
        }
      ],
      commandViews: [],
      projectionBytes: 8,
      scratchBytes: 0
    }
  };
  assert.deepEqual(materializeSharedPages2D(s, new Set()), { projections: [undefined], canonicalBytes: 0, unread: [] });
  assert.equal(imageReads, 0);
});

test('UNIT SST09 the page bytes of a frame bound neither pending pages nor conversion memory, whatever is given', () => {
  for (const maxFramePageBytes of [undefined, 1 * MiB, 16 * MiB, 1024 * MiB]) {
    const s = tight(prepared({ pageBytes: 1 * MiB }), { ...limits, maxFramePageBytes });
    for (const pending of [2 * MiB, 128 * MiB, 1024 * MiB])
      assert.doesNotThrow(() =>
        checkSharedCapacity2D(s, { ...owner(), pendingTextureBytes: pending, pendingCanonicalBytes: pending })
      );
  }
});

test('UNIT cold page materialization matches the scalar reference for every alpha and channel byte', () => {
  const width = 256,
    height = 257,
    pixels = new Uint8Array(width * height * 4);
  for (let alpha = 0; alpha < 256; alpha++)
    for (let code = 0; code < width; code++) {
      const offset = 4 * (alpha * width + code);
      pixels.set([code, 255 - code, (code + 97) & 255, alpha], offset);
    }
  // The final partial block is transparent at every sampled pair but has opaque and translucent details.
  const tail = 4 * width * 256;
  pixels.set([240, 16, 70, 0, 80, 30, 240, 255, 150, 40, 90, 117], tail + 4 * (width - 3));
  const image = createImageData2D({ width, height, pixels }),
    bytes = image.byteLength;
  const storage = {
    ...tight(),
    projectionPlan: {
      views: [{ image, region: { x: 0, y: 0, width, height }, byteLength: bytes }],
      commandViews: [],
      projectionBytes: bytes,
      scratchBytes: bytes
    }
  };
  const result = materializeSharedPages2D(storage, new Set([0]), owner());
  assert.equal(result.canonicalBytes, bytes);
  assert.deepEqual(result.projections[0], canonicalPage(width, height, pixels).bytes);
});

test('UNIT SST10 a frame uploads its rows to one vertex buffer and its blocks to one uniform buffer, of size classes', () => {
  // Size classes: powers of two from 4 KiB, never more than the device's largest buffer, in whole words.
  assert.deepEqual(
    [1, 4096, 4097, 9000, 70000].map(bytes => gpu.sharedBufferClass2D(bytes, 128 * MiB)),
    [4096, 4096, 8192, 16384, 131072]
  );
  assert.equal(gpu.sharedBufferClass2D(5000, 6002), 6000);
  const block = (fill = 1) => new Uint8Array(128).fill(fill);
  const draw = (rows, uniform) => ({ data: new Float32Array(13 * rows).fill(rows), uniform });
  const shared = block(3);
  // Two draws share a block: it has one place, and each draw binds it there.
  const draws = [draw(6, block(1)), draw(3, shared), draw(12, shared), draw(6, block(4))];
  const layout = gpu.planSharedUploadLayout2D(draws, 16368, [576], [80], 128 * MiB);
  assert.deepEqual(layout.vertexSegments, [{ used: 27 * 52, size: 4096 }]);
  assert.deepEqual(
    layout.vertexPlaces.map(place => [place.segment, place.offset / 52]),
    [
      [0, 0],
      [0, 6],
      [0, 9],
      [0, 21]
    ]
  );
  assert.deepEqual(
    layout.blockPlaces.map(place => place.offset),
    [0, 256, 256, 512]
  );
  assert.deepEqual(layout.regionPlace, { segment: 0, offset: 768 });
  // The region table's windows start at multiples of 16,384 from its place; the effect and layer blocks follow it.
  assert.deepEqual(layout.effectPlaces, [{ segment: 0, offset: 768 + 16384 }]);
  assert.deepEqual(layout.layerPlaces, [{ segment: 0, offset: 768 + 16384 + 768 }]);
  assert.deepEqual(layout.uniformSegments, [{ used: 768 + 16384 + 768 + 80, size: 32768 }]);
  const rows = gpu.packSharedVertexSegment2D(layout, 0, draws);
  assert.deepEqual(
    [rows.length, rows[0], rows[13 * 6], rows[13 * 9], rows[13 * 21], rows[rows.length - 1]],
    [27 * 13, 6, 3, 12, 6, 6]
  );
  const regions = new Uint32Array(16368 / 4).fill(7),
    effect = new Float32Array(144).fill(2),
    layer = new Float32Array(20).fill(5);
  const bytes = gpu.packSharedUniformSegment2D(layout, 0, {
    blocks: draws.map(d => d.uniform),
    regions,
    effects: [effect],
    layers: [layer]
  });
  assert.equal(bytes.length, layout.uniformSegments[0].used);
  assert.deepEqual([bytes[0], bytes[127], bytes[128], bytes[255], bytes[256], bytes[512]], [1, 1, 0, 0, 3, 4]);
  assert.deepEqual([...new Uint32Array(bytes.buffer, 768, 2)], [7, 7]);
  assert.deepEqual([...new Float32Array(bytes.buffer, 768 + 16384, 2)], [2, 2]);
  assert.deepEqual([...new Float32Array(bytes.buffer, 768 + 16384 + 768, 20)], Array(20).fill(5));
  // A frame of one draw uploads its rows as they are.
  const single = gpu.planSharedUploadLayout2D([draws[0]], 0, [], [], 128 * MiB);
  assert.equal(gpu.packSharedVertexSegment2D(single, 0, [draws[0]]), draws[0].data);
  assert.equal(single.regionPlace, undefined);
  assert.deepEqual(single.uniformSegments, [{ used: 128, size: 4096 }]);
});

test("UNIT SST11 a frame larger than the device's largest buffer takes another buffer where one is full, splitting no part", () => {
  const draw = rows => ({ data: new Float32Array(13 * rows), uniform: new Uint8Array(128) });
  // A largest buffer of 16,368 bytes holds the region table alone and 314 rows of 52 bytes.
  const draws = [draw(200), draw(200), draw(100)];
  const layout = gpu.planSharedUploadLayout2D(draws, 16368, [], [], 16368);
  assert.deepEqual(
    layout.vertexSegments.map(segment => segment.used),
    [200 * 52, 300 * 52]
  );
  assert.ok(layout.vertexSegments.every(segment => segment.size <= 16368 && segment.size >= segment.used));
  assert.deepEqual(
    layout.vertexPlaces.map(place => [place.segment, place.offset]),
    [
      [0, 0],
      [1, 0],
      [1, 200 * 52]
    ]
  );
  // Three blocks fill one uniform buffer; the table does not fit after them and starts a second.
  assert.deepEqual(
    layout.blockPlaces.map(place => [place.segment, place.offset]),
    [
      [0, 0],
      [0, 256],
      [0, 512]
    ]
  );
  assert.deepEqual(layout.regionPlace, { segment: 1, offset: 0 });
  assert.deepEqual(
    layout.uniformSegments.map(segment => [segment.used, segment.size]),
    [
      [640, 4096],
      [16368, 16368]
    ]
  );
  const second = gpu.packSharedVertexSegment2D(layout, 1, draws);
  assert.equal(second.length, 300 * 13);
});

test('UNIT SST12 an image of data is asked for whether a draw samples it or not, whole or not at all, and beside the page', () => {
  const image = createImageData2D({ width: 256, height: 256, pixels: new Uint8Array(4 * 65536).fill(7) }),
    view = encoding => ({ image, region: { x: 0, y: 0, width: 256, height: 256 }, byteLength: 262144, encoding }),
    storage = {
      ...tight(),
      projectionPlan: { views: [view('page'), view('data'), view(undefined)], commandViews: [] }
    };
  const needs = sharedPageNeeds2D(storage, [0]);
  assert.deepEqual(
    needs.map(({ index, encoding, halfBytes }) => [index, encoding, halfBytes]),
    [
      [0, 'page', 65536],
      [1, 'data', 0]
    ]
  );
  assert.ok(needs.every(({ source }) => source === image));
});

test("UNIT SST13 an image that cannot be read again is left out, and the bytes of the others are the frame's", () => {
  const reloadable = createImageData2D[Symbol.for('egret.contracts.imageData2D.reloadable')];
  let reads = 0;
  const good = reloadable(1, 1, () => (reads++, new Uint8Array([1, 2, 3, 255]))),
    bad = reloadable(1, 1, () => {
      throw new Error('gone');
    }),
    views = [good, bad, good].map(image => ({ image, byteLength: 4, levels: 1 })),
    diagnostics = {
      canonicalBytes: 0,
      scratchBytes: 0,
      highCanonicalBytes: 0,
      highScratchBytes: 0,
      highTemporaryBytes: 0
    };
  const pages = materializeSharedPages2D(
    { ...tight(), projectionPlan: { views } },
    { has: index => index < 2 },
    diagnostics
  );
  assert.deepEqual([...pages.projections[0]], [1, 2, 3, 255]);
  assert.deepEqual(pages.projections.slice(1), [undefined, undefined]);
  assert.deepEqual([pages.canonicalBytes, diagnostics.canonicalBytes, reads], [4, 4, 1]);
  assert.deepEqual(
    pages.unread.map(({ index, cause }) => [index, cause.cause.message]),
    [[1, 'gone']]
  );
});
