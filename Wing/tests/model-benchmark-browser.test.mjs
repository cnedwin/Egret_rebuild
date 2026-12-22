// SPDX-License-Identifier: Apache-2.0
// scripts/model-benchmark.mjs from end to end in the browser of this machine: models that are ready are measured and
// drawn alike whatever file they are, a blind sheet is filled in as a judge does it, and the report joins the two. The
// sessions of an agent are run with a stand-in for Codex and Claude Code.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { compileParametricModel } from '../server/parametric-model.mjs';
import { jpegSize } from '../server/model-look.mjs';
import { findBrowser } from '../server/playtest.mjs';

const script = path.resolve(import.meta.dirname, '../scripts/model-benchmark.mjs');
const browserPath = findBrowser();
const options = { skip: !browserPath && 'no Edge or Chrome on this machine' };

const BRIEFS = [
  { id: 'crate', role: 'prop', budget: 40, prompt: 'A wooden crate' },
  { id: 'gem', role: 'prop', prompt: '一颗宝石' }
];
const RECIPE = JSON.stringify({
  parts: [
    { shape: 'box', scale: [1, 1, 1], pos: [0, 0.5, 0], color: '#8a5a33' },
    { shape: 'cylinder', sides: 16, scale: [0.4, 0.2, 0.4], pos: [0, 1.1, 0], color: '#c9571f' }
  ]
});
/** A cube with a smaller one inside it that nobody can see, as kit parts. */
const KIT = `import { defineModel } from './kit/model3d.ts';
export default defineModel('crate-of-the-kit', m => {
  m.box(1, 1, 1, 0x8a5a33).ground().name('shell');
  m.box(0.2, 0.2, 0.2, 0xc03020).at(0, 0.5, 0).name('kernel');
});
`;
/** A cube made with the engine a function is handed, in a module beside another. */
const ENGINE = `import { width } from './sizes.mjs';
export default E => {
  const cube = new E.Mesh3D(E.createBoxGeometry3D({ width, height: 1, depth: 1 }), E.createStandardMaterial3D({ color: 0x8a5a33 }));
  cube.setPosition(0, 0.5, 0);
  return cube;
};
`;

function folder(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-benchmark-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const put = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  put('briefs.json', JSON.stringify(BRIEFS));
  const out = path.join(dir, 'out');
  const run = (command, ...more) =>
    new Promise(resolve => {
      const child = spawn(process.execPath, [script, command, '--out', out, ...more]);
      const said = { stdout: '', stderr: '' };
      for (const name of ['stdout', 'stderr']) child[name].setEncoding('utf8').on('data', text => (said[name] += text));
      child.on('close', status => resolve({ status, ...said }));
    });
  const kept = name => JSON.parse(fs.readFileSync(path.join(out, name), 'utf8'));
  return { dir, out, put, run, kept };
}

