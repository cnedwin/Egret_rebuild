// SPDX-License-Identifier: Apache-2.0
// Wing gives each 3D game src/kit/model3d.ts from server/kits/model3d.ts. It builds faceted or smooth models
// from parts and shares meshes with the same finish across instances.
//
// A game's copy that an earlier Wing wrote is replaced by the kit of this one. A copy the game's agent changed is the
// game's own and stays: Cloudlight Watch's agent had added two-sided faces and instanced props to its kit, and models
// that used them would break if Wing wrote over it. When Wing's kit is newer, an edit is given it beside the game's
// own (`offerNewerKit`), with what each has that the other lacks, for the agent to join them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Where a 3D game holds the kit, from its folder. */
export const MODEL_KIT_FILE = 'src/kit/model3d.ts';
/** Where an edit's copy of a game is given Wing's newer kit, beside the game's own: a file the game does not import. */
export const NEWER_MODEL_KIT_FILE = '.wing/studio/kit/model3d.ts';

const SOURCE = path.join(import.meta.dirname, 'kits', 'model3d.ts');

/**
 * SHA-256 of every kit an earlier Wing wrote. A game's copy that still has one of them is Wing's to replace; one the
 * agent changed is the game's own and stays.
 */
export const EARLIER_KIT_DIGESTS = new Set([
  // The first kit: parts placed against each other, one mesh of one material for each kind.
  '77b24e05ac7872e020a2d3323760d2e9973e83f9b9870fd46f30869e61f5607d',
  // Materials, shading, faceted rocks and hulls and the world look, before the kit said its version.
  '26716af4b433862d2467660c60327ee4b44ce6af9a3c8c5062dd00255f028743',
  // Kit version 2: the same, saying its version.
  'cc3fc9642517ce17b40459aa106a36fafdd0a0117dbd25bb958e5b70605f8887',
  // Kit version 3 as first given: painting from a model sheet, before it kept where the sheet's figures lie.
  'ca1bea58d85d28ceaa165fb1e58a97acb2b012d39593533a6373c251dd996420',
  // Kit version 3 before it kept the painting for Wing to draw the painted figure.
  'e185d76b9186fded498b20ff6807dbdf6635db1a3d9491114be77094347ef0f0',
  // Final version 3 with sheet painting, before lofts and smooth normals.
  '9adbab7db2014460e53b99141e6da3a4f6fe3b1bd8ae6e6f7ad955cf21f19d8b',
  // Kit version 4: lofts, smooth normals and finishes, before a part could bring a geometry of its own.
  'fe78e5101aa1177dabe0d54c30a20e8138749d3ef8176d680263b318e873bc6f'
]);

/** The kit as Wing writes it into a game. */
export function modelKitSource() {
  return fs.readFileSync(SOURCE, 'utf8');
}

const digest = text => crypto.createHash('sha256').update(text).digest('hex');

/** The version a kit's text says it is, in its line `// Kit version N.`; 1 for a kit that says none. */
export function kitVersionOf(text) {
  const said = /^\/\/ Kit version (\d+)\b/m.exec(String(text || ''));
  return said ? Number(said[1]) : 1;
}

/**
 * The names a kit gives a game: what it exports, and the methods of its classes, as `box`, `material` or `facet`. A
 * class is laid out as the kit lays it out, from `class Name {` at the start of a line to its closing `}` there, with
 * its members two spaces in.
 */
export function kitNamesOf(text) {
  const names = new Set();
  const source = String(text || '').replace(/\r\n/g, '\n');
  for (const [, name] of source.matchAll(
    /^export\s+(?:declare\s+)?(?:const|let|function|class|type|interface)\s+(\w+)/gm
  ))
    names.add(name);
  for (const [, body] of source.matchAll(/^(?:export\s+)?class\s+\w+[^\n]*\{\n([\s\S]*?)^\}/gm))
    for (const [, name] of body.matchAll(/^ {2}(?:(?:static|get|set|async|override)\s+)*([A-Za-z_]\w*)\s*\(/gm))
      if (name !== 'constructor') names.add(name);
  return names;
}

/** The game in `dir`'s copy of the kit, null when it has none. */
function heldKit(dir) {
  const file = path.join(dir, ...MODEL_KIT_FILE.split('/'));
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/**
 * Writes the kit into the 3D game in `dir` when it has none, or has a copy an earlier Wing wrote. Returns whether it
 * wrote it. A 2D game gets none.
 */
export function writeModelKit(dir, { mode = '2d' } = {}) {
  if (mode !== '3d') return false;
  const file = path.join(dir, ...MODEL_KIT_FILE.split('/'));
  const source = modelKitSource();
  const held = heldKit(dir);
  if (held !== null && (held === source || !EARLIER_KIT_DIGESTS.has(digest(held)))) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
  return true;
}

/**
 * For an edit of the 3D game in `dir`: when its kit is its own and older than Wing's, writes Wing's kit to
 * `NEWER_MODEL_KIT_FILE` and returns what the agent is told of it: the two versions, the names Wing's kit adds and
 * those the game's own copy added. Null when the game has Wing's kit, has none, or holds one as new as Wing's.
 */
export function offerNewerKit(dir, { mode = '2d' } = {}) {
  if (mode !== '3d') return null;
  const held = heldKit(dir);
  const source = modelKitSource();
  if (held === null || held === source || EARLIER_KIT_DIGESTS.has(digest(held))) return null;
  const version = kitVersionOf(source);
  const own = kitVersionOf(held);
  if (own >= version) return null;
  const file = path.join(dir, ...NEWER_MODEL_KIT_FILE.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
  const ours = kitNamesOf(source);
  const theirs = kitNamesOf(held);
  return {
    file: NEWER_MODEL_KIT_FILE,
    version,
    own,
    adds: [...ours].filter(name => !theirs.has(name)).sort(),
    kept: [...theirs].filter(name => !ours.has(name)).sort()
  };
}

/** What an agent editing a game is told of Wing's newer kit, from `offerNewerKit`; empty without one. */
export function newerKitSection(offer) {
  if (!offer) return '';
  const names = list => list.map(name => '`' + name + '`').join(', ');
  const adds = offer.adds.length ? `: it adds ${names(offer.adds)}` : '';
  const back = offer.kept.length
    ? `add back what the game's own copy added (${names(offer.kept)}), so the models that use them still build`
    : 'add back anything the game changed in its own copy that its models need';
  return [
    "## Wing's newer modeling kit",
    '',
    `This game's \`${MODEL_KIT_FILE}\` is its own: an agent changed it, so Wing has not written over it. Wing's kit ` +
      `has grown since, to version ${offer.version} (the game's is version ${offer.own}), and it is in ` +
      `\`${offer.file}\`${adds}. When this change touches the game's models or how its world looks, first make the ` +
      `newer kit the game's: copy it over \`${MODEL_KIT_FILE}\`, keep its version line, and ${back}; then read the ` +
      'top of the file. A change that leaves the models alone leaves the kit as it is.'
  ].join('\n');
}
