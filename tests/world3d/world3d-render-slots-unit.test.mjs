// SPDX-License-Identifier: Apache-2.0
// UNIT: the two internal registries that the engine's own effects fill, with made-up effects and features on a
// stand-in WebGPU device: postEffects3D.js for the post chain and renderFeatures3D.js for the passes of a view. Both
// are private modules of the built engine; everything else comes from the public entries.
import assert from 'node:assert/strict';
import test from 'node:test';
import { RenderTarget3D } from '@egret/engine/world3d';
import { createPostPass3D, createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import { POST_EFFECTS_3D } from '../../packages/engine/dist/web/world3d/postEffects3D.js';
import { RENDER_FEATURES_3D } from '../../packages/engine/dist/web/world3d/renderFeatures3D.js';
import { boxScene, glRecorder, gpuRecorder, labelOf } from '../fixtures/world3d-post-recording.mjs';

/** Put entries into a registry for one test. A renderer copies it when it is made. */
function register(t, registry, ...entries) {
  registry.push(...entries.map(entry => () => entry));
  t.after(() => registry.splice(registry.length - entries.length));
}
/** An effect that notes what it was given and draws one pass labelled with its key. */
function fakeEffect(key, stage, { order = 0, needs = 0, draw } = {}) {
  const effect = {
    key,
    stage,
    order,
    on: true,
    seen: [],
    events: [],
    active: () => effect.on,
    needs: () => needs,
    record(context) {
      const { width, height, innerWidth, innerHeight, outputWidth, outputHeight, color } = context;
      effect.seen.push({ width, height, innerWidth, innerHeight, outputWidth, outputHeight, color });
      if (draw) return draw(context, effect);
      const layout = (effect.layout ??= context.device.createBindGroupLayout({ entries: [] }));
      context.fullscreen(
        key,
        context.pipeline('main', '', layout, context.format),
        context.group('main', layout, [context.color]),
        context.write(),
        context.width,
        context.height
      );
    },
    forgetDevice: () => effect.events.push('forget'),
    dispose: () => effect.events.push('dispose')
  };
  return effect;
}
async function open(t, content) {
  const recorder = gpuRecorder(t);
  const renderer = await createWebGPURenderer3D({
    canvas: recorder.canvas,
    device: recorder.device,
    antialias: false
  });
  const { scene, camera } = boxScene(content);
  const { postProcess: post } = renderer;
  Object.assign(post, { enabled: true, bloom: false, fxaa: false });
  const frame = target => {
    recorder.passes.length = 0;
    assert.equal(renderer.render(scene, camera, target), true);
    return recorder.passes.map(labelOf);
  };
  t.after(() => renderer.dispose());
  return {
    ...recorder,
    renderer,
    post,
    scene,
    camera,
    frame,
    chain: () => frame().filter(label => /^post/.test(label))
  };
}

test('UNIT effects of negative order run before the listed passes of a stage, the others after them', async t => {
  register(
    t,
    POST_EFFECTS_3D,
    fakeEffect('last', 'scene', { order: 7 }),
    fakeEffect('first', 'scene', { order: -1 }),
    fakeEffect('next', 'scene', { order: 0 }),
    fakeEffect('grain', 'display')
  );
  const { chain, post, renderer, output, passes } = await open(t);
  post.passes = [
    createPostPass3D({
      key: 'own',
      stage: 'scene',
      order: 100,
      wgsl: 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return color; }'
    })
  ];
  assert.deepEqual(chain(), [
    'post/first/main',
    'post/pass/own',
    'post/next/main',
    'post/last/main',
    'post/composite',
    'post/grain/main',
    'post/copy'
  ]);
  assert.equal(passes.at(-1).color, output);
  assert.equal(renderer.info.features.first, 'active');
});

