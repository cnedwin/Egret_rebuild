// node checks/two-thumb-draft.mjs <Wing preview URL> <Wing source directory>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const [stage, wingDirectory] = process.argv.slice(2);
if (!stage || !wingDirectory) throw new Error('Pass a running Wing preview URL and its Wing source directory.');
const { chromium } = createRequire(path.resolve(wingDirectory, 'package.json'))('playwright-core');
const browser = await chromium.launch({
  channel: process.env.WING_BROWSER_EXE ? undefined : 'chrome',
  executablePath: process.env.WING_BROWSER_EXE,
  args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox']
});
try {
  const context = await browser.newContext({ viewport: { width: 960, height: 540 }, hasTouch: true });
  const page = await context.newPage();
  await page.goto(stage);
  await page.waitForFunction(() => window.__wingController?.wing.scenes.current === 'title');
  // Find the visible caption in the canvas UI, then send a real touch at that point.
  const pointFor = async words => {
    const handle = await page.waitForFunction(words => {
      const game = window.__wingController.runtime.rawGame;
      function find(node) {
        if (!node.visible) return;
        if (node.label?.text === words || node.text === words) return node.localToGlobal(0, 0);
        for (let i = 0; i < node.numChildren; i++) {
          const point = find(node.getChildAt(i));
          if (point) return point;
        }
      }
      return find(game.ui);
    }, words);
    return handle.jsonValue();
  };
  const caption = key => page.evaluate(key => window.__wingController.wing.text(key), key);
  const start = await pointFor(await caption('start'));
  await page.touchscreen.tap(start.x, start.y);
  await page.waitForFunction(() => window.__wingController.runtime.latestState.time > 0.3);
  await page.evaluate(async () => {
    const load = name =>
      import(performance.getEntriesByType('resource').find(e => e.name.includes('/src/' + name + '.ts')).name);
    window.testVoyage = (await load('state')).state.run;
    window.testJoystick = (await load('input')).joystick;
    window.testCrab = (await load('enemies')).makeFoe;
  });
  const client = await context.newCDPSession(page);
  const touch = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
  const left = { id: 11, x: 115, y: 275 };
  const tapWithRight = async words => {
    const right = { id: 22, ...(await pointFor(words)) };
    await touch('touchStart', [left, right]);
    await touch('touchEnd', [right]);
  };
  await touch('touchStart', [left]);
  left.x += 54;
  await touch('touchMove', [left]);
  await page.waitForFunction(() => testJoystick().dx > 40 && testVoyage.vx > 100);
  await page.evaluate(() => {
    const run = testVoyage,
      progress = __wingController.wing.progress;
    const crab = testCrab(run, 'crab', run.x, run.y);
    crab.hp = 1000;
    crab.telegraph = 0;
    run.foes = [crab];
    run.invulnerable = 0;
    run.cooldowns.wire = 5;
    run.phase = 'draft';
    run.cards = ['boot', 'braid', 'wire'];
    run.pendingDrafts = 1;
    const save = progress.save.bind(progress);
    window.allowDraftSave = () => {
      progress.save = save;
    };
    progress.save = () => false;
  });
  await page.waitForFunction(() => __wingController.runtime.latestState.scene === 'draft');
  const wire = await page.evaluate(() => {
    const w = __wingController.wing;
    return w.table('weapons', []).find(row => row.id === 'wire')[w.language];
  });
  await tapWithRight(wire);
  assert.equal(await page.evaluate(() => testVoyage.owned.wire), 1);
  await tapWithRight(await caption('takeBlueprint'));
  await page.waitForFunction(() => testVoyage.owned.wire === 2);
  const frozen = await page.evaluate(() => testVoyage.time);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => testVoyage.time), frozen);
  await page.evaluate(() => allowDraftSave());
  await tapWithRight(await caption('camp.retrySave'));
  await page.waitForFunction(frozen => testVoyage.time > frozen && testVoyage.hp < 100 && testVoyage.vx > 100, frozen);
  const result = await page.evaluate(() => ({
    rank: testVoyage.owned.wire,
    saved: __wingController.wing.progress.load('auto').run.owned.wire,
    held: testJoystick().active,
    moved: testJoystick().dx
  }));
  assert.equal(result.rank, 2);
  assert.equal(result.saved, 2);
  assert.ok(result.held && result.moved > 40);
  await touch('touchEnd', [left]);
  await page.waitForFunction(() => !testJoystick().active);
  console.log('Second thumb chose and retried once. The held thumb resumed movement in contact with a crab.');
} finally {
  await browser.close();
}
