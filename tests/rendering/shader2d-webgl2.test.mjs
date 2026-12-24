// SPDX-License-Identifier: Apache-2.0
// Custom 2D shaders on the public WebGL2 Host over controlled GL ports: what it asks of the context and when, and that a
// shader that is not ready, is wrong or loses the context changes nothing else. The ports compile nothing;
// examples/custom-shaders/verify.mjs compares pixels in a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { reportMemoryPressure } from '@egret/engine/web/game';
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
      // For images, which is what the frame draws, and for nothing else.
      programs: 1,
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

// Break caught: the copy, as large as the canvas, stayed until 120 more frames were drawn.
test('the copy a shader reads goes with the idle targets when memory is short, and is made again', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const shader = createShader2D({
      name: 'behind',
      fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(screen, screenUv); }'
    });
    // The page of the picture stays: this one draws from it in every frame.
    add();
    const reader = add(8);
    reader.material = createShaderMaterial2D(scope, { shader });
    await prepare(host, scope, shader);
    const left = async () => {
      reader.visible = false;
      await draw();
      reportMemoryPressure('critical');
      return f.live().filter(({ kind }) => kind === 'Texture').length;
    };
    const before = await left();
    for (let i = 0; i < 2; i++) {
      reader.visible = true;
      await draw();
      assert.equal(await left(), before);
    }
    assert.equal(shaders(host).screenCopies, 2);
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

const green = 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(0.0, 1.0, 0.0, color.a); }';
/** As long as a loop without an end holds the device before the context is lost, with time to spare. */
const holdTheDevice = () => pause(2500);
test('the shader whose first frame holds the device and loses the context is off, and the others go on', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const good = createShader2D({ name: 'good', fragment: red }),
      bad = createShader2D({ name: 'bad', fragment: green });
    add().material = createShaderMaterial2D(scope, { shader: good });
    await prepare(host, scope, good, bad);
    await draw();
    add(8).material = createShaderMaterial2D(scope, { shader: bad });
    f.autoSignal = false;
    await draw(false);
    await holdTheDevice();
    f.lose();
    f.restore();
    await host.whenReady();
    f.autoSignal = true;
    await compiled(host);
    assert.equal(shaders(host).refused, 1);
    assert.equal(customDraws(await draw()), 1);
    const [report] = await prepare(host, scope, bad);
    assert.equal(report.state, 'failed');
    assert.match(JSON.stringify(report.messages), /lost while it drew with this shader/);
  }));

test('of two shaders whose first frame loses the context, each is tried alone until the one is found', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const [good, bad] = [red, green].map((fragment, i) => createShader2D({ name: `s${i}`, fragment }));
    for (const shader of [good, bad]) add().material = createShaderMaterial2D(scope, { shader });
    await prepare(host, scope, good, bad);
    const lose = async () => {
      f.autoSignal = false;
      const drawn = customDraws(await draw(false));
      await holdTheDevice();
      f.lose();
      f.restore();
      await host.whenReady();
      f.autoSignal = true;
      await compiled(host);
      return drawn;
    };
    assert.equal(await lose(), 2);
    assert.equal(shaders(host).refused, 0);
    assert.equal(customDraws(await draw()), 1, 'the first alone');
    assert.equal(await lose(), 2, 'and the second, once the first had finished a frame');
    assert.deepEqual([shaders(host).refused, good.state, bad.state], [1, 'ready', 'failed']);
    assert.equal(customDraws(await draw()), 1);
  }));

// Break caught: a browser that took the context twice in a row turned off for good a shader that was just drawn again.
test('a shader that was just drawn again when the context went once more stays on, unless that happens twice', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const both = [red, green].map((fragment, i) => createShader2D({ name: `s${i}`, fragment }));
    for (const shader of both) add().material = createShaderMaterial2D(scope, { shader });
    await prepare(host, scope, ...both);
    const lose = async () => {
      f.lose();
      f.restore();
      await host.whenReady();
      f.autoSignal = true;
      await compiled(host);
    };
    const loseWhileDrawn = async () => {
      f.autoSignal = false;
      assert.equal(customDraws(await draw(false)), 1, 'one alone');
      await lose();
    };
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 3; i++) await draw();
      assert.equal(customDraws(await draw()), 2, 'both, after each was drawn alone');
      // Right after both were drawn, and again while the first of them is.
      await lose();
      await loseWhileDrawn();
      assert.equal(shaders(host).refused, 0);
    }
    // Without a frame that was done in between it is the same one again.
    await loseWhileDrawn();
    assert.deepEqual([shaders(host).refused, ...both.map(({ state }) => state)], [1, 'failed', 'ready']);
    assert.equal(customDraws(await draw()), 1);
  }));

