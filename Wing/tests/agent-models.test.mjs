// SPDX-License-Identifier: Apache-2.0
// The model and effort a local agent works with in each phase, what Wing passes it, and what it reads back of what
// the agent used: Codex had worked with its own settings, a previous-generation model at its lowest effort.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  agentArgs,
  agentChoice,
  codexModels,
  codexSessionModel,
  defaultModel,
  savedAgentChoices,
  turnTimeoutMs
} from '../server/agent-models.mjs';
import { workedSummary } from '../server/game-studio.mjs';
import { workedLine } from '../server/studio-replies.mjs';

function codexHome(t, models) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-codex-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  if (models) fs.writeFileSync(path.join(home, 'models_cache.json'), JSON.stringify({ models }));
  return home;
}

const levels = efforts => efforts.map(effort => ({ effort }));
const MODELS = [
  {
    slug: 'quick',
    display_name: 'Quick',
    description: 'Fast model.',
    supported_reasoning_levels: levels(['low', 'medium'])
  },
  {
    slug: 'best',
    display_name: 'Best',
    description: 'Our most capable model for complex coding.',
    supported_reasoning_levels: levels(['low', 'medium', 'high', 'xhigh', 'max'])
  },
  { slug: 'secret', description: 'Most capable, hidden.', visibility: 'hide' }
];

