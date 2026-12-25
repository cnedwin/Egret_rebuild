// SPDX-License-Identifier: Apache-2.0
// Custom 2D shaders on the public WebGPU Host over controlled GPU ports: what it asks of the device and when, and that a
// shader that is not ready or is wrong changes nothing else. The ports compile nothing; examples/custom-shaders/verify.mjs
// compares pixels in a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createShader2D, createShaderFilter2D, createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { egret, passes, submit, withPorts, writes } from '../fixtures/gpu-shared-rendering.mjs';

const SIZE = { width: 16, height: 16 };
/** A Host whose device also has explicit layouts, with an engine whose frames it draws. */
const using = body =>
  withPorts(async f => {
    f.device.createBindGroupLayout = descriptor => (f.calls.push(['groupLayout', descriptor]), { own: descriptor });
    f.device.createPipelineLayout = descriptor => (f.calls.push(['pipelineLayout', descriptor]), { made: descriptor });
    const told = [];
    const engine = await egret.createEngine({
        host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} },
        onDiagnostic: diagnostic => told.push(diagnostic)
      }),
      scope = engine.createScope(),
      type = egret.createAssetType('shader2d-webgpu', egret.isTexture),
      pixels = egret.createImageData2D({ width: 4, height: 4, pixels: new Uint8Array(64).fill(255) }),
      numbers = egret.createImageData2D({ width: 2, height: 2, pixels: new Uint8Array(16).fill(9) });
    engine.assets.register(type, {
      load: async ({ id }) => egret.createTexture(id === 'numbers' ? numbers : pixels),
      dispose: value => value.dispose()
    });
    const lease = async id =>
      scope.use(await engine.assets.acquire(egret.createAssetRef(type, id), { signal: scope.signal }));
    const picture = await lease('picture'),
      table = await lease('numbers');
    const add = (x = 0, parent = engine.stage) => {
      const node = scope.use(new egret.Bitmap(picture));
      node.x = x;
      parent.addChild(node);
      return node;
    };
    try {
      await body({ f, engine, scope, add, table, told, frame: () => engine.captureSharedFrame(SIZE) });
    } finally {
      scope.dispose();
      await engine.dispose();
    }
  });
/** Lets the module load and everything compile that was asked for. */
async function settle(f) {
  for (let i = 0; i < 6; i++) {
    await new Promise(resolve => setTimeout(resolve, 5));
    await f.pump();
  }
}
const own = f => f.pipelines.filter(one => one.descriptor.layout !== 'auto');
/** The draws of the first pass, the one the scene is drawn in. */
const drawn = record => passes(record.events)[0].draws;
const red = 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(1.0, 0.0, 0.0, color.a); }';

test('a game without custom shaders asks nothing more of the device, and its status says nothing of them', async () =>
  using(async ({ f, add, frame }) => {
    const host = f.sharedHost();
    await f.ready(host);
    const started = f.pipelines.length;
    add();
    await submit(f, host, frame());
    await settle(f);
    assert.equal(f.pipelines.length, started);
    assert.equal(f.calls.filter(([name]) => name === 'groupLayout' || name === 'pipelineLayout').length, 0);
    assert.equal('shaders' in host.getSharedStatus().resources, false);
  }));

test('a shader compiles outside frames; until it has, its object is drawn as without it', async () =>
  using(async ({ f, scope, add, frame }) => {
    const host = f.sharedHost();
    await f.ready(host);
    const plain = add(),
      node = add(4),
      shader = createShader2D({
        name: 'red',
        uniforms: { amount: { type: 'float', value: 0.25 } },
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(amount, 0.0, 0.0, color.a); }'
      });
    node.material = createShaderMaterial2D(scope, { shader });
    await shader.ready;
    const first = await submit(f, host, frame());
    assert.equal(drawn(first).length, 1, 'both objects are one ordinary batch');
    assert.equal(first.events.filter(([name]) => name === 'shader' || name === 'pipeline').length, 0);
    await settle(f);
    const [program] = own(f);
    assert.equal(program.descriptor.vertex.buffers[0].arrayStride, 52);
    assert.equal(program.descriptor.layout.made.bindGroupLayouts.length, 3);
    const second = await submit(f, host, frame()),
      [, custom] = drawn(second);
    assert.equal(drawn(second).length, 2);
    assert.equal(custom.pipeline, program.value);
    assert.equal(second.events.filter(([name]) => name === 'shader' || name === 'pipeline').length, 0);
    // Its own group is the table's window: 16,384 bytes at a multiple of 256, with the parameter in the first row.
    const groups = second.events.filter(([name, index]) => name === 'setBindGroup' && index === 2);
    assert.equal(groups.length, 1);
    const { buffer, offset, size } = groups[0][2].descriptor.entries[0].resource;
    assert.deepEqual([offset % 256, size], [0, 16384]);
    const [[, , , bytes]] = writes(second.events, buffer);
    assert.equal(new Float32Array(bytes.buffer, offset + 16, 1)[0], 0.25);
    assert.ok(buffer.descriptor.size >= offset + size);
    assert.equal(plain.isDisposed, false);
    assert.deepEqual(host.getSharedStatus().resources.shaders, {
      programs: 1,
      compiling: 0,
      refused: 0,
      screenCopies: 0,
      screenCopiesSkipped: 0
    });
  }));

