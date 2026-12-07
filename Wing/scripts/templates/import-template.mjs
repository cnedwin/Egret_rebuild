// SPDX-License-Identifier: Apache-2.0
/**
 * Imports a staged game that Wing's studio made into the repository as an official template, `Wing/games/<id>/`:
 * its modules, tests, tables, slots, art and the pictures of its play it keeps for its card; its Chinese design as
 * `design.zh-CN.md` beside an English `design.md`; its reading guide in both languages; its `wing.project.json` with
 * the template's id, the skeleton it is the example of (`exampleOf`) and its wow moment (`wow`); and every file
 * declared in a contributions file, with its two reading documents as pairs. Text is written through the repository's
 * canonical writer (`tools/write-repository-text.mjs`): UTF-8 without a byte order mark, LF line ends and one final
 * newline. A template imported again replaces its earlier files and declarations.
 *
 *   node Wing/scripts/templates/import-template.mjs --config <config.json> [--repo <root>]
 *                                                   [--contributions contributions/egret-wing.json] [--dry-run]
 *
 * `--dry-run` reads and checks everything and says what would be written, and writes nothing. The config is described
 * in `README.md` beside this script, with `example-config.json`; its `source` and `guides` are read from the config's
 * folder.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The files of a staged game a template keeps, at its top and in its folders. */
const TOP = [
  'game.mjs',
  'tsconfig.json',
  'tuning.json',
  'tables.json',
  'slots.json',
  'wing.game.json',
  'plan.json',
  'design.md',
  'release.json',
  'layout.json'
];
const DIRS = ['src', 'tests', 'assets', 'tools', 'checks', 'scripts'];
const TEXT = /\.(?:ts|mts|mjs|js|json|md|txt|svg|csv)$/i;
/** The pictures of its play a template keeps by default, from its last playtest. */
const SHOTS = ['1-opening.png', '2-playing.png', '7-language.png', '9-phone.png'];
/** Text that names the machine the game was made on, as written or escaped in a string: a template keeps none. */
const PERSONAL_PATH = /[A-Z]:[\\/]{1,2}Users[\\/]{1,2}|\/home\/\w+\/|\/Users\/\w+\//;
const ID = /^[a-z0-9][a-z0-9-]{1,62}$/;

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

/** Text as the repository keeps it: no byte order mark, LF line ends, one final newline. */
export function cleanText(text) {
  return String(text)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n*$/, '\n');
}

/** The config's fields, checked, with its folders read from the config's own folder. */
export function readConfig(configFile) {
  const config = readJson(configFile);
  const base = path.dirname(path.resolve(configFile));
  const problems = [];
  if (!ID.test(String(config.id || ''))) problems.push(`id must be a lowercase slug, not "${config.id ?? ''}"`);
  for (const field of ['name', 'exampleOf', 'role']) {
    if (typeof config[field] !== 'string' || !config[field].trim()) problems.push(`${field} is missing`);
  }
  if (!config.wow?.zh || !config.wow?.en) problems.push('wow needs both zh and en');
  if (!config.source) problems.push('source is missing');
  if (config.date !== undefined && Number.isNaN(Date.parse(config.date)))
    problems.push(`date is not a date: ${config.date}`);
  if (problems.length) throw new Error(`${configFile}: ${problems.join('; ')}`);
  return {
    ...config,
    source: path.resolve(base, config.source),
    guides: path.resolve(base, config.guides || path.join('guides', config.id)),
    shots: Array.isArray(config.shots) ? config.shots : SHOTS,
    omit: Array.isArray(config.omit) ? config.omit : [],
    date: config.date || `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`
  };
}

/** Every file of `dir` under `sub`, as paths with forward slashes. */
function filesUnder(dir, sub) {
  const found = [];
  const walk = rel => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const name = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(name);
      else if (entry.isFile()) found.push(name);
    }
  };
  walk(sub);
  return found;
}

/**
 * What an import writes, read and checked, without writing: `files` (each `{ name, text }` or `{ name, from }`), the
 * contributions document after it, and `warnings`. Throws with every problem that stops the import.
 */
