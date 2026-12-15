// SPDX-License-Identifier: Apache-2.0
// Egret Wing ships without this repository's tools folder, so it carries what it needs: MotionForge's library beside
// its server, to rig heroes and check them, and the official Spine Core build its games play Spine characters with:
// the pinned release's own ESM file, byte for byte. Its licence is the repository's reviewed
// third-party/spine-core-4.3.13.LICENSE, which Wing reads itself. This writes them; `--check` reports any difference.
// Usage: node tools/motionforge/sync-wing.mjs [--check]
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = path.resolve(here, '../..');
const SERVER = 'Wing/server/motionforge';
const SPINE_VERSION = '4.3.13';
export const SPINE_CORE = 'Wing/public/vendor/spine/spine-core-' + SPINE_VERSION + '.min.mjs';

/** The pinned official Spine Core package, which must be the version Wing's games declare. */
function spineCore() {
  const folder = path.resolve(
    path.dirname(createRequire(path.join(root, 'package.json')).resolve('@esotericsoftware/spine-core')),
    '..'
  );
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  if (manifest.name !== '@esotericsoftware/spine-core' || manifest.version !== SPINE_VERSION)
    throw new Error('Wing plays Spine with spine-core ' + SPINE_VERSION + '; found ' + manifest.version);
  return folder;
}
/** Every file Wing carries, as [path from the repository root, bytes]. */
export function wingFiles() {
  const core = spineCore();
  const files = [[SPINE_CORE, fs.readFileSync(path.join(core, 'dist/esm/spine-core.min.mjs'))]];
  for (const folder of ['lib', 'presets'])
    for (const name of fs.readdirSync(path.join(here, folder)).sort())
      files.push([SERVER + '/' + folder + '/' + name, fs.readFileSync(path.join(here, folder, name))]);
  // Browsers and packaged games receive the evaluator, atlas reader and optional canvas renderer.
  for (const name of ['pose.mjs', 'atlas.mjs', 'skin-gl.mjs']) {
    files.push(['Wing/public/runtime/motionforge/' + name, fs.readFileSync(path.join(here, 'lib', name))]);
  }
  return files;
}
/** Files that differ from their source, and stray files in Wing's copies. */
export function wingDifferences() {
  const expected = new Map(wingFiles());
  const differences = [];
  for (const [file, bytes] of expected) {
    const target = path.join(root, file);
    if (!fs.existsSync(target) || !fs.readFileSync(target).equals(bytes)) differences.push(file);
  }
  for (const folder of [SERVER + '/lib', SERVER + '/presets', path.dirname(SPINE_CORE)]) {
    const directory = path.join(root, folder);
    if (!fs.existsSync(directory)) continue;
    for (const name of fs.readdirSync(directory))
      if (!expected.has(folder + '/' + name)) differences.push(folder + '/' + name);
  }
  return differences;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const differences = wingDifferences();
    if (differences.length) {
      console.error(
        'Wing carries outdated copies; run node tools/motionforge/sync-wing.mjs:\n' + differences.join('\n')
      );
      process.exitCode = 1;
    } else console.log('Wing carries the current MotionForge and Spine Core ' + SPINE_VERSION + '.');
  } else {
    const expected = new Set();
    for (const [file, bytes] of wingFiles()) {
      expected.add(file);
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), bytes);
    }
    for (const folder of [SERVER + '/lib', SERVER + '/presets', path.dirname(SPINE_CORE)]) {
      const directory = path.join(root, folder);
      for (const name of fs.readdirSync(directory))
        if (!expected.has(folder + '/' + name)) fs.rmSync(path.join(directory, name));
    }
    console.log('Wrote ' + expected.size + ' files for Wing.');
  }
}