test('a kept layer waits for the shaders of its frame, and refuses a frame that has not its shaders yet', () =>
  using(async ({ f, engine, scope, add }) => {
    const frame = () =>
        engine.captureSharedFrame({ ...SIZE, clearColor: 0, clearAlpha: 0, outputAlpha: 'premultiplied' }),
      host = f.sharedHost({ enableLayers: true });
    await f.ready(host);
    const layer = host.createSharedLayer2D(),
      shader = createShader2D({ name: 'kept', fragment: red });
    add().material = createShaderMaterial2D(scope, { shader });
    // The layer would keep the picture without the shader for good.
    await assert.rejects(layer.update(frame()), error => error.code === 'WEBGPU_LAYER_NOT_READY');
    assert.equal(layer.state, 'empty');
    await shader.ready;
    const from = f.calls.length,
      updated = layer.update(frame());
    for (let i = 0; i < 20 && layer.state !== 'ready'; i++) await settle(f);
    assert.equal(layer.state, 'ready');
    await updated;
    const used = f.calls
      .slice(from)
      .filter(([name, value]) => name === 'setPipeline' && own(f).some(one => one.value === value));
    // The first draw of all has the shader: nothing was compiled for this Host before.
    assert.equal(used.length, 1);
  }));

// Break caught: the device refuses the frame for such a rectangle, and the Host was lost with it.
test('a filter group that lies beside the group around it is composed with a rectangle inside the target', async () =>
  using(async ({ f, engine, scope, add, frame }) => {
    const host = f.sharedHost({ enableEffects: true });
    await f.ready(host);
    const shader = createShader2D({ name: 'far', fragment: red }),
      group = scope.use(new egret.Sprite());
    engine.stage.addChild(group);
    add(2, group);
    // 16 is the width of the frame: the padding reaches back to it, and the picture with its padding does not.
    add(16 + 9, group).filters = [createShaderFilter2D(scope, { shader, padding: 6 })];
    group.filters = [createShaderFilter2D(scope, { shader })];
    const prepared = prepareShaders2D(host, [group.filters[0]]);
    await settle(f);
    await prepared;
    // The first frame, which has targets of the exact size.
    const { events } = await submit(f, host, frame());
    let target,
      cuts = 0;
    for (const [name, first, ...rest] of events)
      if (name === 'pass') target = first.colorAttachments[0].view.texture?.descriptor.size;
      else if (name === 'setScissorRect' && target !== undefined) {
        const [y, width, height] = rest;
        cuts++;
        assert.ok(first + width <= target.width && y + height <= target.height, `${first},${y}`);
      }
    assert.ok(cuts >= 4);
  }));

test('a shader the browser refuses is told once at the line of its author, and everything else is drawn', async () =>
  using(async ({ f, scope, add, frame, told }) => {
    const { createShaderModule } = f.device;
    f.device.createShaderModule = function (descriptor) {
      const module = createShaderModule.call(this, descriptor),
        line = descriptor.code.split('\n').findIndex(text => text.includes('0.125')) + 1;
      module.getCompilationInfo = async () => ({
        messages: line === 0 ? [] : [{ type: 'error', lineNum: line, message: 'too much' }]
      });
      return module;
    };
    const host = f.sharedHost();
    await f.ready(host);
    add();
    const wrong = add(4),
      shader = createShader2D({
        name: 'wrong',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) {\n  float a = uv.x;\n  return color * (a + 0.125);\n}'
      });
    wrong.material = createShaderMaterial2D(scope, { shader });
    await shader.ready;
    for (let i = 0; i < 3; i++) {
      const record = await submit(f, host, frame());
      assert.equal(drawn(record).length, 1);
      await settle(f);
    }
    assert.equal(shader.state, 'failed');
    assert.deepEqual(
      shader.messages.map(({ code, line }) => [code, line]),
      [['DRIVER', 3]]
    );
    assert.equal(told.filter(({ code }) => code === 'SHADER2D_COMPILE_FAILED').length, 1);
    assert.equal(host.getStatus().state, 'active');
    assert.equal(host.getSharedStatus().resources.shaders?.refused, 1);
  }));

