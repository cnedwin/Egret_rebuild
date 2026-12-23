// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { firstShotBrief, designedArt, playerMoments, designProblems, missingMoments } from '../server/game-design.mjs';
import { studioTask, studioEditTask, milestonePrompt } from '../server/game-studio.mjs';
import { modelDesignRequest, PARAMETRIC_MODEL_PROMPT } from '../server/parametric-model.mjs';
import { describePlaytest, sampleModelView } from '../server/playtest.mjs';
import { compositionLines } from '../server/model-check.mjs';

test('a short idea reaches the planning turn even when Wing puts detailed art instructions in a separate file', () => {
  const brief = '手机俯视，飞行的主角赶在涨潮前找灯塔。';
  const prompt = studioTask({ mode: '3d', splitGuides: true, brief });
  assert.ok(prompt.includes(brief));
  assert.match(prompt, /For a high view/);
  assert.match(prompt, /At phone size/);
  assert.match(prompt, /For motion/);
  assert.match(prompt, /【主角】/);
  assert.match(prompt, /【互动】/);
  assert.doesNotMatch(prompt, /For a threat/);
  assert.match(prompt, /\.wing\/studio\/art\.md/);
  const flat = studioTask({ brief: 'A side-scrolling train on a clock face', mode: '2d' });
  assert.match(flat, /For side play/);
  assert.match(flat, /sprite size/);
  assert.doesNotMatch(flat, /before modeling|m\.loft/);
  const edit = studioEditTask({ mode: '3d', request: '只改按钮标题' });
  assert.match(edit, /For a nonvisual edit leave the art untouched/);
  assert.doesNotMatch(edit, /put the lead and key interaction first/);
  // A step of the plan brings its pictures whatever words its card uses: it had been told to leave the art untouched.
  const step = studioEditTask({ mode: '3d', request: '搭建第 2 步：涨潮会赶人', step: true });
  assert.match(step, /This milestone brings art of its own/);
  assert.doesNotMatch(step, /leave the art untouched/);
  const visual = studioEditTask({ mode: '3d', request: '主角换身衣服，保留原来的造型风格' });
  assert.match(visual, /trace the live slot/);
  const abstract = studioTask({ mode: '3d', brief: '让积木滚到出口，不要怪物，不要俯视，用侧视。' });
  assert.match(abstract, /moving piece and its target/);
  assert.match(abstract, /For side play/);
  assert.doesNotMatch(abstract, /For a threat|For a high view/);
});

test('design data crosses fresh sessions and retries, respects edits and leaves unmarked projects alone', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-shot-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const save = text => fs.writeFileSync(path.join(dir, 'design.md'), text);
  assert.equal(firstShotBrief(dir), '');
  save('## 美术\n- flag：港旗\n');
  assert.equal(firstShotBrief(dir), '');
  save(
    '## 美术\n- buoy：【互动】退潮时露出红顶\n- `rider`：【主角】背后看，帆边透光\n- ignored：【主角】重复\n## 声音\n- music：【互动】秘密'
  );
  const shot = firstShotBrief(dir);
  assert.deepEqual(designedArt(dir), ['buoy', 'rider', 'ignored']);
  assert.deepEqual(
    JSON.parse(shot.split('\n')[1]).map(entry => entry.slot),
    ['rider', 'buoy']
  );
  assert.doesNotMatch(shot, /秘密|重复/);
  const plan = {
    milestones: [
      { title: '出发', systems: [] },
      { title: '入港', systems: [] }
    ]
  };
  for (const retry of [true, false]) {
    const turn = milestonePrompt(plan, 0, { journal: true, retry, shot });
    assert.ok(turn.includes(shot));
    assert.match(turn, /帆边透光/);
  }
  assert.ok(!milestonePrompt(plan, 1, { shot }).includes(shot));
  save('## Art\n|Slot|Description|\n|---|---|\n|rider|【主角】新造型' + '雪'.repeat(400) + '|');
  const next = firstShotBrief(dir);
  assert.match(next, /新造型/);
  assert.doesNotMatch(next, /帆边透光/);
  assert.equal(Array.from(JSON.parse(next.split('\n')[1])[0].description).length, 360);
});

