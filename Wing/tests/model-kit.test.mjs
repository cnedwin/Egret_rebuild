// SPDX-License-Identifier: Apache-2.0
// Wing's modeling kit, the file a 3D game is given as src/kit/model3d.ts, and the check Wing makes of a game's models.
// The kit is run here as a game runs it, against the engine Wing serves: '@egret/3d' is the vendored build.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
    // Its models are its slots': one exported into a .glb had been frozen, and is now asked for again as its module
    // changes.
    assert.match(task, /\.wing\/studio\/art\.md/, name);
    const art = fs.readFileSync(path.join(dir, STUDIO_DIR, 'art.md'), 'utf8');
    assert.match(art, /once it changes Wing asks for a new export/, name);
    assert.match(art, /read it before the first model, as an older game's kit may have fewer/, name);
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

// ---- Kit version 5: any geometry as a part, limits that say so, sweeps, plates, surfaces, tints and creases ----

/** How many edges of a mesh are not shared by two faces running opposite ways: 0 for a closed one. */
function openEdges(points) {
  const at = i => [0, 1, 2].map(k => Math.round(points[i + k] * 1e5) + 0).join();
  const edges = new Map();
  for (let i = 0; i < points.length; i += 9)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [at(i + k * 3), at(i + ((k + 1) % 3) * 3)];
      if (a !== b) edges.set(a + '|' + b, (edges.get(a + '|' + b) ?? 0) + 1);
    }
  let open = 0;
  for (const [edge, count] of edges) if (edges.get(edge.split('|').reverse().join('|')) !== count) open++;
  return open;
}

/** The least a part's drawn normals agree with its faces: 1 when each points straight out of its face. */
function leastAgreement({ positions: p, normals: n }) {
  let least = 1;
  for (let i = 0; i < p.length; i += 9) {
    const u = [0, 1, 2].map(k => p[i + 3 + k] - p[i + k]);
    const v = [0, 1, 2].map(k => p[i + 6 + k] - p[i + k]);
    const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...face);
    if (size > 1e-9)
      for (let c = 0; c < 9; c += 3)
        least = Math.min(least, (face[0] * n[i + c] + face[1] * n[i + c + 1] + face[2] * n[i + c + 2]) / size);
  }
  return least;
}

let made = 0;
/** What the kit built of `make`: its kind and what Wing reads of it. */
function make(build, options) {
  const kind = kit.defineModel(`kit-5-${made++}`, build, options);
  return { kind, ...built(kind) };
}

const square = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [0.5, 0.5],
  [-0.5, 0.5]
];
const circle = (x, y, r, sides = 12) =>
  Array.from({ length: sides }, (_, i) => [
    x + r * Math.cos((i / sides) * 2 * Math.PI),
    y + r * Math.sin((i / sides) * 2 * Math.PI)
  ]);

