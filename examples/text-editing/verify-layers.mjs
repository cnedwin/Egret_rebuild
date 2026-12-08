// SPDX-License-Identifier: Apache-2.0
// Real desktop browser integration; keyboard injection and emulated DPR are not physical IME/device acceptance.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createExampleServer } from '../../tools/serve-example.mjs';
import { authorFontExample } from '../../tools/content/author-font-example.mjs';
import { fingerprintFile, ownerRelativePath } from '../../tools/lib/file-identity.mjs';
import { readPlaywright } from '../../tools/lib/tool-versions.mjs';
const [pw, output, ...extra] = process.argv.slice(2);
if (!pw || !output || extra.length)
  throw Error('Usage: node examples/text-editing/verify-layers.mjs <playwright-root> <new-output-directory>');
const root = path.resolve(import.meta.dirname, '../..'),
  out = path.resolve(output);
assert.ok(out !== root && !out.startsWith(root + path.sep));
fs.mkdirSync(out);
// The matrix names the oldest Playwright admitted; the report records the version that ran.
const playwrightVersion = readPlaywright(pw).version;
const { chromium } = await import(pathToFileURL(path.join(pw, 'index.mjs')));
const result = {
  schema: 'egret.ui-layer-browser/1',
  startedUtc: new Date().toISOString(),
  scope:
    'Public UI roots, genuine fonts, native input, popup/modal publication and shared WebGL2/WebGPU. Not physical IME, accessibility, mobile or performance acceptance.',
  reports: [],
  environment: { node: process.version, playwright: playwrightVersion, channel: 'msedge', headless: true }
};
const sources = new Map(),
  sourceErrors = [];
let server, browser, context;
function pin(p) {
  const file = p.startsWith('vendor/robust-predicates/')
      ? fs.realpathSync(path.join(root, 'packages/engine/node_modules/robust-predicates', p.slice(25)))
      : path.join(root, p),
    relative = ownerRelativePath(root, file),
    value = fingerprintFile(root, relative),
    prior = sources.get(relative);
  if (prior) assert.deepEqual(value, prior, 'Changed during browser check: ' + relative);
  else sources.set(relative, value);
}
const call = (page, method, ...args) =>
    page.evaluate(({ method, args }) => __egretTextEditing[method](...args), { method, args }),
  settled = page => call(page, 'settled'),
  action = (page, name) => call(page, 'action', name),
  native = page => page.locator('[data-egret-text-editor]');
