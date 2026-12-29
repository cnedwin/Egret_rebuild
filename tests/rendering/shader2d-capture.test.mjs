// SPDX-License-Identifier: Apache-2.0
// What a frame holds of custom 2D shaders: programs, uses, rows of parameters, filters and extra pictures. Scenes are
// built through the public SDK and captured by the public Engine.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as egret from '@egret/engine';
import { createShader2D, createShaderFilter2D, createShaderMaterial2D, CustomFilter } from '@egret/engine/shader2d';

const SIZE = { width: 64, height: 64 };
const host = () => ({
  surface: {},
  start() {},
  stop() {},
  async close() {},
  setTimeout: () => () => {}
});
const engine = await egret.createEngine({ host: host() }),
  scope = engine.createScope();
const pixels = (width, height, value = 255) =>
  egret.createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4).fill(value) });
const type = egret.createAssetType('shader2d-capture', egret.isTexture);
engine.assets.register(type, {
  load: async () => egret.createTexture(pixels(8, 8)),
  dispose: value => value.dispose()
});
const views = egret.createAssetType('shader2d-capture-view', egret.isTexture);
engine.assets.register(views, {
  load: async () =>
    egret.createTextureView(pixels(8, 8), {
      packed: { x: 2, y: 2, width: 4, height: 4 },
      logicalWidth: 4,
      logicalHeight: 4,
      trimX: 0,
      trimY: 0,
      quarterTurn: 0
    }),
  dispose: value => value.dispose()
});
const lease = scope.use(await engine.assets.acquire(egret.createAssetRef(type, 'one'), { signal: scope.signal }));
const bitmap = (x = 0, y = 0) => {
  const node = new egret.Bitmap(lease);
  node.x = x;
  node.y = y;
  return node;
};
const ready = async input => {
  const shader = createShader2D(input);
  const report = await shader.ready;
  assert.equal(report.state, 'ready', JSON.stringify(report.messages));
  return shader;
};
const capture = () => engine.captureSharedFrame(SIZE);
const draws = frame => frame.commands.filter(one => one.kind !== 'barrier');
const effects = frame => frame.commands.filter(one => one.effect).map(one => one.effect);
/** The row a call reads, as a list. */
const row = (frame, call) => {
  const { rowVectors } = frame.shaders[frame.shaderUses[call.use].shaderIndex];
  return [...frame.shaderRows.subarray(4 * call.row, 4 * (call.row + rowVectors))];
};
const scene = body => async () => {
  try {
    await body(engine.stage);
  } finally {
    engine.stage.removeChildren();
  }
};
const amount = {
  name: 'amount',
  uniforms: { amount: { type: 'float', value: 0.5 }, tone: { type: 'color', value: 0xff0000 } },
  fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(mix(color.rgb, tone, amount), color.a); }'
};
const near = (a, b) => assert.ok(a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-5), `${a} is ${b}`);

test(
  'a frame without a ready shader says that alone, and one without shaders has no field of them',
  scene(async stage => {
    const node = bitmap();
    stage.addChild(node);
    const before = JSON.stringify(Object.keys(capture()));
    const shader = createShader2D(amount);
    node.material = createShaderMaterial2D(scope, { shader });
    let frame = capture();
    const { shadersReading, ...rest } = frame;
    assert.deepEqual([shadersReading, JSON.stringify(Object.keys(rest))], [true, before]);
    assert.equal('shader' in frame.commands[0], false);
    // The node rested without its shader; a program that became ready is asked for again.
    await shader.ready;
    frame = capture();
    assert.equal(frame.shaders[0].name, 'amount');
    assert.deepEqual(frame.commands[0].shader, { use: 0, row: 0 });
    assert.equal('time' in frame, false);
    assert.equal('shadersReading' in frame, false);
    // One that is wrong is not waited for.
    const wrong = createShader2D({
      name: 'wrong',
      fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return none; }'
    });
    node.material = createShaderMaterial2D(scope, { shader: wrong });
    assert.equal(capture().shadersReading, true);
    await wrong.ready;
    assert.equal(JSON.stringify(Object.keys(capture())), before);
    node.material = null;
    assert.equal(JSON.stringify(Object.keys(capture())), before);
  })
);

