// SPDX-License-Identifier: Apache-2.0
// UNIT: what the engine's own post effects are given, on a stand-in WebGPU device that keeps what it is asked: the
// step before the scene is drawn, the scene's surroundings, the places of the composite and pipelines made ahead; and
// that what the chain needs decides what the scene writes, in views that share, split and change their pictures. Three
// private modules of the built engine are imported: the registries of effects and of features, and the layout of the
// frame's numbers. The rest is public.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import {
  createCustomPost3D,
  createPostPass3D,
  createPostProcessSettings3D,
  createWebGPURenderer3D
} from '@egret/engine/webgpu/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { POST_EFFECTS_3D } from '../../packages/engine/dist/web/world3d/postEffects3D.js';
import { FRAME_OFFSETS_3D } from '../../packages/engine/dist/web/world3d/frame3D.js';
import { RENDER_FEATURES_3D } from '../../packages/engine/dist/web/world3d/renderFeatures3D.js';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { boxScene, glRecorder } from '../fixtures/world3d-post-recording.mjs';

const SAME = 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return color; }';
const reader = (key, stage, reads = [], wgsl = SAME) => createPostPass3D({ key, stage, reads, wgsl });

function register(t, registry, ...entries) {
  registry.push(...entries.map(entry => () => entry));
  t.after(() => registry.splice(registry.length - entries.length));
}
const effectOf = (key, stage, rest = {}) => ({
  key,
  stage,
  order: 0,
  on: true,
  active() {
    return this.on;
  },
  needs: () => 0,
  record() {},
  forgetDevice() {},
  dispose() {},
  ...rest
});
async function open(t) {
  const recording = recordingDevice(t),
    renderer = await createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device, antialias: false }),
    scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
  t.after(() => renderer.dispose());
  camera.setPosition(0, 0, 8);
  camera.lookAt(0, 0, 0);
  Object.assign(renderer.postProcess, { enabled: true, bloom: false, fxaa: false });
  const add = material => {
    const mesh = new w.Mesh3D(w.createBoxGeometry3D(), material);
    scene.addChild(mesh);
    return mesh;
  };
  const frame = (target, by = camera) => {
    recording.take();
    assert.equal(renderer.render(scene, by, target), true);
    const seen = recording.take();
    return {
      ...seen,
      labels: seen.draws.map(draw => draw.pipeline.descriptor.label),
      chain: seen.draws.filter(draw => draw.pipeline.descriptor.label?.startsWith('post/'))
    };
  };
  return { recording, renderer, post: renderer.postProcess, scene, camera, add, frame };
}
const nameOf = draw => draw.pipeline.descriptor.label;
const floats = (buffer, at, count) => [...new Float32Array(buffer.data, at * 4, count)];

test('UNIT PB01 an effect sees the frame before its scene is drawn, and only the scene moves with its jitter', async t => {
  const seen = [];
  let sceneDrawn = false,
    jitter = [0, 0];
  const mover = effectOf('mover', 'temporal', {
    prepare(frame) {
      assert.equal(sceneDrawn, false);
      assert.deepEqual([...frame.jitter], [0, 0], 'each frame starts in the middle of the pixel');
      // The camera was moved after the last frame; its matrix has to be the new one already.
      seen.push({ ...frame, x: frame.camera.matrixWorld[12], matrix: [...frame.camera.viewProjectionMatrix] });
      frame.jitter.set(jitter);
    },
    record(context) {
      seen.at(-1).recorded = [context.view, [...context.frame.subarray(48, 52)]];
    }
  });
  register(t, POST_EFFECTS_3D, mover);
  const { recording, renderer, post, scene, camera, add, frame } = await open(t);
  scene.background = new w.CubeTexture3D(
    Array.from({ length: 6 }, () => ({ data: new Uint8Array(4), width: 1, height: 1 }))
  );
  const box = add(w.createStandardMaterial3D({})),
    sign = add(w.createUnlitMaterial3D({ toneMapped: false }));
  box.onBeforeRender = () => {
    sceneDrawn = true;
  };
  post.renderScale = 0.5;
  /** The matrix that the first draw of a kind reads. */
  const matrixOf = (draws, label) => {
    const draw = draws.find(draw => nameOf(draw)?.startsWith(label));
    return floats(recording.bound(draw, 0, 0), 0, 16);
  };
  frame();
  camera.setPosition(1, 0, 8);
  sceneDrawn = false;
  const { draws } = frame();
  const sky = matrixOf(draws, 'skybox');
  assert.deepEqual(
    [seen[1].innerWidth, seen[1].innerHeight, seen[1].outputWidth, seen[1].outputHeight, seen[1].x],
    [32, 16, 64, 32, 1]
  );
  assert.equal(seen[1].recorded[0], seen[0].view);
  jitter = [0.25, -0.125];
  const moved = frame();
  assert.deepEqual(seen[2].recorded[1], [0.25, -0.125, 0, 0]);
  // The sky's rays go through the same places in the pixels as the surfaces.
  assert.notDeepEqual(matrixOf(moved.draws, 'skybox'), sky);
  // What is drawn over the finished picture stands still. The writes of both are kept, the scene's first.
  const frames = moved.writes.filter(({ buffer }) => buffer === recording.bound(moved.draws.at(-1), 0, 0));
  assert.ok(nameOf(moved.draws.at(-1)).startsWith('unlit'));
  assert.equal(frames.length, 2);
  assert.notDeepEqual([...new Float32Array(frames[0].data, 0, 16)], seen[2].matrix);
  assert.deepEqual([...new Float32Array(frames[1].data, 0, 16)], seen[2].matrix);
  assert.equal(sign.parent, scene);
  // Turned off, the next frame is where it always was.
  mover.on = false;
  assert.deepEqual(matrixOf(frame().draws, 'skybox'), sky);
  assert.equal(renderer.info.features.mover, undefined);
});

