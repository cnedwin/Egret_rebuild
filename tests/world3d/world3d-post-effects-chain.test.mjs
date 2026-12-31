// SPDX-License-Identifier: Apache-2.0
// Reflections, automatic exposure, motion blur, color tables and the numbers of a pass in the chain, through the
// public entries on stand-in devices that name every pass. Which passes run, what they keep for a view and what they
// let go is said here; pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IndirectLight3D,
  LightProbeVolume3D,
  RenderTarget3D,
  createOrthographicCamera3D,
  createPerspectiveCamera3D,
  createWater3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import {
  POST_PASS_LIMITS_3D,
  createAutoExposure3D,
  createColorGrade3D,
  createColorLut3D,
  createCustomPost3D,
  createMotionBlur3D,
  createPostPass3D,
  createScreenReflections3D,
  createWebGPURenderer3D
} from '@egret/engine/webgpu/world3d';
import { boxScene, glRecorder, gpuRecorder, labelOf } from '../fixtures/world3d-post-recording.mjs';

const table = () => createColorLut3D({ size: 2, data: new Float32Array(24) });
const EFFECTS = {
  reflections: createScreenReflections3D,
  motionBlur: createMotionBlur3D,
  autoExposure: createAutoExposure3D,
  lut: () => createColorGrade3D({ lut: table() })
};
const every = () => Object.fromEntries(Object.entries(EFFECTS).map(([name, make]) => [name, make()]));

async function webgpu(t, size = { width: 64, height: 32 }) {
  const recorder = gpuRecorder(t, size);
  const renderer = await createWebGPURenderer3D({ canvas: recorder.canvas, device: recorder.device, antialias: false });
  t.after(() => renderer.dispose());
  const { scene, camera } = boxScene();
  const { postProcess: post } = renderer;
  Object.assign(post, { enabled: true, bloom: false, fxaa: false });
  const frame = (target, eye = camera) => {
    recorder.passes.length = 0;
    assert.equal(renderer.render(scene, eye, target), true);
    return recorder.passes.map(labelOf);
  };
  const chain = (...from) => frame(...from).filter(label => label.startsWith('post/'));
  return { ...recorder, renderer, post, scene, camera, frame, chain };
}
/** What the chain ran, each effect once. */
const steps = labels => [
  ...new Set(labels.map(label => (/^post\/(?:pass\/)?\w+/.exec(label) ?? [label])[0].replace('post/', '')))
];

test('PC01 each effect runs where it belongs, is told as active, and leaves nothing in the chain when it goes', async t => {
  const { chain, post, renderer } = await webgpu(t);
  const usual = chain(),
    ran = {
      reflections: ['reflections', 'composite'],
      motionBlur: ['motionBlur', 'composite'],
      autoExposure: ['autoExposure', 'composite'],
      lut: ['composite']
    };
  assert.deepEqual(usual, ['post/composite']);
  for (const [name, make] of Object.entries(EFFECTS)) {
    const effect = (post[name] = make());
    const on = chain();
    assert.deepEqual(steps(on), ran[name], name);
    assert.deepEqual(renderer.info.features, { [name]: 'active' });
    effect.enabled = false;
    assert.deepEqual(chain(), usual, name + ' switched off');
    assert.deepEqual(renderer.info.features, {});
    effect.enabled = true;
    assert.deepEqual(chain(), on, name + ' on again');
    post[name] = undefined;
    assert.deepEqual(chain(), usual, name + ' taken away');
  }
});

test('PC02 all of them keep one order around the passes of the application', async t => {
  const { chain, post } = await webgpu(t);
  Object.assign(post, every(), { bloom: true, renderScale: 0.5 });
  const wgsl = 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return color; }';
  post.passes = ['scene', 'hdr', 'display'].map(stage => createPostPass3D({ key: stage, stage, wgsl }));
  assert.deepEqual(steps(chain()), [
    'reflections',
    'pass/scene',
    'upscale',
    'motionBlur',
    'pass/hdr',
    'autoExposure',
    'down',
    'up',
    'composite',
    'pass/display'
  ]);
});

