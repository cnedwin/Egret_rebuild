// SPDX-License-Identifier: Apache-2.0
// Offline consistency check for self-reported observations. Never authenticate participants or publish.
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalTextBytes, fingerprintFile, ownerRelativePath } from '../../tools/lib/file-identity.mjs';

class InvalidStudy extends Error {}
function check(ok, section) {
  if (!ok) throw new InvalidStudy('Check ' + section);
}
function fields(row, names, section) {
  const keys = names.split(' ');
  check(row && typeof row === 'object' && !Array.isArray(row) && keys.length === Object.keys(row).length
    && keys.every(k => Object.hasOwn(row, k)), section);
}
const count = n => Number.isSafeInteger(n) && n >= 0;
const sha = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);

const suiteSha256 = () => fingerprintFile(fileURLToPath(new URL('../../', import.meta.url)), 'GameServer/tests/generation.test.mjs').sha256;
const modelId = name => createHash('sha256').update(name).digest('hex');
const generated = 'rules/tests/generated.test.mjs';
const selected = ['game.json', 'play/board.mjs', 'rules/GameRules.ts', 'rules/input.ts', 'rules/index.ts',
  'rules/buzzer.ts', 'rules/dribble.ts', 'rules/firefly.ts', 'rules/fireflyCounts.ts', 'rules/agents/firefly.ts', generated];

function input(root, name) {
  check(fingerprintFile(root, name).bytes <= 65536, 'input size');
  return JSON.parse(readFileSync(join(root, name), 'utf8'));
}

function packageIdentity(root) {
  const kit = input(root, 'kit.json');
  fields(kit, 'format commit sha256 files bytes', 'kit receipt');
  const archive = fingerprintFile(root, 'source.tar.gz');
  check(kit.format === 1 && typeof kit.commit === 'string' && /^[0-9a-f]{40}$/.test(kit.commit)
    && count(kit.files) && kit.files > 0 && archive.bytes > 0 && archive.bytes === kit.bytes
    && archive.sha256 === kit.sha256, 'package identity');
  return { commit: kit.commit, sha256: archive.sha256 };
}

// The test harness supplies the owned temporary project. Never capture command output or provider messages.
export function captureRun(target, model, version, head) {
  check(typeof target === 'string' && isAbsolute(target), 'absolute review directory');
  check(!model || sha(version), 'EGS_AUTHOR_MODEL_SHA256');
  const parent = realpathSync(dirname(target));
  const { commit, sha256 } = packageIdentity(parent);
  check(head === commit, 'checkout revision');
  const report = { format: 2, commit, sha256, suiteSha256: suiteSha256(), source: model ? 'model' : 'offline',
    modelIdSha256: model ? modelId(model) : null, modelSha256: model ? version : null,
    budgetTokens: model ? 160 : 0, results: [] };
  let root;
  try {
    root = join(parent, ownerRelativePath(dirname(target), target));
    mkdirSync(root, { mode: 0o700 });
  } catch { throw new InvalidStudy('Use a new review directory under an existing parent'); }
  return {
    record(project, brief, passed) {
      check(count(brief) && brief >= 1 && brief <= 10 && typeof passed === 'boolean'
        && !report.results.some(result => result.brief === brief), 'brief identity');
      const files = [];
      if (existsSync(project)) {
        const source = realpathSync(project);
        for (const path of selected) {
          if (!existsSync(join(source, path))) continue;
          const original = fingerprintFile(source, path);
          const name = brief + '/' + path;
          mkdirSync(dirname(join(root, name)), { recursive: true, mode: 0o700 });
          copyFileSync(join(source, path), join(root, name), constants.COPYFILE_EXCL);
          const saved = fingerprintFile(root, name);
          check(original.sha256 === saved.sha256, 'captured project bytes');
          files.push(saved);
        }
      }
      report.results.push({ brief, passed, files });
    },
    finish(finalHead) {
      const current = packageIdentity(parent);
      check(finalHead === commit && current.commit === commit && current.sha256 === sha256, 'changed checkout or package');
      writeFileSync(join(root, 'manifest.json'), canonicalTextBytes(JSON.stringify(report)), { flag: 'wx', mode: 0o600 });
    }
  };
}

