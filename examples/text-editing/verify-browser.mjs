// SPDX-License-Identifier: Apache-2.0
// Finite real-browser integration. Controlled composition is explicitly not a physical IME.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createExampleServer } from '../../tools/serve-example.mjs';
import { authorFontExample } from '../../tools/content/author-font-example.mjs';
import { fingerprintFile, ownerRelativePath } from '../../tools/lib/file-identity.mjs';
import { readPlaywright } from '../../tools/lib/tool-versions.mjs';
const [playwrightRoot, output, ...extra] = process.argv.slice(2);
if (!playwrightRoot || !output || extra.length)
  throw Error('Usage: node examples/text-editing/verify-browser.mjs <playwright-root> <new-output-directory>');
const root = path.resolve(import.meta.dirname, '../..'),
  out = path.resolve(output);
assert.notEqual(out, root);
assert.ok(!out.startsWith(root + path.sep));
fs.mkdirSync(out);
// The matrix names the oldest Playwright admitted; the report records the version that ran.
const playwrightVersion = readPlaywright(playwrightRoot).version;
const { chromium } = await import(pathToFileURL(path.join(playwrightRoot, 'index.mjs')));
const result = {
  schema: 'egret.native-text-editing-browser/1',
  startedUtc: new Date().toISOString(),
  scope:
    'Actual input/textarea, immutable fonts, managed UI and shared renderers. Script composition/paste schedules are controls, not physical IME or system clipboard; no phone, accessibility or performance acceptance.',
  environment: {
    node: process.version,
    playwright: playwrightVersion,
    channel: 'msedge',
    headless: true,
    extraFlags: []
  },
  reports: []
};
const sha = b => createHash('sha256').update(b).digest('hex'),
  sources = new Map(),
  sourceErrors = [];
let server, browser, context;
function pin(p) {
  const file = p.startsWith('vendor/robust-predicates/')
    ? fs.realpathSync(path.join(root, 'packages/engine/node_modules/robust-predicates', p.slice(25)))
    : path.join(root, p);
  const relative = ownerRelativePath(root, file),
    identity = fingerprintFile(root, relative);
  const prior = sources.get(p);
  if (prior) assert.deepEqual(identity, prior, 'Source changed during verification: ' + p);
  else sources.set(p, identity);
}
const call = (page, method, ...args) =>
  page.evaluate(({ method, args }) => globalThis.__egretTextEditing[method](...args), { method, args });
