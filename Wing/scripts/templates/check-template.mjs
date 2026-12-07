// SPDX-License-Identifier: Apache-2.0
/**
 * Checks one game against Wing's template standard, as `tests/templates.test.mjs` does, apart from its guide and its
 * English design: before it is imported (`--dir` a staged folder) or after (`<id>` under `Wing/games/`), and before it
 * is listed in `FEATURED_TEMPLATE_IDS`. It prints what it found as JSON, with `problems`, and exits with 1 when there
 * is one.
 *
 *   node Wing/scripts/templates/check-template.mjs <id>
 *   node Wing/scripts/templates/check-template.mjs --dir <staged game folder>
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkProjectEngineUse } from '../../server/engine-check.mjs';
import { runGameTests } from '../../server/game-tests.mjs';
import { reconcileSlots } from '../../server/play-preview.mjs';
import { gameIcon, readRelease } from '../../server/release-kit.mjs';
import { templateCover } from '../../server/workspace-manager.mjs';

const wingDir = path.resolve(import.meta.dirname, '..', '..');
const args = process.argv.slice(2);
const at = args.indexOf('--dir');
const dir = at >= 0 ? path.resolve(args[at + 1] || '') : args[0] ? path.join(wingDir, 'games', args[0]) : '';
if (!dir || !fs.existsSync(path.join(dir, 'wing.project.json'))) {
  console.error('Usage: node check-template.mjs <id> | --dir <staged game folder>');
  process.exit(2);
}
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const skeletons = fs.readdirSync(path.join(wingDir, 'server', 'skeletons'));
const meta = readJson(path.join(dir, 'wing.project.json'));
const problems = [];
const out = { id: meta.id, exampleOf: meta.exampleOf ?? null, wow: Boolean(meta.wow?.zh && meta.wow?.en) };
// A staged game is given its kind and wow moment by the import's config.
if (at < 0 && !skeletons.includes(meta.exampleOf)) problems.push(`exampleOf is no skeleton: ${meta.exampleOf}`);
if (at < 0 && !out.wow) problems.push('no wow moment in both languages');

out.missingFiles = ['design.md', 'plan.json', 'tables.json'].filter(file => !fs.existsSync(path.join(dir, file)));
for (const file of out.missingFiles) problems.push(`no ${file}`);
out.release = readRelease(dir).given;
for (const [field, given] of Object.entries(out.release)) if (!given) problems.push(`release.json has no ${field}`);
out.icon = gameIcon(dir).drawn;
if (!out.icon) problems.push('no drawn icon');
out.cover = Boolean(templateCover(dir));
if (!out.cover) problems.push('no picture of its play in .wing/shots/');

const tables = fs.existsSync(path.join(dir, 'tables.json')) ? readJson(path.join(dir, 'tables.json')) : {};
const strings = Array.isArray(tables.strings) ? tables.strings : tables.strings?.rows || [];
out.strings = { rows: strings.length, bilingual: strings.every(row => row.zh && row.en) };
if (strings.length < 20 || !out.strings.bilingual) problems.push('fewer than 20 strings, or strings in one language');

/** The text files of the game, as paths from its folder; what the agent installed is not the game's. */
const textFiles = [];
const walk = sub => {
  for (const entry of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const name = path.join(sub, entry.name);
    if (entry.isDirectory()) walk(name);
    else if (/\.(?:ts|mjs|json|md)$/.test(entry.name)) textFiles.push(name);
  }
};
walk('.');
const code = textFiles
  .filter(file => /^\.?[\\/]?src[\\/].*\.ts$/.test(file) || file.endsWith('game.mjs'))
  .map(file => fs.readFileSync(path.join(dir, file), 'utf8'))
  .join('\n');
const slots = fs.existsSync(path.join(dir, 'slots.json')) ? readJson(path.join(dir, 'slots.json')).slots || [] : [];
const kept = new Set(reconcileSlots(slots, code, meta.mode, tables).map(slot => slot.id));
out.unusedSlots = slots.filter(slot => !kept.has(slot.id)).map(slot => slot.id);
if (out.unusedSlots.length) problems.push(`slots its code does not use: ${out.unusedSlots.join(', ')}`);
const declared = fs.existsSync(path.join(dir, 'wing.game.json'))
  ? (readJson(path.join(dir, 'wing.game.json')).slots ?? [])
  : [];
out.drawnWithoutSlot = declared
  .filter(
    slot => ['sprite2d', 'spine2d'].includes(slot.kind) && fs.existsSync(path.join(dir, 'assets', `${slot.id}.png`))
  )
  .filter(slot => !slots.some(own => own.id === slot.id))
  .map(slot => slot.id);
if (out.drawnWithoutSlot.length) problems.push(`pictures drawn without a slot: ${out.drawnWithoutSlot.join(', ')}`);
out.personalPaths = textFiles.filter(file =>
  /[A-Z]:[\\/]{1,2}Users[\\/]{1,2}|\/home\/\w+\//.test(fs.readFileSync(path.join(dir, file), 'utf8'))
);
if (out.personalPaths.length) problems.push(`paths of the machine it was made on: ${out.personalPaths.join(', ')}`);

const tests = await runGameTests(dir);
out.tests = {
  files: tests.files.length,
  passed: tests.passed,
  failed: tests.failed,
  balance: tests.balance?.length || 0
};
if (tests.files.length < 3) problems.push(`${tests.files.length} test files, fewer than 3`);
if (tests.failed.length) problems.push(`${tests.failed.length} rule tests fail`);
if (!out.tests.balance) problems.push('no balance test');

// The engine's own types accept it. Checked on a copy: the check writes the engine's declarations into its folder.
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-template-check-'));
try {
  fs.cpSync(dir, path.join(copy, meta.id || 'game'), { recursive: true });
  const engine = await checkProjectEngineUse(path.join(copy, meta.id || 'game'));
  out.engine = { checked: engine.checked, problems: engine.problems.slice(0, 10) };
  if (!engine.checked) problems.push('not checked against the engine');
  if (engine.problems.length) problems.push(`${engine.problems.length} wrong uses of the engine`);
} finally {
  fs.rmSync(copy, { recursive: true, force: true });
}
out.problems = problems;
console.log(JSON.stringify(out, null, 1));
process.exitCode = problems.length ? 1 : 0;
