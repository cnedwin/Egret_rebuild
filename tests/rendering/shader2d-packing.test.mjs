// SPDX-License-Identifier: Apache-2.0
// UNIT: where a frame's shader parameters are put, which draws with shaders share a batch, and what a filter is given.
// Frames are captured through the public SDK; the private imports are built engine/dist/rendering helpers, as AGENTS
// permits for geometry units. No Host and no native object is involved.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as egret from '@egret/engine';
import { createShader2D, createShaderFilter2D, createShaderMaterial2D } from '@egret/engine/shader2d';
import { prepareSharedDrawsForSubmission2D } from '../../packages/engine/dist/rendering/prepareSharedDraws2D.js';
import { packSharedDraws2D, SHARED_REGION_WINDOW_2D } from '../../packages/engine/dist/rendering/packSharedDraws2D.js';
import { prepareSharedBatches2D } from '../../packages/engine/dist/rendering/preparedSharedBatches2D.js';
import { PreparedBatchScratch2D } from '../../packages/engine/dist/rendering/preparedBatches2D.js';
import { SharedPreparationRetention2D } from '../../packages/engine/dist/rendering/sharedPreparationRetention2D.js';
import {
  SHARED_FILTER_PARAMETERS_2D,
  SHARED_SHADER_ROW_STEP_2D,
  SHARED_SHADER_WINDOW_ALIGNMENT_2D,
  SHARED_SHADER_WINDOW_BYTES_2D
} from '../../packages/engine/dist/rendering/sharedShading2D.js';
import { random } from '../helpers/seeded-random.mjs';

const LIMITS = Object.freeze({
  maxCommands: 65536,
  maxClipRectangles: 262144,
  maxPreparedVertices: 1048576,
  maxClipEdgeTests: 4194304,
  maxSourceTriangles: 65536,
  maxFrameGeometryBytes: 16777216,
  maxTupleComparisons: 1048576,
  enableEffects: true,
  pixelRatio: 1
});
const SIZE = { width: 256, height: 128 };
const engine = await egret.createEngine({
    host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
  }),
  scope = engine.createScope(),
  type = egret.createAssetType('shader2d-packing', egret.isTexture);
const atlas = egret.createImageData2D({ width: 64, height: 64, pixels: new Uint8Array(16384).fill(255) }),
  other = egret.createImageData2D({ width: 32, height: 32, pixels: new Uint8Array(4096).fill(128) });
engine.assets.register(type, {
  load: async ({ id }) =>
    id === 'other'
      ? egret.createTexture(other)
      : egret.createTextureView(atlas, {
          packed: { x: 8 * Number(id), y: 0, width: 8, height: 8 },
          logicalWidth: 8,
          logicalHeight: 8,
          trimX: 0,
          trimY: 0,
          quarterTurn: 0
        }),
  dispose: value => value.dispose()
});
const leases = [];
for (const id of ['0', '1', '2', '3', 'other'])
  leases.push(scope.use(await engine.assets.acquire(egret.createAssetRef(type, id), { signal: scope.signal })));
const sprite = (cell, x = 0, y = 0) => {
  const node = new egret.Bitmap(leases[cell]);
  node.x = x;
  node.y = y;
  engine.stage.addChild(node);
  return node;
};
const ready = async input => {
  const shader = createShader2D(input),
    report = await shader.ready;
  assert.equal(report.state, 'ready', JSON.stringify(report.messages));
  return shader;
};
const vectors = (name, count) => ({
  name,
  uniforms: Object.fromEntries(
    Array.from({ length: count }, (_value, i) => ['p' + i, { type: 'vec4', value: [0, 0, 0, i] }])
  ),
  fragment: `vec4 customFragment(vec4 color, vec2 uv) { return color * ${Array.from({ length: count }, (_value, i) => 'p' + i).join(' * ')}; }`
});
const one = await ready(vectors('one', 1)),
  four = await ready(vectors('four', 4)),
  local = await ready({
    name: 'local',
    uniforms: { size: { type: 'float', value: 2 } },
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color * vec4(localPosition * size, time, 1.0); }'
  }),
  wave = await ready({
    name: 'wave',
    uniforms: { height: { type: 'float', value: 5 } },
    reach: 5,
    grid: [4, 2],
    vertex: 'vec2 customVertex(vec2 position, vec2 uv) { return position + vec2(0.0, height * uv.x); }'
  }),
  smear = await ready({
    name: 'smear',
    uniforms: { shift: { type: 'vec2', value: [0.25, 0] } },
    fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return texture(source, uv + shift * pixelSize); }'
  });

