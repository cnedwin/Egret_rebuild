// SPDX-License-Identifier: Apache-2.0
/**
 * A manual repair: finishes the mount of a studio game whose folder was copied into Wing's home but whose build failed
 * at its last step, as when a program the agent left running held the old folder on Windows. It writes what Wing's
 * mount writes after the move: the game's `wing.project.json` from its `wing.game.json` and `plan.json`, its slots at
 * the game's own address, its layout, its living bible, its first revision and the brief and summary in its chat.
 *
 * Wing itself now keeps a made game when its working folder is held, and resumes an interrupted build in the
 * workbench; this tool stays for a run that already failed, and is run by hand, once, on a copy of the folder.
 *
 *   node Wing/scripts/templates/adopt-studio.mjs --home <Wing home> --studio <studio id> --project <project id>
 *                                                --briefs <briefs.json> --brief <brief id> [--skeleton <name>]
 *                                                [--writer "本机 OpenAI Codex CLI"]
 *
 * The game is `<home>/games/<project id>`; `<studio id>` is the working folder's id its slots still name
 * (`studio-…`); the brief and the choices it was built with are read from the benchmark's `briefs.json`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function option(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] !== undefined ? process.argv[at + 1] : fallback;
}

const home = option('home');
const studioId = option('studio');
const projectId = option('project');
const briefsFile = option('briefs');
const briefId = option('brief');
const skeleton = option('skeleton', '');
const writer = option('writer', '本机 OpenAI Codex CLI');
if (!home || !studioId || !projectId || !briefsFile || !briefId) {
  console.error(
    'Usage: node adopt-studio.mjs --home <Wing home> --studio <studio id> --project <project id> ' +
      '--briefs <briefs.json> --brief <brief id> [--skeleton <name>] [--writer <name>]'
  );
  process.exit(2);
}

const wingDir = path.resolve(import.meta.dirname, '..', '..');
const load = name => import(pathToFileURL(path.join(wingDir, 'server', name)).href);
const { reconcileSlots } = await load('play-preview.mjs');
const { bundleModularTsProject } = await load('ts-modular.mjs');
const { MemoryEngine } = await load('memory-engine.mjs');
const { builtinEngineVersion } = await load('engine-versions.mjs');
const { readGeneChoice } = await load('gameplay-genes.mjs');
const { readCard, readPlanNotes } = await load('step-cards.mjs');

const gamesRoot = path.join(path.resolve(home), 'games');
const dir = path.join(gamesRoot, projectId);
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const read = name => readJson(path.join(dir, name));
for (const name of ['wing.game.json', 'plan.json', 'slots.json']) {
  if (!fs.existsSync(path.join(dir, name))) throw new Error(`${dir} has no ${name}: is it the copied studio folder?`);
}
if (fs.existsSync(path.join(dir, 'wing.project.json'))) {
  throw new Error(`${dir} already has its wing.project.json: Wing mounted it`);
}
const entry = readJson(path.resolve(briefsFile)).find(item => item.id === briefId);
if (!entry) throw new Error(`${briefsFile} has no brief "${briefId}"`);
const brief = entry.brief;
const picked = entry.choices || {};
const game = read('wing.game.json');
const plan = read('plan.json');
const tables = fs.existsSync(path.join(dir, 'tables.json')) ? read('tables.json') : {};
const tuning = fs.existsSync(path.join(dir, 'tuning.json'))
  ? read('tuning.json')
  : { schemaVersion: 1, parameters: [], presets: [] };

const code = bundleModularTsProject(dir);
const mode = String(code).includes('wingPlay3d') ? '3d' : '2d';
// The slots name the files at the studio's working folder; the game reaches them at its own id.
const from = `/games-live/${studioId}/`;
const declared = (read('slots.json').slots || []).map(slot =>
  typeof slot.url === 'string' && slot.url.startsWith(from)
    ? { ...slot, url: `/games-live/${projectId}/${slot.url.slice(from.length)}` }
    : slot
);
const slots = reconcileSlots(declared, code, mode, tables);
const portrait = picked.orientation === 'portrait';
const now = new Date().toISOString();
const meta = {
  id: projectId,
  title: game.title,
  subtitle: game.subtitle,
  mode,
  aspect: portrait ? '9:16' : '16:9',
  width: portrait ? 450 : 960,
  height: portrait ? 800 : 540,
  genre: 'custom-spark',
  gameGenre: String(game.genre || ''),
  genes: readGeneChoice(game.genes),
  brief,
  controls: game.controls,
  engineVersion: builtinEngineVersion(),
  synthesizedBy: writer,
  playtestRounds: 1,
  plan: {
    kind: plan.kind,
    scale: plan.scale,
    systems: plan.systems,
    ...readPlanNotes(plan),
    milestones: (plan.milestones || []).map(milestone => ({
      title: milestone.title,
      build: milestone.build,
      systems: milestone.systems,
      ...readCard(milestone),
      done: true
    }))
  },
  build: picked.build,
  ...(skeleton ? { skeleton } : {}),
  revision: 1,
  createdAt: now,
  updatedAt: now
};
fs.writeFileSync(path.join(dir, 'wing.project.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
fs.writeFileSync(path.join(dir, 'slots.json'), `${JSON.stringify({ slots }, null, 2)}\n`, 'utf8');
if (!fs.existsSync(path.join(dir, 'layout.json'))) {
  fs.writeFileSync(path.join(dir, 'layout.json'), `${JSON.stringify({ overrides: {}, props: [] }, null, 2)}\n`, 'utf8');
}
const memory = new MemoryEngine(gamesRoot);
memory.saveBible(
  projectId,
  `# 《${meta.title}》作品活体设定集\n\n- **原始灵感**：${brief}\n- **核心操作**：${meta.controls}\n- **生成引擎**：${writer}\n`
);
memory.saveRevisionSnapshot(projectId, { revision: 1, summary: '由初始灵感写成的首玩版本', code, tuning });
memory.appendChatMessage(projectId, { role: 'user', text: brief });
memory.appendChatMessage(projectId, { role: 'assistant', text: game.summary || '首玩版本已生成。' });
console.log(JSON.stringify({ projectId, title: meta.title, mode, slots: slots.length, declared: declared.length }));