test('any geometry of the engine is a part, whatever made it, and is itself left as it was', () => {
  const curve = new E.CatmullRomCurve3D([
    [0, 0, 0],
    [0.4, 0.5, 0],
    [0, 1, 0.3]
  ]);
  const head = E.sdfUnion([E.sdfSphere(0.3), E.sdfCapsule([0, 0, 0], [0, 0, 0.5], 0.1)], { smooth: 0.1 });
  const geometries = {
    own: E.createGeometry3D({
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
      indices: [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3]
    }),
    sphere: E.createSphereGeometry3D({ radius: 0.5, widthSegments: 24, heightSegments: 16 }),
    torus: E.createTorusGeometry3D(),
    tube: E.createTubeGeometry3D(curve),
    lathe: E.createLatheGeometry3D([
      [0, 0],
      [0.4, 0.2],
      [0.3, 0.8],
      [0, 1]
    ]),
    sdf: E.createSdfGeometry3D(head, { triangles: 1200 }),
    merged: E.mergeGeometries3D([E.createBoxGeometry3D(), E.createSphereGeometry3D()])
  };
  for (const [name, geometry] of Object.entries(geometries)) {
    const count = (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
    const before = structuredClone(['position', 'normal', 'color', 'uv'].map(key => geometry.getAttribute(key)?.data));
    const { kind, parts } = make(m => {
      m.mesh(name, geometry, { color: 0x336699 });
      m.mesh('again', geometry).scale(2, 0.5, 1).turn(30, 40, 50).at(3, 0, 0);
    });
    assert.equal(kind.triangles, count * 2, name);
    assert.deepEqual([parts[0].name, parts[0].positions.length], [name, count * 9]);
    assert.equal(parts[0].normals.length, count * 9, 'its own normals are what is drawn');
    assert.equal(Boolean(parts[0].uvs), Boolean(geometry.getAttribute('uv')), name);
    assert.deepEqual(
      ['position', 'normal', 'color', 'uv'].map(key => geometry.getAttribute(key)?.data),
      before,
      `${name} is as it was`
    );
  }
  // A kit shape beside it joins the same mesh, and the shared corners stay shared.
  const { kind } = make(m => {
    m.mesh('ball', geometries.sphere);
    m.box(1, 1, 1, 0xff0000).at(2);
  });
  const [mesh, ...more] = kind.object().children;
  assert.equal(more.length, 0);
  assert.equal(mesh.geometry.getAttribute('position').count, geometries.sphere.getAttribute('position').count + 36);
  assert.equal(mesh.geometry.index.count, geometries.sphere.index.count + 36);
});

test('a part of any geometry is turned, sized, mirrored, copied and ringed with its normals, colours and uvs', () => {
  const torus = E.createTorusGeometry3D({ radius: 0.5, tube: 0.2, radialSegments: 16, tubularSegments: 32 });
  const corners = torus.getAttribute('position').count;
  const colors = Float32Array.from({ length: corners * 3 }, (_, i) => (i % 3) / 2);
  torus.setAttribute('color', new E.Attribute3D(colors, 3));
  const { parts } = make(
    m => {
      const ring = m.mesh('plain', torus);
      m.copy(ring).scale(3, 1, 0.5).turn(20, 30, 40).name('stretched');
      m.mirror('x', m.copy(ring).turn(0, 30, 0).at(2, 0, 0)).name('mirrored');
      m.copy(ring).scale(-1, 1, 1).name('turned over by its scale');
      m.ring(3, 4, () => m.copy(ring)).name('ringed');
      m.copy(ring).color(0x808080).name('tinted');
    },
    { shade: 0 }
  );
  const plain = parts[0];
  assert.ok(leastAgreement(plain) > 0.9, 'the engine’s normals');
  for (const part of parts) {
    assert.ok(volume(part.positions) > 0, `${part.name} faces out`);
    assert.ok(leastAgreement(part) > 0.6, `${part.name}: ${leastAgreement(part)}`);
    for (let i = 0; i < part.normals.length; i += 3)
      close(Math.hypot(part.normals[i], part.normals[i + 1], part.normals[i + 2]), 1, part.name, 1e-5);
  }
  close(volume(parts[1].positions), volume(plain.positions) * 1.5, 'three times as wide, half as deep', 1e-5);
  // The same triangles, their second and third corners changed about: what they carry goes with them.
  const mirrored = parts.find(part => part.name === 'mirrored');
  assert.deepEqual([...mirrored.uvs.subarray(2, 4)], [...plain.uvs.subarray(4, 6)]);
  const tinted = parts.at(-1);
  const grey = ((0x80 / 255 + 0.055) / 1.055) ** 2.4;
  for (let i = 0; i < 9; i++) close(tinted.colors[i], plain.colors[i] * grey, 'the colour times the corners’', 1e-6);
});

test('parts of one material of the game share a mesh, and it keeps its maps', () => {
  const brass = E.createStandardMaterial3D({ color: [0.8, 0.5, 0.2], roughness: 0.3, metallic: 1 });
  const glass = E.createStandardMaterial3D({ transparent: true, opacity: 0.4 });
  const sphere = E.createSphereGeometry3D();
  const { kind, parts, meshes, notes } = make(m => {
    m.mesh('bowl', sphere, { material: brass });
    m.box(1, 1, 1, 0xffffff).at(3).material(brass).name('foot');
    m.mesh('dome', sphere, { material: glass }).at(6);
    m.mesh('knob', sphere, { material: 'metal', color: 0x112233 }).at(9);
    m.prism(1, 1, 0x445566).at(12).name('post');
    m.box(1, 1, 1, 0xff0000).at(15).material(brass).name('red');
  });
  const drawn = kind.object().children;
  assert.equal(meshes, 4);
  assert.deepEqual(
    drawn.map(mesh => mesh.material === brass || mesh.material === glass),
    [true, true, false, false]
  );
  assert.equal(drawn[0].geometry.getAttribute('color'), undefined, 'a material that reads no colours is given none');
  assert.deepEqual(
    parts.map(part => part.own),
    [true, true, true, true, false, true]
  );
  assert.deepEqual(parts[0].surface, { roughness: brass.roughness, metallic: brass.metallic });
  assert.deepEqual(
    [...parts[0].colors.subarray(0, 3)].map(value => Math.round(value * 100) / 100),
    [0.8, 0.5, 0.2],
    'the sheet of models draws the colour of the material'
  );
  assert.deepEqual(notes, [
    'the colours of a part do not show under a material of its own without { vertexColors: true } (red)'
  ]);
  // Back to a finish of the kit.
  assert.equal(make(m => m.mesh('a', sphere, { material: brass, uvs: false }).material('gem')).parts[0].own, false);
});

test('a geometry the kit cannot take is refused with what to do instead', () => {
  const m = new kit.ModelBuilder();
  const plane = E.createPlaneGeometry3D();
  const refused = [
    [() => m.mesh(plane), /needs the part's name/],
    [() => m.mesh('a'), /'a' needs a Geometry3D/],
    [() => m.mesh('a', { positions: [0, 0, 0] }), /createGeometry3D\(\{ positions, indices \}\)/],
    [() => m.mesh('a', E.sdfSphere(1)), /createSdfGeometry3D\(shape\)/],
    [() => m.mesh('a', new E.Mesh3D(plane, E.createStandardMaterial3D())), /the \.geometry of that/],
    [() => m.mesh('a', E.createGeometry3D({ positions: [0, 0, 0, 1, 1, 1], topology: 'lines' })), /made of lines/],
    [() => m.mesh('a', new E.Geometry3D()), /no positions/]
  ];
  const skinned = E.createPlaneGeometry3D();
  const count = skinned.getAttribute('position').count;
  skinned.setAttribute('joints', new E.Attribute3D(new Uint16Array(count * 4), 4));
  skinned.setAttribute('weights', new E.Attribute3D(new Float32Array(count * 4).fill(0.25), 4));
  refused.push([() => m.mesh('a', skinned), /is skinned/]);
  for (const [build, message] of refused) assert.throws(build, message);
  assert.equal(m.partsOf().length, 0, 'nothing of what was refused is in the model');
  assert.throws(() => m.mesh('a', plane, { material: 'stone' }), /no material stone: matte, metal or gem/);
  assert.throws(() => m.mesh('a', plane, { smooth: 200 }), /0 to 180/);
});

test('a sheet paints a part of any geometry but one with uvs or a material of its own, which still counts in the outline', async () => {
  const sphere = E.createSphereGeometry3D({ radius: 0.3 });
  const bare = E.createSphereGeometry3D({ radius: 0.3 }).removeAttribute('uv');
  const enamel = E.createStandardMaterial3D({ color: [0, 1, 0] });
  const { kind, parts } = make(m => {
    m.box(0.6, 1.4, 0.4, 0x777777).ground().name('body');
    m.mesh('bare', bare, { color: 0x888888 }).at(0, 1.5, 0);
    m.mesh('uvs', sphere, { color: 0xff0000 }).at(0.5, 1, 0);
    m.mesh('own', sphere, { material: enamel }).at(-0.5, 1.9, 0);
  });
  assert.equal(await kind.paint(sheetPixels()), true);
  const [first, second] = kind.object().children;
  const { width } = kind.painting.texture.source;
  assert.equal(second.material, enamel);
  assert.equal(enamel.map, undefined, 'the material of the game is not painted');
  assert.equal(first.material.map, kind.painting.texture);
  assert.ok(!first.geometry.index, 'each triangle takes the view it faces');
  const [uv, color] = ['uv', 'color'].map(key => first.geometry.getAttribute(key));
  let at = 0;
  for (const part of parts.slice(0, 3)) {
    const corners = part.positions.length / 3;
    const white = part.name === 'uvs';
    for (let i = at; i < at + corners; i++) {
      assert.equal(
        uv.data[i * 2] > (width - 4) / width,
        white,
        `${part.name} lies on the ${white ? 'white' : 'drawing'}`
      );
      if (white) assert.ok(color.data[i * 3] > 0.5 && color.data[i * 3 + 1] === 0, 'its own colour stays');
    }
    at += corners;
  }
  assert.equal(at, first.geometry.getAttribute('position').count);
  // The outline reaches to the part that is not painted: its top, 2.2, is where the sheet's top lies.
  const [, top] = kind.painting.uvs([0, 2.2, 0.1, 0.01, 2.2, 0.1, 0, 2.19, 0.1]);
  const [, foot] = kind.painting.uvs([0, 0, 0.1, 0.01, 0, 0.1, 0, 0.01, 0.1]);
  assert.ok(foot - top > 0.5);
  const { kind: none } = make(m => m.mesh('own', sphere, { material: enamel }));
  const { warn } = console;
  console.warn = () => {};
  try {
    assert.equal(await none.paint(sheetPixels()), false);
  } finally {
    console.warn = warn;
  }
  assert.match(built(none).sheetError, /nothing to paint/);
});

test("what Wing reads of a kind says the kit's version, what was altered and what is meant to be inside", () => {
  const entry = make(m => {
    m.prism(0.4, 1, 0x88aacc, 12).ground().name('glass');
    m.ball(0.1, 0xffcc66).at(0, 0.5, 0).glow().inside().name('flame');
  });
  assert.equal(entry.version, 5);
  assert.deepEqual(entry.notes, []);
  assert.deepEqual(entry.kind.notes, []);
  assert.deepEqual(
    entry.parts.map(part => [part.name, part.inside, part.own, 'normals' in part, 'uvs' in part]),
    [
      ['glass', false, false, false, false],
      ['flame', true, false, false, false]
    ]
  );
  assert.equal(entry.parts[0].positions, entry.parts[0].positions, 'worked out once');
  const [part] = built(make(m => m.mesh('own', E.createSphereGeometry3D())).kind).parts;
  for (const key of ['positions', 'normals', 'colors', 'uvs'])
    assert.equal(typeof Object.getOwnPropertyDescriptor(part, key).get, 'function', `${key} only when Wing asks`);
});

test('shapes are as round as asked, up to limits the notes name, and what asked for less is as version 4 made it', () => {
  const { parts, notes } = make(m => {
    m.prism(1, 1, 0, 64);
    m.limb([0, 0, 0], [0, 1, 0], 0.1, 0, { sides: 24 });
    m.ball(1, 0, 4);
    m.rock(1, 1, 1, 0, { corners: 40 });
  });
  assert.deepEqual(notes, []);
  assert.deepEqual(
    parts.slice(0, 3).map(part => part.positions.length / 9),
    [64 * 4, 24 * 4, 5120]
  );
  const over = make(m => {
    m.taper(1, 0.5, 1, 0, 500).name('post');
    m.ball(1, 0, 9).name('head');
    m.dome(1, 0, 2).name('cap');
    m.rock(1, 1, 1, 0, { corners: 100 });
    m.lathe(
      square.map(([x, y]) => [x + 0.5, y]),
      0,
      NaN
    ).name('vase');
    m.box(1, 1, 1, 0, { bevel: 0.6 });
  });
  assert.deepEqual(over.notes, [
    'taper asked for sides 500 and was made with 96 (post)',
    'ball asked for detail 9 and was made with 4 (head)',
    'dome asked for sides 2 and was made with 4 (cap)',
    'rock asked for corners 100 and was made with 48',
    'lathe asked for sides NaN and was made with 3 (vase)',
    'box asked for a bevel of 0.6 and was made with 0.45'
  ]);
  // Every shape of version 4, by what that kit made of these same calls: corners, normals and colours.
  const old = make(m => {
    const base = m.box(1, 0.4, 0.8, 0x8d9099, { bevel: 0.05 }).ground();
    const post = m.prism(0.3, 1, 0x7a5236, 16).on(base);
    m.taper(0.4, 0.2, 0.5, 0xc9a24a).on(post).turn(0, 15, 0).smooth();
    m.cone(0.3, 0.4, 0x3a6ea5, 9).beside(post, 'left').material('metal');
    m.ball(0.3, 0xf2d3ad, 2).smooth(40).beside(post, 'right').sink();
    m.dome(0.4, 0x2b3445, 16).at(0, 3, 0);
    m.wedge(1, 0.4, 0.6, 0xff0000, { ridge: 'back' }).at(2, 1, 0).scale(1, -1, 1);
    m.mirror('z', m.limb([0.2, 1, 0.3], [0.7, 1.4, 0.6], 0.1, 0x00ff00, { end: 0.05, sides: 12 }).smooth());
    m.loft(
      [
        [0, 0, 0, 0.3, 0.2],
        [0.1, 0.5, 0, 0.4, 0.3],
        [0, 1, 0, 0, 0]
      ],
      0x123456
    ).at(-2, 1, 0);
    m.lathe(
      [
        [0.1, 0],
        [0.5, 0.3],
        [0.2, 0.9]
      ],
      0x654321,
      16
    ).at(-3, 1, 0);
    m.extrude(
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0.5, 0.4],
        [0, 1]
      ],
      0.2,
      0xabcdef
    )
      .turn(0, 0, 30)
      .at(3, 2, 0);
    m.rock(1, 0.7, 0.9, 0x999999, { seed: 5, corners: 24 }).at(0, 0.5, 3).glow();
    m.ring(5, 1.5, i => m.box(0.1, 0.1 + i / 20, 0.1, 0x222222));
    m.tube(
      [
        [0, 0, 0],
        [0, 1, 0],
        [1, 1, 0]
      ],
      0.08,
      0x777777,
      6
    ).move(0, 0, -2);
    m.all().turn(0, 180, 0);
  });
  const hash = createHash('sha256');
  for (const part of old.parts)
    for (const values of [part.positions, part.normals ?? [], part.colors])
      hash.update(Int32Array.from(values, value => Math.round(value * 1e5)));
  assert.deepEqual(old.notes, []);
  assert.equal(hash.digest('hex'), '134953071c12eedc909e91b39870774e3bdebf3dd3d513b295e55d2eff09cafe');
});

