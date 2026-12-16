// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decodePngToRgba, encodeRgbaToPng } from '../server/atlas-baker.mjs';
import {
  captureComposition,
  describeLook,
  describePlaytest,
  linkVisualRetest,
  motionSheet
} from '../server/playtest.mjs';
import { actionStudy } from '../server/action-study.mjs';
import { reviewPrompt, recheckPrompt } from '../server/game-review.mjs';
import { readFrame, reviewShot } from '../server/visual-review.mjs';

function stripes(lo, hi) {
  const rgba = Buffer.alloc(128 * 72 * 4, 255);
  for (let i = 0; i < 128 * 72; i++) {
    const value = i % 128 < 64 ? lo : hi;
    rgba.fill(value, 4 * i, 4 * i + 3);
  }
  return encodeRgbaToPng(128, 72, rgba);
}

const shot = { name: '10-composition.png', says: 'high quality' };
const anchor = { id: 'hero', slot: 'coat-1', source: 'coat', role: 'player', x: 0.5, y: 0.4 };
const frame = {
  mode: '3d',
  quality: 'high',
  ready: ['coat'],
  pending: [],
  drawn: true,
  state: { scene: 'arena', bossId: 'bell', frame: 56 },
  view: {
    width: 128,
    height: 72,
    left: 0,
    top: 0,
    right: 128,
    bottom: 72,
    camera: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    anchors: [anchor]
  }
};
const withAnchor = patch => ({ ...frame, view: { ...frame.view, anchors: [{ ...anchor, ...patch }] } });
const normal = stripes(35, 210);
function reviewed(before = frame, after = before, png = normal) {
  return reviewShot(shot, png, before, after);
}
test('the high-quality shot credits only stable projected replacement anchors and remains distinct from a load receipt', async t => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-framing-'));
  t.after(() => fs.rmSync(outDir, { recursive: true, force: true }));
  let closed = 0;
  async function capture(before, after) {
    const observations = ['', before, after];
    const page = {
      setDefaultTimeout() {},
      on() {},
      async goto() {},
      async waitForFunction() {},
      async waitForTimeout() {},
      async evaluate() {
        return observations.shift();
      },
      async screenshot() {
        return normal;
      },
      async close() {
        closed++;
      }
    };
    return captureComposition(
      { newPage: async () => page },
      { url: 'http://localhost/stage.html?project=studio', outDir, expectedSlots: ['coat'] }
    );
  }
  const result = await capture(frame, frame);
  assert.deepEqual(result.projected, ['coat']);
  assert.deepEqual(result.ready, ['coat']);
  const outside = withAnchor({ x: 1.17 });
  const missed = await capture(outside, outside);
  assert.deepEqual(missed.projected, []);
  assert.deepEqual(missed.ready, ['coat']);
  assert.match(missed.shot.says, /hero.*outside/i);
  assert.deepEqual((await capture(frame, withAnchor({ source: 'other' }))).projected, []);
  assert.deepEqual((await capture(frame, withAnchor({ id: 'different' }))).projected, []);
  assert.deepEqual((await capture(frame, outside)).projected, []);
  assert.equal(closed, 5);
});