test('ready models of every form are measured and drawn alike, judged blind and reported', options, async t => {
  const { dir, out, put, run, kept } = folder(t);
  put('models/crate/secret-kit/model.kit.ts', KIT);
  put('models/crate/secret-engine/a/model.mjs', ENGINE);
  put('models/crate/secret-engine/a/sizes.mjs', 'export const width = 1;');
  put(
    'models/crate/secret-engine/b/src/model.ts',
    "import { box } from './box.mjs';\nexport default box.missing.part;\n"
  );
  put('models/crate/secret-engine/b/src/box.mjs', 'export const box = {};');
  put('models/crate/secret-recipe/model.json', RECIPE);
  put('models/gem/secret-file/model.glb', compileParametricModel(RECIPE).glb);
  put('models/gem/secret-recipe/model.json', '{"parts":[]}');
  put('models/gem/secret-engine/model.mjs', ENGINE.replace('return cube', 'return { cube, twin: cube.clone() }'));
  put('models/gem/secret-engine/sizes.mjs', 'export const width = 1;');
  const measure = ['measure', '--models', path.join(dir, 'models'), '--briefs', path.join(dir, 'briefs.json')];

  const first = await run(...measure);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Measuring 7 model\(s\)/);
  const { runs } = kept('results.json');
  const of = (brief, arm, name = '1') => runs.find(one => one.brief === brief && one.arm === arm && one.run === name);
  const numbers = ({ ok, triangles, draws, size, findings }) => ({ ok, triangles, draws, size, findings });
  assert.deepEqual(numbers(of('crate', 'secret-kit')), {
    ok: true,
    triangles: 24,
    draws: 1,
    size: [1, 1, 1],
    findings: { HIDDEN: 1 }
  });
  assert.deepEqual(numbers(of('crate', 'secret-engine', 'a')), {
    ok: true,
    triangles: 12,
    draws: 1,
    size: [1, 1, 1],
    findings: {}
  });
  const recipe = of('crate', 'secret-recipe');
  assert.equal(recipe.triangles, compileParametricModel(RECIPE).stats.triangles);
  // The budget of the brief: the same model has more to spend in the other.
  assert.deepEqual(recipe.findings, { OVER_BUDGET: 1 });
  assert.deepEqual(numbers(of('gem', 'secret-file')), { ...numbers(recipe), findings: {} });
  assert.match(of('crate', 'secret-engine', 'b').error, /src\/model\.ts:2:\d+: .*undefined/);
  assert.equal(of('gem', 'secret-recipe').ok, false);
  assert.match(of('gem', 'secret-engine').error, /^The default export is not one model/);
  const pictures = runs.filter(({ ok }) => ok).map(({ brief, arm, run: name }) => [brief, arm, name].join('/'));
  // Square: the line under the views, with the model's name and triangles, is cut off.
  for (const name of pictures)
    assert.deepEqual(jpegSize(fs.readFileSync(path.join(out, 'runs', name, 'views.jpg'))), { width: 934, height: 934 });

  // Measured again, nothing is; under another request, the runs would no longer be answers to one question.
  assert.match((await run(...measure)).stdout, /7 run\(s\) are in out already\. Measuring 0/);
  put('briefs.json', JSON.stringify([{ ...BRIEFS[0], prompt: 'An iron crate' }, BRIEFS[1]]));
  const changed = await run(...measure);
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /The brief "crate" is not the one this folder began with/);

  assert.equal((await run('sheet', '--seed', 'secret-seed')).status, 0);
  const key = kept('key.json');
  assert.equal(key.seed, 'secret-seed');
  assert.deepEqual(key.sheets.crate.failed, [{ brief: 'crate', arm: 'secret-engine', run: 'b' }]);
  const blind = fs.readdirSync(path.join(out, 'blind'), { recursive: true, withFileTypes: true });
  for (const entry of blind.filter(file => file.isFile() && !file.name.endsWith('.jpg'))) {
    const text = fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8');
    assert.doesNotMatch(text, /secret|triangle|wing-model|crate-of-the-kit|buildMs/i, entry.name);
  }
  // Each number of a sheet shows the model that the key names for it.
  for (const [id, { shown }] of Object.entries(key.sheets))
    for (const [i, { brief, arm, run: name }] of shown.entries()) {
      const picture = fs.readFileSync(path.join(out, 'blind', id, `${i + 1}.jpg`));
      assert.ok(picture.equals(fs.readFileSync(path.join(out, 'runs', brief, arm, name, 'views.jpg'))));
    }
  const again = await run('sheet');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /There is a key\.json/);

  // A judge who knows good from bad: the arms get what they are worth wherever the sheet put them.
  const worth = { 'secret-kit': 6.5, 'secret-engine': 9, 'secret-recipe': 4, 'secret-file': 8 };
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: browserPath });
  try {
    for (const [id, { shown }] of Object.entries(key.sheets)) {
      const page = await browser.newPage();
      const asked = [];
      page.on('request', request => asked.push(request.url().split(':')[0]));
      await page.goto(pathToFileURL(path.join(out, 'blind', id, 'sheet.html')).href);
      const ballots = [];
      page.on('download', file => ballots.push(file));
      await page.click('footer button');
      for (const [i, { arm }] of shown.entries())
        for (const what of ['likeness', 'shape', 'detail', 'material', 'overall'])
          await page.fill(`[name="${i + 1}-${what}"]`, String(worth[arm]));
      await page.fill('[name="1-note"]', '边角太硬');
      assert.equal(await page.textContent('output'), `已填 ${shown.length * 5} / ${shown.length * 5}`);
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('footer button')]);
      // The empty form gave no ballot.
      assert.equal(ballots.length, 1);
      await file.saveAs(path.join(out, 'ballots', file.suggestedFilename()));
      assert.deepEqual(
        [...new Set(asked)].filter(scheme => !['file', 'data', 'blob'].includes(scheme)),
        []
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
  const report = await run('report');
  assert.equal(report.status, 0, report.stderr);
  const text = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
  // Its other run made no model.
  assert.match(text, /\| crate \| 4\.5 \(9\.0, 0\.0\) \| - \| 6\.5 \(6\.5\) \| 4\.0 \(4\.0\) \|/);
  assert.match(text, /\| secret-file : secret-recipe \| 1 : 0 \| 0 \| \+8\.0 \| 1\.000 \|/);
  assert.match(text, /, run (?:1|a): 边角太硬/);
  assert.ok(!text.includes(dir));
});

