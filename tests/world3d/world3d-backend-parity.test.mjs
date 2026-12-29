// SPDX-License-Identifier: Apache-2.0
// The WebGL2 and WebGPU World3D renderers draw the same small scenes on the recording stand-ins of
// tests/fixtures/world3d-recording.mjs, through the public entries. Every field of every material draw must agree, and
// neither backend may ask for what a device would refuse, except where the table below names a difference with its
// reason. A named difference that is no longer observed fails too, so the table cannot outlive what it describes.
// These are requests, not pixels: a rendering change still needs its real-browser gates.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  Texture3D,
  createBoxGeometry3D,
  createDirectionalLight3D,
  createPerspectiveCamera3D,
  createPlaneGeometry3D,
  createStandardMaterial3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU, withoutFields } from '../fixtures/world3d-recording.mjs';

/**
 * Where the two backends differ on purpose, or have not been brought together yet. `field` names a draw field, the
 * base size of the compressed allocations (`textures`), or a refusal (`refusal:<kind>`) seen on `backend`.
 */
const DIFFERENCES = [
  {
    scene: 'compressed-etc2',
    field: 'textures',
    reason:
      'WebGPU allocates block-compressed textures in whole 4x4 blocks, as world3d.md documents; WebGL2 allocates the authored size'
  },
  {
    scene: 'compressed-bc1',
    field: 'textures',
    reason:
      'WebGPU allocates block-compressed textures in whole 4x4 blocks, as world3d.md documents; WebGL2 allocates the authored size'
  },
  {
    scene: 'compressed-bc1',
    field: 'refusal:compressed-extent',
    backend: 'webgl2',
    reason:
      'The S3TC and BPTC extensions require a level-0 base in whole 4x4 blocks; documented in world3d.md, not solved in 7.3'
  },
  {
    scene: 'shadow-caster',
    field: 'offset',
    reason:
      'Shadow depth bias is stated in the units of each depth format: (1.5, 4) on 24-bit depth, slope 1.5 and constant 2 on depth32float'
  },
  {
    scene: 'shadow-depth-test-off',
    field: 'offset',
    reason:
      'Shadow depth bias is stated in the units of each depth format: (1.5, 4) on 24-bit depth, slope 1.5 and constant 2 on depth32float'
  },
  {
    scene: 'view-partly-outside',
    field: 'rect',
    reason:
      'P2 (#78), documented for 7.3: WebGL2 clips a view rectangle at the edge of the output, WebGPU moves or squeezes it inside'
  },
  {
    scene: 'view-outside',
    field: 'rect',
    reason:
      'P2 (#78), documented for 7.3: WebGL2 draws nothing visible for a view rectangle outside the output, WebGPU squeezes it into the edge column'
  }
];

const camera = () => {
  const made = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  made.setPosition(0, 0, 6).lookAt(0, 0, 0);
  return made;
};
const box = (material, setup) => {
  const mesh = new Mesh3D(createBoxGeometry3D({}), material);
  setup?.(mesh);
  return mesh;
};
const compressed = format => {
  // One 18x18 level: 5x5 blocks of 8 or 16 bytes.
  const bytes = format === 'bc1' || format === 'etc2-rgb8' ? 8 : 16;
  return new Texture3D({ width: 18, height: 18, format, levels: [new Uint8Array(25 * bytes)] }, { mipmaps: false });
};

