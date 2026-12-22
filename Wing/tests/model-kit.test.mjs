// SPDX-License-Identifier: Apache-2.0
// Wing's modeling kit, the file a 3D game is given as src/kit/model3d.ts, and the check Wing makes of a game's models.
// The kit is run here as a game runs it, against the engine Wing serves: '@egret/3d' is the vendored build.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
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
const kit = await import(pathToFileURL(path.join(wingDir, 'server', 'kits', 'model3d.ts')).href);
const { checkModel, hullDistance, mergeAlike, modelLines, modelMeasure } = await import('../server/model-check.mjs');
const E = await import(engineUrl);

const close = (actual, expected, what, within = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} is not ${expected}`);

/** The volume a closed mesh holds: above 0 only when every face faces out. */
function volume(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = points.slice(i, i + 9);
    sum += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return sum / 6;
}

/** Every part a model was built of, as the kit keeps it for Wing's check. */
function built(kind) {
  kind.triangles;
  return globalThis.__wingModelKit.kinds.get(kind.kind);
}

/** The report Wing makes of a kit model, as a playtest reads it in the page. */
function checked(kind) {
  const entry = built(kind);
  return checkModel({
    slotId: kind.kind,
    kit: kind.kind,
    floats: entry.floats,
    budget: entry.budget,
    meshes: entry.meshes,
    parts: entry.parts.map(part => ({ ...part, positions: Array.from(part.positions) }))
  });
}

test('parts share a mesh by finish, including the defaults, and inspection retains the drawn finish', async () => {
  const worn = { roughness: 0.72, metallic: 0.54 };
  const kind = kit.defineModel('kit-finishes', m => {
    const collar = m.prism(0.3, 0.2, 0xd6a85e).material('metal', worn);
    m.copy(collar).material('metal', { metallic: 0.54, roughness: 0.72 });
    m.copy(collar).material('metal', { roughness: 0.21 });
    m.copy(collar).material('metal');
    m.prism(0.3, 0.2, 0xe2b968).material('metal', { roughness: 0.35, metallic: 0.8 });
    m.copy(collar).held();
    m.copy(collar).glow();
    m.copy(collar).material('matte', { roughness: 0.72, metallic: 0.54 });
    worn.roughness = 1;
  });
  const children = kind.object().children;
  const report = built(kind);
  assert.equal(children.length, 5, 'matching finishes across presets reuse a mesh');
  assert.equal(report.meshes, children.length);
  assert.equal(report.parts[7].material, 'matte', 'the review keeps the authored preset');
  assert.deepEqual(
    children.slice(0, 4).map(({ material }) => [material.roughness, material.metallic]),
    [
      [0.72, 0.54],
      [0.21, 0.8],
      [0.35, 0.8],
      [0.72, 0.54]
    ]
  );
  assert.equal(children[4].material.shading, 'unlit');
  assert.equal(children[0].material, kind.object().children[0].material);
  assert.deepEqual(report.parts[0].surface, { roughness: 0.72, metallic: 0.54 });
  assert.deepEqual(report.parts[3].surface, { roughness: 0.35, metallic: 0.8 });
  report.parts[0].surface.roughness = 0;
  assert.equal(children[0].material.roughness, 0.72);
  assert.equal(report.parts[5].surface.roughness, 0.72);
  assert.equal(await kind.paint(sheetPixels()), true);
  assert.equal(children[0].material.map, kind.painting.texture);
  assert.equal(children[0].material.roughness, 0.72);
  assert.equal(children[3].material.map, undefined, 'a held part keeps its own finish');
  for (const key of ['roughness', 'metallic']) {
    for (const value of [-0.1, 1.1, NaN, Infinity, '0.3']) {
      assert.throws(() => new kit.ModelBuilder().ball(1, 0).material('matte', { [key]: value }), new RegExp(key));
    }
  }
});

test('the rim follows setup, leaves other lights alone and stays off at low quality', () => {
  const scene = new E.Scene3D();
  const sun = scene.addChild(E.createDirectionalLight3D({ castShadow: true }));
  const renderer = { shadowsEnabled: true, toneMapping: 'none' };
  const game = { app: { renderer, quality: 'medium' }, scene, sun };
  const initial = { ...sun.shadow };
  const rim = { from: [4, 3, -6], color: 0x8acbff, intensity: 1.2 };
  kit.worldLook(game, { toneMapping: 'aces', shadowExtent: 8, shadowRadius: 1.5, rim });
  assert.equal(renderer.toneMapping, 'aces');
  assert.deepEqual(sun.shadow, { ...initial, extent: 8, radius: 1.5 });
  assert.equal(scene.numChildren, 2);
  const edge = scene.children[1];
  const expected = E.createDirectionalLight3D({ color: rim.color });
  expected.setPosition(...rim.from).lookAt(0, 0, 0);
  assert.equal(edge.castShadow, false);
  assert.equal(edge.intensity, 1.2);
  assert.deepEqual(edge.color, expected.color);
  expected.quaternion.forEach((value, i) => close(edge.quaternion[i], value, 'direction of the light'));
  kit.worldLook(game, { rim: { ...rim, from: [0, 0, 0] }, toneMapping: 'unknown' });
  assert.equal(renderer.toneMapping, 'aces');
  assert.equal(scene.children[1], edge);
  kit.worldLook(game, { rim: { ...rim, intensity: 8, color: 0xffffff }, shadowRadius: 10 });
  assert.equal(scene.numChildren, 2);
  assert.equal(edge.intensity, 4);
  assert.equal(sun.shadow.radius, 3);
  assert.deepEqual([...edge.color], [1, 1, 1]);
  scene.removeChild(edge);
  kit.worldLook(game, { rim });
  assert.equal(scene.children[1], edge, 'a restart removed the old light, setup restores one');
  kit.worldLook(game, { rim: false });
  assert.deepEqual(scene.children, [sun]);
  kit.worldLook(game, { rim });
  game.app.quality = 'low';
  renderer.shadowsEnabled = false;
  sun.shadow.cascades = 2;
  kit.worldLook(game, { rim, shadowExtent: 3 });
  assert.deepEqual(scene.children, [sun]);
  assert.equal(sun.shadow.extent, 8, 'cascaded coverage belongs to the game');
  assert.equal(renderer.shadowsEnabled, false);
});

test('a curved loft runs through its sections, closes its tips and keeps its surface when painted', async () => {
  const sections = [
    [0, 0, 0, 0, 0],
    [0.4, 1, -0.1, 0.5, 0.3],
    [0, 2, 0, 0, 0]
  ];
  const body = kit.defineModel('loft-body', m => m.loft(sections, 0x445566).material('metal').ground().name('shell'));
  assert.equal(body.triangles, 16 * (2 * 2 * 3 - 2));
  assert.deepEqual(checked(body).problems, []);
  const { positions, material } = built(body).parts[0];
  assert.equal(material, 'metal');
  assert.ok(volume(positions) > 0);
  const xs = new Map();
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1],
      x = positions[i];
    if (!xs.has(y)) xs.set(y, []);
    xs.get(y).push(x);
  }
  assert.equal(xs.size, 7);
  close(Math.max(...xs.get(1)) - Math.min(...xs.get(1)), 1, 'widest section');
  const middle = row => (Math.max(...row) + Math.min(...row)) / 2;
  close(middle(xs.get(1)) - middle(xs.get(0)), 0.4, 'curve follows section centres');
  const atThird = xs.get(Math.fround(1 / 3));
  assert.ok(middle(atThird) - middle(xs.get(0)) > 0.4 / 3, 'approaches the turn smoothly');
  const mesh = body.object().children[0];
  const normals = mesh.geometry.getAttribute('normal').data.slice();
  assert.deepEqual(built(body).parts[0].normals, normals, 'review keeps the game normals');
  assert.notEqual(built(body).parts[0].normals.buffer, mesh.geometry.getAttribute('normal').data.buffer);
  for (let i = 0; i < normals.length; i += 3) close(Math.hypot(...normals.slice(i, i + 3)), 1, 'unit normal');
  assert.equal(await body.paint(sheetPixels()), true);
  const uvs = mesh.geometry.getAttribute('uv').data;
  assert.equal(uvs.length, body.triangles * 6);
  assert.ok(uvs.every(Number.isFinite));
  assert.deepEqual(mesh.geometry.getAttribute('normal').data, normals);
  assert.ok(mesh.material.metallic > 0.5);
});

test('the smooth side joins at the seam, the caps stay flat and an adjacent part keeps its own normals', () => {
  const sections = [
    [0, 0, 0, 1, 1],
    [0, 2, 0, 1, 1]
  ];
  const rim = kit.defineModel('loft-rim', m => {
    const wall = m.loft(sections, 0x808080, { sides: 8, steps: 1 }).smooth(180).ground();
    m.copy(wall).move(0, 2, 0).smooth(20);
  });
  const geometry = rim.object().children[0].geometry;
  const pos = geometry.getAttribute('position').data;
  const normal = geometry.getAttribute('normal').data;
  for (let i = 0; i < 16 * 9; i += 3) {
    close(normal[i], pos[i], 'radial X');
    close(normal[i + 1], 0, 'no cap in side');
    close(normal[i + 2], pos[i + 2], 'radial Z');
  }
  for (let i = 16 * 9; i < 32 * 9; i += 3) close(normal[i + 1], pos[i + 1] === 0 ? -1 : 1, 'cap faces out');
  for (let i = 32 * 9; i < 48 * 9; i += 9) {
    assert.deepEqual(normal.slice(i, i + 3), normal.slice(i + 3, i + 6));
    assert.deepEqual(normal.slice(i, i + 3), normal.slice(i + 6, i + 9));
  }
  const flat = kit.defineModel('loft-flat', m =>
    m.loft(sections, 0, { sides: 8, steps: 1, smooth: false, caps: false })
  );
  assert.equal(flat.triangles, 16);
  assert.equal(built(flat).parts[0].normals, undefined, 'flat parts keep the earlier snapshot format');
  const faceNormals = flat.object().children[0].geometry.getAttribute('normal').data;
  for (let i = 0; i < faceNormals.length; i++) close(normal[32 * 9 + i], faceNormals[i], '20° crease stays flat');
});

test('smoothing is opt-in for older parts and uses the final transformed geometry', () => {
  const normals = k => k.object().children[0].geometry.getAttribute('normal').data;
  const shape = m => m.box(2, 2, 2, 0).scale(2, 1, 3).turn(0, 90, 0);
  const box = kit.defineModel('box-default', shape);
  const hard = kit.defineModel('box-hard', m => shape(m).smooth());
  const round = kit.defineModel('box-soft', m => shape(m).smooth(100));
  const original = normals(box),
    sharp = normals(hard);
  for (let i = 0; i < original.length; i++) close(sharp[i], original[i], '90° edge stays hard');
  const positions = round.object().children[0].geometry.getAttribute('position').data;
  const softened = normals(round);
  for (let i = 0; i < softened.length; i++)
    close(softened[i], Math.sign(positions[i]) / Math.sqrt(3), 'angle weighted corner');
  const m = new kit.ModelBuilder();
  assert.throws(() => shape(m).smooth(181), /smooth/);
  assert.throws(() => shape(m).smooth(NaN), /smooth/);
});

test('loft counts triangles before building, bounds sampling, and leaves the model budget advisory', () => {
  const m = new kit.ModelBuilder(),
    rows = [
      [0, 0, 0, 1, 1],
      [0, 1, 0, 1, 1]
    ];
  for (const bad of [
    [],
    [rows[0]],
    rows.slice().reverse(),
    [rows[0], rows[0]],
    [[0, 0, 0, 1, 0], rows[1]],
    [
      [0, 0, 0, 0, 0],
      [0, 1, 0, 0, 0]
    ],
    [
      [0, 0, 0, 0, 0],
      [0, 1, 0, 0, 0],
      [0, 2, 0, 1, 1]
    ],
    [[NaN, 0, 0, 1, 1], rows[1]],
    [[1], rows[1]],
    Array.from({ length: 33 }, (_, y) => [0, y, 0, 1, 1])
  ])
    assert.throws(() => m.loft(bad, 0), /loft/);
  for (const options of [
    { steps: 0 },
    { steps: 9 },
    { sides: 2 },
    { sides: 49 },
    { sides: 4.5 },
    { budget: 8193 },
    { budget: 0 },
    { caps: 'no' },
    { smooth: 1 }
  ])
    assert.throws(() => m.loft(rows, 0, options), /loft/);
  assert.throws(() => m.loft(rows, 0, { budget: 127 }), /128.*127/);
  assert.throws(
    () =>
      m.loft(
        Array.from({ length: 32 }, (_, y) => [0, y, 0, 1, 1]),
        0,
        { sides: 48, steps: 8 }
      ),
    /8192/
  );
  assert.equal(m.partsOf().length, 0);
  const model = kit.defineModel('loft-budget', b => b.loft(rows, 0, { budget: 128 }).ground(), { budget: 127 });
  assert.equal(model.triangles, 128);
  assert.ok(checked(model).problems.some(p => p.code === 'OVER_BUDGET'));
});

test('every part the kit makes is closed, faces out and has the size asked for', () => {
  const m = new kit.ModelBuilder();
  const parts = {
    box: m.box(1, 2, 3, 0xffffff),
    bevelled: m.box(1, 1, 1, 0xffffff, { bevel: 0.1 }),
    prism: m.prism(0.5, 1, 0xffffff, 8),
    taper: m.taper(0.5, 0.25, 1, 0xffffff),
    cone: m.cone(0.5, 1, 0xffffff, 4),
    ball: m.ball(0.5, 0xffffff),
    dome: m.dome(0.5, 0xffffff),
    wedge: m.wedge(1, 0.5, 1, 0xffffff),
    ramp: m.wedge(1, 0.5, 1, 0xffffff, { ridge: 'back' }),
    limb: m.limb([0, 0, 0], [0.3, 1, 0.2], 0.1, 0xffffff, { end: 0.05 }),
    down: m.limb([0, 1, 0], [0, 0, 0], 0.1, 0xffffff),
    lathe: m.lathe(
      [
        [0, 0],
        [0.4, 0],
        [0.3, 0.5],
        [0.45, 1],
        [0, 1]
      ],
      0xffffff
    ),
    extrude: m.extrude(
      [
        [0, 0],
        [1, 0],
        [1, 0.2],
        [0.2, 0.2],
        [0.2, 1],
        [0, 1]
      ],
      0.1,
      0xffffff
    )
  };
  for (const [name, piece] of Object.entries(parts)) {
    const [part] = piece.partsOf();
    assert.ok(volume(part.points) > 0, `${name} faces out`);
  }
  close(volume(parts.box.partsOf()[0].points), 6, 'box volume');
  // Twelve edges cut off as prisms, and at each corner all but a sixth of the little cube left there.
  close(
    volume(parts.bevelled.partsOf()[0].points),
    1 - 12 * ((0.1 * 0.1) / 2) * 0.8 - 8 * (5 / 6) * 0.1 ** 3,
    'bevelled'
  );
  // A ball of 80 faces lies within the sphere of its radius, a little smaller.
  const share = volume(parts.ball.partsOf()[0].points) / ((4 / 3) * Math.PI * 0.125);
  assert.ok(share > 0.8 && share < 1, `the ball holds ${share} of its sphere`);
  // An L made of six corners keeps its notch: its area is that of the L, not of its hull.
  close(volume(parts.extrude.partsOf()[0].points), (0.2 + 0.8 * 0.2) * 0.1, 'extruded L');
  assert.deepEqual([parts.box.width, parts.box.height, parts.box.depth], [1, 2, 3]);
  assert.deepEqual(parts.box.middle, [0, 0, 0]);
  // Made where it is: a limb from one point to another.
  const ends = parts.limb.box;
  close(ends.min[1], 0, 'limb starts at its point', 0.11);
  close(ends.max[1], 1, 'limb ends at its point', 0.11);
  close(parts.down.bottom, 0, 'a limb pointing down', 1e-9);
});

test('a part is placed against another, not at a guess', () => {
  const m = new kit.ModelBuilder();
  const base = m.box(2, 0.5, 2, 0xffffff).ground();
  assert.equal(base.bottom, 0);
  const post = m.prism(0.2, 1, 0xffffff).on(base, { x: 0.5 });
  close(post.bottom, 0.5, 'on the top');
  close(post.middle[0], 0.5, 'moved by the offset');
  close(post.middle[2], 0, 'in the middle otherwise');
  const lamp = m.ball(0.2, 0xffffff).on(post).sink();
  close(lamp.bottom, post.top - lamp.height * 0.2, 'pressed in by a fifth of itself');
  const sign = m.box(0.5, 0.3, 0.05, 0xffffff).beside(base, 'front', { y: 0.1 });
  close(sign.box.min[2], 1, 'against the front face');
  close(sign.middle[1], base.middle[1] + 0.1, 'level with it, moved by the offset');
  const shelf = m.box(0.4, 0.1, 0.4, 0xffffff).beside(post, 'left');
  close(shelf.box.max[0], post.box.min[0], 'against the left side');
  const roof = m.cone(1, 0.5, 0xffffff).under(m.box(1, 1, 1, 0xffffff).at(0, 3, 0));
  close(roof.top, 2.5, 'under');
  m.box(0.1, 0.1, 0.1, 0xffffff).alignTo(base, 'x', 'max');
  const turned = m.box(1, 2, 3, 0xffffff).turn(0, 90, 0);
  close(turned.width, 3, 'turned about y');
  close(turned.depth, 1, 'turned about y');
  const mirrored = m.box(1, 1, 1, 0xffffff).scale(-1, 1, 1);
  assert.ok(volume(mirrored.partsOf()[0].points) > 0, 'a mirroring scale keeps its faces out');
});

test('mirrors, rings and rows repeat a part without copying numbers', () => {
  const m = new kit.ModelBuilder();
  const arm = m.limb([0.3, 1, 0], [0.6, 0.5, 0.1], 0.08, 0xffffff).name('arm');
  const other = m.mirror('x', arm);
  close(other.middle[0], -arm.middle[0], 'mirrored across x = 0');
  assert.equal(other.partsOf()[0].name, 'arm');
  assert.ok(volume(other.partsOf()[0].points) > 0, 'the mirror faces out');
  const merlons = m.ring(8, 1, () => m.box(0.2, 0.2, 0.2, 0xffffff).at(0, 2, 0));
  assert.equal(merlons.partsOf().length, 8);
  // Each turned to face out: the two at the sides reach 1 + 0.1 out, as wide as they are deep.
  close(merlons.width, 2.2, 'eight round a ring of 1');
  close(merlons.middle[1], 2, 'at the height they were made');
  const planks = m.row(5, [0.3, 0, 0], () => m.box(0.25, 0.05, 1, 0xffffff));
  close(planks.middle[0], 0, 'a row about where it was made');
  close(planks.width, 1.2 + 0.25, 'five 0.3 apart');
  const arms = m.group(arm, other).move(0, 0.5, 0).name('arms');
  assert.deepEqual(
    arms.partsOf().map(part => part.name),
    ['arms', 'arms']
  );
});

test('a kind is built once, as one mesh every thing of it shares, with its glowing parts apart', () => {
  let builds = 0;
  const lantern = kit.defineModel('test-lantern', m => {
    builds++;
    const post = m.prism(0.08, 1.2, 0x5b4a3a).ground().name('post');
    m.box(0.3, 0.3, 0.3, 0xffd27a).on(post).glow().name('light');
  });
  const a = lantern.object();
  const b = lantern.object();
  assert.equal(builds, 1);
  assert.equal(a.name, 'model3d:test-lantern');
  assert.equal(a.children.length, 2, 'one solid mesh and one that glows');
  assert.equal(a.children[0].geometry, b.children[0].geometry);
  assert.equal(a.children[0].material, b.children[0].material);
  assert.ok(a.children[0].material.vertexColors);
  assert.equal(a.children[1].material.shading, 'unlit');
  assert.ok(a.children[0].geometry.getAttribute('color'));
  assert.equal(
    lantern.triangles,
    built(lantern).parts.reduce((sum, part) => sum + part.positions.length / 9, 0)
  );
  close(lantern.size[1], 1.5, 'its height');
  assert.ok(E.Object3D && a instanceof E.Object3D, 'an object of the engine Wing serves');
  assert.deepEqual(
    built(lantern).parts.map(part => [part.name, part.glow]),
    [
      ['post', false],
      ['light', true]
    ]
  );
});

test('a sound kit model has nothing for Wing to say; a loose, sunk or hidden part is named with its fix', () => {
  const sound = kit.defineModel('test-tower', m => {
    const plinth = m.prism(0.55, 0.3, 0x8d9099, 8).ground().name('plinth');
    const shaft = m.taper(0.38, 0.28, 1.3, 0x8d9099).on(plinth).name('shaft');
    const deck = m.prism(0.5, 0.12, 0x7a5236).on(shaft).name('deck');
    m.ring(6, 0.42, () => m.box(0.12, 0.16, 0.12, 0x8d9099).on(deck).name('merlon'));
    m.ball(0.12, 0xffd27a).on(deck).sink().name('light').glow();
  });
  assert.deepEqual(checked(sound).problems, []);

  const loose = kit.defineModel('test-loose', m => {
    const body = m.box(1, 1, 1, 0xffffff).ground().name('body');
    m.ball(0.3, 0xffffff).on(body, { y: 0.3 }).name('head');
    m.box(0.2, 0.2, 0.2, 0xffffff).at(0, 0.5, 0).name('heart');
  });
  const report = checked(loose);
  assert.deepEqual(
    report.problems.map(problem => [problem.code, problem.parts]),
    [
      ['FLOATING', ['head']],
      ['HIDDEN', ['heart']]
    ]
  );
  assert.match(report.problems[0].message, /`head` floats 0\.3 away from `body`.*`\.on\(\)`/);

  const sunk = kit.defineModel('test-sunk', m => {
    m.box(1, 1, 1, 0xffffff).name('crate');
  });
  assert.match(checked(sunk).problems[0].message, /0\.5 below its base.*`\.ground\(\)`/);
  const flying = kit.defineModel('test-flying', m => m.ball(0.5, 0xffffff).at(0, 3, 0).name('wisp'), { floats: true });
  assert.deepEqual(checked(flying).problems, []);
  const halo = kit.defineModel('test-halo', m => {
    const head = m.ball(0.3, 0xffffff).ground().name('head');
    m.prism(0.3, 0.02, 0xffd27a, 12).on(head, { y: 0.2 }).apart().name('halo');
  });
  assert.deepEqual(checked(halo).problems, [], 'a part meant to float is not called loose');
  const heavy = kit.defineModel('test-heavy', m => m.ball(1, 0xffffff, 2).ground(), { budget: 100 });
  assert.equal(checked(heavy).problems[0].code, 'OVER_BUDGET');
});

test('the two models the kit shows the agent at its top are sound, and a kind is defined once by its name', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(path.join(wingDir, 'server', 'kits', 'model3d.ts'), 'utf8');
  // The examples as the file's comment gives them, run as they are written.
  const example = source
    .split('\n')
    .filter(line => line.startsWith('//   '))
    .map(line => line.slice(5))
    .join('\n')
    .replace(/: number/g, '');
  const tower = /export const arrowTower = ([\s\S]*?\n\}\));/.exec(example)?.[1];
  const soldier = /export const soldier = ([\s\S]*?\n\}\));/.exec(example)?.[1];
  assert.ok(tower && soldier, 'the comment holds both examples');
  const defineModel = kit.defineModel;
  const arrowTower = new Function('defineModel', `return ${tower};`)(defineModel);
  const makeSoldier = new Function('defineModel', `return ${soldier};`)(defineModel);
  assert.deepEqual(checked(arrowTower).problems, []);
  const blue = makeSoldier(0, 0x3a6ea5);
  assert.deepEqual(checked(blue).problems, []);
  close(blue.size[1], 1.4, 'a soldier about as tall as asked', 0.15);
  assert.equal(makeSoldier(0, 0x3a6ea5), blue, 'the same kind, however often its definition runs');
  assert.notEqual(makeSoldier(1, 0xa53a3a), blue);
});

test('a 3D game is given the kit, and every model of the 3D skeletons is sound', async t => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const { prepareStudioWorkspace, STUDIO_DIR } = await import('../server/game-studio.mjs');
  const { MODEL_KIT_FILE, modelKitSource, writeModelKit } = await import('../server/model-kit.mjs');
  const made = [];
  const samples = {
    action3d: models => [models.heroModel, models.foeModel(false), models.foeModel(true)],
    strategy3d: models => [models.cityModel, models.soldierModel(0xd9534f), models.soldierModel(0x4a90d9)],
    driving3d: models => [models.carModel],
    shooter3d: models => [models.foeModel(0x8d6e63), models.foeModel(0x37474f)]
  };
  for (const [name, kinds] of Object.entries(samples)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-kit-${name}-`));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const { task } = prepareStudioWorkspace({ dir, mode: '3d', brief: name, skeleton: name });
    assert.equal(fs.readFileSync(path.join(dir, MODEL_KIT_FILE), 'utf8'), modelKitSource(), name);
    // Its model is the slot's: exported into a .glb for the slot, it had been frozen and hidden from the check.
    assert.match(task, /\.wing\/studio\/art\.md/, name);
    const art = fs.readFileSync(path.join(dir, STUDIO_DIR, 'art.md'), 'utf8');
    assert.match(art, /Do not export it to a\s+`\.glb` for its own slot/, name);
    assert.match(art, /kit has `loft` and `smooth` before using them/, name);
    const models = await import(pathToFileURL(path.join(dir, 'src', 'models.ts')).href);
    for (const kind of kinds(models)) {
      made.push(kind.kind);
      assert.deepEqual(checked(kind).problems, [], `${name}: ${kind.kind}`);
      assert.ok(kind.triangles < 3000, `${name}: ${kind.kind} keeps to its budget`);
    }
  }
  assert.equal(new Set(made).size, made.length, 'each look is a kind of its own');
  // The car faces the way the road drives it, −z: its lamps are at the back of its box as built.
  const car = globalThis.__wingModelKit.kinds.get('car');
  const lamps = car.parts
    .filter(part => part.name === 'lamp')
    .flatMap(part => Array.from(part.positions).filter((_, i) => i % 3 === 2));
  assert.ok(Math.max(...lamps) < 0, 'the lamps face −z');

  // A 2D game gets none; a game whose kit the agent changed keeps it; Wing writes it again when it is gone.
  const flat = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-kit-2d-'));
  t.after(() => fs.rmSync(flat, { recursive: true, force: true }));
  assert.equal(writeModelKit(flat, { mode: '2d' }), false);
  assert.equal(fs.existsSync(path.join(flat, MODEL_KIT_FILE)), false);
  assert.equal(writeModelKit(flat, { mode: '3d' }), true);
  fs.writeFileSync(path.join(flat, MODEL_KIT_FILE), "// the game's own\n");
  assert.equal(writeModelKit(flat, { mode: '3d' }), false);
  assert.equal(fs.readFileSync(path.join(flat, MODEL_KIT_FILE), 'utf8'), "// the game's own\n");
});

