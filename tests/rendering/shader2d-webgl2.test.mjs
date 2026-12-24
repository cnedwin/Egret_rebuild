// SPDX-License-Identifier: Apache-2.0
// Custom 2D shaders on the public WebGL2 Host over controlled GL ports: what it asks of the context and when, and that a
// shader that is not ready, is wrong or loses the context changes nothing else. The ports compile nothing;
// examples/custom-shaders/verify.mjs compares pixels in a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharedWebGL2Host } from '@egret/engine/webgl2';
import { createShader2D, createShaderFilter2D, createShaderMaterial2D, prepareShaders2D } from '@egret/engine/shader2d';
import { egret, glPorts, until } from '../fixtures/gl-shared-rendering.mjs';

const SIZE = { width: 16, height: 16 },
  WINDOW = 16384;
const pause = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
/** A Host over the ports, with an engine whose frames it draws. `ports` changes the context before the Host has it. */
async function using(body, { ports, ...options } = {}) {
  const f = glPorts();
  // What a Host calls is captured when it starts.
  ports?.(f.gl);
  const host = createSharedWebGL2Host({
      canvas: f.canvas,
      enableEffects: true,
      maxFramesInFlight: 1,
      recovery: 'automatic',
      ...options
    }),
    told = [];
  f.canvas.width = f.canvas.height = 16;
  const engine = await egret.createEngine({
      host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} },
      onDiagnostic: diagnostic => told.push(diagnostic)
    }),
    scope = engine.createScope(),
    type = egret.createAssetType('shader2d-webgl2', egret.isTexture),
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
  /** Draws a frame and gives what it asked of the context. */
  const draw = async (settled = true) => {
    const from = f.events.length;
    host.renderSharedFrame(engine.captureSharedFrame(SIZE));
    const events = f.events.slice(from);
    if (settled) await host.whenIdle();
    return events;
  };
  try {
    await host.start(() => {});
    await host.whenReady();
    await body({ f, host, engine, scope, add, table, told, draw });
  } finally {
    scope.dispose();
    await engine.dispose();
    await host.close().catch(() => {});
  }
}
const shaders = host => host.getSharedStatus().resources.shaders;
/** Waits until nothing is being compiled any more. */
const compiled = host => until(() => shaders(host)?.compiling === 0, 'the shaders of the host');
const named = (events, name) => events.filter(([call]) => call === name);
const draws = events => named(events, 'drawArrays').length;
const isCustom = program => program?.shaders?.some(({ source }) => source.includes('s2d_fragment')) === true;
const customDraws = events => {
  let program,
    count = 0;
  for (const [name, value] of events)
    if (name === 'useProgram') program = value;
    else if (name === 'drawArrays' && isCustom(program)) count++;
  return count;
};
const COMPILING = ['createShader', 'createProgram', 'compileShader', 'linkProgram', 'shaderSource'];
const compiles = events => events.filter(([name]) => COMPILING.includes(name)).length;
/** Compiles shaders ahead, each by a material of its own. */
const prepare = (host, scope, ...given) =>
  prepareShaders2D(
    host,
    given.map(shader => createShaderMaterial2D(scope, { shader }))
  );
const red = 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(1.0, 0.0, 0.0, color.a); }';

test('a game without custom shaders asks nothing more of the context, and its status says nothing of them', () =>
  using(async ({ f, host, add, draw }) => {
    const programs = named(f.events, 'createProgram').length;
    add();
    const events = await draw();
    await pause(20);
    assert.equal(named(f.events, 'createProgram').length, programs);
    assert.equal(named(events, 'bindBufferRange').filter(([, , binding]) => binding === 2).length, 0);
    assert.equal(f.owners.filter(one => isCustom(one)).length, 0);
    assert.equal('shaders' in host.getSharedStatus().resources, false);
  }));