try {
  const build = await authorFontExample();
  result.build = { configPath: build.configPath, generationId: build.generationId };
  server = createExampleServer(root);
  server.on('request', (req, res) =>
    res.on('finish', () => {
      if (res.statusCode !== 200) return;
      try {
        pin(decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname).slice(1));
      } catch (cause) {
        sourceErrors.push(String(cause));
      }
    })
  );
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  result.environment.browser = browser.version();
  for (const backend of ['webgl2', 'webgpu'])
    for (const responsive of [false, true]) {
      const row = {
        backend,
        profile: responsive ? 'desktop-emulated412px-DPR3' : 'fixed800px-DPR1',
        checks: [],
        observations: []
      };
      result.reports.push(row);
      let step = 'load';
      context = await browser.newContext({
        viewport: responsive ? { width: 412, height: 950 } : { width: 1100, height: 1000 },
        deviceScaleFactor: responsive ? 3 : 1
      });
      const page = await context.newPage(),
        pageErrors = [];
      page.on('pageerror', e => pageErrors.push(String(e)));
      await page.route('**/*', route => {
        assert.equal(new URL(route.request().url()).hostname, '127.0.0.1');
        return route.continue();
      });
      try {
        await page.goto(
          'http://127.0.0.1:' +
            server.address().port +
            '/examples/text-editing/index.html?layers=1&backend=' +
            backend +
            (responsive ? '' : '&preset=verification') +
            '&fontConfig=' +
            encodeURIComponent(build.configPath)
        );
        await page.waitForFunction(() => globalThis.__egretTextEditing !== undefined);
        await page.evaluate(() => __egretTextEditing.ready);
        let state = await settled(page);
        assert.deepEqual(state.errors, []);
        assert.equal(state.layers.manager.counters.registered, 3);
        assert.equal(state.layers.manager.counters.backdrops, 2);
        assert.deepEqual(state.layers.manager.openStack, []);
        row.checks.push('same-engine-fonts-and-borrowed-base-ready');
        step = 'background editor suspension';
        await action(page, 'name');
        await page.keyboard.press('Control+A');
        await page.keyboard.insertText('Before Overlay');
        await settled(page);
        assert.equal(await native(page).count(), 1);
        await action(page, 'details');
        state = await settled(page);
        assert.deepEqual(state.layers.manager.openStack, ['details']);
        assert.equal(await native(page).count(), 0);
        assert.equal(state.fields.name.value, 'Before Overlay');
        assert.equal(state.fontStatus.editorLeases, 0);
        assert.equal(state.keyboard.focusedId, 'profile-details:rename');
        row.checks.push('popup-ends-background-native-session-and-keeps-ordinary-value');
        await assert.rejects(action(page, 'name'), /INELIGIBLE|INACTIVE/);
        assert.equal(await native(page).count(), 0);
        row.checks.push('background-cannot-steal-keyboard-or-native-focus');
        step = 'rename and save';
        await action(page, 'rename');
        state = await settled(page);
        assert.deepEqual(state.layers.manager.openStack, ['details', 'rename']);
        assert.equal(state.layers.draft.value, 'Before Overlay');
        assert.equal(await native(page).count(), 0);
        row.checks.push('modal-open-has-logical-focus-without-forced-native-keyboard');
        await action(page, 'edit-rename');
        assert.equal(await native(page).count(), 1);
        await page.keyboard.press('Control+A');
        await page.keyboard.insertText('Renamed 中文');
        state = await settled(page);
        assert.equal(state.layers.draft.value, 'Renamed 中文');
        assert.equal(state.fields.name.value, 'Before Overlay');
        row.checks.push('rename-native-field-is-an-isolated-draft');
        step = 'active font replacement';
        const oldKey = state.layers.draft.style.fontSet;
        await action(page, 'fonts');
        state = await settled(page);
        assert.notEqual(state.layers.draft.style.fontSet, oldKey);
        assert.equal(state.layers.binding.state, 'editing');
        assert.equal(state.fontStatus.sets, 1);
        assert.equal(state.fontStatus.editorLeases, 1);
        assert.equal(await native(page).count(), 1);
        row.checks.push('existing-paired-font-replacement-keeps-single-modal-editor');
        await page.screenshot({
          path: path.join(out, backend + (responsive ? '-responsive' : '-fixed') + '-modal.png')
        });
        await action(page, 'save');
        state = await settled(page);
        assert.equal(state.fields.name.value, 'Renamed 中文');
        assert.deepEqual(state.layers.manager.openStack, ['details']);
        assert.equal(await native(page).count(), 0);
        assert.equal(state.fontStatus.editorLeases, 0);
        assert.equal(state.keyboard.focusedId, 'profile-details:rename');
        row.checks.push('save-publishes-existing-form-and-restores-popup-focus');
        step = 'cancel / native Escape';
        await action(page, 'rename');
        await action(page, 'edit-rename');
        await page.keyboard.press('Control+A');
        await page.keyboard.insertText('Not saved');
        await settled(page);
        await action(page, 'layer-cancel');
        state = await settled(page);
        assert.equal(state.fields.name.value, 'Renamed 中文');
        assert.deepEqual(state.layers.manager.openStack, ['details']);
        assert.equal(await native(page).count(), 0);
        row.checks.push('cancel-discards-draft-without-changing-base-model');
        await action(page, 'rename');
        await action(page, 'edit-rename');
        await page.keyboard.press('Escape');
        state = await settled(page);
        assert.deepEqual(state.layers.manager.openStack, ['details']);
        assert.equal(await native(page).count(), 0);
        row.checks.push('native-Escape-stages-only-owning-modal-dismissal');
        await action(page, 'list');
        state = await settled(page);
        assert.deepEqual(state.layers.manager.openStack, []);
        assert.equal(state.keyboard.focusedId, 'native-edit-form:name');
        assert.equal(await native(page).count(), 0);
        row.checks.push('return-to-list-restores-eligible-logical-focus-only');
        step = 'canvas keyboard containment';
        await action(page, 'details');
        await action(page, 'rename');
        await page.locator('#scene').focus();
        await page.keyboard.press('Tab');
        state = await settled(page);
        assert.equal(state.keyboard.focusedId, 'profile-rename:save');
        await page.keyboard.press('Shift+Tab');
        state = await settled(page);
        assert.equal(state.keyboard.focusedId, 'profile-rename:draft');
        await page.keyboard.press('Shift+Tab');
        state = await settled(page);
        assert.equal(state.keyboard.focusedId, 'profile-rename:cancel');
        row.checks.push('canvas-Tab-and-ShiftTab-stay-in-top-modal');
        await page.keyboard.press('Escape');
        state = await settled(page);
        assert.deepEqual(state.layers.manager.openStack, ['details']);
        await action(page, 'list');
        step = 'popup outside dismissal';
        await action(page, 'details');
        const bounds = await page.locator('#scene').boundingBox(),
          logical = state.logicalSize;
        await page.mouse.click(bounds.x + bounds.width * 0.96, bounds.y + bounds.height * 0.94);
        state = await settled(page);
        assert.deepEqual(state.layers.manager.openStack, []);
        assert.equal(await native(page).count(), 0);
        row.checks.push('outside-popup-click-is-consumed-before-base-activation');
        step = 'anchor retirement';
        await action(page, 'details');
        await action(page, 'rename');
        await action(page, 'edit-rename');
        await action(page, 'scroll');
        state = await settled(page);
        assert.deepEqual(state.layers.manager.openStack, []);
        assert.equal(await native(page).count(), 0);
        assert.equal(state.fontStatus.editorLeases, 0);
        await action(page, 'reset-scroll');
        row.checks.push('fully-clipped-anchor-retires-popup-modal-and-native-session');
        if (responsive) {
          step = 'responsive layer view reconstruction';
          await action(page, 'details');
          await action(page, 'rename');
          await action(page, 'edit-rename');
          await page.keyboard.press('Control+A');
          await page.keyboard.insertText('Preserved draft');
          state = await settled(page);
          await page.evaluate(() => {
            const n = document.querySelector('[data-egret-text-editor]');
            n.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
            n.value += '候';
            n.setSelectionRange(n.value.length, n.value.length);
            n.dispatchEvent(
              new InputEvent('input', {
                bubbles: true,
                inputType: 'insertCompositionText',
                data: '候',
                isComposing: true
              })
            );
          });
          state = await settled(page);
          assert.equal(state.layers.draft.state, 'composing');
          const value = state.layers.draft.draft.value,
            selection = state.layers.draft.draft.selection;
          await page.setViewportSize({ width: 768, height: 950 });
          await page.waitForFunction(() => __egretTextEditing.inspect().viewRebuilds === 2);
          state = await settled(page);
          assert.deepEqual(state.layers.manager.openStack, ['details', 'rename']);
          assert.equal(state.layers.draft.value, value);
          assert.deepEqual(state.layers.draft.selection, selection);
          assert.equal(await native(page).count(), 0);
          assert.equal(state.fontStatus.sets, 1);
          assert.equal(state.fontStatus.editorLeases, 0);
          row.checks.push('width-rebuild-commits-controlled-preedit-preserves-stack-selection-and-fonts');
          await action(page, 'layer-cancel');
          await action(page, 'list');
          state = await settled(page);
          assert.equal(await native(page).count(), 0);
          assert.equal(state.fontStatus.editorLeases, 0);
          row.checks.push('rebuilt-stack-fallback-focus-never-reactivates-base-native-editor');
        }
        step = 'bounded repeated lifecycle';
        for (let i = 0; i < 12; i++) {
          await action(page, 'details');
          await action(page, 'rename');
          await action(page, 'layer-cancel');
          await action(page, 'list');
        }
        state = await settled(page);
        assert.equal(state.layers.manager.counters.registered, 3);
        assert.equal(state.layers.manager.counters.backdrops, 2);
        assert.equal(state.layers.draft.livePresentations, 1);
        assert.equal(state.fontStatus.editorLeases, 0);
        assert.equal(await native(page).count(), 0);
        assert.deepEqual(state.errors, []);
        row.checks.push('repeated-open-close-keeps-fixed-backdrops-one-draft-presentation');
        step = 'active-modal shutdown';
        await action(page, 'details');
        await action(page, 'rename');
        await action(page, 'edit-rename');
        state = await call(page, 'close');
        assert.equal(state.state, 'closed');
        assert.equal(await native(page).count(), 0);
        assert.equal(state.fontStatus.sets, 0);
        assert.equal(state.fontStatus.editorLeases, 0);
        assert.equal(state.paragraphStatus.imageBytes, 0);
        assert.equal(state.paragraphStatus.geometryBytes, 0);
        assert.deepEqual(state.errors, []);
        assert.deepEqual(pageErrors, []);
        row.checks.push('shutdown-retires-active-native-modal-fonts-and-paragraph-ownership');
        row.status = 'PASS';
      } catch (cause) {
        row.status = 'FAIL';
        row.step = step;
        row.failure = { message: String(cause), stack: cause.stack };
        row.state = await call(page, 'inspect').catch(() => undefined);
        throw cause;
      } finally {
        await context.close();
        context = undefined;
      }
    }
  assert.deepEqual(sourceErrors, []);
  for (const [p, value] of sources)
    assert.deepEqual(fingerprintFile(root, p), value, 'Changed after browser verification: ' + p);
  result.status = 'PASS';
} catch (cause) {
  result.status = 'FAIL';
  result.failure = { message: String(cause), stack: cause.stack };
  process.exitCode = 1;
} finally {
  await context?.close();
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  result.sources = [...sources.values()].sort((a, b) => a.path.localeCompare(b.path));
  result.sourceErrors = sourceErrors;
  result.endedUtc = new Date().toISOString();
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(
    JSON.stringify({
      status: result.status,
      reports: result.reports.map(r => ({
        backend: r.backend,
        profile: r.profile,
        status: r.status,
        checks: r.checks.length,
        step: r.step
      })),
      failure: result.failure?.message
    })
  );
}