test('PC03 a settled frame with every effect makes no bind group, texture or pipeline', async t => {
  const { frame, post, counts } = await webgpu(t);
  Object.assign(post, every(), { bloom: true, fxaa: true, renderScale: 0.5 });
  for (let i = 0; i < 4; i++) frame();
  const before = { ...counts };
  for (let i = 0; i < 6; i++) frame();
  assert.deepEqual(counts, before);
});

test('PC04 the pictures of an effect go back some frames after it was switched off', async t => {
  const { frame, post, counts } = await webgpu(t);
  frame();
  const { live } = counts;
  Object.assign(post, { reflections: createScreenReflections3D(), motionBlur: createMotionBlur3D() });
  frame();
  assert.ok(counts.live > live + 8);
  post.reflections.enabled = post.motionBlur.enabled = false;
  for (let i = 0; i < 70; i++) frame();
  // The normals and the movement of the scene pass stay with its other surfaces for as long as it has their size.
  assert.ok(counts.live <= live + 2, counts.live + ' are left of ' + live);
});

test('PC05 every view adapts by itself, and what it kept goes when it is no longer drawn', async t => {
  const { frame, post, passes, counts, camera } = await webgpu(t);
  post.autoExposure = createAutoExposure3D();
  const other = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  other.setPosition(3, 2, 6).lookAt(0, 0, 0);
  const target = new RenderTarget3D(32, 32);
  t.after(() => target.dispose());
  const adapted = (...from) => {
    frame(...from);
    return passes.find(pass => labelOf(pass) === 'post/autoExposure/adapt').color;
  };
  const main = new Set(),
    small = new Set();
  for (let i = 0; i < 4; i++) {
    main.add(adapted(undefined, camera));
    small.add(adapted(target, other));
  }
  // One is written while the other is read.
  assert.equal(main.size, 2);
  assert.equal(small.size, 2);
  assert.ok([...main].every(surface => !small.has(surface)));
  const gone = new Set();
  for (const surface of [...main, ...small]) surface.destroy = () => gone.add(surface);
  for (let i = 0; i < 260; i++) frame(undefined, camera);
  assert.deepEqual(gone, small);
  const inTurn = () => {
    const { textures } = counts;
    for (let i = 0; i < 6; i++) {
      frame(undefined, camera);
      frame(target, other);
    }
    return counts.textures - textures;
  };
  inTurn();
  const made = inTurn();
  post.autoExposure.enabled = false;
  assert.equal(made, inTurn(), 'two sizes in turn make nothing more than they do without it');
});

test('PC06 the exposure measures the fog of an older hook as well', async t => {
  const { chain, post } = await webgpu(t);
  post.autoExposure = createAutoExposure3D();
  post.custom = createCustomPost3D({
    key: 'fog',
    wgsl: 'fn customPost(color: vec3f, uv: vec2f) -> vec3f { return color; }'
  });
  const labels = chain();
  assert.equal(labels[0], 'post/settle|fog');
  assert.match(labels[1], /^post\/autoExposure\/meter/);
  assert.ok(!labels.at(-1).includes('|fog'), 'and it is not drawn twice');
});

test('PC07 a table is uploaded once, again when it says it changed, and a disposed one grades nothing', async t => {
  const { chain, frame, post, device, counts } = await webgpu(t);
  const uploads = [];
  device.queue.writeTexture = to => to.texture.descriptor.dimension === '3d' && uploads.push(to.texture);
  const lut = table();
  post.lut = createColorGrade3D({ lut });
  assert.match(chain()[0], /grade:lut/);
  frame();
  assert.equal(uploads.length, 1);
  lut.touch();
  frame();
  assert.equal(uploads.length, 2);
  assert.equal(uploads[1], uploads[0]);
  const { live } = counts;
  lut.dispose();
  assert.equal(counts.live, live - 1);
  assert.deepEqual(chain(), ['post/composite']);
});

test('PC08 what does not come from its factory is refused by name', async t => {
  const { frame, post } = await webgpu(t);
  const makers = {
    reflections: /createScreenReflections3D/,
    autoExposure: /createAutoExposure3D/,
    motionBlur: /createMotionBlur3D/,
    lut: /createColorGrade3D/
  };
  for (const [name, maker] of Object.entries(makers)) {
    post[name] = { enabled: true };
    assert.throws(
      () => frame(),
      error => {
        assert.equal(error.code, 'WORLD3D_INPUT_INVALID');
        assert.match(error.message, new RegExp('postProcess\\.' + name));
        assert.match(error.message, maker);
        return true;
      }
    );
    post[name] = undefined;
  }
  frame();
});