const current = page => call(page, 'settled');
const native = page => page.locator('[data-egret-text-editor]');
const activate = (page, key) => call(page, 'action', key);
async function controlled(page, type, value, options = {}) {
  return page.evaluate(
    ({ type, value, options }) => {
      const node = document.querySelector('[data-egret-text-editor]');
      if (!node) throw Error('NO_EDITOR');
      if (value !== undefined) {
        node.value = value;
        node.setSelectionRange(value.length, value.length);
      }
      const event = type.startsWith('composition')
        ? new CompositionEvent(type, { bubbles: true, data: options.data ?? '' })
        : new InputEvent(type, {
            bubbles: true,
            cancelable: options.cancelable ?? false,
            inputType: options.inputType ?? 'insertCompositionText',
            data: options.data ?? null,
            isComposing: options.composing ?? true
          });
      node.dispatchEvent(event);
      return { isTrusted: event.isTrusted, cancelled: event.defaultPrevented };
    },
    { type, value, options }
  );
}
try {
  const authored = await authorFontExample();
  result.build = { configPath: authored.configPath, generationId: authored.generationId };
  server = createExampleServer(root);
  server.on('request', (request, response) => {
    response.on('finish', () => {
      if (response.statusCode !== 200) return;
      try {
        pin(decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname).slice(1));
      } catch (cause) {
        sourceErrors.push(String(cause));
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  result.environment.browser = browser.version();
  for (const backend of ['webgl2', 'webgpu']) {
    const row = { backend, checks: [], observations: [] };
    result.reports.push(row);
    let step = 'initial';
    context = await browser.newContext({
      viewport: { width: 1100, height: 1000 },
      deviceScaleFactor: backend === 'webgpu' ? 2 : 1
    });
    const page = await context.newPage(),
      pageErrors = [];
    page.on('pageerror', cause => pageErrors.push(String(cause)));
    await page.route('**/*', route => {
      if (new URL(route.request().url()).hostname !== '127.0.0.1') throw Error('NON_LOOPBACK');
      return route.continue();
    });
    try {
      await page.goto(
        'http://127.0.0.1:' +
          server.address().port +
          '/examples/text-editing/index.html?preset=verification&backend=' +
          backend +
          '&fontConfig=' +
          encodeURIComponent(authored.configPath)
      );
      await page.waitForFunction(() => globalThis.__egretTextEditing !== undefined);
      await page
        .evaluate(() => __egretTextEditing.ready)
        .catch(async cause => {
          const chain = await page.evaluate(async () => {
            try {
              await __egretTextEditing.ready;
            } catch (e) {
              const result = [];
              for (let x = e; x; x = x.cause) result.push({ code: x.code, message: x.message });
              return result;
            }
          });
          throw Error(JSON.stringify(chain), { cause });
        });
      let state = await current(page);
      assert.equal(state.state, 'ready');
      assert.deepEqual(state.errors, []);
      assert.equal(state.fontStatus.sets, 1);
      assert.ok(state.ui.rows.length > 2);
      const initialName = state.fields.name.value;
      row.checks.push('actual-fonts-and-ui-bindings-ready');
      const initialFonts = await page.evaluate(() => document.fonts.size);
      assert.equal(initialFonts, 3);
      step = 'trusted single-line / undo / redo';
      await activate(page, 'name');
      assert.equal(await native(page).count(), 1);
      assert.equal(await native(page).evaluate(n => n.tagName), 'INPUT');
      await page.evaluate(() => {
        globalThis.editEventEvidence = [];
        document
          .querySelector('[data-egret-text-editor]')
          .addEventListener('input', event =>
            editEventEvidence.push({ trusted: event.isTrusted, inputType: event.inputType })
          );
      });
      await page.keyboard.press('Control+A');
      await page.keyboard.insertText('Editor 中文');
      state = await current(page);
      assert.equal(state.fields.name.value, 'Editor 中文');
      assert.equal(state.bindings.name.state, 'editing');
      assert.equal(state.fontStatus.editorLeases, 1);
      assert.equal(state.fields.name.livePresentations, 1);
      await page.keyboard.press('Control+Z');
      state = await current(page);
      assert.equal(state.fields.name.value, initialName);
      await page.keyboard.press('Control+Y');
      state = await current(page);
      assert.equal(state.fields.name.value, 'Editor 中文');
      const events = await page.evaluate(() => editEventEvidence);
      assert.ok(events.some(e => e.trusted && e.inputType === 'historyUndo'));
      assert.ok(events.every(e => e.trusted));
      row.observations.push({ name: 'trusted-input-history', events });
      row.checks.push('native-typing-undo-redo-keeps-one-retained-field');
      await page.keyboard.press('Enter');
      state = await current(page);
      assert.equal(await native(page).count(), 0);
      assert.equal(state.fields.name.nativeVisible, false);
      assert.equal(state.fontStatus.editorLeases, 0);
      assert.equal((await call(page, 'geometry', 'name')).text, 'Editor 中文');
      row.checks.push('single-line-enter-matching-readonly-handoff');
      step = 'keyboard focus handoff';
      await activate(page, 'name');
      await page.keyboard.press('Tab');
      state = await current(page);
      assert.equal(state.bindings.description.state, 'editing');
      assert.equal(state.bindings.name.state, 'inactive');
      assert.equal(await native(page).count(), 1);
      await page.keyboard.press('Shift+Tab');
      state = await current(page);
      assert.equal(state.bindings.name.state, 'editing');
      assert.equal(state.bindings.description.state, 'inactive');
      await call(page, 'action', 'finish');
      row.checks.push('native-tab-and-shift-tab-use-existing-stable-ui-focus');
      step = 'selection and multiline';
      await activate(page, 'description');
      assert.equal(await native(page).evaluate(n => n.tagName), 'TEXTAREA');
      await page.keyboard.press('Control+A');
      await page.keyboard.insertText('First 中文');
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('مرحبا with English');
      state = await current(page);
      assert.equal(state.fields.description.value, 'First 中文\nمرحبا with English');
      assert.equal(state.bindings.description.state, 'editing');
      assert.ok(state.ui.rows.find(r => r.key === 'description').box.height >= 100);
      await call(page, 'setSelection', 'description', { anchor: 8, focus: 0, affinity: 'upstream' });
      const selected = await native(page).evaluate(n => ({
        start: n.selectionStart,
        end: n.selectionEnd,
        direction: n.selectionDirection
      }));
      assert.deepEqual(selected, { start: 0, end: 8, direction: 'backward' });
      row.checks.push('native-multiline-enter-bidi-selection-and-paragraph-height');
      step = 'controlled composition';
      await controlled(page, 'compositionstart');
      const committed = (await current(page)).fields.description.value;
      const draft = committed + '中文';
      await controlled(page, 'compositionupdate', draft, { data: '中文' });
      await controlled(page, 'beforeinput', undefined, { data: '中文' });
      await controlled(page, 'input', undefined, { data: '中文' });
      state = await current(page);
      assert.equal(state.fields.description.state, 'composing');
      assert.equal(state.fields.description.value, committed);
      assert.equal(state.fields.description.draft.value, draft);
      await assert.rejects(call(page, 'setValue', 'description', 'remote'), /COMPOSING/);
      await page.keyboard.press('Enter');
      assert.equal((await current(page)).fields.description.state, 'composing');
      const changes = state.changes.length;
      await controlled(page, 'compositionend', draft, { data: '中文' });
      await controlled(page, 'input', undefined, { composing: false, inputType: 'insertText' });
      state = await current(page);
      assert.equal(state.fields.description.value, draft);
      assert.equal(state.changes.length, changes + 1);
      assert.equal(state.fields.description.state, 'editing');
      row.checks.push('controlled-composition-provisional-once-and-duplicate-input');
      await controlled(page, 'compositionstart');
      await controlled(page, 'input', draft + '候选', { composing: true });
      await call(page, 'action', 'cancel');
      state = await current(page);
      assert.equal(state.fields.description.value, draft);
      assert.equal(await native(page).count(), 0);
      row.checks.push('controlled-composition-cancel-keeps-ordinary-edits');
      step = 'terminal native composition teardown';
      await activate(page, 'description');
      const beforeTerminal = (await current(page)).fields.description.value;
      await controlled(page, 'compositionstart');
      await controlled(page, 'input', beforeTerminal + 'draft', { composing: true });
      await native(page).evaluate(node =>
        node.addEventListener(
          'blur',
          () => {
            node.value = 'retired callback';
            node.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'retired callback' }));
            node.dispatchEvent(
              new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'retired callback' })
            );
          },
          { once: true }
        )
      );
      await call(page, 'action', 'cancel');
      state = await current(page);
      assert.equal(state.fields.description.value, beforeTerminal);
      assert.equal(state.bindings.description.state, 'inactive');
      assert.deepEqual(state.errors, []);
      await activate(page, 'description');
      assert.equal(state.fields.description.value, beforeTerminal);
      await call(page, 'action', 'finish');
      row.checks.push('controlled-terminal-ime-callbacks-during-blur-cannot-reenter-ended-session');
      step = 'explicit composition replacement';
      await activate(page, 'description');
      await controlled(page, 'compositionstart');
      const detached = await native(page).elementHandle();
      await controlled(page, 'input', draft + '旧', { composing: true });
      await call(page, 'setValue', 'description', 'Remote intent', { cancelComposition: true });
      await detached.evaluate(n => {
        n.value = 'late';
        n.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'late' }));
        n.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'late' }));
      });
      await detached.dispose();
      state = await current(page);
      assert.equal(state.fields.description.value, 'Remote intent');
      assert.equal(state.fields.description.state, 'idle');
      assert.equal(await native(page).count(), 0);
      row.checks.push('programmatic-cancel-invalidates-detached-native-session');
      step = 'reentrant native terminal callback';
      for (const how of ['finish', 'cancel', 'blur']) {
        await activate(page, 'description');
        await call(page, 'setNextNativeEnd', how);
        await page.keyboard.press('Control+A');
        await page.keyboard.insertText('Callback ' + how + ' 中文');
        state = await current(page);
        assert.equal(state.fields.description.value, 'Callback ' + how + ' 中文');
        assert.equal(state.fields.description.state, 'idle');
        assert.equal(await native(page).count(), 0);
      }
      row.checks.push('synchronous-onchange-finish-cancel-native-blur-settle-after-observation');
      step = 'controlled paste and source selection';
      await activate(page, 'description');
      const paste = await page.evaluate(() => {
        const n = document.querySelector('[data-egret-text-editor]');
        n.setSelectionRange(0, n.value.length);
        n.setRangeText('Paste 中文\nالعربية', 0, n.value.length, 'end');
        const event = new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: null });
        n.dispatchEvent(event);
        return { trusted: event.isTrusted, inputType: event.inputType };
      });
      state = await current(page);
      assert.equal(state.fields.description.value, 'Paste 中文\nالعربية');
      assert.equal(paste.trusted, false);
      row.observations.push({ name: 'controlled-paste', ...paste });
      row.checks.push('controlled-paste-value-selection-protocol');
      step = 'active layout and density';
      const before = await native(page).boundingBox();
      await call(page, 'action', 'width');
      await current(page);
      const after = await native(page).boundingBox();
      assert.ok(after.width < before.width);
      const priorSelection = (await current(page)).fields.description.selection;
      await call(page, 'action', 'density');
      state = await current(page);
      assert.deepEqual(state.fields.description.selection, priorSelection);
      assert.equal(await native(page).count(), 1);
      row.checks.push('active-width-density-reflow-keeps-source-selection');
      const placement = await page.evaluate(() => {
        const n = document.querySelector('[data-egret-text-editor]'),
          r = n.getBoundingClientRect(),
          c = document.querySelector('#scene').getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height, canvasLeft: c.left, canvasTop: c.top };
      });
      assert.ok(Math.abs(placement.left - placement.canvasLeft - 44) < 1);
      row.observations.push({ name: 'logical-css-placement', ...placement });
      await page.screenshot({ path: path.join(out, backend + '-native.png') });
      step = 'font failure / cancellation';
      const fontKey = state.fields.description.style.fontSet;
      await assert.rejects(call(page, 'replaceFonts', ['e_missing']));
      state = await current(page);
      assert.equal(state.fields.description.style.fontSet, fontKey);
      assert.equal(state.bindings.description.state, 'editing');
      assert.equal(await native(page).count(), 1);
      row.checks.push('failed-font-candidate-keeps-active-paired-fonts');
      await page.evaluate(() => {
        globalThis.fontCancelled = __egretTextEditing.replaceFonts(['e_alternate', 'e_arabic']).then(
          () => ({ ok: true }),
          cause => ({ ok: false, code: cause.code })
        );
        __egretTextEditing.cancelFontReplacement();
      });
      const cancelled = await page.evaluate(() => fontCancelled);
      assert.equal(cancelled.ok, false);
      state = await current(page);
      assert.equal(state.fields.description.style.fontSet, fontKey);
      row.checks.push('cancelled-font-candidate-keeps-active-generation');
      step = 'active font swap';
      await call(page, 'action', 'fonts');
      state = await current(page);
      assert.notEqual(state.fields.description.style.fontSet, fontKey);
      assert.equal(state.bindings.description.state, 'editing');
      assert.equal(state.fontStatus.sets, 1);
      assert.equal(state.fontStatus.editorLeases, 1);
      assert.equal(await page.evaluate(() => document.fonts.size), 2);
      row.checks.push('active-paired-font-swap-retires-old-css-and-source-leases');
      step = 'scroll cancellation';
      await call(page, 'action', 'scroll');
      state = await current(page);
      assert.equal(await native(page).count(), 0);
      assert.equal(state.fields.description.state, 'idle');
      assert.equal(state.fontStatus.editorLeases, 0);
      await call(page, 'action', 'reset-scroll');
      row.checks.push('fully-clipped-row-ends-native-edit-and-releases-retention');
      step = 'CSS placement profile';
      await activate(page, 'name');
      const natural = await native(page).boundingBox();
      await page.locator('#scene').evaluate(n => {
        n.style.width = '600px';
        n.style.height = '360px';
      });
      await call(page, 'sync');
      const scaled = await native(page).boundingBox();
      assert.ok(Math.abs(scaled.width / natural.width - 0.75) < 0.01);
      await page.locator('#scene').evaluate(n => {
        n.style.width = '800px';
        n.style.height = '480px';
      });
      await call(page, 'sync');
      await call(page, 'action', 'finish');
      row.checks.push('axis-aligned-css-scale-is-independent-from-dpr');
      step = 'fixed-overlay containing block admission';
      for (const [property, value] of [
        ['transform', 'translate(10px,5px)'],
        ['contain', 'layout'],
        ['willChange', 'transform']
      ]) {
        await page.evaluate(
          ({ property, value }) => {
            document.body.style[property] = value;
          },
          { property, value }
        );
        await assert.rejects(activate(page, 'name'), /PLACEMENT_UNSUPPORTED/);
        assert.equal(await native(page).count(), 0);
        await page.evaluate(property => {
          document.body.style[property] = '';
        }, property);
      }
      for (const selector of ['#scene', '.scene']) {
        await page.locator(selector).evaluate(node => {
          node.style.borderRadius = '50%';
        });
        await assert.rejects(activate(page, 'name'), /PLACEMENT_UNSUPPORTED/);
        assert.equal(await native(page).count(), 0);
        await page.locator(selector).evaluate(node => {
          node.style.borderRadius = '';
        });
      }
      await page.evaluate(() => {
        const canvas = document.querySelector('#scene'),
          parent = canvas.parentNode,
          next = canvas.nextSibling,
          host = document.createElement('div');
        document.body.append(host);
        host.attachShadow({ mode: 'open' }).append(canvas);
        globalThis.restoreCanvas = () => {
          parent.insertBefore(canvas, next);
          host.remove();
        };
      });
      await assert.rejects(activate(page, 'name'), /PLACEMENT_UNSUPPORTED/);
      await page.evaluate(() => {
        restoreCanvas();
        delete globalThis.restoreCanvas;
      });
      row.checks.push('transformed-contained-rounded-and-shadow-css-profiles-refuse');
      step = 'missing-glyph failure / recovery';
      await activate(page, 'description');
      await page.keyboard.press('Control+A');
      await page.keyboard.insertText('中文 😀');
      state = await current(page);
      assert.equal(state.fields.description.value, '中文 😀');
      assert.equal(await native(page).count(), 1);
      assert.equal(state.errors.length, 1);
      assert.equal(state.errors[0].code, 'ASSET_LOAD_FAILED');
      await call(page, 'action', 'finish');
      state = await current(page);
      assert.equal(state.bindings.description.state, 'settling');
      assert.equal(await native(page).inputValue(), '中文 😀');
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      state = await current(page);
      assert.equal(state.bindings.description.state, 'settling');
      assert.equal(await native(page).inputValue(), '中文 😀');
      row.checks.push('controlled-window-blur-preserves-unmatched-readonly-handoff');
      await call(page, 'setValue', 'description', 'Recovered 中文 العربية');
      state = await current(page);
      assert.equal(state.bindings.description.state, 'inactive');
      assert.equal(await native(page).count(), 0);
      assert.equal((await call(page, 'geometry', 'description')).text, 'Recovered 中文 العربية');
      row.checks.push('unavailable-emoji-keeps-native-value-until-valid-readonly-recovery');
      step = 'closed-root cleanup';
      const screenshot = await page.locator('#scene').screenshot({ path: path.join(out, backend + '-readonly.png') });
      row.observations.push({ name: 'canvas-screenshot', sha256: sha(screenshot) });
      await activate(page, 'description');
      state = await call(page, 'close');
      assert.equal(state.state, 'closed');
      assert.equal(await native(page).count(), 0);
      assert.equal(state.fontStatus.sets, 0);
      assert.equal(state.fontStatus.fontBytes, 0);
      assert.equal(state.fontStatus.editorLeases, 0);
      assert.equal(state.paragraphStatus.imageBytes, 0);
      assert.equal(state.paragraphStatus.geometryBytes, 0);
      assert.equal(await page.evaluate(() => document.fonts.size), 0);
      assert.deepEqual(
        state.errors.map(e => e.code),
        ['ASSET_LOAD_FAILED']
      );
      assert.deepEqual(pageErrors, []);
      row.expectedRefusals = state.errors;
      row.closed = { fonts: state.fontStatus, paragraph: state.paragraphStatus };
      row.checks.push('root-scope-engine-close-removes-native-fonts-images-and-leases');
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
  // Actual desktop browser checks for responsive behavior; these contexts emulate a viewport/DPR, not a phone or IME.
  result.responsive = [];
  for (const backend of ['webgl2', 'webgpu']) {
    const row = { backend, profile: 'desktop browser with emulated412px viewport/DPR3', checks: [] };
    result.responsive.push(row);
    context = await browser.newContext({ viewport: { width: 412, height: 950 }, deviceScaleFactor: 3 });
    const page = await context.newPage(),
      pageErrors = [];
    page.on('pageerror', error => pageErrors.push(String(error)));
    try {
      await page.goto(
        'http://127.0.0.1:' +
          server.address().port +
          '/examples/text-editing/index.html?backend=' +
          backend +
          '&fontConfig=' +
          encodeURIComponent(authored.configPath)
      );
      await page.waitForFunction(() => globalThis.__egretTextEditing !== undefined);
      await page.evaluate(() => __egretTextEditing.ready);
      let state = await current(page);
      assert.equal(state.preset, 'preview');
      assert.equal(state.logicalSize.width, 364);
      assert.equal(state.ui.viewport.width, 332);
      assert.equal(state.pixelRatio, 3);
      assert.equal(state.backingSize.width, 1092);
      assert.equal(state.backingSize.height, 1440);
      assert.deepEqual(state.errors, []);
      const fit = await page.evaluate(() => {
        const scene = document.querySelector('.scene'),
          canvas = document.querySelector('#scene');
        return {
          overflow: scene.scrollWidth - scene.clientWidth,
          width: canvas.getBoundingClientRect().width,
          viewport: innerWidth
        };
      });
      assert.ok(fit.overflow <= 1);
      assert.ok(fit.width <= fit.viewport);
      row.checks.push('responsive-scene-fits412px-and-native-DPR3-backing');
      await call(page, 'setValue', 'name', 'Viewport 中文');
      await call(page, 'setSelection', 'name', { anchor: 2, focus: 7, affinity: 'downstream' });
      await activate(page, 'name');
      state = await current(page);
      const source = state.fields.name.value,
        selection = state.fields.name.selection,
        key = state.fields.name.style.fontSet,
        bytes = state.fontStatus.fontBytes;
      assert.equal(state.viewRebuilds, 1);
      assert.equal(await native(page).count(), 1);
      await page.setViewportSize({ width: 768, height: 950 });
      await page.waitForFunction(() => {
        const state = __egretTextEditing.inspect();
        if (state.errors.length) throw Error(JSON.stringify(state.errors));
        return state.logicalSize.width === 720 && state.viewRebuilds === 2;
      });
      state = await current(page);
      assert.equal(state.fields.name.value, source);
      assert.deepEqual(state.fields.name.selection, selection);
      assert.equal(state.bindings.name.state, 'inactive');
      assert.equal(state.fontStatus.editorLeases, 0);
      assert.equal(await native(page).count(), 0);
      assert.equal((await call(page, 'geometry', 'name')).text, source);
      row.checks.push('true-width-change-rebuilds-existing-view-with-source-selection');
      assert.equal(state.fields.name.style.fontSet, key);
      assert.equal(state.fontStatus.sets, 1);
      assert.equal(state.fontStatus.fontBytes, bytes);
      assert.equal(state.fields.name.livePresentations, 1);
      row.checks.push('view-rebuild-reuses-model-fonts-and-one-live-presentation');
      await activate(page, 'name');
      await page.setViewportSize({ width: 768, height: 650 });
      await page.waitForTimeout(100);
      state = await current(page);
      assert.equal(state.viewRebuilds, 2);
      assert.equal(state.fields.name.state, 'editing');
      assert.deepEqual(state.fields.name.selection, selection);
      assert.equal(await native(page).count(), 1);
      row.checks.push('height-only-resize-preserves-native-edit-session');
      await call(page, 'action', 'width');
      state = await current(page);
      assert.equal(state.ui.viewport.width, 516);
      assert.equal(state.fields.name.state, 'editing');
      assert.equal(state.fontStatus.editorLeases, 1);
      row.checks.push('responsive-manual-width-change-retains-active-editor');
      await page.setViewportSize({ width: 1100, height: 950 });
      await page.waitForFunction(() => {
        const state = __egretTextEditing.inspect();
        if (state.errors.length) throw Error(JSON.stringify(state.errors));
        return state.logicalSize.width === 800 && state.viewRebuilds === 3;
      });
      state = await current(page);
      assert.equal(state.width, 576);
      assert.equal(state.fields.name.value, source);
      assert.equal(state.backingSize.width, 2400);
      assert.deepEqual(state.errors, []);
      row.checks.push('second-width-change-preserves-narrow-mode-and-DPR');
      await call(page, 'setValue', 'description', 'Anchor line '.repeat(120));
      await call(page, 'action', 'scroll');
      state = await current(page);
      const anchor = state.ui.anchor;
      assert.ok(anchor && state.ui.scrollOffset > 0);
      await page.setViewportSize({ width: 412, height: 950 });
      await page.waitForFunction(() => {
        const state = __egretTextEditing.inspect();
        if (state.errors.length) throw Error(JSON.stringify(state.errors));
        return state.logicalSize.width === 364 && state.viewRebuilds === 4;
      });
      state = await current(page);
      assert.equal(state.ui.anchor.key, anchor.key);
      assert.ok(Math.abs(state.ui.anchor.offset - anchor.offset) < 1);
      assert.equal(state.fields.name.value, source);
      row.checks.push('stable-visible-row-anchor-survives-width-change-with-logical-focus');
      await page.screenshot({ path: path.join(out, backend + '-responsive.png') });
      state = await call(page, 'close');
      assert.equal(state.fontStatus.sets, 0);
      assert.equal(state.fontStatus.editorLeases, 0);
      assert.equal(state.paragraphStatus.imageBytes, 0);
      assert.equal(await native(page).count(), 0);
      assert.deepEqual(pageErrors, []);
      row.checks.push('responsive-view-observer-root-fonts-and-native-owners-close');
      row.status = 'PASS';
    } catch (error) {
      row.status = 'FAIL';
      row.failure = String(error);
      row.state = await call(page, 'inspect').catch(() => undefined);
      throw error;
    } finally {
      await context.close();
      context = undefined;
    }
  }
  assert.deepEqual(sourceErrors, []);
  result.status = 'PASS';
} catch (cause) {
  result.status = 'FAIL';
  result.failure = { message: String(cause), stack: cause.stack };
  process.exitCode = 1;
} finally {
  await context?.close();
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  result.endedUtc = new Date().toISOString();
  result.sources = [...sources.values()].sort((a, b) => a.path.localeCompare(b.path));
  result.sourceErrors = sourceErrors;
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(
    JSON.stringify({
      status: result.status,
      reports: result.reports.map(r => ({
        backend: r.backend,
        status: r.status,
        checks: r.checks.length,
        step: r.step
      })),
      responsive: result.responsive?.map(r => ({ backend: r.backend, status: r.status, checks: r.checks.length })),
      failure: result.failure?.message
    })
  );
}
