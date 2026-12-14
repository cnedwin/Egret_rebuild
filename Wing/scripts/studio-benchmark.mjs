// SPDX-License-Identifier: Apache-2.0
/**
 * Measures how Wing's studio makes games with a real local agent. For each description it makes a game through the
 * workbench's own route, times it and keeps what Wing reported along the way; then it plays the game in a browser and
 * keeps the pictures. With `--grow`, it then builds that many further milestones of the game's plan, as the creator
 * would from the co-director's desk, and plays the game again after each.
 *
 * It runs real agents and spends their quota, so it is not part of the test suite:
 *
 *   node scripts/studio-benchmark.mjs --briefs <briefs.json> --out <folder> [--agent codex] [--build core|whole]
 *                                     [--grow 0] [--rounds 1] [--autoplay 20] [--record] [--fresh-sessions] [--studio-agents <settings.json>]
 *
 * `--fresh-sessions` turns on AI Center's `studioFreshSessions` for the run: each milestone, and each check after the
 * milestones, in an agent session of its own, handed on through the game's journal. Run once with it and once without
 * to compare the two.
 *
 * `briefs.json` is a list of `{ "id", "brief", "choices"?, "original"? }`. `original` is what the game measured against
 * holds, as `{ "bytes", "modules", "tests", "assets", "entries" }`, each optional: the results then give each game's gap
 * to it. Wing's home for the run is `<out>/home`, and the results are `<out>/results.json`, with a table of them in
 * `<out>/report.md` and each game's pictures under `<out>/<id>/`. The results name no path outside `<out>`.
 * With `--record`, each turn of the agent is kept under `<out>/record/` for Wing's replay tests (`WING_STUDIO_RECORD`).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function option(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1] : fallback;
}

const out = path.resolve(option('out', 'studio-benchmark'));
const briefs = JSON.parse(fs.readFileSync(path.resolve(option('briefs', 'briefs.json')), 'utf8'));
const agent = option('agent', 'codex');
const build = option('build', 'core') === 'whole' ? 'whole' : 'core';
const grow = Math.max(0, Number(option('grow', 0)) || 0);
const rounds = Math.max(0, Math.min(4, Number(option('rounds', 1))));
const freshSessions = process.argv.includes('--fresh-sessions');

// Compare with explicit, identical phase settings without reading a personal provider file.
const file = option('studio-agents', null);
let studioAgents;
if (process.argv.includes('--studio-agents')) {
  if (!file) throw new Error('Missing --studio-agents file');
  const { savedAgentChoices, AGENT_PHASES } = await import('../server/agent-models.mjs');
  const source = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  const choices = savedAgentChoices(source)[agent];
  if (!AGENT_PHASES.every(phase => choices?.[phase]?.model && choices[phase].effort)) {
    throw new Error('Supply a model and effort for each phase of the selected agent');
  }
  studioAgents = { [agent]: choices };
}

const home = path.join(out, 'home');
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(
  path.join(home, 'providers.local.json'),
  JSON.stringify({
    preferredBrain: 'local-cli',
    preferredCli: agent,
    studioReviewRounds: rounds,
    ...(studioAgents ? { studioAgents } : {}),
    ...(freshSessions ? { studioFreshSessions: true } : {})
  })
);
process.env.EGRET_WING_HOME = home;
if (process.argv.includes('--record')) process.env.WING_STUDIO_RECORD = path.join(out, 'record');

const wingDir = path.resolve(import.meta.dirname, '..');
const { createWingServer } = await import(pathToFileURL(path.join(wingDir, 'server', 'index.mjs')).href);
const { checkSystems, playtestGame } = await import(pathToFileURL(path.join(wingDir, 'server', 'playtest.mjs')).href);
const { readStudioPlan } = await import(pathToFileURL(path.join(wingDir, 'server', 'game-studio.mjs')).href);
const { designedArt, designSummary } = await import(
  pathToFileURL(path.join(wingDir, 'server', 'game-design.mjs')).href
);
const { runGameTests } = await import(pathToFileURL(path.join(wingDir, 'server', 'game-tests.mjs')).href);
const autoplaySeconds = Math.max(0, Number(option('autoplay', 20)) || 0);
const gamesRoot = path.join(home, 'games');
const app = await createWingServer({ gamesRoot, port: 0 });

/** A request to the workbench that may take as long as the agent does. */
function call(route, body) {
  return new Promise((resolve, reject) => {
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
}

// What Wing reports while it works, for the timeline of each game.
let events = [];
let started = Date.now();
const report = app.orchestrator.onProgress;
app.orchestrator.onProgress = event => {
  if (event.phase !== 'cli-activity') {
    events.push({ at: Math.round((Date.now() - started) / 1000), phase: event.phase, detail: event.detail });
  } else if (event.note) {
    events.push({ at: Math.round((Date.now() - started) / 1000), phase: 'note', detail: event.note });
  }
  report?.(event);
};

/**
 * How the game in `dir` is made: its modules, their lines and bytes, its pictures and its slots. Lines alone said
 * little: agents write long lines, and a game of 63 KB counted 366 of them.
 */
function inventory(dir) {
  const files = sub =>
    fs.existsSync(path.join(dir, sub))
      ? fs
          .readdirSync(path.join(dir, sub), { recursive: true, withFileTypes: true })
          .filter(entry => entry.isFile())
          .map(entry => path.join(entry.parentPath ?? entry.path, entry.name))
      : [];
  const modules = files('src').filter(file => /\.(?:ts|mts)$/.test(file));
  let slots = [];
  try {
    slots = JSON.parse(fs.readFileSync(path.join(dir, 'slots.json'), 'utf8')).slots || [];
  } catch {}
  // The engine's entries the game imports beyond its kits, as `@egret/engine/ui`.
  const entries = new Set();
  for (const file of modules) {
    for (const found of fs.readFileSync(file, 'utf8').matchAll(/from\s*['"](@egret\/engine(?:\/[\w./-]+)?)['"]/g)) {
      entries.add(found[1]);
    }
  }
  return {
    modules: modules.length,
    lines: modules.reduce((sum, file) => sum + fs.readFileSync(file, 'utf8').split('\n').length, 0),
    bytes: modules.reduce((sum, file) => sum + fs.statSync(file).size, 0),
    assets: files('assets').length,
    slots: slots.length,
    slotsWithArt: slots.filter(slot => slot.url).length,
    tests: files('tests').filter(file => /\.test\.(?:ts|mts|js|mjs)$/.test(file)).length,
    entries: [...entries].sort(),
    design: designSummary(dir),
    designedArt: designedArt(dir).length
  };
}

/** How a made game measures against its original, metric by metric: `{ made, original, ratio }`. */
function gapOf(made, original) {
  if (!original || typeof original !== 'object') return null;
  const measured = {
    bytes: made.bytes,
    modules: made.modules,
    tests: made.tests,
    assets: made.assets,
    entries: made.entries.length
  };
  const gap = {};
  for (const [metric, value] of Object.entries(measured)) {
    const theirs = Number(original[metric]);
    if (Number.isFinite(theirs) && theirs > 0) {
      gap[metric] = { made: value, original: theirs, ratio: Math.round((value / theirs) * 100) / 100 };
    }
  }
  return gap;
}

/** What the reply says the agent worked with: its `模型与思考强度` line, without its label. */
function workedOf(reply) {
  return /^- \*\*模型与思考强度\*\*：(.*)$/m.exec(String(reply || ''))?.[1] || '';
}

/** The results as a table to read, one row a game. */
function reportOf(results) {
  const ratio = (gap, metric) => (gap?.[metric] ? ` (${Math.round(gap[metric].ratio * 100)}%)` : '');
  const rows = results.map(record => {
    const made = record.grown?.at(-1)?.made || record.made;
    if (!record.ok || !made)
      return `| ${record.id} | failed: ${String(record.error || '').slice(0, 60)} | | | | | | | |`;
    const tests = record.ruleTests;
    const art = `${made.designedArt}/${made.slots}/${made.slotsWithArt}`;
    return [
      record.id,
      `${Math.round(made.bytes / 1024)}${ratio(record.gap, 'bytes')}`,
      `${made.modules}${ratio(record.gap, 'modules')}`,
      tests ? `${made.tests} files, ${tests.passed} passed, ${tests.failed} failed` : `${made.tests} files`,
      art,
      `${made.assets}${ratio(record.gap, 'assets')}`,
      made.entries.join(', ') || '-',
      `${Math.round(record.seconds / 60)} min`,
      record.worked || '-'
    ]
      .join(' | ')
      .replace(/^/, '| ')
      .replace(/$/, ' |');
  });
  return [
    '# Studio benchmark',
    '',
    `Agent ${agent}, build ${build}, ${rounds} playtest round(s)${freshSessions ? ', fresh sessions' : ''}, ${new Date().toISOString()}.`,
    '',
    '| Game | Code KB | Modules | Rule tests | Art designed/slots/drawn | Assets | Engine entries | Time | Worked with |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    'A percentage is the made game against its original, where the brief gives it.',
    ''
  ].join('\n');
}

/** Plays the game and keeps its pictures under `<out>/<id>/<name>/`; what the playtest saw, without paths. */
async function play(projectId, meta, id, name) {
  const { previewOrigin } = await call('/api/bootstrap');
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${encodeURIComponent(projectId)}&t=${Date.now()}`,
    outDir: path.join(out, id, name),
    width: meta.width || 960,
    height: meta.height || 540,
    autoplaySeconds
  });
  const played = seen.autoplay;
  const plan = readStudioPlan(path.join(gamesRoot, projectId));
  return seen.skipped
    ? { skipped: seen.skipped }
    : {
        bootError: seen.bootError,
        errors: seen.errors,
        fps: seen.fps,
        changed: seen.changed,
        state: seen.state,
        events: seen.events,
        buttons: seen.buttons || [],
        overlaps: seen.overlaps || [],
        promised: seen.promised || [],
        art: seen.art || null,
        autoplay: played
          ? {
              seconds: played.seconds,
              ended: played.ended,
              final: played.final,
              errors: played.errors.length,
              scenes: played.scenes || [],
              unseen: played.unseen || [],
              lowestFps: played.lowestFps || 0,
              systems: checkSystems(plan?.systems || [], played)
            }
          : null,
        pictures: (seen.shots || []).map(shot => path.relative(out, shot.file).split(path.sep).join('/'))
      };
}

/** The studio runs recorded so far, by their folder's name. */
function recordedRuns() {
  const root = process.env.WING_STUDIO_RECORD;
  return root && fs.existsSync(root) ? fs.readdirSync(root) : [];
}

const results = [];
const save = () => {
  fs.writeFileSync(
    path.join(out, 'results.json'),
    JSON.stringify(
      { agent, build, grow, rounds, freshSessions, autoplaySeconds, at: new Date().toISOString(), results },
      null,
      2
    ) + '\n'
  );
  fs.writeFileSync(path.join(out, 'report.md'), reportOf(results));
};

try {
  for (const item of briefs) {
    events = [];
    started = Date.now();
    const recordedBefore = recordedRuns();
    console.log(`[${item.id}] making the game…`);
    const created = await call('/api/projects/spark-create', {
      brief: item.brief,
      choices: { ...(item.choices || {}), build }
    });
    const record = {
      id: item.id,
      choices: { ...(item.choices || {}), build },
      brief: item.brief,
      ok: created.status === 200,
      seconds: Math.round((Date.now() - started) / 1000),
      timeline: events
    };
    if (!record.ok) {
      Object.assign(record, { error: created.error, attempts: created.attempts });
    } else {
      const project = created.project;
      const dir = path.join(gamesRoot, project.id);
      const bundle = await call(`/api/projects/${encodeURIComponent(project.id)}`);
      Object.assign(record, {
        title: project.title,
        mode: project.mode,
        synthesizedBy: project.synthesizedBy,
        plan: project.plan || null,
        notice: project.notice || '',
        reply: bundle.chat?.at(-1)?.text || '',
        worked: workedOf(bundle.chat?.at(-1)?.text),
        made: inventory(dir),
        playtest: await play(project.id, project, item.id, 'made')
      });
      record.gap = gapOf(record.made, item.original);
      const tests = await runGameTests(dir);
      record.ruleTests = {
        files: tests.files.length,
        passed: tests.passed,
        failed: tests.failed.length,
        ...(tests.error ? { error: tests.error } : {})
      };
      record.grown = [];
      for (let step = 0; step < grow; step++) {
        const before = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
        const next = (before.plan?.milestones || []).findIndex(milestone => !milestone.done);
        if (next < 0) break;
        events = [];
        started = Date.now();
        console.log(`[${item.id}] building milestone ${next + 1}…`);
        const grown = await call(`/api/projects/${encodeURIComponent(project.id)}/iterate`, {
          prompt: `继续搭建第 ${next + 1} 步：${before.plan.milestones[next].title}`,
          milestone: next
        });
        record.grown.push({
          milestone: next + 1,
          title: before.plan.milestones[next].title,
          ok: grown.status === 200,
          seconds: Math.round((Date.now() - started) / 1000),
          ...(grown.status === 200
            ? {
                reply: grown.assistantMessage?.text || '',
                files: (grown.patchedFiles || []).length,
                made: inventory(dir),
                gap: gapOf(inventory(dir), item.original),
                playtest: await play(project.id, before, item.id, `grown-${next + 1}`)
              }
            : { error: grown.error }),
          timeline: events
        });
      }
    }
    // The recorded studio runs of this description, for scripts/studio-replay-fixture.mjs.
    if (process.env.WING_STUDIO_RECORD) record.recorded = recordedRuns().filter(name => !recordedBefore.includes(name));
    results.push(record);
    save();
    console.log(
      `[${item.id}] ${record.ok ? 'made' : 'failed'} in ${record.seconds}s${record.ok ? '' : `: ${record.error}`}`
    );
  }
} finally {
  save();
  await app.close();
}