/** Writes the model of the brief, looks at it twice as the task tells, and says what it was told. */
test('a timed-out file stays out of the blind set when old runs are measured again', options, async t => {
  const { dir, put, run, kept } = folder(t);
  const partial = {
    brief: 'crate',
    arm: 'other',
    run: '1',
    timedOut: true,
    ok: true,
    seconds: 600,
    looks: 3,
    worked: 'mock'
  };
  put('previous/results.json', JSON.stringify({ version: 1, runs: [partial] }));
  put('previous/runs/crate/other/1/src/model.ts', KIT);
  put('previous/runs/crate/other/2/src/model.ts', KIT);
  const seen = await run(
    'measure',
    '--models',
    path.join(dir, 'previous/runs'),
    '--briefs',
    path.join(dir, 'briefs.json')
  );
  assert.equal(seen.status, 0, seen.stderr);
  const runs = kept('results.json').runs;
  assert.equal(runs.length, 2);
  const lost = runs.find(item => item.run === '1');
  assert.deepEqual([lost.ok, lost.timedOut, lost.seconds, lost.looks, lost.worked], [false, true, 600, 3, 'mock']);
  assert.equal(runs.find(item => item.run === '2').ok, true);
  const sheet = await run('sheet');
  assert.equal(sheet.status, 0, sheet.stderr);
  const { shown, failed } = kept('key.json').sheets.crate;
  assert.deepEqual(
    shown.map(row => row.run),
    ['2']
  );
  assert.deepEqual(
    failed.map(row => row.run),
    ['1']
  );
});

test('the folder of an arm that holds no model is a failed run', options, async t => {
  const { dir, put, run, kept } = folder(t);
  put('models/gem/secret-idle/notes.txt', 'Nothing came of it.');
  const seen = await run('measure', '--models', path.join(dir, 'models'), '--briefs', path.join(dir, 'briefs.json'));
  assert.equal(seen.status, 0, seen.stderr);
  assert.match(seen.stdout, /gem, secret-idle, run 1: no model\. There is none of model\.kit\.ts/);
  assert.deepEqual(
    kept('results.json').runs.map(({ arm, ok }) => [arm, ok]),
    [['secret-idle', false]]
  );
});

const AGENT = `import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('2.1.347 (Claude Code)'); process.exit(0); }
let task = '';
for await (const chunk of process.stdin.setEncoding('utf8')) task += chunk;
const claude = args[0] !== 'exec';
fs.appendFileSync(process.env.STAND_IN_LOG, JSON.stringify({ args, task, cwd: process.cwd(), files: fs.readdirSync('.'), art: fs.readFileSync('.wing/studio/art.md', 'utf8') }) + '\\n');
if (fs.existsSync(process.env.STAND_IN_LOG + '.signed-out')) { console.log('Not logged in'); process.exit(1); }
if (!claude) {
  fs.writeFileSync('src/model.ts', ${JSON.stringify(KIT)});
  const look = /\`node (\\S+) (\\S+)\`/.exec(task).slice(1);
  for (let i = 0; i < 2; i++) fs.writeFileSync('look.txt', spawnSync(process.execPath, look, { encoding: 'utf8' }).stdout);
  if (!/24 triangles/.test(fs.readFileSync('look.txt', 'utf8'))) process.exit(3);
}
const done = 'It is finished.';
if (claude) console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: done, session_id: 's' }));
else {
  fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], done);
  console.log(JSON.stringify({ type: 'item.completed', item: { id: 'a', type: 'agent_message', text: done } }));
}
`;

