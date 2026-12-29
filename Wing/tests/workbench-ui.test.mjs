// SPDX-License-Identifier: Apache-2.0
// The workbench as a creator meets it: the hub the first time, with what Wing found to make games with, and the last
// project after that; a build that shows its stage and step, is still there after a reload and stops on the creator's
// word; a project deleted only after asking, and back from the recycle bin; a game's health in one tab; Chinese typed
// with an input method not sent half-way; a layout that fits a laptop and keeps the stage on a phone; and a stage check
// that leaves the game as the creator left it, with the keys going to the game after a scene tab.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
import { bundledEgs } from '../server/egs-install.mjs';
import { createWingServer } from '../server/index.mjs';
import { recordBuild } from '../server/game-health.mjs';

const wingDir = path.resolve(import.meta.dirname, '..');
const fixtureGames = path.join(wingDir, 'tests', 'fixtures', 'games');
const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench in Chromium';

function tempDir(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wing-${name}-`));
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  });
  return dir;
}

/**
 * A workbench with its own home, the given AI settings, copies of the given official templates and of the given games
 * of the creator's own, open in a page of the given size. The games are early single-file Wing games kept as fixtures.
 * `prepare(home)` may put projects in the home before Wing starts.
 */
async function openWing(
  t,
  {
    providers = { preferredBrain: 'builtin-synth' },
    templates = [],
    games = ['catch-the-moon'],
    viewport,
    egs,
    deferStage = false,
    prepare
  } = {}
) {
  const { chromium } = await import('playwright-core');
  const home = tempDir(t, 'ui-home');
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  fs.writeFileSync(path.join(home, 'providers.local.json'), JSON.stringify(providers));
  const gamesRoot = path.join(home, 'games');
  for (const template of templates) {
    fs.cpSync(path.join(wingDir, 'games', template), path.join(gamesRoot, template), { recursive: true });
  }
  for (const game of games) {
    fs.cpSync(path.join(fixtureGames, game), path.join(gamesRoot, game), { recursive: true });
  }
  prepare?.(home);
  const app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true, egs });
  const browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  t.after(async () => {
    await browser.close();
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
  });
  const page = await browser.newPage({ viewport: viewport ?? { width: 1440, height: 900 } });
  const stageUrl = url => url.origin === app.orchestrator.previewOrigin && url.pathname === '/stage.html';
  if (deferStage)
    await page.route(stageUrl, route =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Editor fixture</title>' })
    );
  await page.goto(app.url);
  return { page, app, home, gamesRoot, resumeStage: () => page.unroute(stageUrl) };
}

test('the roadmap counts built steps and opens only the chosen card when titles repeat', { skip }, async t => {
  const { page } = await openWing(t, {
    deferStage: true,
    prepare(home) {
      const file = path.join(home, 'games/catch-the-moon/wing.project.json');
      const project = JSON.parse(fs.readFileSync(file, 'utf8'));
      project.plan = {
        milestones: [
          { title: '接住月亮', done: true, build: '接住第一颗月亮' },
          { title: '接住月亮', build: '连续接住三颗月亮' }
        ]
      };
      fs.writeFileSync(file, JSON.stringify(project));
    }
  });
  const by = id => page.getByTestId(id);
  await by('roadmap-toggle').click();
  await by('roadmap-step-1').click();
  assert.equal(await by('roadmap-card-0').count(), 0);
  assert.match(await by('roadmap-card-1').innerText(), /连续接住三颗月亮/);
  assert.match(await by('roadmap-toggle').innerText(), /1\s*\/\s*2/);
  assert.equal(await by('roadmap-step-1').getAttribute('aria-current'), 'step');
});

test('a paused preview waits across reloads and clears its message after an explicit retry', { skip }, async t => {
  const { page } = await openWing(t, { deferStage: true });
  const id = 'b-111111111111';
  const draft = {
    id,
    revision: 0,
    brief: '开一家茶馆',
    choices: { build: 'core' },
    shape: { dimension: '2d', orientation: 'portrait' },
    page: {
      title: '茶馆',
      pitch: '为客人泡茶',
      asks: [],
      decided: [],
      later: [],
      first: { play: '泡一壶茶' },
      whole: { steps: '1 步', most: 1 }
    },
    references: [],
    looks: [],
    looksState: 'drawable',
    looksNote: '',
    looksPaused: true,
    looksFor: { dimension: '2d', orientation: 'portrait', answers: [] }
  };
  let draws = 0;
  await page.route('**/api/briefs/' + id, route => route.fulfill({ json: { draft } }));
  await page.route('**/api/briefs/' + id + '/looks', route => {
    draws++;
    const look = { id: 'look-2-1', name: '茶园', desc: '春日', from: 'drawn', imageUrl: '/favicon.ico' };
    return route.fulfill({ json: { draft: { ...draft, looksState: 'drawn', looks: [look], looksPaused: false } } });
  });
  await page.evaluate(
    draft =>
      localStorage.setItem(
        'egret-wing-ideas',
        JSON.stringify([
          {
            id: 'paused-idea',
            draft: draft.id,
            words: draft.brief
          }
        ])
      ),
    draft
  );
  await page.reload();
  await page.getByTestId('brief-sign').click();
  const retry = page.getByTestId('brief-draw');
  await retry.waitFor();
  assert.equal(draws, 0);
  await retry.click();
  await page.getByTestId('brief-look-look-2-1').waitFor();
  assert.equal(draws, 1);
  assert.equal(await retry.count(), 0);
  assert.doesNotMatch(await page.getByTestId('brief-looks').innerText(), /已暂停/);
});

test('an evicted brief leaves its description and unsent note recoverable after reload', { skip }, async t => {
  const { page } = await openWing(t, { deferStage: true });
  await page.evaluate(() => {
    localStorage.setItem(
      'egret-wing-ideas',
      JSON.stringify([
        {
          id: 'recover-idea',
          words: '开一家茶馆',
          draft: 'b-abcde1234567',
          said: { notes: '给常客留座' }
        }
      ])
    );
  });
  await page.reload();
  await page.getByTestId('brief-sign').click();
  assert.match(await page.getByTestId('spark-failed').innerText(), /开一家茶馆[\s\S]*给常客留座/);
  await page.getByTestId('brief-back').click();
  assert.equal(await page.getByTestId('new-spark-textarea').inputValue(), '开一家茶馆\n给常客留座');
});

test('table drafts preview typed changes, stay with the project and save only on confirmation', { skip }, async t => {
  // Isolate editor actions from the games' render loops on software GPUs. Keep the real template
  // files and HTTP server. At the end boot the saved game and verify the card value it actually reads.
  const { page, home, gamesRoot, app, resumeStage } = await openWing(t, {
    deferStage: true,
    templates: ['five-lanterns', 'lantern-bay-market'],
    games: []
  });
  // The browser and the workbench server share the test worker. The first save also copies and
  // scaffolds a full game, so track its HTTP completion separately from a normal edit.
  const get = id => page.getByTestId(id);
  const select = get('project-select');
  await get('project-hub').waitFor();
  await select.selectOption('five-lanterns');
  await get('project-hub').waitFor({ state: 'hidden' });
  const open = async () => {
    await get('dock-tab-tuning').click();
    await get('subtab-tables').click();
    await get('table-select').selectOption('cards');
  };
  await open();
  const cell = get('cell-cards-0-value');
  assert.equal(await cell.inputValue(), '6');
  const source = path.join(gamesRoot, 'five-lanterns', 'tables.json');
  const before = fs.readFileSync(source, 'utf8');
  const saves = [];
  page.on('request', r => {
    if (r.url().endsWith('/tables') && r.method() === 'POST') saves.push(r.url());
  });
  await cell.fill('-');
  assert.ok(await get('table-save').isDisabled());
  await cell.fill('12');
  await select.selectOption('lantern-bay-market');
  await page.locator('[data-testid="table-select"] option[value="boardLayouts"]').waitFor({ state: 'attached' });
  assert.equal(await get('table-diff').count(), 0);
  await select.selectOption('five-lanterns');
  await open();
  assert.equal(await cell.inputValue(), '12');
  await get('table-tools').locator('summary').click();
  await get('table-column').selectOption(JSON.stringify(['value']));
  assert.equal(await get('grid-value-0').inputValue(), '12');
  assert.equal(await get('grid-value-1').inputValue(), '4');
  assert.equal(await get('grid-value-3').count(), 0, 'a guard card has no attack damage');
  assert.match(await get('table-summary').innerText(), /均值.*范围/);
  await get('grid-value-0').fill('10');
  assert.equal(await cell.inputValue(), '10');
  await get('grid-value-0').fill('12');
  await get('grid-check-1').uncheck();
  // The review must have space of its own. A floating footer can cover the fieldset's controls on Windows.
  const fields = await page.locator('.balance-editor fieldset').boundingBox();
  const review = await get('table-diff').boundingBox();
  assert.ok(fields.height > 0 && fields.y + fields.height <= review.y);
  await get('table-scale').click();
  assert.equal(await cell.inputValue(), '13.2');
  assert.equal(await get('grid-value-1').inputValue(), '4');
  await get('table-discard').click();
  await cell.fill('12');
  await get('table-search').fill('灯花');
  await get('table-column').selectOption(JSON.stringify(['value']));
  await get('table-percent').fill('50');
  await get('table-scale').click();
  assert.equal(await cell.inputValue(), '18');
  assert.match(await get('table-diff').innerText(), /6\s*→\s*18/);
  // Exercise the real HTTP endpoint. Substitute only the model, leaving browser networking alone.
  const settings = app.byok.loadRawConfig();
  app.byok.loadRawConfig = () => ({ ...settings, preferredBrain: 'openai', openai: { apiKey: 'fixture' } });
  let sent;
  app.byok.generateMultimodalText = async ({ userPrompt }) => {
    sent = JSON.parse(userPrompt);
    return { provider: 'fixture', text: JSON.stringify({ changes: [{ id: 'c0', value: 14 }], summary: '只调整灯花' }) };
  };
  await get('table-goal').fill('调整数值');
  await get('table-suggest').click();
  await page.getByText('只调整灯花').waitFor();
  app.byok.loadRawConfig = () => settings;
  assert.equal(sent.cells.length, 1);
  assert.equal(sent.cells[0].value, 18);
  assert.equal(await cell.inputValue(), '18');
  assert.ok(await get('table-save').isDisabled());
  await get('table-accept').click();
  assert.equal(await cell.inputValue(), '14');
  assert.deepEqual(saves, []);
  // Measure dispatch, arrival and completion separately. This save switches the stage to a new project.
  const started = Date.now();
  const pathToSave = '/api/projects/five-lanterns/tables';
  const received = (req, res) => {
    if (req.url !== pathToSave || req.method !== 'POST') return;
    t.diagnostic('Template save received after ' + (Date.now() - started) + ' ms');
    res.once('finish', () =>
      t.diagnostic('Template save finished after ' + (Date.now() - started) + ' ms, HTTP ' + res.statusCode)
    );
  };
  app.server.prependListener('request', received);
  const saveButton = get('table-save');
  assert.ok(await saveButton.isEnabled());
  const [saved] = await Promise.all([
    page.waitForResponse(res => res.request().method() === 'POST' && res.url() === app.url + pathToSave, {
      timeout: 60_000
    }),
    saveButton.click(),
    page
      .waitForRequest(req => req.method() === 'POST' && req.url() === app.url + pathToSave)
      .then(() => t.diagnostic('Browser reported the save request after ' + (Date.now() - started) + ' ms'))
  ]).finally(() => app.server.off('request', received));
  assert.equal(saved.status(), 200);
  const result = await saved.json();
  assert.equal(result.autoForked, true);
  assert.notEqual(result.projectId, 'five-lanterns');
  await page.waitForFunction(
    id => document.querySelector('[data-testid="project-select"]').value === id,
    result.projectId,
    { timeout: 60_000 }
  );
  const fork = await select.inputValue();
  const target = path.join(home, 'projects', fork, 'tables.json');
  assert.equal(fs.readFileSync(source, 'utf8'), before);
  assert.equal(JSON.parse(fs.readFileSync(target)).cards.rows[0].value, 14);
  await open();
  assert.equal(await cell.inputValue(), '14');
  await cell.fill('15');
  const other = JSON.parse(fs.readFileSync(target));
  other.cards.rows[0].value = 17;
  fs.writeFileSync(target, JSON.stringify(other));
  await get('table-save').click();
  await page.getByText(/配表已在其他地方更改/).waitFor();
  assert.equal(await cell.inputValue(), '15');
  assert.ok(await get('table-save').isDisabled());
  fs.writeFileSync(target, '{');
  await get('table-discard').click();
  await page.getByText(/重载失败，已保留草稿/).waitFor();
  assert.equal(await cell.inputValue(), '15');
  fs.writeFileSync(target, JSON.stringify(other));
  await get('table-discard').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="cell-cards-0-value"]')?.value === '17');
  await cell.fill('13');
  await get('table-save').click();
  await get('table-diff').waitFor({ state: 'hidden' });
  assert.equal(JSON.parse(fs.readFileSync(target)).cards.rows[0].value, 13);
  assert.equal(saves.length, 3);
  await resumeStage();
  await page.reload();
  await select.selectOption(fork);
  await open();
  assert.equal(await cell.inputValue(), '13');
  const game = await page.getByTestId('main-stage-iframe').elementHandle();
  const frame = await game.contentFrame();
  await frame.waitForFunction(
    id => new URLSearchParams(location.search).get('project') === id && window.__wingController?.runtime.rawGame,
    fork,
    { timeout: 60_000 }
  );
  assert.equal(await frame.evaluate(() => window.__wingController.wing.table('cards')[0].value), 13);
});

/** A Codex stand-in that writes its plan at once, then takes a minute over each step, recording each call's process. */
function slowStudioCodex(t, pids) {
  const dir = tempDir(t, 'ui-agent');
  const game = path.join(dir, 'game.json');
  fs.writeFileSync(
    game,
    JSON.stringify({ gameMjs: fs.readFileSync(path.join(fixtureGames, 'catch-the-moon', 'game.mjs'), 'utf8') })
  );
  const env = {
    FAKE_AGENT_MODE: 'game',
    FAKE_AGENT_GAME: game,
    FAKE_AGENT_PID_FILE: pids,
    FAKE_AGENT_STUDIO_PAUSE_MS: '120000',
    FAKE_AGENT_STUDIO_PAUSE_AFTER: '1'
  };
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

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('the first time, the hub shows what Wing found; after that Wing opens the project opened last', {
  skip
}, async t => {
  // Only templates: the creator has no game yet.
  const { page } = await openWing(t, { templates: ['five-lanterns', 'lantern-bay-market'], games: [] });
  const hub = page.getByTestId('project-hub');
  await hub.waitFor();
  const services = hub.getByTestId('hub-services');
  await services.waitFor();
  // Every row says what a missing service leaves the games without.
  assert.match(await services.getByTestId('service-models').innerText(), /几何体/);
  assert.match(await services.getByTestId('service-voice').innerText(), /只显示文字/);
  assert.match(await services.getByTestId('service-writer').innerText(), /写游戏与改游戏/);

  await page.getByTestId('project-select').selectOption('lantern-bay-market');
  await hub.waitFor({ state: 'detached' });
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="project-select"]')?.value === 'lantern-bay-market'
  );
  // Not the first time any more: the stage, not the hub.
  await page.getByTestId('main-stage-iframe').waitFor();
  assert.equal(await page.getByTestId('project-hub').count(), 0);
});

test('a build shows its stage and step, is still there after a reload, and stops on the creator’s word', {
  skip
}, async t => {
  const pids = path.join(tempDir(t, 'ui-pids'), 'pids.txt');
  const { page, app } = await openWing(t, {
    providers: {
      preferredBrain: 'local-cli',
      preferredCli: 'codex',
      customCliPaths: { codex: slowStudioCodex(t, pids) }
    }
  });
  await page.getByTestId('open-new-spark').click();
  await page.getByTestId('new-spark-textarea').fill('在海湾里拾贝壳，退潮时贝壳露出来，涨潮前要回到岸上');
  // Without a page to read before it, the window says how long a game built in the studio takes.
  await page.getByTestId('spark-brief').uncheck();
  assert.match(await page.getByTestId('first-play-timing').innerText(), /一小时左右/);
  await page.getByTestId('new-spark-submit').click();

  const run = page.getByTestId('spark-progress-banner');
  await run.locator('.build-stages li.active', { hasText: '搭建 1/2' }).waitFor({ timeout: 60_000 });
  await run.getByTestId('spark-progress-banner-steps').getByText('海湾与拾贝').waitFor();
  await run.getByTestId('spark-progress-banner-steps').getByText('潮汐与结局').waitFor();
  assert.match(await run.getByTestId('spark-progress-banner-agent').innerText(), /^OpenAI Codex CLI/);
  assert.match(await run.innerText(), /可以关掉这个窗口/);
  // No picture characters in the build's lines.
  assert.doesNotMatch(await run.innerText(), /\p{Extended_Pictographic}/u);

  // A reload does not lose the build: the topbar shows where it is.
  await page.reload();
  const chip = page.getByTestId('builds-chip');
  await chip.waitFor();
  assert.match(await chip.innerText(), /搭建 · 第 1\/2 步/);
  // The hub shows the game being made.
  await page.getByTestId('open-project-hub').click();
  await page.getByTestId('project-hub').getByTestId('hub-creating').waitFor();

  // Stopping asks first, then ends the build and its agent, and makes no game.
  await chip.click();
  const list = page.getByTestId('builds-list');
  await list.locator('[data-testid$="-stop"]').first().click();
  const confirm = page.getByTestId('confirm-dialog');
  await confirm.waitFor();
  assert.match(await confirm.innerText(), /新游戏不会创建/);
  await page.getByTestId('confirm-ok').click();
  await list.getByText('已停止').waitFor({ timeout: 30_000 });
  await chip.waitFor({ state: 'detached' });
  const catalog = await (await fetch(`${app.url}/api/workspace`)).json();
  assert.deepEqual(
    catalog.userProjects.map(project => project.id),
    ['catch-the-moon']
  );
  const calls = fs.readFileSync(pids, 'utf8').trim().split('\n').map(Number);
  const deadline = Date.now() + 10_000;
  while (calls.some(alive) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(calls.filter(alive), []);
});

/** A picture of a game, 640 × 360: blocks of colours chosen by `seed`. */
function gamePicture(seed) {
  const width = 640;
  const height = 360;
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const block = Math.floor(y / 40) * 16 + Math.floor(x / 40);
      const at = (y * width + x) * 4;
      rgba[at] = (block * 37 * seed) % 256;
      rgba[at + 1] = (block * 91 + seed * 53) % 256;
      rgba[at + 2] = (x + seed * 70) % 256;
      rgba[at + 3] = 255;
    }
  }
  return encodeRgbaToPng(width, height, rgba);
}

test('a build shows its pictures as they are taken, and plays the version being made on the stage until it ends', {
  skip
}, async t => {
  const pids = path.join(tempDir(t, 'ui-film-pids'), 'pids.txt');
  const { page, app } = await openWing(t, {
    providers: {
      preferredBrain: 'local-cli',
      preferredCli: 'codex',
      customCliPaths: { codex: slowStudioCodex(t, pids) }
    }
  });
  await page.getByTestId('project-select').selectOption('catch-the-moon');
  await page.getByTestId('open-new-spark').click();
  await page.getByTestId('new-spark-textarea').fill('在海湾里拾贝壳，退潮时贝壳露出来，涨潮前要回到岸上');
  await page.getByTestId('spark-brief').uncheck();
  await page.getByTestId('new-spark-submit').click();
  const run = page.getByTestId('spark-progress-banner');
  await run.locator('.build-stages li.active', { hasText: '搭建 1/2' }).waitFor({ timeout: 60_000 });
  // Before the first picture, the build says where its pictures will show.
  await run.getByTestId('spark-progress-banner-film-empty').waitFor();

  // The agent takes two pictures of its game in its scratch folder; they come in, the newest large, with its step.
  const copy = [...app.orchestrator.studioDirs.values()][0];
  const scratch = path.join(copy, '.wing', 'scratch');
  fs.mkdirSync(scratch, { recursive: true });
  fs.writeFileSync(path.join(scratch, 'check-1.png'), gamePicture(1));
  await run.getByTestId('spark-progress-banner-film-latest').waitFor({ timeout: 20_000 });
  fs.writeFileSync(path.join(scratch, 'check-2.png'), gamePicture(2));
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="spark-progress-banner-film-strip"] .film-thumb').length === 2,
    null,
    { timeout: 20_000 }
  );
  assert.match(await run.getByTestId('spark-progress-banner-film-latest').innerText(), /刚刚 · 第 1 步/);
  assert.match(await run.getByTestId('spark-progress-banner-film').innerText(), /制作现场\s*2 张/);

  // The version being made plays on the stage: the window closes, the stage says what it is, and its saves are its own.
  await run.getByTestId('spark-progress-banner-watch').click();
  await page.getByTestId('spark-progress-banner').waitFor({ state: 'detached' });
  const ribbon = page.getByTestId('draft-ribbon');
  await ribbon.waitFor();
  assert.match(await ribbon.innerText(), /制作中的版本[\s\S]*未完成，存档不会保留/);
  const studioId = path.basename(copy);
  const frameSrc = () => page.getByTestId('main-stage-iframe').getAttribute('src');
  assert.match(await frameSrc(), new RegExp(`project=${studioId}&draft=1`));
  const stage = () => page.frames().find(frame => frame.url().includes(`project=${studioId}`));
  for (let tries = 0; tries < 100 && !stage(); tries++) await page.waitForTimeout(100);
  await stage().waitForFunction(() => document.readyState === 'complete');
  const stored = await stage().evaluate(id => {
    localStorage.setItem('best', '42');
    return { kept: sessionStorage.getItem(`wing-draft:${id}:best`), read: localStorage.getItem('best') };
  }, studioId);
  assert.deepEqual(stored, { kept: '42', read: '42' });
  assert.match(await page.getByTestId('draft-note').innerText(), /不会打断制作/);

  // The version being made is only played: Alt+P, like the button it stands for, neither pauses it nor opens editing.
  const pauseButton = page.getByTestId('btn-pause-resume');
  assert.equal(await pauseButton.isDisabled(), true);
  await page.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, code: 'KeyP', bubbles: true }))
  );
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.causal-bar.edit-mode-bar').count(), 0);
  assert.equal((await pauseButton.innerText()).trim(), '暂停并编辑画面');

  // The agent changes a file of its copy: the stage offers to load it again, and never does it by itself.
  const before = await frameSrc();
  const main = fs.existsSync(path.join(copy, 'src', 'main.ts'))
    ? path.join(copy, 'src', 'main.ts')
    : path.join(copy, 'game.mjs');
  fs.appendFileSync(main, '\n// a change while the creator plays\n');
  const pill = page.getByTestId('draft-refresh');
  await pill.waitFor({ timeout: 20_000 });
  assert.match(await pill.innerText(), /AI 又改了 1 个文件 · 刷新看看/);
  assert.equal(await frameSrc(), before);
  await pill.click();
  await pill.waitFor({ state: 'detached' });
  assert.notEqual(await frameSrc(), before);

  // The stage's switch goes back to the current version and to the version being made again.
  await page.getByTestId('draft-switch-current').click();
  await ribbon.waitFor({ state: 'detached' });
  assert.match(await frameSrc(), /project=catch-the-moon/);
  // The current version comes back running, with no editing bar over it.
  assert.equal(await page.locator('.causal-bar.edit-mode-bar').count(), 0);
  assert.equal((await pauseButton.innerText()).trim(), '暂停并编辑画面');
  await page.getByTestId('draft-switch-draft').click();
  await ribbon.waitFor();

  // The topbar shows the newest picture; any picture opens the viewer, which pages with the arrows and closes on Esc.
  const chip = page.getByTestId('builds-chip');
  await chip.getByTestId('builds-chip-thumb').waitFor();
  await chip.click();
  const list = page.getByTestId('builds-list');
  await list.locator('[data-testid$="-film-latest"]').click();
  const viewer = page.getByTestId('film-viewer');
  await viewer.getByText('第 2 / 2 张').first().waitFor();
  await page.keyboard.press('ArrowLeft');
  await viewer.getByText('第 1 / 2 张').first().waitFor();
  assert.match(await viewer.getByTestId('film-viewer-facts').innerText(), /第 1 步/);
  // A picture of a game that is not made yet cannot be sent to another game's desk.
  assert.equal(await viewer.getByTestId('film-ask').count(), 0);
  await page.keyboard.press('Escape');
  await viewer.waitFor({ state: 'detached' });

  // When the build ends, the stage plays the current version again and says so.
  await list.locator('[data-testid$="-stop"]').first().click();
  await page.getByTestId('confirm-ok').click();
  await ribbon.waitFor({ state: 'detached', timeout: 30_000 });
  assert.match(await page.getByTestId('stage-notice').innerText(), /这次制作结束了，舞台已切回当前版本/);
  assert.match(await frameSrc(), /project=catch-the-moon/);
  assert.equal(await page.getByTestId('draft-switch').count(), 0);
});

test('a project is deleted only after asking, and comes back from the recycle bin', { skip }, async t => {
  // The editor switches stages on fork and delete. Start the real game once, from the restored copy.
  const { page, home, resumeStage } = await openWing(t, { templates: ['five-lanterns'], games: [], deferStage: true });
  const hub = page.getByTestId('project-hub');
  await hub.waitFor();
  await page.getByTestId('btn-fork-five-lanterns').click();
  await hub.waitFor({ state: 'detached' });
  const id = await page.getByTestId('project-select').inputValue();
  assert.notEqual(id, 'five-lanterns');
  const project = path.join(home, 'projects', id);
  const contents = dir =>
    ['wing.project.json', 'src/main.ts', 'tables.json'].map(file => fs.readFileSync(path.join(dir, file)));
  const original = contents(project);
  assert.equal(JSON.parse(original[0]).id, id);

  await page.getByTestId('open-project-hub').click();
  const card = page.getByTestId(`user-proj-card-${id}`);
  await card.waitFor();
  await page.getByTestId(`btn-delete-proj-${id}`).click();
  const confirm = page.getByTestId('confirm-dialog');
  await confirm.waitFor();
  assert.match(await confirm.innerText(), /最近删除/);
  // Cancelling, or Escape, keeps it.
  await page.keyboard.press('Escape');
  await confirm.waitFor({ state: 'detached' });
  assert.equal(await card.count(), 1);
  assert.deepEqual(contents(project), original);

  await page.getByTestId(`btn-delete-proj-${id}`).click();
  await page.getByTestId('confirm-ok').click();
  await card.waitFor({ state: 'detached' });
  assert.equal(fs.existsSync(project), false);
  const trash = path.join(home, 'trash');
  // The bin keeps its locks in `.locks` beside the entries, and lists no name that starts with a dot.
  const entries = fs.readdirSync(trash).filter(name => !name.startsWith('.'));
  assert.equal(entries.length, 1);
  const entry = path.join(trash, entries[0]);
  assert.deepEqual(contents(path.join(entry, 'project')), original);
  const bin = page.getByTestId('hub-trash');
  await bin.locator('summary').click();
  await page.getByTestId(`trash-restore-${id}`).click();
  await card.waitFor();
  assert.equal(await page.getByTestId('hub-trash').count(), 0);
  assert.equal(fs.existsSync(entry), false);
  assert.deepEqual(contents(project), original);

  await resumeStage();
  // Selecting a restored copy must not boot a provisional stage and replace it after the project loads.
  const launches = [];
  page.on('request', request => {
    if (!request.isNavigationRequest()) return;
    const url = new URL(request.url());
    if (url.pathname === '/stage.html' && url.searchParams.get('project') === id) launches.push(url.href);
  });
  await card.getByRole('button', { name: '打开', exact: true }).click();
  await hub.waitFor({ state: 'detached' });
  const game = await page.getByTestId('main-stage-iframe').elementHandle();
  const frame = await game.contentFrame();
  await frame.waitForFunction(
    id =>
      new URLSearchParams(location.search).get('project') === id &&
      window.__wingController?.runtime.latestState?.scene === 'title' &&
      document.hasFocus() &&
      document.activeElement === document.body,
    id
  );
  // The stage takes focus when it is ready. Send one real key without looking up and
  // focusing the body again while a software renderer is drawing the title.
  const timeout = AbortSignal.timeout(30_000);
  await Promise.race([page.keyboard.press('Enter'), once(timeout, 'abort').then(() => timeout.throwIfAborted())]);
  await frame.waitForFunction(() => window.__wingController.runtime.latestState?.scene === 'battle');
  assert.equal(launches.length, 1, JSON.stringify(launches));
});

test('a fast return waits for fresh project details and reopening retries a failed read', { skip }, async t => {
  const template = 'five-lanterns';
  const { page } = await openWing(t, { templates: [template], games: [], deferStage: true });
  const hub = page.getByTestId('project-hub');
  const select = page.getByTestId('project-select');
  await page.getByTestId('btn-fork-' + template).click();
  await hub.waitFor({ state: 'detached' });
  const id = await select.inputValue();
  const ready = page.locator(`iframe[data-testid="main-stage-iframe"][src*="project=${id}&"]`);
  await ready.waitFor({ state: 'attached' });

  // Return to the copy before the template can answer, then fail just the first read on return.
  const templateGate = Promise.withResolvers();
  const copyGate = Promise.withResolvers();
  let reads = 0;
  await page.route('**/api/projects/' + template, async route => {
    await templateGate.promise;
    await route.continue();
  });
  await page.route('**/api/projects/' + id, async route => {
    if (++reads > 1) return route.continue();
    await copyGate.promise;
    await route.fulfill({ status: 503, json: { error: '工程暂时不可用' } });
  });
  try {
    for (const project of [template, id]) {
      const request = page.waitForRequest('**/api/projects/' + project);
      await select.selectOption(project);
      await request;
    }
    const early = await ready.count();
    copyGate.resolve();
    await page.getByText('工程暂时不可用', { exact: true }).waitFor();
    const failed = await ready.count();
    await page.getByTestId('open-project-hub').click();
    const card = page.getByTestId('user-proj-card-' + id);
    await card.getByRole('button', { name: '打开', exact: true }).click();
    await hub.waitFor({ state: 'detached' });
    await ready.waitFor({ state: 'attached' });
    assert.deepEqual({ early, failed, reads }, { early: 0, failed: 0, reads: 2 });
  } finally {
    copyGate.resolve();
    templateGate.resolve();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test("a game's health shows its readiness, steps, playtest, review and stores in one tab", { skip }, async t => {
  const { page, home } = await openWing(t, {
    prepare(home) {
      const dir = path.join(home, 'projects', 'five-health');
      fs.cpSync(path.join(wingDir, 'games', 'five-lanterns'), dir, { recursive: true });
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
      fs.writeFileSync(
        path.join(dir, 'wing.project.json'),
        JSON.stringify({ ...meta, id: 'five-health', title: '五行体检' })
      );
      recordBuild(dir, {
        kind: 'edit',
        engineUsed: '本机 OpenAI Codex CLI',
        outcome: {
          worked: [{ phase: 'build', model: 'gpt-6.2-astra', effort: 'high', turns: 3 }],
          tests: { files: ['tests/rules.test.ts'], passed: 3, failed: [{ name: '守关人反击' }], skipped: 2, todo: 1 },
          playtests: [
            {
              round: 1,
              shell: { missingText: [] },
              journey: {
                phone: { fps: 22, slowdown: 4, on: 'battle' },
                screens: [{ id: 'battle', ui: [{ kind: 'many-primaries', zh: '2 个主按钮互相争抢（施放、收手）' }] }]
              }
            }
          ],
          review: {
            verdict: '能玩到结局，手机上偏卡',
            untold: ['未拍到最后一次施法'],
            issues: [
              { severity: 'major', area: 'feel', issue: 'Spells land flat.', zh: '施法没有打击感', fix: 'Shake.' }
            ]
          }
        }
      });
    }
  });
  await page
    .getByTestId('project-hub')
    .waitFor({ state: 'detached' })
    .catch(() => {});
  await page.getByTestId('project-select').selectOption('five-health');
  await page.getByTestId('dock-tab-health').click();
  const health = page.getByTestId('health-panel');
  await health.getByTestId('health-score').waitFor();
  assert.match(await health.getByTestId('health-score').innerText(), /\/18/);
  assert.match(await health.getByTestId('health-last-build').innerText(), /本机 OpenAI Codex CLI/);
  assert.match(await health.getByTestId('health-playtest').innerText(), /每秒 22 帧，会卡顿/);
  assert.match(await health.getByTestId('health-playtest').innerText(), /2 个主按钮互相争抢/);
  // The reviewer's issue, in the creator's language, not only a count.
  assert.match(await health.getByTestId('health-issues').innerText(), /施法没有打击感/);
  assert.match(await health.getByTestId('health-tests').innerText(), /守关人反击，2 个跳过，1 个待实现/);
  assert.match(await health.getByTestId('health-untold').innerText(), /1 条缺少验证依据[\s\S]*未拍到最后一次施法/);
  await page.route('**/projects/five-health/health/check', route =>
    route.fulfill({ status: 503, json: { error: '请稍后再试' } })
  );
  await health.getByTestId('health-recheck').click();
  await health.getByRole('alert').waitFor();
  assert.match(await health.getByRole('alert').innerText(), /仍显示上次记录.*请稍后再试/);
  assert.match(await health.getByTestId('health-tests').innerText(), /守关人反击/);
  assert.ok((await health.getByTestId('health-release').innerText()).includes('微信'));
  await health.getByTestId('health-fix-missing').waitFor();

  // A re-check can leave an issue unconfirmed. Keep it visible and out of requests for automatic fixes.
  const issue = { severity: 'blocker', issue: 'Cannot resume.', zh: '无法继续游戏' };
  const review = health.getByTestId('health-review');
  const score = health.getByTestId('health-review-score').locator('strong');
  const recheck = async (fixed, unsure) => {
    await page.getByTestId('dock-tab-chat').click();
    recordBuild(path.join(home, 'projects', 'five-health'), {
      outcome: { review: { issues: [issue], polished: 1, recheck: { fixed, unsure, open: [], fresh: [] } } }
    });
    await page.getByTestId('dock-tab-health').click();
    await review.waitFor();
  };
  await recheck([], [issue]);
  assert.equal(await score.innerText(), '1');
  assert.match(await review.getByTestId('health-unsure').innerText(), /1 个问题待复核[\s\S]*无法继续游戏/);
  assert.doesNotMatch(await review.innerText(), /重要问题都已解决/);
  assert.equal(await review.getByRole('button', { name: '让 AI 按评审修改' }).count(), 0);
  await recheck([issue], []);
  assert.equal(await score.innerText(), '0');
  assert.match(await review.innerText(), /重要问题都已解决/);
  assert.equal(await review.getByTestId('health-unsure').count(), 0);

  // The hub's card says how far the game is, once it has read the game's health: the card shows before it, empty, and
  // the Windows runner read it then.
  await page.getByTestId('open-project-hub').click();
  const card = page.getByTestId('hub-health-five-health');
  await card.filter({ hasText: /上线准备 \d+\/18/ }).waitFor();
  assert.match(await card.innerText(), /上线准备 \d+\/18/);
});

test('Enter that picks a word of an input method does not send the half-typed request', { skip }, async t => {
  const { page } = await openWing(t, { games: ['catch-the-moon', 'mist-ferry'] });
  await page.getByTestId('project-select').selectOption('mist-ferry');
  const sent = [];
  page.on('request', request => {
    if (request.url().includes('/iterate')) sent.push(request.url());
  });
  const input = page.getByTestId('chat-input');
  await input.fill('把雾');
  await input.evaluate(element =>
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true })
    )
  );
  await input.evaluate(element =>
    element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true }))
  );
  await page.waitForTimeout(400);
  assert.deepEqual(sent, []);
  assert.equal(await input.inputValue(), '把雾');
  assert.equal(await input.isDisabled(), false);
});

test('the workbench fits a laptop in one row and keeps the stage on a phone', { skip }, async t => {
  const { page } = await openWing(t, {
    games: ['catch-the-moon', 'mist-ferry'],
    viewport: { width: 1280, height: 800 }
  });
  await page.getByTestId('project-select').selectOption('mist-ferry');
  await page.getByTestId('main-stage-iframe').waitFor();
  const laptop = await page.evaluate(() =>
    [...document.querySelectorAll('.wing-topbar button, .wing-topbar select')]
      .filter(el => el.offsetParent !== null)
      .map(el => {
        const box = el.getBoundingClientRect();
        return { text: el.textContent.trim().slice(0, 10), height: box.height, right: box.right };
      })
      // A label that wraps to a second line is over 44 pixels high; the logo is 42.
      .filter(box => box.height > 44 || box.right > window.innerWidth)
  );
  assert.deepEqual(laptop, []);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const phone = await page.evaluate(() => {
    const stage = document.querySelector('.stage-zone').getBoundingClientRect();
    const controls = [...document.querySelectorAll('.wing-topbar button, .wing-topbar select')]
      .filter(el => el.offsetParent !== null)
      .map(el => el.getBoundingClientRect());
    const overlaps = controls.some((a, i) =>
      controls.some(
        (b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
      )
    );
    return { stage: stage.width, stageHeight: stage.height, page: document.documentElement.scrollWidth, overlaps };
  });
  assert.ok(phone.stage >= 360, `the stage is ${phone.stage} wide`);
  assert.ok(phone.stageHeight >= 360, `the stage is ${phone.stageHeight} high`);
  assert.equal(phone.page, 390);
  assert.equal(phone.overlaps, false);
  // The project hub is reached by its own button, not by another one lying over it.
  await page.getByTestId('open-project-hub').click();
  await page.getByTestId('project-hub').waitFor();
});

test('opening a project plays nothing; the stage check asked for leaves no save; a scene tab gives the keys to the game', {
  skip
}, async t => {
  const { page, app, resumeStage } = await openWing(t, {
    templates: ['cloudlight-watch'],
    games: [],
    deferStage: true
  });
  // The title scene is selected before its cover has loaded and before the game can run an audit.
  // Hold that real request through the first readiness check, then let the real image and game run.
  let release;
  const cover = new Promise(resolve => (release = resolve));
  await page.route(
    '**/assets/front-plate.png*',
    async route => {
      await cover;
      await route.continue();
    },
    { times: 1 }
  );
  await resumeStage();
  const stageLoads = [];
  const checks = [];
  page.on('framenavigated', frame => {
    if (/stage\.html/.test(frame.url())) stageLoads.push(frame.url());
  });
  page.on('request', request => {
    if (/\/audit$/.test(request.url()) && request.method() === 'POST') checks.push(request.url());
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByTestId('project-select').selectOption('cloudlight-watch');
  const stage = await (await page.getByTestId('main-stage-iframe').elementHandle()).contentFrame();
  assert.ok(stage);
  await stage.waitForURL(
    url => url.pathname === '/stage.html' && url.searchParams.get('project') === 'cloudlight-watch',
    { waitUntil: 'commit' }
  );
  const titleReady = () =>
    stage.waitForFunction(
      () => {
        if (window.__stageBootError) throw Error(window.__stageBootError);
        const ctrl = window.__wingController;
        return (
          ctrl?.wing.scenes.current === 'title' && !!ctrl.runtime.stepOne && ctrl.runtime.latestState.scene === 'title'
        );
      },
      null,
      { timeout: 30_000 }
    );
  const check = page.getByRole('menuitem', { name: '快速试玩检查' });
  try {
    await stage.waitForFunction(() => window.__wingController?.wing.scenes.current === 'title');
    await page.getByTestId('open-more-menu').click();
    await check.waitFor();
    assert.match(await check.innerText(), /等待舞台就绪/);
    assert.ok(await check.isDisabled(), 'title setup must finish before the audit can be requested');
  } finally {
    release();
  }
  await titleReady();
  // Preserve the no-automatic-check observation window on a fully started stage.
  await page.waitForTimeout(8000);
  // Opening a project plays nothing of it: no check, no save the creator did not make.
  assert.deepEqual(checks, []);
  const saves = () => stage.evaluate(() => Object.keys(localStorage).filter(key => key.includes('cloudlight-watch')));
  assert.deepEqual(await saves(), [], 'opening the project saved nothing');
  const loadsBefore = stageLoads.length;

  // The check the creator asks for plays the game with made-up input, then puts the storage back and loads again.
  const url = app.url + '/api/projects/cloudlight-watch/audit';
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const log = {};
  try {
    const [response] = await Promise.all([
      page
        .waitForResponse(r => r.url() === url && r.request().method() === 'POST', { timeout: 60_000 })
        .then(r => {
          log.response = elapsed();
          return r;
        }),
      page
        .waitForEvent('framenavigated', {
          predicate: f => f === stage && f.url().includes('stage.html'),
          timeout: 60_000
        })
        .then(() => {
          log.reload = elapsed();
        }),
      check.click().then(() => {
        log.clicked = elapsed();
      })
    ]);
    assert.equal(response.status(), 200);
    const { lastAudit } = await response.json();
    assert.deepEqual(
      lastAudit.personas.map(p => p.id),
      ['novice', 'rusher', 'skilled', 'idle']
    );
    await titleReady();
    assert.deepEqual(checks, [url], 'one manual check submits exactly one report');
  } finally {
    t.diagnostic(`Audit (ms): ${JSON.stringify(log)}, POST count ${checks.length}`);
  }
  assert.deepEqual(await saves(), [], 'the check saved nothing the creator played');
  // The title as a first visit shows it: no voyage to continue, and none of Wing's buttons over the game's.
  const labels = await stage.evaluate(() => {
    const ui = window.__wingController.runtime.rawGame.ui;
    const found = [];
    for (let at = 0; at < ui.numChildren; at++) {
      const node = ui.getChildAt(at);
      if (node.label?.text && node.visible !== false) found.push(node.label.text);
    }
    return found;
  });
  assert.ok(!labels.includes('继续守岛') && !labels.includes('继续'), labels.join(' / '));
  assert.equal(stageLoads.length, loadsBefore + 1, stageLoads.join(' | '));

  await page.getByTestId('scene-pill-chart').click();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.testid), 'main-stage-iframe');
});

test('publishing keeps another window’s AppID and typing that followed the save click', { skip }, async t => {
  const { page, app } = await openWing(t, { deferStage: true });
  const by = id => page.getByTestId(id);
  await by('open-publish-modal').click();
  await by('release-drawer').locator('summary').click();
  const name = by('release-name-en');
  await name.fill('New title');
  const url = app.url + '/api/projects/catch-the-moon/release';
  const appId = 'wx1234567890abcdef';
  // The server lets go of an idle socket after some seconds, and refuses the request that takes it just then. The save
  // must not be sent twice, so it has a socket of its own, and the request before it leaves none behind.
  const ownSocket = { Connection: 'close' };
  const chosen = await page.request.put(url, { headers: ownSocket, data: { release: { wechat: { appId } } } });
  assert.ok(chosen.ok());

  const sent = Promise.withResolvers();
  const deliver = Promise.withResolvers();
  await page.route(
    url,
    async route => {
      const result = await route.fetch({ headers: { ...route.request().headers(), ...ownSocket } });
      sent.resolve(route.request().postDataJSON());
      await deliver.promise;
      await route.fulfill({ response: result });
    },
    { times: 1 }
  );
  await by('btn-save-release').click();
  try {
    const body = await sent.promise;
    assert.deepEqual(body.release, { name: { en: 'New title' } });
    await name.fill('Next draft');
  } finally {
    deliver.resolve();
  }
  await page.waitForFunction(id => document.querySelector('[data-testid=release-wechat-appid]')?.value === id, appId);
  assert.equal(await name.inputValue(), 'Next draft');
  assert.equal((await (await page.request.get(url)).json()).release.name.en, 'New title');
  const [saved] = await Promise.all([
    page.waitForResponse(r => r.url() === url && r.request().method() === 'PUT'),
    by('btn-save-release').click()
  ]);
  assert.equal((await saved.json()).release.name.en, 'Next draft');
});

test('the stage hears for as long as a dialog is open that it is covered, and once that it is not', {
  skip
}, async t => {
  const { page } = await openWing(t, { deferStage: true });
  // Said every eight seconds, and here every fifth of one.
  await page.addInitScript(() => {
    const every = window.setInterval;
    window.setInterval = (work, ms, ...rest) => every(work, ms === 8000 ? 200 : ms, ...rest);
    window.covered = [];
    window.addEventListener('message', ({ data }) => {
      if (data?.type === 'editor-cover') window.covered.push(data.visible && (data.playing ? 'note' : 'dialog'));
    });
  });
  await page.reload();
  await page.getByTestId('open-more-menu').click();
  await page.getByTestId('open-about').click();
  // The stage has an address once the project is there.
  const holder = await page.waitForSelector('[data-testid="main-stage-iframe"][src*="/stage.html"]');
  const stage = await holder.contentFrame();
  await stage.waitForFunction(() => window.covered.filter(Boolean).length > 3);
  assert.ok(!(await stage.evaluate(() => window.covered.includes('note'))));
  await page.keyboard.press('Escape');
  await stage.waitForFunction(() => window.covered.at(-1) === false);
  // The game goes on under a note, and the stage is told so each time.
  await page.getByTestId('open-quick-spark').click();
  await stage.waitForFunction(() => window.covered.slice(-3).every(what => what === 'note'));
  await page.locator('.modal-card').getByRole('button', { name: '关闭', exact: true }).click();
  await stage.waitForFunction(() => window.covered.at(-1) === false);
  const told = await stage.evaluate(() => window.covered.length);
  await page.waitForTimeout(700);
  assert.equal(await stage.evaluate(() => window.covered.length), told);
});

test('offline portrait 3D runs at the chosen stage size', { skip }, async t => {
  const { page, app } = await openWing(t);
  const response = await page.request.post(app.url + '/api/projects/spark-create', {
    data: { brief: '立体竖屏跑酷', choices: { dimension: '3d', orientation: 'portrait' }, attachments: [] }
  });
  assert.ok(response.ok());
  const { project } = await response.json();
  assert.deepEqual([project.width, project.height], [450, 800]);
  await page.setViewportSize({ width: 450, height: 800 });
  await page.goto(app.orchestrator.previewOrigin + '/stage.html?project=' + project.id);
  await page.waitForFunction(() => window.__wingController?.runtime || window.__stageBootError);
  assert.deepEqual(
    await page.evaluate(() => {
      const runtime = window.__wingController?.runtime;
      return window.__stageBootError || [runtime.designWidth, runtime.designHeight];
    }),
    [450, 800]
  );
});

test('EGS discards invitations after a restart in another window, even across an idle poll', {
  skip: skip || (!process.env.WING_TEST_EGS_BIN && 'Set WING_TEST_EGS_BIN for local room tests')
}, async t => {
  const { page, app } = await openWing(t, {
    deferStage: true,
    egs: {
      env: {
        ...process.env,
        EGS_BIN: process.env.WING_TEST_EGS_BIN,
        EGS_LOCAL_PORT: '',
        EGS_PROJECT: process.env.EGS_PROJECT || path.resolve(wingDir, '../GameServer')
      },
      lookup: async () => bundledEgs
    }
  });
  const control = async action => {
    const response = await page.request.fetch(app.url + '/api/egs/' + action, {
      method: action === 'status' ? 'GET' : 'POST',
      headers: { 'X-Wing-EGS': '1' }
    });
    assert.ok(response.ok());
    return response.json();
  };
  const start = async () => {
    let state = await control('start');
    for (let n = 0; state.phase !== 'ready' && n < 150; n++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      state = await control('status');
    }
    assert.equal(state.phase, 'ready');
    assert.ok(state.canPlay);
    return state;
  };
  const first = await start();
  await control('check');
  await page.clock.install();
  await page.getByTestId('open-more-menu').click();
  await page.getByTestId('open-egs').click();
  const panel = page.locator('.egs-panel');
  const play = panel.getByText('双人试玩', { exact: true });
  const invite = async room => {
    await play.click();
    await panel.locator('a').nth(2).waitFor();
    const ports = await panel.locator('a').evaluateAll(links => links.map(a => Number(new URL(a.href).port)));
    assert.deepEqual(ports, [room.port, room.port, room.port]);
  };
  await invite(first);
  await control('stop');
  const second = await start();
  assert.notEqual(first.instance, second.instance);
  await page.clock.fastForward(16000);
  await play.waitFor();
  assert.equal(await panel.locator('a').count(), 0);
  await invite(second);
  await control('stop');
  await page.clock.fastForward(16000);
  await panel.getByText('未连接', { exact: true }).waitFor();
  const third = await start();
  await page.clock.fastForward(16000);
  await invite(third);
});

test('multiplayer creation starts EGS and refuses public delivery until the endpoints are saved', {
  skip:
    skip || (!process.env.WING_TEST_EGS_BIN && 'Set WING_TEST_EGS_BIN to a trusted EGS 0.6.x, 0.7.x or 0.8.x binary')
}, async t => {
  const { page, app } = await openWing(t, {
    egs: {
      env: {
        ...process.env,
        EGS_BIN: process.env.WING_TEST_EGS_BIN,
        EGS_LOCAL_PORT: '',
        EGS_PROJECT: process.env.EGS_PROJECT || path.resolve(wingDir, '../GameServer')
      },
      lookup: async () => bundledEgs
    }
  });
  const by = id => page.getByTestId(id);
  const noHeader = await page.request.post(app.url + '/api/egs/start');
  assert.equal(noHeader.status(), 403);
  await by('open-new-spark').click();
  const idea = by('new-spark-textarea');
  await idea.fill('同屏双人离线小游戏');
  assert.equal(await by('spark-egs').isChecked(), false);
  await idea.fill('一场双人联机抢答游戏。先抢到问题的人回答。');
  assert.equal(await by('spark-egs').isChecked(), true);
  await by('spark-egs').uncheck();
  assert.equal(await by('spark-egs').isChecked(), false);
  await by('spark-egs').check();
  const [created] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/spark-create')),
    by('new-spark-submit').click()
  ]);
  assert.ok(created.ok());
  const { project } = await created.json();
  await by('open-more-menu').click();
  await by('open-egs').click();
  const dialog = page.locator('.egs-panel');
  await dialog.getByText('本地服务已连通', { exact: true }).waitFor();
  await dialog.getByText('双人试玩', { exact: true }).click();
  const take = async (name, seat) => {
    const [tab] = await Promise.all([page.context().waitForEvent('page'), dialog.getByRole('link', { name }).click()]);
    await tab.locator('body[data-state="ready"][data-seat="' + seat + '"]').waitFor();
    return tab;
  };
  const p1 = await take(/玩家一/, 'p1');
  const p2 = await take(/玩家二/, 'p2');
  const observer = await take(/旁观/, 'spectator');
  await p1.locator('#start').click();
  await observer.locator('body[data-phase="playing"]').waitFor();
  await p2.locator('#buzz').click();
  await p2.locator('[data-choice="0"]:enabled').waitFor();
  const sum = (await p2.locator('#question').textContent()).match(/\d+/g).reduce((t, n) => t + Number(n), 0);
  const correct = (await p2.locator('[data-choice] span').allTextContents()).indexOf(String(sum));
  assert.ok(correct >= 0);
  await p2.locator('[data-choice="' + correct + '"]').click();
  await observer.waitForFunction(() => /2 号\s*玩家\s*1\b/.test(document.body.innerText));
  await Promise.all([p1, p2, observer].map(tab => tab.close()));
  await dialog.getByText('停止本机房间').click();
  await dialog.getByText('未连接', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await by('open-publish-modal').click();
  await by('egs-publish-status').getByRole('button').click();
  assert.ok(await by('release-egs-enabled').isDisabled());
  const url = app.url + '/api/projects/' + project.id + '/export/playable.html';
  assert.equal((await page.request.get(url)).status(), 422);
  await by('release-egs-gateway').fill('https://play.example.com');
  assert.equal(await by('release-egs-lobby').inputValue(), 'https://play.example.com/lobby');
  const [saved] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/release') && r.request().method() === 'PUT'),
    by('btn-save-release').click()
  ]);
  assert.ok(saved.ok());
  const ok = await page.request.get(url);
  assert.ok(ok.ok());
  const html = await ok.text();
  assert.ok(html.includes('wss://play.example.com/v1/socket'));
  assert.ok(!html.includes('#ticket=p1.'));
});