test('the only shader is off when the context is lost right after its first frame for the second time', () =>
  using(async ({ f, host, scope, add, draw }) => {
    const shader = createShader2D({ name: 'only', fragment: red });
    add().material = createShaderMaterial2D(scope, { shader });
    await prepare(host, scope, shader);
    for (const refused of [0, 1]) {
      assert.equal(customDraws(await draw()), 1);
      f.lose();
      f.restore();
      await host.whenReady();
      await compiled(host);
      assert.equal(shaders(host).refused, refused);
    }
    assert.equal(customDraws(await draw()), 0);
  }));

test('a shader for a repeated picture is replaced by one that is compiled for it too', () =>
  using(async ({ host, scope, add, draw }) => {
    const shader = createShader2D({ name: 'swap', fragment: red }),
      node = add();
    node.material = createShaderMaterial2D(scope, { shader });
    node.sharedMaterial = egret.createSharedMaterial2D({
      light: [1, 1, 1, 1],
      dark: [0, 0, 0],
      blend: 'normal',
      samplingDomain: 'region',
      filter: 'linear',
      addressU: 'repeat',
      addressV: 'repeat',
      regionIsolation: 'strict',
      mipLevel: 0,
      minFilter: 'linear',
      magFilter: 'linear',
      maxAnisotropy: 1,
      mipmapFilter: 'none'
    });
    await shader.ready;
    await draw();
    await until(() => shaders(host) !== undefined);
    await draw();
    await compiled(host);
    assert.equal(customDraws(await draw()), 1);
    await shader.replaceSource({ fragment: green });
    const events = await draw();
    assert.deepEqual([customDraws(events), compiles(events)], [1, 0], 'no frame without a shader between the two');
  }));

test('a Host that closes while the driver has a program waits for it, and then lets everything go', () => {
  let linking = true;
  const parallel = gl => {
    const { getProgramParameter, getExtension } = gl;
    gl.getExtension = name =>
      name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91b1 } : (getExtension?.(name) ?? null);
    gl.getProgramParameter = (program, name) => {
      const custom = isCustom(program);
      assert.equal(custom && program.deleted === true, false, 'asked about a deleted program');
      return name === 0x91b1 ? !custom || !linking : getProgramParameter(program, name);
    };
  };
  return using(
    async ({ f, host, scope }) => {
      const ready = prepare(host, scope, createShader2D({ name: 'slow', fragment: red }));
      await until(() => f.events.some(([name, program]) => name === 'linkProgram' && isCustom(program)));
      let closed = false;
      const closing = host.close().then(() => (closed = true));
      await pause(40);
      const deleted = () => f.events.some(([name, program]) => name === 'deleteProgram' && isCustom(program));
      assert.deepEqual([closed, deleted()], [false, false]);
      linking = false;
      await Promise.all([closing, ready]);
      assert.deepEqual([closed, deleted(), host.getStatus().cleanupOutcome], [true, true, 'safe']);
      // A closed Host compiles nothing, and does not leave the caller waiting either.
      await prepare(host, scope, createShader2D({ name: 'late', fragment: green }));
    },
    { ports: parallel }
  );
});

/** A context that says itself when a program is linked, as KHR_parallel_shader_compile does. */
const linksWhen = done => gl => {
  const { getProgramParameter, getExtension } = gl;
  gl.getExtension = name =>
    name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91b1 } : (getExtension?.(name) ?? null);
  gl.getProgramParameter = (program, name) =>
    name === 0x91b1 ? !isCustom(program) || done(program) : getProgramParameter(program, name);
};
const isGreen = program => program.shaders.some(({ source }) => source.includes('vec4(0.0, 1.0, 0.0'));

