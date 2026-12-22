// SPDX-License-Identifier: Apache-2.0
/**
 * Compares ways ("arms") of making 3D models: the same requests, made several times by each arm, measured and drawn
 * alike on Wing's preview bench, rated by judges who are not told which arm made what, and set side by side.
 *
 *   node Wing/scripts/model-benchmark.mjs measure --out <folder> --models <folder>
 *   node Wing/scripts/model-benchmark.mjs measure --out <folder> --agent codex|claude [--arm <name>] [--runs 3] [--settings <file>]
 *   node Wing/scripts/model-benchmark.mjs sheet   --out <folder> [--seed <text>]
 *   node Wing/scripts/model-benchmark.mjs report  --out <folder> [--ballots <folder>]
 *
 * `measure --models` takes models that are ready, in `<brief>/<arm>/` or `<brief>/<arm>/<run>/`. `measure --agent` has
 * a local agent make them, in the folder of a studio build with the preview bench lent to it: it spends the quota of
 * the account that agent is signed in with, says first how many sessions it starts, and starts none without `--agent`.
 * `--only fox,helmet` takes some of the briefs, and `--briefs` another file than `model-briefs.json`. Both add to
 * `<out>/results.json` and leave out the runs it has, so a benchmark that was stopped goes on where it was.
 *
 * `sheet` writes `<out>/blind/`, which is all a judge is given, and `<out>/key.json`, which tells whose each picture is.
 * `report` joins the ballots in `<out>/ballots/` with the numbers in `<out>/report.md`.
 * `knowledge-base/en/docs/model-benchmark.md` describes the method.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { codexSandboxMode } from '../server/agent-environment.mjs';
import { agentChoice, turnTimeoutMs } from '../server/agent-models.mjs';
import { projectEngineVersion } from '../server/engine-versions.mjs';
import { judgeTurn, prepareStudioWorkspace, STUDIO_AGENTS } from '../server/game-studio.mjs';
import { tryRunLocalAgentCli } from '../server/local-agents.mjs';
import { checkModels, slotBudgets } from '../server/model-check.mjs';
import { writeModelKit } from '../server/model-kit.mjs';
import { openBench } from '../server/model-look-browser.mjs';
import { LOOK_SCRIPT, lendModelLook, lookAtModel } from '../server/model-look.mjs';
import { MultimodalByokHub } from '../server/multimodal-byok.mjs';
import { compileParametricModel } from '../server/parametric-model.mjs';
import { findBrowser } from '../server/playtest.mjs';
import {
  blankBallot,
  completedRun,
  measureCompletedRun,
  readBallot,
  reportText,
  sheetPage,
  shuffled
} from './model-benchmark-judging.mjs';

/** The sides every model is drawn from, in two rows of two. */
const VIEWS = ['front', 'three-quarter', 'right', 'back-left'];
/** How long the page may take over one model: the machine may be busy, and time is not what a picture is judged by. */
const PAGE_MS = 60_000;
/** The files a ready model may be, the first found being it, and the module an agent is asked for. */
const MODELS = ['model.kit.ts', 'model.ts', 'model.mjs', 'model.js', 'model.json', 'model.glb'];
const AGENT_MODEL = 'src/model.ts';

/** What makes a model of a file, as the preview bench looks at modules only. */
const FILE_MODULE = `import { loadGltf3D } from '@egret/3d';
export default async () => {
  const file = await fetch(new URL('../assets/model.glb', import.meta.url));
  return (await loadGltf3D(new Uint8Array(await file.arrayBuffer()))).scene;
};
`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    ...Object.fromEntries(
      ['out', 'models', 'agent', 'arm', 'only', 'briefs', 'settings', 'seed', 'ballots'].map(name => [
        name,
        { type: 'string' }
      ])
    ),
    runs: { type: 'string', default: '3' }
  }
});

function check(condition, message) {
  if (!condition) throw new Error(message);
}
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
const foldersIn = dir =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name);

const modelIn = dir => MODELS.find(name => fs.existsSync(path.join(dir, name)));
/** Where a run's model is: beside its own files, or in the `src/` of a game's folder. */
const sourceOf = dir => (fs.existsSync(path.join(dir, 'src')) ? path.join(dir, 'src') : dir);