test('UNIT PB02 an effect hears of a view that is no longer drawn', async t => {
  const gone = [],
    views = [];
  register(
    t,
    POST_EFFECTS_3D,
    effectOf('watcher', 'scene', {
      prepare: frame => views.push(frame.view),
      forgetView: view => gone.push(view)
    })
  );
  const { post, add, frame } = await open(t);
  add(w.createStandardMaterial3D({}));
  frame();
  const target = new w.RenderTarget3D(8, 8);
  t.after(() => target.dispose());
  frame(target);
  assert.notEqual(views[0], views[1]);
  assert.deepEqual(gone, []);
  // Of two views only one goes on.
  for (let i = 0; i < 260; i++) frame();
  assert.deepEqual(gone, [views[1]]);
  post.enabled = false;
  frame();
  assert.deepEqual(gone, [views[1], views[0]]);
});

test('UNIT PB03 an effect is given what surrounds the scene', async t => {
  let around;
  register(
    t,
    POST_EFFECTS_3D,
    effectOf('mirror', 'scene', {
      record({ environment }) {
        const { cube, lastMip, intensity, ambient, hemisphereSky, hemisphereGround, fogColor, fog } = environment;
        const rgb = vector => [...vector].slice(0, 3);
        around = {
          cube,
          lastMip,
          intensity,
          vectors: [ambient, hemisphereSky, hemisphereGround, fogColor, fog].map(rgb)
        };
      }
    })
  );
  const { scene, add, frame } = await open(t);
  add(w.createStandardMaterial3D({}));
  frame();
  assert.equal(around.intensity, 0);
  assert.equal(around.cube.texture.depthOrArrayLayers, 6);
  scene.addChild(w.createAmbientLight3D({ color: [1, 0.5, 0.25], intensity: 0.5 }));
  scene.addChild(w.createHemisphereLight3D({ color: [0, 0, 1], groundColor: [0, 1, 0], intensity: 1 }));
  scene.fog = { kind: 'linear', color: [0.5, 0.25, 0.125], near: 4, far: 32 };
  scene.environment = new w.CubeTexture3D(
    Array.from({ length: 6 }, () => ({ data: new Uint8Array(4 * 16), width: 4, height: 4 }))
  );
  scene.environmentIntensity = 0.75;
  frame();
  assert.equal(around.intensity, 0.75);
  assert.deepEqual([around.cube.texture.width, around.lastMip], [4, 2]);
  assert.deepEqual(around.vectors, [
    [0.5, 0.25, 0.125],
    [0, 0, 1],
    [0, 1, 0],
    [0.5, 0.25, 0.125],
    [1, 4, 32]
  ]);
});

const exposurePart = {
  key: 'meter',
  place: 'exposure',
  bindings: [{ texture: { sampleType: 'unfilterable-float' } }],
  wgsl: first =>
    '@group(0) @binding(' +
    first +
    ') var meter: texture_2d<f32>;\nfn exposure() -> f32 { return textureLoad(meter, vec2i(0), 0).x; }'
};
const gradePart = {
  key: 'table',
  place: 'grade',
  bindings: [{ buffer: {} }, { texture: { viewDimension: '3d' } }],
  wgsl: first =>
    '@group(0) @binding(' +
    first +
    ') var<uniform> amount: vec4f;\n@group(0) @binding(' +
    (first + 1) +
    ') var table: texture_3d<f32>;\nfn gradeOf(c: vec3f) -> vec3f { return c * amount.x; }'
};

