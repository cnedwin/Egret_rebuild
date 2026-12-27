// SPDX-License-Identifier: Apache-2.0
// Wing's official templates: whole games built in its studio and polished to its template standard, each the example
// of one of its skeletons.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { templatePayload } from '../scripts/pack-registry.mjs';
import { readWingNpmUpdate } from '../server/desktop-runtime.mjs';
import { checkProjectEngineUse } from '../server/engine-check.mjs';
import { DESIGN_CHINESE_FILE, DESIGN_SECTIONS, designSummary } from '../server/game-design.mjs';
import { runGameTests } from '../server/game-tests.mjs';
import { createWingServer } from '../server/index.mjs';
import { projectBoot, reconcileSlots } from '../server/play-preview.mjs';
import { gameIcon, readRelease } from '../server/release-kit.mjs';
import { FEATURED_TEMPLATE_IDS, templateCover, templateCovers, templateGuide } from '../server/workspace-manager.mjs';
import { isolateWingHome } from './wing-home.mjs';

// The commit records and engine versions these tests write go to a Wing home of their own, removed at the end.
isolateWingHome();

const games = fileURLToPath(new URL('../games/', import.meta.url));
const skeletons = fs.readdirSync(fileURLToPath(new URL('../server/skeletons/', import.meta.url)));
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The text files of a template, as paths from its folder. */
function textFiles(dir) {
  const found = [];
  const walk = sub => {
    for (const entry of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const name = path.join(sub, entry.name);
      if (entry.isDirectory()) walk(name);
      else if (/\.(?:ts|mjs|json|md)$/.test(entry.name)) found.push(name);
    }
  };
  walk('.');
  return found;
}

/**
 * How long a template's rule tests may run here. A whole-game balance test plays many seeded campaigns: The Last
 * Fogbell's took 32 seconds on a developer's machine and over the studio's minute on CI's runners, and Kitewake's rule
 * tests 58 seconds on the same machine.
 */
const TEMPLATE_TESTS_TIMEOUT_MS = 5 * 60 * 1000;

test('Wing verifies the fitted details against the bundled illustrations', async () => {
  for (const [game, ids] of [
    ['five-lanterns', ['actor-keeper', 'actor-smith', 'actor-mason', 'actor-boatman', 'tile-fire']],
    ['tidelight', ['light-source', 'crystal', 'mirror']]
  ]) {
    const { originalPrint, originals } = await import(`../games/${game}/src/scenes/original-print.ts`);
    assert.deepEqual(Object.keys(originals).sort(), [...ids].sort());
    for (const id of ids) {
      const bytes = fs.readFileSync(path.join(games, game, 'assets', id + '.png'));
      const matches = () => originalPrint(id, 'data:image/png;base64,' + bytes.toString('base64'));
      assert.equal(await matches(), true, id);
      bytes[bytes.length - 20] ^= 1;
      assert.equal(await matches(), false, id);
    }
  }
});

test('Wing builds the five former file slots in code and keeps them replaceable', () => {
  const builtIn = {
    'inkfeather-seven': ['hero-moyu'],
    'cloudlight-watch': ['crystal', 'enemy-boss'],
    'last-fogbell': ['city-belltower', 'salvager-foldlamp']
  };
  for (const [id, names] of Object.entries(builtIn)) {
    const dir = path.join(games, id);
    const slots = readJson(path.join(dir, 'slots.json')).slots;
    const published = readJson(path.join(dir, 'wing.game.json')).slots;
    for (const name of names) {
      for (const manifest of [slots, published]) {
        const slot = manifest.find(s => s.id === name);
        assert.equal(slot?.kind, 'model3d', name);
        assert.ok(!slot.file && !slot.url && !slot.glbUrl, name);
        if (name === 'hero-moyu') assert.equal(slot.rig, true);
      }
      assert.ok(!fs.existsSync(path.join(dir, 'assets', name + '.glb')), name);
      for (const platform of ['wechat', 'douyin']) {
        const file = path.join(dir, platform + '.loading.json');
        if (!fs.existsSync(file)) continue;
        const config = readJson(file);
        const assets = [...(config.startup ?? []), ...Object.values(config.stages ?? {}).flat()];
        assert.ok(!assets.includes(name) && !assets.includes('assets/' + name + '.glb'), file);
      }
    }
  }
});

