// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_ENGINE_DIR } from './engine-versions.mjs';

const sources = {
  LICENSE: 'LICENSE',
  NOTICE: 'NOTICE',
  'robust-predicates.LICENSE': 'third-party/robust-predicates-3.0.3.LICENSE'
};

/**
 * The notices an export of a game carries, each under `vendor/egret/`. The engine Wing ships uses Egret's original
 * notices in a source checkout, and in standalone app distributions the same bytes from the built frontend beside its
 * engine bundles. A release Wing downloaded (`engineDir`, with its `engine.json`) carries its own: the engine's
 * licence and notice and the licence of each third-party package packed into it.
 */
function findWingRoot() {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const pkg = path.join(dir, 'package.json');
    if (fs.existsSync(pkg)) {
      try {
        if (JSON.parse(fs.readFileSync(pkg, 'utf8'))?.name === '@egret/wing') return dir;
      } catch {}
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

export function engineNotices(engineDir = BUILTIN_ENGINE_DIR) {
  if (
    path.resolve(engineDir) !== path.resolve(BUILTIN_ENGINE_DIR) &&
    fs.existsSync(path.join(engineDir, 'engine.json'))
  ) {
    const names = fs
      .readdirSync(engineDir)
      .filter(name => name === 'LICENSE' || name === 'NOTICE' || name.endsWith('.LICENSE'))
      .sort();
    return Object.fromEntries(names.map(name => ['vendor/egret/' + name, fs.readFileSync(path.join(engineDir, name))]));
  }
  const wingRoot = findWingRoot();
  const repoRoot = path.resolve(wingRoot, '..');
  const inCheckout = fs.existsSync(path.join(repoRoot, 'third-party', 'robust-predicates-3.0.3.LICENSE'));
  return Object.fromEntries(
    Object.entries(sources).map(([name, source]) => {
      const candidates = inCheckout
        ? [path.join(repoRoot, source)]
        : [
            path.join(wingRoot, 'dist', 'vendor', 'egret', name),
            path.join(wingRoot, 'vendor', 'egret2d', name),
            path.join(wingRoot, 'public', 'vendor', 'egret', name)
          ];
      const hit = candidates.find(p => fs.existsSync(p)) || candidates[0];
      return ['vendor/egret/' + name, fs.readFileSync(hit)];
    })
  );
}
