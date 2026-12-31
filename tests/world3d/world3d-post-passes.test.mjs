// SPDX-License-Identifier: Apache-2.0
// The list of post passes and the size the scene is drawn at, through the public entries on stand-in devices that
// name every pass. Which passes run, where and how large is said here; pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createWebGL2Renderer3D } from '@egret/engine/webgl2/world3d';
import {
  createCustomPost3D,
  createPostProcessSettings3D,
  createPostPass3D,
  createWebGPURenderer3D,
  postPassFromCustom3D
} from '@egret/engine/webgpu/world3d';
import { boxScene, glRecorder, gpuRecorder, labelOf } from '../fixtures/world3d-post-recording.mjs';

const wgsl = 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return color; }',
  glsl = 'vec3 postPass(vec3 color, vec2 uv) { return color; }';
const makePass = (key, stage, options = {}) => createPostPass3D({ key, stage, wgsl, glsl, ...options });

async function webgpu(t, { scene: content, ...size } = {}) {
  const recorder = gpuRecorder(t, size);
  const renderer = await createWebGPURenderer3D({ canvas: recorder.canvas, device: recorder.device, antialias: false });
  t.after(() => renderer.dispose());
  const { scene, camera } = boxScene(content);
  const { postProcess: post } = renderer;
  Object.assign(post, { enabled: true, bloom: false, fxaa: false });
  /** The labels of the passes one frame draws. */
  const frame = target => {
    recorder.passes.length = 0;
    assert.equal(renderer.render(scene, camera, target), true);
    return recorder.passes.map(labelOf);
  };
  const chain = () => frame().filter(label => label.startsWith('post/'));
  return { ...recorder, renderer, post, scene, camera, frame, chain };
}

test('built-in post settings fill in both fields that older adapters can omit', () => {
  const first = createPostProcessSettings3D();
  assert.deepEqual(first.passes, []);
  assert.equal(first.renderScale, 1);
  assert.notEqual(first.passes, createPostProcessSettings3D().passes);
});

test('with nothing asked for, the chain runs the passes it always had and says nothing', async t => {
  const { chain, post, renderer, passes } = await webgpu(t);
  assert.deepEqual(post.passes, []);
  assert.equal(post.renderScale, 1);
  assert.deepEqual(chain(), ['post/composite']);
  post.fxaa = post.ssao = true;
  const usual = ['post/ssao', 'post/composite', 'post/fxaa'];
  assert.deepEqual(chain(), usual);
  // A pass that is switched off is no pass.
  const off = makePass('off', 'scene');
  off.enabled = false;
  post.passes = [off];
  assert.deepEqual(chain(), usual);
  assert.ok(passes.every(pass => pass.width === 32 && pass.height === 16));
  assert.deepEqual(renderer.info.features, {});
  assert.deepEqual([renderer.info.internalWidth, renderer.info.internalHeight], [32, 16]);
});

test('extended WebGPU timing keeps pass keys and sizes while an ordinary frame shares one list', async t => {
  const { frame, post, renderer } = await webgpu(t);
  const plain = renderer.measureFrame(() => frame());
  assert.equal(plain.passes, plain.allPasses);
  post.renderScale = 0.5;
  post.passes = [makePass('mist', 'scene')];
  const measured = renderer.measureFrame(() => frame());
  assert.deepEqual(
    measured.passes.map(pass => pass.stage),
    ['color', 'composite']
  );
  const mist = measured.allPasses.find(pass => pass.stage === 'post-pass');
  assert.deepEqual([mist.label, mist.width, mist.height], ['mist', 16, 8]);
  assert.ok(measured.allPasses.some(pass => pass.stage === 'upscale'));
});