test('a game moved from an earlier kit keeps the limits its models were made with, and its notes say how to lift them', async t => {
  const { modelKitSource } = await import('../server/model-kit.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-kit-limits-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'model3d.ts');
  fs.writeFileSync(file, modelKitSource({ earlierLimits: true }));
  const held = await import(pathToFileURL(file).href);
  const kind = held.defineModel('kit-5-earlier', m => {
    m.prism(1, 1, 0, 24).name('dial');
    m.limb([0, 0, 0], [0, 1, 0], 0.1, 0, { sides: 14 }).name('arm');
    m.ball(1, 0, 3).name('head');
    m.tube(
      [
        [0, 0, 0],
        [0, 1, 0],
        [1, 1, 0]
      ],
      0.1,
      0,
      16
    );
  });
  assert.equal(kind.triangles, 16 * 4 + 12 * 4 + 320 + (2 * 12 * 4 + 20));
  assert.equal(
    kind.notes[0],
    'prism asked for sides 24 and was made with 16, the most of the kit it was built with: EARLIER_LIMITS in the kit lifts it (dial)'
  );
  assert.equal(kind.notes.length, 4);
});

test('a template whose kit Wing wrote is moved to this one without a triangle of its models changing', async t => {
  const { MODEL_KIT_FILE, modelKitSource, writeModelKit } = await import('../server/model-kit.mjs');
  const game = path.join(wingDir, 'games', 'last-fogbell');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-kit-template-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  /** The belfry of the template in a folder: its lamp room was asked for more sides than its kit made. */
  const belfry = async root => {
    const { tower } = await import(pathToFileURL(path.join(root, 'src', 'models.ts')).href);
    const { parts } = built(tower);
    return parts.map(({ name, positions, colors }) => ({ name, positions: [...positions], colors: [...colors] }));
  };
  const before = await belfry(game);
  for (const name of ['moved', 'lifted'])
    fs.cpSync(path.join(game, 'src'), path.join(dir, name, 'src'), { recursive: true });
  assert.equal(writeModelKit(path.join(dir, 'moved'), { mode: '3d' }), true, 'its kit is one Wing wrote');
  assert.deepEqual(await belfry(path.join(dir, 'moved')), before);
  fs.writeFileSync(path.join(dir, 'lifted', ...MODEL_KIT_FILE.split('/')), modelKitSource());
  const lifted = await belfry(path.join(dir, 'lifted'));
  const triangles = parts => parts.reduce((sum, part) => sum + part.positions.length / 9, 0);
  assert.ok(triangles(lifted) > triangles(before), 'what the line in the kit holds back');
});

test('an outline is swept along a curve without a crack or a flip, turned, sized and closed on itself', () => {
  const spiral = Array.from({ length: 14 }, (_, i) => [Math.cos(i / 2), i / 4, Math.sin(i / 2)]);
  const hoop = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), 0, Math.sin((i * Math.PI) / 4)]);
  const flat = square.map(([x, y]) => [x * 0.3, y * 0.1]);
  const { parts, notes } = make(m => {
    m.sweep(flat, spiral, 0, { twist: 200 }).name('twisted ribbon');
    m.sweep(
      0.2,
      [
        [0, 0, 0],
        [0, 1, 0],
        [0.5, 1.5, 0]
      ],
      0,
      { scale: 0 }
    ).name('horn');
    m.sweep(flat, hoop, 0, { closed: true, twist: 180 }).name('hoop');
    m.sweep(
      square,
      [
        [0, 0, 0],
        [0, 0, 3]
      ],
      0,
      { steps: 1 }
    ).name('beam');
    m.sweep(
      square.map(([x, y]) => [x / 5, y / 5]),
      [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1]
      ],
      0,
      { steps: 1 }
    ).name('corner');
    m.sweep(
      0.1,
      [
        [0, 0, 0],
        [0, 0, 1],
        [0, 0, 2]
      ],
      0,
      { scale: [1, [2, 1], 0.5], twist: share => share * 90 }
    );
  });
  for (const part of parts) {
    assert.equal(openEdges(part.positions), 0, `${part.name} is closed`);
    assert.ok(volume(part.positions) > 0, `${part.name} faces out`);
  }
  assert.deepEqual(notes, []);
  const beam = parts.find(part => part.name === 'beam');
  close(volume(beam.positions), 3, 'a straight sweep holds its outline times its length', 1e-6);
  assert.equal(beam.positions.length / 9, 12, 'and spends no triangle on it');
  close(volume(parts[4].positions), 0.08, 'a mitred corner keeps the bar as thick', 1e-6);
  const m = new kit.ModelBuilder();
  for (const [args, message] of [
    [[square, [[0, 0, 0]]], /two points or more/],
    [
      [
        square,
        [
          [0, 0, 0],
          [0, 0, 0],
          [1, 0, 0]
        ]
      ],
      /are the same/
    ],
    [
      [
        square,
        [
          [0, 0, 0],
          [1, 0, 0],
          [0.5, 0, 0]
        ],
        0,
        { steps: 1 }
      ],
      /turns back on itself/
    ],
    [
      [
        [
          [0, 0],
          [1, 1],
          [1, 0],
          [0, 1]
        ],
        [
          [0, 0, 0],
          [1, 0, 0]
        ]
      ],
      /crosses itself/
    ],
    [
      [
        square,
        [
          [0, 0, 0],
          [1, 0, 0]
        ],
        0,
        { scale: -1 }
      ],
      /scale above 0/
    ],
    [[square, hoop, 0, { closed: true, twist: 45 }], /must end as it starts/],
    [[square, hoop, 0, { twist: [0, 10] }], /each of its 8 points/],
    [[0.1, hoop, 0, { steps: 256, sides: 96 }], /over 20000/],
    [
      [
        square,
        [
          [0, 0, 0],
          [0, 1, 0]
        ],
        0,
        { up: [0, 1, 0] }
      ],
      /up points along/
    ]
  ])
    assert.throws(() => m.sweep(...args), message);
});

