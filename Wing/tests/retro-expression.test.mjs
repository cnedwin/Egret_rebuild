// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { createBonesRig, createBonesPlayer } from '../public/runtime/egret-bones.mjs';
import { editRig } from '../server/retro-rig-edit.mjs';
import { retargetBonesAnimation } from '../server/bones-character.mjs';
import { readRetroRig, saveRetroRig } from '../server/retro-project.mjs';
import { exportPlayableHtml } from '../server/exporter.mjs';
import { decodePngToRgba } from '../server/atlas-baker.mjs';
import { expressionFixture } from './retro-expression-fixture.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

const visible = actor => actor.pose().draws.map(d => d.attachment);
test('expressions overlay local bone channels and attachments, then return to live keys and wardrobe', () => {
  const { document, atlasText } = expressionFixture();
  document.animations.idle.slots = { right: { attachment: [{ name: 'open' }] } };
  document.animations.idle.bones.mouth = { scalex: [{ value: 1.5 }] };
  document.events = { step: {} };
  document.animations.idle.events = [{ time: 0.1, name: 'step' }];
  const rig = createBonesRig(document, atlasText);
  const a = createBonesPlayer(rig),
    b = createBonesPlayer(rig);
  a.play('idle');
  b.play('idle');
  assert.equal(a.setAttachment('left', null), true);
  assert.equal(a.setExpression('blink', 0.2), true);
  assert.deepEqual(visible(a), ['face', 'closed', 'closed', 'rest']);
  assert.deepEqual(visible(b), ['face', 'open', 'open', 'rest']);
  assert.equal(a.update(0.1)[0].name, 'step');
  assert.equal(a.setExpression('bogus'), false);
  assert.equal(a.setExpression('smile', -1), false);
  assert.deepEqual(visible(a), ['face', 'closed', 'closed', 'rest']);
  a.update(0.1);
  assert.deepEqual(visible(a), ['face', 'open', 'rest']);
  assert.equal(a.setExpression('smile'), true);
  assert.deepEqual(visible(a), ['face', 'closed', 'closed', 'grin']);
  assert.equal(a.pose().bones[4].y, -21);
  assert.ok(Math.abs(a.pose().bones[4].scaleX - 1.68) < 1e-6);
  a.play('idle', { restart: true, mix: 0.3 });
  a.update(0.1);
  assert.equal(a.pose().bones[2].rotation, -12);
  assert.equal(a.setExpression(null), true);
  assert.equal(a.pose().bones[2].rotation, 0);
  assert.equal(a.pose().bones[4].y, -23);
  assert.equal(a.time, 0.1);
  a.dispose();
  assert.equal(a.setExpression('smile'), false);
});
test('invalid expressions are rejected and renamed bones stay bound without mutating undo state', () => {
  const { document, atlasText } = expressionFixture();
  for (const bad of [
    {},
    { url: 'x' },
    { bones: { ghost: { rotate: -10 } } },
    { bones: { head: { scaleX: 100 } } },
    { attachments: { left: 'ghost' } },
    { attachments: { missing: null } },
    { bones: { left: { x: Infinity } } }
  ]) {
    assert.throws(() => createBonesRig({ ...document, expressions: { bad } }, atlasText));
    assert.throws(() => editRig(document, { type: 'expression', name: 'bad', expression: bad }));
  }
  const renamed = editRig(document, { type: 'rename', bone: 'left', name: 'eye' });
  assert.equal(renamed.expressions.smile.bones.eye.rotate, -12);
  assert.equal(document.expressions.smile.bones.left.rotate, -12);
  const rig = createBonesRig(renamed, atlasText);
  assert.equal(rig.pose({ expression: 'smile' }).bones[2].rotation, -12);
  assert.throws(() => rig.pose({ expression: 'unknown' }));
  assert.throws(() =>
    editRig(document, { type: 'expression', name: '__proto__', expression: document.expressions.blink })
  );
});
test('retargeting checks source expressions with their own slots and leaves the destination face intact', () => {
  const { document: source, atlasText } = expressionFixture();
  const target = structuredClone(source);
  target.expressions = { wink: { attachments: { left: 'closed' } } };
  const args = { source, target, animation: 'idle', name: 'moved', atlasText };
  const before = structuredClone(args);
  const { document, qa } = retargetBonesAnimation(args);
  assert.equal(qa.passed, true);
  assert.deepEqual(args, before);
  assert.deepEqual(document.expressions, target.expressions);
  const pose = createBonesRig(document, atlasText).pose({ animation: 'moved', expression: 'wink', time: 0.5 });
  assert.equal(pose.bones[1].y, 3);
  assert.deepEqual(
    pose.draws.map(d => d.attachment),
    ['face', 'closed', 'open', 'rest']
  );
  source.expressions.blink.attachments.left = 'missing';
  assert.throws(() => retargetBonesAnimation(args), /unknown default skin attachment/);
});