function run(options = {}) {
  const { retention, admit = () => true, ratio = 1, size = SIZE } = options,
    limits = ratio === 1 ? LIMITS : { ...LIMITS, pixelRatio: ratio };
  const frame = engine.captureSharedFrame(size),
    prepared = prepareSharedDrawsForSubmission2D(
      frame,
      Math.ceil(size.width * ratio),
      Math.ceil(size.height * ratio),
      limits,
      retention,
      [],
      admit
    ),
    packed = packSharedDraws2D(prepared),
    plan = prepareSharedBatches2D(packed, 1 << 28, new PreparedBatchScratch2D(1 << 28), retention);
  return { frame, prepared, packed, draws: plan.draws, shading: prepared.shading };
}
/** The vectors of the row a vertex names in the window its batch binds. */
function rowOf({ frame, shading }, draw, vertex, lead = 0) {
  const { rowVectors } = frame.shaders[frame.shaderUses[draw.shader.use].shaderIndex],
    slot = draw.data[13 * vertex + 11],
    row = Math.floor(slot / SHARED_SHADER_ROW_STEP_2D),
    table = new Float32Array(shading.table.buffer),
    at = shading.offsets[draw.shader.window] / 4 + 4 * (1 + row * (lead + rowVectors));
  return { region: slot % SHARED_SHADER_ROW_STEP_2D, values: [...table.subarray(at, at + 4 * (lead + rowVectors))] };
}
const scene = body => async () => {
  try {
    await body();
  } finally {
    engine.stage.removeChildren();
  }
};

test(
  'a thousand sprites with a vector of their own share one batch, with four each a window for every 255',
  scene(() => {
    for (const [shader, batches] of [
      [one, 1],
      [four, 4]
    ]) {
      engine.stage.removeChildren();
      const material = createShaderMaterial2D(scope, { shader });
      for (let i = 0; i < 1000; i++) {
        const node = sprite(i % 4, i % 200, i % 100);
        node.material = material;
        node.setShaderParameter('p0', [i, 0, 0, 1]);
      }
      const result = run();
      assert.equal(result.draws.length, batches);
      let index = 0;
      for (const draw of result.draws)
        for (let vertex = 0; vertex < draw.vertexCount; vertex += 6, index++) {
          const { region, values } = rowOf(result, draw, vertex + 5);
          assert.equal(values[0], index);
          assert.equal(region, index % 4);
        }
      assert.equal(index, 1000);
      for (const offset of result.shading.offsets) {
        assert.equal(offset % SHARED_SHADER_WINDOW_ALIGNMENT_2D, 0);
        assert.ok(offset + SHARED_SHADER_WINDOW_BYTES_2D <= result.shading.table.length);
      }
      assert.ok(result.shading.table.length <= result.shading.bytes);
    }
  })
);

test(
  'a Host that runs no shader prepares the frame it always did',
  scene(() => {
    for (let i = 0; i < 6; i++) sprite(i % 4, 10 * i, 5);
    const plain = run({ admit: undefined });
    const material = createShaderMaterial2D(scope, { shader: wave });
    for (let i = 0; i < 6; i++) engine.stage.getChildAt(i).material = i < 3 ? material : null;
    const refused = run({ admit: () => false });
    assert.ok(refused.frame.shaders);
    assert.equal(refused.shading, undefined);
    assert.deepEqual(
      refused.draws.map(draw => [[...draw.data], [...draw.uniform], draw.pages, 'shader' in draw]),
      plain.draws.map(draw => [[...draw.data], [...draw.uniform], draw.pages, false])
    );
    // While the program is compiled the others are drawn as ever beside it.
    const asked = [];
    run({ admit: (shader, draw) => (asked.push([shader.name, draw.solid, draw.material.blend]), false) });
    assert.deepEqual(asked, [['wave', false, 'normal']]);
  })
);

test(
  'draws of another program, page or window begin another batch',
  scene(() => {
    const a = createShaderMaterial2D(scope, { shader: one }),
      b = createShaderMaterial2D(scope, { shader: one, uniforms: { p0: [9, 9, 9, 9] } }),
      c = createShaderMaterial2D(scope, { shader: four });
    [a, b, b, c, null, null, a, a].forEach((material, i) => {
      sprite(i === 7 ? 4 : i % 4, 9 * i).material = material;
    });
    const { draws } = run();
    assert.deepEqual(
      draws.map(draw => [draw.vertexCount / 6, draw.shader?.use]),
      [
        [3, 0],
        [1, 1],
        [2, undefined],
        [1, 0],
        [1, 0]
      ]
    );
  })
);