test(
  'values come from the material, then from each node on the way',
  scene(async stage => {
    const shader = await ready(amount),
      material = createShaderMaterial2D(scope, { shader, uniforms: { amount: 0.25 } });
    const group = new egret.Sprite(),
      inner = new egret.Sprite(),
      [a, b, c, d] = [bitmap(), bitmap(), bitmap(), bitmap()];
    stage.addChild(group);
    group.addChild(a);
    group.addChild(inner);
    inner.addChild(b);
    inner.addChild(c);
    stage.addChild(d);
    group.material = material;
    inner.setShaderParameter('amount', 1);
    c.setShaderParameter('tone', 0x0000ff);
    let frame = capture();
    const [ca, cb, cc, cd] = draws(frame).map(one => one.shader);
    assert.equal(cd, undefined);
    near(row(frame, ca), [1, 0, 0, 0.25]);
    near(row(frame, cb), [1, 0, 0, 1]);
    near(row(frame, cc), [0, 0, 1, 1]);
    // An unchanged scene gives the same commands; a value gives new ones and leaves the captured frame as it was.
    const again = capture();
    assert.ok(again.commands.every((one, i) => one === frame.commands[i]));
    material.uniforms.amount = 0.75;
    near(row(frame, ca), [1, 0, 0, 0.25]);
    frame = capture();
    near(row(frame, draws(frame)[0].shader), [1, 0, 0, 0.75]);
    // The nearest material wins, and a disposed one is as none.
    const other = createShaderMaterial2D(scope, { shader });
    inner.material = other;
    frame = capture();
    near(row(frame, draws(frame)[1].shader), [1, 0, 0, 1]);
    other.dispose();
    frame = capture();
    assert.equal(draws(frame)[1].shader, undefined);
  })
);

test(
  'neighbours with the same values share a row',
  scene(async stage => {
    const shader = await ready(amount),
      material = createShaderMaterial2D(scope, { shader });
    for (let i = 0; i < 4; i++) {
      const node = bitmap(i);
      node.material = material;
      node.setShaderParameter('amount', i >> 1);
      stage.addChild(node);
    }
    const frame = capture();
    assert.deepEqual(
      draws(frame).map(one => one.shader.row),
      [0, 0, 1, 1]
    );
    assert.equal(frame.shaderRows.length, 8);
  })
);

test(
  'a program that reads the local position gets the way back to the node with the material',
  scene(async stage => {
    const shader = await ready({
      name: 'local',
      fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return vec4(localPosition, time, 1.0); }'
    });
    const node = new egret.Sprite();
    node.x = 10;
    node.y = 20;
    node.scaleX = 2;
    node.addChild(bitmap(3, 4));
    node.material = createShaderMaterial2D(scope, { shader });
    stage.addChild(node);
    const frame = capture(),
      { local } = draws(frame)[0].shader;
    assert.deepEqual(local, { a: 0.5, b: -0, c: -0, d: 1, tx: -5, ty: -20 });
    assert.equal(frame.time, engine.clock.elapsedSeconds);
  })
);

test(
  'extra pictures are pages, and data apart from the same picture drawn',
  scene(async stage => {
    const image = lease.value.imageData;
    const shader = await ready({
      name: 'pictures',
      textures: { mask: { kind: 'data', wrap: 'repeat' }, glow: {} },
      fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color * texture(mask, uv).r + texture(glow, uv); }'
    });
    const node = bitmap();
    node.material = createShaderMaterial2D(scope, { shader, textures: { mask: image, glow: lease } });
    stage.addChild(node);
    const frame = capture();
    assert.equal(frame.pages.length, 2);
    const [mask, glow] = frame.shaderUses[0].pages;
    assert.equal(frame.pages[mask].encoding, 'data');
    assert.equal('encoding' in frame.pages[glow], false);
    assert.equal(frame.regions[0].pageIndex, glow, 'a picture drawn and read as colour is one page');
    assert.deepEqual(frame.shaders[0].textures[0], { name: 'mask', wrap: 'repeat', filter: 'linear', kind: 'data' });
  })
);

