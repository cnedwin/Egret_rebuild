import assert from 'node:assert/strict';
import { data } from './market-fixture.ts';

// Activate the accessible controls by their published names, as a screen-reader user can.
export async function checkPhoneCounter(browser, origin, language) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true
  });
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  const en = language === 'en';
  const action = name => page.getByRole('button', { name, exact: typeof name === 'string' }).first();
  const press = async name => {
    const button = action(name);
    await button.waitFor({ state: 'attached' });
    await button.evaluate(node => node.click());
  };
  const scene = name => page.waitForFunction(id => window.__wingController?.runtime.latestState?.scene === id, name);
  try {
    await page.goto(origin);
    await scene('title');
    if (en) {
      await page.evaluate(() => window.__wingController.wing.settings.set({ language: 'en' }));
      await page.reload();
      await scene('title');
    }
    await press(en ? 'Open stall' : /^开摊$|^开 摊$/);
    await scene('market');
    assert.equal(await page.getByRole('button', { name: en ? /^Board, row/ : /^案板第/ }).count(), 63);
    await press(en ? /^Board.*Leaf Parcel.*Select$/ : /^案板.*青叶团.*点选$/);
    await press(en ? /Leaf Parcel.*Merge here/ : /青叶团.*合成到此格/);
    const display = en ? 'Display dish · Bamboo Twin Cakes' : '摆招牌 · 竹笼双糕';
    await action(display).waitFor({ state: 'attached' });
    await press(en ? 'Stalls' : '摊位');
    await scene('stalls');
    assert.equal(await page.evaluate(() => window.__wingController.runtime.latestState.stockedStalls), 0);
    await press(en ? 'Back to counter' : /回到案板/);
    await scene('market');
    if (!(await action(display).count()))
      await press(en ? /^Board.*Bamboo Twin Cakes.*Select$/ : /^案板.*竹笼双糕.*点选$/);
    await press(display);
    await page.waitForFunction(() => window.__wingController.runtime.latestState.stockedStalls === 1);
    await page.waitForFunction(() => !window.__wingController.getSlotArt().standIns.length);
    // Re-enter a depleted, returning market with three seconds left on the same recovery clock.
    await page.evaluate(() => window.__wingController.wing.scenes.goto('title'));
    await scene('title');
    await page.addInitScript(() => {
      window.counterNow = Date.UTC(2027, 0, 1, 12);
      Date.now = () => window.counterNow;
    });
    await page.evaluate(() => {
      const wing = window.__wingController.wing,
        saved = wing.progress.load('auto');
      saved.clockMs = Date.UTC(2027, 0, 1, 12);
      saved.marketLevel = 8;
      saved.xp = 245;
      saved.gold = 25326;
      saved.board[0] = 'old-twin-cakes';
      saved.dishCatalog['old-twin-cakes'] = saved.dishCatalog.A3;
      saved.energy = 0;
      saved.energyRemainderMs = 117000;
      if (!wing.progress.save('auto', saved)) throw Error('Failed to save depleted counter');
    });
    await page.reload();
    await scene('title');
    await press(en ? 'Reopen' : '继续营业');
    await scene('market');
    const resumed = await page.evaluate(() => window.__wingController.wing.progress.load('auto'));
    assert.equal(resumed.board[0], 'A3');
    assert.equal(resumed.marketLevel, 8);
    assert.equal(resumed.gold, 25326);
    const prep = en ? 'Prep Rice Ball' : '备米团';
    const remaining = en ? 'Energy +1 · ' : '回力 +1 · ';
    await action(prep + ' · ' + remaining + '0:03').waitFor({ state: 'attached' });
    await page.evaluate(() => {
      window.counterNow += 2000;
    });
    await action(prep + ' · ' + remaining + '0:01').waitFor({ state: 'attached' });
    await page.evaluate(() => {
      window.counterNow += 1000;
    });
    await press(prep);
    await page.waitForFunction(() => window.__wingController.runtime.latestState.energy === 0);
    await action(prep + ' · ' + remaining + '2:00').waitFor({ state: 'attached' });
    // Resume with a pair one tier below the first firework. Merge through the
    // published board controls with the same calm preference as the settings menu.
    const target = Object.values(data.items).find(
      dish => dish.chain === data.economy.chain && dish.tier === data.fireworkTier
    );
    const source = Object.values(data.items).find(dish => dish.next === target.id);
    await page.evaluate(() => window.__wingController.wing.scenes.goto('title'));
    await scene('title');
    await page.evaluate(id => {
      const wing = window.__wingController.wing,
        saved = wing.progress.load('auto');
      saved.board[0] = saved.board[1] = id;
      wing.progress.save('auto', saved);
      wing.settings.set({ calm: true });
    }, source.id);
    await page.reload();
    await scene('title');
    await press(en ? 'Reopen' : '继续营业');
    await scene('market');
    await page.evaluate(() => {
      const game = window.__wingController.runtime.rawGame;
      window.calmNodes = new Set();
      function sample(node) {
        if (node.name?.startsWith('quay-') && node.alpha > 0) window.calmNodes.add(node.name);
        for (let i = 0; i < node.numChildren; i++) sample(node.getChildAt(i));
      }
      function frame() {
        sample(game.ui);
        requestAnimationFrame(frame);
      }
      frame();
    });
    await press(new RegExp(source[language] + '.*' + (en ? 'Select$' : '点选$')));
    await press(new RegExp(source[language] + '.*' + (en ? 'Merge here' : '合成到此格')));
    await page.waitForFunction(() => window.calmNodes.has('quay-reflection'));
    const calm = await page.evaluate(() => ({
      nodes: [...window.calmNodes],
      board: window.__wingController.wing.progress.load('auto').board
    }));
    assert.deepEqual(calm.nodes, ['quay-reflection']);
    assert.ok(calm.board.includes(target.id));
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