test('UNIT PB04 effects put exposure and grading into the composite, and it is as it was without them', async t => {
  const meter = effectOf('meter', 'composite', {
      composite: exposurePart,
      record: context => context.compose([context.scratch('light', 1, 1, 'r32float', true)])
    }),
    table = effectOf('table', 'composite', { composite: gradePart, gives: true }),
    late = effectOf('late', 'composite', { composite: { ...gradePart, key: 'late' } });
  const number = new Float32Array(4);
  table.record = context => {
    // Such an effect draws no picture, whatever it writes.
    context.write();
    if (table.gives) context.compose([context.uniform('amount', number), context.scratch('table', 2, 2, 'rgba8unorm')]);
  };
  meter.on = table.on = late.on = false;
  register(t, POST_EFFECTS_3D, meter, table, late);
  const { renderer, post, add, frame, recording } = await open(t);
  add(w.createStandardMaterial3D({}));
  post.bloom = true;
  const code = ({ chain }, label) => chain.find(draw => nameOf(draw).startsWith(label)).pipeline.code;
  const plain = frame(),
    usual = plain.chain.map(nameOf);
  assert.ok(usual.length > 4);
  assert.deepEqual(renderer.info.features, {});

  meter.on = true;
  const lit = frame(),
    names = lit.chain.map(nameOf);
  assert.equal(names[0], 'post/down|exposure:meter/rgba16float');
  // The other levels, and everything between, are the programs they were.
  assert.deepEqual(names.slice(1, -1), usual.slice(1, -1));
  assert.equal(names.at(-1), 'post/composite|exposure:meter/bgra8unorm');
  assert.match(code(lit, 'post/down|'), /let shown = max\(exposure\(\), 0\.000001\);\s+c \*= shown;\s+c = min/);
  assert.match(code(lit, 'post/down|'), /c \/= shown;/);
  assert.match(code(lit, 'post/composite'), /c \*= exposure\(\);\s+c \*= params\.b\.z;/);
  assert.equal(recording.bound(lit.chain.at(-1), 0, 7).texture.format, 'r32float');
  assert.equal(renderer.info.features.meter, 'active');

  table.on = late.on = true;
  const both = frame(),
    last = both.chain.at(-1),
    graded = last.pipeline.code;
  assert.equal(nameOf(last), 'post/composite|exposure:meter|grade:table/bgra8unorm');
  assert.deepEqual(recording.bindings(last, 0), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(
    [7, 8, 9].map(at => recording.bound(last, 0, at)).map(at => at.texture?.format ?? at.size),
    ['r32float', 16, 'rgba8unorm']
  );
  // Encoded, graded, then the outline: in this order.
  const steps = ['pow(c, vec3f(1.0 / 2.4))', 'gradeOf(c)', 'params.outline.w > 0.0', 'params.a.z <= 0.5'].map(step =>
    graded.lastIndexOf(step)
  );
  assert.ok(
    steps.every((at, i) => at > 0 && (i === 0 || at > steps[i - 1])),
    steps.join()
  );
  assert.equal(renderer.info.features.late, 'unavailable');

  // Nothing is made for them again, and one that gives nothing this frame is left out of it.
  for (let i = 0; i < 3; i++) frame();
  const settled = frame();
  assert.deepEqual([settled.bindGroups, settled.textures, settled.pipelines], [[], [], []]);
  table.gives = false;
  assert.equal(nameOf(frame().chain.at(-1)), 'post/composite|exposure:meter/bgra8unorm');
  meter.on = table.on = late.on = false;
  const off = frame();
  assert.deepEqual(off.chain.map(nameOf), usual);
  assert.equal(code(off, 'post/composite'), code(plain, 'post/composite'));
  assert.deepEqual(off.pipelines, []);

  // Occlusion stays in the composite: exposure alone does not lengthen the chain.
  meter.on = true;
  Object.assign(post, {
    ssao: true,
    custom: createCustomPost3D({ key: 'hook', wgsl: 'fn customPost(c: vec3f, uv: vec2f) -> vec3f { return c; }' })
  });
  const hooked = frame().chain.map(nameOf);
  assert.ok(!hooked.some(name => name.includes('settle')));
  assert.equal(hooked.at(-1), 'post/composite|hook|exposure:meter/bgra8unorm');
  meter.record = context => context.compose([]);
  assert.throws(() => renderer.render(add(w.createStandardMaterial3D({})).parent, w.createPerspectiveCamera3D({})), {
    code: 'WORLD3D_INPUT_INVALID'
  });
});

test('UNIT PB05 an effect may draw into several attachments of its own, counted as what it is', async t => {
  const layout = { entries: [] },
    kept = {};
  register(
    t,
    POST_EFFECTS_3D,
    effectOf('gather', 'temporal', {
      record(context) {
        kept.texture ??= context.memory.texture(context.device, 'post', {
          size: [context.outputWidth, context.outputHeight],
          format: 'rgba16float',
          usage: 20
        });
        kept.view ??= kept.texture.createView();
        const second = context.scratch('second', context.outputWidth, context.outputHeight, 'rg16float'),
          pass = context.beginPass(
            'gather',
            {
              colorAttachments: [kept.view, second].map(view => ({ view, loadOp: 'clear', storeOp: 'store' }))
            },
            context.outputWidth,
            context.outputHeight
          );
        pass.setPipeline(context.pipeline('main', 'SOURCE', layout, [context.format, 'rg16float']));
        pass.draw(3);
        context.endPass(pass);
        context.replace(kept.view);
      }
    })
  );
  const { renderer, add, frame } = await open(t);
  add(w.createStandardMaterial3D({}));
  frame();
  const before = renderer.memory.byCategory.post.bytes;
  assert.ok(before >= 64 * 32 * 12);
  const { chain, passes } = frame(),
    [gather, composite] = chain;
  assert.deepEqual(
    gather.pipeline.descriptor.fragment.targets.map(({ format }) => format),
    ['rgba16float', 'rg16float']
  );
  assert.equal(passes.find(pass => pass.draws.includes(gather)).colors.length, 2);
  assert.equal(composite.groups[0].entries[1].resource, kept.view);
  assert.equal(renderer.info.drawCalls, 3);
});

test('UNIT PB06 what is made ahead for other settings is all that a switch to them draws with', async t => {
  const layout = { entries: [] },
    draw = context =>
      context.fullscreen(
        'soften',
        context.pipeline('main', 'SOFTEN', layout, context.format),
        context.group('main', layout, [context.color]),
        context.write(),
        context.width,
        context.height
      );
  const soften = effectOf('soften', 'temporal', {
    active: settings => settings.soften === true,
    needs: () => 4,
    warm: maker => maker.pipeline('main', 'SOFTEN', layout, maker.format),
    record: draw
  });
  const meter = effectOf('meter', 'composite', {
    active: settings => settings.soften === true,
    composite: exposurePart,
    record: context => context.compose([context.scratch('light', 1, 1, 'r32float')])
  });
  register(t, POST_EFFECTS_3D, soften, meter);
  const { recording, renderer, post, scene, camera, add, frame } = await open(t);
  scene.background = new w.CubeTexture3D(
    Array.from({ length: 6 }, () => ({ data: new Uint8Array(4), width: 1, height: 1 }))
  );
  add(w.createStandardMaterial3D({}));
  add(w.createUnlitMaterial3D({ toneMapped: false }));
  Object.assign(post, { msaa: false, bloom: true, fxaa: true });
  frame();
  await renderer.preparePipelines(scene, camera, undefined, { ...post, msaa: true });
  post.msaa = true;
  assert.deepEqual(frame().pipelines, []);
  const hook = createCustomPost3D({ key: 'hook', wgsl: 'fn customPost(c: vec3f, uv: vec2f) -> vec3f { return c; }' });
  const wanted = [
    { soften: true },
    { soften: true, renderScale: 0.5, ssao: true, custom: hook, dof: true },
    { renderScale: 0.5, passes: [reader('edges', 'scene', ['normal']), reader('grain', 'display')] },
    { fxaa: false, passes: [reader('grain', 'display')], custom: hook, ssao: true },
    { msaa: false, renderScale: 0.75, passes: [reader('glow', 'hdr', ['velocity'])] }
  ];
  const { fxaa, msaa } = post;
  for (const change of wanted) {
    recording.take();
    assert.equal(await renderer.preparePipelines(scene, camera, undefined, { ...post, fxaa, msaa, ...change }), true);
    const made = recording.take();
    assert.ok(made.pipelines.length > 0);
    assert.deepEqual(made.draws, []);
    assert.ok(made.textures.every(({ width }) => width === 1));
    // Nothing of them shows yet, and the frame in between compiles nothing.
    assert.deepEqual(frame().pipelines, []);
    const saved = { ...post, soften: undefined };
    Object.assign(post, change);
    assert.deepEqual(
      frame().pipelines.map(pipeline => pipeline.descriptor.label),
      [],
      JSON.stringify(change)
    );
    Object.assign(post, saved);
    assert.deepEqual(frame().pipelines, []);
  }
  // Long after, the programs are still there and the pictures are not.
  const { live } = recording,
    rest = live.size;
  for (let i = 0; i < 70; i++) frame();
  assert.ok(live.size < rest);
  Object.assign(post, wanted[1]);
  assert.deepEqual(frame().pipelines, []);
});

test('UNIT PB07 a fixed scene time holds the chain still, and a pass sees the picture before this one', async t => {
  const { recording, renderer, post, scene, camera, add, frame } = await open(t);
  add(w.createStandardMaterial3D({}));
  const params = seen => {
    const { data } = recording.bound(
      seen.chain.find(draw => nameOf(draw).startsWith('post/pass/')),
      0,
      0
    );
    return new Float32Array(data);
  };
  const matrix = () => [...camera.viewProjectionMatrix];
  scene.time = 7;
  post.passes = [reader('still', 'scene')];
  frame();
  const first = params(frame());
  assert.deepEqual([...first.slice(136, 138), first[139]], [7, 7, 0]);
  const place = matrix();
  camera.setPosition(2, 0, 8);
  scene.time = 7.5;
  const second = params(frame());
  assert.deepEqual([...second.slice(136, 138), second[139]], [7.5, 7, 0.5]);
  assert.deepEqual([...second.slice(64, 80)], matrix());
  assert.deepEqual([...second.slice(80, 96)], place);
  // Frames without the pass count as frames: what comes after them is not compared with what was long ago.
  post.passes = [];
  camera.setPosition(4, 0, 8);
  scene.time = 9;
  frame();
  const between = matrix();
  post.passes = [reader('still', 'scene')];
  camera.setPosition(5, 0, 8);
  scene.time = 9.25;
  const back = params(frame());
  assert.deepEqual([...back.slice(80, 96)], between);
  assert.deepEqual([back[137], back[139]], [9, 0.25]);

  const { canvas, draws } = glRecorder(),
    other = createWebGL2Renderer3D({ canvas }),
    { scene: boxes, camera: eye } = boxScene();
  t.after(() => other.dispose());
  boxes.time = 3;
  other.postProcess.enabled = true;
  other.postProcess.passes = [
    createPostPass3D({
      key: 'clock',
      stage: 'scene',
      glsl: 'vec3 postPass(vec3 c, vec2 uv) { return c * uTime.x * cameraVelocity(uv).x; }'
    })
  ];
  other.render(boxes, eye);
  const before = [...eye.viewProjectionMatrix];
  eye.setPosition(1, 0, 6);
  boxes.time = 3.5;
  draws.length = 0;
  other.render(boxes, eye);
  const { uniforms } = draws.find(({ source }) => source.includes('uTime.x *'));
  // Uniforms are recorded as they were handed over: a block, where in it, and how much.
  const taken = values => {
    const at = values.findIndex(value => value.length > 0);
    return [...values[at]].slice(values[at + 1], values[at + 1] + values[at + 2]);
  };
  assert.deepEqual(taken(uniforms.uTime).slice(0, 2), [3.5, 3]);
  assert.deepEqual(taken(uniforms.uPreviousViewProjection), before);
  assert.equal(renderer.info.features['pass:still'], 'active');
});

test('UNIT PB08 following the camera alone reads depth, and leaves the scene its samples', async t => {
  const { renderer, post, add, frame } = await open(t);
  add(w.createStandardMaterial3D({}));
  post.msaa = true;
  const streak = name =>
    createPostPass3D({
      key: name,
      stage: 'hdr',
      wgsl: 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return vec3f(' + name + '(uv), 0.0); }'
    });
  const camera = streak('cameraVelocity'),
    all = streak('sceneVelocity');
  assert.deepEqual([...camera.reads], ['depth']);
  assert.deepEqual([...all.reads], ['velocity']);
  post.passes = [camera];
  frame();
  assert.deepEqual([renderer.info.postSamples, renderer.info.features.msaa], [4, 'active']);
  post.passes = [camera, all];
  frame();
  assert.deepEqual([renderer.info.postSamples, renderer.info.features.msaa], [1, 'unavailable']);
});