test(
  'filters open a group, and fade with their node',
  scene(async stage => {
    const wave = await ready({
      name: 'wave',
      uniforms: { height: { type: 'float', value: 3 } },
      fragment:
        'vec4 customFragment(vec4 color, vec2 uv) { return texture(source, uv + vec2(height * pixelSize.x, 0.0)); }'
    });
    const node = new egret.Sprite();
    node.addChild(bitmap(1, 1));
    node.addChild(bitmap(5, 5));
    node.alpha = 0.5;
    node.filters = [createShaderFilter2D(scope, { shader: wave, padding: 4 })];
    stage.addChild(node);
    const frame = capture(),
      [effect] = effects(frame);
    assert.equal(effect.shaders.length, 1);
    assert.equal(effect.shaders[0].padding, 4);
    near(row(frame, effect.shaders[0]), [3, 0, 0, 0]);
    assert.equal(frame.shaders[0].drawing, 'offscreen');
    assert.equal(draws(frame)[0].opacity, 1);
    assert.deepEqual(effect.colorMatrix.slice(15), [0, 0, 0, 0.5, 0]);
    // With another effect the filters are part of the same group.
    node.renderEffect = { blurRadius: 2 };
    assert.equal(effects(capture()).length, 1);
    assert.equal(effects(capture())[0].blurRadius, 2);
  })
);

test(
  'one simple filter on one picture needs no group',
  scene(async stage => {
    const shader = await ready(amount),
      filter = createShaderFilter2D(scope, { shader }),
      node = bitmap();
    node.filters = [filter];
    stage.addChild(node);
    let frame = capture();
    assert.equal(effects(frame).length, 0);
    assert.equal(frame.shaders[0].drawing, 'direct');
    assert.ok(draws(frame)[0].shader);
    filter.padding = 1;
    frame = capture();
    assert.equal(effects(frame).length, 1);
    filter.padding = 0;
    node.addChild?.(bitmap());
    const parent = new egret.Sprite();
    stage.addChild(parent);
    parent.addChild(node);
    parent.filters = [filter];
    assert.equal(effects(capture()).length, 1, 'a container is drawn first');
  })
);

test(
  'a clip above corners that move becomes the clip of a group',
  scene(async stage => {
    const shader = await ready({
      name: 'flag',
      reach: 6,
      grid: [4, 2],
      vertex: 'vec2 customVertex(vec2 position, vec2 uv) { return position + vec2(0.0, 6.0 * uv.x); }'
    });
    const node = bitmap();
    node.material = createShaderMaterial2D(scope, { shader });
    node.clipRect = { x: 0, y: 0, width: 4, height: 4 };
    stage.addChild(node);
    const frame = capture(),
      [effect] = effects(frame);
    assert.equal(effect.clips.length, 1);
    assert.equal(draws(frame)[0].clips.length, 0);
    assert.ok(draws(frame)[0].shader.local);
    assert.deepEqual([frame.shaders[0].reach, ...frame.shaders[0].grid], [6, 4, 2]);
    assert.match(frame.shaders[0].text('glsl').text, /s2d_fragment/);
    assert.match(frame.shaders[0].text('wgsl', 'vertex').text, /s2d_vertex/);
  })
);

const legacy = `precision mediump float;
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform float power;
uniform vec2 center;
void main() { gl_FragColor = texture2D(uSampler, vTextureCoord + center) * power; }`;
test(
  'a CustomFilter reads its uniforms for every frame',
  scene(async stage => {
    const uniforms = { power: 0.5, center: { x: 0.1, y: 0.2 } },
      filter = new CustomFilter('', legacy, uniforms),
      node = bitmap();
    assert.equal((await filter.ready).state, 'ready');
    node.filters = [filter];
    stage.addChild(node);
    let frame = capture();
    assert.equal(frame.shaders[0].drawing, 'direct');
    assert.deepEqual([frame.shaders[0].alpha, frame.shaders[0].appliesTint], ['premultiplied', true]);
    near(row(frame, draws(frame)[0].shader), [0.1, 0.2, 0.5, 0]);
    uniforms.center.x = 0.75;
    frame = capture();
    near(row(frame, draws(frame)[0].shader), [0.75, 0.2, 0.5, 0]);
    // In a group the picture was upside down, which is another program.
    const parent = new egret.Sprite();
    stage.addChild(parent);
    parent.addChild(node);
    const second = bitmap();
    parent.addChild(second);
    node.filters = null;
    parent.filters = [filter];
    frame = capture();
    assert.equal(frame.shaders[0].drawing, 'offscreen');
    assert.match(frame.shaders[0].text('glsl').text, /1\.0 - /);
    // A container of one picture was drawn as that picture.
    parent.removeChild(second);
    frame = capture();
    assert.equal(frame.shaders[0].drawing, 'direct');
  })
);

