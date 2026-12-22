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
import { inferRichGameBlueprint } from '../server/gameplay-dna-library.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
// Early single-file Wing games, kept as fixtures of a project to work on and of a game an agent writes.
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A workbench with its own home, the given AI settings and a copy of one game, open in a browser page. */
async function openWing(t, providers, game = 'catch-the-moon') {
  const { chromium } = await import('playwright-core');
  const home = tempDir(t, 'progress-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  // These cases are of the agents that answer in one message; tests/game-studio.test.mjs covers the studio.
  if (providers)
    fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify({ studio: false, ...providers }));
  const gamesRoot = path.join(home, 'games');
  fs.cpSync(path.join(fixtureGames, game), path.join(gamesRoot, game), { recursive: true });
  const app = await createWingServer({ gamesRoot, port: 0 });
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const page = await browser.newPage();
  // The game is the creator's own, so Wing opens the workbench on it rather than the project hub.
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
      gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8'),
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
  await page.getByTestId('open-new-spark').click();
  await page.getByPlaceholder(/例如/).fill('一个海边开船捕鱼的游戏，有收集和成就系统');
  await page.getByTestId('spark-options').click();
  await page.getByTestId('spark-mode-quick').click();

  const run = page.getByTestId('spark-progress-banner');
  // Each state is waited for, not sampled: a slow machine sees the agent's events later, never in another order.
  // The agent's plan shows, under the stage "搭建".
  const plan = run.getByTestId('spark-progress-banner-plan');
  await plan.getByText('搭建海湾与沙滩场景').waitFor();
  await run.locator('.build-stages li.active', { hasText: '搭建' }).waitFor();
  await run
    .getByTestId('spark-progress-banner-agent')
    .filter({ hasText: /^OpenAI Codex CLI/ })
    .waitFor();
  const clock = run.getByTestId('spark-progress-banner-clock');
  const first = await clock.innerText();
  assert.match(first, /^\d\d:\d\d$/);
  // Then its own words, the first step ticked and the next under way; what it ran is described, never shown.
  await run.getByTestId('spark-progress-banner-log').getByText('先搭建海湾和沙滩场景。').waitFor();
  await plan.locator('li.done', { hasText: '搭建海湾与沙滩场景' }).waitFor();
  await plan.locator('li.active', { hasText: '设计八种鱼和它们的稀有度' }).waitFor();
  await run.getByTestId('spark-progress-banner-agent').filter({ hasText: '已完成 1/3 项' }).waitFor();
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

/** A Codex stand-in that answers each step of a guided creation, drawing its pictures, and then writes the game. */
function guidedCodex(t) {
  const dir = tempDir(t, 'guided-agent');
  const game = path.join(dir, 'game.json');
  fs.writeFileSync(
    game,
    JSON.stringify({
      title: '别的名字',
      subtitle: '退潮拾贝',
      controls: '方向键移动',
      summary: '海湾拾贝的首玩版本',
      gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8'),
      slots: [{ id: 'seal-hero', label: '主角', kind: 'sprite2d' }]
    })
  );
  const env = { FAKE_AGENT_GAME: game, FAKE_AGENT_PICTURE_DIR: path.join(dir, 'pictures') };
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

test('a guided creation walks the creator through each pick and opens the game made from them', { skip }, async t => {
  const page = await openWing(t, {
    preferredBrain: 'local-cli',
    preferredCli: 'codex',
    customCliPaths: { codex: guidedCodex(t) }
  });
  await page.getByTestId('open-new-spark').click();
  await page.getByPlaceholder(/例如/).fill('一个在海湾退潮时拾贝壳的小游戏，躲开涨潮的浪花');
  await page.getByTestId('spark-options').click();
  // The creator is asked how the game is made; the guided way starts with the design document.
  await page.getByTestId('spark-modes').waitFor();
  await page.getByTestId('spark-mode-guided').click();
  const title = page.getByTestId('guided-doc-title');
  await page.waitForFunction(() => document.querySelector('[data-testid="guided-doc-title"]')?.value === '海湾拾贝');
  await page.getByText('其他主要角色：老船长、寄居蟹王').waitFor();

  // The creator's words rewrite the document.
  await page.getByTestId('guided-notes').fill('加一个灯塔');
  await page.getByTestId('guided-again').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="guided-doc-title"]')?.value === '灯塔海湾');
  assert.equal(await title.inputValue(), '灯塔海湾');

  // Five art styles, each with its picture; nothing goes on until one is picked.
  const next = page.getByTestId('guided-next');
  await next.click();
  const options = page.locator('.guided-option');
  await page.getByRole('heading', { name: '选择美术风格' }).waitFor();
  await page.locator('[data-testid^="guided-option-style-"]').nth(4).waitFor();
  assert.equal(await options.count(), 5);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.guided-option img')].every(img => img.complete && img.naturalWidth > 0)
  );
  assert.equal(await next.isDisabled(), true);
  // A sample picture opens large and closes again without picking it.
  await page.getByRole('button', { name: '放大查看风格3' }).click();
  await page
    .getByTestId('guided-zoom')
    .getByText(/^风格3：第 3 个选项/)
    .waitFor();
  await page.keyboard.press('Escape');
  await page.getByTestId('guided-zoom').waitFor({ state: 'detached' });
  assert.equal(await options.nth(2).getAttribute('aria-checked'), 'false');
  await options.nth(1).click();
  assert.equal(await options.nth(1).getAttribute('aria-checked'), 'true');
  await next.click();

  // Three versions of the main character, then the other characters, where the creator's own picture is picked.
  await page.getByRole('heading', { name: '选择主角设定' }).waitFor();
  await page.locator('[data-testid^="guided-option-hero-"]').nth(2).waitFor();
  await options.first().click();
  await next.click();
  await page.getByRole('heading', { name: '选择其他主要角色' }).waitFor();
  await page.locator('[data-testid^="guided-option-cast-"]').nth(2).waitFor();
  const sketch = path.join(tempDir(t, 'guided-sketch'), '我的草图.png');
  const { encodeRgbaToPng } = await import('../server/atlas-baker.mjs');
  fs.writeFileSync(sketch, encodeRgbaToPng(4, 4, Buffer.alloc(64, 180)));
  await page.getByTestId('guided-upload').setInputFiles(sketch);
  const mine = page.locator('.guided-option', { hasText: '我上传的图' });
  await mine.click();
  await next.click();

  // Ways to play are written out; the music can be heard before it is picked.
  await page.getByRole('heading', { name: '选择核心玩法' }).waitFor();
  await page.getByText('玩法：收集贝壳，避开浪花').first().waitFor();
  await options.first().click();
  await next.click();
  await page.getByRole('heading', { name: '选择音乐风格' }).waitFor();
  await page.locator('.guided-option audio').nth(2).waitFor({ state: 'attached' });
  const sources = await page.locator('.guided-option audio').evaluateAll(players => players.map(player => player.src));
  assert.equal(sources.length, 3);
  assert.ok(sources.every(source => /\/api\/guided\/g-[0-9a-f]+\/files\/music-1-\d\.wav$/.test(source)));
  await options.nth(2).click();
  await next.click();

  // The summary shows what was picked; the earlier steps can be revisited with their picks kept.
  const summary = page.getByTestId('guided-summary');
  await summary.getByText('《灯塔海湾》').waitFor();
  await summary.getByText('我上传的图').waitFor();
  await page.locator('.guided-steps button', { hasText: '美术风格' }).click();
  assert.equal(await options.nth(1).getAttribute('aria-checked'), 'true');
  await page.locator('.guided-steps button', { hasText: '生成游戏' }).click();

  // The game is written from the picks, and the workbench opens it.
  await page.getByTestId('guided-build').click();
  await page.getByTestId('guided').waitFor({ state: 'detached', timeout: 60_000 });
  await page.waitForFunction(() => {
    const select = document.querySelector('[data-testid="project-select"]');
    return select.value !== 'catch-the-moon' && select.selectedOptions[0]?.textContent.includes('灯塔海湾');
  });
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

test('the creation form keeps explicit Spine separate from automatic 3D motion in both submission paths', {
  skip
}, async t => {
  const page = await openWing(t);
  await page.getByTestId('open-new-spark').click();
  const brief = page.getByTestId('new-spark-textarea');
  const spine = page.getByTestId('spark-choice-animation-spine');
  const hint = page.getByTestId('spark-animation-hint');
  const dimension = page.getByTestId('spark-dimension-hint');
  assert.equal(await spine.count(), 1);
  await brief.fill('用 Spine 4.3 制作主角');
  assert.match(await hint.innerText(), /独立播放器.*授权.*RSDK.*入口/);
  await brief.fill('不要用 Spine，改用白鹭龙骨');
  assert.doesNotMatch(await hint.innerText(), /Spine/);
  await spine.click();
  assert.equal(await spine.getAttribute('aria-checked'), 'true');
  assert.match(await hint.innerText(), /独立播放器.*授权.*RSDK.*入口/);

  // In a narrow window wrapped choices stay in the option column, above the explanation.
  await page.setViewportSize({ width: 480, height: 840 });
  const first = await page.getByTestId('spark-choice-animation-auto').boundingBox();
  const wrapped = await spine.boundingBox();
  assert.ok(wrapped.x >= first.x - 1);
  assert.ok((await hint.boundingBox()).y >= wrapped.y + wrapped.height - 1);
  await page.setViewportSize({ width: 1280, height: 720 });

  for (const [text, is3d] of [
    ['雪山 glTF 角色', true],
    ['世界里的二维小人', false],
    ['2d 山谷探险', false],
    ['让小鸟飞起来，模型为 bird.GLB', true]
  ]) {
    await brief.fill(text);
    assert.equal(inferRichGameBlueprint(text).is3D, is3d);
    assert.equal(await spine.isDisabled(), is3d);
    assert.equal(await spine.getAttribute('aria-checked'), String(!is3d));
    assert.match(await dimension.innerText(), is3d ? /3D/ : /2D/);
    assert.match(await hint.innerText(), is3d ? /GLB.*glTF.*动作/ : /Spine/);
  }
  const requests = [];
  for (const endpoint of ['/api/projects/spark-create', '/api/guided']) {
    await page.route('**' + endpoint, route => {
      requests.push(route.request().postDataJSON().choices);
      return route.fulfill({ status: 409, json: { code: 'BUILD_STOPPED' } });
    });
  }
  await Promise.all([
    page.waitForResponse('**/api/projects/spark-create'),
    page.getByTestId('new-spark-submit').click()
  ]);
  await page.waitForFunction(() => !document.querySelector('[data-testid=new-spark-submit]')?.disabled);
  assert.equal(requests[0].animation, 'auto');
  await page.getByTestId('spark-choice-dimension-2d').click();
  assert.equal(await spine.getAttribute('aria-checked'), 'true');
  assert.match(await hint.innerText(), /Spine/);
  await page.getByTestId('spark-options').click();
  await Promise.all([page.waitForResponse('**/api/guided'), page.getByTestId('spark-mode-guided').click()]);
  assert.equal(requests[1].dimension, '2d');
  assert.equal(requests[1].animation, 'spine');
});

test('a 3D game is offered 3D picks and slots: no 2D frames or skeletons', { skip }, async t => {
  const page = await openWing(t, undefined, 'snow-shrine-3d');
  // The new-game window: picking 3D turns the main-character animation off and says why; 2D turns it back on.
  await page.getByTestId('open-new-spark').click();
  const spine = page.getByTestId('spark-choice-animation-bones');
  await page.getByTestId('spark-choice-dimension-3d').click();
  assert.equal(await spine.isDisabled(), true);
  assert.match(await page.getByTestId('spark-animation-hint').innerText(), /GLB.*glTF.*动作/);
  // A code model can carry the game on its own without a 3D service.
  await page
    .getByTestId('spark-model-service')
    .getByText(/直接用代码建模/)
    .waitFor();
  await page.getByTestId('spark-choice-dimension-2d').click();
  assert.equal(await page.getByTestId('spark-model-service').count(), 0);
  // Left to Wing, a description it would make 3D says so too, by the words Wing goes by.
  await page.getByTestId('spark-choice-dimension-auto').click();
  await page.getByPlaceholder(/例如/).fill('第三人称在雪山里寻找神社');
  await page.getByTestId('spark-model-service').waitFor();
  await page.getByPlaceholder(/例如/).fill('一个在海湾退潮时拾贝壳的小游戏');
  assert.equal(await page.getByTestId('spark-model-service').count(), 0);
  await page.getByTestId('spark-choice-dimension-2d').click();
  assert.equal(await spine.isDisabled(), false);
  await spine.click();
  assert.equal(await spine.getAttribute('aria-checked'), 'true');
  await page.locator('.modal-card .modal-header button').click();
  await page.getByTestId('spark-choices').waitFor({ state: 'detached' });

  // The asset panel of a 3D game adds 3D models, pictures for its interface and sounds, and starts at a model.
  await runningStage(page, 'snow-shrine-3d');
  await page.getByTestId('dock-tab-assets').click();
  await page.getByText('3D 模型、界面图片与音效槽位').waitFor();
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
  assert.deepEqual(kinds, ['model3d', 'sprite2d', 'audio_sfx', 'audio_bgm']);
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

test('AI Center has a 3D service make models unasked only once the creator says so, and says what it costs', {
  skip
}, async t => {
  const page = await openWing(
    t,
    {
      byokMode: 'specialist-matrix',
      preferredBrain: 'openai',
      openai: { apiKey: 'fixture' },
      tripo: { apiKey: 'fixture' }
    },
    'snow-shrine-3d'
  );
  const saved = () =>
    JSON.parse(fs.readFileSync(path.join(process.env.EGRET_WING_HOME, 'providers.local.json'), 'utf8'));
  const panel = async () => {
    await page.getByTestId('dock-tab-assets').click();
    return page.getByTestId('slots-model-service').innerText();
  };
  const open = async () => {
    await page.getByTestId('open-more-menu').click();
    await page.getByTestId('open-byok-modal').click();
    await page.getByTestId('mode-specialist-matrix').click();
  };
  const save = async () => {
    const done = page.waitForResponse(r => r.url().endsWith('/api/byok') && r.request().method() === 'POST');
    await page.getByRole('button', { name: '保存模型设置' }).click();
    assert.equal((await done).status(), 200);
    await page.reload();
  };
  const automatic = page.getByTestId('auto-fill-3d-models');
  const hint = page.getByTestId('auto-fill-3d-models-hint');
  // The key alone promises nothing unasked, in the art panel or in AI Center.
  assert.match(await panel(), /Tripo 3D 会按描述做一个模型.*不点就不会生成.*「还原默认」换回游戏自带的模型。$/);
  await open();
  assert.equal(await automatic.isChecked(), false);
  assert.match(await hint.innerText(), /默认关闭/);
  await automatic.check();
  assert.match(await hint.innerText(), /最多 8 个模型.*用掉你在该服务的点数/);
  // The choice can be made before any key is set, and does nothing until one is.
  assert.match(await hint.innerText(), /配好密钥后/);
  await save();
  assert.equal(saved().autoFill3dModels, true);
  assert.match(await panel(), /已打开自动生成/);
  // A slot put back is a slot without a model file, which the next round makes and pays for again.
  assert.match(await panel(), /「还原默认」换回游戏自带的模型，但下次改完游戏会再生成一次、再用点数/);
  await open();
  assert.equal(await automatic.isChecked(), true);
  // A route that makes nothing by itself has no such choice.
  for (const [route, count] of [
    ['meshy', 1],
    ['hunyuan3d', 1],
    ['rodin', 1],
    ['agent', 0],
    ['tripo-cli', 0],
    ['tripo', 1]
  ]) {
    await page.getByTestId('route-preferred-3d').selectOption(route);
    assert.equal(await automatic.count(), count, route);
  }
  await automatic.uncheck();
  await save();
  assert.equal(saved().autoFill3dModels, false);
  assert.match(await panel(), /不点就不会生成/);
});

// The studio's selects took the dialog's white text on the browser's white field: each read as an empty box.
test("AI Center's studio settings show each agent's model and effort, phase by phase, readably", { skip }, async t => {
  // The studio's settings are in the view of the local agents.
  const page = await openWing(t, { preferredBrain: 'local-cli', studio: true });
  await page.getByTestId('open-more-menu').click();
  await page.getByTestId('open-byok-modal').click();
  const settings = page.getByTestId('studio-settings');
  await settings.waitFor();
  for (const kind of ['codex', 'claude']) {
    for (const phase of ['plan', 'build', 'fix']) {
      await settings.getByTestId(`studio-model-${kind}-${phase}`).waitFor();
      await settings.getByTestId(`studio-effort-${kind}-${phase}`).waitFor();
    }
  }
  // The visible auto choice must not turn into a saved override on unrelated edits.
  for (const id of ['codex-plan', 'codex-build', 'claude-fix'])
    assert.equal(await settings.getByTestId('studio-effort-' + id).inputValue(), 'auto');
  assert.match(await settings.getByTestId('codex-effort-help').textContent(), /手动指定的阶段强度优先/);
  const buildEffort = await settings.getByTestId('studio-effort-codex-build').locator('option:checked').innerText();
  assert.match(buildEffort, /自动匹配/);
  await settings.getByTestId('codex-align-effort').click();
  for (const phase of ['fix', 'review']) {
    assert.equal(await settings.getByTestId('studio-effort-codex-' + phase).inputValue(), buildEffort.split(' · ')[1]);
    assert.equal(
      await settings.getByTestId('studio-model-codex-' + phase).inputValue(),
      await settings.getByTestId('studio-model-codex-build').inputValue()
    );
  }
  assert.equal(await settings.getByTestId('studio-effort-codex-plan').inputValue(), 'auto');
  assert.equal(await settings.getByTestId('studio-effort-claude-fix').inputValue(), 'auto');
  const fix = settings.getByTestId('studio-effort-codex-fix');
  await fix.selectOption('auto');
  assert.equal(await fix.inputValue(), 'auto');
  assert.match(await fix.locator('option:checked').innerText(), /自动匹配/);
  const unreadable = await settings.evaluate(block =>
    [...block.querySelectorAll('select')]
      .map(select => {
        const style = getComputedStyle(select);
        return {
          id: select.dataset.testid || select.name || '',
          color: style.color,
          background: style.backgroundColor
        };
      })
      .filter(seen => seen.color === seen.background)
  );
  assert.deepEqual(unreadable, []);
});