test('passes run by stage and then by order, whatever their place in the list', async t => {
  const { chain, post, renderer, passes, output } = await webgpu(t);
  const late = makePass('late', 'scene', { order: 2 }),
    early = makePass('early', 'scene', { order: -1 }),
    first = makePass('first', 'scene', { order: 2 });
  post.passes = [makePass('frame', 'display'), late, makePass('glow', 'hdr'), early, first];
  const list = ['early', 'late', 'first', 'glow'].map(key => 'post/pass/' + key);
  assert.deepEqual(chain(), [...list, 'post/composite', 'post/pass/frame']);
  // The last display pass draws the output itself.
  assert.equal(passes.at(-1).color, output);
  first.order = -2;
  post.fxaa = true;
  assert.deepEqual(chain(), [
    'post/pass/first',
    'post/pass/early',
    'post/pass/late',
    'post/pass/glow',
    'post/composite',
    'post/pass/frame',
    'post/fxaa'
  ]);
  assert.equal(passes.at(-1).color, output);
  assert.equal(renderer.info.features['pass:early'], 'active');
  // Each pass reads what the one before it drew.
  const steps = passes.filter(pass => pass.label?.startsWith('post/pass/'));
  for (let i = 1; i < steps.length - 1; i++)
    assert.equal(steps[i].groups[0].descriptor.entries[1].resource.texture, steps[i - 1].color);
});

test('occlusion is in the color before a listed pass reads it', async t => {
  const { chain, post } = await webgpu(t);
  post.ssao = true;
  post.passes = [makePass('frame', 'display')];
  assert.deepEqual(chain(), ['post/ssao', 'post/composite', 'post/pass/frame']);
  post.passes = [makePass('mist', 'scene')];
  assert.deepEqual(chain(), ['post/ssao', 'post/settle', 'post/pass/mist', 'post/composite']);
});

test('renderScale draws the scene smaller, enlarges it in the chain, and leaves what follows the chain alone', async t => {
  const { frame, passes, post, renderer, output } = await webgpu(t, { scene: { sign: true } });
  post.ssao = true;
  post.renderScale = 0.5;
  post.passes = [makePass('mist', 'scene'), makePass('glow', 'hdr')];
  const labels = frame(),
    at = label => passes[labels.indexOf(label)];
  const small = pass => assert.deepEqual([pass.width, pass.height], [16, 8]),
    full = pass => assert.deepEqual([pass.width, pass.height], [32, 16]);
  const scene = passes.find(pass => pass.draws.some(label => label?.startsWith('standard')) && pass.color);
  [scene, at('post/ssao'), at('post/settle'), at('post/pass/mist')].forEach(small);
  [at('post/upscale'), at('post/pass/glow'), at('post/composite')].forEach(full);
  assert.ok(labels.indexOf('post/pass/mist') < labels.indexOf('post/upscale'));
  assert.ok(labels.indexOf('post/upscale') < labels.indexOf('post/pass/glow'));
  // The sign is drawn onto the output, tested against the scene's depth at the output's size.
  const sign = passes.at(-1);
  assert.ok(sign.draws.every(label => label.startsWith('unlit')) && sign.draws.length === 1);
  assert.equal(sign.color, output);
  full(sign);
  assert.equal(sign.depth, at('post/depth').depth);
  assert.equal(at('post/depth').groups[0].descriptor.entries[0].resource.texture, scene.depth);
  assert.deepEqual([renderer.info.internalWidth, renderer.info.internalHeight], [16, 8]);
  assert.equal(renderer.info.features.renderScale, 'active');
  post.enabled = false;
  frame();
  assert.equal(renderer.info.internalWidth, 32);
  assert.deepEqual(renderer.info.features, {});
});

test('a settled frame makes no bind group, texture or pipeline', async t => {
  const { frame, post, counts } = await webgpu(t);
  Object.assign(post, { ssao: true, bloom: true, fxaa: true, renderScale: 0.5 });
  post.passes = [makePass('a', 'scene'), makePass('b', 'scene'), makePass('c', 'hdr'), makePass('d', 'display')];
  for (let i = 0; i < 4; i++) frame();
  const before = { ...counts };
  for (let i = 0; i < 4; i++) frame();
  assert.deepEqual(counts, before);
});

test('surfaces go back when the passes have been gone for a while', async t => {
  const { frame, post, counts } = await webgpu(t);
  frame();
  const { live } = counts;
  post.passes = [makePass('a', 'scene'), makePass('b', 'scene')];
  frame();
  assert.ok(counts.live > live);
  post.passes = [];
  for (let i = 0; i < 70; i++) frame();
  assert.equal(counts.live, live);
});

