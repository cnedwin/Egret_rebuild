// SPDX-License-Identifier: Apache-2.0
// The scorer owns the answer key. The provider sees only Wing's normal
// confirmed request and a neutral sheet in a new conversation.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { canonicalTextBytes, fingerprintFile } from '../../../tools/lib/file-identity.mjs';
import { proposeMotion } from '../../server/retro-motion.mjs';
import { cases, loveCases, sha } from './cases.mjs';
import { codex } from './codex.mjs';
import { score } from './score.mjs';

const string = { type: 'string' };
const { values: opts } = parseArgs({
  options: {
    games: string,
    wardrobe: string,
    role: string,
    mode: string,
    model: string,
    out: string,
    replay: string,
    'send-sheets': { type: 'boolean' }
  }
});
const { mode = 'oracle', model = 'gpt-6.3-astra' } = opts;
assert.ok(
  opts.out && ['oracle', 'codex', 'replay'].includes(mode),
  'Specify --out NEW_DIRECTORY and optionally --mode oracle|codex|replay'
);
assert.equal(Boolean(opts['send-sheets']), mode === 'codex', 'Only live Codex requests require --send-sheets');
assert.equal(Boolean(opts.replay), mode === 'replay', 'Use --mode replay --replay RUN_DIRECTORY together');
assert.ok(!opts.model || mode === 'codex');
assert.ok(!(opts.games && opts.wardrobe), 'Run exported outfits separately');
const folder = resolve(opts.out);
const save = (p, d) => writeFileSync(join(folder, p), canonicalTextBytes(JSON.stringify(d, null, 2)), { flag: 'wx' });
const data = opts.wardrobe ? loveCases(resolve(opts.wardrobe)) : cases(opts.games && resolve(opts.games));
const all = data.filter(c => !opts.role || opts.role === c.role);
assert.ok(all.length, 'No matching actions');
mkdirSync(folder);
const version = ['retro-motion.mjs', 'retro-motion-inspection.mjs', 'retro-motion-sheet.mjs'].map(file =>
  fingerprintFile(resolve(import.meta.dirname, '../..'), 'server/' + file)
);
const digest = c => sha(JSON.stringify(c));
save('run.json', {
  mode,
  version,
  model: mode === 'codex' ? model : null,
  node: process.version,
  time: new Date(),
  cases: all.map(({ id, role, clip, truth, request, source, original, height, fingerprints }) => ({
    id,
    role,
    clip,
    truth,
    height,
    fingerprints,
    requestHash: digest(request),
    input: digest(source),
    original: digest(original)
  }))
});
let done = 0;
const list = [];
for (const c of all) {
  const { id, role, clip, truth, request } = c;
  const t0 = performance.now();
  const source = c.source;
  const exact = digest(source);
  const line = { id, role, clip, truth, input: exact };
  let received = false,
    drift = false;
  const byok = {
    loadRawConfig: () => ({
      preferredBrain: 'openai',
      openai: { baseUrl: 'https://benchmark.invalid', textModel: 'isolated-bench', apiKey: 'unused' }
    }),
    pickAvailableLlm: () => 'openai',
    async generateMultimodalText({ systemPrompt, userPrompt, attachments, signal }) {
      assert.ok(!received);
      received = true;
      const png = Buffer.from(attachments[0].dataUrl.split(',')[1], 'base64');
      assert.equal(sha(png), line.image);
      const hash = digest([systemPrompt, userPrompt, line.image]);
      line.hash = hash;
      const { frames, bones, tracks } = JSON.parse(userPrompt);
      line.keys = Object.values(tracks)
        .flatMap(t => Object.values(t))
        .reduce((n, a) => n + a.length, 0);
      line.size = Buffer.byteLength(userPrompt);
      const begin = performance.now();
      if (mode === 'codex') {
        const transport = await codex({ systemPrompt, userPrompt, png }, signal, model);
        line.usage = transport.usage;
        line.reply = transport.text;
        line.transport = transport.error;
      } else if (mode === 'replay') {
        drift = true;
        const old = JSON.parse(readFileSync(join(resolve(opts.replay), id + '.json')));
        assert.equal(old.id, id);
        assert.equal(old.hash, hash);
        assert.equal(old.input, exact);
        line.reply = old.reply;
        line.transport = old.transport;
        drift = false;
      } else {
        const findings = truth.map(({ bone, channel, key, peak, delta, kind }) => {
          const frame =
            frames.reduce(
              (prev, f, i) => (Math.abs(f.time - peak) < Math.abs(frames[prev].time - peak) ? i : prev),
              0
            ) + 1;
          return {
            kind,
            frame,
            bone: bones.find(b => b.name === bone).id,
            reason: '本地已知答案。',
            edits: [{ channel, key, delta, shift: 0 }]
          };
        });
        line.reply = JSON.stringify({ observation: '只验证已知的修复路径。', findings });
      }
      line.providerMs = performance.now() - begin;
      if (line.transport) throw Error(line.transport);
      return { text: line.reply };
    }
  };
  try {
    const p = await proposeMotion(request, source, byok);
    const png = Buffer.from(p.sheet.split(',')[1], 'base64');
    line.image = sha(png);
    line.times = p.frames.map(f => f.time);
    line.complete = p.review.complete;
    writeFileSync(join(folder, id + '.png'), png, { flag: 'wx' });

    const result = await proposeMotion({ ...request, visual: p.digest }, source, byok);
    line.findings = result.diagnosis.findings;
    line.observation = result.diagnosis.observation;
    line.unchanged = result.unchanged;
    line.animation = result.animation;
    if (result.comparison)
      writeFileSync(join(folder, id + '-after.png'), Buffer.from(result.comparison.sheet.split(',')[1], 'base64'), {
        flag: 'wx'
      });
  } catch (e) {
    line.error = drift ? 'REPLAY_INPUT_MISMATCH' : (e.code ?? e.message);
  }
  assert.equal(exact, digest(source));
  line.wallMs = performance.now() - t0;
  save(id + '.json', line);
  list.push(score(c, line));
  console.log(
    ++done,
    role,
    clip,
    truth[0]?.kind ?? 'original',
    line.error ?? (line.animation ? 'draft' : line.findings?.length ? 'warn' : 'keep')
  );
}

const totals = { cases: list.length };
for (const k of ['positive', 'invalid', 'covered', 'detected', 'restored', 'exact', 'linked', 'alert', 'edited']) {
  totals[k] = list.filter(s => s[k] && (!['alert', 'edited'].includes(k) || !s.positive)).length;
}
totals.tokens =
  mode === 'codex' && list.every(s => s.usage)
    ? list.reduce((n, s) => n + s.usage.input_tokens + s.usage.output_tokens, 0)
    : null;
totals.wallMs = list.reduce((n, s) => n + s.wallMs, 0);
save('graded.json', { mode, totals, scores: list });
console.log(mode, totals);
if (
  totals.invalid ||
  totals.edited ||
  totals.detected !== totals.positive ||
  totals.linked !== totals.positive ||
  (mode === 'oracle' && totals.exact !== totals.positive)
)
  process.exitCode = 1;