function scaledChain(count, siblings = false) {
  const { document, atlasText } = expressionFixture();
  let parent = 'head';
  const bones = {};
  for (let i = 0; i < count; i++) {
    const name = 'link' + i;
    document.bones.push({ name, parent: siblings ? 'head' : parent });
    bones[name] = { scaleX: 8, scaleY: 8 };
    parent = name;
  }
  document.slots.find(s => s.name === 'mouth').bone = parent;
  document.expressions.large = { bones };
  return { document, atlasText };
}

test('expression scaling is bounded along one chain, not multiplied across siblings', () => {
  const { document, atlasText } = scaledChain(44);
  const { large } = document.expressions;
  assert.throws(() => createBonesRig(document, atlasText), /scale.*range/);
  delete document.expressions.large;
  assert.throws(() => editRig(document, { type: 'expression', name: 'large', expression: large }), /scale.*range/);
  const siblings = scaledChain(44, true);
  const rig = createBonesRig(siblings.document, siblings.atlasText);
  assert.ok(rig.pose({ expression: 'large' }).draws.every(d => d.positions.every(Number.isFinite)));
});

test('a later clip key can invalidate an overlay without disrupting the clock, wardrobe or next expression', () => {
  const { document, atlasText } = scaledChain(40);
  document.animations.idle.bones.head.scalex = [{}, { time: 0.5, value: 16 }, { time: 1, value: 1 }];
  const rig = createBonesRig(document, atlasText);
  assert.throws(() => rig.pose({ animation: 'idle', time: 0.5, expression: 'large' }), { code: 'EXPRESSION_OVERFLOW' });
  const actor = createBonesPlayer(rig);
  actor.play('idle');
  actor.setAttachment('left', null);
  assert.equal(actor.setExpression('large'), true);
  actor.update(0.5);
  const restored = actor.pose();
  assert.deepEqual(restored, rig.pose({ animation: 'idle', time: 0.5, attachments: { left: null } }));
  assert.equal(actor.time, 0.5);
  assert.equal(actor.setExpression('blink', 0.1), true);
  assert.equal(actor.setExpression('large'), false);
  assert.deepEqual(visible(actor), ['face', 'closed', 'closed', 'rest']);
  actor.update(0.1);
  assert.deepEqual(visible(actor), ['face', 'open', 'rest']);
  actor.update(0.4);
  assert.deepEqual(actor.pose(), rig.pose({ animation: 'idle', attachments: { left: null } }));
  assert.equal(actor.setExpression('smile'), true);
});