test('Kitewake keeps eight distinct riders, both karts and the race scenery within the modelling budgets', async () => {
  const game = path.join(wingDir, 'games', 'kitewake', 'src');
  const load = name => import(pathToFileURL(path.join(game, name + '.ts')).href);
  const models = await load('models');
  const festival = await load('festival-models');
  const banks = await load('banks');
  const landmarks = await load('dusk-landmarks');
  const ids = ['sui', 'yan', 'lin', 'tong', 'xiu', 'ge', 'lu', 'cen'];
  assert.deepEqual(new Set(Object.keys(festival.paperCuts)), new Set(ids));
  const riders = ids.map(models.driverModel);
  const figures = [
    models.carModel,
    models.ferryModel,
    models.steerWheelModel,
    models.rearWheelModel(false),
    models.rearWheelModel(true),
    models.plainModel,
    models.finModel,
    models.braceModel,
    models.wheelTally,
    models.foldedModel,
    ...riders,
    ...ids.flatMap(id => [
      models.personalLivery(id),
      models.foldedSail(id, false),
      models.foldedSail(id, true),
      festival.openSail(id, false),
      festival.openSail(id, true)
    ]),
    models.gateModel,
    models.firGate,
    models.lanternGate,
    models.shedModel,
    models.dockModel,
    models.firModel,
    models.willowModel,
    ...Object.values(landmarks),
    festival.forkFlag,
    festival.reedClump,
    ...['basket', 'rack', 'fence'].map(festival.barrierModel),
    banks.bankCloth,
    banks.bankGesture(false),
    banks.bankGesture(true)
  ];
  assert.equal(new Set(figures.map(model => model.kind)).size, figures.length);
  for (const figure of figures) {
    assert.deepEqual(
      checked(figure).problems.map(problem => problem.message),
      [],
      figure.kind
    );
    assert.ok(figure.triangles > 0 && figure.triangles <= 3000, figure.kind);
  }
  // Compare the meshes themselves so that palette swaps alone cannot satisfy the roster.
  const geometry = riders.map(rider => {
    const hash = createHash('sha256');
    for (const part of built(rider).parts) hash.update(Float32Array.from(part.positions));
    return hash.digest('hex');
  });
  assert.equal(new Set(geometry).size, ids.length);
  for (const batch of [banks.bankCloth, banks.bankGesture(false), banks.bankGesture(true)])
    assert.equal(built(batch).meshes, 1, batch.kind);
});

