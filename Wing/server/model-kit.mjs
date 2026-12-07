// SPDX-License-Identifier: Apache-2.0
// The modeling kit Wing gives every 3D game, src/kit/model3d.ts: low-poly models built in code from parts placed
// against each other, a mesh for each material shared by every thing of a kind. Its source is server/kits/model3d.ts.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Where a 3D game holds the kit, from its folder. */
export const MODEL_KIT_FILE = 'src/kit/model3d.ts';

const SOURCE = path.join(import.meta.dirname, 'kits', 'model3d.ts');

/**
 * SHA-256 of every kit an earlier Wing wrote. A game's copy that still has one of them is Wing's to replace; one the
 * agent changed is the game's own and stays.
 */
export const EARLIER_KIT_DIGESTS = new Set([
  // The first kit: parts placed against each other, one mesh of one material for each kind.
  '77b24e05ac7872e020a2d3323760d2e9973e83f9b9870fd46f30869e61f5607d'
]);

/** The kit as Wing writes it into a game. */
export function modelKitSource() {
  return fs.readFileSync(SOURCE, 'utf8');
}

const digest = text => crypto.createHash('sha256').update(text).digest('hex');

/**
 * Writes the kit into the 3D game in `dir` when it has none, or has a copy an earlier Wing wrote. Returns whether it
 * wrote it. A 2D game gets none.
 */
export function writeModelKit(dir, { mode = '2d' } = {}) {
  if (mode !== '3d') return false;
  const file = path.join(dir, ...MODEL_KIT_FILE.split('/'));
  const source = modelKitSource();
  if (fs.existsSync(file)) {
    const held = fs.readFileSync(file, 'utf8');
    if (held === source || !EARLIER_KIT_DIGESTS.has(digest(held))) return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
  return true;
}
