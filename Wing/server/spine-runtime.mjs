// SPDX-License-Identifier: Apache-2.0
// The official Spine runtime a Wing game plays Spine characters with: Spine Core 4.3.13, the unmodified ESM file of
// the npm release, beside Wing's public runtime, where tools/motionforge/sync-wing.mjs writes it. Its licence is the
// repository's reviewed copy, as the engine's are. A game carries the runtime and the licence only when it has a
// Spine 4.3 character, since a game that ships the Spine Runtimes needs a Spine Editor licence.
import fs from 'node:fs';
import { shippedAssets } from './art-weight.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPINE_RUNTIME_VERSION = '4.3.13';
/** Where the runtime and its licence sit, from Wing's public folder and in an exported game alike. */
export const SPINE_CORE_FILE = 'vendor/spine/spine-core-' + SPINE_RUNTIME_VERSION + '.min.mjs';
export const SPINE_LICENSE_FILE = 'vendor/spine/LICENSE';
/** The module, beside wing-sdk.mjs, that plays a skeleton with the runtime. */
export const SPINE_PLAYER_FILE = 'runtime/spine-player.mjs';

/** Whether a game has a Spine 4.3 character in its assets, which it plays with the official runtime. */
export function projectUsesSpine(projectDir) {
  const assets = path.join(projectDir, 'assets');
  if (!fs.existsSync(assets)) return false;
  let shipped;
  for (const name of fs.readdirSync(assets, { recursive: true })) {
    const rel = String(name);
    if (!/\.spine\.json$/i.test(rel)) continue;
    // Replacing a slot leaves old files on disk for recovery. A previous rig
    // alone must not force the official player into an unrelated new export.
    if (fs.existsSync(path.join(projectDir, 'slots.json'))) {
      shipped ??= shippedAssets(projectDir);
      if (!shipped.has(rel.split(path.sep).join('/'))) continue;
    }
    try {
      const full = path.join(assets, rel);
      if (!fs.statSync(full).isFile()) continue;
      const skeleton = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (/^4\.3\./.test(String(skeleton?.skeleton?.spine ?? ''))) return true;
    } catch {}
  }
  return false;
}

/**
 * The Spine Runtimes License Agreement: in a source checkout the reviewed third-party/spine-core-4.3.13.LICENSE, and
 * in a packaged Wing the same bytes, which its frontend build puts beside the bundles.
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

export function spineLicense() {
  const wingRoot = findWingRoot();
  const repoRoot = path.resolve(wingRoot, '..');
  const candidates = [
    path.join(repoRoot, 'third-party', 'spine-core-' + SPINE_RUNTIME_VERSION + '.LICENSE'),
    path.join(wingRoot, 'dist', SPINE_LICENSE_FILE),
    path.join(wingRoot, 'public', SPINE_LICENSE_FILE)
  ];
  const hit = candidates.find(p => fs.existsSync(p));
  return fs.readFileSync(hit || candidates[1]);
}

/** The player, the runtime and its licence, by their place in a game. */
export function spineRuntimeFiles(publicDir) {
  return {
    [SPINE_PLAYER_FILE]: fs.readFileSync(path.join(publicDir, SPINE_PLAYER_FILE)),
    [SPINE_CORE_FILE]: fs.readFileSync(path.join(publicDir, SPINE_CORE_FILE)),
    [SPINE_LICENSE_FILE]: spineLicense()
  };
}
