// SPDX-License-Identifier: Apache-2.0
// What the model check after a playtest measures and says without a browser: how far apart parts are by their surfaces,
// what it reads of a stand-in, what it leaves unsaid, what a slot may cost, and the lines an agent is told.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const wingDir = path.resolve(import.meta.dirname, '..');
const engineUrl = pathToFileURL(path.join(wingDir, 'vendor', 'egret3d', 'egret3d.mjs')).href;
registerHooks({
  resolve(specifier, context, next) {
    return specifier === '@egret/3d' ? { url: engineUrl, shortCircuit: true } : next(specifier, context);
  }
});
const E = await import(engineUrl);
const kit = await import(pathToFileURL(path.join(wingDir, 'server', 'kits', 'model3d.ts')).href);
const {
  checkModel,
  checkModels,
  hullDistance,
  inspectModels,
  mergeAlike,
  MODEL_ROLE_BUDGETS,
  modelLines,
  readStandIns,
  slotBudgets
} = await import('../server/model-check.mjs');
const { inSolid, partsApart, surfaceOf, surfacesApart } = await import('../server/model-surface.mjs');

const close = (actual, expected, what, within = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} is not ${expected}`);

/** The triangles of an outline of [radius, height], from the top down on its outside, turned about the y axis at `at`. */
function turned(outline, { at = [0, 0, 0], sides = 24 } = {}) {
  const corner = ([radius, height], side) => {
    const turn = ((side % sides) / sides) * Math.PI * 2;
    return [at[0] + Math.cos(turn) * radius, at[1] + height, at[2] + Math.sin(turn) * radius];
  };
  const points = [];
  for (let i = 0; i + 1 < outline.length; i++)
    for (let side = 0; side < sides; side++) {
      const [a, b, c, d] = [
        corner(outline[i], side),
        corner(outline[i + 1], side),
        corner(outline[i + 1], side + 1),
        corner(outline[i], side + 1)
      ];
      points.push(...a, ...c, ...b, ...a, ...d, ...c);
    }
  return points;
}
const arc = (radius, from, to, steps = 12) =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const turn = from + ((to - from) * i) / steps;
    return [Math.sin(turn) * radius, radius - Math.cos(turn) * radius];
  });
const ball = (radius, [x, y, z]) => turned(arc(radius, 0, Math.PI).toReversed(), { at: [x, y - radius, z] });
/** A bowl of one wall, its bottom at y = 0, and one of two, a wall `thick` between them. */
const bowl = radius => turned(arc(radius, 0, Math.PI / 2).toReversed());
const thickBowl = (radius, thick) =>
  turned([
    ...arc(radius - thick, 0, Math.PI / 2).map(([r, y]) => [r, y + thick]),
    ...arc(radius, 0, Math.PI / 2).toReversed()
  ]);
const model = (parts, more = {}) => ({
  slotId: 'thing',
  count: 1,
  meshes: 1,
  kit: null,
  budget: 100000,
  parts: Object.entries(parts).map(([name, positions]) =>
    Array.isArray(positions) ? { name, positions } : { name, ...positions }
  ),
  ...more
});
const codes = report => report.problems.map(problem => [problem.code, ...problem.parts]);

/** Calls `use` with the page `readStandIns` reads, whose stand-ins are given by slot. */
function inPage(standIns, use) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = {
    __wingController: {
      getStandIns: () => Object.entries(standIns).map(([slotId, thing]) => ({ slotId, thing, count: 1 }))
    }
  };
  try {
    return use(globalThis.window);
  } finally {
    if (before) Object.defineProperty(globalThis, 'window', before);
    else delete globalThis.window;
  }
}
/** The box of a part as read, its numbers rounded to a thousandth. */
function boxOf({ positions }) {
  const out = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    out[i % 3] = Math.min(out[i % 3], positions[i]);
    out[(i % 3) + 3] = Math.max(out[(i % 3) + 3], positions[i]);
  }
  return out.map(value => Math.round(value * 1000) / 1000 + 0);
}
const boxMesh = (size, material = E.createStandardMaterial3D({ color: 0xcc8844 })) =>
  new E.Mesh3D(E.createBoxGeometry3D({ width: size, height: size, depth: size }), material);

test('two surfaces are as far apart as their nearest triangles, and a point is in a solid only where it closes', () => {
  // Triangles of every kind, thin ones and lines among them, against the distance of their hulls.
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 4000; n++) {
    const [a, b] = [0, 1].map(which => {
      const points = Array.from({ length: 9 }, (_, i) => random() + (which && i % 3 === 0 ? random() * 1.5 : 0));
      const thin = [0, 1e-16, 1e-9, 1][n % 4];
      if (thin < 1) for (let k = 0; k < 3; k++) points[6 + k] = points[3 + k] + (random() - 0.5) * thin;
      return points;
    });
    const corners = points => [0, 3, 6].map(i => points.slice(i, i + 3));
    close(
      surfacesApart(surfaceOf(a), surfaceOf(b)).distance,
      hullDistance(corners(a), corners(b)),
      `triangles ${n}`,
      1e-7
    );
  }
  assert.equal(surfaceOf([]), null);
  assert.equal(surfaceOf([0, 0, 0, NaN, 0, 0, 0, 1, 0]), null);
  const shell = surfaceOf(ball(1, [0, 1, 0]));
  assert.equal(inSolid(shell, [0.2, 1, 0.1]), true);
  assert.equal(inSolid(shell, [1.2, 1, 0.1]), false);
  assert.equal(inSolid(surfaceOf(bowl(1)), [0, 0.6, 0]), false);
  assert.equal(inSolid(surfaceOf(thickBowl(1, 0.1)), [0.01, 0.6, 0.02]), false);
  assert.equal(inSolid(surfaceOf(thickBowl(1, 0.1)), [0.01, 0.05, 0.02]), true, 'within its wall');
  // Out of comparisons, nothing is said: the check then goes by the hulls.
  assert.equal(partsApart(shell, surfaceOf(ball(0.5, [3, 1, 0])), 0, { left: 3 }), null);
});

test('models of one size and as many triangles are told once only when they have the same faults', () => {
  const box = (width, height, x, y) =>
    new kit.ModelBuilder().box(width, height, 0.2, 0).at(x, y, 0).partsOf()[0].points;
  const gate = (slotId, bell) =>
    checkModel(
      model(
        {
          left: box(0.2, 2, -1, 1),
          right: box(0.2, 2, 1, 1),
          beam: box(2.2, 0.2, 0, 1.9),
          bell: box(0.3, 0.3, 0, bell)
        },
        { slotId, count: 2 }
      )
    );
  const merged = mergeAlike([gate('north', 1.7), gate('south', 0.9), gate('west', 0.9), gate('east', 1.7)]);
  assert.deepEqual(
    merged.map(({ slotId, alike, count, problems }) => [slotId, alike, count, problems.map(({ code }) => code)]),
    [
      ['north', ['east'], 4, []],
      ['south', ['west'], 4, ['FLOATING']]
    ]
  );
  // Identical appearances do not mean identical costs. Whichever came first, each slot keeps its own advice.
  const dear = {
    ...gate('dear', 1.7),
    budget: 40,
    problems: [{ code: 'OVER_BUDGET', parts: [], message: '48 of 40' }]
  };
  const plain = gate('north', 1.7);
  const extra = { ...plain, slotId: 'extra', meshes: plain.meshes + 1 };
  for (const reports of [
    [plain, dear, extra],
    [extra, dear, plain]
  ]) {
    const merged = mergeAlike(reports);
    assert.deepEqual(
      merged.map(({ slotId, budget, meshes }) => [slotId, budget, meshes]),
      reports.map(({ slotId, budget, meshes }) => [slotId, budget, meshes])
    );
    assert.deepEqual(
      merged.filter(item => item.problems.length).map(item => item.slotId),
      ['dear']
    );
  }
});

test('what hovers in a hollow is loose; what rests on its wall, or is set into a solid, is not', () => {
  for (const [name, hollow, bottom] of [
    ['one wall', bowl(1), 0],
    ['two walls', thickBowl(1, 0.05), 0.05]
  ]) {
    const hovering = checkModel(model({ bowl: hollow, fruit: ball(0.2, [0, 0.7, 0]) }));
    assert.deepEqual(codes(hovering), [['FLOATING', 'fruit']], name);
    assert.match(hovering.problems[0].message, /^`fruit` floats 0\.4\d* away from `bowl`/);
    const resting = checkModel(model({ bowl: hollow, fruit: ball(0.2, [0, bottom + 0.21, 0]) }));
    assert.deepEqual(codes(resting), [], name);
  }
  // An eye set deep in a head touches none of its skin, and is not loose.
  assert.deepEqual(codes(checkModel(model({ head: ball(1, [0, 1, 0]), eye: ball(0.1, [0, 1, 0.5]) }))), [
    ['HIDDEN', 'eye']
  ]);
  // Marked as meant to be inside, it is neither loose nor hidden.
  const flame = { positions: ball(0.2, [0, 0.7, 0]), inside: true };
  assert.deepEqual(codes(checkModel(model({ bowl: bowl(1), flame }))), []);
  // Too many parts to hold against each other: said, not passed over.
  const crowd = Object.fromEntries(
    Array.from({ length: 2001 }, (_, i) => [`stone-${i}`, [i, 0, 0, i + 0.5, 0, 0, i, 0.5, 0]])
  );
  const crowded = checkModel(model(crowd));
  assert.deepEqual(codes(crowded), []);
  assert.match(crowded.notes.join(), /2001 parts are more than Wing holds against each other/);
  // Whether a side shows each of them takes no holding against the others.
  assert.deepEqual(codes(checkModel(model(crowd), { seen: { 7: 'none' } })), [['HIDDEN', 'stone-7']]);
});

test('a part is called drawn twice only where its corners fall on the other ones', () => {
  const crate = new kit.ModelBuilder().box(1, 1, 1, 0).at(0, 0.5, 0).partsOf()[0].points;
  const same = checkModel(model({ crate, copy: [...crate] }));
  assert.deepEqual(codes(same), [['HIDDEN', 'crate']]);
  assert.match(same.problems[0].message, /drawn twice, in the same place as `copy`/);
  // The same box and as many corners, turned: another shape in the same place.
  const wedge = turned(
    [
      [0.5, 1],
      [0.5, 0]
    ],
    { sides: 8 }
  );
  const turnedWedge = wedge.map((_, i) => (i % 3 === 0 ? wedge[i + 2] : i % 3 === 2 ? -wedge[i - 2] : wedge[i]));
  const skewed = wedge.map((value, i) => (i % 3 === 1 ? value : value * (wedge[i - (i % 3) + 1] ? 1 : 0.7)));
  assert.deepEqual(codes(checkModel(model({ wedge, skewed }))), []);
  assert.equal(checkModel(model({ wedge, turnedWedge })).problems.length, 1, 'turned by a quarter it is the same');
  // A sheet seen from the front and one from the back stand in one place and are both seen.
  const sheet = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  const lined = { front: sheet, back: { positions: [...sheet], side: 'back' } };
  assert.deepEqual(codes(checkModel(model(lined))), []);
  // So are the two sheets of a card, or the two walls of a tube, each turned to its own side: neither is one too many.
  const turnedOver = points =>
    points.map((_, i) => points[Math.floor(i / 9) * 9 + [0, 6, 3][Math.floor((i % 9) / 3)] + (i % 3)]);
  const tube = turned([
    [0.5, 1],
    [0.5, 0]
  ]);
  for (const [name, one] of [
    ['card', [...sheet, 1, 0, 0, 1, 1, 0, 0, 1, 0]],
    ['tube', tube],
    ['bowl', bowl(1)]
  ]) {
    const seen = { 0: 'front', 1: 'front' };
    assert.deepEqual(codes(checkModel(model({ out: one, back: turnedOver(one) }), { seen })), [], name);
    assert.deepEqual(codes(checkModel(model({ out: one, twin: [...one] }), { seen })), [['HIDDEN', 'out']], name);
    // Where the material shows both sides of each, one of them is enough.
    const both = { out: { positions: one, side: 'double' }, back: { positions: turnedOver(one), side: 'double' } };
    assert.deepEqual(codes(checkModel(model(both), { seen })), [['HIDDEN', 'out']], name);
  }
});

test('a part in a hollow is called hidden once no side has shown it, and is otherwise a note', () => {
  const parts = { helmet: thickBowl(1, 0.05), pin: ball(0.05, [0, 0.1, 0]) };
  const unseen = checkModel(model(parts));
  assert.deepEqual(codes(unseen), []);
  assert.match(unseen.notes.join(), /not looked at from its sides.*`pin`, within the outline of `helmet`/);
  assert.doesNotMatch(modelLines({ models: [unseen] }).join('\n'), /no side shows/);
  const shown = checkModel(model(parts), { seen: { 1: 'front' } });
  assert.deepEqual([codes(shown), shown.notes], [[], []]);
  const hidden = checkModel(model(parts), { seen: { 1: 'none' } });
  assert.deepEqual(codes(hidden), [['HIDDEN', 'pin']]);
  assert.match(hidden.problems[0].message, /^`pin` lies inside `helmet` where no side shows it, so its 576 triangles/);
  assert.doesNotMatch(hidden.problems[0].message, /delete|remove/);
  // A kit that can say a part is meant to be inside is named; an older one, which cannot, is not.
  const named = version =>
    checkModel(model(parts, { kit: 'helmet', version, floats: true }), { seen: { 1: 'none' } }).problems[0].message;
  assert.match(named(5), /`\.inside\(\)`/);
  assert.doesNotMatch(named(4), /inside\(\)/);
  assert.doesNotMatch(named(undefined), /inside\(\)/);
  // Of what sank behind an open shell, a look from below still finds an edge.
  const sunk = checkModel(model(parts), { seen: { 1: 'edge' } }).problems[0].message;
  assert.match(sunk, /^`pin` lies inside `helmet` where no side shows more of it than an edge from below, so its 576/);
  // What stands behind glass is seen through it.
  const glass = { globe: { positions: ball(1, [0, 1, 0]), clear: true }, ship: ball(0.2, [0, 0.2, 0]) };
  assert.deepEqual(checkModel(model(glass)).notes, []);
});

test('a part several others cover and one turned the wrong way are hidden, each with its own words', () => {
  const box = (w, h, d, x, y, z) => new kit.ModelBuilder().box(w, h, d, 0).at(x, y, z).partsOf()[0].points;
  // Two crates with a brick pressed into the joint of them: neither holds it.
  const parts = {
    left: box(1, 1, 1, -0.5, 0.5, 0),
    right: box(1, 1, 1, 0.5, 0.5, 0),
    brick: box(0.4, 0.2, 0.2, 0, 0.5, 0)
  };
  const says = seen => checkModel(model(parts), { seen: { 0: 'front', 1: 'front', ...seen } });
  assert.deepEqual([codes(says({ 2: 'front' })), says({ 2: 'front' }).notes], [[], []]);
  // Nothing is said of it where no one looked.
  assert.deepEqual([codes(says({})), says({}).notes], [[], []]);
  assert.deepEqual(codes(says({ 2: 'none' })), [['HIDDEN', 'brick']]);
  assert.equal(
    says({ 2: 'none' }).problems[0].message,
    'no side shows `brick`, as other parts cover it, so its 12 triangles are drawn for nothing'
  );
  assert.match(
    says({ 2: 'edge' }).problems[0].message,
    /^no side shows more of `brick` than an edge from below, as other/
  );
  const turnedRound = says({ 2: 'back' });
  assert.deepEqual(codes(turnedRound), [['HIDDEN', 'brick']]);
  assert.match(
    turnedRound.problems[0].message,
    /faces inwards: turn the order of their corners round, or .*side: 'double'/
  );
  assert.doesNotMatch(turnedRound.problems[0].message, /cover|for nothing/);
});

test('the budgets of a game are those its slots give, by role or in triangles', () => {
  assert.deepEqual({ ...MODEL_ROLE_BUDGETS }, { hero: 18000, figure: 8000, prop: 3000, scenery: 1500 });
  assert.deepEqual(
    slotBudgets([
      { id: 'fox', kind: 'model3d', role: 'hero' },
      { id: 'crate', kind: 'model3d', role: 'prop', budget: 900 },
      { id: 'tree', kind: 'model3d' },
      { id: 'odd', kind: 'model3d', role: 'constructor', budget: 'many' },
      { id: 'icon', kind: 'sprite2d', role: 'hero' },
      { id: 'wolf', type: 'model3d', role: 'hero' },
      { id: '__proto__', type: 'model3d', budget: 3200 },
      { kind: 'model3d', role: 'hero' },
      null
    ]),
    { fox: 18000, crate: 900, wolf: 18000, ['__proto__']: 3200 }
  );
  assert.deepEqual([slotBudgets(undefined), slotBudgets({})], [{}, {}]);
});

test('a studio game gives its budgets as its agent wrote them over what Wing kept', async () => {
  const { modelBudgets } = await import('../server/agent-orchestrator.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-budgets-'));
  try {
    assert.deepEqual(modelBudgets(dir), {});
    const write = (name, slots) => fs.writeFileSync(path.join(dir, name), JSON.stringify({ slots }));
    write('slots.json', [
      { id: 'fox', kind: 'model3d', role: 'prop' },
      { id: 'boat', kind: 'model3d', budget: 5000 }
    ]);
    fs.writeFileSync(path.join(dir, 'wing.game.json'), '{ not json');
    assert.deepEqual(modelBudgets(dir), { fox: 3000, boat: 5000 });
    write('wing.game.json', [{ id: 'fox', kind: 'model3d', role: 'hero' }]);
    assert.deepEqual(modelBudgets(dir), { fox: 18000, boat: 5000 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('all that stands in a slot is read: what hangs on a kit model, several kinds and what a mesh is made of', () => {
  const post = kit.defineModel('check-post', m => {
    m.box(0.2, 1, 0.2, 0x5b4a3a).ground().name('post');
    m.box(0.3, 0.3, 0.3, 0xffd27a).at(0, 1.1, 0).glow().name('light');
  });
  const base = kit.defineModel('check-base', m => m.box(1, 0.2, 1, 0x777777).ground().name('slab'));
  const root = new E.Object3D();
  root.setPosition(5, 0, 5);
  const lamp = post.object();
  lamp.setPosition(0, 0.2, 0);
  const sign = boxMesh(0.4);
  sign.name = 'sign';
  sign.setPosition(0.2, 0.5, 0);
  lamp.addChild(sign);
  const hidden = boxMesh(0.4);
  hidden.visible = false;
  for (const child of [base.object(), lamp, hidden]) root.addChild(child);
  inPage({ lamp: root }, page => {
    const [read] = readStandIns();
    assert.deepEqual(
      read.parts.map(part => [part.name, part.kit]),
      [
        ['slab', true],
        ['post', true],
        ['light', true],
        ['sign', false]
      ]
    );
    assert.deepEqual([read.kit, read.kinds], ['check-base', ['check-base', 'check-post']]);
    assert.equal(read.meshes, 4, 'a mesh of the slab, two of the post and the sign');
    assert.deepEqual(boxOf(read.parts[3]), [0, 0.5, -0.2, 0.4, 0.9, 0.2], 'in the space of the stand-in');
    assert.equal(read.sheet, undefined, 'the copy to draw stays in the page');
    assert.ok(page.__wingModelSheetData[0].sheet instanceof E.Object3D);
    assert.deepEqual(codes(checkModel(read)), []);
  });

  // A mesh of two materials is two parts and two draws; a mirrored one keeps facing out.
  const pair = new E.Object3D();
  const geometry = E.createBoxGeometry3D({ width: 1, height: 1, depth: 1 });
  const half = geometry.drawCount / 2;
  geometry.clearGroups?.();
  geometry.addGroup(0, half, 0).addGroup(half, half, 1);
  const steel = E.createStandardMaterial3D({ color: 0x8899aa, metallic: 1 });
  steel.name = 'steel';
  const glass = E.createStandardMaterial3D({ color: 0xffffff, side: 'double' });
  glass.alphaMode = 'blend';
  const cased = new E.Mesh3D(geometry, [steel, glass]);
  cased.name = 'case';
  cased.setScale(-1, 1, 1);
  pair.addChild(cased);
  inPage({ pair }, () => {
    const [read] = readStandIns();
    assert.deepEqual(
      read.parts.map(part => [part.name, Boolean(part.clear), part.side]),
      [
        ['case (steel)', false, undefined],
        ['case (material 2)', true, 'double']
      ]
    );
    assert.equal(read.meshes, 2);
    let volume = 0;
    for (const { positions: p } of read.parts)
      for (let i = 0; i < p.length; i += 9)
        volume +=
          (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) -
            p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) +
            p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) /
          6;
    close(volume, 1, 'the mirrored box faces out');
  });
});

test('what hangs on a joint its game turned is read where the joint was built', () => {
  const man = kit.defineModel('check-man', m => {
    m.box(0.5, 1, 0.4, 0x885522).ground().name('body');
    m.box(0.9, 0.15, 0.15, 0x223344).at(0.65, 0.9, 0).glow().name('arm');
  });
  /** The man with the mesh of his arm on a joint at the shoulder, turned so far, and a sword so high over the arm. */
  const holding = (turn, height) => {
    const root = man.object();
    const shoulder = new E.Object3D();
    shoulder.setPosition(0.25, 0.9, 0);
    const arm = root.children[1];
    arm.setPosition(-0.25, -0.9, 0);
    root.addChild(shoulder);
    shoulder.addChild(arm);
    shoulder.setRotation(0, 0, turn);
    const sword = boxMesh(0.2);
    sword.name = 'sword';
    sword.setPosition(0.8, height, 0);
    shoulder.addChild(sword);
    return root;
  };
  inPage({ still: holding(0, 0), raised: holding(1.2, 0), lowered: holding(-1.1, 0), loose: holding(1.2, 0.5) }, () => {
    const read = readStandIns();
    assert.deepEqual(
      read.map(one => [one.slotId, one.parts.length, codes(checkModel(one))]),
      [
        ['still', 3, []],
        ['raised', 3, []],
        ['lowered', 3, []],
        ['loose', 3, [['FLOATING', 'sword']]]
      ]
    );
    for (const { parts } of read.slice(0, 3))
      for (const [i, value] of boxOf(parts[2]).entries())
        close(value, [0.95, 0.8, -0.1, 1.15, 1, 0.1][i], 'the sword lies on the arm as it was built', 1e-5);
  });
});

test('kinds put together in one slot may hover by one another when they say they float', () => {
  const stand = kit.defineModel('check-stand', m => m.box(1, 0.4, 1, 0x777777).ground().name('stand'));
  const gem = floats =>
    kit.defineModel(`check-gem-${floats}`, m => m.box(0.3, 0.3, 0.3, 0xffcc33).name('gem'), { floats });
  const over = kind => {
    const root = stand.object();
    const top = kind.object();
    top.setPosition(0, 1, 0);
    root.addChild(top);
    return root;
  };
  inPage({ calm: over(gem(true)), loose: over(gem(false)) }, () => {
    const [calm, loose] = readStandIns().map(model => checkModel(model));
    assert.deepEqual([codes(calm), codes(loose)], [[], [['FLOATING', 'gem']]]);
    assert.match(
      loose.problems[0].message,
      /move it against .*give its model `{ floats: true }` if it is meant to hover/
    );
  });

  // A kind whose meshes its game cut for joints of its own is whole; what else hangs there and cannot be told is said.
  const puppet = kit.defineModel('check-puppet', m => {
    m.box(0.4, 1, 0.4, 0x777777).ground().name('body');
    m.box(0.4, 0.4, 0.4, 0xffcc99).at(0, 1.2, 0).name('head');
  });
  puppet.triangles;
  const cut = more => {
    const root = new E.Object3D();
    root.name = 'model3d:check-puppet';
    for (const size of [1, 0.4, ...more]) root.addChild(boxMesh(size));
    return root;
  };
  inPage({ cut: cut([]), hung: cut([0.2]) }, () => {
    const [whole, hung] = readStandIns();
    assert.deepEqual([whole.parts.length, whole.notes], [2, []]);
    assert.equal(hung.parts.length, 2);
    assert.match(hung.notes.join(), /12 triangles its game added to the kit model could not be told from its own/);
  });
});

test('copies of one mesh, a bent skin and levels of detail are read as they stand now', () => {
  const row = new E.InstancedMesh3D(
    E.createBoxGeometry3D({ width: 1, height: 1, depth: 1 }),
    E.createStandardMaterial3D({ color: 0x888888 }),
    3
  );
  for (let i = 0; i < 3; i++) row.setMatrixAt(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, i, 0.5, 0, 1]);
  inPage({ row }, () => {
    const [read] = readStandIns();
    assert.equal(read.meshes, 1, 'one draw');
    assert.deepEqual(boxOf(read.parts[0]), [-0.5, 0, -0.5, 2.5, 1, 0.5]);
    assert.equal(read.parts[0].positions.length, 3 * 36 * 3);
  });

  // An arm of two bones, its far half turned up a quarter about its joint at x = 1.
  const arm = new E.Geometry3D();
  arm.setAttribute('position', new E.Attribute3D(Float32Array.of(0, 0, 0, 2, 0, 0, 2, 0, 1), 3));
  arm.setAttribute('normal', new E.Attribute3D(Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0), 3));
  arm.setAttribute('joints', new E.Attribute3D(Uint16Array.of(0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0), 4));
  arm.setAttribute('weights', new E.Attribute3D(Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0), 4));
  const [near, far] = [new E.Object3D(), new E.Object3D()];
  far.setPosition(1, 0, 0);
  near.addChild(far);
  const figure = new E.Object3D();
  figure.setPosition(0, 3, 0);
  const skin = new E.Mesh3D(arm, E.createStandardMaterial3D({}));
  figure.addChild(near);
  figure.addChild(skin);
  figure.updateWorldMatrices(true);
  skin.bind(new E.Skeleton3D([near, far]));
  far.setRotation(0, 0, Math.PI / 2);
  inPage({ figure }, () => {
    const [read] = readStandIns();
    assert.deepEqual(boxOf(read.parts[0]), [0, 0, 0, 1, 1, 1]);
  });

  const levels = new E.Lod3D();
  levels.addLevel(boxMesh(1), 0);
  levels.addLevel(boxMesh(0.5), 20);
  levels.levels[0].object.visible = false;
  inPage({ levels }, () => {
    const [read] = readStandIns();
    assert.equal(read.parts.length, 1);
    assert.deepEqual(boxOf(read.parts[0]), [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5], 'the level seen up close');
  });

  // Sparks over a torch are light, not a part of it that has come loose.
  const torch = new E.Object3D();
  torch.addChild(boxMesh(1));
  const halo = E.createSprite3D({ color: 0xffcc66 });
  halo.setPosition(0, 3, 0);
  torch.addChild(halo);
  inPage({ torch }, () => assert.deepEqual(codes(checkModel(readStandIns()[0])), []));
});

test('a model of a hundred thousand triangles is read, and one that is not is named with the reason', () => {
  const heavy = triangles => {
    const geometry = new E.Geometry3D();
    geometry.setAttribute('position', new E.Attribute3D(new Float32Array(triangles * 9).fill(1), 3));
    return new E.Mesh3D(geometry, E.createStandardMaterial3D({}));
  };
  const broken = boxMesh(1);
  Object.defineProperty(broken, 'geometry', {
    get() {
      throw new Error('no geometry');
    }
  });
  inPage({ hero: heavy(100000), vast: heavy(200001), crate: boxMesh(1), empty: new E.Object3D(), broken }, () => {
    const read = readStandIns();
    assert.deepEqual(
      read.slice(0, -1).map(({ slotId }) => slotId),
      ['hero', 'crate']
    );
    const { omitted, reasons } = read.at(-1);
    assert.deepEqual(omitted.toSorted(), ['broken', 'empty', 'vast']);
    assert.match(reasons.vast, /more than the 200,000 triangles/);
    assert.match(reasons.empty, /holds no triangles/);
    assert.match(reasons.broken, /could not be read: no geometry/);
    assert.match(modelLines({ omitted, reasons }).join(), /not checked: .*`vast` \(more than the 200,000 triangles/);
  });
  inPage(
    { one: heavy(150000), two: heavy(150000), three: heavy(150000), four: heavy(150000), five: boxMesh(1) },
    () => {
      const { omitted, reasons } = readStandIns().at(-1);
      assert.deepEqual(omitted, ['five']);
      assert.match(reasons.five, /the models before it reach the 600,000 triangles/);
    }
  );
});

test('models are checked in a thread of their own, with what their slots may have, from any page that has stand-ins', async () => {
  const crate = kit.defineModel('check-crate', m => m.box(1, 1, 1, 0x996633).ground().name('box'), { budget: 40 });
  const plain = kit.defineModel('check-plain', m => m.box(1, 1, 1, 0x996633).ground());
  const things = {
    city: boxMesh(1),
    'city-east': crate.object(),
    cityscape: boxMesh(1),
    hero_a: boxMesh(1),
    tree: plain.object(),
    sign: plain.object()
  };
  // A page that has nothing but the stand-ins, and cannot draw.
  const page = {
    evaluate: async (step, options) => (step.name === 'readStandIns' ? inPage(things, () => step(options)) : null)
  };
  const { models, omitted, error } = await checkModels(page, {
    budgets: { city: 8, 'city-': 30, hero_: 5, tree: 1500, sign: 6 }
  });
  assert.deepEqual([omitted, error], [undefined, undefined]);
  assert.deepEqual(
    models.map(({ slotId, budget, triangles, count, size, notes }) => [slotId, budget, triangles, count, size, notes]),
    [
      ['city', 8, 12, 1, [1, 1, 1], []],
      ['city-east', 40, 12, 1, [1, 1, 1], []],
      ['cityscape', 3000, 12, 1, [1, 1, 1], []],
      ['hero_a', 5, 12, 1, [1, 1, 1], []],
      ['tree', 1500, 12, 1, [1, 1, 1], []],
      ['sign', 6, 12, 1, [1, 1, 1], []]
    ]
  );
  assert.deepEqual(models.map(codes), [[['OVER_BUDGET']], [], [], [['OVER_BUDGET']], [], [['OVER_BUDGET']]]);

  const closed = { evaluate: async () => Promise.reject(new Error('Target closed\nmore')) };
  assert.deepEqual(await checkModels(closed), { models: [], error: 'Target closed' });
  assert.deepEqual(await inspectModels(closed, { outDir: '' }), { error: 'Target closed', models: [] });
  const none = { evaluate: async () => [] };
  assert.deepEqual(await checkModels(none), { models: [] });
  assert.equal(await inspectModels(none, { outDir: '' }), null);
});

test('a model of hundreds of loose parts is told by the first of them and how many more there are', () => {
  const leaves = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => [
      `mesh ${i + 1}`,
      ball(0.05, [Math.sin(i * 7.1) * 9, 9 + Math.sin(i * 3.3) * 9, Math.cos(i * 5.7) * 9])
    ])
  );
  const tree = checkModel(model(leaves, { budget: 200000 }));
  assert.ok(tree.problems.length > 200, String(tree.problems.length));
  const text = modelLines({ models: [tree] }).join('\n');
  assert.ok(text.length < 3000, `${text.length} characters`);
  const told = text.split('\n')[1].split('; ');
  assert.match(told.pop(), /^and more like these: /);
  const more = [...text.matchAll(/(\d+) (?:loose|with a gap)/g)].reduce((sum, [, count]) => sum + Number(count), 0);
  assert.equal(told.length + more, tree.problems.length);
});

test('a page that closes ends the check of its models', async () => {
  // Hundreds of beads in a solid ball: many seconds of work, which no one waits for once the page is gone.
  const beads = Object.fromEntries(
    Array.from({ length: 400 }, (_, i) => [
      'bead ' + i,
      turned(arc(0.05, 0, Math.PI).toReversed(), {
        at: [Math.sin(i * 7.1) / 2, 1 + Math.sin(i * 3.3) / 2, Math.cos(i * 5.7) / 2],
        sides: 20
      })
    ])
  );
  const read = ['one', 'two', 'three', 'four'].map(slotId =>
    model({ ball: turned(arc(1, 0, Math.PI, 20).toReversed(), { sides: 40 }), ...beads }, { slotId })
  );
  const page = Object.assign(new EventEmitter(), {
    evaluate: async step => (step.name === 'readStandIns' ? read : null)
  });
  const started = performance.now();
  setTimeout(() => page.emit('close'), 300);
  assert.deepEqual(await checkModels(page), { models: [], error: 'the page closed while its models were checked' });
  assert.ok(performance.now() - started < 5000, 'the check does not go on without its page');
  assert.equal(page.listenerCount('close'), 0);
  assert.deepEqual(await checkModels(Object.assign(page, { evaluate: async () => [] })), { models: [] });
  assert.equal(page.listenerCount('close'), 0);
});

test('an agent is told what the models cost, what the kit noted and where to look, in few words', () => {
  const report = (slotId, more) => ({
    slotId,
    kit: null,
    count: 1,
    parts: 3,
    meshes: 3,
    triangles: 1200,
    size: [1, 1, 1],
    budget: 3000,
    problems: [],
    notes: [],
    ...more
  });
  const fault = { code: 'HIDDEN', parts: ['fur'], message: '`fur` lies inside `tail` where no side shows it' };
  const lines = modelLines({
    models: [
      report('fox', {
        triangles: 59752,
        budget: 18000,
        problems: [fault, fault, fault, { code: 'OVER_BUDGET', parts: [], message: '' }],
        notes: ['ball asked for detail 5 and was made with 4']
      }),
      report('crate', { count: 40, meshes: 1 }),
      report('ship', { file: true, meshes: 12, triangles: 30000, budget: 0 })
    ],
    omitted: ['sky'],
    reasons: { sky: 'its file had not loaded' },
    views: ['fox', 'crate'],
    large: { slotId: 'fox', file: path.join('out', 'views', 'fox-large.png') }
  });
  const text = lines.join('\n');
  assert.match(text, /not checked: `sky` \(its file had not loaded\)/);
  assert.match(text, /`fox`: `fur` lies inside `tail` where no side shows it \(3 such parts\)\./);
  assert.match(text, /from files, so only their cost was checked: `ship`/);
  assert.match(text, /`fox` 59,752 triangles, 3 draws; `crate` 1,200 triangles × 40 on the stage = 48,000, 40 draws/);
  assert.match(text, /`fox` \(59,752 of 18,000\).*`role` or `budget` \("role" "hero" for 18,000, "figure" for 8,000,/);
  assert.match(text, /`fox`: ball asked for detail 5 and was made with 4\./);
  assert.match(text, /`views\/fox-large\.png` is `fox` alone.*`views\/<slot>-front\.png` and `-back\.png`/);
  assert.doesNotMatch(text, /undefined|NaN|model3d\.ts/);
  assert.ok(text.length < 1800, `${text.length} characters`);
});