test('a pipeline that fails refuses its shader and not the Host', async () =>
  using(async ({ f, scope, add, frame }) => {
    const host = f.sharedHost();
    await f.ready(host);
    const shader = createShader2D({ name: 'red', fragment: red });
    add().material = createShaderMaterial2D(scope, { shader });
    await shader.ready;
    await submit(f, host, frame());
    for (let i = 0; i < 20 && own(f).length === 0; i++) {
      await new Promise(resolve => setTimeout(resolve, 5));
      f.settleScopes();
    }
    own(f)[0].reject(new Error('no room for the pipeline'));
    await settle(f);
    assert.equal(shader.state, 'failed');
    assert.match(shader.messages[0].text, /no room for the pipeline/);
    assert.equal(drawn(await submit(f, host, frame())).length, 1);
    assert.equal(host.getStatus().state, 'active');
  }));

test('prepareShaders2D compiles ahead, and each blend of a shader is a pipeline made once', async () =>
  using(async ({ f, scope, add, frame }) => {
    const host = f.sharedHost();
    await f.ready(host);
    const material = createShaderMaterial2D(scope, { shader: createShader2D({ name: 'red', fragment: red }) }),
      ready = prepareShaders2D(host, [material]);
    await settle(f);
    assert.deepEqual(
      (await ready).map(one => one.state),
      ['ready']
    );
    const ahead = own(f).length;
    assert.equal(ahead, 6, 'with a picture for each blend, and one without');
    for (const blend of ['normal', 'add', 'multiply', 'screen', 'erase']) {
      const node = add();
      node.material = material;
      node.blendMode = blend;
    }
    const made = own(f).map(one => one.value);
    const first = drawn(await submit(f, host, frame()));
    assert.equal(first.length, 5);
    assert.ok(
      first.every(({ pipeline }) => made.includes(pipeline)),
      'no frame without it, whatever the blend'
    );
    await settle(f);
    assert.equal(own(f).length, ahead);
  }));

test('a filter runs between its group and the composite, and reads its extra picture as numbers', async () =>
  using(async ({ f, scope, add, table, frame }) => {
    const host = f.sharedHost({ enableEffects: true });
    await f.ready(host);
    const filter = createShaderFilter2D(scope, {
      shader: createShader2D({
        name: 'numbers',
        textures: { map: { kind: 'data', filter: 'nearest', wrap: 'repeat' } },
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(texture(map, uv).rgb, color.a); }'
      }),
      textures: { map: table },
      padding: 2
    });
    add(4).filters = [filter];
    const ready = prepareShaders2D(host, [filter]);
    await settle(f);
    await ready;
    const record = await submit(f, host, frame()),
      run = passes(record.events);
    // The scene, the group, the filter, the composite with nothing after it, the canvas.
    const at = run.findIndex(pass => pass.pipeline !== undefined && own(f).some(one => one.value === pass.pipeline));
    assert.ok(at > 0);
    const { entries } = run[at].binding.descriptor;
    assert.deepEqual(
      entries.map(entry => entry.binding),
      [0, 11, 12, 13, 1, 5]
    );
    assert.equal(entries.find(entry => entry.binding === 1).resource.texture.descriptor.format, 'rgba8unorm');
    assert.deepEqual(
      ['magFilter', 'addressModeU'].map(key => entries.find(entry => entry.binding === 5).resource.descriptor[key]),
      ['nearest', 'repeat']
    );
    // The composite reads the target the filter wrote.
    const composite = run[at + 1].binding.descriptor.entries;
    assert.equal(composite.find(entry => entry.binding === 1).resource, run[at].descriptor.colorAttachments[0].view);
  }));