test('a named agent makes each model in a studio folder of its own, and a stop is no result', options, async t => {
  const { dir, out, put, run, kept } = folder(t);
  put('agent.mjs', AGENT);
  const log = path.join(dir, 'log.jsonl');
  const windows = process.platform === 'win32';
  const bin = path.join(dir, windows ? 'agent.cmd' : 'agent');
  fs.writeFileSync(
    bin,
    windows
      ? `@set "STAND_IN_LOG=${log}"\r\n@"${process.execPath}" "${path.join(dir, 'agent.mjs')}" %*\r\n`
      : `#!/bin/sh\nSTAND_IN_LOG='${log}' exec "${process.execPath}" "${path.join(dir, 'agent.mjs')}" "$@"\n`,
    { mode: 0o755 }
  );
  put(
    'settings.json',
    JSON.stringify({
      customCliPaths: { codex: bin, claude: bin },
      studioAgents: { codex: { build: { model: '', effort: 'high' } } }
    })
  );
  const measure = (...more) =>
    run('measure', '--briefs', path.join(dir, 'briefs.json'), '--settings', path.join(dir, 'settings.json'), ...more);
  const sessions = () =>
    fs
      .readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));

  put('log.jsonl.signed-out', '');
  const stopped = await measure('--agent', 'codex', '--runs', '1');
  assert.equal(stopped.status, 1);
  assert.match(
    stopped.stdout,
    /^0 run\(s\) are in out already\. Starting 2 session\(s\) of codex high, .* up to 60 minutes\. They spend the quota/
  );
  assert.equal(sessions().length, 1);
  assert.equal(fs.existsSync(path.join(out, 'results.json')), false);

  fs.rmSync(`${log}.signed-out`);
  const made = await measure('--agent', 'codex', '--runs', '1');
  assert.equal(made.status, 0, made.stderr);
  const [, crate, gem] = sessions();
  assert.match(crate.task, /The creator's words:\n\nA wooden crate\n[^]* 40 triangles/);
  assert.match(gem.task, /一颗宝石\n[^]* 3000 triangles/);
  // The studio's texts and kit are there, and neither its task of a whole game nor another run.
  assert.ok(crate.files.includes('.wing') && !crate.files.includes('AGENTS.md') && !crate.files.includes('CLAUDE.md'));
  assert.match(crate.art, /`node \.wing\/studio\/look\.mjs /);
  assert.notEqual(crate.cwd, gem.cwd);
  for (const { cwd } of [crate, gem]) {
    assert.ok(path.relative(out, cwd).startsWith('..'));
    assert.equal(fs.existsSync(cwd), false);
  }
  const [run1] = kept('results.json').runs;
  assert.deepEqual(
    [run1.brief, run1.arm, run1.run, run1.worked, run1.looks, run1.triangles, run1.findings],
    ['crate', 'codex', '1', 'codex high', 2, 24, { HIDDEN: 1 }]
  );
  assert.ok(run1.seconds >= 1);
  assert.equal(fs.readFileSync(path.join(out, 'runs/crate/codex/1/src/model.ts'), 'utf8'), KIT);

  // A second round goes on after the first. An agent that says it is done and wrote nothing made no model.
  const idle = await measure('--agent', 'claude', '--arm', 'idle', '--only', 'gem', '--runs', '1');
  assert.equal(idle.status, 0, idle.stderr);
  assert.match(idle.stdout, /gem, idle, run 1: no model\. There is no module "src\/model\.ts"/);
  const claude = sessions().at(-1);
  assert.match(claude.task, /the tool look_at_model with \{ "model": "src\/model\.ts" \}/);
  assert.ok(claude.args.includes('--mcp-config'));
  // The art guide of a studio build with Claude Code: it names the tool, as such a session has no shell.
  assert.match(claude.art, /Your tool `look_at_model`/);
  assert.doesNotMatch(claude.art, /look\.mjs/);
  const { runs } = kept('results.json');
  assert.deepEqual(
    runs.map(({ arm, ok, looks }) => [arm, ok, looks]),
    [
      ['codex', true, 2],
      ['codex', true, 2],
      ['idle', false, 0]
    ]
  );

  // What an agent made can be measured again, beside the runs of another checkout.
  const other = path.join(dir, 'other');
  const remeasured = await run(
    ...['measure', '--briefs', path.join(dir, 'briefs.json'), '--out', other, '--models', path.join(out, 'runs')],
    ...['--only', 'crate']
  );
  assert.equal(remeasured.status, 0, remeasured.stderr);
  assert.equal(JSON.parse(fs.readFileSync(path.join(other, 'results.json'), 'utf8')).runs[0].triangles, 24);
});
