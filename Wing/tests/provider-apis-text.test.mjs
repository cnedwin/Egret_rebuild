// SPDX-License-Identifier: Apache-2.0
// Settings that name text models the services retired or renamed by 18 December 2026 are read as their successors,
// and the newest Doubao model is offered. No request reaches a real service.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PROVIDER_CATALOG, withoutRetiredSettings } from '../server/multimodal-byok.mjs';

test('retired text model names read as the current model of their kind', () => {
  const read = (provider, textModel) => withoutRetiredSettings(provider, { textModel }).textModel;
  assert.equal(read('gemini', 'gemini-4-argon'), 'gemini-4-carbon');
  for (const [id, to] of [
    ['gpt-5-nano', 'gpt-6-luna'],
    ['gpt-5-pro', 'gpt-6.2-sol'],
    ['o3-pro', 'gpt-6.2-sol'],
    ['gpt-5.1', 'gpt-6.2-sol'],
    ['gpt-4o-mini', 'gpt-6-luna'],
    ['gpt-4.1-mini', 'gpt-6-luna'],
    ['gpt-5-mini-2025-08-07', 'gpt-6.1-terra']
  ]) {
    assert.equal(read('openai', id), to, id);
  }
});

test('the catalog offers Doubao Seed 2.2 Turbo and keeps the 2.1 models', () => {
  const ids = PROVIDER_CATALOG.find(p => p.id === 'doubao').textModels.map(m => m.id);
  assert.ok(ids.includes('doubao-seed-2-2-turbo-261215'));
  assert.ok(ids.includes('doubao-seed-2-1-pro-260915'));
});