test('a pass whose shader does not compile is left out and named, and a repaired one is taken again', async t => {
  const { chain, post, renderer } = await webgpu(t);
  const broken = 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return BROKEN; }';
  post.passes = [makePass('mist', 'scene', { wgsl: broken }), makePass('glow', 'hdr')];
  chain();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(chain(), ['post/pass/glow', 'post/composite']);
  assert.equal(renderer.info.features['pass:mist'], 'failed');
  assert.equal(renderer.info.features['pass:glow'], 'active');
  post.passes = [makePass('mist', 'scene')];
  assert.deepEqual(chain(), ['post/pass/mist', 'post/composite']);
  assert.equal(renderer.info.features['pass:mist'], 'active');
});

test('an older hook runs as a pass with its own live numbers', async t => {
  const { chain, post, writes } = await webgpu(t);
  const hook = createCustomPost3D({
    key: 'old',
    wgsl: 'fn customPost(color: vec3f, uv: vec2f) -> vec3f { return color * params.custom[0].x; }',
    uniforms: [0.5]
  });
  post.passes = [makePass('after', 'scene', { order: 1 }), postPassFromCustom3D(hook)];
  assert.deepEqual(chain(), ['post/settle|old', 'post/pass/after', 'post/composite']);
  hook.uniforms[0] = 0.25;
  writes.length = 0;
  chain();
  assert.ok(writes.some(([, data]) => data.includes(0.25)));
  // The hook itself is left where it was unless something needs it earlier.
  post.passes = [];
  post.custom = hook;
  assert.deepEqual(chain(), ['post/composite|old']);
  post.renderScale = 0.5;
  assert.deepEqual(chain(), ['post/settle|old', 'post/upscale', 'post/composite']);
});

test('uniforms are read each frame', async t => {
  const { chain, post, writes } = await webgpu(t);
  const mist = makePass('mist', 'scene', { uniforms: [0.125] });
  assert.equal(mist.uniforms.length, 64);
  post.passes = [mist];
  chain();
  mist.uniforms[7] = 0.375;
  writes.length = 0;
  chain();
  assert.ok(writes.some(([, data]) => data[0] === 0.125 && data[7] === 0.375));
});

test('what a pass reads is found in its source', () => {
  assert.deepEqual(makePass('none', 'scene').reads, []);
  const reads = body =>
    createPostPass3D({
      key: 'reads',
      stage: 'scene',
      wgsl: 'fn postPass(color: vec3f, uv: vec2f) -> vec3f { return ' + body + '; }'
    }).reads;
  assert.deepEqual(reads('vec3f(sceneDepth(uv))'), ['depth']);
  assert.deepEqual(reads('sceneNormal(uv) * sceneRoughness(uv)'), ['normal']);
  assert.deepEqual(reads('sceneColor(uv - sceneVelocity(uv))'), ['velocity']);
  assert.deepEqual(makePass('told', 'scene', { reads: ['velocity', 'depth'] }).reads, ['depth', 'velocity']);
});

test('bad passes and settings are refused with what is wrong', async t => {
  const refuses = (options, message, code = 'WORLD3D_INPUT_INVALID') =>
    assert.throws(() => createPostPass3D({ key: 'x', stage: 'scene', wgsl, ...options }), { code, message });
  refuses({ key: 'two words' }, /key/);
  refuses({ stage: 'end' }, /scene, hdr or display/);
  refuses({ wgsl: undefined }, /needs a shader/);
  refuses({ wgsl: 'fn main() {}' }, /postPass/);
  refuses({ order: NaN }, /order/);
  refuses({ reads: ['color'] }, /depth, normal and velocity/);
  refuses({ textures: [{}] }, /Texture3D/);
  refuses({ uniforms: new Float32Array(65) }, /64/, 'WORLD3D_BUDGET');
  refuses({ textures: [1, 2, 3] }, /at most 2/, 'WORLD3D_BUDGET');
  const { frame, post } = await webgpu(t);
  const rejected = message => assert.throws(frame, { code: 'WORLD3D_INPUT_INVALID', message });
  post.passes = [{ key: 'x', stage: 'scene', wgsl }];
  rejected(/passes\[0\] must come from createPostPass3D/);
  post.passes = [makePass('same', 'scene'), makePass('same', 'hdr', { wgsl: wgsl + ' ' })];
  rejected(/share the key "same"/);
  post.passes = [];
  for (const scale of [0.4, 1.1, NaN, '1']) {
    post.renderScale = scale;
    rejected(/renderScale must be from 0.5 to 1/);
  }
  post.renderScale = 1;
  frame();
});

