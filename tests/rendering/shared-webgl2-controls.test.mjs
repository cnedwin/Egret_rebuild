// SPDX-License-Identifier: Apache-2.0
// Public SDK with controlled browser ports: no rasterization or native proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import { egret, glPorts, until } from '../fixtures/gl-shared-rendering.mjs';
import { createSharedWebGL2Host } from '@egret/engine/webgl2';
import { cacheAsBitmap, createRenderTexture2D, getDisplayTextureStats } from '@egret/engine/display';

const PROFILE = 'egret.shared-frame2d/1';
const TOP = [
  'canvas',
  'onDiagnostic',
  'pixelRatio',
  'maxBackingPixels',
  'maxCommands',
  'maxClipRectangles',
  'maxPreparedVertices',
  'maxClipEdgeTests',
  'maxUploadBytes',
  'maxPendingUploadBytes',
  'maxPendingFrames',
  'maxReadbackBytes',
  'enableReadback',
  'maxSourceTriangles',
  'maxFrameGeometryBytes',
  'maxPendingGeometryBytes',
  'maxTupleComparisons',
  'outputAlpha',
  'restoreTimeoutMs',
  'measureSharedFrames',
  'preserveDrawingBuffer',
  'presentationResize',
  'prepareLayerPrograms'
];
const code = name => e => e instanceof egret.EgretError && e.code === 'WEBGL2_' + name;
async function author(body) {
  const engine = await egret.createEngine({
    host: {
      surface: {},
      start() {},
      stop() {},
      async close() {},
      setTimeout() {
        return () => {};
      }
    }
  });
  const scope = engine.createScope();
  const sprite = scope.use(new egret.Sprite());
  engine.stage.addChild(sprite);
  sprite.graphics.beginFill(0xff0000).drawRect(0, 0, 4, 4).endFill();
  try {
    return await body({ engine, scope, sprite, frame: () => engine.captureSharedFrame({ width: 8, height: 8 }) });
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}

test('GL G01 options snapshot once in order; getter causes and unknown properties remain separate', async () => {
  const f = glPorts(),
    trace = [];
  const input = Object.defineProperties(
    {},
    Object.fromEntries(
      TOP.map(key => [
        key,
        {
          get() {
            trace.push(key);
            return key === 'canvas' ? f.canvas : undefined;
          }
        }
      ])
    )
  );
  Object.defineProperty(input, 'device', {
    get() {
      throw Error('unknown property read');
    }
  });
  const h = createSharedWebGL2Host(input);
  assert.deepEqual(trace, TOP);
  assert.equal(h.surface, f.canvas);
  assert.equal(h.sharedFrameProfile, PROFILE);
  assert.equal('renderFrame' in h, false);
  assert.equal('renderTexturedFrame' in h, false);
  assert.equal(h.getStatus().state, 'new');
  assert.deepEqual(f.events, []);
  const cause = {},
    bad = Object.defineProperties(
      { canvas: f.canvas, maxCommands: -1 },
      {
        restoreTimeoutMs: {
          get() {
            throw cause;
          }
        }
      }
    );
  assert.throws(
    () => createSharedWebGL2Host(bad),
    e => code('OPTIONS_INVALID')(e) && e.cause === cause
  );
  await h.close();
});

test('GL G02 startup qualifies attributes, formats and actual non-power-of-two UBO alignment', async () => {
  for (const alignment of [4, 12, 16, 256]) {
    const f = glPorts({ alignment }),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    const first = h.start();
    assert.equal(h.start(), first);
    assert.equal(h.whenReady(), first);
    await first;
    assert.equal(h.getStatus().state, 'active');
    assert.equal(h.getStatus().generation, 1);
    assert.deepEqual(f.events.find(row => row[0] === 'getContext').slice(1), ['webgl2', f.options]);
    await h.close();
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
    assert.equal(f.live().length, 0);
    assert.equal(f.listenerCount(), 0);
    await assert.rejects(h.start(), code('CLOSED'));
  }
  for (const [port, expected] of [
    [{ alignment: 3 }, 'CONTEXT_LIMIT'],
    [{ attributes: { antialias: true } }, 'CONTEXT_ATTRIBUTES_UNSUPPORTED'],
    [{ colorEncoding: constantsSRGB() }, 'FORMAT_UNSUPPORTED']
  ]) {
    const f = glPorts(port),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    await assert.rejects(h.start(), code(expected));
    await h.close();
    assert.equal(f.live().length, 0);
  }
});
test('GL G02 preserveDrawingBuffer is optional and the acquired context must match its requested value', async () => {
  const kept = glPorts({ attributes: { preserveDrawingBuffer: true } }),
    live = createSharedWebGL2Host({ canvas: kept.canvas, preserveDrawingBuffer: true });
  await live.start();
  assert.deepEqual(kept.events.find(row => row[0] === 'getContext').slice(1), [
    'webgl2',
    { ...kept.options, preserveDrawingBuffer: true }
  ]);
  await live.close();
  assert.equal(kept.live().length, 0);
  for (const value of [true, false]) {
    const f = glPorts({ attributes: { preserveDrawingBuffer: !value } }),
      h = createSharedWebGL2Host({ canvas: f.canvas, preserveDrawingBuffer: value });
    await assert.rejects(h.start(), code('CONTEXT_ATTRIBUTES_UNSUPPORTED'));
    await h.close();
    assert.equal(f.live().length, 0);
  }
});
test('GL G02 stable presentation retains the first backing while logical frame dimensions change', async () => {
  for (const blendSpace of ['linear', 'srgb']) {
    // The fake port must report the attachment encoding of the requested working texture:
    // RGBA8 for code-space blending (LINEAR), SRGB8_ALPHA8 for linear-light blending (SRGB).
    const f = glPorts({ workingEncoding: blendSpace === 'srgb' ? 9729 : constantsSRGB() }),
      h = createSharedWebGL2Host({ canvas: f.canvas, presentationResize: 'stable', blendSpace, enableEffects: true });
    // The genuine Engine captures its Host's colour recipe; options cannot spoof that frame profile.
    const engine = await egret.createEngineForProfile({ host: h }, egret.SHARED_FRAME_PROFILE_2D),
      scope = engine.createScope();
    const sprite = scope.use(new egret.Sprite());
    engine.stage.addChild(sprite);
    sprite.graphics.beginFill(0xff0000).drawRect(0, 0, 4, 4).endFill();
    try {
      for (const [width, height] of [
        [24, 12],
        [12, 24],
        [24, 12]
      ]) {
        const frame = engine.captureSharedFrame({ width, height });
        const before = f.events.length;
        h.renderSharedFrame(frame);
        await h.whenIdle();
        const calls = f.events.slice(before);
        assert.deepEqual([f.canvas.width, f.canvas.height], [24, 12]);
        assert.deepEqual(calls.filter(row => row[0] === 'viewport')[0].slice(1), [0, 0, width, height]);
        assert.deepEqual(
          calls
            .filter(row => row[0] === 'viewport')
            .at(-1)
            .slice(1),
          [0, 0, 24, 12]
        );
        assert.deepEqual(calls.find(row => row[0] === 'uniform2f' && row[1].name === 'outputSize').slice(2), [24, 12]);
        assert.equal(h.getStatus().pendingFrames, 0);
      }
    } finally {
      scope.dispose();
      await engine.dispose();
    }
    assert.equal(f.live().length, 0);
  }
  const f = glPorts();
  assert.throws(
    () => createSharedWebGL2Host({ canvas: f.canvas, presentationResize: 'stable', enableReadback: true }),
    code('OPTIONS_INVALID')
  );
  assert.deepEqual(f.events, []);
});
function constantsSRGB() {
  return 35904;
}

// Break caught: end a batch at another page, bind every page to the first unit, or leave a page bound to a later unit.
test('GL G03 bitmaps of two pages in turn are one draw; each page has its own texture unit and none stays bound', async () =>
  author(async a => {
    const sizes = [
        [4, 2],
        [2, 6]
      ],
      pages = sizes.map(([width, height]) =>
        egret.createImageData2D({ width, height, pixels: new Uint8Array(4 * width * height).fill(255) })
      );
    const type = egret.createAssetType('gl-two-pages', egret.isTexture);
    a.engine.assets.register(type, {
      async load(ref) {
        return egret.createTextureView(pages[Number(ref.id)], {
          packed: { x: 0, y: 0, width: 1, height: 2 },
          logicalWidth: 1,
          logicalHeight: 2,
          trimX: 0,
          trimY: 0,
          quarterTurn: 0
        });
      },
      dispose(value) {
        value.dispose();
      }
    });
    const leases = [];
    for (const id of ['0', '1'])
      leases.push(
        a.scope.use(await a.engine.assets.acquire(egret.createAssetRef(type, id), { signal: a.scope.signal }))
      );
    a.sprite.visible = false;
    for (const [index, page] of [0, 1, 0, 1].entries()) {
      const node = a.scope.use(new egret.Bitmap(leases[page]));
      node.x = 2 * index;
      a.engine.stage.addChild(node);
    }
    const frame = a.frame();
    assert.equal(frame.pages.length, 2);
    assert.deepEqual(
      frame.commands.map(command => frame.regions[command.regionIndex].pageIndex),
      [0, 1, 0, 1]
    );
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    await h.start();
    // The program of a batch of several pages is linked at startup, after the others, and its eight page samplers name the eight units then.
    const programs = f.events.filter(row => row[0] === 'linkProgram').map(row => row[1]),
      paged = programs.at(-1);
    assert.ok(
      /uniform highp sampler2D page7;/.test(paged.shaders[1].source) &&
        !/sampler2D page7/.test(programs[0].shaders[1].source)
    );
    assert.deepEqual(
      f.events.filter(row => row[0] === 'uniform1i').map(row => [row[1].program === paged, row[1].name, row[2]]),
      Array.from({ length: 8 }, (_value, unit) => [true, 'page' + unit, unit])
    );
    const before = f.events.length;
    h.renderSharedFrame(frame);
    await h.whenIdle();
    const events = f.events.slice(before),
      gl = f.gl;
    // One draw of the four bitmaps, by that program, then the resolve.
    assert.deepEqual(
      events.filter(row => row[0] === 'drawArrays').map(row => row.slice(1)),
      [
        [gl.TRIANGLES, 0, 24],
        [gl.TRIANGLES, 0, 3]
      ]
    );
    const used = events
      .slice(
        0,
        events.findIndex(row => row[0] === 'drawArrays')
      )
      .filter(row => row[0] === 'useProgram')
      .at(-1);
    assert.equal(used[1], paged);
    // The block of the batch names page 0 for the first unit and page 1 for the second.
    const block = events.filter(
      row => row[0] === 'bufferSubData' && row[1] === gl.UNIFORM_BUFFER && !(row[3] instanceof Uint32Array)
    );
    assert.equal(block.length, 1);
    const bytes = new Uint8Array(block[0][3].buffer, block[0][3].byteOffset, block[0][3].byteLength);
    assert.deepEqual([...new Uint32Array(bytes.slice(48, 80).buffer)], [0, 1, ...Array(6).fill(4294967295)]);
    // Both rows of the region table name their page and its size.
    const table = events.filter(
      row => row[0] === 'bufferSubData' && row[1] === gl.UNIFORM_BUFFER && row[3] instanceof Uint32Array
    );
    assert.deepEqual(
      [...table[0][3]].filter((_value, index) => index % 12 >= 8),
      [0, 0, 4, 2, 0, 1, 2, 6]
    );
    // Between the start of the frame's draws and the draw itself: the second unit is selected once, given a
    // texture that is not the first unit's, and the first unit is selected again before the draw.
    const draw = events.findIndex(row => row[0] === 'drawArrays'),
      leading = events.slice(0, draw);
    const units = leading.filter(row => row[0] === 'activeTexture').map(row => row[1] - gl.TEXTURE0);
    assert.deepEqual(units.slice(-2), [1, 0]);
    assert.equal(units.filter(unit => unit > 1).length, 0);
    const selected = leading.map((row, index) => [row, index]).filter(([row]) => row[0] === 'activeTexture'),
      last = selected.at(-2)[1];
    const second = leading[last + 1];
    assert.equal(second[0], 'bindTexture');
    assert.equal(second[1], gl.TEXTURE_2D);
    assert.ok(second[2]);
    const first = leading
      .slice(0, last)
      .filter(row => row[0] === 'bindTexture' && row[1] === gl.TEXTURE_2D && row[2])
      .at(-1);
    assert.notEqual(first[2], second[2]);
    // After the draw the second unit holds nothing, and the first unit is the selected one for the resolve.
    const trailing = events.slice(draw + 1),
      resolve = trailing.findIndex(row => row[0] === 'drawArrays');
    const after = trailing.slice(0, resolve).filter(row => row[0] === 'activeTexture' || row[0] === 'bindTexture');
    assert.deepEqual(
      after.slice(0, 3).map(row => (row[0] === 'activeTexture' ? row[1] - gl.TEXTURE0 : row[2])),
      [1, null, 0]
    );
    await h.close();
    assert.equal(f.live().length, 0);
  }));

// Break caught: start on a context that cannot hold five attributes, a second uniform block for the region window, or the eight pages of a batch.
test('GL G02 a context one below any limit the batched layout needs is refused at startup; the least values start', async () => {
  const needed = {
    MAX_VERTEX_ATTRIBS: 5,
    MAX_UNIFORM_BLOCK_SIZE: 16368,
    MAX_UNIFORM_BUFFER_BINDINGS: 2,
    MAX_VERTEX_UNIFORM_BLOCKS: 2,
    MAX_TEXTURE_IMAGE_UNITS: 8
  };
  const least = glPorts({ parameters: needed }),
    started = createSharedWebGL2Host({ canvas: least.canvas });
  await started.start();
  assert.equal(started.getStatus().state, 'active');
  await started.close();
  assert.equal(least.live().length, 0);
  for (const [name, value] of Object.entries(needed)) {
    const f = glPorts({ parameters: { ...needed, [name]: value - 1 } }),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    await assert.rejects(h.start(), code('CONTEXT_LIMIT'), name);
    assert.equal(f.events.filter(row => row[0] === 'createProgram').length, 0, name);
    await h.close();
    assert.equal(f.live().length, 0);
  }
});

test('GL G03 genuine saved shared frames submit; lookalikes refuse before native allocation', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    await h.start();
    const frame = a.frame(),
      before = f.events.length;
    assert.throws(() => h.renderSharedFrame({ ...frame }), code('FRAME_PROFILE_UNSUPPORTED'));
    assert.equal(f.events.length, before);
    assert.equal(h.getStatus().lastSerial, 0);
    assert.equal(h.renderSharedFrame(frame), undefined);
    await h.whenIdle();
    assert.equal(h.getStatus().lastSerial, 1);
    assert.equal(h.getStatus().pendingFrames, 0);
    assert.equal(f.events.filter(row => row[0] === 'drawArrays').length, 2, 'one solid draw and one final resolve');
    assert.ok(Object.isFrozen(h.getSharedStatus().retention));
    await h.close();
    assert.equal(f.live().length, 0);
  }));