test('Kitewake restores all batches together when a camera cut uncovers a stand without a time step', async () => {
  const root = path.join(wingDir, 'games', 'kitewake');
  const load = file => import(pathToFileURL(path.join(root, file)).href);
  const { initialize } = await load('src/session.ts');
  const { buildCourse } = await load('src/course.ts');
  const { createBanks } = await load('src/banks.ts');
  const { data, tables, tuning } = await load('tests/content.ts');
  const nodes = new Set();
  const wing = {
    table: (_, value) => value,
    save: { get: (_, value) => value },
    progress: { configure() {}, load: () => null },
    slot3d: (_, options) => options.fallback()
  };
  const game = {
    add(root) {
      const node = { root };
      nodes.add(node);
      return node;
    },
    remove(node) {
      nodes.delete(node);
    },
    reducedMotion: false
  };
  initialize(wing, { tables, tuning });
  const matrices = batch =>
    Array.from({ length: batch.count }, (_, i) => batch.instanceMatrices.slice(i * 16, i * 16 + 16).toString());
  for (const track of data.tracks) {
    const banks = createBanks(game, wing, buildCourse(track), () => 0);
    try {
      const stand = [...nodes].find(node => node.root.children.length === 3);
      assert.ok(stand, track.id);
      const [robes, fans, wavers] = stand.root.children;
      const point = { x: stand.x, y: stand.y + 1, z: stand.z };
      for (const reduced of [false, true]) {
        game.reducedMotion = reduced;
        banks.clearView(point, [point], 0, point);
        assert.equal(Math.hypot(...robes.instanceMatrices.slice(0, 3)), 0, track.id);
        banks.clearView({ x: 654, y: 1, z: 789 }, [], 0, point);
        assert.ok(Math.hypot(...robes.instanceMatrices.slice(0, 3)) > 0, track.id);
        assert.deepEqual(matrices(robes).sort(), [...matrices(fans), ...matrices(wavers)].sort());
      }
    } finally {
      banks.dispose();
    }
    assert.equal(nodes.size, 0);
  }
});