test('a context lost while the driver has several programs gets them one at a time, and the one it is lost by is off', () => {
  let hold = () => true;
  return using(
    async ({ f, host, scope, add, draw }) => {
      const given = [red, green, red.replace('1.0', '0.5'), red.replace('1.0', '0.25')].map((fragment, i) =>
          createShader2D({ name: `s${i}`, fragment })
        ),
        linked = from => named(f.events.slice(from), 'linkProgram').filter(([, program]) => isCustom(program));
      let from = f.events.length;
      const ready = prepare(host, scope, ...given);
      // For pictures and for rectangles.
      await until(() => linked(from).length === 8);
      from = f.events.length;
      hold = isGreen;
      f.lose();
      f.restore();
      await host.whenReady();
      for (let i = 0; i < 100 && !linked(from).some(([, program]) => isGreen(program)); i++) await pause(10);
      await pause(40);
      const sent = linked(from).map(([, program]) => program);
      assert.equal(sent.findIndex(isGreen), sent.length - 1, 'nothing goes to the driver beside it');
      assert.equal(shaders(host).refused, 0);
      // Gone at once it may have gone for another reason: the program is compiled alone once more.
      from = f.events.length;
      f.lose();
      f.restore();
      await until(() => linked(from).some(([, program]) => isGreen(program)));
      assert.equal(shaders(host).refused, 0);
      f.lose();
      f.restore();
      const reports = await ready;
      assert.deepEqual(
        reports.map(({ state }) => state),
        ['ready', 'failed', 'ready', 'ready']
      );
      assert.match(JSON.stringify(reports[1].messages), /lost each time this shader was compiled/);
      assert.equal(shaders(host).refused, 1);
      for (const [i, shader] of given.entries()) add(i * 4).material = createShaderMaterial2D(scope, { shader });
      await compiled(host);
      assert.equal(customDraws(await draw()), 3);
    },
    { ports: linksWhen(program => !hold(program)) }
  );
});

test('a program that holds the device when it is compiled alone after a loss is off at once', () => {
  let done = () => true;
  return using(
    async ({ f, host, scope }) => {
      const given = [red, green].map((fragment, i) => createShader2D({ name: `s${i}`, fragment })),
        linked = from => named(f.events.slice(from), 'linkProgram').filter(([, program]) => isCustom(program));
      done = () => false;
      let from = f.events.length;
      const ready = prepare(host, scope, ...given);
      await until(() => linked(from).length === 4);
      done = program => !isGreen(program);
      from = f.events.length;
      f.lose();
      f.restore();
      await until(() => linked(from).some(([, program]) => isGreen(program)));
      await holdTheDevice();
      assert.equal(shaders(host).refused, 0);
      f.lose();
      f.restore();
      assert.deepEqual(
        (await ready).map(({ state }) => state),
        ['ready', 'failed']
      );
    },
    { ports: linksWhen(program => done(program)) }
  );
});

test('programs that something waits for go to the driver four at a time, with a fence behind them', () =>
  using(async ({ f, host, scope }) => {
    const from = f.events.length,
      given = [red, green].map((fragment, i) => createShader2D({ name: `s${i}`, fragment }));
    // Read before, so that nothing holds them back.
    await Promise.all(given.map(({ ready }) => ready));
    f.autoSignal = false;
    const ready = prepare(host, scope, ...given),
      count = name => named(f.events.slice(from), name).length;
    await until(() => count('linkProgram') === 4);
    await pause(60);
    assert.deepEqual(
      [count('linkProgram') === 4, count('getProgramParameter')],
      [true, 0],
      'not asked before the fence'
    );
    const asked = count('getError');
    f.signalAll();
    await ready;
    // Once for the outcome of the four and once for drawing with them, each with the objects it leaves, and once for
    // what they were drawn with.
    assert.ok(count('getError') - asked <= 5, `${count('getError') - asked}`);
    assert.equal(shaders(host).programs, 4);
    f.autoSignal = true;
  }));