export function review(directory) {
  const root = realpathSync(directory);
  const kit = packageIdentity(root);
  const study = input(root, 'study.json');
  fields(study, 'format source commit sha256 participants deployments generation', 'study header');
  check(study.format === 1 && study.source === 'external-ts' && kit.commit === study.commit
    && kit.sha256 === study.sha256, 'study origin');

  const records = new Set();
  function evidence(name, hash) {
    const file = fingerprintFile(root, name);
    check(file.bytes && file.sha256 === hash && !records.has(hash), 'evidence digests');
    records.add(hash);
  }
  function cohort(rows, kind) {
    check(Array.isArray(rows), kind);
    const ids = new Set();
    for (const { id, record } of rows) {
      check(typeof id === 'string' && /^[a-f0-9]{16}$/.test(id) && !ids.has(id), kind);
      ids.add(id);
      evidence(id + '-' + kind + '.log', record);
    }
  }
  cohort(study.participants, 'timing');
  check(study.participants.length === 5, 'cohort size');
  let onTime = 0;
  for (const person of study.participants) {
    fields(person, 'id downloadMs firstGameMs ruleTestMs record', 'participant');
    const { downloadMs, firstGameMs: first, ruleTestMs: rule } = person;
    check(count(downloadMs) && (first === null || count(first) && first > 0)
      && (rule === null || first !== null && count(rule) && rule > first), 'cumulative times');
    if (first !== null && first <= 600000 && rule !== null && rule <= 1800000) onTime++;
  }
  cohort(study.deployments, 'deployment');
  const steps = 'clean create edit deploy upgrade recover rollback';
  const complete = study.deployments.filter(attempt => {
    fields(attempt, 'id record ' + steps, 'deployment');
    const results = steps.split(' ').map(step => attempt[step]);
    check(results.every(v => typeof v === 'boolean'), 'deployment outcomes');
    return results.every(Boolean);
  }).length;

  const g = study.generation;
  fields(g, 'source model modelSha256 suiteSha256 budgetTokens record results', 'generation');
  check(g.source === 'model-human' && typeof g.model === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,95}$/i.test(g.model)
    && sha(g.modelSha256) && g.suiteSha256 === suiteSha256() && g.budgetTokens === 160, 'model, suite or budget');
  const log = 'generation/manifest.json';
  evidence(log, g.record);
  const run = input(root, log);
  fields(run, 'format commit sha256 source modelIdSha256 modelSha256 suiteSha256 budgetTokens results', 'run header');
  check(run.format === 2 && run.commit === kit.commit && run.sha256 === kit.sha256, 'generation package');
  check(run.source === 'model' && run.modelIdSha256 === modelId(g.model)
    && run.modelSha256 === g.modelSha256 && run.suiteSha256 === g.suiteSha256 && run.budgetTokens === g.budgetTokens
    && Array.isArray(run.results) && run.results.length === 10, 'generation origin');
  check(Array.isArray(g.results) && g.results.length === 10, 'brief count');
  for (const [index, row] of g.results.entries()) {
    fields(row, 'brief repairs automated intent', 'brief ' + (index + 1));
    check(row.brief === index + 1 && count(row.repairs) && row.repairs <= 2
      && typeof row.automated === 'boolean' && (row.intent === null || typeof row.intent === 'boolean'), 'brief results');
    const saved = run.results[index];
    fields(saved, 'brief passed files', 'captured result');
    check(saved.brief === row.brief && saved.passed === row.automated && Array.isArray(saved.files), 'captured result');
    const expected = new Set(selected.map(name => row.brief + '/' + name));
    for (const item of saved.files) {
      fields(item, 'path bytes sha256', 'captured file');
      check(expected.delete(item.path), 'captured path');
      const file = fingerprintFile(root, 'generation/' + item.path);
      check(file.bytes === item.bytes && file.sha256 === item.sha256, 'captured bytes');
    }
    if (row.automated && row.brief <= 4) expected.delete(row.brief + '/' + generated);
    check(!row.automated || expected.size === 0, 'missing project files');
    check(saved.files.length || row.intent !== true, 'intent without generated output');
  }
  const reviewed = g.results.filter(r => r.intent !== null).length;
  const automated = g.results.filter(r => r.automated).length;
  const matched = g.results.filter(r => r.automated && r.intent).length;
  return { format: 1, commit: kit.commit, sha256: kit.sha256, source: 'self-reported',
    onTime, downloadMs: study.participants.map(p => p.downloadMs).sort((a, b) => a - b),
    complete, automated, reviewed, matched, targetsMet: onTime >= 4 && complete > 0 && reviewed === 10 && matched >= 8,
    identityVerified: false, releaseAuthorized: false };
}

if (import.meta.main) {
  try {
    check(process.argv.length === 3, 'usage: node GameServer/release/study.mjs <directory>');
    const summary = review(process.argv[2]);
    console.log(JSON.stringify(summary));
    process.exitCode = summary.targetsMet ? 0 : 1;
  } catch (error) {
    console.error(error instanceof InvalidStudy ? error.message : 'Cannot read study data or evidence');
    process.exitCode = 2;
  }
}
