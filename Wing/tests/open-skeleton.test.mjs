// SPDX-License-Identifier: Apache-2.0
// The skeleton `open`, which a game of no kind Wing knows starts from. A copy of it for a stage held across and one for
// a stage held upright each keep to the engine's declarations and bundle; its rules run apart from the engine; and each
// copy is played from its title to a result and back on the real engine, in the mini-game sandbox, without a browser.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { checkProjectEngineUse } from '../server/engine-check.mjs';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { copySkeleton } from '../server/game-studio.mjs';
import { bundleModularTsProject, ensureTsToolingFiles } from '../server/ts-modular.mjs';
import { verifyWeappBundleInJsvmSandbox } from '../server/weapp-adapter.mjs';
import { isolateWingHome } from './wing-home.mjs';

isolateWingHome();

const wingDir = path.resolve(import.meta.dirname, '..');

/** The two stages Wing makes a 2D game for. */
const STAGES = {
  across: { width: 960, height: 540, aspect: '16:9' },
  upright: { width: 450, height: 800, aspect: '9:16' }
};

/** A copy of the skeleton for a stage in a folder of the test's own, and what its `skeleton.json` says of it. */
function openGame(t, { width, height }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-open-skeleton-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const said = copySkeleton(dir, 'open', { width, height });
  return { dir, said, read: file => fs.readFileSync(path.join(dir, file), 'utf8') };
}

for (const [held, stage] of Object.entries(STAGES)) {
  test(`the open skeleton, sized to a stage held ${held}, keeps to the engine's declarations and bundles`, async t => {
    const { dir, said, read } = openGame(t, stage);
    assert.equal(said.name, 'open');
    // The task says "its skeleton of a …", and tells the agent of every file.
    assert.match(said.title, /^A /);
    const files = fs
      .readdirSync(path.join(dir, 'src'), { recursive: true })
      .filter(file => file.endsWith('.ts'))
      .map(file => 'src/' + file.split(path.sep).join('/'));
    assert.deepEqual(Object.keys(said.files).sort(), files.sort());
    // The size of the stage stands in one module, and the others place everything by it.
    assert.match(read('src/stage.ts'), new RegExp(`W = ${stage.width};\\nexport const H = ${stage.height};\\n`));
    for (const file of files.filter(file => file !== 'src/stage.ts')) {
      assert.doesNotMatch(read(file), /\b(?:960|540|450|800)\b/, file);
    }
    ensureTsToolingFiles(dir);
    const checked = await checkProjectEngineUse(dir);
    assert.equal(checked.checked, true);
    assert.deepEqual(checked.problems, []);
    assert.match(bundleModularTsProject(dir), /registerPlay/);
  });
}

