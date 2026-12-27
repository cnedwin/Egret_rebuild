// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { conclude } from '../../tools/egret-migrate/compare-judge.mjs';
import { combineDiagnostics, createRenderDiagnostics } from '../../tools/egret-migrate/compat/render-diagnostics.mjs';

const first = { missing: 0, halved: 0, returns: 0, bytes: { uploaded: 4096 } };

test('texture diagnostics keep transient losses, counting a return once across frames and again on a new Host', () => {
  const log = [],
    record = createRenderDiagnostics({ everyFrame: true, warn: text => log.push(text) });
  const texture = { ...first };
  const game = { host: { getTextureStatus: () => texture } };
  record.frame(game);
  const initial = record.snapshot();
  assert.equal(initial.returns, 0, 'the first upload is not a return');
  assert.equal(initial.peakUploadBytes, 4096);
  Object.assign(texture, { missing: 2, returns: 1, bytes: { uploaded: 2048 } });
  record.frame(game);
  Object.assign(texture, { missing: 0, halved: 3 });
  record.frame(game);
  Object.assign(texture, { halved: 0 });
  record.frame(game);
  assert.equal(record.snapshot().returns, 1);
  assert.equal(initial.peakMissing, 0);
  record.frame({ host: { getTextureStatus: () => ({ ...first, returns: 1 }) } });
  assert.deepEqual(record.snapshot(), {
    warnings: {},
    textureSamples: 5,
    peakMissing: 2,
    peakHalved: 3,
    peakUploadBytes: 4096,
    returns: 2
  });
  assert.equal(log.length, 3, 'one hint per symptom');
});

test('a missing texture counter on an older Host says nothing, and successive warnings each force a fresh sample', () => {
  const log = [],
    record = createRenderDiagnostics({ warn: text => log.push(text) });
  record.frame({ host: {} });
  record.frame({ host: { getTextureStatus: () => ({ missing: 4 }) } });
  assert.equal(record.snapshot().textureSamples, 0);
  const texture = { ...first },
    game = { host: { getTextureStatus: () => texture } };
  for (let i = 0; i < 120; i++) record.frame(game);
  assert.equal(record.snapshot().textureSamples, 2);
  for (const field of ['missing', 'halved']) {
    record.warning({ code: 'TEXTURE_MEMORY_SHORT', message: 'short', cause: game });
    texture[field] = 1;
    record.frame(game);
    texture[field] = 0;
  }
  record.warning({ code: 'LABEL_CACHE_NEAR_LIMIT', message: 'other' });
  const result = record.snapshot();
  assert.equal(result.peakMissing, 1);
  assert.equal(result.peakHalved, 1);
  assert.equal(result.textureSamples, 4);
  assert.deepEqual(result.warnings, { TEXTURE_MEMORY_SHORT: 2 });
  assert.equal(log.filter(line => line.includes('TEXTURE_MEMORY_SHORT')).length, 1);
});

function judge(diagnostics, status = 'same') {
  const side = {
    failures: [],
    errors: new Map(),
    sounds: [],
    states: new Map(),
    pictures: new Map(),
    blank: new Set()
  };
  return conclude({
    classic: side,
    seven: { ...side, renderer: { frames: 10, diagnostics } },
    pictures: [{ name: 'ready', status }],
    against: 'build',
    changed: { port: [], project: [] }
  });
}

test('a comparison keeps texture peaks and shader warnings across reloads, and reports returns without declaring a pixel loss', () => {
  const game = { host: { getTextureStatus: () => ({ ...first, returns: 2 }) } };
  const record = createRenderDiagnostics({ warn: () => {} });
  record.frame(game);
  const before = record.snapshot();
  assert.equal(judge(before).status, 'same');
  assert.match(judge(before).notes.join(' '), /300 frames/);
  record.warning({ code: 'BACKEND_FALLBACK', message: 'WebGPU limits' });
  const fallback = judge(record.snapshot());
  assert.equal(fallback.status, 'same');
  assert.match(fallback.notes.join(' '), /BACKEND_FALLBACK/);
  for (const field of ['peakMissing', 'peakHalved']) {
    const result = judge({ ...before, [field]: 1 });
    assert.equal(result.status, 'incomplete');
    assert.match(result.notes.join(' '), /images/);
  }
  for (const code of ['FRAME_SHADER_BUDGET', 'TEXTURE_MEMORY_SHORT', 'SHADER2D_COMPILE_FAILED']) {
    const page = createRenderDiagnostics({ warn: () => {} });
    page.warning({ code, message: 'details' });
    const result = judge(page.snapshot());
    assert.equal(result.status, 'incomplete');
    assert.match(result.notes.join(' '), new RegExp(code));
  }
  record.warning({ code: 'FRAME_SHADER_BUDGET', message: 'details' });
  const current = record.snapshot();
  const total = combineDiagnostics(combineDiagnostics(before, current), { ...current, peakUploadBytes: 8 });
  assert.equal(total.returns, 6);
  assert.equal(total.warnings.FRAME_SHADER_BUDGET, 2);
  assert.equal(total.peakUploadBytes, 4096);
  assert.equal(total.textureSamples, 3);
  assert.equal(judge(total, 'different').status, 'different');
  assert.deepEqual(combineDiagnostics(total, undefined), total);
});
