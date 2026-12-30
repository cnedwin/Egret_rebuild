// SPDX-License-Identifier: Apache-2.0
// Public renderers on recording devices. Verify the specialization selected at each draw, including cached draws.
// Shader compilation and pixel comparisons also need real graphics backends.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';
import { setupOptics } from './world3d-water-optics-scene.mjs';

const flags = ['reflectionMask', 'reflectionBlur', 'refractionDepthTest'];

test('the three optical choices default off and clone independently', () => {
  const material = w.createStandardMaterial3D();
  for (const flag of flags) {
    const version = material.version;
    assert.equal(material[flag], false, flag);
    material[flag] = false;
    assert.equal(material.version, version, flag);
    material[flag] = true;
    assert.ok(material.version > version, flag);
  }
  const copy = material.clone();
  for (const flag of flags) {
    assert.equal(copy[flag], true, flag);
    copy[flag] = false;
    assert.equal(material[flag], true, flag);
  }
  copy.dispose();
  material.dispose();
});

test('water forwards optical choices without advertising them to the fixed native shader', () => {
  for (const choice of flags) {
    const material = w.createWaterMaterial3D({ [choice]: true });
    for (const other of flags) assert.equal(material[other], other === choice, other);
    assert.equal(w.isBuiltinWaterMaterial3D(material), false);
    material[choice] = false;
    assert.equal(w.isBuiltinWaterMaterial3D(material), true);
    material.dispose();
  }
});

test('a submerged marker can be nearer than the original surface pixel while a pier really is in front', () => {
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ aspect: 1.6 });
  const configure = setupOptics(w, scene, camera);
  camera.updateViewMatrices();
  // Intersect the actual fixture camera ray with a horizontal plane and project the position to device depth.
  function hit(x, y, height = 0) {
    const eye = [],
      direction = [];
    camera.screenPointToRay(x / 320 - 1, 1 - y / 200, eye, direction);
    const t = (height - eye[1]) / direction[1];
    const point = eye.map((value, i) => value + t * direction[i]);
    return { point, z: camera.worldToScreenPoint([], point)[2] * 0.5 + 0.5 };
  }
  try {
    const marker = hit(323.5, 146.5, -0.85),
      pier = hit(465.5, 160.5, 0.75);
    assert.ok(Math.abs(marker.point[2] + 4.8) < 0.085 && marker.point[0] > 0 && marker.point[0] < 3.2);
    assert.ok(Math.abs(pier.point[2] - 1.1) < 0.3 && Math.abs(pier.point[0] - 1.12) < 0.32);
    // Both framebuffer conventions must use their own Y derivative and the same direction for the offset.
    for (const sign of [1, -1]) {
      const start = hit(323.5, 90.5).z;
      const slope = hit(323.5, 90.5 + sign).z - start;
      const atMarker = start + sign * 56 * slope;
      const atPier = start + sign * 70 * slope;
      assert.ok(Math.abs(atMarker - hit(323.5, 146.5).z) < 1e-6);
      assert.ok(Math.abs(atPier - hit(465.5, 160.5).z) < 1e-6);
      assert.ok(atMarker < marker.z && marker.z < start);
      assert.ok(pier.z < atPier);
    }
  } finally {
    configure.dispose();
  }
});

async function setup(t, backend) {
  const gl = backend === 'webgl2';
  const recording = gl ? recordingGL() : recordingGPU(t);
  const options = { canvas: recording.canvas, antialias: false };
  const renderer = gl
    ? createWebGL2Renderer3D(options)
    : await createWebGPURenderer3D({ ...options, device: recording.device });
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  scene.fog = { kind: 'linear', color: [0.2, 0.3, 0.4], near: 2, far: 30 };
  camera.setPosition(0, 1, 3).lookAt(0, 0, 0);
  const mirror = new w.Texture3D({ width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) });
  const material = w.createWaterMaterial3D();
  material.reflectionMap = mirror;
  const geometry = w.createBoxGeometry3D({ width: 1, height: 1, depth: 1 });
  scene.addChild(new w.Mesh3D(geometry, material));
  t.after(() => {
    renderer.dispose();
    material.dispose();
    geometry.dispose();
    mirror.dispose();
  });
  let fragment;
  if (gl) {
    const { gl: context } = recording;
    const draw = context.drawElements;
    context.drawElements = (...args) => {
      const program = context.getParameter(context.CURRENT_PROGRAM);
      fragment = program.shaders.find(shader => shader.type === context.FRAGMENT_SHADER).source;
      draw(...args);
    };
  }
  return {
    material,
    draw() {
      fragment = undefined;
      assert.equal(renderer.render(scene, camera), true);
      const { draws, refusals } = recording.take();
      assert.deepEqual(refusals, []);
      const source = gl ? fragment : draws.at(-1).source;
      assert.ok(source, backend);
      return source;
    }
  };
}