test('UNIT PB09 a scene that is cut in two goes on into the same attachments', async t => {
  register(t, RENDER_FEATURES_3D, {
    key: 'cloth',
    stage: 'opaque',
    order: 0,
    active: () => true,
    record(context) {
      const pass = context.beginScenePass('cloth', true);
      pass.setPipeline({ descriptor: { label: 'cloth' } });
      pass.draw(3);
      context.endPass(pass);
    },
    forgetDevice() {},
    dispose() {}
  });
  const { post, add, frame } = await open(t);
  add(w.createStandardMaterial3D({}));
  const glass = w.createStandardMaterial3D({ opacity: 0.5 });
  glass.alphaMode = 'blend';
  add(glass);
  post.passes = [reader('edges', 'scene', ['normal', 'velocity'])];
  const passes = frame().passes.filter(
      pass =>
        pass.descriptor.depthStencilAttachment && pass.colors.some(at => at?.view.texture.format === 'rgba16float')
    ),
    scene = passes.filter(pass => pass.draws.every(draw => nameOf(draw) !== 'cloth'));
  assert.equal(passes.length, 3);
  assert.deepEqual(
    scene.map(pass => pass.colors.map(at => [at.view.texture.format, at.loadOp])),
    [
      ['rgba16float', 'rgb10a2unorm', 'rg16float'].map(format => [format, 'clear']),
      ['rgba16float', 'rgb10a2unorm', 'rg16float'].map(format => [format, 'load'])
    ]
  );
  // Every pipeline fits the pass it draws in, and the second part is lit by the frame again.
  for (const pass of scene)
    for (const draw of pass.draws) {
      assert.deepEqual(
        draw.pipeline.descriptor.fragment.targets.map(target => target.format),
        pass.colors.map(at => at.view.texture.format)
      );
      assert.ok(draw.groups[0]);
    }
});