test('a shader compiles outside frames; until it has, its object is drawn as without it', () =>
  using(async ({ f, host, scope, add, draw }) => {
    add();
    const node = add(4),
      shader = createShader2D({
        name: 'amount',
        uniforms: { amount: { type: 'float', value: 0.25 } },
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(amount, 0.0, 0.0, color.a); }'
      });
    node.material = createShaderMaterial2D(scope, { shader });
    await shader.ready;
    const first = await draw();
    // One ordinary batch and the resolve.
    assert.deepEqual([draws(first), customDraws(first), compiles(first)], [2, 0, 0]);
    await until(() => shaders(host) !== undefined);
    await draw();
    await compiled(host);
    const second = await draw();
    assert.deepEqual([draws(second), customDraws(second), compiles(second)], [3, 1, 0]);
    // Its window of the table: 16,384 bytes at a multiple of 256, with the parameter in the row after the frame's.
    const [[, , , buffer, offset, size]] = named(second, 'bindBufferRange').filter(([, , binding]) => binding === 2);
    assert.deepEqual([offset % 256, size], [0, WINDOW]);
    assert.equal(new Float32Array(buffer.bytes.buffer, offset + 16, 1)[0], 0.25);
    assert.deepEqual(shaders(host), {
      // For images and for rectangles.
      programs: 2,
      compiling: 0,
      refused: 0,
      screenCopies: 0,
      screenCopiesSkipped: 0
    });
    assert.deepEqual([f.gl.getError(), host.getStatus().state], [0, 'active']);
  }));

/** A driver that does not take a stage with `mark` in it, and says so in the words of ANGLE. */
const refusing = mark => gl => {
  const { getProgramParameter, getShaderParameter } = gl,
    wrong = ({ source }) => source.includes(mark);
  gl.getProgramParameter = (program, name) =>
    name === gl.LINK_STATUS && program.shaders.some(wrong) ? false : getProgramParameter(program, name);
  gl.getShaderParameter = (shader, name) =>
    name === gl.COMPILE_STATUS && wrong(shader) ? false : getShaderParameter(shader, name);
  gl.getShaderInfoLog = ({ source }) =>
    `ERROR: 0:${source.split('\n').findIndex(line => line.includes(mark)) + 1}: 'x' : too much\n\0`;
};
const wrongSource = {
  name: 'wrong',
  fragment: 'vec4 customFragment(vec4 color, vec2 uv) {\n  float x = 0.125;\n  return color * x;\n}'
};
test('a shader the driver refuses is told once at the line of its author, and everything else is drawn', () =>
  using(
    async ({ f, host, scope, add, told, draw }) => {
      add();
      const wrong = add(4),
        right = add(8),
        shader = createShader2D(wrongSource),
        other = createShader2D({ name: 'red', fragment: red });
      wrong.material = createShaderMaterial2D(scope, { shader });
      right.material = createShaderMaterial2D(scope, { shader: other });
      const [refused, ready] = await prepare(host, scope, shader, other);
      assert.deepEqual([refused.state, ready.state], ['failed', 'ready']);
      assert.equal(refused.messages[0].line, 2);
      const events = await draw();
      await draw();
      // The first two are one batch, the last is the shader's, and the resolve.
      assert.deepEqual([draws(events), customDraws(events)], [3, 1]);
      assert.equal(shaders(host).refused, 1);
      assert.equal(told.length, 1);
      assert.equal(host.getStatus().state, 'active');
      assert.equal(
        f
          .live()
          .filter(one => one.kind === 'Program' && isCustom(one) && one.shaders.some(s => s.source.includes('0.125')))
          .length,
        0
      );
    },
    { ports: refusing('0.125') }
  ));

test('prepareShaders2D compiles ahead for images and rectangles, and a filter once', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const shader = createShader2D({ name: 'red', fragment: red });
    const reports = await prepare(host, scope, shader);
    assert.deepEqual(
      reports.map(one => one.state),
      ['ready']
    );
    assert.equal(shaders(host).programs, 2);
    const node = add();
    node.material = createShaderMaterial2D(scope, { shader });
    const events = await draw();
    assert.deepEqual([customDraws(events), compiles(events)], [1, 0]);
    // Another shader of the same source uses the same programs.
    const twin = createShader2D({ name: 'twin', fragment: red });
    add(4).material = createShaderMaterial2D(scope, { shader: twin });
    await prepare(host, scope, twin);
    assert.equal(shaders(host).programs, 2);
    assert.equal(f.owners.filter(one => one.kind === 'Program' && isCustom(one)).length, 2);
  }));