export function planImport(config, { repo, contributions = 'contributions/egret-wing.json' }) {
  const rel = `Wing/games/${config.id}`;
  const problems = [];
  const warnings = [];
  if (!fs.existsSync(path.join(config.source, 'wing.project.json'))) {
    throw new Error(`${config.source} holds no wing.project.json: stage the game's folder first`);
  }
  const contributionsFile = path.join(repo, contributions);
  if (!fs.existsSync(contributionsFile)) throw new Error(`${contributionsFile} is not there`);
  if (!fs.existsSync(path.join(repo, 'tools', 'write-repository-text.mjs'))) {
    throw new Error(`${repo} has no tools/write-repository-text.mjs: --repo must name the repository's root`);
  }
  if (!fs.existsSync(path.join(repo, 'Wing', 'server', 'skeletons', config.exampleOf))) {
    warnings.push(`exampleOf "${config.exampleOf}" is not one of Wing's skeletons (Wing/server/skeletons/)`);
  }

  const sourceMeta = readJson(path.join(config.source, 'wing.project.json'));
  const oldId = sourceMeta.id;
  const names = [];
  for (const top of TOP) if (fs.existsSync(path.join(config.source, top))) names.push(top);
  for (const dir of DIRS)
    if (fs.existsSync(path.join(config.source, dir))) names.push(...filesUnder(config.source, dir));
  for (const shot of config.shots) {
    if (fs.existsSync(path.join(config.source, '.wing', 'shots', shot))) names.push(`.wing/shots/${shot}`);
    else warnings.push(`the picture .wing/shots/${shot} is not in the staged game`);
  }
  if (!names.some(name => name.startsWith('.wing/shots/'))) problems.push('no picture of its play for its card');

  const files = [];
  const roles = new Map();
  for (const name of names) {
    const from = path.join(config.source, name);
    if (!TEXT.test(name)) {
      files.push({ name, from, bytes: fs.statSync(from).size });
      continue;
    }
    let text = fs.readFileSync(from, 'utf8');
    // The game's own address for its files follows its new id.
    if (oldId && oldId !== config.id) text = text.split(`/games-live/${oldId}/`).join(`/games-live/${config.id}/`);
    if (PERSONAL_PATH.test(text)) problems.push(`${name} names a path of the machine it was made on`);
    // The design the studio wrote in Chinese is the Chinese edition; its English translation is the design.md.
    files.push({ name: name === 'design.md' ? 'design.zh-CN.md' : name, text: cleanText(text) });
  }
  if (!names.includes('design.md')) problems.push('the staged game has no design.md');

  // Its reading guide in both languages and the English edition of its design, kept beside the staging.
  const staged = {
    'design.md': { role: config.designRole, field: 'designRole', required: true },
    'GUIDE.md': { role: config.guideRole, field: 'guideRole', required: true },
    'GUIDE.zh-CN.md': { role: config.guideRole, field: 'guideRole', required: true }
  };
  for (const [name, { role, field, required }] of Object.entries(staged)) {
    const from = path.join(config.guides, name);
    if (!fs.existsSync(from)) {
      if (required) problems.push(`${name} is not in ${config.guides}`);
      continue;
    }
    if (!role) problems.push(`${field} is missing: say who wrote ${name} and from what`);
    const text = cleanText(fs.readFileSync(from, 'utf8'));
    if (PERSONAL_PATH.test(text)) problems.push(`${name} names a path of the machine it was made on`);
    files.push({ name, text });
    roles.set(name, role);
  }

  // The project's own description: its id, what kind of game it is the example of, and its wow moment.
  const { forkedFrom, isTemplate, createdAt, updatedAt, ...kept } = sourceMeta;
  const meta = { ...kept, id: config.id, exampleOf: config.exampleOf, wow: config.wow, createdAt: config.date };
  meta.updatedAt = config.date;
  // Build history that would mislead a reader of the template, as the skeleton a game happened to start from.
  for (const key of config.omit) delete meta[key];
  const metaText = cleanText(JSON.stringify(meta, null, 2));
  if (PERSONAL_PATH.test(metaText)) problems.push('wing.project.json names a path of the machine it was made on');
  files.push({ name: 'wing.project.json', text: metaText });
  if (problems.length) throw new Error(`${config.id} cannot be imported:\n- ${problems.join('\n- ')}`);

  // Every file is declared, with the role of the template; a file written twice is written once, the last time.
  const byName = new Map(files.map(file => [file.name, file]));
  const doc = readJson(contributionsFile);
  const before = doc.files.filter(entry => entry.path.startsWith(`${rel}/`)).length;
  doc.files = doc.files.filter(entry => !entry.path.startsWith(`${rel}/`));
  for (const name of [...byName.keys()].sort()) {
    const added = `${rel}/${name}`;
    const at = doc.files.findIndex(entry => entry.path > added);
    doc.files.splice(at < 0 ? doc.files.length : at, 0, { path: added, originRole: roles.get(name) ?? config.role });
  }
  // Its reading documents as pairs of an English and a Chinese edition.
  doc.documents = (doc.documents || []).filter(pair => !pair.en.startsWith(`${rel}/`));
  for (const name of ['GUIDE', 'design']) {
    if (byName.has(`${name}.md`) && byName.has(`${name}.zh-CN.md`)) {
      doc.documents.push({ en: `${rel}/${name}.md`, zh: `${rel}/${name}.zh-CN.md` });
    }
  }
  return {
    rel,
    dest: path.join(repo, ...rel.split('/')),
    files: [...byName.values()],
    replaced: fs.existsSync(path.join(repo, ...rel.split('/'))),
    contributions,
    declared: { before, after: byName.size },
    documents: doc.documents.filter(pair => pair.en.startsWith(`${rel}/`)),
    contributionsText: `${JSON.stringify(doc, null, 2)}\n`,
    warnings
  };
}