test('UNIT PB10 views, sizes, switches and a lost device leave nothing behind', async t => {
  const { recording, renderer, post, scene, camera, add, frame } = await open(t);
  add(w.createStandardMaterial3D({}));
  const other = w.createPerspectiveCamera3D({ fov: 40, aspect: 1, near: 0.1, far: 50 });
  other.setPosition(3, 2, 8);
  other.lookAt(0, 0, 0);
  const full = [reader('edges', 'scene', ['normal', 'velocity']), reader('grain', 'display')];
  const target = new w.RenderTarget3D(48, 24);
  t.after(() => target.dispose());
  const { live, current } = recording;
  const round = () => {
    post.passes = full;
    frame();
    // A split screen: two cameras with a part of the canvas each.
    renderer.viewport = [0, 0, 0.5, 1];
    frame();
    renderer.autoClear = false;
    renderer.viewport = [0.5, 0, 0.5, 1];
    frame(undefined, other);
    renderer.autoClear = true;
    renderer.viewport = undefined;
    frame(target);
    post.renderScale = 0.5;
    [current.width, current.height] = [40, 20];
    frame();
    post.renderScale = 1;
    post.passes = [];
    [current.width, current.height] = [64, 32];
    for (let i = 0; i < 70; i++) frame();
  };
  round();
  const left = live.size,
    bytes = renderer.memory.usedBytes;
  for (let i = 0; i < 3; i++) round();
  assert.equal(live.size, left);
  assert.equal(renderer.memory.usedBytes, bytes);

  // Taken up again, nothing is drawn into or read that was given back.
  post.passes = full;
  for (const { colors, draws } of frame().passes) {
    const read = draws.flatMap(draw => draw.groups[0]?.entries.map(({ resource }) => resource.texture) ?? []);
    for (const texture of [...colors.map(at => at.view.texture), ...read])
      assert.ok(!texture || texture === current || live.has(texture), texture?.format);
  }
  const next = recordingDevice(t);
  recording.lose();
  await recording.device.lost;
  assert.equal(renderer.render(scene, camera), false);
  assert.equal(renderer.memory.usedBytes, 0);
  await renderer.restoreDevice(next.device);
  next.take();
  assert.equal(renderer.render(scene, camera), true);
  const chain = next.take().draws.filter(draw => nameOf(draw)?.startsWith('post/'));
  assert.deepEqual(chain.map(nameOf), [
    'post/pass/edges/rgba16float',
    'post/composite/rgba16float',
    'post/pass/grain/bgra8unorm'
  ]);
  assert.deepEqual(
    [4, 5].map(at => next.bound(chain[0], 0, at).texture).map(({ format, width }) => [format, width]),
    [
      ['rgb10a2unorm', 64],
      ['rg16float', 64]
    ]
  );
  renderer.dispose();
  assert.equal(renderer.memory.usedBytes, 0);
});