test('a new program is drawn with once out of sight before anybody hears that it is ready', () =>
  using(
    async ({ f, host, scope, add, draw }) => {
      f.autoSignal = false;
      const from = f.events.length,
        shader = createShader2D({ name: 'new', fragment: red });
      let isReady = false;
      const ready = prepare(host, scope, shader).then(reports => {
        isReady = true;
        return reports;
      });
      await until(() => customDraws(f.events.slice(from)) > 0);
      await pause(40);
      const events = f.events.slice(from),
        at = events.findIndex(([name]) => name === 'drawArrays');
      // One point of a target of its own, with the state of a usual draw.
      assert.deepEqual(named(events.slice(0, at), 'viewport').at(-1).slice(1), [0, 0, 1, 1]);
      assert.notEqual(named(events.slice(0, at), 'bindFramebuffer').at(-1)[2], null);
      assert.deepEqual([isReady, shaders(host).programs], [false, 0], 'the driver has it still');
      f.signalAll();
      f.autoSignal = true;
      assert.deepEqual(
        (await ready).map(({ state }) => state),
        ['ready']
      );
      // Nothing of it stays bound, and what it was drawn with is gone.
      await compiled(host);
      await pause(20);
      const after = f.events.slice(from);
      for (const name of ['bindFramebuffer', 'useProgram', 'bindVertexArray', 'bindTexture'])
        assert.equal(named(after, name).at(-1).at(-1), null, name);
      assert.equal(named(after, 'deleteFramebuffer').length, 1);
      assert.equal(named(after, 'deleteVertexArray').length, 2);
      assert.equal(named(after, 'deleteTexture').length, 2);
      add().material = createShaderMaterial2D(scope, { shader });
      assert.deepEqual([customDraws(await draw()), shaders(host).refused], [1, 0]);
    },
    { ports: linksWhen(() => true) }
  ));

test('while the game draws, new programs are drawn with out of sight one at a time', () =>
  using(
    async ({ f, host, scope, add, draw }) => {
      add(8);
      await draw();
      const given = [red, green].map((fragment, i) => createShader2D({ name: `s${i}`, fragment }));
      for (const [i, shader] of given.entries()) add(i * 4).material = createShaderMaterial2D(scope, { shader });
      await Promise.all(given.map(({ ready }) => ready));
      await draw();
      f.autoSignal = false;
      const from = f.events.length;
      await until(() => customDraws(f.events.slice(from)) > 0);
      await pause(40);
      assert.equal(customDraws(f.events.slice(from)), 1);
      f.signalAll();
      f.autoSignal = true;
      await compiled(host);
      assert.equal(customDraws(f.events.slice(from)), 2);
      assert.equal(shaders(host).programs, 2);
    },
    { ports: linksWhen(() => true) }
  ));

test('a context lost while a new program is drawn with out of sight compiles it again', () =>
  using(
    async ({ f, host, scope }) => {
      f.autoSignal = false;
      const from = f.events.length,
        ready = prepare(host, scope, createShader2D({ name: 'lost', fragment: red }));
      await until(() => customDraws(f.events.slice(from)) > 0);
      f.lose();
      f.autoSignal = true;
      f.restore();
      assert.deepEqual(
        (await ready).map(({ state }) => state),
        ['ready']
      );
      assert.equal(shaders(host).refused, 0);
    },
    { ports: linksWhen(() => true) }
  ));

test('an error of a frame that has not asked yet is not taken for one of a shader that is compiled meanwhile', () =>
  using(
    async ({ f, host, scope, add, draw }) => {
      add();
      await draw();
      f.autoSignal = false;
      await draw(false);
      f.errors.push(1282);
      const [report] = await prepare(host, scope, createShader2D({ name: 'fine', fragment: red }));
      assert.equal(report.state, 'ready');
      f.signalAll();
      await assert.rejects(host.whenIdle(), error => error.code === 'WEBGL2_VALIDATION');
      assert.equal(host.getStatus().state, 'failed');
    },
    { ports: linksWhen(() => true) }
  ));