test("Echoes Beneath Ice's seven figures are sound, those a playtest seldom reaches too", async () => {
  // A playtest checks the figures on the stage while it plays. Echoes Beneath Ice meets its later guardians only deep
  // in a run, and three of them were changed with cracks and hidden parts that no playtest reached: each figure is
  // checked here as a playtest would check it.
  const game = path.join(wingDir, 'games', 'echoes-beneath-ice', 'src');
  const models = await import(pathToFileURL(path.join(game, 'models.ts')).href);
  const guardians = await import(pathToFileURL(path.join(game, 'guardians.ts')).href);
  const figures = [models.heroModel, models.poleModel, ...Object.values(guardians.guardianModels)];
  assert.deepEqual(
    figures.map(kind => kind.kind),
    ['hero', 'boss-pole', 'boss-heron', 'boss-winch', 'boss-cup', 'boss-eave', 'boss-bell']
  );
  for (const kind of figures)
    assert.deepEqual(
      checked(kind).problems.map(problem => problem.message),
      [],
      kind.kind
    );
});

test('Echoes Beneath Ice attaches every carved part to a moving rig and keeps the shoreline in budget', async () => {
  const game = path.join(wingDir, 'games', 'echoes-beneath-ice', 'src');
  const fromGame = name => import(pathToFileURL(path.join(game, name + '.ts')).href);
  const { heroModel, poleModel, carving, pivots } = await fromGame('models');
  const { guardianModels } = await fromGame('guardians');
  const { figureBones } = await fromGame('rig');
  const { createGuardianMotion } = await fromGame('guardianMotion');
  const { createTravellerMotion } = await fromGame('travellerMotion');
  const { landmarkModels } = await fromGame('scenery');
  const { shoreModel, pineModel, plumModel } = await fromGame('shoreline');
  const scenery = [...Object.values(landmarkModels), shoreModel, pineModel, plumModel];
  assert.equal(new Set(scenery.map(model => model.kind)).size, 12);
  for (const model of scenery) {
    assert.deepEqual(checked(model).problems, [], model.kind);
    assert.ok(model.triangles <= 3000 && built(model).meshes <= 3, model.kind);
  }
  for (const [id, model] of Object.entries({ hero: heroModel, pole: poleModel, ...guardianModels })) {
    assert.ok(model.triangles > 0 && model.triangles <= 3000, id);
    const bones = new Map();
    for (const [joint, { parent, at }] of figureBones(id)) {
      assert.ok(!parent || bones.has(parent), id + ' / ' + joint);
      assert.ok(at.length === 3 && at.every(Number.isFinite));
      bones.set(joint, new E.Bone3D());
    }
    const attached = new Set(carving[id].map(part => part.name.split('/')[0]));
    assert.deepEqual(attached, new Set(bones.keys()), id);
    const animate = (id === 'hero' || id === 'pole' ? createTravellerMotion : createGuardianMotion)(id, bones);
    const secondary = new Set([...bones.keys()].filter(joint => !Object.hasOwn(pivots, joint)));
    assert.ok(secondary.size >= 2, id);
    let time = 0;
    for (const pose of ['idle', 'walk', 'light', 'hit']) {
      for (let step = 0; step < 12; step++) {
        for (const bone of bones.values()) bone.setQuaternion(0, 0, 0, 1);
        time += 1 / 60;
        animate(pose, step / 12, time, 1 / 60, { forward: 2, side: 0.5 }, 0.5);
        for (const [joint, bone] of bones) {
          close(Math.hypot(...bone.quaternion), 1, id + ' / ' + joint);
          if (Math.abs(bone.quaternion[3]) < 0.999999) secondary.delete(joint);
        }
      }
    }
    assert.deepEqual([...secondary], [], id);
  }
});