test('the selected asset role wins and creator text never gets promoted to system instructions', () => {
  const text = 'A hero dodges a charging monster. REDACTED_TEST_TEXT';
  const { systemPrompt, userPrompt } = modelDesignRequest('enemy', text);
  assert.ok(systemPrompt.startsWith(PARAMETRIC_MODEL_PROMPT));
  assert.doesNotMatch(systemPrompt, /REDACTED_TEST_TEXT|For a lead/);
  assert.match(systemPrompt, /For a threat/);
  assert.equal(userPrompt, 'Design a 3D game asset for "enemy": ' + text);
  assert.match(modelDesignRequest('gate', 'isometric building').systemPrompt, /For a prop/);
  assert.doesNotMatch(modelDesignRequest('石头', '安静的山谷').systemPrompt, /For a threat|For motion/);
});

test('ordinary slot evidence separates loaded, pending and procedural holders from the high-quality pass', () => {
  const controller = {
    getStandIns: () => [{ slotId: 'sail', count: 2, thing: { url: 'never-read' } }],
    getModelStatus: () => ({ ready: ['hero'], pending: ['bell'] })
  };
  const document = {
    querySelectorAll: () => [{ width: 1096, height: 616, getBoundingClientRect: () => ({ width: 731, height: 411 }) }]
  };
  const page = { __wingController: controller, document };
  assert.equal(sampleModelView({}), null);
  const modelView = sampleModelView(page);
  assert.deepEqual(modelView, {
    ready: ['hero'],
    pending: ['bell'],
    standIns: ['sail'],
    count: 2,
    statusKnown: true,
    canvases: [{ css: [731, 411], buffer: [1096, 616] }]
  });
  const advice = compositionLines({ autoplay: { modelView }, composition: { skipped: 'no capture' } }).join('\n');
  assert.match(advice, /live binding/);
  assert.match(advice, /no capture/);
  assert.doesNotMatch(advice, /never-read/);
  delete controller.getStandIns;
  assert.equal(sampleModelView(page).count, 0);
});

test('one idea carries the camera, articulation and failure case to the code author without a questionnaire', t => {
  const brief = '做一个在潮线飞行、能用喙叼起贝壳的游戏。';
  const plan = studioTask({ mode: '3d', brief, splitGuides: true });
  assert.match(plan, /physical cause/);
  assert.match(plan, /support and an opening/);
  assert.match(plan, /【取景】.*【动作】.*【识别】/);
  assert.doesNotMatch(studioTask({ mode: '2d', brief }), /【取景】|Build the pose into the geometry/);
  const full = studioTask({ mode: '3d', brief });
  assert.match(full, /Match planted travel/);
  assert.match(full, /crossing and the loop seam/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-pose-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const note = '向下俯冲【取景】背后看见喙尖【动作】翼根先收【识别】喙不能埋进海面';
  fs.writeFileSync(path.join(dir, 'design.md'), '## 美术\n- diver：【主角】' + note);
  const shot = firstShotBrief(dir);
  assert.equal(JSON.parse(shot.split('\n')[1])[0].description, note);
  assert.match(shot, /Place the contact and pivots first/);
  const task = milestonePrompt({ milestones: [{ title: '潮线', systems: [] }] }, 0, { shot });
  assert.ok(task.includes(note));
});

test('one playable decision travels through planning and execution without adding art slots', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-moments-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const mode of ['2d', '3d']) {
    assert.match(studioTask({ mode, brief: '让灯塔引路' }), /【起手】.*【回应】.*【余韵】/);
  }
  assert.equal(playerMoments(dir), '');
  fs.writeFileSync(
    path.join(dir, 'design.md'),
    [
      '## Art',
      '- torch：【主角】渔火',
      '- 【回应】unrelated',
      '## Acceptance',
      '- 【余韵】水面留下一条航线',
      '- 【起手】选择一艘船',
      '- 【起手】duplicated',
      '- 【回应】灯亮起' + '浪'.repeat(330),
      '## Other',
      '- 【余韵】do not include'
    ].join('\n')
  );
  assert.equal(missingMoments(dir), '');
  const notes = playerMoments(dir);
  assert.match(notes, /选择一艘船.*灯亮起.*水面留下一条航线/);
  assert.doesNotMatch(notes, /unrelated|duplicated|do not include/);
  assert.ok(notes.length < 360);
  assert.ok(firstShotBrief(dir).includes(notes));
  assert.deepEqual(designedArt(dir), ['torch']);
});