test(
  'a row takes a backing pixel to the node with the material',
  scene(() => {
    const node = sprite(0, 20, 30);
    node.scaleX = 2;
    node.rotation = 30;
    node.material = createShaderMaterial2D(scope, { shader: local });
    const result = run({ ratio: 2 }),
      [draw] = result.draws,
      { values } = rowOf(result, draw, 0, 2);
    // The corners of an 8 by 8 picture, from the backing pixels of the vertices.
    const corners = new Set();
    for (let v = 0; v < 6; v++) {
      const x = draw.data[13 * v],
        y = draw.data[13 * v + 1];
      corners.add(
        [values[0] * x + values[1] * y + values[2], values[4] * x + values[5] * y + values[6]].map(Math.round).join()
      );
    }
    assert.deepEqual([...corners].sort(), ['0,0', '0,8', '8,0', '8,8']);
    assert.ok(Math.abs(values[3] * (values[0] * values[5] - values[1] * values[4]) - 1) < 1e-5);
    assert.equal(values[8], 2);
    const head = [...new Float32Array(result.shading.table.buffer, result.shading.offsets[0], 4)];
    assert.deepEqual(head, [Math.fround(engine.clock.elapsedSeconds), 2, 512, 256]);
  })
);

test(
  'corners that move are kept beyond the edge of the frame, in cells that meet',
  scene(() => {
    const node = sprite(1, -4, 100);
    node.scaleX = 4;
    node.material = createShaderMaterial2D(scope, { shader: wave });
    const result = run(),
      [draw] = result.draws;
    assert.equal(draw.vertexCount, 4 * 2 * 6);
    const points = new Map();
    for (let v = 0; v < draw.vertexCount; v++) {
      const [x, y, u, w] = draw.data.subarray(13 * v, 13 * v + 4);
      points.set(`${x},${y}`, `${u},${w}`);
    }
    assert.equal(points.size, 5 * 3);
    assert.equal(points.get('-4,100'), '0,0');
    assert.equal(points.get('4,104'), '0.25,0.5');
    assert.equal(points.get('28,108'), '1,1');
    assert.equal(rowOf(result, draw, 0, 2).values[7], 5);
  })
);

/** Where the filter of the only group puts the uv of a backing pixel. */
function filterOf({ prepared, shading }) {
  const [group] = prepared.effects.groups,
    [filter] = group.filters,
    window = new Float32Array(shading.table.buffer, shading.offsets[filter.window], SHARED_SHADER_WINDOW_BYTES_2D / 4);
  const uv = (x, y) => [window[4] * x + window[5] * y + window[6], window[8] * x + window[9] * y + window[10]];
  const back = (u, v) => [window[24] * u + window[25] * v + window[26], window[28] * u + window[29] * v + window[30]];
  return {
    group,
    uv,
    back,
    window,
    parameters: [...window.subarray(4 * SHARED_FILTER_PARAMETERS_2D, 4 * SHARED_FILTER_PARAMETERS_2D + 4)]
  };
}
const near = (a, b, by = 1e-4) =>
  assert.ok(
    a.every((x, i) => Math.abs(x - b[i]) < by),
    `${a} is ${b}`
  );
test(
  'the uv of a filter stays on the picture when it goes over the edge of the frame',
  scene(() => {
    const group = new egret.Sprite();
    engine.stage.addChild(group);
    for (const [x, y] of [
      [0, 0],
      [24, 8]
    ]) {
      const node = sprite(0, x, y);
      group.addChild(node);
    }
    group.filters = [createShaderFilter2D(scope, { shader: smear, padding: 4 })];
    for (const [x, y] of [
      [100, 50],
      [-20, 50],
      [240, 120],
      [240, -10]
    ]) {
      group.x = x;
      group.y = y;
      const { group: planned, uv, back, window, parameters } = filterOf(run());
      // The picture is 32 by 16 and 4 more on each side.
      near(uv(x - 4, y - 4), [0, 0]);
      near(uv(x + 36, y + 20), [1, 1]);
      near(back(0.5, 0.5), [x + 16, y + 8], 1e-3);
      near([window[7], window[11]], [1 / 40, 1 / 24]);
      assert.deepEqual([...window.subarray(20, 24)], Object.values(planned.rect));
      near(parameters, [0.25, 0, 0, 0]);
      // What a filter reads around a pixel of the frame is drawn, also where it is outside.
      const { rect } = planned;
      assert.ok(rect.x <= Math.max(-4, x - 4) && rect.y <= Math.max(-4, y - 4), JSON.stringify(rect));
      assert.ok(rect.x + rect.width >= Math.min(260, x + 36) && rect.y + rect.height >= Math.min(132, y + 20));
    }
    group.x = 400;
    const { prepared } = run();
    assert.equal(prepared.effects.groups[0].filters, undefined, 'nothing of it can be seen');
  })
);

