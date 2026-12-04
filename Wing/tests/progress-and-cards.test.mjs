// SPDX-License-Identifier: Apache-2.0
// What the creator sees while AI works and in what it writes: the run view of a new game shows its steps, its clock and
// what the local agent reports; a draft card shows its name and text whatever fields name them; and a 3D look with
// fog written as a colour leaves the world in view.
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

/** A workbench with its own home, the given AI settings and a copy of one template, open in a browser page. */
async function openWing(t, providers, template = 'catch-the-moon') {
  const { chromium } = await import('playwright-core');
  const home = tempDir(t, 'progress-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  if (providers) fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(providers));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(wingDir, 'games', template), path.join(gamesRoot, template), { recursive: true });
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
  const env = { FAKE_AGENT_MODE: 'codex-events', FAKE_AGENT_GAME: game, FAKE_AGENT_PAUSE_MS: '4000' };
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
  // Each state is waited for, not sampled: a slow machine sees the agent's events later, never in another order.
  // The agent's plan shows, under the step "AI 编写".
  const plan = run.getByTestId('spark-progress-banner-plan');
  await plan.getByText('搭建海湾与沙滩场景').waitFor();
  await run.locator('.agent-run-steps li.active', { hasText: 'AI 编写' }).waitFor();
  await run
    .getByTestId('spark-progress-banner-agent')
    .filter({ hasText: /^OpenAI Codex CLI 已工作 \d\d:\d\d/ })
    .waitFor();
  const clock = run.getByTestId('spark-progress-banner-clock');
  const first = await clock.innerText();
  assert.match(first, /^\d\d:\d\d$/);
  // Then its own words, the first step ticked and the next under way; what it ran is described, never shown.
  await run.getByTestId('spark-progress-banner-log').getByText('先搭建海湾和沙滩场景。').waitFor();
  await plan.locator('li.done', { hasText: '搭建海湾与沙滩场景' }).waitFor();
  await plan.locator('li.active', { hasText: '设计八种鱼和它们的稀有度' }).waitFor();
  await run.getByTestId('spark-progress-banner-agent').filter({ hasText: '已完成 1/3 步' }).waitFor();
  const shown = await run.innerText();
  assert.match(shown, /查阅资料/);
  assert.doesNotMatch(shown, /powershell|Get-Content|\.codex|C:\\|C:\//i);
  assert.match(shown, /写好后会自动打开新游戏/);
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

/** Opens a project on the main stage and resolves with the stage's body once its game runs. */
async function runningStage(page, projectId) {
  await page.getByTestId('project-select').selectOption(projectId);
  const stage = page.frameLocator('[data-testid="main-stage-iframe"]').locator('body');
  for (let i = 0; i < 600; i++) {
    const running = await stage
      .evaluate(
        (_, id) =>
          new URLSearchParams(location.search).get('project') === id &&
          Boolean(window.__wingController?.runtime.rawGame),
        projectId
      )
      .catch(() => false);
    if (running) return stage;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('the stage never ran ' + projectId);
}

test('a 3D game is offered 3D picks and slots: no 2D frames or skeletons', { skip }, async t => {
  const page = await openWing(t, undefined, 'snow-shrine-3d');
  // The new-game window: picking 3D turns the main-character animation off and says why; 2D turns it back on.
  await page.getByRole('button', { name: /新建 \/ 导入/ }).click();
  const spine = page.getByTestId('spark-choice-animation-spine');
  await page.getByTestId('spark-choice-dimension-3d').click();
  assert.equal(await spine.isDisabled(), true);
  await page.getByText('3D 游戏用 3D 模型，没有 2D 序列帧和骨骼').waitFor();
  await page.getByTestId('spark-choice-dimension-2d').click();
  assert.equal(await spine.isDisabled(), false);
  await spine.click();
  assert.equal(await spine.getAttribute('aria-checked'), 'true');
  await page.locator('.modal-card .modal-header button').click();
  await page.getByTestId('spark-choices').waitFor({ state: 'detached' });

  // The asset panel of a 3D game adds 3D models and sounds, never a 2D sprite.
  await runningStage(page, 'snow-shrine-3d');
  await page.getByRole('button', { name: /换美术音效/ }).click();
  await page.getByText('🎨 3D 模型与音效槽位').waitFor();
  assert.equal(
    await page.getByTestId('asset-file-input').getAttribute('accept'),
    '.mp3,.wav,.ogg,.m4a',
    'a 3D game takes no 2D pictures or skeletons by drop'
  );
  await page.getByRole('button', { name: /新增槽位/ }).click();
  const kinds = await page
    .getByTestId('new-slot-kind')
    .locator('option')
    .evaluateAll(options => options.map(option => option.value));
  assert.deepEqual(kinds, ['model3d', 'audio_sfx', 'audio_bgm']);
  assert.equal(await page.getByTestId('new-slot-kind').inputValue(), 'model3d');
});

test('a 3D look written the way three.js writes fog keeps the world in view, and says so', { skip }, async t => {
  const page = await openWing(t, undefined, 'snow-shrine-3d');
  const stage = await runningStage(page, 'snow-shrine-3d');
  const result = await stage.evaluate(() => {
    const runtime = window.__wingController.runtime;
    const given = [];
    const look = runtime.rawGame.look;
    runtime.rawGame.look = value => given.push(value);
    try {
      runtime.wrappedGame.look({
        background: 0x101f36,
        fog: 0x233d56,
        fogNear: 28,
        fogFar: 75,
        ambient: 0.8,
        light: 1.2
      });
      runtime.wrappedGame.look({ fog: 0.03 });
      runtime.wrappedGame.look('dusk');
    } finally {
      runtime.rawGame.look = look;
    }
    return { given, warnings: runtime.warnings.filter(warning => warning.startsWith('game.look')) };
  });
  assert.deepEqual(result.given, [{ background: 0x101f36, light: 1.2 }, { fog: 0.03 }, 'dusk']);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /^game\.look 没有采用 fog: 0x233d56、fogNear、fogFar、ambient：fog 是空气的浓度/);
});

test('a draft card shows its name and text whichever fields hold them', { skip }, async t => {
  const page = await openWing(t);
  const stage = await runningStage(page, 'catch-the-moon');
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
