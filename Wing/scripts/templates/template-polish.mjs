// SPDX-License-Identifier: Apache-2.0
/**
 * Polishes one game in Wing's studio with a list of requests, one edit after another, as the creator would ask them
 * in the workbench; then plays the game, runs its rule tests and reads how ready it is for players. It runs a real
 * agent and spends its quota, so it is not part of the test suite.
 *
 *   node Wing/scripts/templates/template-polish.mjs --home <Wing home> --project <id> --requests <requests.json>
 *                                                   --out <folder> [--only 1,2] [--autoplay 30]
 *
 * The game is `<home>/games/<id>`, as `scripts/studio-benchmark.mjs` leaves it under `<out>/home`. `requests.json` is
 * a list of requests, each a string (`curate-requests.json` beside this script holds the curation and interface
 * requests); `--only` picks some by number, from 1. Each request's reply is kept in `<out>/results.json` as it comes,
 * the run's progress in `<out>/polish.log`, and the playtest, tests and readiness after the last in
 * `<out>/summary.json` with the playtest's pictures under `<out>/final/`.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function option(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1] : fallback;
}

const home = option('home');
const projectId = option('project');
const requestsFile = option('requests');
const out = option('out');
if (!home || !projectId || !requestsFile || !out) {
  console.error(
    'Usage: node template-polish.mjs --home <Wing home> --project <id> --requests <requests.json> --out <folder> ' +
      '[--only 1,2] [--autoplay 30]'
  );
  process.exit(2);
}
const all = JSON.parse(fs.readFileSync(path.resolve(requestsFile), 'utf8'));
if (!Array.isArray(all) || all.some(request => typeof request !== 'string' || !request.trim())) {
  throw new Error(`${requestsFile} must be a list of requests, each a string`);
}
const only = option('only');
const picked = only ? only.split(',').map(number => Number(number.trim())) : all.map((_, at) => at + 1);
if (picked.some(number => !Number.isInteger(number) || number < 1 || number > all.length)) {
  throw new Error(`--only names requests 1 to ${all.length}: ${only}`);
}
const requests = picked.map(number => all[number - 1]);
const autoplaySeconds = Math.max(0, Number(option('autoplay', 30)) || 0);

process.env.EGRET_WING_HOME = path.resolve(home);
const wingDir = path.resolve(import.meta.dirname, '..', '..');
const load = name => import(pathToFileURL(path.join(wingDir, 'server', name)).href);
const { createWingServer } = await load('index.mjs');
const { playtestGame } = await load('playtest.mjs');
const { readiness, readinessLine } = await load('commercial-readiness.mjs');
const { runGameTests } = await load('game-tests.mjs');
const { releaseLine } = await load('release-kit.mjs');
const { readStudioPlan, stageReport } = await load('game-studio.mjs');
const gamesRoot = path.join(path.resolve(home), 'games');
const dir = path.join(gamesRoot, projectId);
if (!fs.existsSync(path.join(dir, 'wing.project.json'))) throw new Error(`${dir} holds no game`);
const outDir = path.resolve(out);
fs.mkdirSync(outDir, { recursive: true });
const log = line => {
  const text = `[${new Date().toISOString().slice(11, 19)}] ${line}`;
  console.log(text);
  fs.appendFileSync(path.join(outDir, 'polish.log'), `${text}\n`);
};

const app = await createWingServer({ gamesRoot, port: 0 });
/** A request to the workbench that may take as long as the agent does. */
const call = (route, body) =>
  new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const request = http.request(
      app.url + route,
      {
        method: data ? 'POST' : 'GET',
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}
      },
      response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => {
          try {
            resolve({ status: response.statusCode, ...JSON.parse(Buffer.concat(chunks).toString('utf8')) });
          } catch (error) {
            reject(error);
          }
        });
      }
    );
    request.setTimeout(0);
    request.on('error', reject);
    if (data) request.write(data);
    request.end();
  });
const report = app.orchestrator.onProgress;
app.orchestrator.onProgress = event => {
  if (event.phase === 'cli-activity' && event.note) log(`  note: ${String(event.note).slice(0, 200)}`);
  else if (event.phase !== 'cli-activity') log(`  ${event.phase}: ${String(event.detail || '').slice(0, 200)}`);
  report?.(event);
};

const results = [];
try {
  for (const [at, prompt] of requests.entries()) {
    log(`request ${at + 1}/${requests.length}: ${prompt.slice(0, 120)}…`);
    const started = Date.now();
    const done = await call(`/api/projects/${encodeURIComponent(projectId)}/iterate`, { prompt });
    const reply = done.assistantMessage?.text || done.error || '';
    log(`request ${at + 1} answered ${done.status} in ${Math.round((Date.now() - started) / 60000)} min:\n${reply}`);
    results.push({ prompt, status: done.status, reply, files: (done.patchedFiles || []).length });
    fs.writeFileSync(path.join(outDir, 'results.json'), `${JSON.stringify(results, null, 2)}\n`);
    // An edit of a template is made on a copy of it; the requests after it would change the copy, not this game.
    if (done.autoForked) throw new Error(`${projectId} is a template: Wing copied it to ${done.projectId}`);
  }
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
  const { previewOrigin } = await call('/api/bootstrap');
  log('playing the polished game…');
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${encodeURIComponent(projectId)}&t=${Date.now()}`,
    outDir: path.join(outDir, 'final'),
    width: meta.width || 960,
    height: meta.height || 540,
    autoplaySeconds
  });
  const tests = await runGameTests(dir);
  const ready = readiness(dir, { tests, plan: readStudioPlan(dir), shell: stageReport(seen) });
  const models = seen.autoplay?.models?.models || [];
  const summary = {
    tests: { files: tests.files.length, passed: tests.passed, failed: tests.failed.map(item => item.name ?? item) },
    readiness: readinessLine(ready),
    missing: ready.items.filter(item => !item.ok).map(item => `${item.label}: ${item.saw}`),
    release: releaseLine(dir),
    bootError: seen.bootError || '',
    autoplay: seen.autoplay
      ? { ended: seen.autoplay.ended, errors: seen.autoplay.errors, feel: seen.autoplay.feel }
      : null,
    journey: seen.journey ? { phone: seen.journey.phone, pause: seen.journey.pause } : null,
    // A 3D game's models as the model check found them.
    models: models.length
      ? {
          count: models.length,
          problems: models.flatMap(model =>
            (model.problems || []).map(problem => `${model.slotId}: ${problem.code} ${(problem.parts || []).join(',')}`)
          )
        }
      : null,
    errors: seen.errors
  };
  fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  log(`summary: ${JSON.stringify(summary).slice(0, 2000)}`);
} finally {
  await app.close();
}