test("a playtest checks the game's models as it plays and shows them in a sheet", {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the game in Chromium'
}, async t => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const { prepareStudioWorkspace } = await import('../server/game-studio.mjs');
  const { createWingServer } = await import('../server/index.mjs');
  const { describePlaytest, playtestGame } = await import('../server/playtest.mjs');
  const { decodePngToRgba } = await import('../server/atlas-baker.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-playtest-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const id = 'lanterns';
  const dir = path.join(gamesRoot, id);
  prepareStudioWorkspace({ dir, mode: '3d', brief: id });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '3d', width: 960, height: 540, revision: 1 })
  );
  fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    [
      "import { wingPlay3d } from '@egret/wing/runtime';",
      "import { defineModel, worldLook } from './kit/model3d.ts';",
      // A lantern whose light floats above its post, and a heap of stones that is ten meshes.
      "const lantern = defineModel('lantern', m => {",
      "  const post = m.loft([[0,0,0,.09,.09],[.02,.5,0,.05,.05],[0,1.2,0,.08,.08]], 0x5b4a3a).ground().name('post');",
      "  post.material('metal', { roughness: 0.39, metallic: 0.6 });",
      "  m.box(0.3, 0.3, 0.3, 0xffd27a).on(post, { y: 0.4 }).glow().name('light');",
      '});',
      'await wingPlay3d({',
      '  width: 960,',
      '  height: 540,',
      '  setup(game, wing) {',
      "    worldLook(game, { toneMapping: 'aces', shadowExtent: 8, rim: { from: [4, 3, -6], color: 0x8acbff, intensity: 1.2 } });",
      '    game.ground(20, 0x6b8f4e);',
      "    wing.slot3d('lantern', { fallback: () => lantern.add(game, { x: -2 }) });",
      "    wing.slot3d('stones', {",
      '      fallback: () =>',
      '        game.group(Array.from({ length: 10 }, (_, i) => game.box(0.3, 0.3, 0.3, 0x888888, { x: i * 0.3, y: 0.15 })))',
      '    });',
      '  },',
      '  update(seconds, game, wing) {',
      "    wing.state({ outcome: 'playing' });",
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: path.join(home, 'playtest'),
    autoplaySeconds: 3,
    // Both slots given as figures: the kit's model has its pose drawn, the heap of meshes has none.
    figures: ['lantern', 'stones']
  });
  assert.equal(seen.bootError, '');
  assert.deepEqual(seen.errors, []);
  assert.deepEqual(seen.autoplay.models.poses, [
    { slotId: 'lantern', file: path.join(home, 'playtest', 'views', 'lantern-pose.png'), sheet: 'none' }
  ]);
  assert.equal(decodePngToRgba(fs.readFileSync(seen.autoplay.models.poses[0].file)).width, 1280);
  const models = seen.autoplay.models.models;
  const lanternReport = models.find(model => model.slotId === 'lantern');
  assert.equal(lanternReport.kit, 'lantern');
  assert.deepEqual(
    lanternReport.problems.map(problem => [problem.code, problem.parts]),
    [['FLOATING', ['light']]]
  );
  const stones = models.find(model => model.slotId === 'stones');
  assert.equal(stones.meshes, 10);
  assert.deepEqual(
    stones.problems.map(problem => problem.code),
    ['MANY_MESHES']
  );
  // The sheet is among the pictures, before the walk through the screens, drawn: more than a few colours.
  const sheet = seen.shots.find(shot => shot.name === '6-models.png');
  assert.ok(sheet, seen.shots.map(shot => shot.name).join(', '));
  const picture = decodePngToRgba(fs.readFileSync(sheet.file));
  const colours = new Set();
  for (let at = 0; at < picture.rgba.length; at += 4 * 7)
    colours.add((picture.rgba[at] >> 3) * 1024 + (picture.rgba[at + 1] >> 3) * 32 + (picture.rgba[at + 2] >> 3));
  assert.ok(colours.size > 20, `the sheet draws the models (${colours.size} colours)`);
  // The front and the back of each, which a 3D service's tool makes a finished model from.
  for (const side of ['front', 'back']) {
    const view = decodePngToRgba(fs.readFileSync(path.join(home, 'playtest', 'views', `lantern-${side}.png`)));
    assert.equal(view.width, 512, side);
  }
  const told = describePlaytest(seen);
  assert.match(told, /6-models\.png: the game's models as it builds them in code/);
  assert.match(told, /`lantern`: `light` floats 0\.4 away from `post`/);
  assert.match(told, /`stones` \(10 meshes × 1\)/);
  assert.match(told, /no model sheet yet, in the folder of 6-models\.png: `lantern` \(`views\/lantern-pose\.png`\)\./);
});

/**
 * A model sheet: three figures side by side on grey, the front red, the left side green and the back blue, each a
 * rectangle from `top` to `bottom`, across the columns given.
 */
function sheetPixels({
  width = 300,
  height = 200,
  front = [30, 80],
  side = [130, 160],
  back = [210, 260],
  top = 20,
  bottom = 180
} = {}) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([200, 200, 200, 255], i * 4);
  for (const [[x0, x1], rgb] of [
    [front, [220, 30, 30]],
    [side, [30, 200, 30]],
    [back, [30, 30, 220]]
  ])
    for (let y = top; y < bottom; y++) for (let x = x0; x < x1; x++) data.set([...rgb, 255], (y * width + x) * 4);
  return { width, height, data };
}