// Break caught: keep the region or the opacity in the batch key, give a solid draw the region block, or bind a window per draw.
test('GL G03 draws of different regions and opacities of one page are one draw through one window of the region table', async () =>
  author(async a => {
    for (const alignment of [16, 256]) {
      const page = egret.createImageData2D({ width: 4, height: 2, pixels: new Uint8Array(32).fill(255) }),
        textures = [];
      const type = egret.createAssetType('gl-batch-' + alignment, egret.isTexture);
      a.engine.assets.register(type, {
        async load(ref) {
          const texture = egret.createTextureView(page, {
            packed: { x: Number(ref.id.split(':')[1]), y: 0, width: 1, height: 2 },
            logicalWidth: 1,
            logicalHeight: 2,
            trimX: 0,
            trimY: 0,
            quarterTurn: 0
          });
          textures.push(texture);
          return texture;
        },
        dispose(value) {
          value.dispose();
        }
      });
      const nodes = [],
        opacities = [1, 0.5, 0.25];
      for (const [index, x] of [0, 2, 0].entries()) {
        const lease = a.scope.use(
          await a.engine.assets.acquire(egret.createAssetRef(type, alignment + ':' + x), { signal: a.scope.signal })
        );
        const node = a.scope.use(new egret.Bitmap(lease));
        node.x = 2 * index;
        node.alpha = opacities[index];
        a.engine.stage.addChild(node);
        nodes.push(node);
      }
      // The fixture's rectangle is drawn first; move it behind the images and give it an opacity of its own.
      a.engine.stage.setChildIndex(a.sprite, 3);
      a.sprite.alpha = 0.75;
      const frame = a.frame();
      assert.deepEqual(
        frame.commands.map(command => command.kind),
        ['image', 'image', 'image', 'rect']
      );
      assert.equal(frame.regions.length, 2);
      const f = glPorts({ alignment }),
        h = createSharedWebGL2Host({ canvas: f.canvas });
      await h.start();
      const programs = f.events.filter(row => row[0] === 'linkProgram').map(row => row[1]);
      // The sampled program declares the region window at binding point 1; the solid program does not declare it.
      const bindings = f.events
        .filter(row => row[0] === 'uniformBlockBinding')
        .map(row => [programs.indexOf(row[1]), row[3]]);
      assert.deepEqual(bindings.slice(0, 3), [
        [0, 0],
        [0, 1],
        [1, 0]
      ]);
      assert.ok(
        /uniform RegionWindow/.test(programs[0].shaders[0].source) &&
          !/RegionWindow/.test(programs[1].shaders[0].source + programs[1].shaders[1].source)
      );
      const before = f.events.length;
      h.renderSharedFrame(frame);
      await h.whenIdle();
      const events = f.events.slice(before),
        gl = f.gl;
      // Three images are one draw of eighteen vertices; the rectangle follows with the other program; then the resolve.
      assert.deepEqual(
        events.filter(row => row[0] === 'drawArrays').map(row => row.slice(1)),
        [
          [gl.TRIANGLES, 0, 18],
          [gl.TRIANGLES, 18, 6],
          [gl.TRIANGLES, 0, 3]
        ]
      );
      const order = events
        .filter(row => row[0] === 'useProgram' || row[0] === 'drawArrays')
        .map(row => (row[0] === 'drawArrays' ? 'draw' : programs.indexOf(row[1])));
      assert.deepEqual(order.slice(0, order.indexOf('draw', order.indexOf('draw') + 1) + 1), [0, 'draw', 1, 'draw']);
      // Five float attributes of one 52-byte row.
      assert.deepEqual(
        events
          .filter(row => row[0] === 'vertexAttribPointer')
          .slice(0, 5)
          .map(row => [row[1], row[2], row[5], row[6]]),
        [
          [0, 2, 52, 0],
          [1, 2, 52, 8],
          [2, 4, 52, 16],
          [3, 3, 52, 32],
          [4, 2, 52, 44]
        ]
      );
      // Each batch has its own range of the vertex arena, eighteen rows at 0 and six at 18 * 52, and one upload
      // writes both.
      const written = events.filter(row => row[0] === 'bufferSubData' && row[1] === gl.ARRAY_BUFFER);
      assert.deepEqual(
        written.map(row => [row[2], row[3].length]),
        [[0, 24 * 13]]
      );
      assert.deepEqual(
        events
          .filter(row => row[0] === 'drawArrays')
          .map(row => row.slice(1))
          .slice(0, 2),
        [
          [gl.TRIANGLES, 0, 18],
          [gl.TRIANGLES, 18, 6]
        ]
      );
      const rows = written.flatMap(row => [...row[3]]);
      assert.deepEqual(
        Array.from({ length: 24 }, (_value, vertex) => [rows[13 * vertex + 11], rows[13 * vertex + 12]]),
        [
          ...[0, 1, 2].flatMap(index => Array(6).fill([index === 1 ? 1 : 0, opacities[index]])),
          ...Array(6).fill([0, 0.75])
        ]
      );
      // The region table is one uniform buffer of one whole window; only the two regions' rows are written.
      assert.deepEqual(
        events
          .filter(row => row[0] === 'bufferData' && row[1] === gl.UNIFORM_BUFFER)
          .map(row => row[2])
          .sort((x, y) => x - y),
        [2 * Math.ceil(128 / alignment) * alignment, 16368]
      );
      const table = events.filter(
        row => row[0] === 'bufferSubData' && row[1] === gl.UNIFORM_BUFFER && row[3] instanceof Uint32Array
      );
      assert.deepEqual(
        table.map(row => [row[2], [...row[3]]]),
        [[0, [1, 2, 0, 0, 1, 2, 0, 0, 0, 0, 4, 2, 1, 2, 0, 0, 1, 2, 2, 0, 0, 0, 4, 2]]]
      );
      // A batch of one page is drawn by the program of one page sampler, on the first unit; no other unit is selected.
      assert.deepEqual(
        events
          .filter(row => row[0] === 'uniform1i' && /^page/.test(row[1].name))
          .map(row => [programs.indexOf(row[1].program), row[1].name, row[2]]),
        [[0, 'page', 0]]
      );
      assert.deepEqual(
        events
          .filter(row => row[0] === 'activeTexture')
          .map(row => row[1] - gl.TEXTURE0)
          .filter(unit => unit !== 0),
        []
      );
      // The window is bound once, at binding point 1, in full.
      assert.deepEqual(
        events
          .filter(row => row[0] === 'bindBufferRange' && row[2] === 1 && row[3] !== null)
          .map(row => [row[4], row[5]]),
        [[0, 16368]]
      );
      assert.deepEqual(
        events.filter(row => row[0] === 'bindBufferRange' && row[2] === 0 && row[3] !== null).map(row => row[5]),
        [128, 128]
      );
      // A frame of the rectangle alone leases and binds no region table.
      for (const node of nodes) node.visible = false;
      const solid = f.events.length;
      h.renderSharedFrame(a.frame());
      await h.whenIdle();
      const after = f.events.slice(solid);
      assert.deepEqual(
        after.filter(row => row[0] === 'drawArrays').map(row => row.slice(1)),
        [
          [gl.TRIANGLES, 0, 6],
          [gl.TRIANGLES, 0, 3]
        ]
      );
      assert.equal(after.filter(row => row[0] === 'bindBufferRange' && row[2] === 1 && row[3] !== null).length, 0);
      assert.equal(after.filter(row => row[0] === 'bufferSubData' && row[3] instanceof Uint32Array).length, 0);
      await h.close();
      assert.equal(f.live().length, 0);
      for (const node of nodes) node.dispose();
    }
  }));

// Break caught: sample the white pixel under a shape, or draw without sampling a white pixel whose region is trimmed
// or a pixel that is not white.
test('GL G03 a shape is drawn without sampling its white pixel; a trimmed region or another colour is sampled', async () =>
  author(async a => {
    const pixel = bytes => egret.createImageData2D({ width: 1, height: 1, pixels: new Uint8Array(bytes) });
    const whole = {
      packed: { x: 0, y: 0, width: 1, height: 1 },
      logicalWidth: 1,
      logicalHeight: 1,
      trimX: 0,
      trimY: 0
    };
    const cases = {
      // The middle pixel of a logical three by three: the eight around it are transparent.
      trimmed: [pixel([255, 255, 255, 255]), { ...whole, logicalWidth: 3, logicalHeight: 3, trimX: 1, trimY: 1 }],
      red: [pixel([255, 0, 0, 255]), whole],
      clear: [pixel([255, 255, 255, 254]), whole],
      white: [pixel([255, 255, 255, 255]), whole]
    };
    const type = egret.createAssetType('gl-white-pixel', egret.isTexture),
      textures = [];
    a.engine.assets.register(type, {
      async load(ref) {
        const [page, region] = cases[ref.id];
        const texture = egret.createTextureView(page, { ...region, quarterTurn: 0 });
        textures.push(texture);
        return texture;
      },
      dispose(value) {
        value.dispose();
      }
    });
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    await h.start();
    const programs = f.events.filter(row => row[0] === 'linkProgram').map(row => row[1]),
      [sampled, solid] = programs;
    assert.ok(/texelFetch/.test(sampled.shaders[1].source) && !/texelFetch/.test(solid.shaders[1].source));
    // The programs of the draws of one frame, without the resolve that ends it.
    const drawn = async () => {
      const before = f.events.length;
      h.renderSharedFrame(a.frame());
      await h.whenIdle();
      let current;
      const used = [];
      for (const row of f.events.slice(before)) {
        if (row[0] === 'useProgram') current = row[1];
        else if (row[0] === 'drawArrays')
          used.push(current === solid ? 'solid' : current === sampled ? 'sampled' : 'other');
      }
      return used.slice(0, -1);
    };
    // A circle, a rounded rectangle and a line, beside the fixture's rectangle: no draw of the frame samples.
    const shape = a.scope.use(new egret.Sprite());
    shape.graphics.beginFill(0x00ff00).drawCircle(4, 4, 3).endFill();
    shape.graphics.beginFill(0x0000ff).drawRoundRect(1, 1, 5, 5, 2).endFill();
    shape.graphics.lineStyle(1, 0xffffff).moveTo(0, 0).lineTo(7, 7);
    a.engine.stage.addChild(shape);
    assert.ok(a.frame().commands.some(command => command.kind === 'mesh'));
    const shapes = await drawn();
    assert.ok(shapes.length >= 1);
    assert.ok(
      shapes.every(program => program === 'solid'),
      shapes.join()
    );
    shape.visible = false;
    a.sprite.visible = false;
    // A bitmap of one pixel is drawn without sampling only when that pixel is opaque white and is its whole region.
    for (const [id, expected] of [
      ['trimmed', 'sampled'],
      ['red', 'sampled'],
      ['clear', 'sampled'],
      ['white', 'solid']
    ]) {
      const lease = a.scope.use(
        await a.engine.assets.acquire(egret.createAssetRef(type, id), { signal: a.scope.signal })
      );
      const node = a.scope.use(new egret.Bitmap(lease));
      a.engine.stage.addChild(node);
      assert.deepEqual(await drawn(), [expected], id);
      node.visible = false;
    }
    await h.close();
    assert.equal(f.live().length, 0);
  }));

test('GL G03 contained clips preserve packed attributes and exact tuple admission', async () =>
  author(async a => {
    const unclipped = a.frame();
    a.sprite.clipRect = { x: 0, y: 0, width: 6, height: 6 };
    const contained = a.frame();
    assert.equal(contained.commands.find(command => command.kind === 'rect')?.clips.length, 1);
    // Four distinct corners cost ten XY comparisons per normalization.
    // One explicit clip and the viewport each normalize four more times.
    const tupleLimit = 90;
    for (const maxTupleComparisons of [tupleLimit - 1, tupleLimit]) {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, maxTupleComparisons });
      try {
        await h.start();
        const draw = async frame => {
          const before = f.events.length;
          h.renderSharedFrame(frame);
          await h.whenIdle();
          return f.events
            .slice(before)
            .filter(row => row[0] === 'bufferSubData' && row[1] === f.gl.ARRAY_BUFFER)
            .map(row => row[3]);
        };
        const expected = await draw(unclipped);
        assert.equal(expected.length, 1);
        assert.equal(expected[0].length, 6 * 13);
        if (maxTupleComparisons === tupleLimit) {
          assert.deepEqual(await draw(contained), expected);
        } else {
          const before = f.events.length;
          assert.throws(() => h.renderSharedFrame(contained), code('GEOMETRY_RANGE'));
          assert.equal(f.events.length, before);
          assert.equal(h.getStatus().lastSerial, 1);
        }
      } finally {
        await h.close();
      }
    }
  }));

// Break caught: shapes inside clips used up the tuple comparisons of a frame at 13,000 triangles, a quarter of what the
// predicates beside them allow, and the game stopped.
test('GL G26 a frame of 24,000 triangles inside two clips is within the limits of a Host', async () =>
  author(async ({ sprite, frame }) => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    sprite.graphics.clear();
    // All of the discs are inside the clips and the picture.
    for (let i = 0; i < 4000; i++)
      sprite.graphics
        .beginFill(0x203040 + i)
        .drawCircle(2 + (i % 50) * 0.05, 2 + Math.floor(i / 50) * 0.03, 1.5)
        .endFill();
    sprite.clipRect = { x: 0, y: 0, width: 7, height: 7 };
    sprite.parent.clipRect = { x: 0, y: 0, width: 7.5, height: 7.5 };
    try {
      await h.start();
      const drawn = frame();
      assert.equal(
        drawn.geometries.reduce((sum, { triangleCount }) => sum + triangleCount, 0),
        24000
      );
      h.renderSharedFrame(drawn);
      await h.whenIdle();
      assert.equal(h.getStatus().lastSerial, 1);
    } finally {
      await h.close();
    }
  }));