test('weighted meshes also reject an unsafe expression before replacing a timed overlay', () => {
  const { document, atlasText } = scaledChain(40);
  const tip = document.bones.length - 1;
  document.skins[0].attachments.mouth.rest = {
    type: 'mesh',
    uvs: [0, 0, 1, 0, 0, 1],
    triangles: [0, 1, 2],
    vertices: [1, tip, 0, 0, 1, 1, tip, 512, 0, 1, 1, tip, 0, 16, 1]
  };
  const rig = createBonesRig(document, atlasText);
  assert.throws(() => rig.pose({ expression: 'large' }), { code: 'EXPRESSION_OVERFLOW' });
  const actor = createBonesPlayer(rig);
  assert.equal(actor.setExpression('blink', 0.2), true);
  actor.update(0.1);
  assert.equal(actor.setExpression('large'), false);
  assert.deepEqual(visible(actor), ['face', 'closed', 'closed', 'rest']);
  actor.update(0.1);
  assert.deepEqual(visible(actor), ['face', 'open', 'open', 'rest']);
});

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-face-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = { dir, id: 'demo' };
  const { files, slot } = expressionFixture();
  fs.mkdirSync(path.join(dir, 'assets'));
  for (const [file, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), data);
  for (const [file, value] of Object.entries({
    'slots.json': { slots: [slot] },
    'wing.project.json': { id: 'demo', title: 'Face', mode: '2d', width: 320, height: 400, revision: 1 },
    'layout.json': { props: [], uiWidgets: [] },
    'tuning.json': { parameters: [] }
  }))
    fs.writeFileSync(path.join(dir, file), JSON.stringify(value));
  return project;
}
test('expression edits persist through the ordinary versioned rig save and deletion', async t => {
  const project = fixture(t);
  const workspace = { requireProject: () => project, ensureWritableTarget: () => project };
  const source = readRetroRig(project, 'face');
  const expression = { attachments: { left: 'closed' }, bones: { mouth: { rotate: 8 } } };
  const save = (version, command) =>
    saveRetroRig(
      workspace,
      'demo',
      { slotId: 'face', version, commands: [command], animations: source.document.animations },
      () => false
    );
  const saved = await save(source.version, { type: 'expression', expression, name: 'wink' });
  assert.deepEqual(saved.document.expressions.wink, expression);
  const remove = { type: 'removeExpression', name: 'wink' };
  await assert.rejects(save(source.version, remove));
  assert.deepEqual((await save(saved.version, remove)).document.expressions, source.document.expressions);
});

test('offline Wing game displays the queued smile, blink and restored neutral face independently', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to verify the offline game'
}, async t => {
  const { dir } = fixture(t);
  const wing = path.resolve(import.meta.dirname, '..');
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'game.mjs'), "import './src/main.ts';");
  fs.writeFileSync(
    path.join(dir, 'src/main.ts'),
    `import {wingPlay} from '/runtime/wing-sdk.mjs';
 await wingPlay({width:320,height:400,pauseButton:false,setup(game,wing) {
   const a=wing.slot2d('face',{x:80,y:200,width:112,height:128/1.15});
   const b=wing.slot2d('face',{x:240,y:200,width:112,height:128/1.15});
   const set=(name,seconds)=>wing.setExpression(a,name,seconds);
   const queued=set('smile');
   wing.setExpression(b,'blink');
   wing.setExpression(b,null);
   window.faceCheck={set,queued,ready:()=>wing.setSkin(a,'default')&&wing.setSkin(b,'default'),remove:()=>{game.remove(a);return set('smile')}};
 }});`
  );
  const html = await exportPlayableHtml({
    projectDir: dir,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs'),
    offlineApp: true
  });
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, html);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 400 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(file).href);
    await page
      .waitForFunction(() => window.faceCheck?.ready(), undefined, { timeout: 8000 })
      .catch(e => assert.fail(errors.join('|') || e.message));
    const shot = async () => {
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const { width, rgba } = decodePngToRgba(await page.screenshot());
      function ink(x, y, w, h) {
        let dark = 0;
        for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) if (rgba[(v * width + u) * 4] < 100) dark++;
        return dark;
      }
      const face = x => [
        ink(x - 34, 192, 24, 17) > 120,
        ink(x + 10, 192, 24, 17) > 120,
        ink(x - 22, 207, 44, 30) > 220
      ];
      assert.deepEqual(face(240), [true, true, false]);
      return face(80);
    };
    assert.equal(await page.evaluate(() => window.faceCheck.queued), false);
    assert.deepEqual(await shot(), [false, false, true]);
    assert.equal(await page.evaluate(() => window.faceCheck.set('blink')), true);
    assert.deepEqual(await shot(), [false, false, false]);
    assert.equal(await page.evaluate(() => window.faceCheck.set(null)), true);
    assert.deepEqual(await shot(), [true, true, false]);
    assert.equal(await page.evaluate(() => window.faceCheck.remove()), false);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
