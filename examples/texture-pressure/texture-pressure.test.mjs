// SPDX-License-Identifier: Apache-2.0
// The parts of the texture pressure comparison that need no browser: the pictures are the same every time, the counts
// of calls are right on a context of the test's own, and the numbers and the table say what the frames say.
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareRounds, keep } from './measure.mjs';
import { SCENES } from './catalog.mjs';
import { countContext, countDevice, createTally, renewPrograms } from './counters.mjs';
import { MiB, difference, failedRuns, markdown, middle, percentile, summarize } from './report.mjs';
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

test('a pressure skip can be saved without pixels and an engine refusal stays a refusal', () => {
  const scene = { shots: [0, 45] };
  for (const state of ['skipped', 'refused']) {
    const saved = keep(undefined, 'test', { state, shots: {} }, scene);
    assert.equal(saved.state, state);
    assert.deepEqual(saved.shots, {});
  }
});

test('a missing fixed picture, unsuccessful recovery or changed picture after recovery fails the run', () => {
  const scene = { shots: [0], event: 'lost' };
  const saved = (shots, event) => keep(undefined, 'test', { state: 'ok', shots, event }, scene);
  const picture = { sha256: 'abc' }, shots = { first: picture, 'step-0': picture, 'again-0': picture };
  assert.equal(saved(shots, { drawn: true }).state, 'ok');
  assert.equal(saved(shots, { hiddenSeen: false }).state, 'failed');
  const blank = keep('.', 'blank', { state: 'ok', shots, run: { drawn: 0 }, load: { drawn: true } }, { shots: [0] });
  assert.equal(blank.state, 'failed');
  const partial = keep('.', 'partial', { state: 'partly', shots, run: { drawn: 1 }, load: { drawn: true }, reason: 'BUDGET' }, { shots: [0] });
  assert.deepEqual([partial.state, partial.reason], ['partly', 'BUDGET']);
  assert.equal(saved({}, { drawn: true }).state, 'failed');
  assert.equal(saved({ 'step-0': picture }, { drawn: true }).state, 'failed');
  assert.equal(saved(shots, { drawn: false }).state, 'failed');
  assert.equal(saved({ ...shots, 'again-0': { sha256: 'def' } }, { drawn: true }).state, 'failed');
});

test('all rounds are checked for failures and compared in order even when the median succeeded', () => {
  const run = (state, mean, sha256) => ({ state, run: { cpuMs: { mean } }, shots: { first: { sha256 } } });
  const rounds = {
    before: [run('ok', 1, 'a'), run('ok', 2, 'a'), run('ok', 3, 'a')],
    after: [run('ok', 1, 'b'), run('ok', 2, 'a'), run('failed', 3, 'a')]
  };
  assert.equal(middle(rounds.after).state, 'ok');
  const pictures = compareRounds(rounds, shot => ({ width: 1, height: 1, pixels: [shot.sha256 === 'a' ? 0 : 1, 0, 0, 255] }));
  assert.deepEqual(pictures.map(({ round, same }) => [round, same]), [[1, false], [2, true], [3, true]]);
  assert.equal(pictures[0].pixels, 1);
  assert.deepEqual(failedRuns({ rounds }), ['第 3 轮改动后出错']);
  assert.equal(failedRuns({ runs: { after: { state: 'stopped' } } }).length, 1);
  assert.deepEqual(failedRuns({ runs: { after: { state: 'refused' } } }), []);
});

test('a draw gap covers held turns but never a pause of the measurement', () => {
  const rows = Array.from({ length: 11 }, (_, index) => turn(index * 10, { draws: index === 0 || index === 10 ? 1 : 0 }));
  const run = summarize([...rows, turn(5000, { fresh: true })]);
  assert.equal(run.frameMs.p95, 10);
  assert.deepEqual(run.drawGapMs, { intervals: 1, p95: 100, max: 100, over25: 1, over50: 1 });
});

test('cold shader sources differ without adding a tint to visible fragments', () => {
  const source = 'out vec4 result; void main() { result = vec4(0.5); }';
  const marked = mark => {
    const gl = { FRAGMENT_SHADER: 1, createShader: () => ({}), shaderSource: (shader, text) => { shader.text = text; } };
    renewPrograms(gl, mark);
    const shader = gl.createShader(1), vertex = gl.createShader(2);
    gl.shaderSource(shader, source);
    gl.shaderSource(vertex, source);
    assert.equal(vertex.text, source);
    assert.ok(shader.text.includes('min(gl_FragCoord.x, 0.0)'));
    return shader.text;
  };
  assert.notEqual(marked(1), marked(9999));
});

test('pressure notes distinguish a skipped warning from an unfinished redraw and a completed measurement', () => {
  const report = (secondTold, redrawn) => {
    const event = {
      told: true,
      beforeBytes: 8 * MiB,
      afterBytes: 6 * MiB,
      secondTold,
      quietBytes: secondTold ? 4 * MiB : undefined,
      redrawn,
      repeatedBytes: redrawn ? 2 * MiB : undefined,
      uploadBytes: 0
    };
    const runs = { after: { state: redrawn ? 'ok' : 'failed', event, shots: {} } };
    return markdown({
      date: 'today',
      seed: 1,
      steps: 2,
      longSteps: 2,
      repeat: 1,
      machine: { system: 's', processor: 'p', browser: 'b' },
      backends: ['webgpu'],
      sides: [{ name: 'after', code: {} }],
      checks: [],
      scenes: [{ name: 'pressure', zh: '压力', backend: 'webgpu', runs, pictures: [] }]
    });
  };
  const skipped = report(false, false);
  assert.match(skipped, /未发出第二次警告/);
  assert.doesNotMatch(skipped, /再画 130 帧后|第二次警告后/);
  const interrupted = report(true, false);
  assert.match(interrupted, /再画 130 帧后 4.0.*已发出第二次警告，重绘未完成/);
  assert.doesNotMatch(interrupted, /第二次警告后/);
  assert.match(report(true, true), /再画 130 帧后 4.0.*第二次警告后 2.0/);
});
