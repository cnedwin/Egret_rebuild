// SPDX-License-Identifier: Apache-2.0
// The parts of the texture pressure comparison that need no browser: the pictures are the same every time, the counts
// of calls are right on a context of the test's own, and the numbers and the table say what the frames say.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SCENES } from './catalog.mjs';
import { countContext, countDevice, createTally } from './counters.mjs';
import { MiB, difference, markdown, middle, percentile, summarize } from './report.mjs';
import { decodePng, digest, encodePng, paint } from './textures.mjs';

test('every picture of every scene can be painted, the same twice, and read back from its PNG', () => {
  const names = new Set(SCENES.flatMap(scene => [...scene.pictures, ...(scene.streams ?? [])]));
  for (const name of names) assert.ok(paint(name.replace('.ktx2', '')), name);
  for (const name of ['dot', 'churn-3', 'icons-1', 'icon-7', 'ground-2-1']) {
    const picture = paint(name),
      again = decodePng(encodePng(paint(name)));
    assert.equal(picture.pixels.length, picture.width * picture.height * 4);
    assert.equal(digest(again.pixels), digest(picture.pixels), name);
  }
  assert.notEqual(digest(paint('churn-3').pixels), digest(paint('churn-4').pixels));
  assert.equal(paint('nothing'), undefined);
});

test('the pieces of the wide view are the whole view', () => {
  const whole = paint('view'),
    piece = paint('view-1-1');
  for (const y of [0, 500, 1151])
    assert.deepEqual(
      piece.pixels.subarray(y * 2048 * 4, (y + 1) * 2048 * 4),
      whole.pixels.subarray(((1152 + y) * 4096 + 2048) * 4, ((1152 + y) * 4096 + 4096) * 4)
    );
});

test('calls on a WebGL2 context are counted by the texture bound to the active unit, and still made', () => {
  const calls = [],
    gl = {};
  for (const name of ['activeTexture', 'bindTexture', 'texStorage2D', 'texSubImage2D', 'compressedTexSubImage2D'])
    gl[name] = (...args) => void calls.push([name, args.length]);
  for (const name of ['drawElements', 'deleteTexture', 'framebufferTexture2D', 'bufferSubData', 'linkProgram'])
    gl[name] = (...args) => void calls.push([name, args.length]);
  const tally = countContext(gl),
    TEXTURE = 0x0de1,
    [page, blocks, target] = [{}, {}, {}];
  gl.activeTexture(0x84c1);
  gl.bindTexture(TEXTURE, page);
  gl.texStorage2D(TEXTURE, 2, 0x8c43, 8, 4);
  gl.activeTexture(0x84c0);
  gl.bindTexture(TEXTURE, blocks);
  gl.texStorage2D(TEXTURE, 1, 0x93d0, 9, 8);
  gl.compressedTexSubImage2D(TEXTURE, 0, 0, 0, 9, 8, 0x93d0, new Uint8Array(96));
  gl.bindTexture(TEXTURE, target);
  gl.texStorage2D(TEXTURE, 1, 0x881a, 4, 4);
  gl.framebufferTexture2D(0x8d40, 0x8ce0, TEXTURE, target, 0);
  gl.activeTexture(0x84c1);
  gl.texSubImage2D(TEXTURE, 0, 0, 0, 8, 2, 0x1908, 0x1401, new Uint8Array(64));
  gl.texSubImage2D(TEXTURE, 0, 0, 2, 8, 2, 0x1908, 0x1401, new Uint8Array(64));
  gl.bufferSubData(0x8892, 0, new Float32Array(10), 2, 4);
  gl.drawElements(4, 6, 0x1403, 0);
  const counts = tally.take();
  assert.deepEqual(
    [counts.draws, counts.writes, counts.writtenBytes, counts.writtenTextures, counts.bufferBytes],
    [1, 3, 96 + 128, 2, 16]
  );
  // 8×4 and 4×2 texels, 3×2 blocks of 16 bytes, and a target of 4×4 half floats.
  assert.deepEqual([tally.textures().pageBytes, tally.textures().targetBytes], [160 + 96, 128]);
  gl.deleteTexture(page);
  assert.equal(tally.textures().pageBytes, 96);
  assert.equal(tally.textures().peakBytes, 384);
  assert.equal(calls.length, 16);
  assert.equal(tally.take().draws, 0);
});