test('readFrame samples only bounded actor coordinates and the actual canvas inside a letterboxed stage', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    const boxes = [
      {
        id: 'hero',
        role: 'player',
        kind: 'slot3d',
        slotId: 'coat-1',
        replacementSlotId: 'coat',
        cx: 30,
        cy: 26,
        label: 'private caption',
        source: 'private path'
      },
      { id: 'background', role: 'prop', slotId: 'mountain', cx: 61, cy: 10 },
      { id: 'invalid', role: 'player', cx: NaN, cy: 33 }
    ];
    const game = {
      app: { quality: 'high', renderer: { info: { triangles: 12 } } },
      canvas: { getBoundingClientRect: () => ({ left: 20, top: 10, width: 80, height: 52 }) },
      camera: { node: { viewProjectionMatrix: frame.view.camera } }
    };
    globalThis.window = {
      innerWidth: 128,
      innerHeight: 72,
      __wingController: {
        runtime: { mode: '3d', rawGame: game, latestState: { ...frame.state, private: 'private' } },
        getModelStatus: () => ({ ready: ['coat'] }),
        getEntityScreenBoxes: () => boxes
      }
    };
    const sample = readFrame({ targets: ['coat'] });
    assert.equal(sample.state.private, undefined);
    assert.equal(sample.view.anchors.length, 1);
    assert.equal(sample.view.anchors[0].x, 30 / 80);
    assert.equal(sample.view.anchors[0].y, 0.5);
    assert.equal(sample.view.anchors[0].source, 'coat');
    boxes.unshift(
      ...Array.from({ length: 50 }, (_, i) => ({
        id: 'rock-' + i,
        slotId: 'rock-' + i,
        replacementSlotId: 'rock',
        role: 'prop',
        cx: 5,
        cy: 5
      }))
    );
    const crowded = readFrame({ targets: ['coat'] });
    assert.equal(crowded.view.anchors.length, 48);
    assert.equal(crowded.view.anchors[0].id, 'hero');
    boxes.push({ id: 'wave', role: 'enemy', slotId: 'fin', cx: 21, cy: 18 });
    const chase = readFrame({ followActors: true });
    assert.deepEqual(
      chase.view.anchors.map(a => a.id),
      ['hero', 'wave']
    );
    assert.doesNotMatch(JSON.stringify(reviewed(sample)), /private/);
    assert.equal(reviewed(sample, sample, stripes(5, 230)).visual.tone.low, 5);
    // Excluding the dark frame around a plain white stage avoids a misleading range.
    const bars = Buffer.alloc(128 * 72 * 4, 0);
    for (let y = 10; y < 62; y++) bars.fill(255, (128 * y + 20) * 4, (128 * y + 100) * 4);
    const measured = reviewed(sample, sample, encodeRgbaToPng(128, 72, bars));
    assert.equal(measured.visual.tone.low, 255);
    assert.equal(measured.visual.tone.white, 100);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  }
});

test('the most urgent framing hint travels with its picture to the builder, milestones and independent reviewer', () => {
  const first = withAnchor({ x: 0.984 }),
    second = withAnchor({ x: 0.973 });
  const clipped = reviewed(first, second, stripes(255, 255));
  const report = { shots: [clipped], composition: { shot: clipped } };
  for (const prompt of [describeLook(report), describePlaytest(report), reviewPrompt({ seen: report })]) {
    assert.match(prompt, /hero.*edge/i);
    assert.match(prompt, /anchor/i);
    assert.match(prompt, /recheck|recapture/i);
  }
  assert.equal(reviewed(frame).visual.priority, undefined);
  assert.match(reviewed(frame, frame, stripes(250, 255)).says, /near.white/i);
  assert.match(reviewed(frame, frame, stripes(0, 2)).says, /near.black/i);
  assert.match(reviewed(frame, frame, stripes(112, 116)).says, /contrast/i);
  assert.equal(reviewed(first, frame).visual.priority, undefined);
  assert.equal(reviewed(first, withAnchor({ x: 1.01 })).visual.priority, undefined);
  assert.equal(reviewed(first, withAnchor({ x: 0.01 })).visual.priority, undefined);
  assert.equal(reviewed(first, { ...first, state: { scene: 'other' } }).visual.priority, undefined);
  assert.equal(reviewed(frame, frame, Buffer.alloc(0)).visual.tone, null);
});

test('retests compare tone only across matching sampled views and game ticks', () => {
  const old = reviewed(frame, frame, stripes(30, 220));
  const compare = next => {
    const current = { shots: [next] };
    linkVisualRetest(current, { shots: [old] });
    return current.shots[0];
  };
  const same = compare(reviewed());
  assert.equal(same.visual.comparison, 'matched');
  assert.match(same.says, /30.*220/);
  for (const next of [
    { ...frame, state: { ...frame.state, bossId: 'other' } },
    { ...frame, state: { ...frame.state, frame: 57 } },
    { ...frame, state: { ...frame.state, frame: undefined } },
    { ...frame, quality: 'low' },
    { ...frame, view: { ...frame.view, camera: frame.view.camera.map(n => n + 1) } },
    { ...frame, view: { ...frame.view, camera: null } },
    { ...frame, view: { ...frame.view, left: 4 } }
  ]) {
    assert.equal(compare(reviewed(next)).visual.comparison, 'unmatched');
  }
  assert.equal(
    compare(reviewed(frame, { ...frame, state: { ...frame.state, frame: 57 } })).visual.comparison,
    'unmatched'
  );
  assert.doesNotThrow(() => linkVisualRetest({}, null));
});

