// SPDX-License-Identifier: Apache-2.0
// The official Spine runtime a Wing game plays Spine characters with: Spine Core 4.3.13, the unmodified ESM file of
// the npm release, beside Wing's public runtime, where tools/motionforge/sync-wing.mjs writes it. Its licence is the
// repository's reviewed copy, as the engine's are. A game carries the runtime and the licence only when it has a
// Spine 4.3 character, since a game that ships the Spine Runtimes needs a Spine Editor licence.
import fs from 'node:fs';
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
  for (const name of fs.readdirSync(assets)) {
    if (!name.endsWith('.spine.json')) continue;
    try {
      const skeleton = JSON.parse(fs.readFileSync(path.join(assets, name), 'utf8'));
      if (/^4\.3\./.test(String(skeleton?.skeleton?.spine ?? ''))) return true;
    } catch {}
  }
  return false;
}

/**
 * The Spine Runtimes License Agreement: in a source checkout the reviewed third-party/spine-core-4.3.13.LICENSE, and
 * in a packaged Wing the same bytes, which its frontend build puts beside the bundles.
 */
export function spineLicense() {
  const checkout = new URL('../../third-party/spine-core-' + SPINE_RUNTIME_VERSION + '.LICENSE', import.meta.url);
  const packaged = new URL('../dist/' + SPINE_LICENSE_FILE, import.meta.url);
  return fs.readFileSync(fileURLToPath(fs.existsSync(checkout) ? checkout : packaged));
}

/** The player, the runtime and its licence, by their place in a game. */
export function spineRuntimeFiles(publicDir) {
  return {
    [SPINE_PLAYER_FILE]: fs.readFileSync(path.join(publicDir, SPINE_PLAYER_FILE)),
    [SPINE_CORE_FILE]: fs.readFileSync(path.join(publicDir, SPINE_CORE_FILE)),
    [SPINE_LICENSE_FILE]: spineLicense()
  };
}