test('PC09 the pipelines of both states are made ahead, and switching makes none', async t => {
  const { frame, post, scene, camera, renderer, counts } = await webgpu(t);
  Object.assign(post, every());
  assert.equal(await renderer.preparePipelines(scene, camera), true);
  const effects = Object.keys(EFFECTS).map(name => post[name]);
  for (const effect of effects) effect.enabled = false;
  assert.equal(await renderer.preparePipelines(scene, camera), true);
  const { pipelines } = counts;
  frame();
  for (const effect of effects) effect.enabled = true;
  frame();
  frame();
  assert.equal(counts.pipelines, pipelines);
});

test('PC10 after the device is lost, another one draws the same chain', async t => {
  const { chain, post, renderer, lose, counts } = await webgpu(t);
  Object.assign(post, every(), { bloom: true });
  chain();
  const labels = chain(),
    { live } = counts;
  await renderer.restoreDevice(await lose());
  // What the lost device had went with it.
  counts.live = 0;
  assert.deepEqual(chain(), labels);
  chain();
  assert.ok(counts.live <= live, counts.live + ' are more than ' + live);
  const settled = { ...counts };
  chain();
  assert.deepEqual(counts, settled);
});

const dataWgsl = 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return color * postData(1).rgb; }',
  dataGlsl = 'vec3 postPass(vec3 color, vec2 uv) { return color * postData(1).rgb; }';

test('PC11 the numbers of a pass reach the shader as they are in each frame', async t => {
  const { frame, post, writes, passes } = await webgpu(t);
  const data = Float32Array.from({ length: 10 }, (_, i) => i + 0.5);
  const pass = createPostPass3D({ key: 'numbers', stage: 'scene', wgsl: dataWgsl, data });
  assert.equal(pass.data, data);
  post.passes = [pass];
  frame();
  data[9] = 77;
  writes.length = 0;
  frame();
  const [, sent] = writes.find(([buffer]) => buffer.size === 4096);
  assert.deepEqual([...sent.subarray(0, 12)], [...data, 0, 0]);
  const drawn = passes.find(({ label }) => label === 'post/pass/numbers' || label?.startsWith('post/pass/numbers'));
  assert.ok(drawn.groups[0].descriptor.entries.some(entry => entry.binding === 9));
});