/** The colour a painted kind's picture has where a triangle's first corner is laid. */
function sampled(kind, points) {
  const uv = kind.painting.uvs(points);
  const { width, height, data } = kind.painting.texture.source;
  const at = (Math.floor(uv[1] * height) * width + Math.floor(uv[0] * width)) * 4;
  return Array.from(data.slice(at, at + 3));
}

test('a model painted from its sheet takes each view on the faces turned to it, and what it holds keeps its colours', async () => {
  const figure = kit.defineModel('sheet-figure', m => {
    const body = m.box(0.5, 1.6, 0.3, 0x888888).ground().name('body');
    m.box(0.05, 1.2, 0.05, 0x553311).beside(body, 'right').held().name('staff');
  });
  assert.equal(figure.painting, undefined, 'nothing is painted before the sheet is read');
  const painting = figure.paint(sheetPixels());
  assert.equal(figure.paint(sheetPixels()), painting, 'a kind is painted from one sheet');
  assert.equal(await painting, true);
  const [body, staff] = figure.object().children;
  assert.ok(body.geometry.getAttribute('uv'), 'the painted mesh has texture coordinates');
  assert.equal(body.material.map, figure.painting.texture);
  assert.equal(staff.geometry.getAttribute('uv'), undefined, 'what is held is not painted');
  assert.equal(staff.material.map, undefined);
  // The drawing carries the colour: the painted mesh keeps only its light, grey, darker at its foot.
  const light = body.geometry.getAttribute('color').data;
  let lowest = 1;
  for (let i = 0; i < light.length; i += 3) {
    close(light[i], light[i + 1], 'grey');
    close(light[i], light[i + 2], 'grey');
    lowest = Math.min(lowest, light[i]);
  }
  assert.ok(lowest < 0.9, 'the foot is darker');
  // A face takes the view it is turned to: the front red, either side the left side's green, the back blue.
  assert.deepEqual(sampled(figure, [-0.1, 0.6, 0.15, 0.1, 0.6, 0.15, 0, 1, 0.15]), [220, 30, 30]);
  assert.deepEqual(sampled(figure, [0.25, 0.6, 0.1, 0.25, 0.6, -0.1, 0.25, 1, 0]), [30, 200, 30]);
  assert.deepEqual(sampled(figure, [-0.25, 0.6, -0.1, -0.25, 0.6, 0.1, -0.25, 1, 0]), [30, 200, 30]);
  assert.deepEqual(sampled(figure, [0.1, 0.6, -0.15, -0.1, 0.6, -0.15, 0, 1, -0.15]), [30, 30, 220]);
  // A face past the figure's outline takes the colour nearest it, not the background's.
  assert.deepEqual(sampled(figure, [0.6, 0.6, 0.15, 0.8, 0.6, 0.15, 0.7, 1, 0.15]), [220, 30, 30]);
  // A face turned up, met squarely by no view, is one colour: its three corners share a coordinate.
  const flat = figure.painting.uvs([-0.2, 1.6, 0.1, 0.2, 1.6, 0.1, 0, 1.6, -0.1]);
  assert.deepEqual([flat[0], flat[1]], [flat[2], flat[3]]);
  // The kit keeps the sheet's figures for Wing's check, and which parts are held.
  const entry = globalThis.__wingModelKit.kinds.get('sheet-figure');
  assert.deepEqual(Object.keys(entry.sheet.views), ['front', 'side', 'back']);
  assert.equal(entry.sheet.views.side.box.x1 - entry.sheet.views.side.box.x0 + 1, 30, 'the side figure is 30 wide');
  assert.deepEqual(
    entry.parts.filter(part => part.held).map(part => part.name),
    ['staff']
  );
  // And its picture and how corners lie on it, for Wing to draw the painted figure among the game's models.
  assert.equal(entry.painting.uvs, figure.painting.uvs);
  const source = figure.painting.texture.source;
  assert.deepEqual(
    [entry.painting.atlas.width, entry.painting.atlas.height, entry.painting.atlas.data.length],
    [source.width, source.height, source.data.length]
  );
});

test('a sheet that is not three figures paints nothing and says why', async () => {
  const plain = kit.defineModel('sheet-plain', m => {
    m.box(1, 1, 1, 0xffffff).ground().name('crate');
  });
  const warned = [];
  const warn = console.warn;
  console.warn = text => warned.push(text);
  try {
    assert.equal(await plain.paint(sheetPixels({ side: [0, 0], back: [0, 0] })), false);
  } finally {
    console.warn = warn;
  }
  assert.equal(plain.painting, undefined);
  const entry = globalThis.__wingModelKit.kinds.get('sheet-plain');
  assert.match(
    entry.sheetError,
    /draws the front, the left side and the back side by side on a plain background; 1 found/
  );
  assert.match(warned.join('\n'), /sheet-plain was not painted/);
});

test('a model laid on its sheet is measured by overlap and by width at each height, and named when far off', async () => {
  const { compareSheet, drawSheets, maskOfRuns, sheetFaults, sheetLines } = await import('../server/model-check.mjs');
  // Runs of each row, from a run of 0: a figure `columns` wide in a crop `width` wide, `rows` tall.
  const figure = (width, rows, from, to) => {
    const runs = [];
    for (let y = 0; y < rows; y++) runs.push(from, to - from, width - to);
    // Joined: a row's last run of 0 and the next row's first are one run.
    const joined = [runs[0]];
    for (let i = 1; i < runs.length; i++) {
      if (i % 3 === 0) joined[joined.length - 1] += runs[i];
      else joined.push(runs[i]);
    }
    return { width, height: rows, runs: joined };
  };
  const box = (name, x, y0, y1) => ({
    name,
    positions: [-x, y0, 0, x, y0, 0, 0, y1, 0, x, y0, 0, x, y1, 0, -x, y1, 0]
  });
  const pair = model => ({ sheet: figure(40, 96, 0, 40), model, frame: { a0: -0.4, a1: 0.4, y0: 0, y1: 1.6 } });
  const read = model => ({
    slotId: 'hero',
    kit: 'hero',
    source: 'assets/hero-sheet.png',
    sides: { front: pair(model), side: pair(model), back: pair(model) }
  });
  const mask = maskOfRuns(figure(40, 96, 10, 30));
  assert.equal(
    mask.reduce((sum, v) => sum + v, 0),
    96 * 20,
    'runs read back into a mask'
  );

  const same = compareSheet(read(figure(40, 96, 0, 40)), [box('body', 0.4, 0, 1.6)]);
  assert.equal(same.sides.front.overlap, 1);
  assert.equal(sheetFaults(same), false);
  assert.deepEqual(sheetLines({ models: [same] }), [], 'a model on its sheet is not named');

  const wide = compareSheet(read(figure(80, 96, 0, 80)), [box('body', 0.4, 0, 1.6), box('staff', 0.02, 0, 1.6)]);
  assert.equal(wide.sides.front.overlap, 0.5);
  assert.equal(wide.sides.front.bands.length, 16);
  assert.ok(wide.sides.front.bands.every(band => band.ratio === 2 && band.parts[0] === 'body'));
  assert.equal(sheetFaults(wide), true);
  const [told] = sheetLines({ models: [wide] });
  assert.match(told, /7-sheets\.png lays a figure on its model sheet/);
  assert.match(
    told,
    /`hero`, against assets\/hero-sheet\.png: it overlaps the sheet's figure 50% from the front, 50% from the left side, 50% from the back\./
  );
  assert.match(
    told,
    /From the front, by height from the top: wider than the sheet 0\.00–1\.00 \(`body`, `staff`\) 2×\./
  );
  assert.match(told, /what is `\.held\(\)` is left out/);
  // What the model holds is not named: the parts given held are left out.
  const holding = compareSheet(read(figure(80, 96, 0, 80)), [
    box('body', 0.4, 0, 1.6),
    { ...box('staff', 0.02, 0, 1.6), held: true }
  ]);
  assert.deepEqual(holding.sides.front.bands[0].parts, ['body']);
  const lost = sheetLines({ models: [{ slotId: 'hero', kit: 'hero', error: 'assets/hero-sheet.png: 1 found' }] });
  assert.match(
    lost[0],
    /The model sheet of `hero` could not be read, so it was not painted: assets\/hero-sheet\.png: 1 found\./
  );

  const picture = drawSheets([wide]);
  assert.deepEqual([...picture.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], 'a PNG');
});