test('an extrusion takes holes and a bevel, flat or round, and says when the bevel had no room', () => {
  const holes = [circle(0, 0, 0.2), circle(0.35, 0.35, 0.08), [...circle(-0.35, 0.35, 0.08)].reverse()];
  const areaOf = (r, sides = 12) => (sides / 2) * r * r * Math.sin((2 * Math.PI) / sides);
  const { parts, notes } = make(m => {
    m.extrude(square, 0.2, 0, { holes }).name('plain');
    m.extrude(square, 0.2, 0, { holes, bevel: 0.02 }).name('cut');
    m.extrude([...square].reverse(), 0.2, 0, { holes, bevel: 0.03, steps: 4 }).name('round');
    m.extrude(square, 0.2, 0, { holes: [circle(0, 0, 0.46, 24)], bevel: 0.09 }).name('thin');
  });
  for (const part of parts) assert.equal(openEdges(part.positions), 0, `${part.name} is closed`);
  close(volume(parts[0].positions), 0.2 * (1 - areaOf(0.2) - 2 * areaOf(0.08)), 'the plate less its holes', 1e-6);
  const volumes = parts.slice(0, 3).map(part => volume(part.positions));
  assert.ok(volumes[0] > volumes[1] && volumes[1] > volumes[2]);
  assert.ok(leastAgreement(parts[2]) > 0.8);
  assert.equal(notes.length, 1);
  assert.match(
    notes[0],
    /extrude asked for a bevel of 0\.09 and was made with 0\.\d+, the most its shape has room for \(thin\)/
  );
  const m = new kit.ModelBuilder();
  assert.throws(() => m.extrude(square, 1, 0, { holes: [circle(0.45, 0, 0.2)] }), /cross each other or its outline/);
  assert.throws(() => m.extrude(square, 1, 0, { holes: [circle(3, 0, 0.2)] }), /hole 1 of an extrusion reaches out/);
  assert.throws(
    () => m.extrude(square, 1, 0, { holes: [circle(0, 0, 0.4), circle(0, 0, 0.1)] }),
    /lies in another hole/
  );
  // A grille of a hundred round holes is a plate as any other, and quick.
  const many = Array.from({ length: 100 }, (_, i) =>
    circle(((i % 10) - 4.5) / 10, (Math.floor(i / 10) - 4.5) / 10, 0.03)
  );
  const grille = make(m => m.extrude(square, 0.1, 0, { holes: many })).parts[0];
  assert.equal(openEdges(grille.positions), 0);
  close(volume(grille.positions), 0.1 * (1 - 100 * areaOf(0.03)), 'a grille', 1e-6);
});