test(
  'groups inside a filtered group, a turn and a pixel ratio keep the picture whole',
  scene(() => {
    const group = new egret.Sprite(),
      inner = new egret.Sprite();
    engine.stage.addChild(group);
    group.addChild(inner);
    inner.addChild(sprite(0));
    inner.renderEffect = { blurRadius: 3 };
    group.x = 60;
    group.y = 40;
    group.rotation = 90;
    group.filters = [createShaderFilter2D(scope, { shader: smear, padding: 2 })];
    const { uv, window } = filterOf(run({ ratio: 2 }));
    // The 8 by 8 picture, 3 of blur and 2 of padding on each side, turned a quarter about (60, 40).
    near(uv(2 * (60 + 5), 2 * (40 - 5)), [0, 0]);
    near(uv(2 * (60 - 13), 2 * (40 + 13)), [1, 1]);
    near([window[7], window[11]], [1 / 36, 1 / 36]);
  })
);

const view = ({ prepared, packed, draws, shading }) => ({
  draws: draws.map(({ data, uniform, vertexCount, regionWindow, pages, shader }) => ({
    data: [...data],
    uniform: [...uniform],
    vertexCount,
    regionWindow,
    pages,
    shader: shader && { ...shader }
  })),
  packed: packed.map(one => ('barrier' in one ? one : [[...one.data], one.shader && { ...one.shader }])),
  table: shading && Buffer.from(shading.table).toString('base64'),
  offsets: shading?.offsets,
  upload: prepared.upload,
  charges: [prepared.budget.predicatesCharged, prepared.budget.preparedVerticesCharged]
});
test(
  'frames prepared with kept draws are the frames prepared without them',
  scene(() => {
    const { below: roll } = random(20261224),
      retention = new SharedPreparationRetention2D();
    const materials = [one, four, local, wave].map(shader => createShaderMaterial2D(scope, { shader })),
      filter = createShaderFilter2D(scope, { shader: smear, padding: 3 }),
      nodes = [];
    for (let i = 0; i < 24; i++) nodes.push(sprite(roll(5), roll(250), roll(120)));
    let admitted = 15;
    for (let step = 0; step < 160; step++) {
      for (let i = roll(4); i > 0; i--) {
        const node = nodes[roll(nodes.length)];
        switch (roll(8)) {
          case 0:
            node.material = materials[roll(4)];
            break;
          case 1:
            node.material = null;
            break;
          case 2:
            if (node.material === materials[0]) node.setShaderParameter('p0', [roll(3), 1, 1, 1]);
            break;
          case 3:
            node.x = roll(260) - 6;
            break;
          case 4:
            node.alpha = roll(3) / 2;
            break;
          case 5:
            materials[1].uniforms.p2 = [roll(3), 0, 0, 0];
            break;
          case 6:
            node.filters = node.filters === null && roll(4) === 0 ? [filter] : null;
            break;
          case 7:
            admitted = roll(16);
        }
      }
      const names = ['one', 'four', 'local', 'wave'],
        admit = shader => shader.name === 'smear' || (admitted & (1 << names.indexOf(shader.name))) !== 0;
      const kept = view(run({ retention, admit })),
        fresh = view(run({ admit }));
      assert.deepEqual(kept, fresh, `step ${step}`);
    }
    assert.ok(retention.draws > 0 && retention.batches > 0);
  })
);

test(
  'a still scene is packed once',
  scene(() => {
    const material = createShaderMaterial2D(scope, { shader: one }),
      retention = new SharedPreparationRetention2D();
    for (let i = 0; i < 20; i++) sprite(i % 4, 9 * i).material = material;
    for (let i = 0; i < 4; i++) run({ retention });
    const before = run({ retention }),
      after = run({ retention });
    assert.ok(after.packed.every((draw, i) => draw === before.packed[i]));
    assert.equal(after.draws[0], before.draws[0]);
    material.uniforms.p0 = [1, 2, 3, 4];
    const { draws, shading, ...rest } = run({ retention });
    assert.equal(draws.length, 1);
    assert.deepEqual(rowOf({ ...rest, shading }, draws[0], 0).values, [1, 2, 3, 4]);
  })
);
assert.equal(SHARED_REGION_WINDOW_2D < SHARED_SHADER_ROW_STEP_2D, true);