for (const id of FEATURED_TEMPLATE_IDS) {
  test(`${id} meets Wing's template standard`, async () => {
    const dir = path.join(games, id);
    const meta = readJson(path.join(dir, 'wing.project.json'));
    assert.equal(meta.id, id);
    // The example of one of Wing's skeletons, with its wow moment in both languages.
    assert.ok(skeletons.includes(meta.exampleOf), `${id} is the example of no skeleton: ${meta.exampleOf}`);
    assert.ok(meta.wow?.zh && meta.wow?.en, `${id} names no wow moment`);
    // Its design, plan, tables and reading guide in both languages. The design Wing's studio wrote in Chinese has an
    // English edition with the same sections, pictures, sounds and checks; a copy works on the Chinese one.
    for (const file of ['design.md', 'design.zh-CN.md', 'plan.json', 'tables.json']) {
      assert.ok(fs.existsSync(path.join(dir, file)), file);
    }
    const designed = designSummary(dir, DESIGN_CHINESE_FILE);
    assert.equal(designed.sections, DESIGN_SECTIONS.length, `${id}'s design misses a section`);
    assert.deepEqual(designSummary(dir), designed, `${id}'s English design differs from its original`);
    const guide = templateGuide(dir);
    assert.ok(guide.zh.length > 2000 && guide.en.length > 2000, `${id} lacks its guide in a language`);
    // Its store page in both languages, its version and its drawn icon.
    const release = readRelease(dir);
    assert.deepEqual(release.given, { version: true, name: true, summary: true, description: true });
    assert.equal(gameIcon(dir).drawn, true);
    // A picture of its play for its card in the hub.
    assert.ok(templateCover(dir), `${id} has no picture of its play`);
    // Its words in two languages.
    const strings = readJson(path.join(dir, 'tables.json')).strings;
    const rows = Array.isArray(strings) ? strings : strings?.rows || [];
    assert.ok(rows.length >= 20 && rows.every(row => row.zh && row.en), `${id} has words in one language`);
    // Its art can be replaced: every slot is one Wing keeps against its code, and every picture it declares and drew
    // has a slot. A card game had lost the slots of the cards, tiles and icons it drew through a helper.
    const slots = readJson(path.join(dir, 'slots.json')).slots;
    const code = textFiles(dir)
      .filter(file => /^\.?[\\/]?src[\\/].*\.ts$/.test(file) || file.endsWith('game.mjs'))
      .map(file => fs.readFileSync(path.join(dir, file), 'utf8'))
      .join('\n');
    const tables = readJson(path.join(dir, 'tables.json'));
    const kept = new Set(reconcileSlots(slots, code, meta.mode, tables).map(slot => slot.id));
    assert.deepEqual(
      slots.filter(slot => !kept.has(slot.id)).map(slot => slot.id),
      [],
      `${id} has slots its code does not use`
    );
    const declared = readJson(path.join(dir, 'wing.game.json')).slots ?? [];
    const drawn = declared.filter(
      slot => ['sprite2d', 'spine2d'].includes(slot.kind) && fs.existsSync(path.join(dir, 'assets', `${slot.id}.png`))
    );
    assert.deepEqual(
      drawn.filter(slot => !slots.some(own => own.id === slot.id)).map(slot => slot.id),
      [],
      `${id} drew pictures without a slot`
    );
    // Native players draw a 3D surface that multiplies with ordinary blending, and its light parts cover the scene:
    // the contact shadows of Echoes Beneath the Ice were white discs in every installed app.
    assert.doesNotMatch(code, /\bblending\s*[:=]\s*['"]multiply['"]/, `${id} multiplies with a 3D surface`);
    // Nothing of the machine it was made on.
    for (const file of textFiles(dir)) {
      assert.doesNotMatch(fs.readFileSync(path.join(dir, file), 'utf8'), /[A-Z]:[\\/]Users[\\/]|\/home\/\w+\//, file);
    }
    // Its rule tests, a balance test among them, all passing.
    const tests = await runGameTests(dir, { timeoutMs: TEMPLATE_TESTS_TIMEOUT_MS });
    assert.ok(tests.files.length >= 3, `${id} has ${tests.files.length} test files`);
    assert.deepEqual(tests.failed, [], `${id} fails its rule tests`);
    assert.ok(tests.balance?.length, `${id} measures no balance`);
    // The engine's own types accept it, as they will a creator's clone of it. Checked on a copy: the check writes the
    // engine's declarations into the folder it reads.
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-template-check-'));
    try {
      fs.cpSync(dir, path.join(copy, id), { recursive: true });
      const engine = await checkProjectEngineUse(path.join(copy, id));
      assert.equal(engine.checked, true, `${id} was not checked against the engine`);
      assert.deepEqual(engine.problems, [], `${id} uses the engine wrongly`);
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  });
}

/** A file of an npm package as its archive holds it: a header and the bytes, each in blocks of 512. */
function packed(name, bytes) {
  const header = Buffer.alloc(512);
  // A path over 100 bytes is parted at a slash, as npm parts it.
  const full = `package/${name}`;
  const cut = full.length > 100 ? full.lastIndexOf('/', 154) : -1;
  header.write(full.slice(cut + 1), 0);
  if (cut > 0) header.write(full.slice(0, cut), 345);
  header.write(bytes.length.toString(8).padStart(11, '0'), 124);
  header.write('0', 156);
  return Buffer.concat([header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)]);
}

// The npm package had held the templates' pictures under `.wing/`, where they lie in the checkout. Every installed Wing
// refuses an update with a file there, and could never have been updated again.
test('an installed Wing takes an update that holds the templates, and a picture of each at play', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const files = [
    ...FEATURED_TEMPLATE_IDS.flatMap(id =>
      templatePayload(path.join(games, id)).map(file => [`games/${id}/${file}`, `games/${id}/${file}`])
    ),
    ...templateCovers()
  ];
  const manifest = Buffer.from(JSON.stringify({ name: '@egret/wing', version: '9.9.9' }));
  const archive = Buffer.concat([
    packed('package.json', manifest),
    // What matters is where each file lies; the art of the templates is a hundred megabytes.
    ...files.map(([, name]) => packed(name, Buffer.from(name))),
    Buffer.alloc(1024)
  ]);
  const update = readWingNpmUpdate(gzipSync(archive), '9.9.9');
  for (const [file, name] of files) {
    assert.ok(fs.existsSync(path.join(root, file)), file);
    assert.equal(update.get(name)?.toString(), name);
  }
  assert.equal(templateCovers().length, FEATURED_TEMPLATE_IDS.length);
});

test('every template can open outside the gallery with its own pictures, audio and layout', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-template-entry-'));
  const app = await createWingServer({ port: 0, gamesRoot: path.join(home, 'games'), homeDir: home });
  t.after(async () => {
    await app.close();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  for (const id of FEATURED_TEMPLATE_IDS) {
    const dir = path.join(home, 'extracted', id);
    const release = readJson(path.join(games, id, 'release.json'));
    assert.deepEqual(readRelease(path.join(games, id)).summary, release.summary, id + ': store copy was truncated');
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    for (const file of ['wing.project.json', 'slots.json', 'game.mjs', 'src/main.ts']) {
      fs.copyFileSync(path.join(games, id, file), path.join(dir, file));
    }
    const slots = readJson(path.join(dir, 'slots.json')).slots;
    const files = slots.filter(slot => slot.kind.startsWith('audio_') && !slot.url && slot.file);
    for (const slot of files) {
      fs.mkdirSync(path.dirname(path.join(dir, slot.file)), { recursive: true });
      fs.writeFileSync(path.join(dir, slot.file), 'sound');
    }
    const imageUrl = '/games-live/' + id + '/assets/picture.png';
    fs.writeFileSync(path.join(dir, 'layout.json'), JSON.stringify({ props: [{ imageUrl }] }));
    const response = await fetch(app.url + '/api/projects/open-external', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ folderPath: dir, upgradeModular: 'if-empty' })
    });
    assert.equal(response.status, 200, id);
    const { project } = await response.json();
    assert.notEqual(project.id, id);
    const boot = projectBoot(dir, project.id);
    const prefix = '/games-live/' + project.id + '/';
    assert.equal(boot.layout.props[0].imageUrl, prefix + 'assets/picture.png');
    for (const slot of files) assert.equal(boot.slots[slot.id], prefix + slot.file, id + ':' + slot.id);
    for (const url of Object.values(boot.slots)) {
      if (url.startsWith('/games-live/')) assert.ok(url.startsWith(prefix), id + ': ' + url);
    }
    if (id === 'five-lanterns') {
      const role = 'assets/actor-keeper.bones.json';
      const atlas = 'assets/keeper.atlas';
      const exported = fs.readFileSync(path.join(games, id, role), 'utf8').replaceAll('/games-live/' + id + '/', './');
      fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
      fs.writeFileSync(path.join(dir, role), exported);
      fs.copyFileSync(path.join(games, id, atlas), path.join(dir, atlas));
      const loaded = await (await fetch(previewOrigin + prefix + role)).json();
      assert.equal(loaded._wingBonesMeta.atlasUrl, prefix + atlas);
      assert.equal((await fetch(previewOrigin + loaded._wingBonesMeta.atlasUrl)).status, 200);
      assert.equal(fs.readFileSync(path.join(dir, role), 'utf8'), exported);
    }
  }
});

