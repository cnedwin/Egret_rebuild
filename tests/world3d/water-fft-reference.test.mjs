// SPDX-License-Identifier: Apache-2.0
// The direct DFT checks the CPU mathematics. The recorder checks command
// order and resource lifetime only. It never evaluates or validates WGSL.
import assert from 'node:assert/strict';
import test from 'node:test';
import { spectrum, evolved, directInverse, butterflyInverse, errors } from './water-fft-math.mjs';
import { createWaterFftProbe } from './water-fft-probe.mjs';

test('positive and negative travelling modes have independent energy and produce real heights', () => {
  const a = spectrum({ size: 16, seed: 563 }),
    b = spectrum({ size: 16, seed: 563, reversePower: 0 });
  assert.deepEqual(a, spectrum({ size: 16, seed: 563 }));
  const east = 4 * 5,
    west = 4 * (16 - 5);
  assert.ok(Math.hypot(...a.data.subarray(east, east + 2)) > 0);
  assert.ok(Math.hypot(...a.data.subarray(west, west + 2)) > 0);
  assert.equal(Math.hypot(...b.data.subarray(west, west + 2)), 0);
  const frame = evolved(a, 2);
  assert.notDeepEqual(frame, evolved(a, 2.5));
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      const i = 2 * (x + z * 16),
        j = 2 * (((16 - x) % 16) + ((16 - z) % 16) * 16);
      assert.equal(frame[i], frame[j]);
      assert.equal(frame[i + 1] + frame[j + 1], 0);
      if ((!x && !z) || x === 8 || z === 8) assert.equal(Math.hypot(frame[i], frame[i + 1]), 0);
    }
  }
});

test('a single oblique cosine fixes the arrival direction, axis order and scale', () => {
  const n = 8,
    data = new Float32Array(4 * n * n),
    i = 4 * (1 + 2 * n),
    j = 4 * (7 + 6 * n);
  data[i] = 0.5 * n * n;
  data[i + 2] = data[j + 2] = 2;
  const time = 0.19;
  const got = butterflyInverse(evolved({ size: n, data }, time), n);
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const k = 2 * (x + z * n);
      const phase = (2 * Math.PI * (x + 2 * z)) / n - 2 * time;
      assert.ok(Math.abs(got[k] - Math.cos(phase)) < 1e-12);
      assert.ok(Math.abs(got[k + 1]) < 1e-12);
    }
  }
});

test('row and column butterflies agree with direct 2D inversion at two sizes and three times', t => {
  for (const n of [8, 16]) {
    for (const time of [0, 2, 11.75]) {
      const frame = evolved(spectrum({ size: n }), time);
      const expected = directInverse(frame, n),
        actual = butterflyInverse(frame, n);
      const difference = errors(actual, expected);
      t.diagnostic(JSON.stringify({ cpuOnly: true, n, time, ...difference }));
      assert.ok(difference.maxHeightError < 1e-12);
      assert.ok(difference.maxImaginary < 1e-12);
      assert.ok(actual.some(x => Math.abs(x) > 0.1));
    }
  }
  assert.throws(() => spectrum({ size: 12 }), RangeError);
  assert.throws(() => spectrum({ reversePower: -0.01 }), RangeError);
  assert.throws(() => directInverse([], 64), RangeError);
});

function recorder() {
  const live = new Set(),
    writes = [],
    submits = [],
    events = [],
    shaders = [];
  let lose;
  const device = {
    lost: new Promise(resolve => {
      lose = resolve;
    }),
    limits: { maxTextureDimension2D: 4096, maxComputeWorkgroupSizeX: 256, maxComputeInvocationsPerWorkgroup: 256 },
    destroy() {
      events.push('destroy borrowed device');
    },
    queue: {
      writeBuffer(buffer, offset, data) {
        assert.ok(live.has(buffer));
        writes.push({ label: buffer.label, offset, bytes: data.byteLength });
      },
      submit([commands]) {
        submits.push(commands);
      }
    },
    createBuffer(spec) {
      const buffer = {
        ...spec,
        destroy() {
          assert.ok(live.delete(buffer));
        },
        async mapAsync() {
          events.push('map');
        },
        // Intentionally wrong samples, so a fake device cannot certify the GPU calculation.
        getMappedRange: () => new ArrayBuffer(spec.size),
        unmap() {
          events.push('unmap');
        }
      };
      live.add(buffer);
      return buffer;
    },
    createTexture(spec) {
      const texture = {
        ...spec,
        createView: () => ({}),
        destroy() {
          assert.ok(live.delete(texture));
        }
      };
      live.add(texture);
      return texture;
    },
    createShaderModule({ code }) {
      shaders.push(code);
      return { code };
    },
    async createComputePipelineAsync({ label }) {
      return { label, getBindGroupLayout: () => ({}) };
    },
    async createRenderPipelineAsync({ label }) {
      return { label, getBindGroupLayout: () => ({}) };
    },
    createBindGroup({ entries }) {
      return entries.map(e => e.resource.buffer);
    },
    createCommandEncoder() {
      const commands = [];
      function begin({ label }) {
        const pass = { label, work: [] };
        let program, resources;
        const record = args => pass.work.push({ program, resources, args });
        return {
          setPipeline(p) {
            program = p.label;
          },
          setBindGroup(index, group) {
            assert.equal(index, 0);
            resources = group;
          },
          dispatchWorkgroups(...args) {
            record(args);
          },
          draw(...args) {
            record(args);
          },
          end() {
            commands.push(pass);
          }
        };
      }
      return {
        beginComputePass: begin,
        beginRenderPass: begin,
        copyBufferToBuffer(from, a, to, b, bytes) {
          assert.ok(live.has(from) && live.has(to));
          assert.equal(a + b, 0);
          assert.equal(bytes, from.size);
          assert.equal(bytes, to.size);
          events.push('copy');
        },
        finish: () => commands
      };
    }
  };
  const canvas = {
    width: 320,
    height: 180,
    getContext() {
      return {
        configure() {
          events.push('configure');
        },
        unconfigure() {
          events.push('unconfigure');
        },
        getCurrentTexture: () => ({ createView: () => ({}) })
      };
    }
  };
  return { device, canvas, live, writes, submits, events, shaders, lose };
}