test(
  'a CustomFilter drawn straight counts over the whole image, as Egret 5 did, and reads its stored codes smoothly',
  scene(async stage => {
    const filter = new CustomFilter('', legacy, { power: 1, center: { x: 0, y: 0 } }),
      node = bitmap(),
      other = bitmap(20, 0),
      materialOf = (frame, i) => frame.materials[draws(frame)[i].materialIndex];
    await filter.ready;
    node.sourceRect = { x: 2, y: 4, width: 4, height: 2 };
    node.filters = [filter];
    stage.addChild(node);
    stage.addChild(other);
    let frame = capture();
    const { samplingDomain, filter: read, addressU, mipmapFilter } = materialOf(frame, 0);
    assert.deepEqual([samplingDomain, read, addressU, mipmapFilter], ['page', 'linear-srgb', 'clamp-to-edge', 'none']);
    assert.deepEqual(frame.regions[draws(frame)[0].regionIndex].packed, { x: 2, y: 4, width: 4, height: 2 });
    // Its neighbour without a filter is drawn as ever.
    assert.deepEqual([materialOf(frame, 1).samplingDomain, materialOf(frame, 1).filter], ['region', 'nearest']);
    // Hard dots that were asked for stay, and so do the colours and the blend of the object.
    node.sharedMaterial = egret.createSharedMaterial2D({ filter: 'nearest', light: [1, 0.5, 1, 1], blend: 'screen' });
    frame = capture();
    const kept = materialOf(frame, 0);
    assert.deepEqual([kept.samplingDomain, kept.filter, kept.blend, kept.light[1]], ['page', 'nearest', 'screen', 0.5]);
    // A picture that was packed into a page is a whole one to the game, and counts over itself.
    const packed = scope.use(
        await engine.assets.acquire(egret.createAssetRef(views, 'view'), { signal: scope.signal })
      ),
      small = new egret.Bitmap(packed);
    small.filters = [filter];
    stage.addChild(small);
    frame = capture();
    assert.deepEqual([materialOf(frame, 2).samplingDomain, materialOf(frame, 2).filter], ['region', 'linear-srgb']);
    stage.removeChild(small);
    // Without the filter the same object has its own material again.
    node.filters = null;
    assert.equal(materialOf(capture(), 0).samplingDomain, 'region');
  })
);

test(
  'a frame with a shader that reads the time is out of date once the clock has moved on, and not while it rests',
  scene(async stage => {
    const watch = engine.watchDisplayRevision(scope);
    const still = await ready(amount),
      moving = await ready({
        name: 'time',
        fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color * time; }'
      });
    const node = bitmap(),
      material = createShaderMaterial2D(scope, { shader: still });
    node.material = material;
    stage.addChild(node);
    capture();
    let before = watch.revision;
    assert.equal(watch.revision, before);
    material.uniforms.amount = 0.1;
    assert.notEqual(watch.revision, before);
    let seconds = 1;
    const tick = () => engine.advanceTime((seconds += 0.1));
    engine.advanceTime(seconds);
    node.material = createShaderMaterial2D(scope, { shader: moving });
    capture();
    before = watch.revision;
    // A paused game holds its clock: the same picture would be drawn again and again.
    assert.equal(watch.revision, before);
    tick();
    assert.notEqual(watch.revision, before);
    // A capture is not the frame that is shown, so one taken in between leaves that frame out of date.
    before = watch.revision;
    tick();
    capture();
    assert.notEqual(watch.revision, before);
    // The uniforms of an Egret 5 filter change without a call, beside a shader that reads the time as well.
    const filter = new CustomFilter('', legacy, { power: 1, center: { x: 0, y: 0 } }),
      beside = bitmap(20, 0);
    await filter.ready;
    beside.filters = [filter];
    stage.addChild(beside);
    capture();
    before = watch.revision;
    assert.equal(watch.revision, before);
    filter.uniforms.center.y = 0.25;
    assert.notEqual(watch.revision, before);
    stage.removeChild(beside);
    node.visible = false;
    capture();
    before = watch.revision;
    tick();
    assert.equal(watch.revision, before);
    node.visible = true;
    node.material = null;
    node.filters = [filter];
    capture();
    before = watch.revision;
    // This one does not read the time.
    tick();
    assert.equal(watch.revision, before);
    // A change is counted once, so the frame that is drawn for it is good.
    filter.uniforms.center.y = 0.5;
    const asked = watch.revision;
    assert.notEqual(asked, before);
    capture();
    assert.equal(watch.revision, asked);
    // As with the time, a capture in between shows nobody the value it takes: neither one of the stage, nor one of a
    // scene that is only prepared.
    filter.uniforms.center.y = 0.75;
    capture();
    assert.notEqual(watch.revision, asked);
    const place = stage.addChild(scope.use(new egret.Sprite())),
      ticket = engine.prepareDisplaySubtree(scope, place, scope.use(bitmap()));
    capture();
    before = watch.revision;
    filter.uniforms.center.y = 1;
    engine.capturePreparedDisplaySharedFrame(ticket, SIZE);
    assert.notEqual(watch.revision, before);
  })
);