test('the hub lists the official templates, each with a guide and a cover', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-templates-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  const app = await createWingServer({ port: 0 });
  t.after(async () => {
    await app.close();
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const catalog = await (await fetch(`${app.url}/api/workspace`)).json();
  assert.deepEqual(
    catalog.templates.map(template => template.id),
    FEATURED_TEMPLATE_IDS
  );
  for (const template of catalog.templates) {
    assert.equal(template.isTemplate, true, template.id);
    assert.equal(template.hasGuide, true, template.id);
    assert.equal(template.hasCover, true, template.id);
    const cover = await fetch(`${app.url}/api/projects/${template.id}/cover`);
    assert.equal(cover.headers.get('content-type'), 'image/png');
    assert.ok((await cover.arrayBuffer()).byteLength > 10000);
    const guide = await (await fetch(`${app.url}/api/projects/${template.id}/guide`)).json();
    assert.match(guide.zh, /^# /);
    assert.match(guide.en, /^# /);
  }
  // A game with no picture of its play has no cover.
  const plain = path.join(home, 'projects', 'plain-game');
  fs.mkdirSync(plain, { recursive: true });
  fs.writeFileSync(path.join(plain, 'wing.project.json'), JSON.stringify({ id: 'plain-game', title: 'Plain' }));
  assert.equal((await fetch(`${app.url}/api/projects/plain-game/cover`)).status, 404);
  // A creator's copy of a template works on the design Wing's studio wrote, in Chinese, as its own design.md.
  const [first] = FEATURED_TEMPLATE_IDS;
  const forked = await (await fetch(`${app.url}/api/projects/${first}/fork`, { method: 'POST', body: '{}' })).json();
  const copy = path.join(home, 'projects', forked.project.id);
  assert.equal(
    fs.readFileSync(path.join(copy, 'design.md'), 'utf8'),
    fs.readFileSync(path.join(games, first, 'design.zh-CN.md'), 'utf8')
  );
  assert.ok(!fs.existsSync(path.join(copy, 'design.zh-CN.md')));
  // A direct edit is based on the very edition shown in the professional editor.
  const baseContent = fs.readFileSync(path.join(games, first, 'design.md'), 'utf8');
  const detail = await (await fetch(app.url + '/api/projects/' + first)).json();
  const saved = await fetch(app.url + '/api/projects/' + first + '/files', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-wing-project-key': detail.project.projectKey },
    body: JSON.stringify({ filePath: 'design.md', baseContent, content: baseContent + '\nNew design\n', legacy: true })
  });
  assert.equal(saved.status, 200, saved.ok ? undefined : await saved.text());
  const own = path.join(home, 'projects', (await saved.json()).projectId);
  assert.equal(fs.readFileSync(path.join(own, 'design.md'), 'utf8'), baseContent + '\nNew design\n');
  assert.equal(
    fs.readFileSync(path.join(own, 'design.zh-CN.md'), 'utf8'),
    fs.readFileSync(path.join(games, first, 'design.zh-CN.md'), 'utf8')
  );
});

test('Cloudlight Watch answers a press on each button of its title, and a drag on the harbour under them', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to press the title in Chromium'
}, async t => {
  const { chromium } = await import('playwright-core');
  let browser;
  const app = await createWingServer({ port: 0, engineSources: null });
  t.after(async () => {
    await browser?.close();
    await app.close();
  });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(previewOrigin + '/stage.html?project=cloudlight-watch');
  // The middle of the button with these words, wherever the title lays it, once a press there reaches the game. The page
  // is as large as the game's design, so a place on the stage is the same place on the page.
  const button = async key => {
    const middle = await page.waitForFunction(
      key => {
        if (window.__stageBootError) throw Error(window.__stageBootError);
        const { wing, runtime } = window.__wingController ?? {};
        if (runtime?.latestState?.scene !== 'title' || !runtime.rawGame?.canvas) return null;
        const words = wing.text(key, { name: '' });
        const find = node => {
          if (node.label?.text?.startsWith(words)) return node;
          for (let i = 0; i < (node.numChildren ?? 0); i++) {
            const found = find(node.getChildAt(i));
            if (found) return found;
          }
          return null;
        };
        const point = find(runtime.rawGame.ui)?.localToGlobal(0, 0);
        // Wing's own cover lies over the game while it loads.
        return point && document.elementFromPoint(point.x, point.y) === runtime.rawGame.canvas
          ? { x: point.x, y: point.y }
          : null;
      },
      key,
      { timeout: 60_000 }
    );
    return middle.jsonValue();
  };
  const press = async key => {
    const { x, y } = await button(key);
    await page.mouse.click(x, y);
  };
  const reaches = scene =>
    page.waitForFunction(name => window.__wingController.runtime.latestState.scene === name, scene, {
      timeout: 60_000
    });
  for (const scene of ['chart', 'workshop']) {
    await press(scene);
    await reaches(scene);
    await page.evaluate(() => window.__wingController.wing.scenes.goto('title'));
    await reaches('title');
  }
  // The camera of the title stands still, from its first frame until the harbour is turned.
  await button('defend');
  await page.evaluate(() => new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn))));
  const camera = await page.evaluateHandle(() => window.__wingController.runtime.rawGame.camera);
  const before = await camera.evaluate(({ x, y, z }) => ({ x, y, z }));
  await page.mouse.move(640, 200);
  await page.mouse.down();
  await page.mouse.move(740, 200, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(
    ([now, was]) => Math.hypot(now.x - was.x, now.y - was.y, now.z - was.z) > 3,
    [camera, before]
  );
  await press('defend');
  await reaches('arena');
  assert.deepEqual(errors, []);
});

