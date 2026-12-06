import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Use Wing's editor settlement, Preview server, stage page and TypeScript loader verbatim. */
export async function checkNewDishPreview(browser, source, studio) {
  const { startPreview } = await import(pathToFileURL(join(studio, 'server/play-preview.mjs')).href);
  const { settleStudioArt, slotProblems } = await import(pathToFileURL(join(studio, 'server/game-studio.mjs')).href);
  const dir = await mkdtemp(join(tmpdir(), 'wing-dish-preview-'));
  const project = 'night-market-dish-preview',
    slot = 'fixture-rice-cake';
  const readJson = async name => JSON.parse(await readFile(join(dir, name), 'utf8'));
  const writeJson = (name, obj) => writeFile(join(dir, name), JSON.stringify(obj));
  let preview, page;
  try {
    await Promise.all(
      ['game.mjs', 'src', 'assets', 'wing.game.json', 'tables.json', 'tuning.json', 'slots.json'].map(name =>
        cp(join(source, name), join(dir, name), { recursive: true })
      )
    );
    const registry = await readFile(join(dir, 'src/art-registry.ts'), 'utf8');
    assert.ok(!registry.includes(slot));
    assert.ok(!(await readJson('slots.json')).slots.some(row => row.id === slot));
    const [game, tables] = await Promise.all([readJson('wing.game.json'), readJson('tables.json')]);
    // A publisher can name the PNG differently from the slot. Display it in an
    // empty opening cell so the actual first frame verifies the selected texture.
    const file = 'assets/food-b06.png';
    game.slots.push({ id: slot, kind: 'sprite2d', file, label: '试做米糕' });
    tables.items.rows.push({
      ...tables.items.rows.find(i => i.id === 'A2'),
      id: 'fixture-cake',
      slot,
      zh: '试做米糕',
      en: 'Test rice cake'
    });
    tables.openingStock.rows.push({ id: 'fixture-tray', col: 1, row: 1, item: 'fixture-cake' });
    await Promise.all([writeJson('wing.game.json', game), writeJson('tables.json', tables)]);
    assert.deepEqual(slotProblems(dir), []);
    // The normal Wing editor does this automatically after each successful edit.
    // It resolves asset URLs in slots.json; it never writes game source modules.
    await settleStudioArt(dir, { previewId: project });
    await mkdir(join(dir, 'origins'));
    const mime = {
      '.html': 'text/html; charset=utf-8',
      '.mjs': 'text/javascript',
      '.svg': 'image/svg+xml',
      '.png': 'image/png',
      '.wav': 'audio/wav'
    };
    preview = await startPreview({
      hosts: ['127.0.0.1'],
      workbenchPort: 0,
      originFile: join(dir, 'origins', 'preview.json'),
      publicDir: join(studio, 'public'),
      resolveProject: id => (id === project ? dir : null),
      serveStaticFile(res, path) {
        res.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream' });
        createReadStream(path)
          .on('error', () => res.destroy())
          .pipe(res);
      },
      sendJson(res, status, value) {
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
      }
    });
    const assetUrl = '/games-live/' + project + '/' + file;
    page = await browser.newPage({ viewport: { width: 450, height: 800 }, deviceScaleFactor: 1 });
    const errors = [],
      images = new Set();
    page.on('pageerror', e => errors.push(String(e)));
    page.on('response', r => {
      if (r.ok()) images.add(new URL(r.url()).pathname);
    });
    await page.goto(preview.url + '/stage.html?project=' + project);
    await page.waitForFunction(
      ({ id, url }) => {
        const ctrl = window.__wingController;
        const art = ctrl?.getSlotArt();
        return (
          ctrl?.runtime.latestState?.scene === 'title' &&
          ctrl.wing.asset(id) === url &&
          art.shown.includes(id) &&
          !art.standIns.includes(id)
        );
      },
      { id: slot, url: assetUrl },
      { timeout: 45000 }
    );
    assert.ok(images.has('/games-live/' + project + '/boot.json'), 'real Preview boot document');
    assert.ok(images.has(assetUrl), 'declared file loaded');
    const box = await page.evaluate(
      id => window.__wingController.getEntityScreenBoxes().find(b => b.slotId === id),
      slot
    );
    assert.ok(box?.width > 0 && box.width < 75 && box.height > 0 && box.height < 75, 'fixture displayed on board');
    assert.deepEqual(errors, []);
    assert.equal(await readFile(join(dir, 'src/art-registry.ts'), 'utf8'), registry);
    return { slot, file, width: box.width, height: box.height };
  } finally {
    await page?.close();
    await preview?.close();
    await rm(dir, { recursive: true, force: true });
  }
}