test('a kept layer waits for the shaders of its frame, and refuses a frame that has not its shaders yet', () =>
  using(async ({ f, host, engine, scope, add }) => {
    const shader = createShader2D({ name: 'kept', fragment: red }),
      frame = () =>
        engine.captureSharedFrame({
          width: 16,
          height: 16,
          clearColor: 0,
          clearAlpha: 0,
          outputAlpha: 'premultiplied'
        }),
      layer = host.createSharedLayer2D();
    add().material = createShaderMaterial2D(scope, { shader });
    // The layer would keep the picture without the shader for good.
    await assert.rejects(layer.update(frame()), error => error.code === 'WEBGL2_LAYER_NOT_READY');
    assert.equal(layer.state, 'empty');
    await shader.ready;
    const from = f.events.length;
    await layer.update(frame());
    // The first draw of the layer has the shader, after the one out of sight: nothing was compiled for this Host before.
    assert.equal(customDraws(f.events.slice(from)), 2);
    assert.equal(layer.state, 'ready');
  }));

// Break caught: the layer was drawn once, with the first shader that is tried and the other object plain, and kept so.
test('a layer drawn after a loss that either of two shaders may have caused is ready with both of them', () =>
  using(async ({ f, host, engine, scope, add, draw }) => {
    const both = [red, green].map((fragment, i) => createShader2D({ name: `s${i}`, fragment }));
    for (const shader of both) add().material = createShaderMaterial2D(scope, { shader });
    await prepare(host, scope, ...both);
    assert.equal(customDraws(await draw()), 2);
    f.lose();
    f.restore();
    await host.whenReady();
    await compiled(host);
    const layer = host.createSharedLayer2D(),
      frame = engine.captureSharedFrame({ ...SIZE, clearColor: 0, clearAlpha: 0, outputAlpha: 'premultiplied' });
    const from = f.events.length;
    await layer.update(frame);
    assert.equal(layer.state, 'ready');
    assert.equal(customDraws(f.events.slice(from)), 3, 'the first alone, and then the two');
    assert.deepEqual([shaders(host).refused, both.map(({ state }) => state)], [0, ['ready', 'ready']]);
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

test('a program for copies that always raises an error ends the preparation of the shaders that need it', () => {
  // An error names no program, so the ones that went together go again one at a time: the copier too.
  let tried = 0;
  return using(async ({ f, host, scope }) => {
    f.onCall = (name, [program]) => {
      if (name !== 'linkProgram' || isCustom(program)) return;
      if (++tried < 20) f.errors.push(1282);
    };
    const [reads, plain] = await prepare(
      host,
      scope,
      createShader2D({
        name: 'behind',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(screen, screenUv); }'
      }),
      createShader2D({ name: 'plain', fragment: red })
    );
    f.onCall = undefined;
    assert.deepEqual([reads.state, plain.state], ['failed', 'ready']);
    assert.ok(tried <= 3, `${tried}`);
    assert.deepEqual([shaders(host).refused, host.getStatus().state], [1, 'active']);
  });
});

test('a context lost again while it comes back still gets the shaders it was compiling', () => {
  let hold = true;
  return using(
    async ({ f, host, scope, add, draw }) => {
      const shader = createShader2D({ name: 'red', fragment: red });
      add().material = createShaderMaterial2D(scope, { shader });
      const ready = prepare(host, scope, shader);
      await until(() => f.events.some(([name, program]) => name === 'linkProgram' && isCustom(program)));
      f.lose();
      // Long enough that the compiler waits for the Host.
      await pause(40);
      f.restore();
      await until(() => host.getStatus().state === 'restoring');
      f.lose();
      hold = false;
      await pause();
      f.restore();
      await host.whenReady();
      const [report] = await ready;
      assert.equal(report.state, 'ready');
      assert.equal(shaders(host).programs, 2);
      assert.equal(customDraws(await draw()), 1);
    },
    { ports: linksWhen(() => !hold) }
  );
});

test('a Host that has failed says of no shader that it is compiled', () =>
  using(async ({ f, host, engine, scope, add, draw }) => {
    const node = add();
    await draw();
    await draw();
    f.errors.push(1282);
    await assert.rejects(draw(), error => error.code === 'WEBGL2_VALIDATION');
    assert.equal(host.getStatus().state, 'failed');
    const shader = createShader2D({ name: 'red', fragment: red });
    node.material = createShaderMaterial2D(scope, { shader });
    await shader.ready;
    const [real] = engine.captureSharedFrame(SIZE).shaders,
      heard = [];
    await host.prepareShaders2D([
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
    ]);
    assert.deepEqual(heard, []);
  }));

for (const [how, end] of [
  ['was stopped', host => host.stop()],
  ['has closed', host => host.close()]
])
  test(`a Host that ${how} keeps nobody waiting for a shader`, () =>
    using(
      async ({ f, host, scope }) => {
        const make = name => createShader2D({ name, fragment: red }),
          early = prepare(host, scope, make('early'));
        await until(() => f.events.some(([name, program]) => name === 'linkProgram' && isCustom(program)));
        const ended = end(host);
        await pause();
        await ended;
        const late = prepare(host, scope, make('late')).then(() => 'answered');
        assert.equal(await Promise.race([late, pause(400).then(() => 'waiting')]), 'answered');
        assert.equal(await Promise.race([early.then(() => 'answered'), pause(400).then(() => 'waiting')]), 'answered');
        // The driver never finishes here: the Host closes without it, and nothing is left that fails unheard.
        const unheard = [],
          hear = cause => unheard.push(cause);
        process.on('unhandledRejection', hear);
        try {
          await host.close().catch(() => {});
          await pause(40);
        } finally {
          process.off('unhandledRejection', hear);
        }
        assert.deepEqual(unheard, []);
      },
      { ports: linksWhen(() => false) }
    ));

test('shaders prepared before the Host starts are compiled when a frame draws with them', async () => {
  const f = glPorts(),
    host = createSharedWebGL2Host({ canvas: f.canvas });
  f.canvas.width = f.canvas.height = 16;
  await using(async ({ engine, scope, add }) => {
    const shader = createShader2D({ name: 'red', fragment: red });
    add().material = createShaderMaterial2D(scope, { shader });
    await prepare(host, scope, shader).catch(() => {});
    try {
      await host.start();
      const draw = () => host.renderSharedFrame(engine.captureSharedFrame(SIZE));
      draw();
      await host.whenIdle();
      await until(() => shaders(host)?.programs > 0, 'the shaders of a Host that started later');
      const from = f.events.length;
      draw();
      assert.equal(customDraws(f.events.slice(from)), 1);
      await host.whenIdle();
    } finally {
      await host.close();
    }
  });
});

test('a frame that needs more than 16 copies of the screen is drawn, and that is told once', () => {
  const told = [];
  return using(
    async ({ host, scope, add, draw }) => {
      const shader = createShader2D({
          name: 'behind',
          fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(screen, screenUv); }'
        }),
        material = createShaderMaterial2D(scope, { shader });
      const pair = () => {
        add();
        add().material = material;
      };
      for (let i = 0; i < 16; i++) pair();
      await prepare(host, scope, shader);
      await draw();
      assert.deepEqual([shaders(host).screenCopies, shaders(host).screenCopiesSkipped, told.length], [16, 0, 0]);
      pair();
      for (let i = 0; i < 3; i++) await draw();
      assert.deepEqual([shaders(host).screenCopies, shaders(host).screenCopiesSkipped], [64, 3]);
      assert.deepEqual(
        told.map(({ code, phase }) => [code, phase]),
        [['FRAME_SHADER_BUDGET', 'frame']]
      );
      assert.match(told[0].cause.message, /more than 16 copies.*one right after another/);
      assert.equal(host.getStatus().firstFailure, null);
    },
    { onDiagnostic: diagnostic => told.push(diagnostic) }
  );
});

test('an error of a frame before it copies the screen at another size leaves nothing unknown', async () => {
  let seen;
  await using(async ({ f, host, engine, scope, add, draw }) => {
    seen = host;
    const shader = createShader2D({
      name: 'behind',
      fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(screen, screenUv); }'
    });
    add();
    add(4).material = createShaderMaterial2D(scope, { shader });
    await prepare(host, scope, shader);
    await draw();
    // Every object the second size takes is there but the copy, so nothing asks before it.
    f.onCall = name => {
      if (name !== 'drawArrays') return;
      f.onCall = undefined;
      f.errors.push(1282);
    };
    assert.throws(
      () => host.renderSharedFrame(engine.captureSharedFrame({ width: 12, height: 16 })),
      error => error.code === 'WEBGL2_VALIDATION'
    );
    await host.whenIdle().catch(() => {});
    assert.equal(host.getStatus().state, 'failed');
  });
  assert.equal(seen.getStatus().cleanupOutcome, 'safe');
});