test('a circle that comes round to its start, but for the rounding, is a circle', () => {
  // As it is written most often: the last of i <= n is the first again, 2.4e-16 beside it.
  const round = (n, r) => circle(0, 0, r, n).concat([[r * Math.cos(2 * Math.PI), r * Math.sin(2 * Math.PI)]]);
  const loop = list => list.map(([x, z]) => [x, 0, z]);
  assert.notDeepEqual(round(16, 1)[16], round(16, 1)[0]);
  const { parts, notes } = make(m => {
    m.extrude(round(24, 1), 0.2, 0, { bevel: 0.05, holes: [round(12, 0.4)] });
    m.extrude(circle(0, 0, 1, 24), 0.2, 0, { bevel: 0.05, holes: [circle(0, 0, 0.4)] });
    m.sweep(0.1, loop(round(16, 1)), 0, { closed: true });
    m.sweep(0.1, loop(circle(0, 0, 1, 16)), 0, { closed: true });
  });
  assert.deepEqual(notes, [], 'it has the bevel it asked for, and does not fold');
  assert.deepEqual(parts[0].positions, parts[1].positions);
  assert.deepEqual(parts[2].positions, parts[3].positions);
  const m = new kit.ModelBuilder();
  assert.throws(
    () =>
      m.sweep(
        0.1,
        [
          [0, 0, 0],
          [0, 1, 0],
          [0, 1 + 1e-12, 0],
          [1, 1, 0]
        ],
        0
      ),
    /points 2 and 3 .* are the same/
  );
});