test('a filter runs between its group and the composite, and reads its extra picture as numbers', () =>
  using(async ({ f, host, scope, add, table, draw }) => {
    const shader = createShader2D({
        name: 'bend',
        textures: { map: { kind: 'data', wrap: 'repeat', filter: 'linear' } },
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(source, uv + texture(map, uv).rg); }'
      }),
      filter = createShaderFilter2D(scope, { shader, textures: { map: table } });
    const node = add();
    node.filters = [filter];
    await prepareShaders2D(host, [filter]);
    const plain = await (async () => {
      node.filters = null;
      return draws(await draw());
    })();
    node.filters = [filter];
    const events = await draw();
    assert.equal(customDraws(events), 1);
    // The group's picture, its filter and the composite in place of one draw.
    assert.equal(draws(events), plain + 2);
    const at = events.findIndex(([name], i) => name === 'drawArrays' && customDraws(events.slice(0, i + 1)) === 1);
    const before = events.slice(0, at);
    assert.ok(
      named(before, 'texParameteri').some(([, , key, value]) => key === f.gl.TEXTURE_WRAP_S && value === f.gl.REPEAT)
    );
    const formats = named(f.events, 'texStorage2D').map(([, , , format]) => format);
    assert.ok(formats.includes(f.gl.RGBA8));
  }));

test('what is drawn is copied for a shader that reads it, once for readers in a row', () =>
  using(async ({ host, scope, add, draw }) => {
    const shader = createShader2D({
        name: 'behind',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(screen, screenUv); }'
      }),
      material = createShaderMaterial2D(scope, { shader });
    add();
    add(4).material = material;
    add(8).material = material;
    await prepare(host, scope, shader);
    const first = await draw();
    assert.equal(shaders(host).screenCopies, 1);
    // The plain draw, the copy, the two readers in one batch and the resolve.
    assert.deepEqual([draws(first), customDraws(first)], [4, 1]);
    add(12);
    add(0).material = material;
    await draw();
    assert.equal(shaders(host).screenCopies, 3);
  }));

test('a lost context compiles its programs again, and draws the ordinary way until it has', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const shader = createShader2D({ name: 'red', fragment: red });
    add().material = createShaderMaterial2D(scope, { shader });
    await prepare(host, scope, shader);
    assert.equal(customDraws(await draw()), 1);
    f.lose();
    f.restore();
    await host.whenReady();
    await compiled(host);
    assert.equal(shaders(host).programs, 2);
    const events = await draw();
    assert.deepEqual([customDraws(events), compiles(events)], [1, 0]);
  }));

test('a shader whose first frame loses the context twice is off, and the others go on', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const good = createShader2D({ name: 'good', fragment: red }),
      bad = createShader2D({
        name: 'bad',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(0.0, 1.0, 0.0, color.a); }'
      });
    add().material = createShaderMaterial2D(scope, { shader: good });
    await prepare(host, scope, good, bad);
    await draw();
    const node = add(8);
    node.material = createShaderMaterial2D(scope, { shader: bad });
    for (const refused of [0, 1]) {
      await compiled(host);
      // The frame is still on the device when the context goes.
      f.autoSignal = false;
      await draw(false);
      f.lose();
      f.autoSignal = true;
      f.restore();
      await host.whenReady();
      assert.equal(shaders(host).refused, refused);
    }
    await compiled(host);
    const events = await draw();
    assert.equal(customDraws(events), 1);
    const [report] = await prepare(host, scope, bad);
    assert.equal(report.state, 'failed');
    assert.match(JSON.stringify(report.messages), /lost twice/);
  }));

test('programs of sources that nothing draws any more are let go', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const node = add();
    for (let i = 0; i < 34; i++) {
      const shader = createShader2D({
        name: 'edit',
        fragment: `vec4 customFragment(vec4 color, vec2 uv) { return vec4(${(i / 100).toFixed(2)}, 0.0, 0.0, 1.0); }`
      });
      node.material = createShaderMaterial2D(scope, { shader });
      await prepare(host, scope, shader);
    }
    assert.equal(shaders(host).programs, 68);
    for (let i = 0; i < 1210; i++) await draw();
    assert.equal(shaders(host).programs, 64);
    assert.equal(f.live().filter(isCustom).length, 64);
    assert.equal(customDraws(await draw()), 1);
  }));