test('only a new plan asks to complete missing player moments', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-missing-beat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'design.md'), '## 验收\n- 【起手】点一下\n- 【起手】再点一下\n- 【回应】月亮升起');
  assert.ok(!designProblems(dir).some(text => text.includes('【余韵】')));
  assert.match(missingMoments(dir), /【余韵】/);
});

test('the initial 2D brief budgets visible graphics even when the art guide is split', () => {
  const flat = studioTask({ mode: '2d', splitGuides: true, brief: 'A bakery' });
  assert.match(flat, /procedural 2D art/);
  assert.match(flat, /65,536 triangles/);
  assert.match(flat, /WebGL2 can exhaust geometry preparation earlier/);
  assert.doesNotMatch(studioTask({ mode: '3d', brief: 'A bakery' }), /procedural 2D art/);
});

test('the next playtest distinguishes capture and preparation failures without guessing the cause', () => {
  const captured = describePlaytest({ bootError: 'FRAME_BUDGET_EXCEEDED', shots: [] });
  assert.match(captured, /FRAME_BUDGET_EXCEEDED/);
  assert.match(captured, /Check nodes/);
  assert.doesNotMatch(captured, /Geometry preparation failed/);
  const rejected = describePlaytest({ errors: ['FRAME_RENDER_FAILED: Geometry preparation budget'], shots: [] });
  assert.match(rejected, /below the triangle cap/);
  assert.match(rejected, /Keep the engine limits/);
  const selfPlay = describePlaytest({ autoplay: { seconds: 2, errors: ['FRAME_BUDGET_EXCEEDED'] }, shots: [] });
  assert.match(selfPlay, /Frame capture failed/);
  const both = describePlaytest({
    errors: ['FRAME_BUDGET_EXCEEDED'],
    autoplay: { seconds: 0, bootError: 'Geometry preparation budget' },
    shots: []
  });
  assert.match(both, /Geometry preparation failed/);
  assert.match(both, /Frame capture failed/);
  assert.equal(both.split('Keep the engine limits').length, 2);
  assert.doesNotMatch(describePlaytest({ errors: ['Unsupported image'], shots: [] }), /heaviest visible layer/);
});

// The engine leaves such a frame out and goes on. Without this a playtest saw a picture that stood still and no reason.
test('a frame that the engine leaves out for holding too much is an error of the page', async t => {
  const names = ['window', '__WING_STANDALONE_EGRET__', 'Egret'],
    before = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  t.after(() =>
    names.forEach((name, i) =>
      before[i] ? Object.defineProperty(globalThis, name, before[i]) : Reflect.deleteProperty(globalThis, name)
    )
  );
  const page = { location: { search: '' }, addEventListener: () => {}, postMessage: () => {} };
  page.parent = page;
  page.__WING_INLINE_BOOT__ = { tuning: {}, slots: {}, tables: {}, layout: {} };
  let played;
  Object.assign(globalThis, {
    window: page,
    __WING_STANDALONE_EGRET__: true,
    Egret: {
      async play(options) {
        played = options;
        await options.setup({ keys: {}, pointer: {}, sfx: { play: () => {} }, time: 0 });
        return {};
      }
    }
  });
  const { wingPlay } = await import('../public/runtime/wing-sdk.mjs');
  const told = [];
  await wingPlay({ setup() {}, onWarning: warning => told.push(warning.code) });
  const { runtime } = page.__wingController;
  played.onWarning({ code: 'FRAME_IMAGES_NEAR_LIMIT', message: 'A frame holds 60 of 64 images.' });
  assert.deepEqual(runtime.errors, []);
  const cause = new Error('FRAME_BUDGET_EXCEEDED: The stage holds more than one frame takes.');
  played.onWarning({ code: 'FRAME_BUDGET_EXCEEDED', message: 'A frame held more shapes than a frame may.', cause });
  assert.deepEqual(runtime.errors, [cause.message]);
  assert.match(describePlaytest({ errors: runtime.errors, shots: [] }), /Frame capture failed/);
  assert.deepEqual([runtime.warnings.length, told], [2, ['FRAME_IMAGES_NEAR_LIMIT', 'FRAME_BUDGET_EXCEEDED']]);
});