test('a ring stands about any axis, its first piece at the top', () => {
  const at = axis => {
    const m = new kit.ModelBuilder();
    const pieces = [];
    m.ring(
      4,
      2,
      () => {
        const spoke = m.box(0.2, 1, 0.2, 0);
        pieces.push(spoke);
        return spoke;
      },
      { axis }
    );
    return pieces.map(piece => piece.middle.map(value => Math.round(value * 1000) / 1000 + 0));
  };
  assert.deepEqual(at('z'), [
    [0, 2, 0],
    [-2, 0, 0],
    [0, -2, 0],
    [2, 0, 0]
  ]);
  assert.deepEqual(at('x'), [
    [0, 2, 0],
    [0, 0, 2],
    [0, -2, 0],
    [0, 0, -2]
  ]);
  assert.deepEqual(at([0, 0, 5]), at('z'));
  assert.deepEqual(at('y'), at(undefined));
  assert.throws(() => at('w'), /no axis w/);
  assert.throws(() => at([0, 0, 0]), /ring has no side \[0,0,0\]/);
  const m = new kit.ModelBuilder();
  const [, side] = [0, 1].map(i =>
    m.ring(4, 1, k => (k === i ? m.box(0.2, 1, 0.2, 0) : m.box(0.1, 0.1, 0.1, 0)), { axis: 'z' })
  );
  assert.ok(side.width > 2, 'each piece is turned with the ring');
});

test('a part is set on the surface another shows from a side, turned to it, or the miss is explained', () => {
  const m = new kit.ModelBuilder();
  const head = m.ball(1, 0, 3).at(5, 2, 0).name('head');
  const eye = m.box(0.1, 0.1, 0.1, 0).onto(head, { from: 'front', at: { x: 0.5, y: 0.3 } });
  close(eye.middle[0], 5.5, 'beside the middle of the head');
  close(eye.middle[1], 2.3, 'and above it');
  close(eye.box.min[2], Math.sqrt(1 - 0.25 - 0.09), 'its back on the skin', 0.01);
  const pressed = m.box(0.1, 0.1, 0.1, 0).onto(head, { from: 'front', at: { x: 0.5, y: 0.3 }, sink: 0.04 });
  close(eye.middle[2] - pressed.middle[2], 0.04, 'pressed in');
  // Turned: the horn's axis runs out from the middle of the ball.
  const horn = m.prism(0.1, 0.6, 0, 8).onto(head, { from: [1, 1, 0], turn: true });
  const out = horn.middle.map((value, k) => value - [5, 2, 0][k]);
  close(Math.hypot(...out), 1 + 0.3, 'standing on the skin', 0.02);
  close(out[0] / Math.hypot(...out), Math.SQRT1_2, 'straight out', 0.03);
  assert.throws(
    () => m.box(0.1, 0.1, 0.1, 0).onto(head, { from: 'top', at: { x: 1.5 } }),
    /onto met nothing: head has no surface seen from top at x 1\.5 \(its box runs from -1 to 1\), z 0/
  );
  assert.throws(() => m.box(1, 1, 1, 0).onto(head, { from: 'above' }), /onto has no side "above"/);
});

test('a tint colours a part corner by corner, and a split makes room for the pattern without opening it', () => {
  const { parts, notes } = make(
    m => {
      const stripes = ([, y]) => (Math.round(y * 5) % 2 ? 0xff0000 : [0, 0, 1]);
      m.box(1, 1, 1, 0).ground().tint(stripes, { split: 0.12 }).name('striped');
      m.ball(0.5, 0xffffff, 2)
        .smooth()
        .tint((point, normal) => (normal[1] > 0.5 ? 0xffffff : 0))
        .name('snowed');
      m.box(1, 1, 1, 0x808080)
        .tint((point, normal, color) => color.map(value => value / 2))
        .name('dimmed');
      m.box(1, 1, 1, 0).split(0.001).name('fine');
    },
    { shade: 0 }
  );
  const [striped, snowed, dimmed, fine] = parts;
  assert.equal(openEdges(striped.positions), 0, 'cut the same way on both sides of an edge');
  close(volume(striped.positions), 1, 'and the same box', 1e-6);
  const p = striped.positions;
  let longest = 0;
  for (let i = 0; i < p.length; i += 9)
    for (let k = 0; k < 3; k++)
      longest = Math.max(longest, Math.hypot(...[0, 1, 2].map(c => p[i + k * 3 + c] - p[i + ((k + 1) % 3) * 3 + c])));
  assert.ok(longest <= 0.12, `no edge over what was asked: ${longest}`);
  const reds = new Set(striped.colors.filter((_, i) => i % 3 === 0));
  assert.deepEqual([...reds].sort(), [0, 1]);
  assert.ok(snowed.normals && snowed.colors.some(value => value === 1) && snowed.colors.some(value => value === 0));
  close(dimmed.colors[0], ((0x80 / 255 + 0.055) / 1.055) ** 2.4 / 2, 'from the colour it had', 1e-6);
  assert.ok(fine.positions.length / 9 <= 20000);
  assert.deepEqual(notes, ['split to 0.001 stopped before 20000 triangles (fine)']);
  const m = new kit.ModelBuilder();
  assert.throws(() => m.box(1, 1, 1, 0).tint(() => NaN), /the tint of box gave NaN/);
  assert.throws(() => m.box(1, 1, 1, 0).tint(() => [2, 0, 0]), /gave \[2,0,0\]/);
  assert.throws(() => m.box(1, 1, 1, 0).split(0), /longest edge/);
});