test('UNIT PB11 settings made for one renderer prepare what the renderer’s own would', async t => {
  const { recording, renderer, scene, camera, add } = await open(t);
  add(w.createStandardMaterial3D({}));
  const settings = createPostProcessSettings3D();
  Object.assign(settings, { enabled: false });
  recording.take();
  await renderer.preparePipelines(scene, camera, undefined, settings);
  const { pipelines } = recording.take();
  assert.ok(pipelines.length > 0 && pipelines.every(({ descriptor }) => !descriptor.label.startsWith('post/')));
  assert.ok(pipelines.every(({ descriptor }) => descriptor.fragment?.targets[0]?.format !== 'rgba16float'));
});

test('UNIT PB12 each view of a split picture goes through the chain alone, at the size of its part', async t => {
  const seen = [],
    mover = effectOf('gather', 'temporal', {
      record(context) {
        const history = context.history('sum', context.outputWidth, context.outputHeight, context.format);
        seen.push({ view: context.view, valid: history.valid, size: [...context.frame.subarray(52, 56)] });
      }
    });
  register(t, POST_EFFECTS_3D, mover);
  const { recording, renderer, post, add, frame, camera, scene } = await open(t),
    { live, current } = recording,
    other = w.createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 50 });
  other.setPosition(3, 0, 8);
  add(w.createStandardMaterial3D({}));
  add(w.createUnlitMaterial3D({ toneMapped: false }));
  for (let i = 0; i < 9; i++) {
    const lamp = w.createPointLight3D({ range: 30 });
    lamp.setPosition(i / 4 - 1, 0, 2);
    scene.addChild(lamp);
  }
  post.passes = [reader('line', 'scene', ['depth']), reader('edge', 'display')];
  post.outlineEnabled = true;
  const part = (viewport, by, clear = true) => {
    renderer.viewport = viewport;
    renderer.autoClear = clear;
    return frame(undefined, by);
  };
  part([0, 0, 0.5, 1], camera);
  const left = part([0, 0, 0.5, 1], camera),
    right = part([0.5, 0.25, 0.5, 0.5], other, false);
  assert.deepEqual(renderer.viewport, [0.5, 0.25, 0.5, 0.5]);
  assert.equal(renderer.autoClear, false);
  // Its own size through the chain, the whole of every picture between, and its own part of the output at the end.
  const intoOutput = ({ draws }) => draws.filter(({ pass }) => pass.colors[0]?.view.texture === current);
  for (const [drawn, size, at] of [
    [left, [32, 32], [0, 0, 32, 32]],
    [right, [32, 16], [32, 8, 32, 16]]
  ]) {
    for (const draw of drawn.chain.filter(({ pass }) => pass.colors[0]?.view.texture !== current)) {
      const { texture } = draw.pass.colors[0]?.view ?? draw.pass.descriptor.depthStencilAttachment.view;
      if (draw.pass.colors.length > 0) {
        assert.deepEqual([texture.width, texture.height], size, nameOf(draw));
        assert.equal(draw.viewport, undefined);
      } else {
        // What follows the chain is tested against the scene's depth, laid where the view is.
        assert.deepEqual([texture.width, texture.height, draw.viewport], [64, 32, at]);
      }
    }
    const last = intoOutput(drawn);
    assert.equal(nameOf(last[0]), 'post/pass/edge/bgra8unorm');
    assert.ok(last.length > 1);
    for (const draw of last) assert.deepEqual(draw.viewport, at);
  }
  // The second view leaves the first where it is.
  assert.equal(intoOutput(left)[0].pass.colors[0].loadOp, 'clear');
  assert.equal(intoOutput(right)[0].pass.colors[0].loadOp, 'load');
  // The scene the chain holds was the other view's, or another part's: it goes, whatever autoClear says.
  const scenes = ({ passes }) => passes.filter(({ colors }) => colors[0]?.view.texture.format === 'rgba16float')[0];
  assert.equal(scenes(right).colors[0].loadOp, 'clear');
  // Two views over one part do go over each other.
  assert.equal(scenes(part([0.5, 0.25, 0.5, 0.5], camera, false)).colors[0].loadOp, 'load');
  // Effects keep what they gathered by view, at the view's size.
  assert.deepEqual(
    seen.slice(0, 3).map(({ valid, size }) => [valid, ...size]),
    [
      [false, 32, 32, 32, 32],
      [true, 32, 32, 32, 32],
      [false, 32, 16, 32, 16]
    ]
  );
  assert.equal(seen[0].view, seen[1].view);
  assert.notEqual(seen[1].view, seen[2].view);
  // Lights are looked up by the pixel of what is drawn to: from the part's corner in the chain, the output's after it.
  const drawnOver = intoOutput(right).at(-1),
    frames = right.writes.filter(({ buffer }) => buffer === recording.bound(drawnOver, 0, 0)),
    { tileGrid, tileInfo, clipInfo } = FRAME_OFFSETS_3D,
    placed = frames.map(({ data }) => {
      const block = new Float32Array(data);
      return [block[tileInfo] > 0, block[tileGrid + 3], block[tileInfo + 3], block[clipInfo + 2], block[clipInfo + 3]];
    });
  assert.deepEqual(placed.at(-1), [true, 32, 8, 0.5, 0.5]);
  assert.deepEqual(placed.at(-2), [true, 0, 0, 1, 1]);

  // Views of different sizes take turns without making anything, and what they took turns with goes afterwards.
  const both = () => [part([0, 0, 0.75, 1], camera), part([0.75, 0, 0.25, 0.5], other, false)];
  // By then the view that was drawn over another one, once, has let go of its history.
  for (let i = 0; i < 70; i++) both();
  const kept = live.size;
  for (let i = 0; i < 20; i++) for (const { textures } of both()) assert.deepEqual(textures, []);
  assert.equal(live.size, kept);
  for (let i = 0; i < 80; i++) part(undefined, camera);
  assert.ok(live.size < kept);
  // The chain's own last step, where no pass is it.
  Object.assign(post, { passes: post.passes.slice(0, 1), fxaa: true });
  post.passes[0].enabled = true;
  mover.on = false;
  part([0, 0, 0.75, 1], camera);
  const [smoothed] = intoOutput(part([0.75, 0, 0.25, 0.5], other, false));
  assert.equal(nameOf(smoothed), 'post/fxaa/bgra8unorm');
  assert.deepEqual([smoothed.viewport, smoothed.pass.colors[0].loadOp], [[48, 16, 16, 16], 'load']);
  // Gone while some of it waits for its turn.
  renderer.dispose();
  assert.equal(renderer.memory.usedBytes, 0);
});