/** Writes what `planImport` planned: the template's folder anew, then its declarations. */
export function applyImport(plan, { repo }) {
  const writer = path.join(repo, 'tools', 'write-repository-text.mjs');
  const write = (relPath, text) =>
    execFileSync(process.execPath, [writer, '--path', relPath], {
      cwd: repo,
      input: text,
      stdio: ['pipe', 'pipe', 'pipe']
    });
  fs.rmSync(plan.dest, { recursive: true, force: true });
  for (const file of plan.files) {
    const to = path.join(plan.dest, ...file.name.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (file.text !== undefined) write(`${plan.rel}/${file.name}`, file.text);
    else fs.copyFileSync(file.from, to);
  }
  write(plan.contributions, plan.contributionsText);
}

function option(args, name) {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const args = process.argv.slice(2);
  const configFile = option(args, 'config');
  if (!configFile) {
    console.error(
      'Usage: node import-template.mjs --config <config.json> [--repo <root>] [--contributions <file>] [--dry-run]'
    );
    process.exit(2);
  }
  const repo = path.resolve(option(args, 'repo') ?? path.join(import.meta.dirname, '..', '..', '..'));
  const dryRun = args.includes('--dry-run');
  try {
    const config = readConfig(configFile);
    const plan = planImport(config, { repo, contributions: option(args, 'contributions') });
    const text = plan.files.filter(file => file.text !== undefined);
    const binary = plan.files.filter(file => file.text === undefined);
    const bytes = binary.reduce((sum, file) => sum + file.bytes, 0);
    for (const warning of plan.warnings) console.log(`warning: ${warning}`);
    console.log(
      `${dryRun ? 'would import' : 'importing'} ${plan.files.length} files into ${plan.rel}` +
        `${plan.replaced ? ' (replacing the template there)' : ''}: ${text.length} text, ${binary.length} other ` +
        `(${Math.round(bytes / 1024)} KB)`
    );
    console.log(
      `${dryRun ? 'would declare' : 'declaring'} them in ${plan.contributions} ` +
        `(${plan.declared.before} declared before, ${plan.declared.after} after), with ` +
        `${plan.documents.length} document pairs: ${plan.documents.map(pair => pair.en).join(', ') || 'none'}`
    );
    if (dryRun) {
      for (const file of plan.files)
        console.log(`  ${file.text !== undefined ? 'text' : 'copy'} ${plan.rel}/${file.name}`);
    } else {
      applyImport(plan, { repo });
      console.log(`imported ${plan.files.length} files into ${plan.rel}`);
    }
  } catch (error) {
    console.error(String(error?.message || error));
    process.exit(1);
  }
}