test('GL private targets share the startup format check but qualify each new framebuffer before drawing', async () => {
  for (const blendSpace of ['linear', 'srgb']) {
    const f = glPorts({ workingEncoding: blendSpace === 'srgb' ? 9729 : constantsSRGB() });
    const h = createSharedWebGL2Host({ canvas: f.canvas, blendSpace });
    const engine = await egret.createEngineForProfile({ host: h }, egret.SHARED_FRAME_PROFILE_2D);
    const scope = engine.createScope();
    const node = scope.use(new egret.Sprite());
    node.graphics.beginFill(0x445566).drawRect(0, 0, 8, 8).endFill();
    const working = events =>
      events.filter(row => row[0] === 'getFramebufferAttachmentParameter' && row[2] === f.gl.COLOR_ATTACHMENT0).length;
    try {
      assert.equal(working(f.events), 6);
      const target = createRenderTexture2D(engine, scope);
      for (const revision of [1, 2]) {
        const from = f.events.length;
        await target.draw(node);
        const events = f.events.slice(from);
        const calls = events.map(row => row[0]);
        const storage = calls.indexOf('texStorage2D');
        const status = calls.indexOf('checkFramebufferStatus');
        const draw = calls.indexOf('drawArrays');
        assert.equal(target.revision, revision);
        assert.equal(working(events), 0);
        assert.ok(storage >= 0 && storage < status && status < draw);
        assert.equal(events[storage][3], blendSpace === 'srgb' ? f.gl.RGBA8 : f.gl.SRGB8_ALPHA8);
        assert.ok(calls.slice(status, draw).includes('getError'));
        if (revision === 1) {
          const buffer = calls.indexOf('bufferData');
          assert.ok(buffer >= 0 && buffer < storage);
          assert.equal(calls.slice(buffer, storage).includes('getError'), false);
          assert.equal(calls.slice(storage, status).filter(name => name === 'getError').length, 1);
        }
      }
      target.dispose();
      engine.stage.addChild(node);
      const layer = h.createSharedLayer2D();
      const from = f.events.length;
      await layer.update(engine.captureSharedFrame({ width: 8, height: 8 }));
      assert.equal(working(f.events.slice(from)), 6, 'ordinary layers still qualify their own format');
      layer.dispose();
      assert.equal(h.getSharedLayerStatus().residentBytes, 0);
    } finally {
      await engine.dispose();
    }
    assert.equal(f.live().length, 0);
  }
});

test('GL private target allocation and attachment failures never draw or publish the rejected revision', async () => {
  for (const [fault, reason] of [
    ['bufferData', 'OUT_OF_MEMORY'],
    ['texStorage2D', 'OUT_OF_MEMORY'],
    ['recycled buffer', 'OUT_OF_MEMORY'],
    ['checkFramebufferStatus', 'VALIDATION'],
    ['incomplete', 'FORMAT_UNSUPPORTED']
  ]) {
    const f = glPorts();
    const status = f.gl.checkFramebufferStatus;
    let incomplete = false;
    f.gl.checkFramebufferStatus = () => {
      const result = status();
      return incomplete ? 36054 : result; // FRAMEBUFFER_INCOMPLETE_ATTACHMENT
    };
    const h = createSharedWebGL2Host({ canvas: f.canvas });
    const engine = await egret.createEngineForProfile({ host: h }, egret.SHARED_FRAME_PROFILE_2D);
    const scope = engine.createScope();
    const node = scope.use(new egret.Sprite());
    node.graphics.beginFill(0x445566).drawRect(0, 0, 8, 8).endFill();
    const target = createRenderTexture2D(engine, scope);
    try {
      if (fault !== 'bufferData') await target.draw(node);
      const recycled = fault === 'recycled buffer';
      if (recycled) {
        await target.draw(node);
        // Two ready images supply a writable back buffer. More geometry forces a new buffer.
        for (let i = 0; i < 16; i++) node.graphics.beginFill(i).drawRect(0, 0, 4, 4).endFill();
      }
      const revision = target.revision;
      const from = f.events.length;
      incomplete = fault === 'incomplete';
      f.onCall = name => {
        if (name !== (recycled ? 'bufferData' : fault)) return;
        f.onCall = undefined;
        f.errors.push(reason === 'OUT_OF_MEMORY' ? f.gl.OUT_OF_MEMORY : f.gl.INVALID_OPERATION);
      };
      await assert.rejects(target.draw(node), code(reason));
      const calls = f.events.slice(from).map(row => row[0]);
      assert.equal(calls.includes('checkFramebufferStatus'), reason !== 'OUT_OF_MEMORY');
      assert.equal(calls.includes('drawArrays'), false, fault);
      assert.equal(target.revision, revision);
      assert.equal(getDisplayTextureStats(engine).pendingWrites, 0);
      if (reason === 'OUT_OF_MEMORY') {
        assert.equal(calls.includes('texStorage2D'), !recycled);
        assert.equal(target.state, revision ? 'ready' : 'empty');
        await assert.rejects(h.whenIdle(), code(reason));
        assert.equal(h.getStatus().state, 'active');
        await target.draw(node);
        assert.equal(target.revision, revision + 1);
      }
      target.dispose();
    } finally {
      f.onCall = undefined;
      await engine.dispose();
    }
    assert.equal(h.getSharedLayerStatus().residentBytes, 0);
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
    assert.equal(f.live().length, 0);
  }
});

test('a cached quad must fit the host command budget with its barriers and later siblings', async () => {
  for (const maxCommands of [1, 2, 3, 4]) {
    const f = glPorts();
    const host = createSharedWebGL2Host({ canvas: f.canvas, maxCommands });
    const engine = await egret.createEngineForProfile({ host }, egret.SHARED_FRAME_PROFILE_2D);
    try {
      const scope = engine.createScope();
      const panel = engine.stage.addChild(scope.use(new egret.Sprite()));
      panel.graphics.beginFill(0xff0000).drawRect(0, 0, 4, 4).endFill();
      const cache = cacheAsBitmap(engine, scope, panel, { stableFrames: 1 });
      const draw = () => engine.renderSharedFrame({ width: 8, height: 8 }).commands.map(c => c.kind);
      assert.deepEqual(draw(), ['rect']);
      await until(() => cache.state === 'ready');
      const sibling = engine.stage.addChild(scope.use(new egret.Sprite()));
      if (maxCommands > 1) sibling.graphics.beginFill(0x00ff00).drawRect(5, 0, 2, 2).endFill();
      const direct = maxCommands === 1 ? ['rect'] : ['rect', 'rect'];
      for (let n = 1; n <= 2; n++) {
        assert.deepEqual(draw(), maxCommands === 4 ? ['barrier', 'rect', 'barrier', 'rect'] : direct);
        assert.equal(cache.hits, maxCommands === 4 ? n : 0);
        assert.equal(cache.reason, maxCommands === 4 ? 'hit' : 'budget');
        assert.equal(cache.rebuilds, 1);
        await host.whenIdle();
      }
      if (maxCommands === 3) {
        sibling.visible = false;
        assert.deepEqual(draw(), ['barrier', 'rect', 'barrier']);
        assert.equal(cache.hits, 1);
        assert.equal(cache.rebuilds, 1);
        await host.whenIdle();
      }
      if (maxCommands === 1) {
        sibling.graphics.beginFill(0x00ff00).drawRect(5, 0, 2, 2).endFill();
        assert.throws(draw, e => e.cause?.code === 'WEBGL2_FRAME_BUDGET');
        assert.equal(cache.hits, 0);
      }
    } finally {
      await engine.dispose();
    }
    assert.equal(f.live().length, 0);
  }
});

test('GL cached draws keep the current clear, viewport, readback ticket and target lifetime', async () => {
  const f = glPorts();
  const h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
  const engine = await egret.createEngineForProfile({ host: h }, egret.SHARED_FRAME_PROFILE_2D);
  const scope = engine.createScope();
  const panel = engine.stage.addChild(scope.use(new egret.Sprite()));
  panel.graphics.beginFill(0x445566).drawRect(0, 0, 3, 3).endFill();
  panel.x = 4;
  const cache = cacheAsBitmap(engine, scope, panel, { stableFrames: 1 });
  const base = { width: 8, height: 8, clearColor: 0xff0000, clearAlpha: 1 };
  function draw(options = base) {
    const start = f.events.length;
    const hits = cache.hits;
    const frame = engine.renderSharedFrame(options);
    assert.equal(cache.hits, hits + 1);
    assert.equal(frame.targetProfile, 'egret.target2d/1');
    assert.deepEqual([f.canvas.width, f.canvas.height], [options.width, options.height]);
    const calls = f.events.slice(start);
    return {
      frame,
      clear: calls.find(row => row[0] === 'clearColor'),
      draws: calls.filter(row => row[0] === 'drawArrays').length
    };
  }
  async function warm() {
    for (let i = 0; i < 3; i++) {
      assert.equal(draw().draws, 2);
      await h.whenIdle();
    }
  }
  try {
    engine.renderSharedFrame(base);
    await until(() => cache.state === 'ready');
    await warm();
    const green = draw({ ...base, clearColor: 0x00ff00, clearAlpha: 0.5 });
    assert.deepEqual(green.clear, ['clearColor', 0, 0.5, 0, 0.5]);
    await h.whenIdle();
    // The same cached rectangle is now entirely outside the viewport. Only the resolve remains.
    assert.equal(draw({ ...base, width: 3, height: 6 }).draws, 1);
    await h.whenIdle();
    await warm();

    panel.x = 9;
    assert.equal(draw().draws, 1, 'a moved panel outside the same viewport is clipped');
    await h.whenIdle();
    panel.x = 4;
    await warm();

    f.autoSignal = false;
    const from = f.events.length;
    const ticket = h.requestReadback();
    const blue = draw({ ...base, clearColor: 0x0000ff });
    assert.equal(f.events.slice(from).filter(row => row[0] === 'readPixels').length, 1);
    const serial = h.getStatus().lastSerial;
    const red = draw();
    assert.deepEqual(blue.clear, ['clearColor', 0, 0, 1, 1]);
    assert.deepEqual(red.clear, ['clearColor', 1, 0, 0, 1]);
    assert.ok(green.frame.frameId < blue.frame.frameId && blue.frame.frameId < red.frame.frameId);
    assert.equal(f.events.slice(from).filter(row => row[0] === 'readPixels').length, 1);
    assert.equal(h.getStatus().pendingFrames, 2);
    assert.throws(() => h.renderSharedFrame(red.frame), code('BACKPRESSURE'));
    assert.equal(cache.rebuilds, 1);
    cache.dispose();
    assert.ok(h.getSharedLayerStatus().residentBytes > 0);
    assert.throws(() => h.renderSharedFrame(red.frame), code('FRAME_PROFILE_UNSUPPORTED'));
    f.signalAll();
    const result = await ticket;
    assert.deepEqual([result.frameId, result.serial, result.width, result.height], [blue.frame.frameId, serial, 8, 8]);
    await h.whenIdle();
    assert.equal(h.getSharedLayerStatus().residentBytes, 0);
    f.autoSignal = true;
    const direct = engine.renderSharedFrame(base);
    assert.equal(direct.targetProfile, undefined);
    assert.equal(direct.commands.find(command => command.kind === 'rect').fillColor, 0x445566);
    await h.whenIdle();
  } finally {
    f.signalAll();
    await engine.dispose();
  }
  assert.equal(f.live().length, 0);
});

test('GL attachment validation follows owned targets and resets after context restoration', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    const draw = async frame => {
      const before = f.events.length;
      h.renderSharedFrame(frame);
      await h.whenIdle();
      const events = f.events.slice(before);
      const color = events.find(row => row[0] === 'framebufferTexture2D' && row[4] !== null)?.[4];
      const queries = events.filter(row => row[0] === 'getFramebufferAttachmentParameter');
      return {
        color,
        working: queries.filter(row => row[2] === f.gl.COLOR_ATTACHMENT0).length,
        default: queries.filter(row => row[2] === f.gl.BACK).length,
        status: events.filter(row => row[0] === 'checkFramebufferStatus').length
      };
    };
    try {
      await h.start();
      const frame = a.frame(),
        resized = a.engine.captureSharedFrame({ width: 12, height: 8 });
      const first = await draw(frame);
      assert.ok(first.color);
      assert.deepEqual(first, { color: first.color, working: 6, default: 6, status: 1 });
      assert.deepEqual(await draw(frame), { color: first.color, working: 0, default: 6, status: 0 });
      const larger = await draw(resized);
      assert.notEqual(larger.color, first.color);
      assert.deepEqual(larger, { color: larger.color, working: 6, default: 6, status: 1 });
      assert.deepEqual(await draw(frame), { color: first.color, working: 0, default: 6, status: 0 });
      f.lose();
      const ready = h.whenReady();
      f.restore();
      await ready;
      const restored = await draw(frame);
      assert.notEqual(restored.color, first.color);
      assert.deepEqual(restored, { color: restored.color, working: 6, default: 6, status: 1 });
    } finally {
      await h.close();
    }
  }));

// The Host that drew a scene with a depth buffer is removed, so every working target here has none; the
// qualification by depth buffer that the native session still holds is not reached from this entry.
test('GL working validation is made once for a target, and a bind error of a warm frame fails it after its fence', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas, outputAlpha: 'opaque' });
    const frame = a.engine.captureSharedFrame({ width: 8, height: 8, outputAlpha: 'opaque', clearAlpha: 1 });
    const draw = async () => {
      const before = f.events.length;
      h.renderSharedFrame(frame);
      await h.whenIdle();
      const events = f.events.slice(before);
      return {
        color: events.find(row => row[0] === 'framebufferTexture2D' && row[4] !== null)?.[4],
        depth: events.find(row => row[0] === 'framebufferRenderbuffer')?.[4],
        status: events.filter(row => row[0] === 'checkFramebufferStatus').length
      };
    };
    try {
      await h.start();
      const plain = await draw();
      assert.ok(plain.color);
      assert.deepEqual(plain, { color: plain.color, depth: null, status: 1 });
      assert.deepEqual(await draw(), { ...plain, status: 0 });

      // An error raised by rebinding a cached attachment fails the frame when its fence is reached.
      f.onCall = (name, args) => {
        if (name === 'framebufferTexture2D' && args[3] === plain.color) f.errors.push(1285);
      };
      const before = f.events.length;
      h.renderSharedFrame(frame);
      assert.equal(
        f.events.slice(before).some(row => row[0] === 'getError'),
        false
      );
      await assert.rejects(h.whenIdle(), code('OUT_OF_MEMORY'));
      f.onCall = undefined;
      // What was idle was let go to make room, so the next frame makes a target and validates it.
      assert.equal((await draw()).status, 1);
    } finally {
      f.onCall = undefined;
      await h.close();
    }
  }));

test('GL effect groups add no error query to a warm frame, and a frame that makes targets there is no memory for stays off the canvas and is drawn when tried again', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas, enableEffects: true });
    const draw = async frame => {
      const before = f.events.length;
      h.renderSharedFrame(frame);
      await h.whenIdle();
      return f.events.slice(before);
    };
    const count = (events, name) => events.filter(row => row[0] === name).length;
    try {
      await h.start();
      const plain = a.frame();
      await draw(plain);
      const queries = count(await draw(plain), 'getError');
      assert.equal(queries, 1);
      // Blur, glow and color matrix groups beside each other, so that every kind of pass is in the frame.
      const effects = [
        { blurRadius: 1 },
        { glow: { color: 0xff8000 } },
        { colorMatrix: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0] }
      ];
      let passes = 0;
      for (const renderEffect of [...effects, ...effects]) {
        const node = a.scope.use(new egret.Sprite());
        a.engine.stage.addChild(node);
        node.graphics.beginFill(0x00ff00).drawRect(1, 1, 3, 3).endFill();
        node.renderEffect = renderEffect;
        const frame = a.frame();
        await draw(frame);
        const warm = await draw(frame);
        assert.equal(count(warm, 'getError'), queries, 'an effect group asks for no error of its own');
        assert.ok(count(warm, 'drawArrays') > passes, 'and has passes of its own');
        passes = count(warm, 'drawArrays');
      }

      // An error raised between two passes stays until the check before the canvas is drawn.
      // Its targets are new, so it asks before that; a frame that makes none asks after its fence.
      const frame = a.engine.captureSharedFrame({ width: 9, height: 9 });
      let binds = 0;
      f.onCall = (name, args) => {
        if (name === 'framebufferTexture2D' && args[3] && ++binds === 5) f.errors.push(1285);
      };
      const before = f.events.length;
      assert.throws(() => h.renderSharedFrame(frame), code('OUT_OF_MEMORY'));
      assert.ok(binds > 5, 'the error came in the middle of the passes');
      const events = f.events.slice(before),
        canvas = events.findLastIndex(row => row[0] === 'drawBuffers' && row[1][0] === f.gl.BACK);
      assert.ok(canvas > 0, 'the frame got as far as binding the canvas');
      assert.equal(count(events.slice(canvas), 'drawArrays'), 0, 'and drew nothing on it');
      f.onCall = undefined;
      await assert.rejects(h.whenIdle(), code('OUT_OF_MEMORY'));
      assert.equal(h.getStatus().state, 'active', 'one lack of memory ends nothing');
      assert.ok(count(await draw(frame), 'drawArrays') > 0);
    } finally {
      f.onCall = undefined;
      await h.close();
    }
  }));

