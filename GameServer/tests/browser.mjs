// SPDX-License-Identifier: Apache-2.0
// Run explicitly with the installed Wing Playwright module and a local browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '../../Wing/node_modules/playwright-core/index.mjs';
import { server } from './support.mjs';
import { join } from 'node:path';

async function relay(one, two, watcher) {
  await one.waitForSelector('[data-count="2"]:enabled');
  assert.equal(await one.locator('#lights button:visible').count(), 3);
  assert.ok(await watcher.isHidden('#lights'));
  await watcher.keyboard.press('Digit3');
  await one.keyboard.press('Digit2');
  await two.waitForSelector('[data-count="3"]:enabled');
  await two.waitForSelector('#scene.egret canvas');
  if (process.env.EGS_EVIDENCE) {
    await two.screenshot({ path: join(process.env.EGS_EVIDENCE, 'firefly-touch.png'), fullPage: true });
  }
  await two.tap('[data-count="3"]');
  await one.waitForSelector('[data-count="2"]:enabled');
  assert.ok(await one.isDisabled('[data-count="3"]'));
  await one.keyboard.press('Digit3');
  await one.keyboard.press('Digit2');
}

for (const game of ['buzzer', 'dribble', 'firefly', 'quest']) {
  test('two independent players and spectator in ' + game, { timeout: 45000 }, async t => {
    const run = await server(t, ['--game', game]);
    const browser = await chromium.launch({ executablePath:process.env.EGS_BROWSER, headless:true });
    const errors = [];
    try {
      const [one, two, watcher] = await Promise.all(['p1','p2','spectator'].map(async seat => {
        const page = await browser.newPage({
          viewport:seat==='p2'?{width:390,height:844}:{width:1200,height:820},
          hasTouch:(game==='firefly'||game==='quest') && seat==='p2'
        });
        page.on('pageerror',error => errors.push(error.message));
        page.on('console', ev => { if (ev.type()==='error') errors.push(ev.text().replace(/#ticket=\S+/g, '')); });
        page.setDefaultTimeout(8000);
        try { await page.goto(run.links[seat]); } catch { throw new Error('Preview navigation failed for '+seat); }
        await page.waitForSelector('body[data-state="ready"][data-seat="'+seat+'"]');
        assert.equal(new URL(page.url()).hash,'');
        return page;
      }));
      await one.click('#start');
      await watcher.waitForSelector('body[data-phase="playing"]');
      await two.click('#connection');
      await two.waitForSelector('body[data-state="disconnected"]');
      await two.click('#connection');
      await two.waitForSelector('body[data-state="ready"][data-phase="playing"]');
      assert.ok(await watcher.isHidden('#buzz'));
      assert.ok(await watcher.isHidden('#pad'));
      if(game==='buzzer'){
        for(let n=1;n<=5;n++){
          await one.click('#buzz');
          const question = await one.textContent('#question');
          const expected = question.match(/\d+/g).reduce((a,b)=>a+Number(b),0);
          const options = await one.locator('[data-choice] span').allTextContents();
          const choice = options.indexOf(String(expected));
          assert.ok(choice >= 0);
          if(n===1 && process.env.EGS_EVIDENCE) {
            for (const [name,page] of Object.entries({one,two,watcher})) {
              await page.screenshot({path:join(process.env.EGS_EVIDENCE,name+'.png'),fullPage:true});
            }
          }
          await one.click('[data-choice="'+choice+'"]');
          await watcher.waitForFunction(n=>document.querySelector('#players [data-player="p1"] b').textContent===String(n),n);
        }
      }else if(game==='quest'){
        assert.ok(await watcher.isHidden('#choices'));
        await one.keyboard.press('KeyA');
        await two.waitForSelector('#choices button:enabled');
        await two.waitForSelector('#scene.egret canvas');
        assert.match(await two.textContent('#question'),/礁湾/);
        if (process.env.EGS_EVIDENCE) await two.screenshot({path:join(process.env.EGS_EVIDENCE,'quest.png'),fullPage:true});
        await two.tap('[data-choice="1"]');
        await one.click('[data-choice="0"]');
        await two.tap('[data-choice="1"]');
        await one.click('[data-choice="1"]');
        await two.tap('[data-choice="0"]');
      }else if(game==='firefly'){
        await relay(one, two, watcher);
      }else{
        await two.keyboard.down('ArrowRight');
        await one.keyboard.down('ArrowRight');
        if(process.env.EGS_EVIDENCE) await watcher.screenshot({path:join(process.env.EGS_EVIDENCE,'dribble.png'),fullPage:true});
      }
      for(const page of [one,two,watcher]){
        await page.waitForSelector('body[data-phase="finished"]');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.waitForSelector('#scene.egret canvas');
        assert.ok(await page.isVisible('#scene.egret canvas'));
        if (game === 'firefly') {
          assert.match(await page.textContent('#clock'), /7 \/ 7/);
          assert.ok(await page.isVisible('[data-player="p1"].active'));
          assert.ok(await page.isHidden('#lights'));
          assert.ok(await page.isHidden('#error'));
        }
      }
      assert.deepEqual(errors,[]);
    } finally {
      await browser.close();
    }
  });
}