test('fixed runtime tick alone cannot pair two different simulation steps or outcomes', () => {
  const observed = { ...frame, tick: 72 };
  const prior = reviewed(observed);
  for (const patch of [{ frame: 140 }, { outcome: 'lost' }, { gameOver: true }, { winner: 'p2' }]) {
    const changed = { ...observed, state: { ...frame.state, ...patch } };
    const next = reviewed(changed);
    linkVisualRetest({ shots: [next] }, { shots: [prior] });
    assert.equal(next.visual.comparison, 'unmatched');
    assert.equal(reviewed(observed, changed).visual.key ?? null, null);
  }
});

// The stage itself must project the replacement, including a model inherited from the slot of its kind.
test('a real 3D stage locates a shared replacement inside and outside the camera', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium'
}, async () => {
  const { createWingServer } = await import('../server/index.mjs');
  const { compileParametricModel } = await import('../server/parametric-model.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-review-'));
  const previous = process.env.EGRET_WING_HOME;
  let app;
  try {
    process.env.EGRET_WING_HOME = home;
    const gamesRoot = path.join(home, 'games');
    const id = 'portrait';
    const dir = path.join(gamesRoot, id);
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    const save = (file, data) => fs.writeFileSync(path.join(dir, file), JSON.stringify(data));
    save('wing.project.json', { id, title: id, mode: '3d', width: 960, height: 540, revision: 1 });
    save('slots.json', { slots: [{ id: 'coat', kind: 'model3d', url: '/games-live/portrait/assets/coat.glb' }] });
    const { glb } = compileParametricModel(
      JSON.stringify({ parts: [{ shape: 'box', name: 'vest', scale: [1, 2, 1], pos: [0, 0, 0], color: '#dc7756' }] })
    );
    fs.writeFileSync(path.join(dir, 'assets', 'coat.glb'), glb);
    fs.writeFileSync(
      path.join(dir, 'game.mjs'),
      `import {wingPlay3d} from '/runtime/wing-sdk.mjs';
     await wingPlay3d({
       width:960,height:540,setup(game,wing){
         game.box(2,.1,2,0x9caaaf,{x:0,y:-.7,z:0});
         const number=1;
         wing.slot3d('coat-'+number,{id:'hero',role:'player',x:location.search.includes('outside')?100:0,y:0,z:0});
         wing.state({scene:'field'});
       }
     });`
    );
    app = await createWingServer({ gamesRoot, port: 0 });
    const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
    const { reviewComposition } = await import('../server/playtest.mjs');
    const capture = suffix =>
      reviewComposition({
        url: previewOrigin + '/stage.html?project=' + id + suffix,
        outDir: home,
        expectedSlots: ['coat']
      });
    const inside = await capture('');
    assert.deepEqual(inside.ready, ['coat'], inside.skipped);
    assert.deepEqual(inside.projected, ['coat']);
    assert.ok(inside.shot.visual.tone);
    const out = await capture('&outside=1');
    assert.deepEqual(out.ready, ['coat'], out.skipped);
    assert.deepEqual(out.projected, []);
    assert.match(out.shot.says, /hero.*outside/);
  } finally {
    await app?.close();
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

function chaseFrames() {
  return [0.1, 0.29, 0.72, 0.95].map((x, at) => {
    const sample = { ...withAnchor({ x }), tick: at * 6 };
    sample.view.camera = [...sample.view.camera];
    sample.view.camera[12] += at;
    return { before: sample, after: { ...sample, tick: sample.tick + 1 } };
  });
}

test('four ordinary pictures supply one ordered action strip and the same evidence to both reviews', t => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-action-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const pictures = [1, 2, 3, 4].map(i => stripes(i, 100 + i));
  const motion = motionSheet(pictures, path.join(out, '8-motion.png'), chaseFrames());
  const { actionShot } = motion;
  const { width, height, rgba } = decodePngToRgba(fs.readFileSync(actionShot.file));
  assert.equal(width % 4, 0);
  const centers = pictures.map(
    (_, i) => rgba[(Math.floor(height / 2) * width + Math.floor(((i + 0.5) * width) / 4)) * 4]
  );
  assert.deepEqual(centers, [1, 2, 103, 104]);
  assert.match(actionShot.says, /Rows: hero.*changed.*advanced.*0–1/);
  const report = { shots: [{ name: '8-motion.png' }, actionShot], autoplay: { actionShot } };
  for (const lines of [describePlaytest(report), reviewPrompt({ seen: report }), recheckPrompt({ seen: report })]) {
    assert.match(lines, /8-motion-focus\.png/);
    assert.match(lines, /weight at contact/);
    assert.match(lines, /safe response/);
  }
  report.shots.pop();
  assert.match(reviewPrompt({ seen: report }), /No comparable tracked/);
  const repeated = motionSheet(pictures, path.join(out, 'flat.png'));
  assert.equal(repeated.actionShot, undefined);
  assert.deepEqual(fs.readFileSync(motion.file), fs.readFileSync(repeated.file));
});