test("a figure's pose is named for a sheet to be drawn in it, unless its sheet lies on it", async () => {
  const { poseFile, poseLines } = await import('../server/model-check.mjs');
  assert.equal(poseFile('boss/heron 2'), 'boss_heron_2-pose.png', 'a file name holds what a slot id may not');
  const at = slotId => path.join('round-1', 'views', poseFile(slotId));
  assert.deepEqual(poseLines([{ slotId: 'hero', file: at('hero'), sheet: 'near' }]), [], 'a figure on its sheet');
  const [none, off] = poseLines([
    { slotId: 'hero', file: at('hero'), sheet: 'none' },
    { slotId: 'boss-pole', file: at('boss-pole'), sheet: 'off' },
    { slotId: 'boss-bell', file: at('boss-bell'), sheet: 'unread' },
    { slotId: 'boss-cup', file: at('boss-cup'), sheet: 'near' }
  ]);
  assert.match(
    none,
    /^Wing drew the pose of a figure that has no model sheet yet, in the folder of 6-models\.png: `hero` \(`views\/hero-pose\.png`\)\./
  );
  assert.match(none, /draw the figure in that pose, then paint the model with `kind\.paint`\./);
  assert.match(
    off,
    /could not read, in the folder of 6-models\.png: `boss-pole` \(`views\/boss-pole-pose\.png`\), `boss-bell` \(`views\/boss-bell-pose\.png`\)\./
  );
  assert.match(off, /redraw the sheet in the model's pose rather than move the parts of a rigged figure\./);
  assert.ok(!off.includes('boss-cup'), 'a figure near its sheet is not named');
  assert.deepEqual(
    modelLines({
      models: [{ slotId: 'hero', problems: [], count: 1 }],
      poses: [{ slotId: 'hero', file: at('hero'), sheet: 'none' }]
    }).slice(-1),
    [none],
    "the poses are told with the game's models"
  );
});

test('a figure painted from its model sheet is laid on the sheet after a playtest', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to play the game in Chromium'
}, async t => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const { prepareStudioWorkspace } = await import('../server/game-studio.mjs');
  const { createWingServer } = await import('../server/index.mjs');
  const { describePlaytest, playtestGame } = await import('../server/playtest.mjs');
  const { decodePngToRgba, encodeRgbaToPng } = await import('../server/atlas-baker.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-sheet-playtest-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const gamesRoot = path.join(home, 'games');
  const id = 'sheets';
  const dir = path.join(gamesRoot, id);
  prepareStudioWorkspace({ dir, mode: '3d', brief: id });
  fs.writeFileSync(
    path.join(dir, 'wing.project.json'),
    JSON.stringify({ id, title: id, mode: '3d', width: 960, height: 540, revision: 1 })
  );
  // The sheet draws the figure half as wide and deep as the model is built: 50 and 30 of 320 pixels, the model 0.5
  // and 0.3 of 1.6.
  const sheet = sheetPixels({
    width: 600,
    height: 400,
    front: [60, 110],
    side: [260, 290],
    back: [420, 470],
    top: 40,
    bottom: 360
  });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'assets', 'figure-sheet.png'),
    encodeRgbaToPng(sheet.width, sheet.height, Buffer.from(sheet.data))
  );
  fs.writeFileSync(
    path.join(dir, 'slots.json'),
    JSON.stringify({
      slots: [
        {
          id: 'figure-sheet',
          kind: 'sprite2d',
          file: 'assets/figure-sheet.png',
          url: `/games-live/${id}/assets/figure-sheet.png`,
          prompt: 'the figure from the front, the left side and the back'
        }
      ]
    })
  );
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    [
      "import { wingPlay3d } from '@egret/wing/runtime';",
      "import { defineModel } from './kit/model3d.ts';",
      "const figure = defineModel('figure', m => {",
      "  const body = m.box(0.5, 1.6, 0.3, 0x888888).ground().name('body');",
      "  m.box(0.05, 1.2, 0.05, 0x553311).beside(body, 'right').held().name('staff');",
      '});',
      'await wingPlay3d({',
      '  width: 960,',
      '  height: 540,',
      '  setup(game, wing) {',
      '    game.ground(20, 0x6b8f4e);',
      "    void figure.paint(wing.asset('figure-sheet'));",
      "    wing.slot3d('figure', { fallback: () => figure.add(game) });",
      '  },',
      '  update(seconds, game, wing) {',
      "    wing.state({ outcome: 'playing' });",
      '  }',
      '});',
      ''
    ].join('\n')
  );
  const app = await createWingServer({ gamesRoot, port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  const seen = await playtestGame({
    url: `${previewOrigin}/stage.html?project=${id}`,
    outDir: path.join(home, 'playtest'),
    autoplaySeconds: 3
  });
  assert.equal(seen.skipped, undefined, seen.skipped);
  assert.equal(seen.bootError, '');
  assert.deepEqual(seen.errors, []);
  const laid = seen.autoplay.models.sheets?.models?.find(entry => entry.slotId === 'figure');
  assert.ok(laid?.sides, JSON.stringify(seen.autoplay.models.sheets ?? seen.autoplay.models.sheetsError));
  assert.equal(laid.source, `/games-live/${id}/assets/figure-sheet.png`);
  // The figure is about twice as wide as its sheet's from the front, and as deep from the side.
  const front = laid.sides.front;
  assert.ok(front.overlap > 0.35 && front.overlap < 0.65, `front overlap ${front.overlap}`);
  assert.ok(
    front.bands.slice(2, 14).every(band => band.ratio > 1.6 && band.ratio < 2.4),
    JSON.stringify(front.bands)
  );
  assert.deepEqual(front.bands[8].parts, ['body'], 'what is held is left out');
  const shot = seen.shots.find(entry => entry.name === '7-sheets.png');
  assert.ok(shot, seen.shots.map(entry => entry.name).join(', '));
  const picture = decodePngToRgba(fs.readFileSync(shot.file));
  let red = 0;
  for (let at = 0; at < picture.rgba.length; at += 4)
    if (picture.rgba[at] === 230 && picture.rgba[at + 1] === 70) red++;
  assert.ok(red > 100, `the model's own pixels are drawn red (${red})`);
  // The sheet's figures cut from it beside the views, for a 3D service: the front red, the side green, the back blue.
  for (const [side, colour] of [
    ['front', [220, 30, 30]],
    ['side', [30, 200, 30]],
    ['back', [30, 30, 220]]
  ]) {
    const cut = decodePngToRgba(fs.readFileSync(path.join(home, 'playtest', 'views', `figure-sheet-${side}.png`)));
    const middle = ((cut.height >> 1) * cut.width + (cut.width >> 1)) * 4;
    assert.deepEqual(Array.from(cut.rgba.slice(middle, middle + 3)), colour, side);
  }
  // The models' sheet draws the figure painted: its front takes the sheet's red, where the model's own colour is grey.
  const models = seen.shots.find(entry => entry.name === '6-models.png');
  assert.match(models.says, /`figure` painted from its model sheet, as the game draws it/);
  const drawn = decodePngToRgba(fs.readFileSync(models.file));
  let painted = 0;
  for (let at = 0; at < drawn.rgba.length; at += 4)
    if (drawn.rgba[at] > 120 && drawn.rgba[at] > 2.5 * drawn.rgba[at + 1] && drawn.rgba[at] > 2.5 * drawn.rgba[at + 2])
      painted++;
  assert.ok(painted > 200, `the front is drawn in the sheet's red (${painted} pixels)`);
  // The figure's pose as its sheet is to draw it: the front, the side and the back, grey on light grey, as tall as
  // each other on one line, the staff it holds left out. 1.6 high is 576 of 720 pixels, so the body's 0.5 is 180
  // wide from the front and the back and its 0.3 is 108 from the side.
  assert.ok(seen.autoplay.models.poses, String(seen.autoplay.models.posesError));
  const pose = decodePngToRgba(fs.readFileSync(path.join(home, 'playtest', 'views', 'figure-pose.png')));
  assert.deepEqual([pose.width, pose.height], [1280, 720]);
  const grey = (x, y) => pose.rgba[(y * pose.width + x) * 4] < 173;
  const runs = y => {
    const found = [];
    for (let x = 0; x < pose.width; x++)
      if (grey(x, y) && !grey(x - 1, y)) found.push([x, x]);
      else if (grey(x, y)) found[found.length - 1][1] = x;
    return found.map(([a, b]) => b - a + 1);
  };
  const widths = runs(360);
  assert.equal(widths.length, 3, JSON.stringify(widths));
  for (const [width, wanted] of widths.map((width, i) => [width, [180, 108, 180][i]]))
    assert.ok(Math.abs(width - wanted) <= 3, `${width} of ${wanted}`);
  assert.equal(runs(647).length, 3, 'the soles are on one line');
  assert.equal(runs(649).length, 0, 'and nothing is under them');
  assert.deepEqual(seen.autoplay.models.poses, [
    { slotId: 'figure', file: path.join(home, 'playtest', 'views', 'figure-pose.png'), sheet: 'off' }
  ]);
  const told = describePlaytest(seen);
  assert.match(told, /7-sheets\.png: each figure built to a model sheet laid on the sheet/);
  assert.match(
    told,
    /`figure`, against \/games-live\/sheets\/assets\/figure-sheet\.png: it overlaps the sheet's figure \d+% from the front/
  );
  assert.match(
    told,
    /far from the model or could not read, in the folder of 6-models\.png: `figure` \(`views\/figure-pose\.png`\)/
  );
});