test('what is drawn is copied for a shader that reads it, once for readers in a row', async () =>
  using(async ({ f, scope, add, frame }) => {
    const host = f.sharedHost();
    await f.ready(host);
    const material = createShaderMaterial2D(scope, {
        shader: createShader2D({
          name: 'glass',
          uniforms: { shade: { type: 'float', value: 1 } },
          fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(screen, screenUv) * shade; }'
        })
      }),
      // Another blend keeps two readers in a row in batches of their own.
      other = createShaderMaterial2D(scope, { shader: material.shader });
    add();
    add(2).material = material;
    const second = add(4);
    second.material = other;
    second.blendMode = 'add';
    const ready = prepareShaders2D(host, [material]);
    await settle(f);
    await ready;
    await submit(f, host, frame());
    await settle(f);
    const count = () => host.getSharedStatus().resources.shaders.screenCopies,
      before = count();
    let record = await submit(f, host, frame());
    assert.equal(count() - before, 1);
    assert.deepEqual(record.events.filter(([name]) => name === 'setScissorRect')[1].slice(1), [0, 0, 16, 16]);
    // An ordinary draw between them: only what it covers is copied again.
    engineOrder(add(8), second);
    record = await submit(f, host, frame());
    assert.equal(count() - before, 3);
    const parts = record.events.filter(([name]) => name === 'setScissorRect').map(row => row.slice(1).join());
    assert.ok(parts.includes('2,0,10,4'), parts.join(' | '));
  }));
test('a frame that needs more than 16 copies of the screen is drawn, and that is told once', async () =>
  using(async ({ f, scope, add, frame }) => {
    const told = [],
      host = f.sharedHost({ onDiagnostic: diagnostic => told.push(diagnostic) });
    await f.ready(host);
    const shader = createShader2D({
        name: 'glass',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(screen, screenUv); }'
      }),
      material = createShaderMaterial2D(scope, { shader });
    for (let i = 0; i < 17; i++) {
      add();
      add().material = material;
    }
    const ready = prepareShaders2D(host, [material]);
    await settle(f);
    await ready;
    for (let i = 0; i < 3; i++) {
      await submit(f, host, frame());
      await settle(f);
    }
    assert.ok(host.getSharedStatus().resources.shaders.screenCopiesSkipped >= 2);
    assert.deepEqual(
      told.map(({ code, phase }) => [code, phase]),
      [['FRAME_SHADER_BUDGET', 'frame']]
    );
  }));
/** Puts a node right before another. */
function engineOrder(node, before) {
  const { parent } = before;
  parent.setChildIndex(node, parent.getChildIndex(before));
}

// One is asked for while the Host is well, or none, so that the module of shaders is there when the Host ends or not.
for (const [how, end] of [
  ['has failed', f => f.lost.resolve({ reason: 'unknown', message: 'gone' })],
  ['was stopped', (_f, host) => host.stop()],
  ['has closed', (_f, host) => host.close()]
])
  for (const early of [false, true])
    test(`a Host that ${how} keeps nobody waiting for a shader, ${early ? 'one it had begun with too' : 'the first one too'}`, () =>
      using(async ({ f, engine, scope, add }) => {
        const make = name => createShaderMaterial2D(scope, { shader: createShader2D({ name, fragment: red }) }),
          host = f.sharedHost(),
          waits = [];
        await f.ready(host);
        if (early) waits.push(prepareShaders2D(host, [make('early')]));
        await new Promise(resolve => setTimeout(resolve, 20));
        // What a lost device still held is not known to be let go.
        if (how === 'has failed') f.allowUnsafe(host);
        const ended = end(f, host);
        await settle(f);
        await ended;
        const material = make('late'),
          heard = [];
        add().material = material;
        await prepareShaders2D({ prepareShaders2D: async () => {} }, [material]);
        const [real] = engine.captureSharedFrame(SIZE).shaders;
        waits.push(
          host.prepareShaders2D([
            {
              ...Object.fromEntries(
                ['id', 'name', 'drawing', 'alpha', 'rowVectors', 'usesScreen', 'vertex', 'textures'].map(key => [
                  key,
                  real[key]
                ])
              ),
              text: (...given) => real.text(...given),
              prepare: (...given) => real.prepare(...given),
              report: () => heard.push('report'),
              compiled: () => heard.push('compiled')
            }
          ])
        );
        const all = Promise.all(waits).then(() => 'answered');
        await settle(f);
        assert.equal(await Promise.race([all, 'waiting']), 'answered');
        assert.deepEqual(heard, []);
      }));