test('a warm GL frame asks for errors once, after its fence, and for the loss of its context once a call', async () =>
  author(async a => {
    const f = glPorts(),
      isContextLost = f.gl.isContextLost;
    f.gl.isContextLost = () => (f.events.push(['isContextLost']), isContextLost());
    const h = createSharedWebGL2Host({ canvas: f.canvas }),
      frame = a.frame(),
      asked = events => events.filter(([name]) => name === 'getError').length;
    try {
      await h.start();
      for (let i = 0; i < 2; i++) {
        h.renderSharedFrame(frame);
        await h.whenIdle();
      }
      f.autoSignal = false;
      const from = f.events.length;
      h.renderSharedFrame(frame);
      const submitted = f.events.slice(from);
      assert.ok(submitted.some(([name]) => name === 'drawArrays'));
      assert.equal(asked(submitted), 0);
      const lost = submitted.filter(([name]) => name === 'isContextLost').length;
      // One before the first call of synchronous code, one after each call and a few of the Host's own.
      assert.ok(lost <= submitted.length - lost + 8, `${lost} for ${submitted.length - lost} calls`);
      await until(() => f.events.slice(from).filter(([name]) => name === 'clientWaitSync').length > 1);
      assert.equal(asked(f.events.slice(from)), 0, 'nothing is asked before the fence');
      f.signalAll();
      await h.whenIdle();
      assert.equal(asked(f.events.slice(from)), 1);

      // A context that went between two tasks is seen before the first call, and one that goes in a call right after it.
      f.autoSignal = true;
      let calls = 0;
      f.onCall = name => {
        if (name !== 'isContextLost' && ++calls === 5) f.lose(false);
      };
      assert.throws(() => h.renderSharedFrame(frame), code('CONTEXT_LOST'));
      assert.equal(calls, 5, 'nothing is called on a context that is gone');
    } finally {
      f.onCall = undefined;
      f.gl.isContextLost = isContextLost;
      await h.close();
    }
  }));

test('an error of a warm GL frame fails the frames that have not asked and is thrown again by the next submission', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas }),
      frame = a.frame();
    try {
      await h.start();
      h.renderSharedFrame(frame);
      await h.whenIdle();
      f.autoSignal = false;
      // The second makes buffers, for the first holds those there were, and so asks at once.
      for (let i = 0; i < 2; i++) h.renderSharedFrame(frame);
      f.autoSignal = true;
      f.signalAll();
      await h.whenIdle();
      f.autoSignal = false;
      const from = f.events.length;
      for (let i = 0; i < 2; i++) h.renderSharedFrame(frame);
      assert.equal(f.events.slice(from).filter(([name]) => name === 'getError').length, 0);
      f.errors.push(1282);
      f.signalAll();
      await assert.rejects(h.whenIdle(), error => code('VALIDATION')(error) && error.cause === 1282);
      assert.equal(h.getStatus().state, 'failed');
      assert.equal(h.getStatus().pendingFrames, 0);
      assert.equal(h.getStatus().firstFailure.code, 'WEBGL2_VALIDATION');
      assert.throws(() => h.renderSharedFrame(frame), code('VALIDATION'));
      assert.throws(() => h.renderSharedFrame(frame), code('FAILED'));
    } finally {
      await h.close();
    }
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
  }));

test('a warm GL frame that ran out of memory leaves the Host drawing', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas }),
      frame = a.frame();
    try {
      await h.start();
      h.renderSharedFrame(frame);
      await h.whenIdle();
      f.autoSignal = false;
      h.renderSharedFrame(frame);
      f.errors.push(1285, 1282);
      f.signalAll();
      await assert.rejects(h.whenIdle(), code('OUT_OF_MEMORY'));
      assert.equal(h.getStatus().state, 'active');
      f.autoSignal = true;
      h.renderSharedFrame(frame);
      await h.whenIdle();
    } finally {
      await h.close();
    }
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
  }));

for (const other of ['a deletion', 'the frame before it'])
  test(`an error of a warm GL frame is not taken for one of ${other}`, async () =>
    author(async a => {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true }),
        frame = a.engine.captureSharedFrame({ width: 9, height: 9 });
      try {
        await h.start();
        const layer = h.createSharedLayer2D();
        await layer.update(a.engine.captureSharedFrame({ width: 8, height: 8, clearAlpha: 0 }));
        f.autoSignal = false;
        // The first makes its objects and asks at once. The second makes a buffer, for the first holds the one there was.
        h.renderSharedFrame(frame);
        h.renderSharedFrame(frame);
        f.signalAll();
        await h.whenIdle();
        if (other === 'a deletion') {
          h.renderSharedFrame(frame);
          f.errors.push(1282);
          layer.dispose();
          assert.deepEqual(
            f.events.slice(-3).map(([name]) => name),
            ['getError', 'deleteTexture', 'getError'],
            'the error was taken before the deletion asked for its own'
          );
        } else {
          h.requestReadback().catch(() => {});
          h.renderSharedFrame(frame);
          const from = f.events.length;
          h.renderSharedFrame(frame);
          assert.ok(!f.events.slice(from).some(([name]) => name === 'getError'));
          f.errors.push(1282);
        }
        f.signalAll();
        await assert.rejects(h.whenIdle(), code('VALIDATION'));
      } finally {
        await h.close();
      }
      assert.equal(h.getStatus().cleanupOutcome, 'safe');
    }));

/** A Host that has drawn enough for every buffer and target of two frames at a time, and then a frame that has not asked. */
async function withUnasked(body) {
  await author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas }),
      picture = value => egret.createImageData2D({ width: 2, height: 2, pixels: new Uint8Array(16).fill(value) }),
      show = async (value, material) => {
        const id = `late-${value}-${a.engine.stage.numChildren}`,
          type = egret.createAssetType(id, egret.isTexture);
        a.engine.assets.register(type, {
          load: async () => egret.createTexture(picture(value)),
          dispose: value => value.dispose()
        });
        const lease = a.scope.use(
            await a.engine.assets.acquire(egret.createAssetRef(type, id), { signal: a.scope.signal })
          ),
          node = a.scope.use(new egret.Bitmap(lease));
        if (material) node.sharedMaterial = material;
        a.engine.stage.addChild(node);
        return node;
      };
    try {
      await h.start();
      const shown = await show(1);
      f.autoSignal = false;
      for (let i = 0; i < 2; i++) h.renderSharedFrame(a.frame());
      f.signalAll();
      await h.whenIdle();
      const from = f.events.length;
      h.renderSharedFrame(a.frame());
      assert.ok(!f.events.slice(from).some(([name]) => name === 'getError'), 'the frame has not asked');
      await body({ ...a, f, h, show, shown, picture });
    } finally {
      f.onCall = undefined;
      f.autoSignal = true;
      f.signalAll();
      await h.close().catch(() => {});
    }
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
  });
}

test('want of memory of a warm GL frame is not taken for that of the pictures the next frame makes', async () =>
  withUnasked(async ({ f, h, frame, show, shown }) => {
    f.errors.push(1285);
    await show(2);
    shown.dispose();
    const from = f.events.length;
    h.renderSharedFrame(frame());
    assert.equal(
      f.events.slice(from).filter(([name]) => name === 'texStorage2D').length,
      1,
      'the picture is made once'
    );
    f.signalAll();
    await assert.rejects(h.whenIdle(), code('OUT_OF_MEMORY'));
    assert.equal(h.getStatus().state, 'active');
  }));

test('an error of a warm GL frame is still its own when a picture is prepared before its fence', async () =>
  withUnasked(async ({ f, h, frame, picture }) => {
    f.errors.push(1282);
    assert.equal(await h.prepareSharedImages([picture(3)]), true);
    assert.equal(h.getStatus().state, 'active');
    f.signalAll();
    await assert.rejects(h.whenIdle(), code('VALIDATION'));
    assert.throws(() => h.renderSharedFrame(frame()), code('VALIDATION'));
  }));

test('an error of a GL frame before it makes a program leaves nothing unknown', async () =>
  withUnasked(async ({ f, h, frame, show, shown }) => {
    f.signalAll();
    await h.whenIdle();
    await show(
      1,
      egret.createSharedMaterial2D({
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
      })
    );
    shown.dispose();
    f.onCall = name => {
      if (name === 'clear') (f.onCall = undefined), f.errors.push(1282);
    };
    const from = f.events.length;
    assert.throws(() => h.renderSharedFrame(frame()), code('VALIDATION'));
    assert.ok(!f.events.slice(from).some(([name]) => name === 'createProgram'));
  }));

test('a GL context the application loses between two calls of one task is seen before the next', async () =>
  author(async a => {
    const f = glPorts();
    let gone = false;
    const { isContextLost } = f.gl;
    f.gl.isContextLost = () => gone || isContextLost();
    const h = createSharedWebGL2Host({ canvas: f.canvas });
    try {
      await h.start();
      for (let i = 0; i < 2; i++) {
        h.renderSharedFrame(a.frame());
        await h.whenIdle();
      }
      f.autoSignal = false;
      h.renderSharedFrame(a.frame());
      gone = true;
      const from = f.events.length;
      assert.throws(() => h.renderSharedFrame(a.frame()), code('CONTEXT_LOST'));
      assert.deepEqual(f.events.slice(from), [], 'nothing is called on a context that is gone');
    } finally {
      await h.close().catch(() => {});
    }
  }));

for (const [kind, options, submit] of [
  ['makes objects', {}, (h, a) => h.renderSharedFrame(a.engine.captureSharedFrame({ width: 11, height: 7 }))],
  // Drawn before the two of the other size, so that all it takes is there but the size of the canvas.
  ['gives the canvas another size', {}, (h, a) => h.renderSharedFrame(a.wide)],
  ['writes a layer', {}, (h, a) => h.createSharedLayer2D().update(a.frame())],
  [
    'is read back',
    { enableReadback: true },
    (h, a) => (h.requestReadback().catch(() => {}), h.renderSharedFrame(a.frame()))
  ]
])
  test(`a GL frame that ${kind} still asks while it is submitted and stays off the canvas with an error`, async () =>
    author(async a => {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, ...options });
      try {
        await h.start();
        a.wide = a.engine.captureSharedFrame({ width: 9, height: 8 });
        for (let i = 0; i < 4; i++) {
          h.renderSharedFrame(i < 2 ? a.wide : a.frame());
          await h.whenIdle();
        }
        const from = f.events.length;
        f.onCall = name => {
          if (name === 'drawArrays') (f.onCall = undefined), f.errors.push(1282);
        };
        await assert.rejects(async () => submit(h, a), code('VALIDATION'));
        const events = f.events.slice(from),
          canvas = events.findLastIndex(([name, value]) => name === 'drawBuffers' && value[0] === f.gl.BACK);
        assert.ok(canvas < 0 || !events.slice(canvas).some(([name]) => name === 'drawArrays'));
      } finally {
        f.onCall = undefined;
        await h.close();
      }
    }));

test('GL effect target switches qualify each distinct target once and refuse an incomplete new target', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas, enableEffects: true });
    const checkFramebufferStatus = f.gl.checkFramebufferStatus;
    let complete = true;
    f.gl.checkFramebufferStatus = () => {
      checkFramebufferStatus();
      return complete ? f.gl.FRAMEBUFFER_COMPLETE : 36054; // FRAMEBUFFER_INCOMPLETE_ATTACHMENT
    };
    const draw = async frame => {
      const before = f.events.length;
      h.renderSharedFrame(frame);
      await h.whenIdle();
      return f.events.slice(before);
    };
    try {
      a.sprite.renderEffect = { blurRadius: 1 };
      await h.start();
      const frame = a.frame();
      const first = await draw(frame);
      const targets = first.filter(row => row[0] === 'framebufferTexture2D' && row[4] !== null);
      assert.equal(new Set(targets.map(row => row[4])).size, 3);
      assert.equal(first.filter(row => row[0] === 'checkFramebufferStatus').length, 3);
      const warm = await draw(frame);
      assert.deepEqual(
        warm.filter(row => row[0] === 'framebufferTexture2D' && row[4] !== null),
        targets
      );
      assert.equal(warm.filter(row => row[0] === 'checkFramebufferStatus').length, 0);
      complete = false;
      const before = f.events.length;
      const resized = a.engine.captureSharedFrame({ width: 12, height: 8 });
      assert.throws(() => h.renderSharedFrame(resized), code('FORMAT_UNSUPPORTED'));
      assert.equal(f.events.slice(before).filter(row => row[0] === 'checkFramebufferStatus').length, 1);
      assert.equal(
        f.events.slice(before).some(row => row[0] === 'drawArrays'),
        false
      );
    } finally {
      await h.close();
    }
  }));

test('GL G04 PBO copy is issued before a later submission; delayed extraction belongs to the first frame', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
    await h.start();
    f.autoSignal = false;
    const frame = a.frame(),
      readback = h.requestReadback();
    const pixels = new Uint8Array(8 * 8 * 4);
    for (let y = 0; y < 8; y++) pixels.fill(y + 10, y * 32, (y + 1) * 32);
    f.nextPixels = pixels;
    h.renderSharedFrame(frame);
    const firstEnd = f.events.length;
    assert.equal(f.events.filter(row => row[0] === 'readPixels').length, 1);
    assert.equal(f.events.filter(row => row[0] === 'getBufferSubData').length, 0);
    f.nextPixels = new Uint8Array(8 * 8 * 4).fill(99);
    h.renderSharedFrame(frame);
    assert.ok(f.events.findIndex(row => row[0] === 'readPixels') < firstEnd);
    assert.equal(h.getStatus().pendingFrames, 2);
    assert.throws(() => h.renderSharedFrame(frame), code('BACKPRESSURE'));
    f.signalAll();
    const result = await readback;
    await h.whenIdle();
    assert.deepEqual(
      [
        result.serial,
        result.frameId,
        result.generation,
        result.width,
        result.height,
        result.sourceFormat,
        result.colorSpace
      ],
      [1, frame.frameId, 1, 8, 8, 'rgba8unorm', 'srgb']
    );
    assert.deepEqual([...result.bytes.subarray(0, 32)], Array(32).fill(17));
    assert.deepEqual([...result.bytes.subarray(7 * 32)], Array(32).fill(10));
    await h.close();
    assert.equal(f.live().length, 0);
  }));