test('both modes feed the same view, with no height copy or allocation on updates', async () => {
  const rec = recorder(),
    probe = await createWaterFftProbe(rec);
  assert.equal(probe.status, 'ready');
  assert.deepEqual(probe.memory, {
    buffers: 64 * 64 * 32 + 16,
    estimatedDepth: 320 * 180 * 4,
    verificationTemporary: 0
  });
  const objects = [...rec.live];
  probe.draw(2, 'analytic');
  probe.draw(2, 'fft');
  probe.draw(3, 'fft');
  assert.deepEqual([...rec.live], objects);
  assert.deepEqual(
    rec.writes.map(w => w.bytes),
    [64 * 64 * 16, 16, 16, 16]
  );
  assert.deepEqual(rec.shaders.length, 4);
  const [analytic, fft] = rec.submits;
  assert.deepEqual(
    fft.map(pass => pass.label),
    ['spectrum and rows', 'columns', 'water-fft-view']
  );
  const [row, column, picture] = fft;
  assert.deepEqual(row.work[0].args, [64]);
  assert.deepEqual(column.work[0].args, [64]);
  assert.equal(row.work[0].resources[1], column.work[0].resources[0]);
  assert.equal(column.work[0].resources[1], picture.work[1].resources[0]);
  assert.equal(analytic[0].work[0].resources[0], picture.work[1].resources[0]);
  assert.deepEqual(analytic[1].work, picture.work);
  assert.deepEqual(
    picture.work.map(draw => draw.args),
    [[3], [6 * 64 * 64, 9]]
  );
  assert.throws(() => probe.draw(NaN), RangeError);
  await assert.rejects(probe.verify(), /restricted/);
  probe.dispose();
  probe.dispose();
  assert.equal(rec.live.size, 0);
  assert.deepEqual(rec.events, ['configure', 'unconfigure']);
  assert.throws(() => probe.draw(0), /disposed/);
});

test('one small offline copy rejects the zero-filled recorder output and releases its temporary buffer', async () => {
  const rec = recorder(),
    probe = await createWaterFftProbe({ device: rec.device, size: 8 });
  const verify = await probe.verify(2);
  assert.equal(verify.pass, false);
  assert.ok(verify.maxHeightError > 0.1);
  assert.equal(probe.memory.verificationTemporary, 512);
  assert.equal(rec.live.size, 4);
  await assert.rejects(probe.verify(), /one verification/);
  assert.deepEqual(rec.events, ['copy', 'map', 'unmap']);
  probe.dispose();
  assert.equal(rec.live.size, 0);
});

test('missing or throwing compute APIs keep the existing water, while real compilation errors surface', async () => {
  for (const method of ['absent', 'pipeline', 'pass', 'limits']) {
    const rec = recorder();
    const absent = () => {
      throw Object.assign(new Error('host stub'), { name: 'NotSupportedError' });
    };
    if (method === 'absent') delete rec.device.createComputePipelineAsync;
    if (method === 'pipeline') rec.device.createComputePipelineAsync = absent;
    if (method === 'pass') rec.device.createCommandEncoder = () => ({ beginComputePass: absent });
    if (method === 'limits') rec.device.limits.maxComputeWorkgroupSizeX = 32;
    const result = await createWaterFftProbe(rec);
    assert.equal(result.status, 'unavailable');
    assert.equal(result.fallback, 'retain-existing-water');
    assert.equal(rec.live.size, 0);
    assert.deepEqual(rec.events, []);
  }
  const rec = recorder();
  rec.device.createRenderPipelineAsync = async () => {
    throw new Error('bad shader');
  };
  await assert.rejects(createWaterFftProbe(rec), /bad shader/);
  assert.equal(rec.live.size, 0);
});

test('device loss stops the old probe, while recreating it starts with fresh buffers', async () => {
  const rec = recorder(),
    probe = await createWaterFftProbe(rec);
  rec.lose();
  await Promise.resolve();
  assert.equal(probe.status, 'lost');
  assert.throws(() => probe.draw(0), /lost/);
  probe.dispose();
  const next = recorder(),
    fresh = await createWaterFftProbe(next);
  fresh.draw(0);
  fresh.dispose();
  assert.equal(rec.live.size, 0);
  assert.equal(next.live.size, 0);
});
