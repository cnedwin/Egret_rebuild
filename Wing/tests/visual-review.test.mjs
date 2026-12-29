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
  motionSheet,
  stoodStillFor,
  takePicture
} from '../server/playtest.mjs';
import { actionStudy } from '../server/action-study.mjs';
import { reviewPrompt, recheckPrompt, recheckPictures } from '../server/game-review.mjs';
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

test('the most urgent framing hint travels with its picture to the builder, milestones and independent reviewer', t => {
  const first = withAnchor({ x: 0.984 }),
    second = withAnchor({ x: 0.973 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-hint-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const png = stripes(255, 255);
  const clipped = reviewed(first, second, png);
  clipped.file = path.join(dir, clipped.name);
  fs.writeFileSync(clipped.file, png);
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
    assert.equal(readFrame().activeScene, 'harbour');
    globalThis.window.__wingController.runtime.latestState = {
      ...globalThis.window.__wingController.runtime.latestState,
      winner: 2
    };
    assert.equal(readFrame().state.winner, 2);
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

test('the reviewer sees prior pixels without losing motion, phone or composition evidence', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-duel-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const capture = (n, state = frame, name = shot.name) => {
    const file = path.join(dir, n + '-' + name);
    const png = stripes(20 + n, 185);
    fs.writeFileSync(file, png);
    return reviewShot({ ...shot, name, file }, png, state, state);
  };
  const old = capture(1);
  const current = capture(2);
  const phone = capture(3, frame, '9-phone.png');
  const required = ['8-motion.png', '8-motion-focus.png', '6-models.png', '5-style.png', '4-autoplay.png'].map(
    name => ({ name })
  );
  const seen = { shots: [...required, current, phone, { name: '5-scene-1.png' }], composition: { shot: current } };
  const get = source => recheckPictures(seen, { shots: [source, capture(8, frame, '9-phone.png')] });
  const pictures = get(old);
  assert.equal(pictures.length, 8);
  assert.ok([...required, current, phone].every(p => pictures.includes(p)));
  assert.equal(pictures.at(-1).file, old.file);
  const prompt = recheckPrompt({ seen, pictures, names: pictures.map(p => p.name) });
  assert.ok(prompt.includes('BEFORE picture ' + (pictures.indexOf(current) + 1) + ' — same sampled camera and frame'));
  assert.match(prompt, /prior-10-composition/);
  assert.match(prompt, /Report new losses/);
  assert.equal(seen.shots.length, 8);
  const opening = capture(10, frame, '1-opening.png');
  const full = { ...seen, shots: [...required, current, phone, opening] };
  const protectedSet = recheckPictures(full, { shots: [old] }, '【起手】');
  assert.equal(protectedSet.length, 8);
  assert.ok(protectedSet.includes(opening));
  assert.ok(protectedSet.every(p => !p.reference));
  const compare = prior => recheckPictures({ shots: [current] }, { shots: [prior] });
  assert.match(compare(capture(4, { ...frame, tick: 77 })).at(-1).says, /same scene only/);
  for (const patch of [{ quality: 'low' }, { seed: 91 }, { state: { scene: 'menu' } }, { error: 'failed' }])
    assert.deepEqual(compare(capture(5, { ...frame, ...patch })), [current]);
  assert.deepEqual(compare(current), [current]);
  fs.writeFileSync(old.file, normal);
  assert.deepEqual(compare(old), [current]);
  fs.unlinkSync(old.file);
  assert.deepEqual(compare(old), [current]);
  fs.writeFileSync(current.file, normal);
  assert.deepEqual(compare(capture(8)), []);
  assert.match(reviewPrompt({ seen: { shots: [current] } }), /missing or overwritten/);
  fs.unlinkSync(current.file);
  assert.deepEqual(compare(old), []);
});

test('two earlier pictures fit the 2D review and never replace their current counterparts', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-pair-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const names = ['1-opening.png', '2-playing.png', '3-later.png', '9-phone.png'];
  const state = { ...frame, mode: '2d', view: { ...frame.view, camera: [0, 0] } };
  const make = n => ({
    shots: names.map(name => {
      const file = path.join(dir, n + '-' + name);
      const png = stripes(45 + n, 200);
      fs.writeFileSync(file, png);
      return reviewShot({ name, file }, png, state, state);
    })
  });
  const current = make(2);
  const result = recheckPictures(current, make(1));
  assert.equal(result.length, 6);
  assert.equal(result.filter(p => p.reference).length, 2);
  for (const p of result.filter(p => p.reference)) {
    const at = Number(p.says.match(/picture (\d+)/)[1]) - 1;
    assert.equal(p.name, 'prior-' + result[at].name);
  }
});

test('a slow game stands still for its picture once it shows something new, and any other goes on', async t => {
  const names = ['window', 'document', 'requestAnimationFrame'];
  const previous = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  t.after(() => {
    for (const [name, was] of previous) {
      if (was) Object.defineProperty(globalThis, name, was);
      else delete globalThis[name];
    }
  });
  /** Takes one picture of a page whose loop makes `frames`, one of them at a time, and tells how it stood meanwhile. */
  async function pictured({ drawn = [], frames = [{ frames: 1 }], splash = 0, state = 'running', fails, view, next }) {
    const world = { view, renderer: { info: { frame: 3 } } };
    const loop = {
      state,
      at: { frames: 5, steps: 5, skipped: 0, seconds: 2 },
      snapshot: () => ({ ...loop.at }),
      stop: () => void (loop.state = 'idle'),
      start: () => void (loop.state = 'running')
    };
    let passed = 0;
    globalThis.window = {
      ...(drawn ? { __wingDrawn: drawn } : {}),
      __wingController: { runtime: { rawGame: { browser: { loop }, ...(view ? { app: world } : {}) } } }
    };
    globalThis.document = { getElementById: () => (passed < splash ? {} : null) };
    globalThis.requestAnimationFrame = work =>
      setImmediate(() => {
        const { world: deep = 0, ...flat } = frames[passed % frames.length];
        for (const [key, more] of Object.entries({ seconds: 0.05, ...flat })) loop.at[key] += more;
        world.renderer.info.frame += deep;
        passed++;
        work();
      });
    const seen = {};
    const page = {
      evaluate: async (work, given) => work(given),
      async screenshot(options) {
        Object.assign(seen, { state: loop.state, passed, options, still: view?.paused });
        await new Promise(resolve => setTimeout(resolve, 20));
        if (fails) throw new Error('no picture');
        return normal;
      }
    };
    const picture = await takePicture(page, { type: 'png' }).catch(error => error);
    assert.deepEqual(seen.options, { type: 'png' });
    const counted = globalThis.window.__wingDrawn?.length;
    const stood = stoodStillFor(page);
    if (next) {
      next();
      await takePicture(page, { type: 'png' });
    }
    return { ...seen, picture, after: loop.state, counted, stood, stoodAfter: stoodStillFor(page) };
  }
  const now = performance.now();
  const quick = Array.from({ length: 20 }, (_, at) => now + at);
  // Slow: it stops after a new frame, not on the one the picture before it showed, and goes on after.
  const slow = await pictured({ drawn: quick.slice(0, 3) });
  assert.deepEqual([slow.state, slow.passed, slow.after, slow.counted], ['idle', 1, 'running', 0]);
  assert.equal(slow.picture, normal);
  // The time that it stands still is none of the time that it has to play.
  assert.ok(slow.stood >= 15, String(slow.stood));
  // The twentieth last frame is more than a second old.
  assert.equal((await pictured({ drawn: quick.map(at => at - 5000) })).state, 'idle');
  // The stage's start screen goes first.
  assert.equal((await pictured({ splash: 4 })).passed, 4);
  // The first frame after the picture before takes none of the game's time and shows the same again.
  const again = { steps: 1, frames: 1, seconds: 0 };
  assert.equal((await pictured({ frames: [again, { steps: 1, frames: 1 }] })).passed, 2);
  // One that stands still by itself draws nothing new. One whose frames are held back will.
  assert.equal((await pictured({ frames: [{ steps: 1 }] })).passed, 2);
  const held = [{ steps: 1, skipped: 1 }, { steps: 1, skipped: 1 }, { steps: 1, skipped: 1 }, { frames: 1 }];
  assert.equal((await pictured({ frames: held })).passed, 4);
  // A picture that fails leaves the game going.
  const view = { paused: false };
  const failed = await pictured({ fails: true, view, frames: [{ frames: 1, world: 1 }] });
  assert.deepEqual([failed.state, failed.after, failed.picture.message], ['idle', 'running', 'no picture']);
  // The world of a 3D game draws by a loop of its own. It stands still as well once it has drawn, and goes on after.
  assert.deepEqual([failed.still, view.paused, failed.passed], [true, false, 1]);
  const step = { steps: 1, frames: 1 };
  assert.equal((await pictured({ view, frames: [step, step, { ...step, world: 1 }] })).passed, 3);
  // It sits out the frames that come late, and is not waited for without end. One that its game holds stays held.
  assert.equal((await pictured({ view, frames: [step] })).passed, 8);
  view.paused = true;
  assert.equal((await pictured({ view })).passed, 1);
  assert.equal(view.paused, true);
  // So does one that its game holds after a picture. The pauses of a page add up.
  view.paused = false;
  const twice = await pictured({ view, frames: [{ ...step, world: 1 }], next: () => void (view.paused = true) });
  assert.equal(view.paused, true);
  assert.ok(twice.stoodAfter >= twice.stood + 15, `${twice.stood}, ${twice.stoodAfter}`);
  // A quick game, one that rests already and a page nobody counts are pictured as they are.
  for (const [given, state] of [
    [{ drawn: quick }, 'running'],
    [{ state: 'idle' }, 'idle'],
    [{ drawn: null }, 'running']
  ]) {
    const left = await pictured(given);
    assert.deepEqual([left.state, left.after, left.passed, left.stood], [state, state, 0, 0]);
  }
});

test('a scene switch, different winner or runtime error rules out an exact comparison', () => {
  const initial = { ...frame, activeScene: 'duel', state: { ...frame.state, winner: 1 } };
  const old = reviewed(initial);
  for (const next of [
    { ...initial, activeScene: 'docks' },
    { ...initial, state: { ...initial.state, winner: 2 } },
    { ...initial, error: 'asset error' }
  ]) {
    const mixed = reviewed(initial, next);
    assert.equal(mixed.visual.key ?? null, null);
    const fresh = reviewed(next);
    linkVisualRetest({ shots: [fresh] }, { shots: [old] });
    assert.notEqual(fresh.visual.comparison, 'matched');
  }
});