test('a model asked of a language model in one go is joined where it floats and stood on the ground', async () => {
  const { settleParametricParts } = await import('../server/multimodal-byok.mjs');
  const parts = [
    { name: 'body', shape: 'box', pos: [0, -0.2, 0], scale: [1, 1, 1], color: '#cc8844' },
    // A head 0.4 above the body, and a hat 0.3 above the head.
    { name: 'head', shape: 'sphere', pos: [0, 1.0, 0], scale: [0.6, 0.6, 0.6], color: '#ffddbb' },
    { name: 'hat', shape: 'cone', pos: [0, 1.8, 0], scale: [0.5, 0.4, 0.5], color: '#334455' },
    // An arm that already touches the body is left where it is, against it.
    { name: 'arm', shape: 'cylinder', pos: [0.6, -0.2, 0], scale: [0.2, 0.8, 0.2], color: '#cc8844' }
  ];
  const settled = settleParametricParts(parts);
  assert.deepEqual(
    settled.map(part => [part.name, part.shape, part.scale, part.color]),
    parts.map(part => [part.name, part.shape, part.scale, part.color]),
    'shapes, sizes and colours kept'
  );
  const pos = name => settled.find(part => part.name === name).pos;
  close(pos('body')[1], 0.5, 'the body stands on y = 0', 1e-3);
  close(pos('arm')[0] - pos('body')[0], 0.6, 'the arm stays against the body', 1e-3);
  close(pos('head')[1] - 0.3, 1, 'the head sits on the body, a little sunk in', 0.03);
  assert.ok(pos('hat')[1] - 0.2 <= pos('head')[1] + 0.3 + 1e-3, 'the hat sits on the head');
  // What Wing's check says of the model as it is compiled, each part as its box: nothing.
  const box = (p, [sx, sy, sz]) => {
    const out = [];
    for (const x of [-0.5, 0.5])
      for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) out.push(p[0] + x * sx, p[1] + y * sy, p[2] + z * sz);
    return out;
  };
  const report = checkModel({
    slotId: 'figure',
    parts: settled.map(part => ({ name: part.name, positions: box(part.pos, part.scale) }))
  });
  assert.deepEqual(
    report.problems.map(problem => problem.code),
    []
  );
});

test('the distance between parts is that of their hulls, however they are turned', () => {
  const cube = (cx, cy, cz, s = 1) => {
    const out = [];
    for (const x of [-s / 2, s / 2])
      for (const y of [-s / 2, s / 2]) for (const z of [-s / 2, s / 2]) out.push([cx + x, cy + y, cz + z]);
    return out;
  };
  close(hullDistance(cube(0, 0, 0), cube(1.5, 0, 0)), 0.5, 'apart along x');
  close(hullDistance(cube(0, 0, 0), cube(2, 2, 0)), Math.SQRT2, 'apart across a corner');
  assert.equal(hullDistance(cube(0, 0, 0), cube(1, 0, 0)), 0);
  assert.equal(hullDistance(cube(0, 0, 0), cube(0.3, 0.2, 0.1)), 0);
  assert.equal(hullDistance([[0.1, 0.1, 0.1]], cube(0, 0, 0)), 0);
  const turned = cube(0, 0, 0).map(([x, y, z]) => [
    x * Math.cos(0.5) - y * Math.sin(0.5) + 3,
    x * Math.sin(0.5) + y * Math.cos(0.5),
    z
  ]);
  close(hullDistance(cube(0, 0, 0), turned), 3 - 0.5 - 0.5 * (Math.cos(0.5) + Math.sin(0.5)), 'a turned cube');
});

test('a stand-in of many meshes is told apart from its shape, and alike models are named once', () => {
  const box = (name, x, y) => ({
    name,
    positions: new kit.ModelBuilder().box(0.2, 0.2, 0.2, 0).at(x, y, 0).partsOf()[0].points
  });
  const many = Array.from({ length: 10 }, (_, i) => box(`stone-${i}`, i * 0.2, 0.1));
  const wall = checkModel({ slotId: 'wall', count: 4, meshes: 10, parts: many });
  assert.deepEqual(
    wall.problems.map(problem => problem.code),
    ['MANY_MESHES']
  );
  const alike = mergeAlike([wall, { ...wall, slotId: 'wall-2', count: 2 }]);
  assert.equal(alike.length, 1);
  assert.deepEqual(alike[0].alike, ['wall-2']);
  assert.equal(alike[0].count, 6);
  const lines = modelLines({ models: alike });
  assert.match(lines[0], /found nothing wrong/);
  assert.match(lines[1], /`wall` 120 triangles × 6 on the stage = 720, 60 draws/);
  assert.match(lines[2], /`wall` \(10 meshes × 6\).*one geometry.*instances/);
  assert.doesNotMatch(
    lines.join(' '),
    /model3d\.ts/,
    'a model of its own meshes is not told to be built again with the kit'
  );
  const measure = modelMeasure({ models: alike });
  assert.equal(measure.draws, 60);
  assert.deepEqual(measure.problems, { MANY_MESHES: 1 });
  assert.deepEqual(modelLines(null), []);
});

test('template actors build without model files and both Moyu coats articulate at the shoulders', async () => {
  const { heroModel, snowHeroModel } = await import('../games/inkfeather-seven/src/models.ts');
  for (const kind of [heroModel, snowHeroModel]) {
    assert.ok(kind.triangles > 0 && kind.triangles <= 12500, kind.kind);
    const model = kind.object();
    const left = model.getObjectByName('pinion-left');
    const right = model.getObjectByName('pinion-right');
    assert.ok(left?.children.length && right?.children.length, kind.kind);
    assert.notEqual(left, right);
    assert.notEqual(right, kind.object().getObjectByName('pinion-right'));
  }
  const { crystal } = await import('../games/cloudlight-watch/src/models.ts');
  const { whaleHull } = await import('../games/cloudlight-watch/src/whaleModels.ts');
  const { salvager, tower } = await import('../games/last-fogbell/src/models.ts');
  // Capture what the template hands to the scene, using the actual engine geometry.
  const hasMesh = node => node instanceof E.Mesh3D || node.children.some(hasMesh);
  for (const quality of ['high', 'low']) {
    const scene = { app: { quality }, add: node => ({ node }) };
    const towerRoot = crystal(scene).node;
    const whale = whaleHull(scene).node;
    assert.ok(hasMesh(towerRoot) && hasMesh(whale), quality);
    assert.ok(towerRoot.children.filter(child => hasMesh(child)).length >= 4, 'core and three vanes');
    assert.ok(
      whale.children.some(child => child.children.some(hasMesh)),
      'hinged tail and fluke'
    );
  }
  for (const model of [salvager.object(), tower.object()]) assert.ok(hasMesh(model), model.name);
});