/** Each scene builds fresh objects, so the two renderers share nothing but the description. */
const SCENES = {
  plain: () => ({ nodes: [box(createStandardMaterial3D({}))] }),
  'folded-nonuniform': () => ({
    nodes: Array.from({ length: 8 }, (_, i) =>
      box(createStandardMaterial3D({}), mesh => mesh.setPosition(i * 0.25 - 1, 0, 0).setScale(1, 2, 3))
    )
  }),
  'instances-over-capacity': () => {
    const mesh = new InstancedMesh3D(createBoxGeometry3D({}), createStandardMaterial3D({}), 4);
    for (let i = 0; i < 4; i++) mesh.setTransformAt(i, [i - 1.5, 0, 0]);
    mesh.count = 9;
    return { nodes: [mesh] };
  },
  wireframe: () => ({ nodes: [box(createUnlitMaterial3D({ wireframe: true }))] }),
  blending: () => ({
    nodes: ['normal', 'additive', 'multiply', 'premultiplied'].map((blending, i) =>
      box(createUnlitMaterial3D({ alphaMode: 'blend', opacity: 0.5, blending }), mesh =>
        mesh.setPosition(i - 1.5, 0, 0)
      )
    )
  }),
  mirrored: () => ({ nodes: [box(createStandardMaterial3D({}), mesh => mesh.setScale(-1, 1, 1))] }),
  'polygon-offset': () => {
    const material = createStandardMaterial3D({});
    material.polygonOffset = [1, 2];
    return { nodes: [box(material)] };
  },
  'depth-test-off': () => ({ nodes: [box(createStandardMaterial3D({ depthTest: false }))] }),
  'shadow-caster': () => shadowScene(createStandardMaterial3D({})),
  'shadow-depth-test-off': () => shadowScene(createStandardMaterial3D({ depthTest: false })),
  'view-partly-outside': () => ({ nodes: [box(createStandardMaterial3D({}))], viewport: [-0.25, 0.25, 0.5, 1] }),
  'view-outside': () => ({ nodes: [box(createStandardMaterial3D({}))], viewport: [1.5, 0, 0.5, 1] }),
  'compressed-etc2': () => ({ nodes: [box(createUnlitMaterial3D({ map: compressed('etc2-rgb8') }))] }),
  'compressed-bc1': () => ({ nodes: [box(createUnlitMaterial3D({ map: compressed('bc1') }))] })
};
function shadowScene(material) {
  const light = createDirectionalLight3D({});
  light.castShadow = true;
  light.setPosition(2, 4, 3);
  const caster = box(material, mesh => {
    mesh.castShadow = true;
  });
  const ground = new Mesh3D(createPlaneGeometry3D({ width: 6, height: 6 }), createStandardMaterial3D({}));
  ground.receiveShadow = true;
  ground.setPosition(0, -1, 0).setRotation(-Math.PI / 2, 0, 0);
  return { nodes: [light, caster, ground] };
}
function build(name) {
  const description = SCENES[name]();
  const scene = new Scene3D();
  const view = camera();
  scene.addChild(view);
  for (const node of description.nodes) scene.addChild(node);
  return { scene, camera: view, viewport: description.viewport };
}

/** What one backend did for one frame of a scene, without the shader text. */
function described(log) {
  return {
    draws: log.draws.map(draw => withoutFields(draw, ['source'])),
    refusals: log.refusals.map(refusal => refusal.kind),
    textures: log.textures.filter(item => (item.level ?? 0) === 0).map(item => [item.width, item.height])
  };
}
async function renderBoth(t, name) {
  const gl = recordingGL();
  const webgl2 = createWebGL2Renderer3D({ canvas: gl.canvas, antialias: false });
  const a = build(name);
  webgl2.viewport = a.viewport;
  assert.equal(webgl2.render(a.scene, a.camera), true);
  const gpu = recordingGPU(t);
  const webgpu = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, antialias: false });
  const b = build(name);
  webgpu.viewport = b.viewport;
  assert.equal(webgpu.render(b.scene, b.camera), true);
  return { webgl2: described(gl.take()), webgpu: described(gpu.take()) };
}

/** Remove a named difference from both descriptions after checking that it is still there. */
function settle(name, sides, difference) {
  const { field, backend } = difference;
  if (field.startsWith('refusal:')) {
    const kind = field.slice('refusal:'.length);
    for (const side of backend === 'both' ? ['webgl2', 'webgpu'] : [backend]) {
      assert.ok(sides[side].refusals.includes(kind), `${name}: ${side} no longer refuses ${kind}; remove the entry`);
      sides[side].refusals = sides[side].refusals.filter(item => item !== kind);
    }
    return;
  }
  if (field === 'textures') {
    assert.notDeepEqual(sides.webgl2.textures, sides.webgpu.textures, `${name}: textures agree; remove the entry`);
    sides.webgl2.textures = sides.webgpu.textures = [];
    return;
  }
  const differs = sides.webgl2.draws.some(
    (draw, i) => JSON.stringify(draw[field]) !== JSON.stringify(sides.webgpu.draws[i]?.[field])
  );
  assert.ok(differs, `${name}: ${field} agrees on both backends; remove the entry`);
  for (const side of ['webgl2', 'webgpu'])
    sides[side].draws = sides[side].draws.map(draw => withoutFields(draw, [field]));
}