test("Codex's own list of models is read, and its most capable model plans and builds", t => {
  const home = codexHome(t, MODELS);
  const models = codexModels(home);
  assert.deepEqual(
    models.map(model => model.slug),
    ['quick', 'best']
  );
  assert.deepEqual(models[1].efforts, ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.equal(defaultModel('codex', 'plan', models), 'best');
  assert.equal(defaultModel('codex', 'build', models), 'best');
  assert.equal(defaultModel('codex', 'fix', models), 'best');
  assert.equal(defaultModel('claude', 'plan'), '');
  // Without a list, Codex keeps its own choice.
  assert.deepEqual(codexModels(codexHome(t)), []);
  assert.equal(defaultModel('codex', 'plan', []), '');
});

test('each phase has its model and effort, the creator may choose others, and what an agent cannot take gives way', t => {
  const models = codexModels(codexHome(t, MODELS));
  assert.deepEqual(agentChoice({}, 'codex', 'plan', models), { model: 'best', effort: 'xhigh' });
  assert.deepEqual(agentChoice({}, 'codex', 'build', models), { model: 'best', effort: 'high' });
  assert.deepEqual(agentChoice({}, 'codex', 'fix', models), { model: 'best', effort: 'medium' });
  assert.deepEqual(agentChoice({}, 'claude', 'plan', []), { model: '', effort: 'xhigh' });
  const raw = {
    studioAgents: {
      codex: {
        plan: { model: 'quick', effort: 'xhigh' },
        build: { model: 'gone', effort: 'max' },
        fix: { model: '', effort: '' }
      }
    }
  };
  // The quick model takes no xhigh: its plan falls back to the default effort, which it does not take either.
  assert.deepEqual(agentChoice(raw, 'codex', 'plan', models), { model: 'quick', effort: '' });
  // A model no longer listed gives way to the default one.
  assert.deepEqual(agentChoice(raw, 'codex', 'build', models), { model: 'best', effort: 'max' });
  // '' leaves both to Codex's own settings.
  assert.deepEqual(agentChoice(raw, 'codex', 'fix', models), { model: '', effort: '' });
  // What AI Center saves: only the agents and phases Wing knows, and efforts they take.
  assert.deepEqual(
    savedAgentChoices({
      codex: { plan: { model: 'best', effort: 'ultra' }, later: { model: 'x' } },
      claude: { fix: { model: 'opus; rm -rf', effort: 'ultra' } },
      other: { plan: { model: 'x' } }
    }),
    { codex: { plan: { model: 'best', effort: 'ultra' } }, claude: { fix: { model: '', effort: '' } } }
  );
});

test('only eligible art turns spend extra effort and explicit defaults always win', () => {
  const models = [{ slug: 'artist', description: 'most capable', efforts: ['high', 'medium', 'ultra'] }];
  assert.equal(agentChoice({}, 'codex', 'build', models, true).effort, 'ultra');
  assert.equal(agentChoice({}, 'codex', 'build', models, false).effort, 'high');
  assert.equal(agentChoice({}, 'codex', 'fix', models, true).effort, 'medium');
  assert.equal(agentChoice({}, 'codex', 'review', models, true).effort, 'ultra');
  assert.equal(agentChoice({}, 'codex', 'review', [], true).effort, 'high');
  for (const effort of ['', 'high'])
    assert.equal(
      agentChoice({ studioAgents: { codex: { build: { model: 'artist', effort } } } }, 'codex', 'build', models, true)
        .effort,
      effort
    );
});

test('a choice reaches the agent as its own options, and a deep effort has longer to think', () => {
  assert.deepEqual(agentArgs('codex', { model: 'best', effort: 'xhigh' }), [
    '-c',
    'model="best"',
    '-c',
    'model_reasoning_effort="xhigh"'
  ]);
  assert.deepEqual(agentArgs('codex', { model: '', effort: '' }), []);
  assert.deepEqual(agentArgs('claude', { model: 'opus', effort: 'high' }), ['--model', 'opus', '--effort', 'high']);
  assert.deepEqual(agentArgs('gemini', { model: 'x', effort: 'high' }), []);
  assert.equal(turnTimeoutMs('plan', 'xhigh'), 60 * 60 * 1000);
  assert.equal(turnTimeoutMs('build', 'low'), 30 * 60 * 1000);
  assert.equal(turnTimeoutMs('fix', 'max'), 30 * 60 * 1000);
});

test('what a Codex session worked with is read from its log, and the reply says it, phase by phase', t => {
  const home = codexHome(t);
  const day = path.join(home, 'sessions', '2026', '12', '06');
  fs.mkdirSync(day, { recursive: true });
  const thread = '01a24a1f-8a39-76f0-8d35-8b8d2ca4d065';
  const context = (model, effort) =>
    JSON.stringify({ type: 'turn_context', payload: { model, effort, cwd: 'C:\\game' } });
  fs.writeFileSync(
    path.join(day, `rollout-2026-12-06T14-51-50-${thread}.jsonl`),
    [JSON.stringify({ type: 'session_meta', payload: {} }), context('quick', 'low'), context('best', 'xhigh'), ''].join(
      '\n'
    )
  );
  assert.deepEqual(codexSessionModel(thread, home), { model: 'best', effort: 'xhigh' });
  assert.equal(codexSessionModel('another-thread', home), null);
  assert.equal(codexSessionModel('../escape', home), null);

  // A log is read from its end: one that holds pictures, in lines too long to be read whole, is still read, as is a
  // context that lies across two of the pieces it is read in. A log of 600 MB had been more than a string can hold.
  const picture = n => JSON.stringify({ type: 'response_item', payload: { image: 'A'.repeat(n) } });
  const long = '01a24a1f-8a39-76f0-8d35-8b8d2ca4d066';
  fs.writeFileSync(
    path.join(day, `rollout-2026-12-06T15-00-00-${long}.jsonl`),
    [context('quick', 'low'), picture(5 * 1024 * 1024), context('best', 'high'), picture(5 * 1024 * 1024), ''].join(
      '\n'
    )
  );
  assert.deepEqual(codexSessionModel(long, home), { model: 'best', effort: 'high' });
  const across = '01a24a1f-8a39-76f0-8d35-8b8d2ca4d067';
  const tail = picture(1024 * 1024 - 60);
  fs.writeFileSync(
    path.join(day, `rollout-2026-12-06T15-10-00-${across}.jsonl`),
    [context('quick', 'low'), context('best', 'medium'), tail].join('\n')
  );
  assert.ok(Buffer.byteLength(tail) + 1 < 1024 * 1024 && Buffer.byteLength(tail) + 60 > 1024 * 1024);
  assert.deepEqual(codexSessionModel(across, home), { model: 'best', effort: 'medium' });

  const worked = workedSummary([
    { phase: 'plan', model: 'best', effort: 'xhigh' },
    { phase: 'build', model: 'best', effort: 'high' },
    { phase: 'build', model: 'best', effort: 'high' },
    { phase: 'fix', model: '', effort: 'medium' }
  ]);
  assert.deepEqual(worked, [
    { phase: 'plan', model: 'best', effort: 'xhigh', turns: 1 },
    { phase: 'build', model: 'best', effort: 'high', turns: 2 },
    { phase: 'fix', model: '', effort: 'medium', turns: 1 }
  ]);
  assert.equal(
    workedLine(worked),
    '- **模型与思考强度**：规划 best · xhigh；搭建 best · high（2 轮）；修改 默认模型 · medium'
  );
  assert.equal(workedLine([]), '');
});