test('calls on a WebGPU device are counted through its queue, encoders and textures', () => {
  const pass = { draw() {}, drawIndexed() {} },
    device = {
      lost: new Promise(() => {}),
      queue: { submit() {}, writeTexture() {}, writeBuffer() {} },
      createTexture: described => ({ format: described.format, destroy() {} }),
      createCommandEncoder: () => ({ beginRenderPass: () => pass }),
      createRenderPipelineAsync: async () => ({})
    },
    tally = countDevice(device);
  const page = device.createTexture({ size: [16, 8], format: 'rgba8unorm-srgb', mipLevelCount: 2, usage: 6 });
  device.createTexture({ size: { width: 4, height: 4 }, format: 'rgba16float', sampleCount: 4, usage: 0x10 });
  device.queue.writeTexture({ texture: page }, new Uint8Array(512), {}, { width: 16, height: 8 });
  device.queue.writeBuffer({}, 0, new Uint16Array(8), 2, 4);
  device.createCommandEncoder().beginRenderPass({}).drawIndexed(6);
  device.queue.submit([]);
  const { draws, writtenBytes, bufferBytes, submits } = tally.take();
  assert.deepEqual([draws, writtenBytes, bufferBytes, submits], [1, 512, 8, 1]);
  assert.deepEqual([tally.textures().pageBytes, tally.textures().targetBytes], [640, 512]);
  page.destroy();
  assert.equal(tally.textures().pageBytes, 0);
});

const turn = (at, more = {}) => ({
  at,
  cpu: 2,
  render: 1,
  outcome: 'submitted',
  draws: 3,
  batches: 2,
  pages: 4,
  writtenBytes: 0,
  writtenTextures: 0,
  bufferBytes: 10,
  programs: 0,
  ...more
});
test('stutters, percentiles, uploads and the hit rate come from the frames', () => {
  const rows = [0, 10, 20, 50, 110].map(at => turn(at));
  Object.assign(rows[1], { writtenBytes: 100, writtenTextures: 2 });
  const run = summarize(rows);
  assert.deepEqual(run.frameMs, { mean: 27.5, p95: 60, p99: 60, max: 60 });
  assert.deepEqual([run.stutters, run.longStutters, run.fps], [2, 1, 36.4]);
  assert.deepEqual(run.uploadBytes, { mean: 20, max: 100, total: 100 });
  assert.equal(run.hitRate, 0.9);
  assert.equal(percentile([], 0.5), undefined);
  const refused = summarize([turn(0, { draws: 0, outcome: 'refused' }), turn(10, { draws: 0, outcome: 'refused' })], 10);
  assert.deepEqual([refused.refused, refused.drawn, refused.fps, refused.hitRate], [2, 0, 0, undefined]);
  assert.equal(middle([3, 1, 2].map(mean => ({ run: { cpuMs: { mean } } }))).run.cpuMs.mean, 2);
});

test('two pictures that differ are told apart, and the table says so', () => {
  const picture = pixels => ({ width: 2, height: 1, pixels: Uint8Array.from(pixels) }),
    a = picture([1, 2, 3, 255, 9, 9, 9, 255]),
    b = picture([1, 2, 3, 255, 9, 4, 9, 255]);
  assert.deepEqual(difference(a, a), { pixels: 0, most: 0 });
  assert.deepEqual(difference(a, b), { pixels: 1, most: 5 });
  const drawn = { state: 'ok', run: summarize([turn(0), turn(10)], 10), shots: {}, load: { firstFrameUploadBytes: MiB } };
  const report = {
    date: 'today',
    seed: 1,
    steps: 2,
    longSteps: 2,
    repeat: 1,
    machine: { system: 's', processor: 'p', browser: 'b', busy: true },
    backends: ['webgl2'],
    sides: [
      { name: 'before', commit: 'one', code: { webgl2: { files: 1, bytes: 1024, gzipBytes: 1024, sha256: 'abcdef0123456789' } } },
      { name: 'after', commit: 'two', code: {} }
    ],
    checks: [{ side: 'before', backend: 'webgl2', rows: [{ zh: '项', expected: 1, counted: 2, ok: false }] }],
    scenes: [
      {
        name: 'atlas-8',
        zh: '图集',
        backend: 'webgl2',
        runs: { before: { state: 'refused', reason: 'FRAME_IMAGE_BUDGET', shots: {} }, after: drawn },
        pictures: [{ name: 'step-0', same: false, pixels: 1, most: 5 }]
      }
    ]
  };
  const text = markdown(report);
  for (const part of ['拒绝（FRAME_IMAGE_BUDGET） | 画出', '**不同**：1 个像素，最多差 5', '**不一致**', '不能当结论'])
    assert.ok(text.includes(part), part);
  const unread = markdown({ ...report, machine: { ...report.machine, busy: undefined } });
  assert.ok(unread.includes('没有检查电脑当时忙不忙') && !unread.includes('不能当结论'));
  assert.ok(!markdown({ ...report, machine: { ...report.machine, busy: false } }).includes('电脑当时'));
});