for (const name of Object.keys(SCENES)) {
  test(`BP ${name}: both backends draw the same and ask for nothing a device refuses`, async t => {
    const sides = await renderBoth(t, name);
    assert.ok(sides.webgl2.draws.length > 0, 'the scene draws');
    for (const difference of DIFFERENCES.filter(item => item.scene === name)) settle(name, sides, difference);
    assert.deepEqual(sides.webgl2, sides.webgpu);
    assert.deepEqual(sides.webgl2.refusals, []);
  });
}

test('BP every named difference has a scene and a reason', () => {
  for (const difference of DIFFERENCES) {
    assert.ok(Object.hasOwn(SCENES, difference.scene), difference.scene);
    assert.ok(difference.reason.length > 20, difference.scene + ' ' + difference.field);
  }
});

test('BP a material without depth test neither tests nor writes depth when drawn, yet casts its shadow', async t => {
  // depthTest false keeps its WebGL2 meaning on both backends: no test and no write in the passes that draw it. Shadow
  // maps ignore it, so the caster always tests and writes depth there.
  for (const name of ['depth-test-off', 'shadow-depth-test-off']) {
    const sides = await renderBoth(t, name);
    for (const side of ['webgl2', 'webgpu']) {
      const shadow = sides[side].draws.filter(draw => draw.pass === 'depth-only'),
        drawn = sides[side].draws.filter(draw => draw.pass !== 'depth-only');
      if (name === 'shadow-depth-test-off') {
        assert.ok(shadow.length > 0, `${side} draws the caster into the shadow map`);
        for (const draw of shadow) assert.deepEqual([draw.depthTest, draw.depthWrite], [true, true], `${side} shadow`);
      }
      // The box is the first lit draw of both scenes.
      assert.deepEqual([drawn[0].depthTest, drawn[0].depthWrite], [false, false], `${side} ${name}`);
    }
  }
});

// A later mesh can edit the arrays or replace the index after an earlier draw was collected.
// The recorder observes the upload separately from the device's eventual draw request.
async function drawProbe(t, backend) {
  const gpu = backend === 'webgpu';
  const recorder = gpu ? recordingGPU(t) : recordingGL();
  const options = { canvas: recorder.canvas, antialias: false };
  const renderer = gpu
    ? await createWebGPURenderer3D({ ...options, device: recorder.device })
    : createWebGL2Renderer3D(options);
  t.after(() => renderer.dispose());
  recorder.take();
  return { renderer, recorder };
}