test('PC12 WebGL2 gives the same numbers as a texture, whole', t => {
  const { renderer, post, frame, gl } = webgl2(t);
  const uploads = [],
    unpack = new Map();
  gl.pixelStorei = (name, value) => unpack.set(name, value);
  gl.texImage2D = (...upload) =>
    upload[2] === gl.RGBA32F &&
    upload[3] === 256 &&
    uploads.push({ upload, values: [...upload[8]], premultiplied: unpack.get(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) });
  const data = Float32Array.from({ length: 1024 }, (_, i) => i);
  post.passes = [createPostPass3D({ key: 'numbers', stage: 'scene', glsl: dataGlsl, wgsl: dataWgsl, data })];
  frame();
  data[1023] = -3;
  unpack.set(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  frame();
  assert.equal(renderer.info.features['pass:numbers'], 'active');
  assert.equal(uploads.length, 2);
  assert.deepEqual(uploads[1].upload.slice(3, 5), [256, 1]);
  assert.deepEqual(uploads[1].values, [...data]);
  assert.equal(uploads[1].premultiplied, false);
});

test('PC13 numbers that cannot be are refused with what is wrong', () => {
  const refuses = (options, message, code = 'WORLD3D_INPUT_INVALID') =>
    assert.throws(() => createPostPass3D({ key: 'x', stage: 'scene', wgsl: dataWgsl, ...options }), { code, message });
  assert.equal(POST_PASS_LIMITS_3D.maxData, 1024);
  refuses({}, /data/);
  refuses({ data: [1, 2, 3, 4] }, /Float32Array/);
  refuses({ data: new Float32Array(0) }, /Float32Array/);
  refuses({ data: new Float32Array(1025) }, /1024/, 'WORLD3D_BUDGET');
});

function webgl2(t, { floats = true } = {}) {
  const recorder = glRecorder({ width: 64, height: 32 });
  if (!floats) recorder.gl.getExtension = () => null;
  const renderer = createWebGL2Renderer3D({ canvas: recorder.canvas, antialias: false });
  t.after(() => renderer.dispose());
  const { scene, camera } = boxScene(),
    { postProcess: post } = renderer;
  Object.assign(post, { enabled: true, bloom: false, fxaa: false });
  const frame = () => {
    recorder.draws.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    return recorder.draws;
  };
  return { ...recorder, renderer, post, scene, camera, frame };
}

test('PC14 WebGL2 measures and grades, and says which effects it has not', t => {
  const { frame, post, renderer, counts } = webgl2(t);
  assert.equal(frame().length, 2);
  Object.assign(post, every());
  const draws = frame();
  assert.deepEqual(renderer.info.features, {
    reflections: 'unavailable',
    motionBlur: 'unavailable',
    autoExposure: 'active',
    lut: 'active'
  });
  assert.deepEqual(
    draws.slice(1).map(({ width, height }) => [width, height]),
    [
      [8, 4],
      [1, 1],
      [1, 1],
      [64, 32]
    ]
  );
  assert.match(draws.at(-1).source, /lutTexture/);
  const { textures } = counts;
  for (let i = 0; i < 6; i++) frame();
  assert.equal(counts.textures, textures);
  Object.assign(post, { reflections: undefined, motionBlur: undefined, autoExposure: undefined, lut: undefined });
  assert.equal(frame().length, 2);
  assert.deepEqual(renderer.info.features, {});
});

test('PC15 no WebGL2 pass reads the texture it draws into, while the picture changes its size', t => {
  const { frame, post, gl, canvas } = webgl2(t);
  Object.assign(post, every(), { bloom: true, fxaa: true });
  let unit = 0,
    current = null,
    drawn = 0;
  const bound = new Map(),
    attached = new Map(),
    wrong = [];
  const wrap = (name, more) => {
    const before = gl[name];
    gl[name] = (...given) => {
      more(...given);
      return before(...given);
    };
  };
  let program;
  wrap('useProgram', made => (program = made));
  wrap('activeTexture', next => (unit = next));
  wrap('bindTexture', (target, texture) => bound.set(unit + '/' + target, texture));
  wrap('bindFramebuffer', (target, made) => (current = made));
  wrap('framebufferTexture2D', (target, place, kind, texture) => attached.set(current, texture));
  wrap('drawArrays', () => {
    const written = attached.get(current);
    const units = [...Array(12)].map((_, i) => gl['TEXTURE' + i]);
    for (const { source } of program.shaders)
      for (const [, name] of source.matchAll(/^uniform highp sampler2D (\w+);|^uniform sampler2D (\w+);/gm)) {
        const at = program.values[name];
        if (at && written && bound.get(units[at[0]] + '/' + gl.TEXTURE_2D) === written) wrong.push(name);
      }
    drawn++;
  });
  for (let i = 0; i < 6; i++) {
    canvas.width = gl.drawingBufferWidth = 64 + 32 * (i % 3);
    frame();
  }
  assert.ok(drawn > 60);
  assert.deepEqual(wrong, []);
});

test('PC16 without targets of real numbers WebGL2 leaves the exposure as it was set', t => {
  const { frame, post, renderer } = webgl2(t, { floats: false });
  Object.assign(post, { autoExposure: createAutoExposure3D(), lut: createColorGrade3D({ lut: table() }) });
  const draws = frame();
  assert.equal(renderer.info.features.autoExposure, 'unavailable');
  assert.ok(draws.every(({ source }) => !source.includes('uExposure')));
});

test('PC17 after cut() each view shows one frame without motion blur, and the next one has it again', async t => {
  const { chain, post, scene, renderer, passes, camera } = await webgpu(t);
  const blur = (post.motionBlur = createMotionBlur3D()),
    other = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  other.setPosition(3, 2, 6).lookAt(0, 0, 0);
  const usual = chain(undefined, camera);
  assert.ok(steps(usual).includes('motionBlur'));
  chain(undefined, other);
  blur.cut();
  for (const eye of [camera, other]) {
    assert.deepEqual(chain(undefined, eye), ['post/composite']);
    assert.equal(renderer.info.features.motionBlur, 'active');
    assert.deepEqual(chain(undefined, eye), usual);
  }
  // Other settings start with a count of their own.
  post.motionBlur = createMotionBlur3D();
  assert.deepEqual(chain(undefined, camera), usual);
  passes.length = 0;
  assert.equal(renderer.render(scene, camera), true);
});

test('PC17a motion blur separates near and far surfaces in parallel, perspective and oblique views', async t => {
  const { frame, post, passes, writes } = await webgpu(t);
  post.motionBlur = createMotionBlur3D();
  const flat = createOrthographicCamera3D({ height: 6, aspect: 2, near: 1, far: 101 });
  const eye = createPerspectiveCamera3D({ fov: 45, aspect: 2, near: 1, far: 101 });
  const tilted = createOrthographicCamera3D({ height: 6, aspect: 2, near: 1, far: 101 });
  tilted.updateProjectionMatrix();
  tilted.customProjection = tilted.projectionMatrix.slice();
  tilted.customProjection[2] = 0.005;
  for (const camera of [flat, eye, tilted]) {
    camera.setPosition(0, 0, 7).lookAt(0, 0, 0);
    frame(undefined, camera);
    writes.length = 0;
    frame(undefined, camera);
    const pass = passes.find(p => p.label?.includes('motionBlur/path'));
    assert.ok(pass, passes.map(labelOf).join(' '));
    const buffer = pass.groups[0].descriptor.entries[0].resource.buffer;
    const [, sent] = writes.find(([target]) => target === buffer);
    const project = camera.projectionMatrix;
    const distance = (x, z) => {
      const clip = i => project[i] * x - project[i + 8] * z + project[i + 12];
      const u = clip(0) / clip(3),
        v = clip(1) / clip(3),
        d = clip(2) / clip(3);
      const dot = start => sent[start] * u + sent[start + 1] * v + sent[start + 2] * d + sent[start + 3];
      return -dot(24) / dot(28);
    };
    for (const z of [2, 10, 90])
      for (const x of [-0.75, 0, 0.75])
        assert.ok(Math.abs(distance(x, z) - z) < 0.001, 'distance ' + z + ' at ' + x + ' became ' + distance(x, z));
  }
});

test('PC18 a parallel view takes no reflections, says so and writes no normals for them', async t => {
  const { frame, post, renderer, passes, camera } = await webgpu(t);
  const flat = createOrthographicCamera3D({ height: 6, aspect: 2, near: 0.1, far: 50 }),
    scenePass = () => passes.find(pass => pass.depth && pass.color?.format === 'rgba16float');
  flat.setPosition(0, 2, 6).lookAt(0, 0, 0);
  post.reflections = createScreenReflections3D();
  for (const [eye, state, written] of [
    [camera, 'active', 2],
    [flat, 'unavailable', 1],
    [camera, 'active', 2]
  ]) {
    const labels = frame(undefined, eye);
    assert.equal(renderer.info.features.reflections, state);
    assert.equal(
      labels.some(label => label.startsWith('post/reflections')),
      state === 'active'
    );
    assert.equal(scenePass().descriptor.colorAttachments.length, written);
  }
  // A projection of one's own is told by its last row.
  flat.customProjection = [...camera.projectionMatrix];
  frame(undefined, flat);
  assert.equal(renderer.info.features.reflections, 'active');
});

test('PC19 three parts of different sizes take turns with the textures of the effects, levels and all', async t => {
  const { renderer, post, scene, counts, passes } = await webgpu(t, { width: 128, height: 64 });
  Object.assign(post, every(), { bloom: true });
  // Water shows what lies behind it, from a copy of the picture so far.
  scene.addChild(createWater3D({ width: 6, height: 4 }));
  const parts = [
    [0, 0, 0.5, 1],
    [0.5, 0, 0.5, 0.5],
    [0.5, 0.5, 0.25, 0.5]
  ].map((viewport, i) => {
    const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 50 });
    camera.setPosition(i, 2, 6).lookAt(0, 0, 0);
    return { viewport, camera };
  });
  const round = () => {
    passes.length = 0;
    for (const [i, { viewport, camera }] of parts.entries()) {
      renderer.autoClear = i === 0;
      renderer.viewport = viewport;
      renderer.render(scene, camera);
    }
    // What is drawn small as a level of a pyramid belongs to a texture that has levels, and nothing else does.
    for (const { label, color } of passes)
      if (color)
        assert.equal(
          (color.descriptor.mipLevelCount ?? 1) > 1,
          /^post\/reflections\/(?:depth|blur)/.test(label ?? ''),
          label
        );
  };
  for (let i = 0; i < 6; i++) round();
  const { textures } = counts;
  for (let i = 0; i < 6; i++) round();
  assert.equal(counts.textures, textures);
});