test('Lantern Bay merges adjacent tiles when their hidden names extend beyond the cells', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to check the board in Chromium'
}, async t => {
  const { chromium } = await import('playwright-core');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-board-'));
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  let browser;
  let app;
  t.after(async () => {
    await browser?.close();
    await app?.close();
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  });
  app = await createWingServer({ port: 0, engineSources: null });
  const { previewOrigin } = await (await fetch(app.url + '/api/bootstrap')).json();
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  for (const method of ['click', 'drag']) {
    const page = await browser.newPage({ viewport: { width: 450, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(previewOrigin + '/stage.html?project=lantern-bay-market');
    // A state update can precede the first canvas submission. Click the actual play surface once.
    const start = performance.now();
    try {
      await page.waitForFunction(() => {
        if (window.__stageBootError) throw Error(window.__stageBootError);
        const ctrl = window.__wingController;
        if (ctrl?.runtime.latestState?.scene !== 'title') return false;
        const game = ctrl.runtime.rawGame;
        return (
          game.browser.getStartupTiming().firstSubmitMs !== undefined &&
          document.elementFromPoint(225, 712) === game.canvas
        );
      });
    } catch (error) {
      const state = await page
        .evaluate(() => {
          const runtime = window.__wingController?.runtime;
          const hit = document.elementFromPoint(225, 712);
          return {
            boot: window.__stageBootError,
            scene: runtime?.latestState?.scene,
            timing: runtime?.rawGame?.browser?.getStartupTiming(),
            hit: hit?.tagName,
            onCanvas: !!hit && hit === runtime?.rawGame?.canvas
          };
        })
        .catch(() => null);
      t.diagnostic(JSON.stringify({ method, state, errors }));
      throw error;
    }
    t.diagnostic(`Lantern Bay ${method} title ready in ${Math.round(performance.now() - start)} ms`);
    // Record the first navigation before input. The tap saves synchronously, but the router waits
    // for the counter art to decode. Share the original 30s + 60s budget between loading and rendering.
    const route = await page.evaluateHandle(() => {
      const first = { scene: null };
      function changed({ detail }) {
        if (detail.type !== 'scenes-updated' || detail.currentScene === 'title') return;
        first.scene = detail.currentScene;
        window.removeEventListener('wing-stage-event', changed);
      }
      window.addEventListener('wing-stage-event', changed);
      return first;
    });
    await page.mouse.click(225, 712);
    assert.equal(await page.evaluate(() => window.__wingController.wing.progress.has('auto')), true, method);
    await page.waitForFunction(
      () => {
        const { wing, runtime } = window.__wingController;
        return wing.scenes.current === 'market' && runtime.latestState.scene === 'market';
      },
      null,
      { timeout: 90_000 }
    );
    assert.equal((await route.jsonValue()).scene, 'market', method);
    await route.dispose();
    // Wait for the full row/column and tier descriptions to acquire their text bounds.
    await page.evaluate(async () => {
      const labels = [];
      function visit(node) {
        if (node.label && node.y === 457.5) labels.push(node.label.ready);
        for (let i = 0; i < node.numChildren; i++) visit(node.getChildAt(i));
      }
      visit(window.__wingController.runtime.rawGame.world);
      if (labels.length !== 7) throw Error('Expected the opening row of seven cells');
      await Promise.all(labels);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    if (method === 'click') {
      await page.mouse.click(167, 457);
      await page.mouse.click(225, 457);
    } else {
      await page.mouse.move(167, 457);
      // A half-second between Playwright commands is a real long press. Hold gameplay time only
      // until the pointer crosses the 12-unit drag threshold, still inside the source cell.
      const speed = await page.evaluate(() => {
        const game = window.__wingController.runtime.rawGame;
        const previous = game.timeScale;
        game.timeScale = 0;
        return previous;
      });
      try {
        await page.mouse.down();
        await page.mouse.move(186, 457);
      } finally {
        await page.evaluate(previous => {
          window.__wingController.runtime.rawGame.timeScale = previous;
        }, speed);
      }
      await page.mouse.move(225, 457, { steps: 2 });
      await page.mouse.up();
    }
    try {
      await page.waitForFunction(
        () => {
          const state = window.__wingController.runtime.latestState;
          return state.scene === 'market' && state.highestMergedTier === 3;
        },
        null,
        // Software rendering may take seconds per frame. Poll the game state independently of the next draw.
        { polling: 100, timeout: 30_000 }
      );
    } catch (cause) {
      const state = await page.evaluate(() => window.__wingController.runtime.latestState);
      throw new Error(`${method} ended in ${state.scene} at tier ${state.highestMergedTier}: ${errors.join(', ')}`, {
        cause
      });
    }
    assert.deepEqual(errors, [], method);
    await page.close();
  }
});
