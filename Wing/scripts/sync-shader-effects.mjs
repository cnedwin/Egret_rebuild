// SPDX-License-Identifier: Apache-2.0
// Copies the effects of the engine's repository (`examples/shader-effects/`) into what Wing ships
// (`Wing/public/shader-effects/`): the list, the shaders and their thumbnails; and the page and the measures of
// `tools/shader-2d/`, which `wing_preview_shader` draws with. `--check` only says whether they are equal.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const wing = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2),
  from = path.resolve(args.find(one => !one.startsWith('--')) ?? path.join(wing, '..', 'examples', 'shader-effects')),
  to = path.join(wing, 'public', 'shader-effects');
const own = [
  ['tools/shader-2d/preview-page.mjs', 'server/shader-preview-page.mjs'],
  ['tools/shader-2d/measure.mjs', 'server/shader-preview-measure.mjs']
].map(([a, b]) => [path.join(from, '..', '..', a), path.join(wing, b)]);
const staleTools = own.filter(([a, b]) => !fs.existsSync(b) || !fs.readFileSync(a).equals(fs.readFileSync(b)));
const list = JSON.parse(fs.readFileSync(path.join(from, 'effects.json'), 'utf8'));
const files = ['effects.json', ...list.effects.flatMap(one => [one.file, one.thumbnail])];
for (const file of files)
  if (!/^(?:effects\.json|effects\/[\w-]+\.mjs|thumbs\/[\w-]+\.webp)$/.test(file))
    throw Error('Unexpected file: ' + file);
const same = file => {
  const own = path.join(to, file);
  return fs.existsSync(own) && fs.readFileSync(own).equals(fs.readFileSync(path.join(from, file)));
};
const stale = files.filter(file => !same(file));
const known = fs.existsSync(to)
  ? fs
      .readdirSync(to, { recursive: true, withFileTypes: true })
      .filter(one => one.isFile())
      .map(one => path.relative(to, path.join(one.parentPath, one.name)).split(path.sep).join('/'))
  : [];
const extra = known.filter(file => !files.includes(file));
if (args.includes('--check')) {
  if (stale.length + extra.length + staleTools.length > 0) {
    console.error(
      'Run node scripts/sync-shader-effects.mjs: ' +
        [...stale, ...extra, ...staleTools.map(([file]) => file)].join(', ')
    );
    process.exitCode = 1;
  } else console.log(`Shader effects are those of the engine's repository (${list.effects.length}).`);
} else {
  for (const file of stale) {
    fs.mkdirSync(path.dirname(path.join(to, file)), { recursive: true });
    fs.copyFileSync(path.join(from, file), path.join(to, file));
  }
  for (const [a, b] of staleTools) fs.copyFileSync(a, b);
  for (const file of extra) fs.rmSync(path.join(to, file));
  console.log(`${list.effects.length} effects, ${stale.length} files copied, ${extra.length} removed.`);
}