test('PC20 the largest and smallest exposures stay numbers the picture can be multiplied by', async t => {
  const { frame, post, writes } = await webgpu(t);
  const exposure = (post.autoExposure = createAutoExposure3D());
  const sent = () => {
    writes.length = 0;
    frame();
    return writes.find(([buffer]) => buffer.size === 32)[1];
  };
  const extremes = [
    () => exposure.setRange(1e-300, 1e300),
    () => (exposure.compensation = 1e300),
    () => (exposure.compensation = -1e300),
    () => (exposure.fixed = 1e300),
    () => (exposure.fixed = 1e-300)
  ];
  for (const set of extremes) {
    set();
    const numbers = sent();
    for (const stop of numbers.subarray(0, 4)) {
      const factor = Math.fround(2 ** stop);
      assert.ok(factor > 0 && factor * 65504 < 3e38, set + ' gives ' + stop);
    }
  }
});

for (const backend of ['webgpu', 'webgl2'])
  test(
    'PC21 a cut told to other settings of the exposure counts, and changing them alone is none, on ' + backend,
    async t => {
      const { frame, post, writes, draws } = await (backend === 'webgpu' ? webgpu : webgl2)(t);
      /** Whether the frame takes its exposure at once. */
      const atOnce = () => {
        if (writes) writes.length = 0;
        if (draws) draws.length = 0;
        frame();
        const params = writes
          ? writes.find(([buffer]) => buffer.size === 32)[1]
          : draws.find(({ uniforms }) => uniforms.uBefore !== undefined).uniforms.uParams;
        return params[7] === 1;
      };
      const next = cuts => {
        post.autoExposure = createAutoExposure3D();
        for (let i = 0; i < cuts; i++) post.autoExposure.cut();
        return [atOnce(), atOnce()];
      };
      assert.deepEqual(next(1), [true, false]);
      assert.deepEqual(next(1), [true, false]);
      assert.deepEqual(next(0), [false, false]);
    }
  );

