// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';
import { proposeTableValues, TableAdviceError } from '../server/table-advice.mjs';

const request = {
  prompt: '降低第二关敌人的生命值，让新手有时间适应。',
  tableKey: 'levels',
  cells: [
    { id: 'c0', label: 'first · 敌人生命 enemy.hp', value: 20 },
    { id: 'c1', label: 'second · 敌人生命 enemy.hp', value: 60 }
  ]
};
const suggestion = { changes: [{ id: 'c1', value: 32 }], summary: '第二关生命值降低到 32，第一关保持原样。' };

function textModel(answer) {
  return {
    loadRawConfig: () => ({ preferredBrain: 'openai' }),
    pickAvailableLlm: () => 'openai',
    generateMultimodalText: async data => ({ text: await answer(data) })
  };
}

const error = status => err => err instanceof TableAdviceError && err.status === status;

test('only the selected cells and request reach the chosen model, and the suggestion changes no input', async () => {
  const copy = structuredClone(request);
  let calls = 0;
  const byok = textModel(({ providerOverride, strictProvider, attachments, userPrompt, signal }) => {
    calls++;
    assert.equal(providerOverride, 'openai');
    assert.equal(strictProvider, true);
    assert.deepEqual(attachments, []);
    assert.deepEqual(JSON.parse(userPrompt), request);
    assert.ok(signal instanceof AbortSignal);
    return JSON.stringify({ ...suggestion, changes: [...suggestion.changes, { id: 'c0', value: 20 }] });
  });
  assert.deepEqual(await proposeTableValues(request, { byok }), suggestion);
  assert.equal(calls, 1);
  assert.deepEqual(request, copy);
});

test('malformed requests are refused before contacting an agent', async () => {
  let calls = 0;
  const byok = textModel(() => {
    calls++;
    return JSON.stringify(suggestion);
  });
  const first = request.cells[0];
  const tooMany = Array.from({ length: 101 }, (_, i) => ({ ...first, id: 'c' + i }));
  for (const body of [
    null,
    {},
    { ...request, prompt: ' ' },
    { ...request, prompt: '长'.repeat(2001) },
    { ...request, tableKey: '__proto__' },
    { ...request, tableKey: 'constructor' },
    { ...request, tableKey: 3 },
    { ...request, projectId: 'unused' },
    { ...request, cells: [] },
    { ...request, cells: tooMany },
    { ...request, cells: [first, first] },
    ...[
      null,
      { ...first, id: 'enemy.hp' },
      { ...first, id: 'c01' },
      { ...first, id: 'prototype' },
      { ...first, id: 'constructor' },
      { ...first, label: '' },
      { ...first, value: Infinity },
      { ...first, value: '12' },
      { ...first, value: 2 ** 53 },
      { ...first, ['__proto__']: {} },
      { ...first, path: ['hp'] }
    ].map(cell => ({ ...request, cells: [cell] }))
  ])
    await assert.rejects(proposeTableValues(body, { byok }), error(400));
  assert.equal(calls, 0);
  assert.deepEqual(await proposeTableValues({ ...request, cells: tooMany.slice(0, 100) }, { byok }), suggestion);
  assert.equal(calls, 1);
});

test('invalid model output rejects the entire proposal, even after a valid change', async () => {
  const first = suggestion.changes[0];
  for (const text of [
    'globalThis.value = 32',
    'not JSON',
    '{"changes":[{"id":"c1","value":1e999}],"summary":"x"}',
    ...[
      null,
      {},
      { ...suggestion, summary: 5 },
      { ...suggestion, summary: ' ' },
      { ...suggestion, gameMjs: 'return 32' },
      { ...suggestion, ['__proto__']: {} },
      ...[
        first,
        { id: 'c2', value: 10 },
        { id: '__proto__', value: 10 },
        { id: 'c0', path: ['hp'], value: 10 },
        { id: 'c0', value: null },
        { id: 'c0', value: '32' },
        { id: 'c0', value: 2 ** 53 },
        { id: 'c0', value: 5, constructor: 1 }
      ].map(change => ({ ...suggestion, changes: [first, change] }))
    ].map(reply => JSON.stringify(reply))
  ]) {
    await assert.rejects(proposeTableValues(request, { byok: textModel(() => text) }), error(502));
  }
  const empty = { changes: [], summary: '没有合适的调整。' };
  assert.deepEqual(await proposeTableValues(request, { byok: textModel(() => JSON.stringify(empty)) }), empty);
});

test('a lost API key cannot redirect a selection to another service', async () => {
  let lookups = 0;
  const byok = {
    generateMultimodalText: MultimodalByokHub.prototype.generateMultimodalText,
    loadRawConfig: () => ({ preferredBrain: 'auto', gemini: { apiKey: 'unused', baseUrl: 'http://127.0.0.1:1' } }),
    resolveLocalClis: () => [],
    pickAvailableLlm: () => (++lookups === 1 ? 'openai' : 'gemini')
  };
  await assert.rejects(proposeTableValues(request, { byok }), error(503));
  assert.equal(lookups, 1);
});

test('an unavailable, offline or unsupported writer never falls through to another provider', async () => {
  let calls = 0;
  for (const [preferredBrain, preferredCli] of [
    ['local-cli', 'claude'],
    ['auto', 'codex'],
    ['local-cli', 'gemini'],
    ['builtin-synth'],
    ['qwen']
  ]) {
    const byok = {
      ...textModel(() => {
        calls++;
        return JSON.stringify(suggestion);
      }),
      loadRawConfig: () => ({ preferredBrain, preferredCli }),
      resolveLocalClis: () => (preferredCli === 'gemini' ? [{ id: 'gemini', binaryPath: 'should-not-run' }] : [])
    };
    await assert.rejects(proposeTableValues(request, { byok }), error(503));
  }
  assert.equal(calls, 0);
  const byok = textModel(() => {
    calls++;
    throw new Error('private provider message');
  });
  await assert.rejects(
    proposeTableValues(request, { byok }),
    err => error(502)(err) && !err.message.includes('private')
  );
  assert.equal(calls, 1);
});
