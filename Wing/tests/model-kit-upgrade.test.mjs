// SPDX-License-Identifier: Apache-2.0
// How a 3D game reaches Wing's newer modeling kit: a copy an earlier Wing wrote is replaced, and a copy the game's
// agent made its own stays, with Wing's newer kit given beside it in an edit and the agent told what each one has.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const {
  EARLIER_KIT_DIGESTS,
  MODEL_KIT_FILE,
  NEWER_MODEL_KIT_FILE,
  kitNamesOf,
  kitVersionOf,
  modelKitSource,
  newerKitSection,
  offerNewerKit,
  writeModelKit
} = await import('../server/model-kit.mjs');

const digest = text => crypto.createHash('sha256').update(text).digest('hex');
const kitFile = dir => path.join(dir, ...MODEL_KIT_FILE.split('/'));
const newerFile = dir => path.join(dir, ...NEWER_MODEL_KIT_FILE.split('/'));

/** A game folder holding `kit` as its own copy of the kit, or none. */
function gameWith(t, kit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-kit-upgrade-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  if (kit !== undefined) {
    fs.mkdirSync(path.dirname(kitFile(dir)), { recursive: true });
    fs.writeFileSync(kitFile(dir), kit);
  }
  return dir;
}

/** A kit of the first version, as an agent left it: it says no version, and adds a method of its own. */
const OLDER_OWN_KIT = [
  "// Wing's modeling kit: low-poly 3D models built in code.",
  "import { Object3D } from '@egret/3d';",
  'const MODEL3D_KIT = (() => {',
  'function fail(what: string): never {',
  '  throw new Error(what);',
  '}',
  'class ModelBuilder {',
  '  readonly #parts: number[] = [];',
  '  box(width: number): number {',
  '    if (width < 0) fail("a box of no size");',
  '    return width;',
  '  }',
  '  /** A two-sided face, for cliffs. */',
  '  facet(a: number, b: number, c: number): number {',
  '    return a + b + c;',
  '  }',
  '  get size(): number {',
  '    return this.#parts.length;',
  '  }',
  '}',
  'function defineModel(kind: string): ModelBuilder {',
  '  return new ModelBuilder();',
  '}',
  'return { ModelBuilder, defineModel };',
  '})();',
  'export const ModelBuilder = MODEL3D_KIT.ModelBuilder;',
  'export const defineModel = MODEL3D_KIT.defineModel;',
  ''
].join('\n');

test("a kit says its version, and its names are what it exports and its classes' methods", () => {
  const source = modelKitSource();
  assert.equal(kitVersionOf(source), 5);
  assert.match(source.split('\n')[1], /^\/\/ Kit version 5\. Keep this line when you add to the kit/);
  assert.equal(kitVersionOf(OLDER_OWN_KIT), 1, 'a kit that says no version is the first');
  const names = kitNamesOf(source);
  for (const name of [
    'defineModel',
    'worldLook',
    'ModelBuilder',
    'MaterialKind',
    'MaterialFinish',
    'RimLight',
    'LoftSection',
    'LoftOptions',
    'loft',
    'smooth',
    'box',
    'material',
    'rock',
    'hull',
    'add',
    'paint',
    'painting',
    'held',
    'SheetPixels'
  ])
    assert.ok(names.has(name), name);
  for (const name of ['if', 'for', 'fail', 'tri', 'constructor', 'return'])
    assert.ok(!names.has(name), `${name} is not a name the kit gives a game`);
  assert.deepEqual([...kitNamesOf(OLDER_OWN_KIT)].sort(), ['ModelBuilder', 'box', 'defineModel', 'facet', 'size']);
});

test('a copy an earlier Wing wrote is replaced, and a copy the agent changed stays', t => {
  // The earlier kits' bytes are not in this checkout: a copy is recognised by its SHA-256 alone.
  for (const known of [
    '77b24e05ac7872e020a2d3323760d2e9973e83f9b9870fd46f30869e61f5607d',
    '26716af4b433862d2467660c60327ee4b44ce6af9a3c8c5062dd00255f028743',
    'cc3fc9642517ce17b40459aa106a36fafdd0a0117dbd25bb958e5b70605f8887',
    'ca1bea58d85d28ceaa165fb1e58a97acb2b012d39593533a6373c251dd996420',
    'e185d76b9186fded498b20ff6807dbdf6635db1a3d9491114be77094347ef0f0',
    '9adbab7db2014460e53b99141e6da3a4f6fe3b1bd8ae6e6f7ad955cf21f19d8b'
  ])
    assert.ok(EARLIER_KIT_DIGESTS.has(known), known);
  assert.ok(!EARLIER_KIT_DIGESTS.has(digest(modelKitSource())), 'this kit is not called earlier');

  const none = gameWith(t);
  assert.equal(writeModelKit(none, { mode: '3d' }), true, 'a game without the kit is given it');
  assert.equal(fs.readFileSync(kitFile(none), 'utf8'), modelKitSource());
  assert.equal(writeModelKit(gameWith(t), { mode: '2d' }), false, 'a 2D game is given none');

  const written = '// a kit an earlier Wing wrote\n';
  EARLIER_KIT_DIGESTS.add(digest(written));
  t.after(() => EARLIER_KIT_DIGESTS.delete(digest(written)));
  const earlier = gameWith(t, written);
  assert.equal(offerNewerKit(earlier, { mode: '3d' }), null, 'Wing replaces its own copy instead of offering');
  assert.equal(writeModelKit(earlier, { mode: '3d' }), true);
  assert.equal(fs.readFileSync(kitFile(earlier), 'utf8'), modelKitSource({ earlierLimits: true }));

  const own = gameWith(t, OLDER_OWN_KIT);
  assert.equal(writeModelKit(own, { mode: '3d' }), false);
  assert.equal(fs.readFileSync(kitFile(own), 'utf8'), OLDER_OWN_KIT, 'the models that use `facet` still build');
});

