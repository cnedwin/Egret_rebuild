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
  const original = new URL('../../', import.meta.url);
  const packaged = new URL('../dist/vendor/egret/', import.meta.url);
  const inCheckout = fs.existsSync(new URL('third-party/robust-predicates-3.0.3.LICENSE', original));
  return Object.fromEntries(
    Object.entries(sources).map(([name, source]) => {
      const url = inCheckout ? new URL(source, original) : new URL(name, packaged);
      return ['vendor/egret/' + name, fs.readFileSync(fileURLToPath(url))];
    })
  );
}