test('programs are counted from the call that asks for one to the answer that it is done, with the time the page stood still', async () => {
  let clock = 0;
  const tally = createTally(() => clock),
    gl = {
      compileShader: () => void (clock += 3),
      linkProgram: () => void (clock += 2),
      getProgramParameter: (_program, name) => {
        clock += 1;
        return name === 0x8b82;
      },
      deleteProgram() {}
    };
  countContext(gl, tally);
  const [first, second] = [{}, {}];
  gl.compileShader({});
  gl.linkProgram(first);
  gl.linkProgram(second);
  clock += 10;
  gl.getProgramParameter(first, 0x91b1);
  assert.equal(tally.programs().waiting, 2);
  gl.getProgramParameter(first, 0x8b82);
  gl.getProgramParameter(second, 0x8b82);
  gl.deleteProgram(first);
  assert.deepEqual(tally.programs(), { made: 2, live: 1, waiting: 0, blockedMs: 10, waitedMs: 17 });
  assert.equal(tally.take().blockedMs, 10);

  clock = 0;
  const pipelines = createTally(() => clock);
  let finish;
  const device = {
    createRenderPipeline: () => void (clock += 4),
    createRenderPipelineAsync: () => new Promise(resolve => (finish = resolve)),
    createShaderModule: () => void (clock += 1),
    createTexture() {},
    createCommandEncoder() {},
    queue: { submit() {}, writeTexture() {}, writeBuffer() {} },
    lost: new Promise(() => {})
  };
  countDevice(device, pipelines);
  device.createShaderModule({});
  device.createRenderPipeline({});
  const made = device.createRenderPipelineAsync({});
  clock += 20;
  finish({});
  await made;
  assert.deepEqual(pipelines.programs(), { made: 2, live: 2, waiting: 0, blockedMs: 5, waitedMs: 24 });
});

test('a pause that the measuring made is no stutter, and the memory of a long run is told part by part', () => {
  const run = summarize([turn(0, { fresh: true }), turn(10), turn(900, { fresh: true }), turn(910)]);
  assert.deepEqual([run.stutters, run.seconds, run.frameMs.max], [0, 0.02, 10]);
  const point = (heap, textures) => ({ step: 1, heap: heap * MiB, textures: textures * MiB, programs: 4 }),
    text = markdown({
      date: 'today',
      seed: 1,
      steps: 2,
      longSteps: 2,
      repeat: 1,
      machine: { system: 's', processor: 'p', browser: 'b' },
      backends: ['webgpu'],
      sides: [{ name: 'after', code: {} }],
      checks: [],
      scenes: [
        {
          name: 'long',
          zh: '长时间',
          backend: 'webgpu',
          pictures: [],
          runs: {
            after: {
              state: 'ok',
              run,
              shots: {},
              trend: [point(10, 80), point(11, 90)],
              extra: [['basis_transcoder.wasm', 2048]],
              end: { programs: { made: 9, live: 9, waitedMs: 120.4, blockedMs: 1.25 } }
            }
          }
        }
      ]
    });
  for (const part of ['10.0 → 11.0 MiB，纹理 80.0 → 90.0', '9 / 120 / 1.3', 'basis_transcoder.wasm 2 KiB'])
    assert.ok(text.includes(part), part);
});