test('PC22 a reach and a thickness without end are still numbers on the way to the shader', async t => {
  const { frame, post, writes } = await webgpu(t);
  post.reflections = createScreenReflections3D({ maxDistance: 1e300, thickness: 1e300 });
  frame();
  const blocks = writes.map(([, data]) => data).filter(data => data instanceof Float32Array);
  assert.ok(blocks.some(data => data.includes(1e9)));
  for (const data of blocks) assert.ok(data.every(Number.isFinite));
});

test('PC23 in a scene with an indirect light a reflection takes the place of the one its probes gave', async t => {
  const { frame, post, scene, counts } = await webgpu(t);
  post.reflections = createScreenReflections3D();
  const resolved = () => frame().find(label => label.startsWith('post/reflections/resolve'));
  assert.equal(resolved(), 'post/reflections/resolve');
  const light = (scene.indirectLight = new IndirectLight3D());
  light.volumes.push(new LightProbeVolume3D({ min: [-2, -2, -2], max: [2, 2, 2], spacing: 1 }));
  assert.equal(resolved(), 'post/reflections/resolve-probes');
  for (let i = 0; i < 4; i++) frame();
  const before = { ...counts };
  for (let i = 0; i < 4; i++) frame();
  assert.deepEqual(counts, before);
  // Switched off, the light keeps the program, which then counts none of its probes.
  light.enabled = false;
  assert.equal(resolved(), 'post/reflections/resolve-probes');
  scene.indirectLight = undefined;
  assert.equal(resolved(), 'post/reflections/resolve');
});