function webgl2(t, content) {
  const recorder = glRecorder();
  const renderer = createWebGL2Renderer3D({ canvas: recorder.canvas, antialias: false });
  t.after(() => renderer.dispose());
  const { scene, camera } = boxScene(content),
    { postProcess: post } = renderer;
  Object.assign(post, { enabled: true, bloom: false, fxaa: false });
  const frame = () => {
    recorder.draws.length = 0;
    assert.equal(renderer.render(scene, camera), true);
    return recorder.draws;
  };
  return { ...recorder, renderer, post, frame };
}
const named = name => 'vec3 postPass(vec3 color, vec2 uv) { return color; } // ' + name;

test('WebGL2 runs the passes that have glsl, in the same order, and says which it left out', t => {
  const { frame, post, renderer } = webgl2(t, { sign: true });
  post.passes = [
    makePass('frame', 'display', { glsl: named('frame') }),
    makePass('late', 'scene', { order: 1, glsl: named('late') }),
    makePass('gpu-only', 'scene', { glsl: undefined }),
    makePass('early', 'scene', { glsl: named('early') }),
    makePass('glow', 'hdr', { glsl: named('glow') })
  ];
  post.renderScale = 0.5;
  const draws = frame(),
    at = text => draws.findIndex(draw => draw.source.includes(text));
  const order = ['// early', '// late', 'uBloom', '// frame'].map(at);
  assert.ok(order.every((place, i) => place >= 0 && (i === 0 || place > order[i - 1])));
  assert.ok(at('// glow') > at('// late') && at('// glow') < at('uBloom'));
  const size = text => [draws[at(text)].width, draws[at(text)].height];
  assert.deepEqual(size('// late'), [16, 8]);
  assert.deepEqual(size('// glow'), [32, 16]);
  assert.equal(draws[at('// frame')].framebuffer, null, 'the last pass draws the canvas');
  // The sign follows, over a depth buffer filled from the smaller scene.
  assert.ok(at('gl_FragDepth') > at('// frame'));
  assert.match(draws[at('gl_FragDepth')].source, /textureSize/);
  assert.match(draws.at(-1).source, /#define SHADING_UNLIT/);
  assert.deepEqual(renderer.info.features, {
    renderScale: 'active',
    'pass:late': 'active',
    'pass:gpu-only': 'unavailable',
    'pass:early': 'active',
    'pass:glow': 'active',
    'pass:frame': 'active'
  });
  assert.deepEqual([renderer.info.internalWidth, renderer.info.internalHeight], [16, 8]);
  post.passes = [];
  post.renderScale = 1;
  assert.equal(frame().length, 4, 'box, composite, depth and sign');
  assert.deepEqual(renderer.info.features, {});
});

test('WebGL2 reports a pass that does not compile once and draws on without it', t => {
  const { frame, post, renderer } = webgl2(t);
  const reported = [],
    old = Object.getOwnPropertyDescriptor(globalThis, 'reportError');
  Object.defineProperty(globalThis, 'reportError', { configurable: true, value: error => reported.push(error) });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'reportError', old);
    else delete globalThis.reportError;
  });
  post.passes = [
    makePass('mist', 'scene', { glsl: named('BROKEN') }),
    makePass('last', 'display', { glsl: named('last') })
  ];
  frame();
  const draws = frame();
  assert.equal(reported.length, 1);
  assert.equal(reported[0].code, 'WORLD3D_SHADER_FAILED');
  assert.match(reported[0].message, /post\/pass\/mist/);
  assert.equal(renderer.info.features['pass:mist'], 'failed');
  assert.ok(draws.some(draw => draw.source.includes('// last')) && !draws.some(draw => draw.source.includes('BROKEN')));
  // The only display pass fails: the finished picture still reaches the canvas.
  post.passes = [makePass('end', 'display', { glsl: named('BROKEN') })];
  assert.equal(frame().at(-1).framebuffer, null);
  assert.equal(frame().at(-1).framebuffer, null);
});