test('a customised v3 keeps its own code and is offered the surface tools beside it', t => {
  const user = '// Kit version 3. Local edition.\n' + OLDER_OWN_KIT;
  const own = gameWith(t, user);
  assert.equal(writeModelKit(own, { mode: '3d' }), false);
  const offer = offerNewerKit(own, { mode: '3d' });
  assert.equal(offer.own, 3);
  assert.equal(offer.version, 5);
  assert.ok(offer.kept.includes('facet'));
  for (const name of ['loft', 'smooth', 'LoftSection', 'LoftOptions', 'RimLight', 'MaterialFinish'])
    assert.ok(offer.adds.includes(name), name);
  assert.equal(fs.readFileSync(kitFile(own), 'utf8'), user);
  assert.equal(fs.readFileSync(newerFile(own), 'utf8'), modelKitSource());
});

test("an older kit the agent made its own is given Wing's newer kit beside it, with what each one has", t => {
  const own = gameWith(t, OLDER_OWN_KIT);
  const offer = offerNewerKit(own, { mode: '3d' });
  assert.equal(offer.file, NEWER_MODEL_KIT_FILE);
  assert.equal(offer.version, 5);
  assert.equal(offer.own, 1);
  for (const name of ['material', 'rock', 'hull', 'worldLook', 'MaterialKind', 'paint', 'held'])
    assert.ok(offer.adds.includes(name), name);
  assert.ok(!offer.adds.includes('box'), 'what both have is not new');
  assert.deepEqual(offer.kept, ['facet']);
  assert.equal(
    fs.readFileSync(newerFile(own), 'utf8'),
    modelKitSource(),
    'the newer kit, where the game imports nothing'
  );
  assert.equal(fs.readFileSync(kitFile(own), 'utf8'), OLDER_OWN_KIT, "the game's own copy is left as it is");

  const told = newerKitSection(offer);
  assert.match(told, /^## Wing's newer modeling kit/);
  assert.match(
    told,
    /version 5 \(the game's is version 1\), and it is in `\.wing\/studio\/kit\/model3d\.ts`: it adds /
  );
  assert.match(told, /`material`/);
  assert.match(told, /add back what the game's own copy added \(`facet`\)/);
  assert.match(told, /keep its version line/);
  assert.equal(newerKitSection(null), '');

  // A copy the agent changed after taking the newer kit, keeping its version line, is as new as Wing's.
  const joined = modelKitSource().replace(
    '  /** Every part made so far,',
    '  /** A two-sided face, for cliffs. */\n  facet(a: Vec3, b: Vec3, c: Vec3, color: number): ModelPiece {\n    return this.hull([a, b, c, [0, 0, 0]], color);\n  }\n\n  /** Every part made so far,'
  );
  assert.ok(joined.includes('facet('), 'the joined kit has the game’s method');
  const current = gameWith(t, joined);
  assert.equal(offerNewerKit(current, { mode: '3d' }), null);
  assert.ok(!fs.existsSync(newerFile(current)));
  assert.equal(offerNewerKit(gameWith(t, modelKitSource()), { mode: '3d' }), null, "Wing's own kit needs nothing");
  assert.equal(offerNewerKit(gameWith(t), { mode: '3d' }), null, 'a game without a kit is given one, not offered one');
  assert.equal(offerNewerKit(gameWith(t, OLDER_OWN_KIT), { mode: '2d' }), null);
});

test("an edit of a 3D game with an older kit of its own tells the agent of Wing's newer kit", async t => {
  const { applyStudioEdit, prepareStudioEdit } = await import('../server/game-studio.mjs');
  const target = gameWith(t, OLDER_OWN_KIT);
  fs.writeFileSync(path.join(target, 'src', 'main.ts'), "import { defineModel } from './kit/model3d.ts';\n");
  const work = gameWith(t);
  const { task } = await prepareStudioEdit({
    dir: work,
    source: target,
    previewId: 'p',
    projectId: 'q',
    title: '云灯',
    mode: '3d',
    request: '按风格图重做塔的模型'
  });
  assert.match(task, /## Wing's newer modeling kit/);
  assert.match(task, /add back what the game's own copy added \(`facet`\)/);
  assert.equal(fs.readFileSync(path.join(work, 'AGENTS.md'), 'utf8'), task);
  assert.equal(fs.readFileSync(newerFile(work), 'utf8'), modelKitSource());
  assert.equal(fs.readFileSync(kitFile(work), 'utf8'), OLDER_OWN_KIT);
  // The agent joins the two; what comes back to the game is its kit, never the copy Wing offered.
  fs.writeFileSync(kitFile(work), modelKitSource());
  const { changed } = applyStudioEdit({ dir: work, target, previewId: 'p', projectId: 'q' });
  assert.equal(fs.readFileSync(kitFile(target), 'utf8'), modelKitSource());
  assert.ok(!fs.existsSync(newerFile(target)), 'the offered copy stays in the edit');
  assert.ok(changed.some(entry => String(entry.file || entry.path || entry).includes('model3d.ts')));

  // A game whose kit is Wing's own hears nothing of it.
  const plain = gameWith(t, modelKitSource());
  const quiet = await prepareStudioEdit({
    dir: gameWith(t),
    source: plain,
    previewId: 'p',
    projectId: 'r',
    title: '云灯',
    mode: '3d',
    request: '改一句提示'
  });
  assert.doesNotMatch(quiet.task, /newer modeling kit/);
});

// ---- Kit version 5: an upgrade keeps the limits a game's models were made with ----

test('a kit in the place of an earlier one keeps its limits, once, and stays a kit Wing wrote', t => {
  assert.ok(
    EARLIER_KIT_DIGESTS.has('fe78e5101aa1177dabe0d54c30a20e8138749d3ef8176d680263b318e873bc6f'),
    'version 4, as shipped'
  );
  const [lifted, kept] = [modelKitSource(), modelKitSource({ earlierLimits: true })];
  assert.match(lifted, /\nconst EARLIER_LIMITS = false;\n/);
  assert.equal(kept, lifted.replace('EARLIER_LIMITS = false', 'EARLIER_LIMITS = true'));
  assert.notEqual(kept, lifted);
  const top = kept.slice(0, kept.indexOf('import type'));
  assert.match(top, /EARLIER_LIMITS[^\n]* 16 sides and detail 2/, 'the top of the file, which an agent reads, says so');

  // The template whose kit is still the one Wing gave it.
  const template = path.join(import.meta.dirname, '..', 'games', 'last-fogbell', ...MODEL_KIT_FILE.split('/'));
  const game = gameWith(t, fs.readFileSync(template));
  assert.equal(writeModelKit(game, { mode: '3d' }), true);
  assert.equal(fs.readFileSync(kitFile(game), 'utf8'), kept);
  assert.equal(writeModelKit(game, { mode: '3d' }), false, 'written once');
  assert.equal(offerNewerKit(game, { mode: '3d' }), null, "and still Wing's own");

  // A game that lifts the limits holds the kit as a new game does.
  fs.writeFileSync(kitFile(game), kept.replace('EARLIER_LIMITS = true', 'EARLIER_LIMITS = false'));
  assert.equal(writeModelKit(game, { mode: '3d' }), false);
  assert.equal(fs.readFileSync(kitFile(game), 'utf8'), lifted);
});

test('the next kit takes over how the one before it has its limits, and leaves one the agent changed', t => {
  const next = '// A kit.\n// Kit version 5. Keep this line.\nconst EARLIER_LIMITS = false;\n';
  EARLIER_KIT_DIGESTS.add(digest(next));
  t.after(() => EARLIER_KIT_DIGESTS.delete(digest(next)));
  const asKept = next.replace('= false', '= true');
  for (const [held, earlierLimits] of [
    [next, false],
    [asKept, true]
  ]) {
    const game = gameWith(t, held);
    assert.equal(offerNewerKit(game, { mode: '3d' }), null);
    assert.equal(writeModelKit(game, { mode: '3d' }), true);
    assert.equal(fs.readFileSync(kitFile(game), 'utf8'), modelKitSource({ earlierLimits }));
  }
  const own = gameWith(t, asKept + '// a line of the agent\n');
  assert.equal(writeModelKit(own, { mode: '3d' }), false);
});

test('an agent joining the newer kit is told that shapes cut short before would grow', t => {
  const told = newerKitSection(offerNewerKit(gameWith(t, OLDER_OWN_KIT), { mode: '3d' }));
  assert.match(told, /cut every shape to 16 sides.*set `EARLIER_LIMITS` to true in the newer kit/);
  assert.doesNotMatch(newerKitSection({ file: 'f', version: 6, own: 5, adds: [], kept: [] }), /EARLIER_LIMITS/);
});