test('moving anchors, cuts, absent frames and asset changes cannot fabricate an actor strip', () => {
  const images = Array.from({ length: 4 }, () => decodePngToRgba(normal));
  for (const patch of [
    null,
    { ...frame, mode: '2d' },
    { ...frame, pending: ['coat'] },
    { ...frame, ready: [] },
    { ...frame, state: { scene: 'elsewhere' } },
    { ...frame, drawn: false },
    { ...frame, view: { ...frame.view, anchors: [anchor, anchor] } },
    withAnchor({ x: -0.01 }),
    withAnchor({ x: 0.95 }),
    withAnchor({ id: 'other' }),
    withAnchor({ source: '' })
  ]) {
    const pairs = chaseFrames();
    pairs[0].after = patch;
    assert.equal(actionStudy(images, pairs), null);
  }
  assert.equal(actionStudy(images.slice(0, 3), chaseFrames()), null);
  const stopped = Array.from({ length: 4 }, () => chaseFrames()[0]);
  assert.equal(actionStudy(images, stopped).time, 'unconfirmed');
  const offset = chaseFrames();
  for (const pair of offset) {
    Object.assign(pair.before.view, { width: 64, height: 36, top: 8, bottom: 28, left: 15, right: 49 });
  }
  for (const pic of images) {
    for (let y = 0; y < pic.height; y++)
      for (let x = 0; x < pic.width; x++) {
        if (x < 30 || x >= 98 || y < 16 || y >= 56) pic.rgba[(y * pic.width + x) * 4] = 250;
      }
  }
  const strip = decodePngToRgba(actionStudy(images, offset).png);
  assert.ok(!strip.rgba.some((value, i) => i % 4 === 0 && value === 250));
});

test('camera travel and root translation alone cannot account for movement inside a code-built figure', () => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const matrix = () => [...frame.view.camera];
  const limb = { matrix: matrix(), children: [], geometry: { drawCount: 48 } };
  const root = { name: 'model3d:bird', matrix: matrix(), children: [limb] };
  const holder = { slotId: 'bird', count: 1, thing: { node: root } };
  const camera = matrix();
  const game = {
    app: { renderer: { info: { triangles: 16 } } },
    canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 128, height: 72 }) },
    camera: { node: { viewProjectionMatrix: camera } }
  };
  try {
    globalThis.window = {
      innerWidth: 128,
      innerHeight: 72,
      __wingController: {
        runtime: { mode: '3d', rawGame: game },
        getStandIns: () => [holder],
        getEntityScreenBoxes: () => [{ slotId: 'bird', id: 'hero', role: 'player', cx: 60, cy: 42 }]
      }
    };
    const read = () => readFrame({ followActors: true });
    const samples = Array.from({ length: 4 }, (_, i) => {
      root.matrix[12] = i * 3;
      camera[12] = -i;
      return { before: read(), after: read() };
    });
    const study = () =>
      actionStudy(
        samples.map(() => decodePngToRgba(normal)),
        samples
      );
    assert.equal(study().camera, 'changed');
    assert.deepEqual(study().joints, ['no sampled change']);
    limb.matrix[13] = 0.35;
    samples[3] = { before: read(), after: read() };
    assert.deepEqual(study().joints, ['changed']);
    holder.count = 2;
    samples[3].after = read();
    assert.deepEqual(study().joints, ['unknown']);
    holder.count = 1;
    // A scene change can reuse the same hero and projection before the HUD reports the cut.
    globalThis.window.__wingController.wing = { scenes: { current: 'harbour' } };
    samples[3].after = read();
    assert.equal(study(), null);
    root.children = [limb, ...Array(255).fill({ visible: false })];
    assert.equal(read().view.anchors[0].pose, undefined);
    root.children = Array(259).fill(limb);
    assert.equal(read().view.anchors[0].pose, undefined);
    assert.equal(readFrame().view.anchors[0].pose, undefined);
  } finally {
    if (prior) Object.defineProperty(globalThis, 'window', prior);
    else delete globalThis.window;
  }
});