test('GL direct draws keep the same batching while the previous GPU fence remains pending', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    const count = 14000;
    for (let i = 1; i < count; i++) a.sprite.graphics.beginFill(0xff0000).drawRect(0, 0, 4, 4).endFill();
    const frame = a.frame(),
      bytes = count * 6 * 52;
    const observe = () => {
      const start = f.events.length;
      h.renderSharedFrame(frame);
      const events = f.events.slice(start);
      return {
        uploads: events
          .filter(row => row[0] === 'bufferSubData' && row[1] === f.gl.ARRAY_BUFFER)
          .map(row => row[3].byteLength),
        draws: events.filter(row => row[0] === 'drawArrays').map(row => row.slice(1))
      };
    };
    await h.start();
    f.autoSignal = false;
    try {
      const first = observe(),
        second = observe();
      assert.equal(h.getStatus().pendingFrames, 2);
      assert.throws(() => h.renderSharedFrame(frame), code('BACKPRESSURE'));
      assert.equal(first.uploads.length, 1);
      assert.equal(first.uploads[0], bytes);
      assert.deepEqual(first.draws, [
        [f.gl.TRIANGLES, 0, count * 6],
        [f.gl.TRIANGLES, 0, 3]
      ]);
      assert.equal(second.uploads.length, 1, 'the earlier fence must not consume the CPU batch budget');
      assert.deepEqual(second, first);
    } finally {
      f.signalAll();
      await h.whenIdle();
      await h.close();
    }
    assert.equal(f.live().length, 0);
  }));

test('GL G05 loss keeps old outcomes rejected and recovery publishes one fresh readiness generation', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
    await h.start();
    f.autoSignal = false;
    const frame = a.frame(),
      ticket = h.requestReadback();
    h.renderSharedFrame(frame);
    const oldIdle = h.whenIdle();
    const rejectedTicket = assert.rejects(ticket, code('CONTEXT_LOST')),
      rejectedIdle = assert.rejects(oldIdle, code('CONTEXT_LOST'));
    f.lose();
    const ready = h.whenReady();
    assert.equal(h.whenReady(), ready);
    assert.equal(h.getStatus().state, 'lost');
    assert.equal(h.getStatus().firstFailure.code, 'WEBGL2_CONTEXT_LOST');
    assert.throws(() => h.renderSharedFrame(frame), code('CONTEXT_LOST'));
    f.autoSignal = true;
    f.restore();
    await ready;
    await rejectedTicket;
    await rejectedIdle;
    assert.equal(h.getStatus().generation, 2);
    assert.equal(h.getStatus().generationFailure, null);
    assert.equal(h.getStatus().firstFailure.code, 'WEBGL2_CONTEXT_LOST');
    h.renderSharedFrame(frame);
    await h.whenIdle();
    assert.equal(h.getStatus().lastSerial, 2);
    await h.close();
    assert.equal(f.live().length, 0);
    assert.equal(f.listenerCount(), 0);
  }));

test('GL G06 close cancels recovery and a stale restored event cannot resurrect the Host', async () => {
  const f = glPorts(),
    h = createSharedWebGL2Host({ canvas: f.canvas });
  await h.start();
  f.lose();
  const ready = h.whenReady(),
    rejected = assert.rejects(ready, code('CLOSED'));
  await h.close();
  await rejected;
  const before = f.events.length;
  f.restore();
  assert.equal(h.getStatus().state, 'closed');
  assert.equal(h.getStatus().cleanupOutcome, 'safe');
  assert.equal(f.events.length, before);
  assert.equal(f.listenerCount(), 0);
});

test('GL G07 recovery timeout is finite and cannot be renewed by duplicate loss events', async () => {
  const f = glPorts(),
    h = createSharedWebGL2Host({ canvas: f.canvas, restoreTimeoutMs: 15 });
  await h.start();
  f.lose();
  const ready = h.whenReady(),
    rejection = assert.rejects(ready, code('RESTORE_TIMEOUT'));
  f.lose();
  assert.equal(h.whenReady(), ready);
  await rejection;
  assert.equal(h.getStatus().state, 'failed');
  await h.close();
  assert.equal(h.getStatus().cleanupOutcome, 'safe');
});

test('GL G08 unknown native deletion remains charged through a later context loss', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas });
    await h.start();
    h.renderSharedFrame(a.frame());
    await h.whenIdle();
    const cause = Object.freeze({ deleteFailure: true });
    f.fail = { name: 'deleteBuffer', cause };
    const closing = h.close();
    await assert.rejects(closing, code('CLOSE_UNSAFE'));
    const before = h.getSharedStatus().retention;
    assert.ok(before.unknownBytes > 0 || before.unknownNativeBytes > 0);
    // No manual refund is permitted after the first cleanup attempt became unknown.
    f.lose(false); // Listener removal does not authorize a second native cleanup.
    assert.deepEqual(h.getSharedStatus().retention, before);
    assert.equal(h.getStatus().cleanupOutcome, 'unsafe');
  }));

test(
  'GL G09 actual loss during close invalidates known owners without starting recovery',
  { timeout: 1000 },
  async () =>
    author(async a => {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
      await h.start();
      f.autoSignal = false;
      const ticket = h.requestReadback();
      h.renderSharedFrame(a.frame());
      const idle = h.whenIdle();
      const rejectedTicket = assert.rejects(ticket, code('CONTEXT_LOST'));
      const rejectedIdle = assert.rejects(idle, code('CONTEXT_LOST'));
      const generation = h.getStatus().generation,
        closing = h.close();
      closing.catch(() => undefined);
      assert.equal(h.getStatus().state, 'closing');
      f.lose();
      await until(() => h.getStatus().state === 'closed', 'actual loss during close must retire all accepted records');
      await closing;
      await rejectedTicket;
      await rejectedIdle;
      assert.equal(h.getStatus().cleanupOutcome, 'safe');
      assert.equal(h.getStatus().pendingFrames, 0);
      assert.equal(h.getSharedStatus().retention.unknownNativeObjects, 0);
      assert.equal(h.getSharedStatus().retention.unknownBytes, 0);
      assert.equal(h.getStatus().generation, generation);
      assert.equal(f.listenerCount(), 0);
      const before = f.events.length;
      f.restore();
      assert.equal(f.events.length, before, 'a restored event cannot start a generation after close');
      assert.equal(h.getStatus().state, 'closed');
    })
);

test(
  'GL G10 event-delayed actual loss inside retirement deletion still settles every barrier',
  { timeout: 1000 },
  async () =>
    author(async a => {
      const f = glPorts();
      // A browser may report native loss before delivering webglcontextlost. This
      // public port controls that order without reaching any Host/private helper.
      const nativeLost = f.gl.isContextLost.bind(f.gl);
      let lossReported = false,
        injected = false;
      f.gl.isContextLost = () => lossReported || nativeLost();
      const h = createSharedWebGL2Host({ canvas: f.canvas });
      await h.start();
      f.autoSignal = false;
      h.renderSharedFrame(a.frame());
      const idleOutcome = h.whenIdle().then(
        () => ({ resolved: true }),
        error => ({ error })
      );
      const closing = h.close();
      closing.catch(() => undefined);
      f.onCall = name => {
        if (name === 'deleteBuffer' && !injected) {
          injected = true;
          lossReported = true;
          // No loss event yet. cleanup's own native loss query is the first proof.
        }
      };
      f.signalAll();
      await until(() => h.getStatus().state === 'closed', 'retirement must settle after cleanup observes context loss');
      assert.equal(injected, true, 'exercise deletion within record retirement, before final close cleanup');
      await closing;
      const idle = await idleOutcome;
      // The completion fence may already have settled the frame before loss is
      // observed. Either documented completion or CONTEXT_LOST is allowed, but a
      // private ledger exception or a permanently pending promise is not.
      if (!idle.resolved) assert.ok(code('CONTEXT_LOST')(idle.error));
      assert.equal(h.getStatus().pendingFrames, 0);
      assert.equal(h.getStatus().cleanupOutcome, 'safe');
      assert.equal(h.getSharedStatus().retention.unknownNativeObjects, 0);
      assert.equal(h.getSharedStatus().retention.unknownBytes, 0);
      assert.equal(f.listenerCount(), 0);
      assert.equal(h.close(), closing);
    })
);

test(
  'GL G11 the Host detaches retained container references before completion and releases the current program at close',
  { timeout: 2000 },
  async () =>
    author(async a => {
      {
        const f = glPorts(),
          gl = f.gl,
          violations = [],
          vaos = new Map(),
          fbos = new Map();
        let vao = null,
          array = null,
          drawFBO = null,
          readFBO = null,
          currentProgram = null;
        let populatedAttributes = 0,
          fences = 0;
        const vertexState = key => {
          if (!vaos.has(key)) vaos.set(key, { attributes: new Map(), element: null });
          return vaos.get(key);
        };
        const targetFBO = target => (target === gl.READ_FRAMEBUFFER ? readFBO : drawFBO);
        const attachments = key => {
          if (!fbos.has(key)) fbos.set(key, new Map());
          return fbos.get(key);
        };
        f.onCall = (name, args) => {
          if (name === 'bindVertexArray') vao = args[0];
          if (name === 'bindBuffer') {
            if (args[0] === gl.ARRAY_BUFFER) array = args[1];
            if (args[0] === gl.ELEMENT_ARRAY_BUFFER) vertexState(vao).element = args[1];
          }
          if (name === 'vertexAttribPointer') {
            vertexState(vao).attributes.set(args[0], array);
            if (array) populatedAttributes++;
            else if (args[5] !== 0) violations.push('null array binding with nonzero attribute offset');
          }
          if (name === 'bindFramebuffer') {
            if (args[0] !== gl.READ_FRAMEBUFFER) drawFBO = args[1];
            if (args[0] !== gl.DRAW_FRAMEBUFFER) readFBO = args[1];
          }
          if (name === 'framebufferTexture2D' || name === 'framebufferRenderbuffer') {
            attachments(targetFBO(args[0])).set(args[1], args[3]);
          }
          if (name === 'useProgram') currentProgram = args[0];
          if (name === 'fenceSync') {
            fences++;
            for (const [key, state] of vaos) {
              if ([...state.attributes.values()].some(Boolean) || state.element)
                violations.push('buffer retained at fence by VAO ' + (key?.id ?? 'default'));
            }
            for (const [key, state] of fbos)
              if ([...state.values()].some(Boolean))
                violations.push('attachment retained at fence by FBO ' + (key?.id ?? 'default'));
          }
          // Deleting from an unbound container does not detach that container's
          // reference. A disabled attribute still owns its recorded buffer binding.
          if (name === 'deleteBuffer')
            for (const [key, state] of vaos) {
              if (key !== vao && ([...state.attributes.values()].includes(args[0]) || state.element === args[0]))
                violations.push('buffer deleted while retained by another VAO');
              if (key === vao) {
                for (const [index, value] of state.attributes) if (value === args[0]) state.attributes.set(index, null);
                if (state.element === args[0]) state.element = null;
              }
            }
          if (name === 'deleteTexture' || name === 'deleteRenderbuffer')
            for (const [key, state] of fbos) {
              if (key !== drawFBO && key !== readFBO && [...state.values()].includes(args[0]))
                violations.push('attachment deleted while retained by another FBO');
              if (key === drawFBO || key === readFBO)
                for (const [attachment, value] of state) if (value === args[0]) state.set(attachment, null);
            }
          if (name === 'deleteProgram' && currentProgram === args[0])
            violations.push('current program deleted before useProgram(null)');
          if (name === 'deleteVertexArray') vaos.delete(args[0]);
          if (name === 'deleteFramebuffer') fbos.delete(args[0]);
        };
        const h = createSharedWebGL2Host({ canvas: f.canvas }),
          submit = () => h.renderSharedFrame(a.frame());
        try {
          await h.start();
          f.autoSignal = false;
          submit();
          h.stop();
          const idle = h.whenIdle();
          f.signalAll();
          await idle;
          await h.close();
          assert.equal(fences, 1);
          assert.ok(populatedAttributes > 0);
          assert.deepEqual(violations, []);
          assert.equal(f.live().length, 0);
        } finally {
          f.signalAll();
          await h.close();
          f.onCall = undefined;
        }
      }
    })
);