test('occlusion darkens the creases the same on every build, leaves open faces alone and gives up on too much', () => {
  const corner = m => {
    m.box(2, 0.1, 2, 0xffffff).ground().split(0.25).name('floor');
    m.box(2, 1, 0.1, 0xffffff).ground().at(0, undefined, -0.9).split(0.25).name('wall');
    m.ball(0.2, 0xffcc66).at(0.8, 0.4, 0.8).glow().name('lamp');
  };
  const bright = (entry, name) => {
    const part = entry.parts.find(one => one.name === name);
    return Array.from({ length: part.positions.length / 3 }, (_, i) => ({
      at: [...part.positions.subarray(i * 3, i * 3 + 3)],
      light: part.colors[i * 3]
    }));
  };
  const [dark, again, plain] = [{ occlusion: 0.8, shade: 0 }, { occlusion: 0.8, shade: 0 }, { shade: 0 }].map(options =>
    make(corner, options)
  );
  for (const [i, part] of dark.parts.entries()) assert.deepEqual(part.colors, again.parts[i].colors);
  assert.deepEqual(dark.notes, []);
  assert.ok(
    bright(plain, 'floor').every(({ light }) => light === 1),
    'nothing without the option'
  );
  assert.ok(
    bright(dark, 'lamp').every(({ light }) => light === 1),
    'a lamp shines as before'
  );
  const floor = bright(dark, 'floor').filter(({ at }) => at[1] > 0.09 && Math.abs(at[0]) < 0.6);
  const mean = list => list.reduce((sum, { light }) => sum + light, 0) / list.length;
  const [near, far] = [
    floor.filter(({ at }) => at[2] > -0.86 && at[2] < -0.7),
    floor.filter(({ at }) => at[2] > 0 && at[2] < 0.6)
  ];
  assert.ok(near.length && far.length);
  assert.ok(mean(near) < 0.9 && mean(far) > 0.97, `${mean(near)} by the wall, ${mean(far)} away from it`);
  // A solid alone has no crease, and more than a phone can look through is left as it is.
  const ball = make(m => m.ball(1, 0xffffff, 3).smooth(), { occlusion: 1, shade: 0 });
  assert.ok(ball.parts[0].colors.every(value => value > 0.999));
  const heavy = make(m => m.row(9, [2, 0, 0], () => m.ball(1, 0xffffff, 4)), { occlusion: 1, shade: 0 });
  assert.match(heavy.notes.join(), /occlusion was left out: the model has 46080 triangles, over 40000/);
  assert.ok(heavy.parts[0].colors.every(value => value === 1));
});

