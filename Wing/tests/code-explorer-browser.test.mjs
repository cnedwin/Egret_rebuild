// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { watchWorkbench } from './workbench-interaction.mjs';
import { startWorkbenchServer } from './workbench-server.mjs';

const executablePath = process.env.WING_TEST_BROWSER_EXE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE to test the built code explorer';
const project = 'catch-the-moon';
const chosen = 'src/combat/actor.ts';
const other = 'src/ui/actor.ts';
const references = {
  'tests/foo.test.ts': 'export const testMarker = true;',
  'tools/capture.cjs': 'module.exports = "captureMarker";',
  'src/types/hero.d.ts': 'export declare const heroMarker: number;',
  'src/shaders/edge.wgsl': 'const edgeMarker = 1.0;'
};
const files = {
  [chosen]: 'export const combatActor = 1;',
  [other]: 'export const uiActor = 2;',
  ...references,
  '.private/secret.ts': 'export const hidden = 3;',
  'src/.secret.ts': 'export const privateValue = 4;'
};

test('professional and retro code trees preserve drafts and project ownership', {
  skip
}, async t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-tree-')));
  const gamesRoot = path.join(root, 'games');
  const dir = path.join(gamesRoot, project);
  let app, browser;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  });
  fs.cpSync(path.join(import.meta.dirname, 'fixtures/games', project), dir, { recursive: true });
  // The file journal is relative to the server user's home, independent of EGRET_WING_HOME.
  const homeKey = process.platform === 'win32' ? 'USERPROFILE' : 'HOME';
  const previous = process.env[homeKey];
  try {
    process.env[homeKey] = root;
    app = await startWorkbenchServer({ gamesRoot, home: path.join(root, 'home'), protectTemplates: true });
  } finally {
    if (previous === undefined) delete process.env[homeKey];
    else process.env[homeKey] = previous;
  }
  const url = app.url + '/api/projects/' + project;
  const setup = await fetch(url + '/upgrade-modular', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(setup.status, 200);
  await setup.arrayBuffer();
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text + '\n');
  }
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({ executablePath, headless: true });

  for (const mode of ['pro', 'retro'])
    await t.test(mode, async context => {
      const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
      context.after(() => page.close());
      page.setDefaultTimeout(14000);
      const id = name => page.getByTestId(name);
      const pro = mode === 'pro';
      const interaction = await watchWorkbench(context, page, app);
      const errors = [];
      const writes = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => {
        if (
          request.method() === 'POST' &&
          /^\/api\/projects\/[^/]+\/(?:ts-)?files$/.test(new URL(request.url()).pathname)
        )
          writes.push(request.postDataJSON().filePath);
      });
      // Open the professional editor before its initial project GET can return. Keep the real response.
      const release = Promise.withResolvers();
      if (pro)
        await page.route(
          url,
          async route => {
            await release.promise;
            await route.continue();
          },
          { times: 1 }
        );
      try {
        await page.goto(app.url);
        await id('mode-' + mode).click();
        if (pro) await id('open-more-menu').click();
        await id(pro ? 'open-code-modal' : 'retro-tab-source').click();
      } finally {
        release.resolve();
      }
      const field = id(pro ? 'module-editor-textarea' : 'retro-source-editor');
      await field.waitFor();
      const tree = id('code-tree');
      const search = tree.getByLabel('筛选源码');
      const file = name => tree.getByTestId('tree-file-' + name);
      await tree.locator('nav[aria-busy=false]').waitFor();
      assert.equal(await file('src/main.ts').getAttribute('aria-pressed'), 'true');
      assert.equal(await field.inputValue(), fs.readFileSync(path.join(dir, 'src/main.ts'), 'utf8'));
      if (pro) {
        assert.ok(await id('tree-file-wing.project.json').isEnabled());
        assert.equal(await file('wing.project.json').count(), 0);
      }
      await search.fill('actor.ts');
      for (const name of [chosen, other]) assert.equal(await file(name).getAttribute('aria-label'), name);
      await file(chosen).click();
      assert.equal(await file(chosen).getAttribute('aria-pressed'), 'true');
      // The retro editor restores the chosen tab's caret on the next animation frame.
      if (!pro)
        await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'retro-source-editor');
      assert.ok(await field.isEditable());
      const original = fs.readFileSync(path.join(dir, chosen), 'utf8');
      assert.equal(await field.inputValue(), original);
      const draft = '// ' + mode + ' draft\n' + original;
      await field.fill(draft);
      await field.press('Shift+ArrowLeft');
      const range = () => field.evaluate(el => [el.selectionStart, el.selectionEnd]);
      const before = await range();
      assert.ok(before[1] > before[0]);

      await search.fill('secret');
      await file(chosen).waitFor({ state: 'hidden' });
      assert.equal(await tree.locator('[data-testid^="tree-file-"]').count(), 0);
      for (const [name, marker] of Object.entries(references)) {
        await search.fill(path.basename(name));
        await file(name).click();
        const reader = id('code-reader');
        await reader.filter({ hasText: marker }).waitFor();
        assert.match(await reader.innerText(), /只读/);
        await page.keyboard.press('Control+s');
        await page.keyboard.press('Meta+s');
        await page.keyboard.press('Escape');
        await reader.waitFor({ state: 'hidden' });
        assert.equal(await field.inputValue(), draft);
        assert.deepEqual(await range(), before);
      }
      // Refresh should let us inspect an externally added module without replacing the active snapshot.
      const fresh = 'src/' + mode + '-new.ts';
      fs.writeFileSync(path.join(dir, fresh), 'export const externalMarker = true;\n');
      await search.fill(fresh);
      await tree.getByRole('button', { name: '刷新代码目录' }).click();
      await file(fresh).click();
      await id('code-reader').filter({ hasText: 'externalMarker' }).waitFor();
      await page.keyboard.press('Escape');
      await id('code-reader').waitFor({ state: 'hidden' });
      assert.equal(await field.inputValue(), draft);
      assert.deepEqual(await range(), before);
      await search.fill('combat/actor.ts');
      assert.equal(await file(chosen).getAttribute('aria-pressed'), 'true');
      assert.equal(await file(other).count(), 0);
      assert.deepEqual(writes, []);
      assert.equal(fs.readFileSync(path.join(dir, chosen), 'utf8'), original);
      const save = pro ? 'btn-save-module' : 'retro-source-save';
      const { response: saved } = await interaction.click(id(save), {
        label: mode + ' module save',
        testId: save,
        endpoint: '/api/projects/' + project + '/files',
        timeout: 14000
      });
      const error = saved.ok() ? null : await saved.json();
      assert.equal(saved.status(), 200, mode + ' save ' + (error?.code ?? '') + ' ' + (error?.filePath ?? ''));
      assert.deepEqual(writes, [chosen]);
      assert.ok(fs.readFileSync(path.join(dir, chosen), 'utf8').includes('// ' + mode + ' draft'));
      for (const [name, text] of Object.entries(files)) {
        if (name !== chosen) assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), text + '\n');
      }
      assert.deepEqual(errors, []);
    });

  await t.test('legacy recovery keeps the test draft read-only after saving main.ts', async context => {
    const main = 'src/main.ts';
    const spec = 'src/player.test.ts';
    fs.writeFileSync(path.join(dir, spec), 'export const score = 0;\n');
    const draft = (name, marker) => {
      const base = { path: name, content: fs.readFileSync(path.join(dir, name), 'utf8') };
      return { path: name, content: '// ' + marker + '\n' + base.content, base };
    };
    const playable = draft(main, 'restored playable module');
    const reference = draft(spec, 'unsaved local test');
    const { project } = await (await fetch(url)).json();
    assert.ok(project.projectKey);
    const key = 'wing-retro-src:' + project.projectKey + ':' + Date.now() + ':legacy';
    const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
    context.after(() => page.close());
    page.setDefaultTimeout(14000);
    const id = name => page.getByTestId(name);
    await page.goto(app.url);
    // Put the test first so blindly selecting the first recovered buffer would expose it for editing.
    await page.evaluate(([key, docs]) => localStorage.setItem(key, JSON.stringify(docs)), [key, [reference, playable]]);
    await id('mode-retro').click();
    await id('retro-tab-source').click();
    await page.getByRole('button', { name: '恢复草稿', exact: true }).click();
    const editor = id('retro-source-editor');
    assert.equal(await editor.getAttribute('data-path'), main);
    assert.equal(await editor.inputValue(), playable.content);
    await id('retro-recovery-reference').click();
    const reader = id('code-reader');
    assert.equal(await reader.locator('code').textContent(), reference.content);
    assert.match(await reader.innerText(), /只读/);
    assert.ok(await reader.getByRole('button', { name: '复制代码' }).isEnabled());
    await page.keyboard.press('ControlOrMeta+s');
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'hidden' });
    assert.equal(await editor.inputValue(), playable.content);
    assert.equal(fs.readFileSync(path.join(dir, main), 'utf8'), playable.base.content);
    const [saved] = await Promise.all([
      page.waitForResponse(r => r.url() === url + '/files' && r.request().method() === 'POST'),
      id('retro-source-save').click()
    ]);
    assert.equal(saved.status(), 200);
    assert.equal(saved.request().postDataJSON().filePath, main);
    await page.waitForFunction(() => {
      const save = document.querySelector('[data-testid=retro-source-save]');
      return save?.disabled && save.textContent === '保存';
    });
    assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key), [reference]);
    assert.match(fs.readFileSync(path.join(dir, main), 'utf8'), /restored playable module/);
    assert.equal(fs.readFileSync(path.join(dir, spec), 'utf8'), reference.base.content);

    await page.reload();
    await id('mode-retro').click();
    await id('retro-tab-source').click();
    await id('retro-recovery-reference').click();
    assert.equal(await reader.locator('code').textContent(), reference.content);
  });

  await t.test(
    'opening during a switch binds the new project and keeps continued typing on its copy',
    async context => {
      const template = 'five-lanterns';
      const second = path.join(gamesRoot, template);
      const api = app.url + '/api/projects/' + template;
      const main = 'src/main.ts';
      const original = 'export const templateScore = 1;\n';
      fs.mkdirSync(path.join(second, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(second, 'wing.project.json'),
        JSON.stringify({ id: template, title: template, mode: '2d', revision: 1 })
      );
      fs.writeFileSync(path.join(second, 'tuning.json'), '{"parameters":[]}');
      fs.writeFileSync(path.join(second, 'game.mjs'), "import './src/main.ts';\n");
      fs.writeFileSync(path.join(second, main), original);
      const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
      context.after(() => page.close());
      page.setDefaultTimeout(14000);
      const id = name => page.getByTestId(name);
      const field = id('module-editor-textarea');
      await page.request.post(app.url + '/api/workspace/opened', { data: { projectId: project } });
      await page.goto(app.url);
      await id('mode-pro').click();
      await id('badge-modular-ts').waitFor();
      const release = Promise.withResolvers();
      await page.route(api, async route => {
        await release.promise;
        await route.continue();
      });
      try {
        await id('project-select').selectOption(template);
        await id('open-more-menu').click();
        await id('open-code-modal').click();
        await id('modular-code-modal').waitFor();
        assert.equal(await field.inputValue(), '');
        assert.ok(!(await field.isEditable()));
        assert.equal(await id('code-tree').count(), 0);
      } finally {
        release.resolve();
      }
      await id('modular-code-modal').locator('h2').filter({ hasText: template }).waitFor();
      assert.equal(await field.inputValue(), original);
      assert.ok(await field.isEditable());

      const draft = original + '// saved on the copy\n';
      const continued = draft + '// still editing';
      const finish = Promise.withResolvers();
      await page.route(api + '/files', async route => {
        await finish.promise;
        await route.continue();
      });
      const saved = page.waitForResponse(api + '/files');
      const opened = page.waitForResponse(
        r => r.request().method() === 'GET' && /^\/api\/projects\/[^/]+$/.test(new URL(r.url()).pathname)
      );
      const selection = () => field.evaluate(el => [el.selectionStart, el.selectionEnd]);
      try {
        await field.fill(draft);
        await id('btn-save-module').click();
        await field.fill(continued);
        await field.press('Shift+ArrowLeft');
      } finally {
        finish.resolve();
      }
      const copy = await (await saved).json();
      assert.ok(copy.autoForked);
      const copiedUrl = app.url + '/api/projects/' + copy.projectId;
      const loaded = await opened;
      assert.equal(loaded.url(), copiedUrl);
      await loaded.finished();
      await page.waitForFunction(
        value => document.querySelector('[data-testid=project-select]')?.value === value,
        copy.projectId
      );
      await id('code-tree').locator('nav[aria-busy=false]').waitFor();
      assert.equal(await field.inputValue(), continued);
      assert.deepEqual(await selection(), [continued.length - 1, continued.length]);
      assert.ok(await field.isEditable());
      assert.equal(copy.bundle.sourceFiles.find(file => file.path === main).content, draft);
      const [secondSave] = await Promise.all([
        page.waitForResponse(copiedUrl + '/files'),
        id('btn-save-module').click()
      ]);
      assert.equal(secondSave.status(), 200);
      assert.equal(secondSave.request().postDataJSON().baseContent, draft);
      assert.equal(secondSave.request().postDataJSON().content, continued);
      assert.equal(fs.readFileSync(path.join(second, main), 'utf8'), original);
    }
  );
});