test('UNIT a temporal effect moves occlusion and the hook before it, ends multisampling and FXAA, and enlarges', async t => {
  const temporal = fakeEffect('temporal', 'temporal', {
    draw(context, effect) {
      const history = context.history('sum', context.outputWidth, context.outputHeight, context.format);
      effect.histories ??= [];
      effect.histories.push([history.read.texture, history.write.texture, history.valid]);
      const layout = (effect.layout ??= {});
      context.fullscreen(
        'temporal',
        context.pipeline('main', '', layout, context.format),
        context.group('main', layout, [context.color, history.read]),
        history.write,
        context.outputWidth,
        context.outputHeight
      );
      context.replace(history.write);
    }
  });
  const second = fakeEffect('second', 'temporal');
  temporal.on = second.on = false;
  register(t, POST_EFFECTS_3D, temporal, second);
  const { chain, frame, post, renderer, passes, counts } = await open(t);
  Object.assign(post, {
    ssao: true,
    fxaa: true,
    msaa: true,
    custom: {
      key: 'hook',
      wgsl: 'fn customPost(c: vec3f, uv: vec2f) -> vec3f { return c; }',
      uniforms: new Float32Array(8)
    }
  });
  assert.deepEqual(chain(), ['post/ssao', 'post/composite|hook', 'post/fxaa']);
  assert.equal(renderer.info.postSamples, 4);
  temporal.on = second.on = true;
  assert.deepEqual(chain(), ['post/ssao', 'post/settle|hook', 'post/temporal/main', 'post/composite']);
  post.renderScale = 0.5;
  assert.deepEqual(chain(), ['post/ssao', 'post/settle|hook', 'post/temporal/main', 'post/composite']);
  assert.equal(renderer.info.postSamples, 1);
  assert.deepEqual(renderer.info.features, {
    temporal: 'active',
    second: 'unavailable',
    renderScale: 'active',
    msaa: 'unavailable'
  });
  const { width, height, innerWidth, outputWidth, outputHeight } = temporal.seen.at(-1);
  assert.deepEqual([width, height, innerWidth, outputWidth, outputHeight], [16, 8, 16, 32, 16]);
  assert.equal(passes.at(-1).groups[0].descriptor.entries[1].resource.texture, temporal.histories.at(-1)[1]);

  // Histories take turns, one pair for each view, and are not valid after a frame without the effect.
  const [before, now] = temporal.histories.slice(-2);
  assert.equal(before[2], false);
  assert.deepEqual([now[0], now[1], now[2]], [before[1], before[0], true]);
  const target = new RenderTarget3D(32, 16);
  t.after(() => target.dispose());
  frame(target);
  assert.equal(temporal.histories.at(-1)[2], false, 'another view starts its own');
  frame();
  assert.deepEqual(temporal.histories.at(-1), [now[1], now[0], true], 'and the first goes on');
  temporal.on = second.on = false;
  frame();
  temporal.on = true;
  frame();
  assert.equal(temporal.histories.at(-1)[2], false);
  for (let i = 0; i < 4; i++) frame();
  const settled = { ...counts };
  for (let i = 0; i < 4; i++) frame();
  assert.deepEqual(counts, settled);
});

test('UNIT what an effect needs settles the picture early, and one that only measures leaves it', async t => {
  let sampled;
  const meter = fakeEffect('meter', 'hdr', {
    needs: 8,
    draw(context) {
      sampled = context.color.texture;
      const pass = context.beginCompute('meter');
      context.endCompute(pass);
      context.uniform('numbers', new Float32Array([1, 2, 3, 4]));
      assert.equal(context.scratch('small', 4, 4, 'r32float', true), context.scratch('small', 4, 4, 'r32float', true));
    }
  });
  register(t, POST_EFFECTS_3D, meter);
  const { frame, post, passes } = await open(t);
  post.ssao = true;
  const labels = frame();
  assert.deepEqual(
    labels.filter(label => /post|compute/.test(label)),
    ['post/ssao', 'post/settle', 'compute', 'post/composite']
  );
  assert.equal(passes.at(-1).groups[0].descriptor.entries[1].resource.texture, sampled);
});

test('UNIT WebGL2 goes without effects and says so', t => {
  register(t, POST_EFFECTS_3D, fakeEffect('temporal', 'temporal'));
  const { canvas } = glRecorder();
  const renderer = createWebGL2Renderer3D({ canvas });
  t.after(() => renderer.dispose());
  const { scene, camera } = boxScene();
  renderer.postProcess.enabled = true;
  renderer.render(scene, camera);
  assert.deepEqual(renderer.info.features, { temporal: 'unavailable' });
});

/** A feature that draws one empty pass of its kind and notes its context. */
function fakeFeature(key, stage, order = 0) {
  const feature = {
    key,
    stage,
    order,
    on: true,
    seen: [],
    events: [],
    active: (scene, camera, view) => feature.on && (feature.views ?? ['main']).includes(view),
    record(context) {
      const { view, samples, color, depth, colorFormat, width, height } = context;
      feature.seen.push({ view, samples, color: color?.texture, depth: depth?.texture, colorFormat, width, height });
      const compute = stage === 'before' || stage === 'depth';
      const pass = compute ? context.beginCompute(key) : context.beginScenePass(key, true);
      if (compute) context.endCompute(pass);
      else {
        pass.setPipeline({ label: key });
        pass.draw(3);
        context.endPass(pass);
      }
    },
    forgetDevice: () => feature.events.push('forget'),
    dispose: () => feature.events.push('dispose')
  };
  return feature;
}

test('UNIT 7.6 timing tables stay exhaustive while the full trace includes compute and extension draws', async t => {
  register(t, RENDER_FEATURES_3D, fakeFeature('pre', 'before'), fakeFeature('lit', 'opaque'));
  register(t, POST_EFFECTS_3D, fakeEffect('filter', 'hdr'));
  const { frame, renderer } = await open(t);
  const result = renderer.measureFrame(() => frame(), { gpuTiming: true });
  assert.deepEqual(
    result.passes.map(pass => pass.stage),
    ['color', 'composite']
  );
  assert.deepEqual(
    result.allPasses.map(pass => pass.stage),
    ['compute', 'color', 'feature', 'post-effect', 'composite']
  );
  assert.deepEqual(
    result.allPasses.map(pass => pass.kind),
    ['compute', 'color', 'feature', 'postprocess', 'postprocess']
  );
  assert.equal(result.gpuCoverage.total, result.allPasses.length);
  assert.equal(
    result.drawCalls,
    result.allPasses.reduce((n, pass) => n + pass.drawCalls, 0)
  );
  assert.equal(
    result.triangles,
    result.allPasses.reduce((n, pass) => n + pass.triangles, 0)
  );
  assert.equal(result.passes[0], result.allPasses[1]);
  assert.ok(Object.isFrozen(result.passes) && Object.isFrozen(result.allPasses));
});