test('a corner in the crease itself is as dark as the crease, where parts touch and where one part bends in', () => {
  /** The light each corner of a part keeps, for the faces that look one way. */
  const seen = (part, way) => {
    const p = part.positions;
    const out = [];
    for (let i = 0; i < p.length; i += 9) {
      const u = [0, 1, 2].map(k => p[i + 3 + k] - p[i + k]);
      const v = [0, 1, 2].map(k => p[i + 6 + k] - p[i + k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (n[way] < 0.99 * Math.hypot(...n)) continue;
      for (let c = 0; c < 9; c += 3)
        out.push({ at: [p[i + c], p[i + c + 1], p[i + c + 2]], light: part.colors[i + c] });
    }
    return out;
  };
  const build = shape => make(shape, { occlusion: 1, shade: 0 });
  // A wall stands on a floor with its face over a row of the floor's corners: half of what either sees there is the other.
  for (const split of [0.5, 0.13]) {
    const { parts } = build(m => {
      m.box(4, 0.1, 4, 0xffffff).at(0, -0.05, 0).split(0.13);
      m.box(0.2, 4, 4, 0xffffff).at(-0.1, 2, 0).split(split);
    });
    const crease = [seen(parts[0], 1), seen(parts[1], 0)].map(list =>
      list.filter(({ at: [x, y, z] }) => Math.abs(x) < 1e-4 && Math.abs(y) < 1e-4 && Math.abs(z) < 1.9)
    );
    for (const list of crease) {
      assert.ok(list.length > 10);
      for (const { at, light } of list) assert.ok(light > 0.35 && light < 0.7, `${at} keeps ${light} of its light`);
    }
  }
  // Blocks of eight sides on one another, as `.on` leaves them, and a step cut out of one plate.
  const stacked = build(m => {
    const low = m.prism(1, 0.4, 0xffffff, 8).ground();
    m.prism(0.6, 1, 0xffffff, 8).on(low);
  });
  const foot = seen(stacked.parts[1], 2).filter(({ at }) => at[1] < 0.41);
  assert.ok(foot.length && foot.every(({ light }) => light < 0.7));
  const step = build(m => {
    m.extrude(
      [
        [0, 0],
        [2, 0],
        [2, 1],
        [1, 1],
        [1, 2],
        [0, 2]
      ],
      2,
      0xffffff
    )
      .split(0.4)
      .move(1, 1, 0);
  });
  const tread = seen(step.parts[0], 1).filter(({ at }) => Math.abs(at[1] - 1) < 1e-4 && Math.abs(at[2]) < 0.9);
  const [inner, outer] = [tread.filter(({ at }) => at[0] < 1.001), tread.filter(({ at }) => at[0] > 1.5)];
  assert.ok(inner.length && inner.every(({ light }) => light < 0.7));
  assert.ok(outer.length && outer.every(({ light }) => light > 0.95));
});

test('one option smooths the round parts of a model and leaves its edges and flat parts', () => {
  const shapes = m => {
    m.prism(0.5, 1, 0, 32).name('prism');
    m.cone(0.5, 1, 0, 32).name('cone');
    m.ball(0.5, 0, 2).name('ball');
    m.tube(
      [
        [0, 0, 0],
        [0, 1, 0],
        [1, 1, 0]
      ],
      0.1,
      0,
      24
    ).name('tube');
    m.prism(0.5, 1, 0).name('six sides');
    m.box(1, 1, 1, 0).name('box');
    m.ball(0.5, 0, 2).smooth(0).name('cut');
  };
  const smoothed = make(shapes, { smooth: true });
  const flat = make(shapes);
  const faces = part =>
    new Set(Array.from({ length: part.normals.length / 3 }, (_, i) => part.normals.subarray(i * 3, i * 3 + 3).join()))
      .size;
  const blended = part => {
    // Corners whose normal is not their face's own.
    let count = 0;
    for (let i = 0; i < part.positions.length; i += 9) {
      const { normals: n } = part;
      if ([0, 1, 2].some(k => Math.abs(n[i + k] - n[i + 3 + k]) > 1e-4)) count++;
    }
    return count;
  };
  for (const [i, part] of smoothed.parts.entries()) {
    const round = ['prism', 'cone', 'ball', 'tube'].includes(part.name);
    assert.equal(part.normals ? blended(part) > 0 : false, round, part.name);
    assert.equal(flat.parts[i].normals, undefined, 'nothing changes without it');
    if (part.normals) assert.ok(faces(part) > 0 && leastAgreement(part) > 0.7, part.name);
  }
  assert.throws(() => make(shapes, { smooth: -3 }), /smooth: true or an angle/);
});

test('the creature of its own geometry the kit shows at its top is sound, and the kit is read whole', () => {
  const source = fs.readFileSync(path.join(wingDir, 'server', 'kits', 'model3d.ts'), 'utf8');
  const example = source
    .split('\n')
    .filter(line => line.startsWith('//   '))
    .map(line => line.slice(5))
    .join('\n');
  const fox = /export const fox = ([\s\S]*?\n\}, \{[^\n]*\}\);)/.exec(example)?.[1];
  assert.ok(fox);
  const { defineModel } = kit;
  const { createSdfGeometry3D, sdfCapsule, sdfSphere, sdfUnion } = E;
  const kind = new Function(
    ...['defineModel', 'createSdfGeometry3D', 'sdfCapsule', 'sdfSphere', 'sdfUnion'],
    `return ${fox}`
  )(defineModel, createSdfGeometry3D, sdfCapsule, sdfSphere, sdfUnion);
  assert.deepEqual(checked(kind).problems, []);
  assert.deepEqual(kind.notes, []);
  // Every engine name the table gives is one the engine has.
  const [table] = /\/\/   subject[\s\S]*?\n\/\/\n/.exec(source);
  for (const [name] of table.matchAll(/\b(?:create|merge|simplify)\w+3D\b|\bsdf[A-Z]\w+/g))
    assert.equal(typeof E[name], 'function', name);
  for (const [, name] of table.matchAll(/\bm\.(\w+)/g))
    assert.equal(typeof kit.ModelBuilder.prototype[name], 'function', name);
  // A model that reads the file through an interface of 60,000 characters gets every method of a part and of `m`.
  assert.ok(source.indexOf('/** Pushes a triangle. */') < 60000);
});

test("the kit and a game that uses all of it type-check in a game's project, strictly too", async t => {
  const { ensureTsToolingFiles } = await import('../server/ts-modular.mjs');
  const { modelKitSource } = await import('../server/model-kit.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-kit-types-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  ensureTsToolingFiles(dir);
  fs.mkdirSync(path.join(dir, 'src', 'kit'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'kit', 'model3d.ts'), modelKitSource());
  fs.writeFileSync(
    path.join(dir, 'src', 'main.ts'),
    `import { createSphereGeometry3D, createStandardMaterial3D } from '@egret/3d';
import { defineModel, type Outline, type SweepOptions, type Tint, type Vec3 } from './kit/model3d.ts';
const plate: Outline = [[0, 0], [1, 0], [0, 1]];
const path: Vec3[] = [[0, 0, 0], [0, 1, 0]];
const bend: SweepOptions = { twist: share => share * 90, scale: [1, [0.5, 0.2]], up: [0, 0, 1] };
const wear: Tint = (point, normal, color) => (normal[1] > 0.5 ? 0xffffff : color);
export const kind = defineModel('all', m => {
  const own = createStandardMaterial3D({ vertexColors: true });
  const head = m.mesh('head', createSphereGeometry3D(), { color: 0xff0000, material: own, smooth: 40 }).tint(wear, { split: 0.2 });
  m.sweep(plate, path, 0, bend).onto(head, { from: [0, 1, 1], at: { x: 0.1 }, turn: 'top', sink: 0.1 }).inside();
  m.sweep(0.1, path, 0, { scale: 0, smooth: false });
  m.extrude(plate, 0.1, 0, { bevel: 0.01, steps: 2, holes: [plate] }).material(own).material('metal', { roughness: 0.2 });
  m.ring(3, 1, i => m.box(1, i + 1, 1, 0).split(0.5), { axis: [0, 1, 1] });
}, { smooth: 45, occlusion: 0.5 });
export const said: readonly string[] = kind.notes;
`
  );
  const tsc = path.join(wingDir, 'node_modules', 'typescript', 'bin', 'tsc');
  for (const flags of [[], ['--strict']]) {
    const run = spawnSync(process.execPath, [tsc, '-p', dir, '--noEmit', '--pretty', 'false', ...flags], {
      encoding: 'utf8'
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  }
});