/** The runs in a folder of ready models: `<brief>/<arm>/` holds one, or a folder for each. With neither, one failed. */
function readyRuns(root, briefs) {
  // The old result is the only way to tell a timed-out source file from a finished one.
  const manifest = path.join(root, '..', 'results.json');
  const history = path.basename(root) === 'runs' && fs.existsSync(manifest) ? readJson(manifest).runs : [];
  const jobs = briefs
    .filter(({ id }) => fs.existsSync(path.join(root, id)))
    .flatMap(brief =>
      foldersIn(path.join(root, brief.id)).flatMap(arm => {
        const dir = path.join(root, brief.id, arm);
        const runs = foldersIn(dir);
        if (modelIn(sourceOf(dir)) || !runs.length) return [{ brief, arm, run: '1', from: dir }];
        return runs.map(run => ({ brief, arm, run, from: path.join(dir, run) }));
      })
    );
  return jobs.map(job => {
    const prior = history.find(
      row => row.timedOut && row.brief === job.brief.id && row.arm === job.arm && row.run === job.run
    );
    if (!prior) return job;
    const { worked, seconds, looks } = prior;
    return { ...job, timeout: { timedOut: true, worked, seconds, looks } };
  });
}

/** Puts a ready model into the game's folder `dir` and names the module the bench is to look at. */
function takeModel(from, dir) {
  fs.cpSync(from, sourceOf(from) === from ? path.join(dir, 'src') : dir, { recursive: true });
  writeModelKit(dir, { mode: '3d' });
  const name = modelIn(path.join(dir, 'src'));
  check(name, `There is none of ${MODELS.join(', ')}`);
  if (!/\.(?:json|glb)$/.test(name)) return `src/${name}`;
  const bytes = fs.readFileSync(path.join(dir, 'src', name));
  const glb = name.endsWith('.json') ? compileParametricModel(bytes.toString('utf8')).glb : bytes;
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'model.glb'), glb);
  fs.writeFileSync(path.join(dir, 'src', 'model-file.mjs'), FILE_MODULE);
  return 'src/model-file.mjs';
}

/** Runs in the bench's page: the views of a look without the line under them, which tells the triangles. */
async function viewsAlone(jpeg) {
  const image = new Image();
  image.src = `data:image/jpeg;base64,${jpeg}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = image.width;
  canvas.getContext('2d').drawImage(image, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
}

/** Looks at a model once and has Wing's model check go over it in the same page: `{ picture, record }`. */
async function measure(bench, dir, model, { role, budget }) {
  let checked;
  let missing;
  const both = {
    async run(job, work) {
      const seen = await bench.run(job, async (page, look) => {
        const result = await work(page, look);
        if (result.models.length !== 1 || !result.picture) return result;
        const budgets = slotBudgets([{ id: result.models[0].name, kind: 'model3d', role, budget }]);
        checked = await checkModels(page, { budgets });
        const views = await page.evaluate(viewsAlone, result.picture.bytes.toString('base64'));
        return { ...result, picture: Buffer.from(views, 'base64') };
      });
      missing = seen.missing;
      return seen;
    }
  };
  const look = await lookAtModel(dir, { model, name: 'default', views: VIEWS }, { bench: both, pageMs: PAGE_MS });
  // Without a browser no model can be seen, which says nothing of this one.
  check(!missing, `The models cannot be looked at: ${missing}`);
  if (!look.ok || !checked) {
    const error = look.error ?? ['The default export is not one model that can be drawn.', ...look.notes].join(' ');
    return { record: { ok: false, error } };
  }
  const [{ size, triangles, draws, buildMs }] = look.models;
  const [report] = checked.models;
  const findings = Object.groupBy(report?.problems ?? [], ({ code }) => code);
  return {
    picture: look.picture,
    record: {
      ok: true,
      size,
      triangles,
      draws,
      buildMs,
      findings: Object.fromEntries(Object.entries(findings).map(([code, found]) => [code, found.length])),
      ...(report ? {} : { unchecked: checked.error ?? Object.values(checked.reasons ?? {})[0] ?? 'not read' })
    }
  };
}

/** The agent with its model and effort, as far as they were chosen or it told them. */
const workedWith = (cli, { model, effort }) => [cli.id, model, effort].filter(Boolean).join(' ');

/** The task of one session. How to model is not said here: the studio's own texts say it, and they are what is tried. */
function modelTask({ prompt, role, budget }, agent) {
  const { model: triangles } = slotBudgets([{ id: 'model', kind: 'model3d', role, budget }]);
  return `Make one 3D model for a game built with Egret Engine. Only the model is asked for: no game, no plan, no design file.

The creator's words:

${prompt}

- Write \`${AGENT_MODEL}\`. Its default export is the finished model: what the kit's \`defineModel\` returns, an \`Object3D\`, or a function that returns one. It stands on y = 0 and faces +z. Its budget is ${triangles} triangles.
- Read \`.wing/studio/art.md\`, which tells how Wing's games make their models, and \`src/kit/model3d.ts\`. The engine's documents are in \`.wing/studio/engine/\`.
- Import the kit from \`./kit/model3d.ts\` and the engine from \`@egret/3d\`. Other modules go beside the model in \`src/\`, pictures in \`assets/\`.
- Look at the model as you work and mend what you see: ${
    agent === 'claude'
      ? `the tool look_at_model with { "model": "${AGENT_MODEL}" }`
      : `\`node ${LOOK_SCRIPT} ${AGENT_MODEL}\`, whose \`--help\` tells the rest`
  }.
