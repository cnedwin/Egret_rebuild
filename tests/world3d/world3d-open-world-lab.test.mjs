// SPDX-License-Identifier: Apache-2.0
// The open world examples without a browser: what the example server hands out of their folder, and that the figure
// made in code has the triangles and bones a stress scene asks it for.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as world3d from '@egret/engine/world3d';
import { createExampleServer } from '../../tools/serve-example.mjs';
import { createFigure } from '../../examples/open-world/kit/figure.mjs';

test('OW01 the example server lists the scenes and serves their folder, and only its kinds of file', async t => {
  const server = createExampleServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const get = path => fetch(`http://127.0.0.1:${server.address().port}/examples/open-world/${path}`);
  const names = await (await get('examples.json')).json();
  assert.ok(names.includes('empty') && names.includes('figures'));
  assert.ok(!names.includes('lab'), 'the shared script is not a scene');
  for (const path of [
    'index.html',
    'lab.html?name=empty',
    'lab.mjs',
    'kit/kit.mjs',
    'README.md',
    ...names.map(n => n + '.mjs')
  ])
    assert.equal((await get(path)).status, 200, path);
  for (const path of ['kit', 'lab.sh', 'missing.mjs']) assert.equal((await get(path)).status, 404, path);
});

test('OW02 a figure has the triangles and bones asked for, and every point follows bones with weights that add to 1', () => {
  // Textures are left out: the figure takes them from the kit when it has them.
  const kit = { cloth: {} };
  for (const [triangles, bones] of [
    [120000, 160],
    [6000, 64]
  ]) {
    const figure = createFigure(world3d, kit, { triangles, bones });
    assert.equal(figure.skeleton.bones.length, bones);
    assert.ok(Math.abs(figure.triangles / triangles - 1) < 0.05, `${figure.triangles} for ${triangles}`);
    for (const mesh of Object.values(figure.meshes)) {
      const joints = mesh.geometry.getAttribute('joints').data,
        weights = mesh.geometry.getAttribute('weights').data;
      for (let i = 0; i < weights.length; i += 4) {
        const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3];
        assert.ok(Math.abs(sum - 1) < 1e-5, `${mesh.name} ${sum}`);
        assert.ok(Math.max(joints[i], joints[i + 1], joints[i + 2], joints[i + 3]) < bones);
      }
    }
  }
});