for (const backend of ['webgl2', 'webgpu']) {
  for (const edit of ['failed touch', 'shorter index']) {
    test(`BP ${backend} refuses a ${edit} in a later mesh hook before uploading the earlier mesh`, async t => {
      const { renderer, recorder } = await drawProbe(t, backend);
      const scene = new Scene3D(),
        eye = camera(),
        material = createStandardMaterial3D({});
      const first = scene.addChild(box(material)),
        second = scene.addChild(box(material));
      const position = first.geometry.getAttribute('position'),
        old = position.data[3];
      const invalid = { code: 'WORLD3D_INPUT_INVALID', detail: /position.*vertex 1/ };
      second.beforeRender = () => {
        if (edit === 'shorter index') first.geometry.setIndex([0, 1, 2]);
        else {
          position.data[3] = NaN;
          assert.throws(() => position.touch(), invalid);
        }
      };
      assert.throws(
        () => renderer.render(scene, eye),
        edit === 'failed touch'
          ? invalid
          : {
              code: 'WORLD3D_INPUT_INVALID',
              detail: /index.*36.*3/
            }
      );
      const { uploads, draws, refusals } = recorder.take();
      const fromPosition = upload => upload.source === position.data || upload.source === position.data.buffer;
      assert.ok(!uploads.some(fromPosition));
      assert.deepEqual([draws, refusals], [[], []]);
      second.beforeRender = undefined;
      position.data[3] = old;
      position.touch();
      assert.equal(renderer.render(scene, eye), true);
      const repaired = recorder.take();
      assert.ok(repaired.uploads.some(fromPosition));
      assert.deepEqual(
        repaired.draws.map(d => d.count),
        [edit === 'shorter index' ? 3 : 36, 36]
      );
      assert.deepEqual(repaired.refusals, []);
    });
  }

  for (const shadow of [false, true]) {
    test(`BP ${backend} checks the material range before a ${shadow ? 'shadow' : 'color'} draw`, async t => {
      const { renderer, recorder } = await drawProbe(t, backend);
      const scene = new Scene3D(),
        eye = camera(),
        material = createStandardMaterial3D({});
      const mesh = scene.addChild(box([material]));
      if (shadow) {
        mesh.castShadow = true;
        scene.addChild(createDirectionalLight3D({ castShadow: true }).setPosition(2, 4, 3));
      }
      mesh.geometry.clearGroups().addGroup(0, 39);
      assert.throws(() => renderer.render(scene, eye), { code: 'WORLD3D_INPUT_INVALID', detail: /index.*39.*36/ });
      const rejected = recorder.take();
      assert.deepEqual([rejected.draws, rejected.refusals], [[], []]);
      mesh.geometry.clearGroups().addGroup(1, 3);
      assert.equal(renderer.render(scene, eye), true);
      const fixed = recorder.take();
      const part = ['canvas', 1, 3];
      assert.deepEqual(
        fixed.draws.map(d => [d.pass, d.first, d.count]),
        shadow ? [['depth-only', 1, 3], part] : [part]
      );
      assert.deepEqual(fixed.refusals, []);
    });
  }

  test(`BP ${backend} validates vertex subranges only when a material list uses them`, async t => {
    const { renderer, recorder } = await drawProbe(t, backend);
    const scene = new Scene3D(),
      eye = camera(),
      material = createStandardMaterial3D({});
    const mesh = scene.addChild(box([material]));
    const geometry = mesh.geometry.setIndex(undefined);
    for (const [start, count] of [
      [22, 3],
      [-1, 3],
      [1.5, 3],
      [0, -3],
      [0, 4],
      [0, Infinity]
    ]) {
      geometry.clearGroups().addGroup(start, count);
      assert.throws(() => renderer.render(scene, eye), { code: 'WORLD3D_INPUT_INVALID', detail: /vertex/ });
    }
    geometry.topology = 'lines';
    geometry.clearGroups().addGroup(1, 3);
    assert.throws(() => renderer.render(scene, eye), { code: 'WORLD3D_INPUT_INVALID', detail: /line/ });
    assert.deepEqual(recorder.take().draws, []);
    mesh.material = material;
    assert.equal(renderer.render(scene, eye), true);
    assert.deepEqual(
      recorder.take().draws.map(d => d.count),
      [geometry.vertexCount]
    );
    mesh.material = [material];
    for (const [topology, count] of [
      ['lines', 2],
      ['line-strip', 3],
      ['points', 1]
    ]) {
      geometry.topology = topology;
      geometry.clearGroups().addGroup(1, count);
      assert.equal(renderer.render(scene, eye), true);
      const accepted = recorder.take();
      assert.deepEqual(
        accepted.draws.map(d => [d.indexed, d.first, d.count]),
        [[false, 1, count]]
      );
      assert.deepEqual(accepted.refusals, []);
    }
  });
}

test('BP WebGL2 checks a rejected position edit after yielding for a geometry upload', async t => {
  const { renderer, recorder } = await drawProbe(t, 'webgl2');
  const geometry = createBoxGeometry3D({}),
    position = geometry.getAttribute('position');
  const pending = renderer.prepareGeometries([geometry]);
  position.data[3] = NaN;
  const invalid = { code: 'WORLD3D_INPUT_INVALID', detail: /position.*vertex 1/ };
  assert.throws(() => position.touch(), invalid);
  await assert.rejects(pending, invalid);
  assert.deepEqual(recorder.take().uploads, []);
});