- Reply with one line when the model is finished.
`;
}

/** Has the agent make one model in `dir`: `{ worked, seconds, looks, timedOut }`. Throws when it could not work, which is no result. */
async function makeModel(dir, brief, { cli, choice, sandbox }) {
  prepareStudioWorkspace({ dir, mode: '3d', brief: brief.prompt, agent: cli.id });
  // The studio's task files ask for a whole game.
  for (const name of ['AGENTS.md', 'CLAUDE.md']) fs.rmSync(path.join(dir, name));
  let looks = 0;
  const lent = await lendModelLook(dir, {
    look(...asked) {
      looks++;
      return lookAtModel(...asked);
    }
  });
  const started = Date.now();
  let answer;
  try {
    answer = await tryRunLocalAgentCli(cli.binaryPath, cli.id, modelTask(brief, cli.id), dir, {
      ...choice,
      write: true,
      look: true,
      sandbox,
      timeoutMs: turnTimeoutMs('build', choice.effort)
    });
  } finally {
    await lent.close();
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  answer = judgeTurn(answer, { changed: fs.existsSync(path.join(dir, AGENT_MODEL)), mode: sandbox });
  // A turn that ran out of time or wrote no model is the agent's result. One it could not work in, signed out or out
  // of quota, is nobody's.
  check(answer.ok || answer.timedOut || (answer.unchanged && !answer.environment), `${cli.name}: ${answer.error}`);
  return { worked: workedWith(cli, answer.ran ?? choice), seconds, looks, timedOut: Boolean(answer.timedOut) };
}

/** The sessions to start, round after round so that a benchmark that is stopped has tried every brief as often. */
function agentRuns(briefs) {
  const count = Number(values.runs);
  check(Number.isInteger(count) && count > 0, '--runs is a whole number from 1');
  const what = `${briefs.length * count} agent session(s): ${briefs.length} brief(s), ${count} run(s) each`;
  check(
    STUDIO_AGENTS.includes(values.agent),
    `This starts ${what}. They spend the quota of the account the agent is signed in with, so name it: --agent ${STUDIO_AGENTS.join(' or --agent ')}. Models that are ready are measured with --models <folder>.`
  );
  const arm = values.arm ?? values.agent;
  check(
    folderName(arm) && /^[\w.-]+$/.test(arm),
    '--arm needs a folder name made of letters, digits, ".", "_" and "-"'
  );
  const raw = values.settings ? readJson(values.settings) : {};
  const [cli] = new MultimodalByokHub().resolveLocalClis({ ...raw, preferredCli: values.agent });
  check(cli, `${values.agent} is not installed on this machine`);
  const choice = agentChoice(raw, cli.id, 'build');
  const agent = { cli, choice, sandbox: codexSandboxMode(raw) };
  return Array.from({ length: count }, (_, i) =>
    briefs.map(brief => ({ brief, arm, run: String(i + 1), agent }))
  ).flat();
}

const out = path.resolve(values.out ?? '');
const resultsFile = path.join(out, 'results.json');
const keyFile = path.join(out, 'key.json');
function folderName(name) {
  return typeof name === 'string' && name.length > 0 && !/[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(name);
}
function checkBriefs(briefs) {
  const seen = new Set();
  for (const { id } of briefs) {
    check(
      folderName(id) && !Object.hasOwn(Object.prototype, id) && !seen.has(id.toLowerCase()),
      'Each brief folder needs a unique, single name'
    );
    seen.add(id.toLowerCase());
  }
}
function runFolder({ brief, arm, run }) {
  check([brief, arm, run].every(folderName), 'Each part of a run folder needs a single name');
  return path.join(out, 'runs', brief, arm, run);
}
function checkRunFolders(rows) {
  // A second batch can come from another filesystem. Do not let it replace an earlier blind picture.
  const seen = new Set();
  for (const row of rows) {
    const key = runFolder(row).normalize('NFC').toUpperCase();
    check(!seen.has(key), 'Two models would use the same run folder. Give each one a distinct name.');
    seen.add(key);
  }
}
const title = ({ brief, arm, run }) => `${brief}, ${arm}, run ${run}`;

async function measureRuns() {
  check(!fs.existsSync(keyFile), 'This set already has a key.json. Measure further runs in a new output folder.');
  check(!(values.models && values.agent), 'Use --models or --agent, not both');
  const all = readJson(values.briefs ?? path.join(import.meta.dirname, 'model-briefs.json'));
  checkBriefs(all);
  const only = values.only?.split(',') ?? all.map(({ id }) => id);
  for (const id of [...only, ...(values.models && !values.only ? foldersIn(values.models) : [])])
    check(
      all.some(brief => brief.id === id),
      `There is no brief "${id}"`
    );
  const briefs = all.filter(({ id }) => only.includes(id));
  const results = fs.existsSync(resultsFile) ? readJson(resultsFile) : { version: 1, briefs: {}, runs: [] };
  for (const brief of briefs)
    check(
      !results.briefs[brief.id] || isDeepStrictEqual(results.briefs[brief.id], brief),
      `The brief "${brief.id}" is not the one this folder began with`
    );
  const jobs = values.models ? readyRuns(path.resolve(values.models), briefs) : agentRuns(briefs);
  const left = jobs.filter(
    ({ brief, arm, run }) => !results.runs.some(had => had.brief === brief.id && had.arm === arm && had.run === run)
  );
  checkRunFolders([...results.runs, ...left.map(({ brief, arm, run }) => ({ brief: brief.id, arm, run }))]);
  check(findBrowser(), 'No Edge, Chrome or Chromium is installed to look at the models with');
  console.log(
    `${jobs.length - left.length} run(s) are in ${path.basename(out)} already. ${
      values.agent && left.length
        ? `Starting ${left.length} session(s) of ${workedWith(left[0].agent.cli, left[0].agent.choice)}, one after another, each up to ${turnTimeoutMs('build', left[0].agent.choice.effort) / 60_000} minutes. They spend the quota of its account.`
        : `Measuring ${left.length} model(s).`
    }`
  );
  const bench = openBench();
  try {
    for (const { brief, arm, run, from, agent, timeout } of left) {
      const who = { brief: brief.id, arm, run };
      // Away from the results: an agent reads the folders round its own, and other runs lie there.
      const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'wing-model-'));
      try {
        let module = AGENT_MODEL;
        let made = {};
        let failed;
        if (timeout) made = timeout;
        else if (agent) made = await makeModel(dir, brief, agent);
        else
          try {
            module = takeModel(from, dir);
          } catch (error) {
            failed = { ok: false, error: error.message };
          }
        fs.mkdirSync(runFolder(who), { recursive: true });
        // Kept before it is measured: a session was spent on it.
        if (agent)
          for (const name of ['src', 'assets'].filter(name => fs.existsSync(path.join(dir, name))))
            fs.cpSync(path.join(dir, name), path.join(runFolder(who), name), { recursive: true });
        const { picture, record } = failed
          ? { record: failed }
          : await measureCompletedRun(made, () => measure(bench, dir, module, brief));
        if (picture) fs.writeFileSync(path.join(runFolder(who), 'views.jpg'), picture);
        results.briefs[brief.id] = brief;
        results.runs.push({ ...who, engine: projectEngineVersion(dir), ...made, ...record });
        writeJson(resultsFile, results);
        console.log(`${title(who)}: ${record.ok ? `${record.triangles} triangles` : `no model. ${record.error}`}`);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }
  } finally {
    await bench.close();
  }
}

function writeSheets() {
  check(
    !fs.existsSync(keyFile),
    'There is a key.json. Keep the key and blind folder with their results. Use a new output folder for new sheets.'
  );
  const { briefs, runs } = readJson(resultsFile);
  checkBriefs(Object.values(briefs));
  checkRunFolders(runs);
  const key = { version: 1, seed: values.seed ?? randomUUID(), sheets: {} };
  const who = ({ brief, arm, run }) => ({ brief, arm, run });
  // This directory may still contain a previous reviewer's work even if its key was moved.
  const blind = path.join(out, 'blind');
  if (fs.existsSync(blind))
    check(
      fs.lstatSync(blind).isDirectory() && !fs.readdirSync(blind).length,
      'The blind folder is not empty. Preserve it with its key before making new sheets.'
    );
  for (const { id, prompt } of Object.values(briefs)) {
    const own = runs.filter(({ brief }) => brief === id).map(completedRun);
    const shown = shuffled(
      own.filter(({ ok }) => ok),
      key.seed
    ).map(who);
    if (!shown.length) continue;
    const pictures = shown.map(run => fs.readFileSync(path.join(runFolder(run), 'views.jpg')));
    const ballot = randomUUID();
    const blank = blankBallot(ballot, prompt, pictures.length);
    const folder = path.join(out, 'blind', id);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'sheet.html'), sheetPage(blank, pictures));
    // For a judge that is a model: the same pictures as files, and the ballot to fill in.
    writeJson(path.join(folder, 'ballot.json'), blank);
    pictures.forEach((picture, i) => fs.writeFileSync(path.join(folder, `${i + 1}.jpg`), picture));
    key.sheets[id] = { ballot, shown, failed: own.filter(({ ok }) => !ok).map(who) };
  }
  writeJson(keyFile, key);
  console.log('Give judges blind/ alone. key.json tells which arm made which picture: keep it apart.');
}

function writeReport() {
  const { runs } = readJson(resultsFile);
  const folder = path.resolve(values.ballots ?? path.join(out, 'ballots'));
  const files = fs.existsSync(folder) ? fs.readdirSync(folder).filter(name => name.endsWith('.json')) : [];
  const ratings = files.flatMap(name => {
    try {
      return readBallot(readJson(path.join(folder, name)), readJson(keyFile));
    } catch (error) {
      throw new Error(`${name}: ${error.message}`);
    }
  });
  fs.writeFileSync(path.join(out, 'report.md'), reportText(runs, ratings));
  console.log(`report.md: ${runs.length} run(s), ${files.length} ballot(s).`);
}

const commands = { measure: measureRuns, sheet: writeSheets, report: writeReport };
try {
  check(positionals.length === 1 && Object.hasOwn(commands, positionals[0]), 'Use measure, sheet or report');
  check(values.out, 'Name the folder of the benchmark: --out <folder>');
  fs.mkdirSync(out, { recursive: true });
  // The engine of this checkout, and not one the Wing of this machine was told to use.
  process.env.EGRET_WING_HOME = path.join(out, 'home');
  await commands[positionals[0]]();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