test('UNIT features run around the passes of a view, and only an active one splits the color pass', async t => {
  const before = fakeFeature('before', 'before'),
    depth = fakeFeature('depth', 'depth'),
    opaque = fakeFeature('opaque', 'opaque', 1),
    sooner = fakeFeature('sooner', 'opaque', 0),
    transparent = fakeFeature('transparent', 'transparent');
  const all = [before, depth, opaque, sooner, transparent];
  register(t, RENDER_FEATURES_3D, ...all);
  const { frame, passes, renderer } = await open(t);
  const kinds = () => frame().map(label => (label.startsWith('standard') ? 'scene' : label));
  assert.deepEqual(kinds(), ['compute', 'compute', 'scene', 'sooner', 'opaque', 'transparent', 'post/composite']);
  assert.deepEqual(renderer.info.features, {
    before: 'active',
    depth: 'active',
    opaque: 'active',
    sooner: 'active',
    transparent: 'active'
  });
  // Every part goes on with what the one before it left, and the depth is kept for the chain.
  const scene = passes[2];
  for (const pass of passes.slice(3, 6)) {
    assert.equal(pass.color, scene.color);
    assert.equal(pass.depth, scene.depth);
    assert.equal(pass.descriptor.colorAttachments[0].loadOp, 'load');
  }
  assert.equal(scene.descriptor.depthStencilAttachment.depthStoreOp, 'store');
  assert.deepEqual(opaque.seen.at(-1), {
    view: 'main',
    samples: 1,
    color: scene.color,
    depth: scene.depth,
    colorFormat: 'rgba16float',
    width: 32,
    height: 16
  });
  assert.equal(before.seen.at(-1).color, undefined);
  for (const feature of all) feature.on = false;
  assert.deepEqual(kinds(), ['scene', 'post/composite']);
  assert.deepEqual(renderer.info.features, {});
});

test('UNIT a feature is told which view it is in and what of it can be read', async t => {
  const opaque = fakeFeature('opaque', 'opaque');
  opaque.views = ['main', 'offscreen'];
  const over = fakeFeature('over', 'transparent');
  over.on = false;
  register(t, RENDER_FEATURES_3D, opaque, over);
  const { frame, passes, post, renderer } = await open(t, { sign: true });
  // Multisampled: the pass draws all samples, what is read is the resolved scene.
  post.msaa = true;
  frame();
  assert.equal(opaque.seen.at(-1).samples, 4);
  assert.ok(opaque.seen.at(-1).depth);
  post.msaa = false;
  const target = new RenderTarget3D(8, 8, { depthTexture: true });
  t.after(() => target.dispose());
  frame(target);
  assert.equal(opaque.seen.at(-1).view, 'offscreen');
  post.enabled = false;
  frame(target);
  assert.deepEqual([opaque.seen.at(-1).view, opaque.seen.at(-1).width], ['offscreen', 8]);
  frame();
  const bare = opaque.seen.at(-1);
  assert.deepEqual([bare.view, bare.color, bare.depth], ['main', undefined, undefined]);
  assert.equal(renderer.info.drawCalls, 3, 'the box, the feature and the sign');
  // The see-through sign goes on in a pass of its own. The bare canvas throws its depth away after its last pass, not before a feature that still tests against it.
  const stores = () => passes.map(pass => pass.descriptor.depthStencilAttachment.depthStoreOp);
  assert.deepEqual(stores(), ['store', undefined, 'discard']);
  opaque.on = false;
  over.on = true;
  frame();
  assert.deepEqual(stores(), ['store', undefined]);
  assert.deepEqual(renderer.info.features, { over: 'active' });
});

test('UNIT effects and features hear of a lost device and of the end', async t => {
  const effect = fakeEffect('effect', 'scene'),
    feature = fakeFeature('feature', 'before');
  register(t, POST_EFFECTS_3D, effect);
  register(t, RENDER_FEATURES_3D, feature);
  const { frame, renderer, lose } = await open(t);
  frame();
  const next = await lose();
  assert.deepEqual([effect.events, feature.events], [['forget'], ['forget']]);
  await renderer.restoreDevice(next);
  assert.ok(frame().includes('post/effect/main'));
  renderer.dispose();
  assert.deepEqual(
    [effect.events, feature.events],
    [
      ['forget', 'dispose'],
      ['forget', 'dispose']
    ]
  );
});