test(
  'GL G12 whenIdle waits for its complete record snapshot before reporting the first failure',
  { timeout: 1000 },
  async () =>
    author(async a => {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
      try {
        await h.start();
        f.autoSignal = false;
        const ticket = h.requestReadback(),
          ticketOutcome = ticket.then(
            value => ({ value }),
            error => ({ error })
          );
        h.renderSharedFrame(a.frame());
        h.renderSharedFrame(a.frame());
        const syncs = f.owners.filter(value => value.kind === 'Sync');
        assert.equal(syncs.length, 2);
        let idleSettled = false;
        const idleOutcome = h.whenIdle().then(
          () => {
            idleSettled = true;
            return {};
          },
          error => {
            idleSettled = true;
            return { error };
          }
        );
        const cause = Object.freeze({ readbackFault: 'first snapshot record' });
        f.fail = { name: 'getBufferSubData', cause };
        syncs[0].signaled = true;
        await until(() => h.getStatus().pendingFrames === 1, 'first record retired, second fence still pending');
        assert.equal(idleSettled, false, 'a failed first record must not end the snapshot wait');
        assert.ok(code('READBACK_FAILED')((await ticketOutcome).error));
        syncs[1].signaled = true;
        const idle = await idleOutcome;
        assert.ok(code('READBACK_FAILED')(idle.error));
        assert.equal(idle.error.cause, cause);
        assert.equal(h.getStatus().pendingFrames, 0);
      } finally {
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

// Exact, case-scoped whole-descriptor substitution authorized by the paired
// AGENTS clock UNIT allowance. Restore before ordinary Host/Engine cleanup.
function glDeadlineClock(initial) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  assert.ok(descriptor?.configurable, 'test runtime permits exact descriptor restoration');
  let now = initial;
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    enumerable: descriptor.enumerable,
    writable: true,
    value: Object.freeze({ now: () => now })
  });
  return {
    advance(value) {
      assert.ok(value >= now, 'controlled clock remains monotonic');
      now = value;
    },
    restore() {
      Object.defineProperty(globalThis, 'performance', descriptor);
    }
  };
}

/**
 * Lets the page of a Host run for so many seconds of a controlled clock: a second at a time, each seen by the Host as a
 * running page sees it, in a poll of the fence it waits for.
 */
async function runPage(f, clock, from, seconds) {
  const polls = () => f.events.filter(row => row[0] === 'clientWaitSync').length;
  for (let second = 1; second <= seconds; second++) {
    const before = polls();
    clock.advance(from + 1000 * second);
    await until(() => polls() > before, 'the Host looks at its fence again');
  }
  return from + 1000 * seconds;
}

test('GL G13 UNIT a distinct loss during restore rejects the old readiness and starts one new bounded attempt', {
  timeout: 2000
}, async () => {
  const f = glPorts(),
    h = createSharedWebGL2Host({ canvas: f.canvas, restoreTimeoutMs: 1000 });
  const clock = glDeadlineClock(100);
  try {
    await h.start();
    f.lose();
    const oldReady = h.whenReady(),
      oldOutcome = oldReady.then(
        () => ({}),
        error => ({ error })
      );
    clock.advance(150);
    let injected = false;
    f.onCall = name => {
      if (!injected && name === 'getContextAttributes' && h.getStatus().state === 'restoring') {
        injected = true;
        f.onCall = undefined;
        f.lose();
      }
    };
    f.restore();
    await until(
      () => injected && h.getStatus().state === 'lost',
      'new generation loss must open a fresh recovery cycle'
    );
    assert.ok(code('CONTEXT_LOST')((await oldOutcome).error));
    assert.equal(h.getStatus().generation, 2);
    const ready = h.whenReady(),
      outcome = ready.then(
        () => ({}),
        error => ({ error })
      );
    assert.notEqual(ready, oldReady);
    assert.equal(h.whenReady(), ready);
    clock.advance(1140);
    f.lose();
    assert.equal(h.whenReady(), ready, 'duplicate loss keeps the existing promise and original deadline');
    assert.equal(h.getStatus().generation, 2);
    clock.advance(1151);
    f.restore();
    const result = await outcome;
    assert.ok(code('RESTORE_TIMEOUT')(result.error), 'duplicate loss cannot renew the second cycle deadline');
    assert.equal(h.getStatus().state, 'failed');
  } finally {
    clock.restore();
    f.onCall = undefined;
    await h.close();
  }
});

test(
  'GL G14 UNIT an already-signaled fence cannot publish success after the unchanged sync deadline',
  { timeout: 5000 },
  async () =>
    author(async a => {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
      const clock = glDeadlineClock(1000);
      try {
        await h.start();
        const ticket = h.requestReadback(),
          ticketOutcome = ticket.then(
            value => ({ value }),
            error => ({ error })
          );
        f.autoSignal = false;
        h.renderSharedFrame(a.frame());
        const idleOutcome = h.whenIdle().then(
          () => ({}),
          error => ({ error })
        );
        const now = await runPage(f, clock, 1000, 29);
        assert.equal(h.getStatus().state, 'active', 'a second is left');
        f.signalAll();
        clock.advance(now + 1000);
        assert.ok(code('SYNC_TIMEOUT')((await ticketOutcome).error));
        assert.ok(code('SYNC_TIMEOUT')((await idleOutcome).error));
        assert.equal(f.events.filter(row => row[0] === 'getBufferSubData').length, 0);
        assert.equal(h.getStatus().pendingFrames, 0);
      } finally {
        clock.restore();
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

test(
  'GL G15 UNIT crossing the sync deadline during extraction rejects before readback publication',
  { timeout: 5000 },
  async () =>
    author(async a => {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
      const clock = glDeadlineClock(1000);
      try {
        await h.start();
        const ticket = h.requestReadback(),
          ticketOutcome = ticket.then(
            value => ({ value }),
            error => ({ error })
          );
        f.autoSignal = false;
        h.renderSharedFrame(a.frame());
        const idleOutcome = h.whenIdle().then(
          () => ({}),
          error => ({ error })
        );
        const now = await runPage(f, clock, 1000, 29);
        let extracted = false;
        f.onCall = name => {
          if (name === 'getBufferSubData') {
            extracted = true;
            clock.advance(now + 1000);
          }
        };
        f.signalAll();
        assert.ok(code('SYNC_TIMEOUT')((await ticketOutcome).error));
        assert.ok(code('SYNC_TIMEOUT')((await idleOutcome).error));
        assert.equal(extracted, true, 'exercise the later publication checkpoint');
        assert.equal(f.events.filter(row => row[0] === 'getBufferSubData').length, 1);
        assert.equal(h.getStatus().pendingFrames, 0);
      } finally {
        clock.restore();
        f.onCall = undefined;
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

// Break caught: a game whose page was stopped for half a minute, as by a phone call or a computer put to sleep, with a
// frame at the GPU ended with WEBGL2_SYNC_TIMEOUT when its player came back.
for (const finished of [true, false])
  test(
    'GL G15A UNIT a page stopped for an hour goes on, its frame ' +
      (finished ? 'finished meanwhile' : 'finished after it is back'),
    { timeout: 5000 },
    async () =>
      author(async a => {
        const f = glPorts(),
          h = createSharedWebGL2Host({ canvas: f.canvas });
        const clock = glDeadlineClock(1000);
        try {
          await h.start();
          f.autoSignal = finished;
          h.renderSharedFrame(a.frame());
          clock.advance(3601000);
          if (!finished) {
            await runPage(f, clock, 3601000, 25);
            assert.equal(h.getStatus().pendingFrames, 1);
            f.signalAll();
          }
          await h.whenIdle();
          assert.equal(h.getStatus().state, 'active');
          assert.equal(h.getStatus().firstFailure, null);
          f.autoSignal = true;
          h.renderSharedFrame(a.frame());
          await h.whenIdle();
          assert.equal(h.getStatus().lastSerial, 2);
        } finally {
          clock.restore();
          f.signalAll();
          await h.close();
        }
      })
  );

test(
  'GL G15B UNIT the time a page is out of view does not count toward the sync deadline',
  { timeout: 5000 },
  async () =>
    author(async a => {
      const f = glPorts();
      f.canvas.ownerDocument = { visibilityState: 'visible' };
      const h = createSharedWebGL2Host({ canvas: f.canvas });
      const clock = glDeadlineClock(1000);
      try {
        await h.start();
        f.autoSignal = false;
        h.renderSharedFrame(a.frame());
        const idleOutcome = h.whenIdle().then(
          () => ({}),
          error => ({ error })
        );
        let now = await runPage(f, clock, 1000, 20);
        f.canvas.ownerDocument.visibilityState = 'hidden';
        now = await runPage(f, clock, now, 40);
        assert.equal(h.getStatus().state, 'active', 'forty seconds out of view are not waited');
        f.canvas.ownerDocument.visibilityState = 'visible';
        now = await runPage(f, clock, now, 9);
        assert.equal(h.getStatus().state, 'active', 'twenty-nine seconds in view');
        clock.advance(now + 1000);
        assert.ok(code('SYNC_TIMEOUT')((await idleOutcome).error), 'and the thirtieth is the last');
        assert.equal(h.getStatus().state, 'failed');
      } finally {
        clock.restore();
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

// Break caught: a browser gives a lost context back when its page is seen again. A game whose context was lost while
// its player was in another app for longer than the restoration deadline could not go on.
test(
  'GL G15C UNIT a context lost out of view is waited for until the page is seen again',
  { timeout: 5000 },
  async () =>
    author(async a => {
      const f = glPorts();
      f.canvas.ownerDocument = { visibilityState: 'hidden' };
      const h = createSharedWebGL2Host({ canvas: f.canvas, restoreTimeoutMs: 40 });
      const clock = glDeadlineClock(1000);
      try {
        await h.start();
        h.renderSharedFrame(a.frame());
        await h.whenIdle();
        f.lose();
        const ready = h.whenReady();
        clock.advance(3601000);
        // The Host looks at its wait in the meantime, and finds that an hour has gone by.
        await new Promise(resolve => setTimeout(resolve, 200));
        assert.equal(h.getStatus().state, 'lost', 'an hour out of view is not waited');
        // From here the clock stands still, however long this machine takes for the restore.
        f.canvas.ownerDocument.visibilityState = 'visible';
        f.restore();
        await ready;
        assert.equal(h.getStatus().state, 'active');
        h.renderSharedFrame(a.frame());
        await h.whenIdle();
        f.lose();
        const refused = h.whenReady();
        clock.advance(3601040);
        await assert.rejects(refused, code('RESTORE_TIMEOUT'), 'in view the deadline holds');
        assert.equal(h.getStatus().state, 'failed');
      } finally {
        clock.restore();
        f.signalAll();
        await h.close();
      }
    })
);

test(
  'GL G16 retirement cleanup preserves its exact cause, fails closed and keeps the unknown owner charged',
  { timeout: 1000 },
  async () =>
    author(async a => {
      const f = glPorts(),
        diagnostics = [],
        h = createSharedWebGL2Host({ canvas: f.canvas, onDiagnostic: event => diagnostics.push(event) });
      const cause = Object.freeze({ cleanupFault: 'deleteSync' });
      try {
        await h.start();
        f.autoSignal = false;
        h.renderSharedFrame(a.frame());
        const idleOutcome = h.whenIdle().then(
          () => ({}),
          error => ({ error })
        );
        f.fail = { name: 'deleteSync', cause };
        f.signalAll();
        const outcome = await idleOutcome;
        assert.ok(code('CLOSE_UNSAFE')(outcome.error));
        assert.equal(outcome.error.cause, cause);
        await until(() => diagnostics.length > 0, 'original cleanup failure diagnostic');
        assert.equal(h.getStatus().state, 'failed');
        assert.equal(h.getStatus().firstFailure.cause, cause);
        assert.equal(h.getStatus().firstFailure.phase, 'cleanup');
        assert.ok(diagnostics.some(event => event.cause === cause && event.phase === 'cleanup'));
        const serial = h.getStatus().lastSerial;
        assert.throws(() => h.renderSharedFrame(a.frame()), code('FAILED'));
        assert.equal(h.getStatus().lastSerial, serial);
        assert.equal(h.getSharedStatus().retention.unknownNativeObjects, 1);
        await assert.rejects(h.close(), error => code('CLOSE_UNSAFE')(error) && error.cause === cause);
        assert.equal(h.getStatus().cleanupOutcome, 'unsafe');
      } finally {
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

test('GL completion and Sync deletion preserve separate numeric error attribution', { timeout: 1000 }, async () =>
  author(async a => {
    for (const [boundary, expectedCode, phase] of [
      ['clientWaitSync', 'VALIDATION', 'readback'],
      ['deleteSync', 'CLOSE_UNSAFE', 'cleanup']
    ]) {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
      const cause = f.gl.INVALID_OPERATION;
      try {
        await h.start();
        f.autoSignal = false;
        const ticket = h.requestReadback();
        const readback = assert.rejects(ticket, code(expectedCode));
        h.renderSharedFrame(a.frame());
        const idle = assert.rejects(h.whenIdle(), code(expectedCode));
        let injected = false;
        f.onCall = name => {
          if (injected || name !== boundary) return;
          injected = true;
          f.errors.push(cause);
        };
        f.signalAll();
        await Promise.all([idle, readback]);
        assert.equal(injected, true);
        const { firstFailure, state } = h.getStatus();
        assert.equal(state, 'failed');
        assert.equal(firstFailure.code, 'WEBGL2_' + expectedCode);
        assert.equal(firstFailure.phase, phase);
        assert.equal(firstFailure.serial, 1);
        assert.equal(boundary === 'deleteSync' ? firstFailure.cause : firstFailure.cause.cause, cause);
        const calls = f.events.map(row => row[0]),
          { retention } = h.getSharedStatus();
        if (boundary === 'clientWaitSync') {
          assert.equal(calls.includes('getBufferSubData'), false);
          assert.equal(calls.includes('deleteSync'), false);
          assert.equal(retention.unknownNativeObjects, 2, 'completion failure retains the Sync and PBO');
          assert.ok(retention.unknownEntries > 0, 'completion failure retains draw resources');
        } else {
          assert.ok(calls.indexOf('getBufferSubData') < calls.indexOf('deleteSync'));
          assert.equal(calls.filter(name => name === 'deleteSync').length, 1);
          assert.equal(retention.unknownNativeObjects, 1, 'failed deletion retains only the original Sync');
          assert.equal(retention.unknownEntries, 0);
        }
        await assert.rejects(h.close(), code('CLOSE_UNSAFE'));
      } finally {
        f.onCall = undefined;
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    }
  })
);

test(
  'GL G17 a throwing native create keeps its unpublished allocation charged and preserves the original cause',
  { timeout: 1000 },
  async () =>
    author(async a => {
      const f = glPorts(),
        diagnostics = [],
        h = createSharedWebGL2Host({ canvas: f.canvas, onDiagnostic: event => diagnostics.push(event) });
      const cause = Object.freeze({ createFault: 'createBuffer before handle publication' });
      try {
        await h.start();
        const buffers = f.owners.filter(owner => owner.kind === 'Buffer').length;
        f.fail = { name: 'createBuffer', cause };
        assert.throws(
          () => h.renderSharedFrame(a.frame()),
          error => code('RENDER_FAILED')(error) && error.cause === cause
        );
        assert.equal(
          f.owners.filter(owner => owner.kind === 'Buffer').length,
          buffers,
          'the failing port did not publish a buffer identity'
        );
        assert.equal(h.getStatus().lastSerial, 1, 'failure belongs to the accepted submission');
        await until(
          () => h.getStatus().pendingFrames === 0,
          'partial submission still retires behind its completion proof'
        );
        await until(() => diagnostics.some(event => event.cause === cause), 'original create failure diagnostic');
        assert.equal(h.getStatus().firstFailure.cause, cause);
        const retained = h.getSharedStatus().retention;
        assert.ok(retained.unknownNativeBytes > 0, 'no returned handle is not proof of no allocation');
        assert.equal(retained.unknownNativeObjects, 1);
        await assert.rejects(h.close(), error => code('CLOSE_UNSAFE')(error) && error.cause === cause);
        assert.equal(h.getStatus().cleanupOutcome, 'unsafe');
        assert.equal(h.getSharedStatus().retention.unknownNativeBytes, retained.unknownNativeBytes);
        assert.equal(h.getSharedStatus().retention.unknownNativeObjects, 1);
      } finally {
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

test(
  'GL G18 a close detachment throw preserves its cause while completing independent owner and listener cleanup',
  { timeout: 1000 },
  async () =>
    author(async a => {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas });
      const cause = Object.freeze({ closeFault: 'bindVertexArray detachment' });
      try {
        await h.start();
        h.renderSharedFrame(a.frame());
        await h.whenIdle();
        f.fail = { name: 'bindVertexArray', cause };
        const closing = h.close();
        await assert.rejects(closing, error => code('CLOSE_UNSAFE')(error) && error.cause === cause);
        assert.equal(h.close(), closing, 'the original terminal outcome remains stable');
        assert.equal(h.getStatus().state, 'closed');
        assert.equal(h.getStatus().cleanupOutcome, 'unsafe');
        assert.equal(f.live().length, 0, 'a detach failure cannot skip independent known-owner deletion');
        assert.equal(f.listenerCount(), 0, 'listeners are removed even after a previous close step failed');
        const retained = h.getSharedStatus().retention;
        assert.equal(retained.unknownNativeObjects, 0);
        assert.equal(retained.unknownBytes, 0);
        const before = f.events.length;
        f.restore();
        assert.equal(f.events.length, before);
      } finally {
        f.fail = undefined;
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

test('GL G19 a failed partial restore cannot bind stale fixed handles during new-generation cleanup', {
  timeout: 1000
}, async () => {
  const f = glPorts(),
    h = createSharedWebGL2Host({ canvas: f.canvas });
  const cause = Object.freeze({ restoreFault: 'compileShader before new VAO publication' }),
    stale = [];
  f.onCall = (name, args) => {
    const value =
      name === 'bindFramebuffer' ? args[1] : name === 'bindVertexArray' || name === 'useProgram' ? args[0] : undefined;
    if (value && value.generation !== h.getStatus().generation) {
      stale.push([name, value.kind, value.generation]);
      // The owned port models the native invalid-object refusal. It does not
      // fabricate a successful bind of an object invalidated by actual loss.
      f.errors.push(f.gl.INVALID_OPERATION);
    }
  };
  try {
    await h.start();
    f.lose();
    const ready = h.whenReady();
    const rejection = assert.rejects(ready, error => code('RESTORE_FAILED')(error) && error.cause === cause);
    f.fail = { name: 'compileShader', cause };
    f.restore();
    await rejection;
    assert.equal(h.getStatus().generation, 2);
    assert.equal(h.getStatus().state, 'failed');
    await h.close();
    assert.deepEqual(stale, [], 'fixed native fields belong only to the attempted generation');
    assert.equal(f.live().length, 0);
    assert.equal(f.listenerCount(), 0);
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
  } finally {
    f.onCall = undefined;
    f.fail = undefined;
    await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
  }
});

test(
  'GL G20 actual loss inside flush preserves confirmed invalidation through the completion-proof catch',
  { timeout: 1000 },
  async () =>
    author(async a => {
      const f = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, enableReadback: true });
      try {
        await h.start();
        const frame = a.frame();
        const ticket = h.requestReadback(),
          ticketOutcome = ticket.then(
            value => ({ value }),
            error => ({ error })
          );
        let injected = false,
          idleOutcome;
        f.onCall = name => {
          if (!injected && name === 'flush') {
            injected = true;
            f.onCall = undefined;
            idleOutcome = h.whenIdle().then(
              () => ({}),
              error => ({ error })
            );
            f.lose();
          }
        };
        assert.throws(() => h.renderSharedFrame(frame), code('CONTEXT_LOST'));
        assert.equal(injected, true);
        assert.ok(code('CONTEXT_LOST')((await ticketOutcome).error));
        assert.ok(code('CONTEXT_LOST')((await idleOutcome).error));
        assert.equal(h.getStatus().state, 'lost');
        assert.equal(h.getStatus().pendingFrames, 0);
        const retained = h.getSharedStatus().retention;
        assert.equal(retained.unknownBytes, 0);
        assert.equal(retained.unknownEntries, 0);
        assert.equal(retained.unknownNativeBytes, 0);
        assert.equal(retained.unknownNativeObjects, 0);
        const ready = h.whenReady();
        f.restore();
        await ready;
        assert.equal(h.getStatus().state, 'active');
        assert.equal(h.getStatus().generation, 2);
        h.renderSharedFrame(frame);
        await h.whenIdle();
        await h.close();
        assert.equal(h.getStatus().cleanupOutcome, 'safe');
        assert.equal(f.live().length, 0);
        assert.equal(f.listenerCount(), 0);
      } finally {
        f.onCall = undefined;
        f.signalAll();
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

// KHR_parallel_shader_compile: the context's own extension object, its completion status asked per program.
// A context is asked for the three compressed texture extensions first, then for this one: each once, by name.
const LOOKUPS = [
  'WEBGL_compressed_texture_astc',
  'EXT_texture_compression_bptc',
  'WEBGL_compressed_texture_etc',
  'KHR_parallel_shader_compile'
];
const COMPLETION = 0x91b1,
  LINK = 0x8b82,
  COMPILE = 0x8b81;
function parallelPorts(extended = true) {
  const f = glPorts(),
    control = { names: [], hold: false, asks: 1, onAsk: undefined, counts: new Map() };
  const extension = Object.freeze({ COMPLETION_STATUS_KHR: COMPLETION });
  f.gl.getExtension = name => {
    control.names.push(name);
    return extended && name === 'KHR_parallel_shader_compile' ? extension : null;
  };
  const base = f.gl.getProgramParameter;
  f.gl.getProgramParameter = (p, pname) => {
    if (pname !== COMPLETION) return base(p, pname);
    f.events.push(['completion', p]);
    const n = (control.counts.get(p) ?? 0) + 1;
    control.counts.set(p, n);
    control.onAsk?.(p, n);
    return !control.hold && n >= control.asks;
  };
  return { f, control };
}
const indices = (f, keep) => f.events.flatMap((event, index) => (keep(event) ? [index] : []));
const programTrace = f =>
  f.events
    .filter(([name]) => /Shader|Program|completion/.test(name))
    .map(([name, , pname]) => (name.endsWith('Parameter') ? name + ':' + pname : name));

test(
  'GL G21 KHR_parallel_shader_compile links every startup program before asking after any, waiting between asks',
  {
    timeout: 2000
  },
  async () =>
    author(async a => {
      const { f, control } = parallelPorts(),
        plain = glPorts(),
        h = createSharedWebGL2Host({ canvas: f.canvas, enableEffects: true }),
        p = createSharedWebGL2Host({ canvas: plain.canvas, enableEffects: true });
      control.asks = 3;
      try {
        await Promise.all([h.start(), p.start()]);
        assert.equal(h.getStatus().state, 'active');
        assert.deepEqual(control.names, LOOKUPS, 'one lookup each, by name');
        const links = indices(f, ([name]) => name === 'linkProgram'),
          asks = indices(f, ([name]) => name === 'completion'),
          outcomes = indices(f, ([name, , pname]) => name === 'getProgramParameter' && pname === LINK);
        assert.ok(links.length >= 5, 'the main, solid, resolve, effect and paged programs');
        assert.equal(outcomes.length, links.length);
        assert.equal(asks.length, links.length * 3, 'each program asked until its third ask completes');
        assert.ok(Math.max(...links) < Math.min(...asks), 'every program is linked before the first ask');
        assert.ok(Math.max(...asks) < Math.min(...outcomes), 'no link outcome is read before all are complete');
        assert.deepEqual(
          indices(f, ([name, , pname]) => name === 'getShaderParameter' && pname === COMPILE),
          [],
          'a successful link needs no compile query'
        );
        const sources = ports => ports.events.filter(([name]) => name === 'shaderSource').map(([, , source]) => source);
        assert.deepEqual(sources(f), sources(plain), 'the same shaders, in the same order, as one by one');
        h.renderSharedFrame(a.frame());
        await h.whenIdle();
        await h.close();
        assert.equal(h.getStatus().cleanupOutcome, 'safe');
        assert.equal(f.live().length, 0);
        assert.equal(f.listenerCount(), 0);
      } finally {
        await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
        await p.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
      }
    })
);

test('GL G22 without the extension each program is made and checked in turn, the page going on between two', async () => {
  const bare = glPorts(),
    absent = parallelPorts(false),
    traces = [];
  for (const f of [bare, absent.f]) {
    const h = createSharedWebGL2Host({ canvas: f.canvas, enableEffects: true });
    const started = h.start(),
      links = () => f.events.filter(([name]) => name === 'linkProgram').length;
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(h.getStatus().state, 'starting');
    assert.equal(links(), 1, 'one program, then a turn of the page');
    assert.equal(h.whenReady(), started, 'one startup barrier throughout');
    await started;
    assert.ok(links() >= 5);
    await h.close();
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
    assert.equal(f.live().length, 0);
    traces.push(programTrace(f));
  }
  assert.deepEqual(absent.control.names, LOOKUPS);
  assert.deepEqual(traces[1], traces[0], 'a context without the extension starts exactly as one without getExtension');
  assert.ok(!traces[0].includes('completion'));
  // Each link is checked before the next program's shaders are made.
  const trace = traces[0];
  for (let i = trace.indexOf('linkProgram'); i >= 0; i = trace.indexOf('linkProgram', i + 1))
    assert.equal(trace[i + 1], 'getProgramParameter:' + LINK);
});

test('GL G23 a failed compile among programs built together names its shader, as one by one does', async () => {
  const outcomes = [];
  for (const together of [false, true]) {
    const { f } = together ? parallelPorts() : { f: glPorts() };
    let made = 0;
    f.onCall = (name, args) => {
      // The fourth shader is the solid program's fragment stage.
      if (name === 'shaderSource' && ++made === 4) args[0].broken = true;
    };
    const shaderStatus = f.gl.getShaderParameter,
      programStatus = f.gl.getProgramParameter;
    f.gl.getShaderParameter = (s, pname) => shaderStatus(s, pname) && !(pname === COMPILE && s.broken);
    f.gl.getShaderInfoLog = s => (s.broken ? 'ERROR: 0:1: solid' : '');
    f.gl.getProgramParameter = (p, pname) =>
      programStatus(p, pname) && !(pname === LINK && p.shaders?.some(s => s.broken));
    const h = createSharedWebGL2Host({ canvas: f.canvas });
    const error = await h.start().then(
      () => assert.fail('started'),
      error => error
    );
    assert.ok(code('START_FAILED')(error), String(error));
    outcomes.push(error.cause?.message);
    assert.equal(h.getStatus().state, 'failed');
    await h.close();
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
    assert.equal(f.live().length, 0, 'the other programs built together are let go as well');
    f.onCall = undefined;
  }
  assert.deepEqual(outcomes, ['ERROR: 0:1: solid', 'ERROR: 0:1: solid']);
});

test('GL G24 a loss while restored programs are built hands over to the next restore', { timeout: 2000 }, async () => {
  const { f, control } = parallelPorts(),
    h = createSharedWebGL2Host({ canvas: f.canvas });
  try {
    await h.start();
    f.lose();
    const ready = h.whenReady(),
      rejected = assert.rejects(ready, code('CONTEXT_LOST'));
    control.hold = true;
    let asked = 0;
    control.onAsk = () => {
      // The second loss arrives while the host waits between asks.
      if (++asked === 1) setTimeout(() => f.lose(), 0);
    };
    f.restore();
    await rejected;
    assert.equal(h.getStatus().state, 'lost');
    const after = asked;
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(asked, after, 'no program of the lost generation is asked after again');
    control.hold = false;
    control.onAsk = undefined;
    const again = h.whenReady();
    f.restore();
    await again;
    assert.equal(h.getStatus().state, 'active');
    assert.equal(h.getStatus().generation, 3);
    await h.close();
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
    assert.equal(f.live().length, 0);
    assert.equal(f.listenerCount(), 0);
  } finally {
    await h.close().catch(error => assert.ok(code('CLOSE_UNSAFE')(error)));
  }
});

for (const parallel of [true, false]) {
  test(`GL G24b immediate second restore retires the interrupted ${parallel ? 'parallel' : 'sequential'} build`, {
    timeout: 2000
  }, async () => {
    const { f, control } = parallelPorts(parallel);
    const h = createSharedWebGL2Host({ canvas: f.canvas });
    try {
      await h.start();
      f.lose();
      const rejected = assert.rejects(h.whenReady(), code('CONTEXT_LOST'));
      control.hold = true;
      let oldQueries;
      const interrupt = () => {
        control.onAsk = f.onCall = undefined;
        // Restore before the previous compiler's next poll or yield resumes.
        setTimeout(() => {
          oldQueries = new Map(control.counts);
          f.lose();
          control.hold = false;
          f.restore();
        }, 0);
      };
      if (parallel) {
        control.onAsk = interrupt;
      } else {
        f.onCall = name => {
          if (name === 'linkProgram') interrupt();
        };
      }
      f.restore();
      await rejected;
      await h.whenReady();
      for (const [program, count] of oldQueries) {
        assert.equal(control.counts.get(program), count, 'the interrupted program must never be queried again');
      }
      assert.equal(h.getStatus().state, 'active');
      assert.equal(h.getStatus().generation, 3);
    } finally {
      await h.close();
    }
    assert.equal(h.getStatus().cleanupOutcome, 'safe');
    assert.equal(f.live().length, 0);
    assert.equal(f.listenerCount(), 0);
  });
}

test('GL G25 close while startup programs are built ends the wait and lets them all go', {
  timeout: 2000
}, async () => {
  const { f, control } = parallelPorts(),
    h = createSharedWebGL2Host({ canvas: f.canvas });
  control.hold = true;
  let closing;
  control.onAsk = () => {
    closing ??= new Promise(resolve => setTimeout(resolve, 0)).then(() => h.close());
  };
  await assert.rejects(h.start(), code('CLOSED'));
  await closing;
  assert.equal(h.getStatus().state, 'closed');
  assert.equal(h.getStatus().cleanupOutcome, 'safe');
  assert.equal(f.live().length, 0);
  assert.equal(f.listenerCount(), 0);
});

// Single-page mode must not defer compilation into a later action. Two alternating pages stay in order.
test('GL: single-page batching omits the expensive paged program and preserves ordered draws', async () => {
  await author(async a => {
    const type = egret.createAssetType('single-page-startup-test', egret.isTexture);
    a.engine.assets.register(type, {
      async load(ref) {
        return egret.createTexture(
          egret.createImageData2D({ width: 2, height: 2, pixels: new Uint8Array(16).fill(ref.id === 'a' ? 255 : 128) })
        );
      },
      dispose(value) {
        value.dispose();
      }
    });
    const leases = [];
    for (const id of ['a', 'b'])
      leases.push(
        a.scope.use(await a.engine.assets.acquire(egret.createAssetRef(type, id), { signal: a.scope.signal }))
      );
    a.sprite.visible = false;
    // Adjacent same-page draws may still batch; an intervening page must split the batch.
    for (const [index, page] of [0, 0, 1, 0].entries()) {
      const node = a.scope.use(new egret.Bitmap(leases[page]));
      node.x = index * 2;
      a.engine.stage.addChild(node);
    }
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas, pageBatching: 'single-page' });
    try {
      await h.start();
      const programs = f.events.filter(row => row[0] === 'linkProgram').map(row => row[1]);
      assert.equal(programs.length, 3);
      assert.ok(programs.every(p => !/uniform highp sampler2D page7;/.test(p.shaders[1].source)));
      const timing = h.getStartupTiming();
      assert.equal(timing.pagedMs, 0);
      assert.ok(timing.totalMs >= 0 && timing.contextMs >= 0);
      const before = f.events.length;
      h.renderSharedFrame(a.frame());
      await h.whenIdle();
      const events = f.events.slice(before);
      assert.deepEqual(
        events.filter(row => row[0] === 'drawArrays').map(row => row.slice(1)),
        [
          [f.gl.TRIANGLES, 0, 12],
          [f.gl.TRIANGLES, 12, 6],
          [f.gl.TRIANGLES, 18, 6],
          [f.gl.TRIANGLES, 0, 3]
        ]
      );
      assert.equal(events.filter(row => row[0] === 'linkProgram').length, 0, 'no deferred shader work');
    } finally {
      await h.close();
    }
    assert.throws(
      () => createSharedWebGL2Host({ canvas: glPorts().canvas, pageBatching: 'bogus' }),
      code('OPTIONS_INVALID')
    );
  });
});

// The fast policy must also omit the paged source when the parallel program extension is available.
test('GL: single-page mode with parallel shader compilation prepares only the admitted programs', async () => {
  const { f, control } = parallelPorts();
  const h = createSharedWebGL2Host({ canvas: f.canvas, pageBatching: 'single-page' });
  try {
    control.asks = 2;
    await h.start();
    const links = f.events.filter(row => row[0] === 'linkProgram').map(row => row[1]);
    assert.equal(links.length, 3);
    assert.ok(links.every(program => !/uniform highp sampler2D page7;/.test(program.shaders[1].source)));
    const timing = h.getStartupTiming();
    assert.equal(timing.parallelPrograms, true);
    assert.equal(timing.pagedMs, 0);
    assert.ok(timing.programPreparationMs >= 0 && timing.totalMs >= timing.programPreparationMs);
  } finally {
    await h.close();
  }
});

test('GL prepared layer programs use the readiness barrier and never link during their first placement', async () => {
  await author(async a => {
    for (const extended of [false, true]) {
      for (const enableEffects of [false, true]) {
        const { f } = parallelPorts(extended);
        const bare = glPorts();
        const control = createSharedWebGL2Host({ canvas: bare.canvas, enableEffects });
        const host = createSharedWebGL2Host({ canvas: f.canvas, enableEffects, prepareLayerPrograms: true });
        const count = ports => indices(ports, ([name]) => name === 'linkProgram').length;
        try {
          await Promise.all([control.start(), host.start()]);
          const perGeneration = count(bare) + (enableEffects ? 2 : 1);
          assert.equal(count(f), perGeneration);
          if (extended) {
            const asks = indices(f, ([name]) => name === 'completion');
            const outcomes = indices(f, ([name, , pname]) => name === 'getProgramParameter' && pname === LINK);
            assert.equal(asks.length, perGeneration);
            assert.ok(Math.max(...asks) < Math.min(...outcomes));
          }
          const layer = host.createSharedLayer2D();
          const place = { layer, x: 0, y: 0, width: 4, height: 4 };
          const draw = async () => {
            await layer.update(a.frame());
            host.renderSharedFrameWithLayers(a.frame(), [place]);
            await host.whenIdle();
            if (enableEffects) {
              host.renderSharedFrameWithLayers(a.frame(), [
                { ...place, effect: { bounds: { x: 0, y: 0, width: 2, height: 2 }, multiply: [0, 1, 1] } }
              ]);
              await host.whenIdle();
            }
          };
          await draw();
          assert.equal(count(f), perGeneration, 'initial placements use prepared programs');
          f.lose();
          const ready = host.whenReady();
          f.restore();
          await ready;
          await draw();
          assert.equal(count(f), 2 * perGeneration, 'restored placements use the new generation programs');
          layer.dispose();
          assert.equal(host.getSharedLayerStatus().residentBytes, 0);
        } finally {
          await host.close();
          await control.close();
          assert.equal(f.live().length, 0);
        }
      }
    }
  });
});

test('GL uniform locations are cached per WebGLProgram across warm frames and refreshed after context restore', async () =>
  author(async a => {
    const f = glPorts(),
      h = createSharedWebGL2Host({ canvas: f.canvas, enableEffects: true });
    a.sprite.renderEffect = { blurRadius: 1 };
    const countUniformLookups = async frame => {
      const before = f.events.length;
      h.renderSharedFrame(frame);
      await h.whenIdle();
      return f.events.slice(before).filter(row => row[0] === 'getUniformLocation').length;
    };
    try {
      await h.start();
      const frame = a.frame();
      const first = await countUniformLookups(frame);
      assert.ok(first > 0);
      assert.equal(await countUniformLookups(frame), 0);
      assert.equal(await countUniformLookups(frame), 0);
      f.lose();
      const ready = h.whenReady();
      f.restore();
      await ready;
      assert.equal(await countUniformLookups(frame), first);
      assert.equal(await countUniformLookups(frame), 0);
    } finally {
      await h.close();
    }
  }));

test('GL hardware sampling allocates SRGB8_ALPHA8 pages, compiles textureLod shaders and caches sampler parameters', async () => {
  const pixels = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 128]);
  for (const blendSpace of ['linear', 'srgb']) {
    const f = glPorts({ workingEncoding: blendSpace === 'srgb' ? 9729 : 35904 });
    const h = createSharedWebGL2Host({ canvas: f.canvas, blendSpace, sampling: 'hardware' });
    const engine = await egret.createEngineForProfile({ host: h }, egret.SHARED_FRAME_PROFILE_2D);
    const scope = engine.createScope();
    try {
      const textures = [0, 1].map(() => egret.createTexture(egret.createImageData2D({ width: 2, height: 2, pixels })));
      const leases = [];
      for (const [index, texture] of textures.entries()) {
        const type = egret.createAssetType('gl-hw-page-' + blendSpace + '-' + index, egret.isTexture);
        engine.assets.register(type, {
          async load() {
            return texture;
          },
          dispose(value) {
            value.dispose();
          }
        });
        leases.push(
          scope.use(await engine.assets.acquire(egret.createAssetRef(type, 'p' + index), { signal: scope.signal }))
        );
      }
      const first = scope.use(new egret.Bitmap(leases[0]));
      const second = scope.use(new egret.Bitmap(leases[1]));
      second.x = 3;
      const linearPageMat = egret.createSharedMaterial2D({
        samplingDomain: 'page',
        filter: 'linear',
        addressU: 'repeat',
        addressV: 'mirror-repeat'
      });
      first.sharedMaterial = linearPageMat;
      second.sharedMaterial = linearPageMat;
      engine.stage.addChild(first);
      engine.stage.addChild(second);

      await h.whenReady();
      const programs = f.events.filter(row => row[0] === 'linkProgram').map(row => row[1]);
      const sampledSources = programs.map(p => p.shaders[1].source).filter(src => /pageOfRegion/.test(src));
      assert.equal(sampledSources.length, 2, 'single-page and multi-page hardware fragment shaders');
      for (const src of sampledSources) {
        assert.match(src, /textureLod\(/);
        assert.doesNotMatch(src, /texelFetch\(/);
        assert.doesNotMatch(src, /vec3 decoded\(/);
      }

      const capture = () => engine.captureSharedFrame({ width: 8, height: 8 });
      const beforeFirst = f.events.length;
      h.renderSharedFrame(capture());
      await h.whenIdle();
      const firstEvents = f.events.slice(beforeFirst);
      // Working target uses SRGB8_ALPHA8 (linear) or RGBA8 (srgb), while both 2x2 page textures use SRGB8_ALPHA8.
      const pageStorages = firstEvents.filter(row => row[0] === 'texStorage2D' && row[4] === 2 && row[5] === 2);
      assert.equal(pageStorages.length, 2);
      for (const row of pageStorages) assert.equal(row[3], f.gl.SRGB8_ALPHA8);

      const paramUpdates1 = firstEvents.filter(
        row =>
          row[0] === 'texParameteri' &&
          (row[3] === f.gl.LINEAR || row[3] === f.gl.REPEAT || row[3] === f.gl.MIRRORED_REPEAT)
      );
      assert.equal(paramUpdates1.length, 8, '4 filter/wrap parameters updated once for each of the 2 pages');

      // Second identical frame reuses cached sampler parameters on both texture units with zero texParameteri calls.
      const beforeWarm = f.events.length;
      h.renderSharedFrame(capture());
      await h.whenIdle();
      const warmParams = f.events.slice(beforeWarm).filter(row => row[0] === 'texParameteri');
      assert.equal(warmParams.length, 0, 'warm frame skips redundant sampler state calls');

      // Switching material filter/domain updates both unit 0 and unit 1 textures cleanly.
      const nearestRegionMat = egret.createSharedMaterial2D({ samplingDomain: 'region', filter: 'nearest' });
      first.sharedMaterial = nearestRegionMat;
      second.sharedMaterial = nearestRegionMat;
      const beforeSwitch = f.events.length;
      h.renderSharedFrame(capture());
      await h.whenIdle();
      const switchParams = f.events.slice(beforeSwitch).filter(row => row[0] === 'texParameteri');
      assert.equal(switchParams.length, 8, 'both unit 0 and unit 1 textures sync new filter and clamp wrap');
    } finally {
      scope.dispose();
      await engine.dispose();
      await h.close();
    }
  }

  for (const bad of ['bogus', null, true, 1]) {
    assert.throws(() => createSharedWebGL2Host({ canvas: glPorts().canvas, sampling: bad }), code('OPTIONS_INVALID'));
  }
});

// Break caught: build a program that repeats a region when the Host starts, draw a repeating region with a program that
// holds it at its edge, draw a held one with a program that repeats, or build the program again for a later frame.
test('GL a program that repeats a region is built the first time a batch repeats one, in each sampling and page mode', async () => {
  for (const sampling of ['exact', 'hardware'])
    for (const pageBatching of ['multi-page', 'single-page']) {
      const label = sampling + ' ' + pageBatching;
      const f = glPorts();
      const h = createSharedWebGL2Host({ canvas: f.canvas, sampling, pageBatching });
      const engine = await egret.createEngineForProfile({ host: h }, egret.SHARED_FRAME_PROFILE_2D);
      const scope = engine.createScope();
      const linked = (events = f.events) => events.filter(row => row[0] === 'linkProgram').map(row => row[1]);
      const repeats = program => /ivec2 regionIndex\(/.test(program.shaders[1].source);
      const paged = program => /uniform highp sampler2D page7;/.test(program.shaders[1].source);
      // The program current at each draw of the events, in order.
      const drawnWith = events => {
        let current;
        const used = [];
        for (const row of events)
          if (row[0] === 'useProgram') current = row[1];
          else if (row[0] === 'drawArrays') used.push(current);
        return used;
      };
      const samplers = (events, program) =>
        events.filter(row => row[0] === 'uniform1i' && row[1]?.program === program).map(row => [row[1].name, row[2]]);
      const draw = async () => {
        const before = f.events.length;
        h.renderSharedFrame(engine.captureSharedFrame({ width: 32, height: 32 }));
        await h.whenIdle();
        return f.events.slice(before);
      };
      try {
        const lease = async (id, texture) => {
          const type = egret.createAssetType('gl-region-repeat-' + label + '-' + id, egret.isTexture);
          engine.assets.register(type, {
            async load() {
              return texture;
            },
            dispose(value) {
              value.dispose();
            }
          });
          return scope.use(await engine.assets.acquire(egret.createAssetRef(type, id), { signal: scope.signal }));
        };
        // A part of a page with a trimmed margin, and a part of another page.
        const first = egret.createImageData2D({ width: 16, height: 8, pixels: new Uint8Array(512).fill(90) });
        const second = egret.createImageData2D({ width: 8, height: 8, pixels: new Uint8Array(256).fill(160) });
        const view = await lease(
          'view',
          egret.createTextureView(first, {
            packed: { x: 4, y: 2, width: 4, height: 3 },
            logicalWidth: 6,
            logicalHeight: 5,
            trimX: 1,
            trimY: 1,
            quarterTurn: 0
          })
        );
        const crop = await lease('crop', egret.createTexture(second, { x: 1, y: 1, width: 5, height: 4 }));
        await h.whenReady();
        const started = linked();
        assert.ok(started.length >= 3, label);
        assert.equal(started.filter(repeats).length, 0, label + ': startup builds no program that repeats a region');
        // A part held at its edge draws with a program of startup.
        const held = scope.use(new egret.Sprite());
        held.graphics.beginBitmapFill(view, undefined, false).drawRect(0, 0, 6, 5).endFill();
        engine.stage.addChild(held);
        let events = await draw();
        assert.equal(linked(events).length, 0, label);
        assert.ok(started.includes(drawnWith(events)[0]), label);
        // A part that repeats builds the program that repeats a region, of one page, and its batch alone draws with it.
        const tiled = scope.use(new egret.Sprite());
        tiled.graphics.beginBitmapFill(view).drawRect(0, 8, 24, 10).endFill();
        engine.stage.addChild(tiled);
        events = await draw();
        const [single, ...more] = linked(events);
        assert.equal(more.length, 0, label);
        assert.ok(repeats(single) && !paged(single), label);
        assert.match(
          single.shaders[1].source,
          sampling === 'hardware' ? /vec4 hardwareRepeatRegion\(/ : /vec4 regionTaps\(/,
          label
        );
        const used = drawnWith(events);
        assert.deepEqual([started.includes(used[0]), used[1]], [true, single], label);
        // Its blocks are bound as those of the programs of startup, and its sampler reads unit 0.
        const blocks = events.filter(row => row[0] === 'uniformBlockBinding' && row[1] === single).map(row => row[3]);
        assert.deepEqual(blocks.sort(), [0, 1], label);
        assert.deepEqual(samplers(events, single), [['page', 0]], label);
        // A later frame builds nothing.
        assert.equal(linked(await draw()).length, 0, label);
        // A part of the other page repeats next to it: a batch of several pages takes the program of several pages
        // that repeats, built once; one page at a time takes the one already built.
        const other = scope.use(new egret.Sprite());
        other.graphics.beginBitmapFill(crop).drawRect(0, 20, 10, 8).endFill();
        engine.stage.addChild(other);
        events = await draw();
        if (pageBatching === 'multi-page') {
          const [several, ...rest] = linked(events);
          assert.equal(rest.length, 0, label);
          assert.ok(repeats(several) && paged(several), label);
          assert.equal(drawnWith(events)[1], several, label);
          assert.deepEqual(
            samplers(events, several),
            [0, 1, 2, 3, 4, 5, 6, 7].map(unit => ['page' + unit, unit]),
            label
          );
        } else {
          assert.equal(linked(events).length, 0, label);
          assert.deepEqual(drawnWith(events).slice(1, 3), [single, single], label);
        }
        // A restored context builds the programs of startup again, and one that repeats when a batch needs it.
        const built = linked().length;
        f.lose();
        const ready = h.whenReady();
        f.restore();
        await ready;
        const restarted = linked().slice(built);
        assert.equal(restarted.length, started.length, label);
        assert.equal(restarted.filter(repeats).length, 0, label);
        events = await draw();
        assert.equal(linked(events).length, 1, label);
        assert.ok(repeats(linked(events)[0]), label);
      } finally {
        scope.dispose();
        await engine.dispose();
        await h.close();
        assert.equal(f.live().length, 0, label);
      }
    }
});