test('UNIT PB13 the WebGL2 chain gives each view of a split picture its own part too', async t => {
  const { canvas, gl, draws } = glRecorder({ width: 64, height: 32 }),
    renderer = createWebGL2Renderer3D({ canvas, antialias: false }),
    { scene, camera } = boxScene({ sign: true });
  t.after(() => renderer.dispose());
  let cleared = 0;
  const { clear } = gl;
  Object.assign(renderer.postProcess, {
    enabled: true,
    bloom: false,
    fxaa: false,
    passes: [
      createPostPass3D({
        key: 'line',
        stage: 'scene',
        reads: ['depth'],
        glsl: 'vec3 postPass(vec3 color, vec2 uv) { return color * uResolution.x * sceneDepth(uv); }'
      })
    ]
  });
  renderer.viewport = [0.5, 0.25, 0.5, 0.5];
  gl.clear = (...bits) => {
    cleared++;
    clear(...bits);
  };
  assert.equal(renderer.render(scene, camera), true);
  assert.deepEqual(renderer.viewport, [0.5, 0.25, 0.5, 0.5]);
  const line = draws.find(({ source }) => source.includes('postPass'));
  assert.deepEqual(line.viewport, [0, 0, 32, 16]);
  assert.deepEqual([...line.uniforms.uResolution[0].slice(52, 56)], [32, 16, 32, 16]);
  assert.deepEqual(draws[0].viewport, [0, 0, 32, 16], 'the scene fills the picture that the chain reads');
  // The composite, the scene's depth and the sign go into the part.
  const over = draws.filter(({ framebuffer }) => framebuffer === null);
  assert.ok(over.length >= 3);
  for (const draw of over) assert.deepEqual(draw.viewport, [32, 8, 32, 16]);
  cleared = 0;
  renderer.render(scene, camera);
  const first = cleared;
  renderer.autoClear = false;
  cleared = 0;
  renderer.render(scene, camera);
  assert.equal(cleared, first - 1, 'the output keeps the other views');
});
