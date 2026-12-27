// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

const executablePath = process.env.WING_TEST_BROWSER_EXE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE for the retro property panel';

test('retro property panel edits only the selected fields and reports the stage in a narrow inspector', {
  skip,
  timeout: 60000
}, async t => {
  const { build } = await import('esbuild');
  const { chromium } = await import('playwright-core');
  const { outputFiles } = await build({
    stdin: {
      resolveDir: path.resolve(import.meta.dirname, '../src'),
      loader: 'jsx',
      contents: `
        import {createRoot} from 'react-dom/client';
        import {flushSync} from 'react-dom';
        import {Inspector} from './RetroInspector';
        import './retro-layers.css';
        import './retro-workspace.css';
        import './styles.css';
        const root = createRoot(document.querySelector('aside'));
        const skin = {id: 'root', kind: 'skin', text: 'Main'};
        const other = {id: 'elsewhere', kind: 'scroll', sceneId: 'other'};
        window.show = (item, display, props = {}) => {
          const patch = next => {
            window.lastPatch = next;
            window.show({...item, ...next}, display, props);
          };
          window.item = item;
          const box = {id: item?.id || 'scene', props, display};
          flushSync(() => root.render(<Inspector key={box.id} title={item?.kind}
            item={item} box={box} patch={patch} editable={true} locked={false}
            widgets={item ? [item, skin, other] : []} groups={[]} group=""
            size={{width: 360, height: 640}} />));
        };
      `
    },
    jsx: 'automatic',
    bundle: true,
    outdir: 'out',
    write: false
  });
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1000, height: 730 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    errors.push(route.request().url());
    return route.abort();
  });
  await page.setContent(`<!doctype html><body>
    <div class="retro-shell" style="display:block;height:100%">
      <div class="rw-work" style="display:block;min-width:0;height:100%">
        <aside class="rw-pane rw-inspector" style="width:250px;height:100%"></aside>
      </div>
    </div></body>`);
  await page.addStyleTag({ content: outputFiles.find(f => f.path.endsWith('.css')).text });
  await page.addScriptTag({ content: outputFiles.find(f => f.path.endsWith('.js')).text });
  const id = key => page.getByTestId('retro-' + key);
  const item = () => page.evaluate(() => window.item);
  const fits = async () =>
    assert.ok(await page.locator('.rw-properties').evaluate(e => e.scrollWidth <= e.clientWidth));
  await page.evaluate(() =>
    window.show(
      { id: 'list', kind: 'list', items: ['a'], x: 1, y: -7 },
      {
        cacheAsBitmap: { available: false, state: 'unsupported', reason: 'display-module' },
        zIndex: { available: false, state: 'fallback', reason: 'authored-order' }
      },
      { scrollY: 10, maxScrollY: 120, selectedIndex: 1 }
    )
  );
  assert.deepEqual(
    await id('parentId')
      .locator('option')
      .evaluateAll(options => options.map(o => o.value)),
    ['', 'root']
  );
  await id('parentId').selectOption('root');
  assert.deepEqual(await page.evaluate(() => window.lastPatch), { parentId: 'root' });
  assert.ok(await page.getByLabel('停靠').isDisabled());
  assert.equal(await page.getByLabel('图层分组').count(), 0);
  assert.equal(await id('y').inputValue(), '-7');
  await id('parentId').selectOption('');
  assert.ok(
    await page.evaluate(() => Object.hasOwn(window.lastPatch, 'parentId') && window.lastPatch.parentId === undefined)
  );
  assert.ok(await page.getByLabel('停靠').isEnabled());
  assert.ok(await page.getByLabel('图层分组').isEnabled());
  await id('items').fill('x'.repeat(121));
  assert.ok(await page.getByRole('alert').isVisible());
  assert.deepEqual((await item()).items, ['a']);
  await id('items').fill('First\n\nThird');
  await id('rowHeight').fill('40');
  await id('scrollY').fill('10');
  await id('strokeWidth').fill('3');
  await id('shadowX').fill('-8');
  await id('shadowBlur').fill('6');
  await id('action').selectOption('emit-event');
  assert.equal(await id('action').locator('option').count(), 2);
  assert.match(await id('scroll-status').innerText(), /选中第 2 行/);
  assert.match(await id('display-fallback').innerText(), /缺少显示模块/);
  assert.match(await id('status-zIndex').innerText(), /兼容排序/);
  assert.ok(await id('pixelHit').isDisabled());
  await id('cacheAsBitmap').check();
  await id('zIndex').fill('1.2');
  assert.equal((await item()).zIndex, undefined);
  await id('zIndex').fill('-17');
  const data = await item();
  assert.deepEqual(data.items, ['First', '', 'Third']);
  assert.deepEqual([data.rowHeight, data.scrollY, data.strokeWidth, data.shadowX, data.shadowBlur], [40, 10, 3, -8, 6]);
  assert.ok(data.cacheAsBitmap && data.zIndex === -17 && data.action === 'emit-event');
  await fits();

  await page.evaluate(() => window.show({ id: 'view', kind: 'scroll', height: 120 }));
  await id('contentHeight').fill('440');
  assert.equal((await item()).contentHeight, 440);
  for (const field of ['action', 'text', 'data-source', 'fontSize', 'strokeWidth'])
    assert.equal(await id(field).count(), 0);
  await page.evaluate(() =>
    window.show(
      { id: 'button', kind: 'scale9-btn' },
      {
        pixelHit: { available: true, state: 'ready', bytes: 512 },
        cacheAsBitmap: { available: true, state: 'direct', reason: 'dependency', hits: 9, rebuilds: 2 },
        observeDisplay: { available: true, state: 'active', count: 2, events: ['attached', 'addedToStage'] },
        renderTexture: { available: true, state: 'ready', picture: 'https://example.invalid/image.png' }
      }
    )
  );
  await id('pixelHit').check();
  await id('renderTexture').check();
  await id('observeDisplay').check();
  const selected = await item();
  assert.ok(selected.pixelHit && selected.observeDisplay && selected.renderTexture);
  assert.match(await id('status-cacheAsBitmap').innerText(), /阻止缓存 · 命中 9 · 重建 2/);
  assert.match(await id('status-observeDisplay').innerText(), /加入容器 → 进入舞台/);
  assert.ok(await id('status-cacheAsBitmap').getByTitle('dependency').isVisible());
  assert.ok(await id('status-observeDisplay').getByTitle('attached → addedToStage').isVisible());
  assert.match(await id('status-pixelHit').innerText(), /512 B/);
  assert.equal(await page.locator('img').count(), 0);
  await fits();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.evaluate(() =>
    window.show(
      { id: 'bound', kind: 'scale9-btn', dataSource: 'save', dataKey: 'count' },
      { renderTexture: { available: true, state: 'ready', picture: document.createElement('canvas').toDataURL() } }
    )
  );
  assert.ok(await id('pixelHit').isDisabled());
  await page.getByAltText('渲染纹理预览').waitFor();
  await fits();
  await page.evaluate(() => window.show({ id: 'popup', kind: 'popup-panel' }));
  assert.equal(await id('parentId').count(), 0);
  await page.evaluate(() => window.show({ id: 'legacy', kind: 'panel', color: '#123456' }));
  assert.equal(await id('backgroundColor').inputValue(), '#123456');
  assert.equal(await id('color').inputValue(), '#ffffff');
  await id('color').fill('#aabbcc');
  assert.equal((await item()).backgroundColor, '#123456');
  assert.equal((await item()).color, '#aabbcc');
  await page.evaluate(() => window.show(null, {}, { text: 'original' }));
  assert.equal(await id('cacheAsBitmap').count(), 0);
  assert.equal(await id('text').inputValue(), 'original');
  assert.deepEqual(errors, []);
});