for (const backend of ['webgl2', 'webgpu']) {
  const gl = backend === 'webgl2';
  const enabled = source =>
    gl
      ? ['REFLECTION_MASK', 'REFLECTION_BLUR', 'REFRACTION_DEPTH_TEST'].map(key =>
          source.includes('#define ' + key + '\n')
        )
      : ['mirrorClear *= clamp(customized.a', 'let mirrorStep =', 'let tapDepths ='].map(code => source.includes(code));

  test(backend + ' keeps all eight combinations distinct and restores the original variant', async t => {
    const { material, draw } = await setup(t, backend);
    const original = draw();
    assert.deepEqual(enabled(original), [false, false, false]);
    const seen = new Set();
    for (let mask = 7; mask >= 0; mask--) {
      const expected = flags.map((flag, i) => (material[flag] = !!(mask & (1 << i))));
      const source = draw();
      assert.deepEqual(enabled(source), expected, 'mask ' + mask);
      seen.add(source);
      if (mask === 7) {
        // Fog cannot overwrite the mask. Keep direct light and diffuse foam out of the multiplication.
        const masked = source.indexOf('mirrorClear *= clamp(customized.a');
        const hook = source.indexOf('customized = customFragment(');
        const fog = source.indexOf('mirrorClear = 1.0 - clamp(fog');
        assert.ok(hook >= 0 && fog > hook && masked > fog);
        assert.ok(masked < source.indexOf('color += mirrored * mirrorClear'));
        // Device depth is affine in each screen's own pixel axes. Derivatives must precede divergent discards.
        const start = source.lastIndexOf(gl ? 'void main()' : 'fn fragmentMain(');
        const gradient = source.indexOf(gl ? 'dFdx(gl_FragCoord.z)' : 'dpdx(input.clip.z)', start);
        assert.ok(start >= 0 && gradient > start && gradient < source.indexOf('discard;', start));
        assert.ok(source.includes(gl ? 'dFdy(gl_FragCoord.z)' : 'dpdy(input.clip.z)'));
        const guard = source.slice(source.indexOf('tapDepths ='), source.indexOf('blockedTap ='));
        assert.equal(guard.split(gl ? 'texelFetch(uSceneDepth' : 'textureLoad(sceneDepthMap').length - 1, 4);
        assert.ok(source.includes('depthDelta.xxzz + depthDelta.ywyw'));
        assert.ok(source.includes(gl ? 'lessThan(tapDepths, waterDepths)' : 'tapDepths < waterDepths'));
        assert.ok(source.includes(gl ? 'gl_FragCoord.xyxy' : 'input.clip.xyxy'));
        assert.match(source, /mirrorStep = .*s\.roughness/);
      }
    }
    assert.equal(seen.size, 8);
    assert.equal(draw(), original);
  });

  test(backend + ' only specializes draws with the necessary resources', async t => {
    const { material, draw } = await setup(t, backend);
    for (const flag of flags) material[flag] = true;
    material.softness = 0;
    assert.deepEqual(enabled(draw()), [true, true, false]);
    material.shader = undefined;
    material.touch();
    assert.deepEqual(enabled(draw()), [false, true, false]);
    material.reflectionMap = undefined;
    material.softness = 1;
    material.touch();
    assert.deepEqual(enabled(draw()), [false, false, true]);
    material.transmission = 0;
    material.touch();
    assert.deepEqual(enabled(draw()), [false, false, false]);
  });

  test(backend + ' comparison scene keeps the same geometry and draw count while switching optics', async t => {
    const recording = gl ? recordingGL() : recordingGPU(t);
    const options = { canvas: recording.canvas, antialias: false };
    let linked = 0;
    if (gl) {
      const write = recording.gl.shaderSource;
      recording.gl.shaderSource = (shader, text) => {
        if (text.includes('vec4 customFragment(')) linked++;
        write(shader, text);
      };
    } else {
      const create = recording.device.createShaderModule;
      recording.device.createShaderModule = descriptor => {
        if (descriptor.code.includes('fn customFragment(')) linked++;
        return create(descriptor);
      };
    }
    const renderer = gl
      ? createWebGL2Renderer3D(options)
      : await createWebGPURenderer3D({ ...options, device: recording.device });
    const scene = new w.Scene3D(),
      camera = w.createPerspectiveCamera3D({ aspect: 1.6 });
    const configure = setupOptics(w, scene, camera);
    try {
      const original = scene.children.map(mesh => mesh.geometry);
      assert.equal(original.length, 10);
      let count;
      for (const mask of [0, 1, 2, 4, 7, 0]) {
        configure(!!(mask & 1), !!(mask & 2), !!(mask & 4));
        assert.equal(await renderer.preparePipelines(scene, camera), true);
        const prepared = linked;
        assert.equal(renderer.render(scene, camera), true);
        assert.equal(linked, prepared, 'the first draw reuses the prepared optical shader');
        const { draws, refusals } = recording.take();
        assert.deepEqual(refusals, []);
        assert.ok(draws.length >= original.length);
        count ??= draws.length;
        assert.equal(draws.length, count);
        assert.ok(scene.children.every((mesh, i) => mesh.geometry === original[i]));
      }
      assert.equal(linked, 5, 'the unmodified optical shader is reused on return');
    } finally {
      configure.dispose();
      renderer.dispose();
    }
    assert.equal(scene.children.length, 0);
  });
}
