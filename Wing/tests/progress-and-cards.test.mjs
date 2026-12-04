// SPDX-License-Identifier: Apache-2.0
// What the creator sees while AI works and when a game offers a choice: the run view of a new game shows its steps,
// its clock and what the local agent reports, and a draft card shows its name and text whatever fields name them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer } from '../server/index.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A workbench with its own home, the given AI settings and a copy of Catch the Moon, open in a browser page. */
async function openWing(t, providers) {
  const { chromium } = await import('playwright-core');
  const home = tempDir(t, 'progress-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  if (providers) fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(providers));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(wingDir, 'games', 'catch-the-moon'), path.join(gamesRoot, 'catch-the-moon'), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const page = await browser.newPage();
  await page.goto(app.url);
  return page;
}

/** A Codex stand-in that streams its events a little apart, at a path of its own. */
function slowCodex(t) {
  const dir = tempDir(t, 'progress-agent');
  const game = path.join(dir, 'game.json');
  fs.writeFileSync(
    game,
    JSON.stringify({
      title: '海边捕鱼图鉴',
      subtitle: '开船、下网、收集每一种鱼',
      controls: '方向键开船，空格下网',
      summary: '海边捕鱼的首玩版本',
      gameMjs: fs.readFileSync(path.join(wingDir, 'games', 'catch-the-moon', 'game.mjs'), 'utf8'),
      slots: []
    })
  );
  const env = { FAKE_AGENT_MODE: 'codex-events', FAKE_AGENT_GAME: game, FAKE_AGENT_PAUSE_MS: '1500' };
  const script = path.join(wingDir, 'tests', 'fixtures', 'fake-agent.mjs');
  if (process.platform === 'win32') {
    const bin = path.join(dir, 'codex.cmd');
    const sets = Object.entries(env).map(([key, value]) => `@set "${key}=${value}"\r\n`);
    fs.writeFileSync(bin, `${sets.join('')}@"${process.execPath}" "${script}" %*\r\n`);
    return bin;
  }
  const bin = path.join(dir, 'codex');
  const exports = Object.entries(env).map(([key, value]) => `${key}='${value}'`);
  fs.writeFileSync(bin, `#!/bin/sh\nexport ${exports.join(' ')}\nexec "${process.execPath}" "${script}" "$@"\n`, {
    mode: 0o755
  });
  return bin;
}

test('a new game shows its steps, clock and what the agent reports while it is written', { skip }, async t => {
  const page = await openWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: slowCodex(t) }
  });
  await page.getByRole('button', { name: /新建 \/ 导入/ }).click();
  await page.getByPlaceholder(/例如/).fill('一个海边开船捕鱼的游戏，有收集和成就系统');
  await page.getByRole('button', { name: /立即生成可玩首稿/ }).click();

  const run = page.getByTestId('spark-progress-banner');
  await run.getByTestId('spark-progress-banner-log').getByText('思考：Designing fish tiers').waitFor();
  assert.match(await run.locator('li.active').innerText(), /AI 编写/);
  assert.match(await run.getByTestId('spark-progress-banner-agent').innerText(), /^OpenAI Codex CLI 已工作 \d\d:\d\d/);
  const clock = run.getByTestId('spark-progress-banner-clock');
  const first = await clock.innerText();
  assert.match(first, /^\d\d:\d\d$/);
  await run.getByTestId('spark-progress-banner-log').getByText('查看：ls docs').waitFor();
  assert.match(await run.innerText(), /写好后会自动打开新游戏/);
  // The clock moves while the agent works.
  await page.waitForFunction(
    shown => document.querySelector('[data-testid="spark-progress-banner-clock"]')?.textContent !== shown,
    first,
    { timeout: 5_000 }
  );

  // Once the game is written the window closes, the run view with it, and the workbench opens the new game.
  await run.waitFor({ state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="project-select"]').value !== 'catch-the-moon');
});

test('a draft card shows its name and text whichever fields hold them', { skip }, async t => {
  const page = await openWing(t);
  await page.getByTestId('project-select').selectOption('catch-the-moon');
  const stage = page.frameLocator('[data-testid="main-stage-iframe"]').locator('body');
  for (let i = 0; i < 600; i++) {
    const running = await stage.evaluate(() => Boolean(window.__wingController?.runtime.rawGame)).catch(() => false);
    if (running) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const shown = await stage.evaluate(async () => {
    const picked = new Promise(resolve =>
      window.__wingController.wing.juice.draftCards(
        '潮汐换装备 · 珊瑚潮',
        [
          { id: 'wide', title: '宽口渔网', description: '网半径 +0.65米' },
          { id: 'timing', name: '浮标校准', desc: '精准窗口加宽' },
          { id: 'luck', label: '<b>银鳞诱饵</b>', detail: '捕获概率 +10%' }
        ],
        card => resolve(card.id)
      )
    );
    const buttons = [...document.querySelectorAll('button')].filter(button => button.innerText.includes('键 ['));
    const texts = buttons.map(button => button.innerText.replace(/\s+/g, ' ').trim());
    buttons[2].click();
    return { texts, picked: await picked };
  });
  assert.equal(shown.texts.length, 3);
  assert.match(shown.texts[0], /宽口渔网 网半径 \+0\.65米$/);
  assert.match(shown.texts[1], /浮标校准 精准窗口加宽$/);
  assert.match(shown.texts[2], /<b>银鳞诱饵<\/b> 捕获概率 \+10%$/);
  assert.ok(shown.texts.every(text => !text.includes('undefined')));
  assert.equal(shown.picked, 'luck');
});
