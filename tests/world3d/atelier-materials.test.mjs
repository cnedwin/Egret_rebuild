// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as W from '@egret/engine/world3d';
import { assembleActor } from '../../examples/open-world/atelier/actor.mjs';
import { compile, drawing, normals } from '../../examples/open-world/atelier/batch.mjs';
import { hair } from '../../examples/open-world/atelier/hair.mjs';
import { studyIdentity } from '../../examples/open-world/atelier/identity.mjs';
import { wardrobe } from '../../examples/open-world/atelier/looks.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';
import { robes } from '../../examples/open-world/atelier/robes.mjs';
import { design, ears, features } from '../../examples/open-world/atelier/sculpt.mjs';

function legacy({ materialUse, cavity, ...m }) {
  return m;
}

test('every study keeps its original materials across palette collisions and single-channel edits', () => {
  for (const id of [0, 1, 2, 3]) {
    const p = design(id);
    p.longCoat = true;
    const create = wardrobe(W, p, [], {});
    for (const [role, draw] of Object.entries({ body: robes, hair, face: features, ears })) {
      const g = drawing(true);
      draw(g, p, {});
      const uses = [];
      for (const { m, col } of g.batches.values()) {
        function kind(paint) {
          const material = create(role, paint, !!col.length);
          try {
            return material.kind ?? material.shading;
          } finally {
            material.dispose();
          }
        }
        const use = kind(legacy(m));
        uses.push(use);
        assert.equal(m.materialUse, use);
        assert.equal(kind(m), use);
        for (const color of [
          p.skin,
          0x211923,
          0x326b68,
          0x124578,
          0x532d1b,
          0xffebda,
          m.color ^ 1,
          m.color ^ 0x100,
          m.color ^ 0x10000
        ])
          assert.equal(kind({ ...m, color }), use);
        assert.equal(kind({ ...m, tag: use === 'skin' ? 'eye' : 'skin', color: 0x124578 }), use);
      }
      const count = use => uses.filter(value => value === use).length;
      assert.equal(count('silk'), role === 'body' ? [5, 3, 4, 0][id] : 0);
      assert.equal(count('skin'), role === 'face' || role === 'ears' ? 1 : 0);
      assert.equal(count('hair'), role === 'hair' ? 1 : 0);
      assert.equal(count('eye'), role === 'face' ? 1 : 0);
    }
  }
});

test('same-colour batches stay distinct without turning skin shading into a skinning instruction', () => {
  const color = 0x326b68;
  const { meshes } = compile(g => {
    const plane = (u, v) => [u, v, 0, 1, 1, 1];
    for (const use of ['skin', 'silk', 'standard']) g.grid(g.surface(use, color), 2, 2, plane);
    g.grid({ ...g.surface('standard', color), tag: 'skin' }, 2, 2, plane);
  });
  const [skin, silk, plain, rigged] = meshes;
  assert.equal(meshes.length, 4);
  assert.deepEqual(skin.data, plain.data);
  assert.deepEqual(silk.data, plain.data);
  assert.equal(skin.data.weights, undefined);
  assert.ok(rigged.data.weights && rigged.data.joints);
  assert.notDeepEqual(rigged.data.uvs, plain.data.uvs);
  const g = drawing();
  const create = wardrobe(W, design(0), [], {});
  for (const [role, rgb, expected] of [
    ['body', color, 'silk'],
    ['hair', 0x211923, 'hair']
  ]) {
    const material = create(role, g.mat(rgb), false);
    try {
      assert.equal(material.kind, expected);
    } finally {
      material.dispose();
    }
  }
});

async function head(job, clay) {
  const actor = await assembleActor(W, job, { clay });
  try {
    const meshes = [];
    actor.head.pivot.traverse(node => {
      if (node instanceof W.Mesh3D) meshes.push(node);
    });
    const visibility = [false, true].map(on => {
      actor.ornaments(on);
      return meshes.map(node => node.visible);
    });
    const parts = meshes.map(({ geometry, material }) => ({
      kind: material.kind ?? material.shading,
      indices: geometry.index.data,
      position: geometry.getAttribute('position').data,
      normal: geometry.getAttribute('normal').data,
      uv: geometry.getAttribute('uv').data,
      joints: geometry.getAttribute('joints')?.data,
      weights: geometry.getAttribute('weights')?.data
    }));
    return { visibility, parts };
  } finally {
    actor.dispose();
  }
}

test('recolouring before assembly preserves ear visibility, hair weights and the clay study', async () => {
  const job = preparePortrait(studyIdentity(0), 'play');
  const old = structuredClone(job);
  const { skin } = design(0);
  for (const group of ['collar', 'face', 'locks', 'ornaments']) {
    for (const mesh of old[group].meshes) mesh.m = legacy(mesh.m);
    for (const { m } of job[group].meshes) m.color = m.materialUse === 'skin' || m.cavity ? 0x532d1b : skin;
  }
  const normal = await head(old, false);
  assert.ok(normal.parts.some(part => part.kind === 'hair' && part.weights));
  assert.notDeepEqual(normal.visibility[0], normal.visibility[1]);
  assert.deepEqual(await head(job, false), normal);
  const clay = await head(old, true);
  assert.equal(clay.parts.length, 4); // Face, eyes, inside of the mouth and ears.
  assert.deepEqual(await head(job, true), clay);
});

test('only coincident rounded rims weld, even when distant vertex keys share a bucket', () => {
  // The first and second triangles meet at the rounded origin. The third
  // starts 20,000 quantization steps away and its normal must stay separate.
  const positions = [
    0, 0, 0, 1, 0, 0, 0, 1, 0,
    -0.00004, 0, 0, -0.00004, 1, 0, -0.00004, 0, 1,
    2, 0, 0, 2, 0, 1, 3, 0, 0
  ];
  const indices = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const result = normals(positions, indices, true);
  const diagonal = Math.fround(Math.SQRT1_2);
  assert.deepEqual([...result.slice(0, 3)], [diagonal, 0, diagonal]);
  assert.deepEqual([...result.slice(9, 12)], [diagonal, 0, diagonal]);
  assert.deepEqual([...result.slice(18, 21)], [0, 1, 0]);
});

test('a position-only expression preserves the painted study coordinates and topology', () => {
  const p = design(3);
  robes(drawing(true), p); // The collar defines the neck chart.
  const pose = { blink: 1, jaw: 0.74, smile: 0.83, round: 0.22, brow: 0.5 };
  const painted = drawing(true);
  const morph = drawing(true);
  features(painted, p, pose);
  features(morph, p, pose, false);
  assert.deepEqual([...morph.batches.keys()], [...painted.batches.keys()]);
  for (const [key, mesh] of painted.batches) {
    const part = morph.batches.get(key);
    assert.deepEqual(part.pos, mesh.pos);
    assert.deepEqual(part.idx, mesh.idx);
  }
});