test(
  'new source is used when the Hosts that drew the old one have compiled it',
  scene(async stage => {
    const shader = await ready(amount),
      node = bitmap();
    node.material = createShaderMaterial2D(scope, { shader });
    stage.addChild(node);
    const first = capture().shaders[0];
    const asked = [];
    let refuse = false;
    const gpu = {
      async prepareShaders2D(list) {
        asked.push(...list);
        for (const one of list)
          if (refuse)
            one.report(gpu, { stage: 'compile', target: 'glsl', log: 'no', line: one.text('glsl').lines.length });
          else one.compiled(gpu);
      }
    };
    first.compiled(gpu);
    const changed = amount.fragment.replace('color.a', '1.0');
    assert.equal((await shader.replaceSource({ fragment: changed })).state, 'ready');
    const second = capture().shaders[0];
    assert.equal(asked[0], second);
    assert.notEqual(second.id, first.id);
    refuse = true;
    const report = await shader.replaceSource({ fragment: changed.replace('1.0)', '0.5)') });
    assert.deepEqual([report.state, report.messages[0].code, report.messages[0].line], ['failed', 'DRIVER', 1]);
    assert.equal(capture().shaders[0], second);
    assert.equal((await shader.replaceSource({ fragment: 'nonsense' })).state, 'failed');
    assert.equal(capture().shaders[0], second);
    assert.equal(shader.state, 'ready');
  })
);

test('a failure is told to the engine once', async () => {
  const told = [];
  const own = await egret.createEngine({ host: host(), onDiagnostic: one => told.push(one) }),
    held = own.createScope();
  const shader = createShader2D({ name: 'broken', fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return x; }' });
  await shader.ready;
  const node = new egret.Sprite();
  node.graphics.beginFill(0xffffff);
  node.graphics.drawRect(0, 0, 4, 4);
  node.graphics.endFill();
  node.material = createShaderMaterial2D(held, { shader });
  own.stage.addChild(node);
  assert.equal(own.captureSharedFrame(SIZE).shaders, undefined);
  own.captureSharedFrame(SIZE);
  await new Promise(done => setTimeout(done));
  assert.deepEqual(
    told.map(one => one.code),
    ['SHADER2D_COMPILE_FAILED']
  );
  assert.match(told[0].cause.cause.message, /broken fragment:1:\d+: Nothing is named "x"/);
  await own.dispose();
});

test(
  'a captured frame keeps its parameters when they change after it',
  scene(async stage => {
    const shader = await ready(amount),
      material = createShaderMaterial2D(scope, { shader, uniforms: { amount: 0.25 } }),
      node = bitmap();
    stage.addChild(node);
    node.material = material;
    const frame = capture(),
      kept = [...frame.shaderRows];
    material.uniforms.amount = 0.5;
    node.setShaderParameter('amount', 0.75);
    const later = capture();
    assert.deepEqual([...frame.shaderRows], kept);
    // The color takes the first three numbers of the vector.
    assert.deepEqual([frame.shaderRows[3], later.shaderRows[3]], [0.25, 0.75]);
  })
);