test('the rules of the open skeleton win, lose and count a run by themselves, apart from the engine', async t => {
  const { dir, read } = openGame(t, STAGES.across);
  for (const file of ['src/rules.ts', 'src/state.ts']) assert.doesNotMatch(read(file), /@egret\//, file);
  const load = file => import(pathToFileURL(path.join(dir, 'src', file)).href);
  const { act, tick } = await load('rules.ts');
  const { state, report } = await load('state.ts');
  const start = () => Object.assign(state, { amount: 0, goal: 3, timeLeft: 10, outcome: 'playing' });

  start();
  tick(4);
  assert.deepEqual([act(), act(), state.outcome], [true, true, 'playing']);
  assert.equal(act(), true);
  const won = { amount: 3, goal: 3, timeLeft: 6, runs: 1, wins: 1, outcome: 'won' };
  assert.deepEqual(report(), won);
  // A run that has ended stays as it ended.
  tick(60);
  assert.equal(act(), false);
  assert.deepEqual(report(), won);

  start();
  act();
  tick(10.5);
  assert.deepEqual(report(), { amount: 1, goal: 3, timeLeft: 0, runs: 2, wins: 1, outcome: 'lost' });
});

/**
 * Plays the copied game from within its own entry: this function is written into the copy, and uses nothing of the test
 * file. It presses the controls by the words a screen reader says of them and steps the game itself, waiting for no
 * frame, as the sandbox ends a few frames after the game starts. What is wrong with a screen goes among the game's
 * errors, and what the play came to among its warnings, which the sandbox hands back.
 */
async function playThrough({ runtime, wing, getShellReport }, report, autoplay) {
  // The game changes its screens without waiting for them; a player acts on a screen once it is set up.
  let changing = null;
  const { goto } = wing.scenes;
  wing.scenes.goto = id => (changing = goto(id));
  const press = async (words, times = 1) => {
    for (let time = 0; time < times; time++) {
      const control = runtime.semantics.publish().nodes.find(node => node.name === words);
      if (!control) throw new Error(`the screen ${wing.scenes.current} offers no "${words}"`);
      runtime.semantics.perform(control.id, 'activate');
      await changing;
    }
  };
  const pass = async seconds => {
    runtime.stepOne(seconds);
    await changing;
  };

  // Every screen in both languages: nothing leaves the stage or stands on something else. The sandbox has no fonts, so
  // a letter is taken to be about as wide as a browser draws it.
  const boxes = () =>
    [runtime.rawGame.world, runtime.rawGame.ui]
      .flatMap(layer => Array.from({ length: layer.numChildren }, (_, at) => layer.getChildAt(at)))
      .map(thing => {
        const own = thing.getBounds();
        if (typeof thing.text !== 'string') {
          const [left, top] = [thing.x + own.x, thing.y + own.y];
          return { words: thing.label?.text ?? '', left, top, right: left + own.width, bottom: top + own.height };
        }
        const width = [...thing.text].reduce((sum, letter) => sum + (letter > '\u2e7f' ? 1 : 0.6), 0) * thing.size;
        const left = thing.x + (own.x / own.width) * width;
        return { words: thing.text, left, top: thing.y, right: left + width, bottom: thing.y + thing.size * 1.25 };
      });
  const wrong = (thing, what) =>
    runtime.errors.push(`${wing.scenes.current}, ${wing.language}: "${thing.words}" ${what}`);
  const allEnglish = () => {
    for (const thing of boxes()) if (/\p{Script=Han}/u.test(thing.words)) wrong(thing, 'is still Chinese');
  };
  for (const language of ['zh', 'en']) {
    wing.settings.set({ language });
    for (const scene of ['title', 'play', 'end']) {
      await wing.scenes.goto(scene);
      await pass(0);
      if (language === 'en') allEnglish();
      const things = boxes();
      for (const [at, one] of things.entries()) {
        const { designWidth, designHeight } = runtime;
        if (!(one.left >= 0 && one.top >= 0 && one.right <= designWidth && one.bottom <= designHeight)) {
          wrong(one, 'leaves the stage');
        }
        for (const other of things.slice(at + 1)) {
          const across = Math.min(one.right, other.right) - Math.max(one.left, other.left);
          const down = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
          if (across > 0 && down > 0) wrong(one, `stands on "${other.words}"`);
        }
      }
    }
  }
  const { missingText, untranslated } = getShellReport();
  for (const key of [...missingText, ...untranslated]) runtime.errors.push(`"${key}" is not in both languages`);

  const fronts = [];
  const course = [];
  const saw = when => {
    const { amount, outcome, runs, wins } = report();
    course.push([when, wing.scenes.current, amount, outcome, `${wins} of ${runs}`, runtime.latestEvent?.kind ?? null]);
  };
  wing.settings.set({ language: 'zh' });
  await wing.scenes.goto('title');
  fronts.push(getShellReport().frontItems);
  await press('开始');
  await press('点圆圈', 3);
  saw('three presses');
  // The pause menu's settings change the language, and the screen need not be set up again for its words to follow.
  wing.settings.set({ language: 'en' });
  await pass(0.1);
  allEnglish();
  // Wing may set the screen up again in the middle of a run.
  await wing.scenes.goto('play');
  saw('set up again');
  await wing.scenes.goto('title');
  fronts.push(getShellReport().frontItems);
  await press('Continue');
  saw('Continue');
  await press('Tap the dot', report().goal - report().amount);
  await pass(0.1);
  saw('the goal');
  await press('Play again');
  await press('Tap the dot');
  await pass(1000);
  saw('no time left');
  await press('Back to the title');
  await press('Continue');
  saw('Continue after an end');

  // The game playing itself, as Wing's playtest has it do.
  const itself = new Proxy(wing, { get: (given, key) => (key === 'autoplay' ? true : given[key]) });
  await wing.scenes.goto('title');
  for (let turn = 0; turn < 200 && wing.scenes.current !== 'end'; turn++) {
    autoplay(1, runtime.wrappedGame, itself);
    await changing;
    await pass(0.2);
  }
  saw('playing itself');
  // The workbench lists the screens, and the creator opens any of them at any time.
  await wing.scenes.goto('play');
  await pass(0.1);
  saw('the play opened after an end');
  runtime.warnings.push(JSON.stringify(fronts), JSON.stringify(course));
}

for (const [held, stage] of Object.entries(STAGES)) {
  test(`the open skeleton plays from its title to a result and back on a stage held ${held}`, async t => {
    const { dir } = openGame(t, stage);
    fs.writeFileSync(
      path.join(dir, 'wing.project.json'),
      JSON.stringify({ id: 'open', title: 'Open', mode: '2d', ...stage })
    );
    fs.writeFileSync(path.join(dir, 'slots.json'), JSON.stringify({ slots: [] }));
    fs.appendFileSync(
      path.join(dir, 'src', 'main.ts'),
      `
const controller = (window as any).__wingController;
${playThrough}
playThrough(controller, report, autoplay).catch(error => controller.runtime.errors.push(error.message));
`
    );
    const zip = exportWechatMiniGameZip({
      vendorDir: path.join(wingDir, 'vendor'),
      sdkPath: path.join(wingDir, 'public', 'runtime', 'wing-sdk.mjs'),
      projectDir: dir
    });
    const played = await verifyWeappBundleInJsvmSandbox(zip);
    assert.deepEqual(played.errors, []);
    const [fronts, course] = played.warnings.map(line => JSON.parse(line));
    // Continue is offered once there is a run to come back to.
    assert.deepEqual(fronts, [
      ['设置', '制作人员'],
      ['Continue', 'Settings', 'Credits']
    ]);
    // After what, the screen shown, how far the run has come, how it stands, the runs won of those played, and the
    // latest event Wing holds: it forgets those of the screen before with every change of screen.
    assert.deepEqual(course, [
      ['three presses', 'play', 3, 'playing', '0 of 0', 'hit'],
      ['set up again', 'play', 3, 'playing', '0 of 0', null],
      ['Continue', 'play', 3, 'playing', '0 of 0', null],
      ['the goal', 'end', 20, 'won', '1 of 1', 'win'],
      ['no time left', 'end', 1, 'lost', '1 of 2', 'fail'],
      ['Continue after an end', 'play', 0, 'playing', '1 of 2', null],
      ['playing itself', 'end', 20, 'won', '2 of 3', 'win'],
      ['the play opened after an end', 'play', 0, 'playing', '2 of 3', null]
    ]);
  });
}
