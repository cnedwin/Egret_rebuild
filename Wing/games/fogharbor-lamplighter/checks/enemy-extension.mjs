// node checks/enemy-extension.mjs <Wing source directory>
// WING_BROWSER_EXE can select a locally installed Chromium browser.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createReadStream, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const wingDir = path.resolve(process.argv[2] || process.env.WING_SOURCE_DIR || 'Wing');
const loadWing = file => import(pathToFileURL(path.join(wingDir, 'server', file + '.mjs')).href);
const { chromium } = createRequire(path.join(wingDir, 'package.json'))('playwright-core');
const { startPreview } = await loadWing('play-preview');
const { settleStudioArt, slotProblems } = await loadWing('game-studio');
const { encodeRgbaToPng, decodePngToRgba } = await loadWing('atlas-baker');
const source = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'wing-enemy-extension-'));
const read = name => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
const save = (name, value) => writeFileSync(path.join(dir, name), JSON.stringify(value));
const project = 'enemy-extension';
const additions = [
  { id: 'tide-runner', slot: 'foe-lantern-skate', color: [8, 247, 53] },
  { id: 'reef-drifter', slot: 'sea-sparrow', color: [240, 8, 223] }
];

let preview, browser;
try {
  for (const file of ['src', 'assets', 'game.mjs', 'tables.json', 'wing.game.json', 'tuning.json']) {
    cpSync(path.join(source, file), path.join(dir, file), { recursive: true });
  }
  const tables = read('tables.json');
  const manifest = read('wing.game.json');
  const moth = tables.enemies.rows.find(row => row.id === 'moth');
  for (const { id, slot, color } of additions) {
    const file = 'assets/' + slot + '.png';
    const pixels = Buffer.alloc(24 * 16 * 4);
    for (let y = 1; y < 15; y++)
      for (let x = 1; x < 23; x++) {
        if (Math.abs(x - 12) + Math.abs(y - 8) < 13) pixels.set([...color, 255], 4 * (24 * y + x));
      }
    writeFileSync(path.join(dir, file), encodeRgbaToPng(24, 16, pixels));
    manifest.slots.push({ id: slot, file, kind: 'sprite2d', label: id, prompt: '潮线测试鱼' });
    tables.enemies.rows.push({ ...moth, id, slot, zh: id, en: id, hp: 1000, damage: 1, speed: 130, radius: 14 });
  }
  Object.assign(tables.waves.rows[0], { pattern: additions.map(row => row.id), rate: 6, cap: 60 });
  save('tables.json', tables);
  save('wing.game.json', manifest);
  assert.deepEqual(slotProblems(dir), []);
  await settleStudioArt(dir, { previewId: project });

  const contentTypes = {
    '.html': 'text/html',
    '.mjs': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav'
  };
  preview = await startPreview({
    hosts: ['127.0.0.1'],
    originFile: path.join(dir, 'origins', 'preview.json'),
    publicDir: path.join(wingDir, 'public'),
    resolveProject: id => (id === project ? dir : null),
    sendJson: (res, code, data) =>
      res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data)),
    serveStaticFile(res, file) {
      res.writeHead(200, { 'Content-Type': contentTypes[path.extname(file)] || 'application/octet-stream' });
      createReadStream(file).pipe(res);
    }
  });
  browser = await chromium.launch({
    executablePath: process.env.WING_BROWSER_EXE,
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--disable-background-networking']
  });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  const faults = [];
  page.on('pageerror', err => faults.push(err.message));
  await page.goto(preview.url + '/stage.html?project=' + project);
  await page.waitForFunction(() => window.__wingController?.wing?.scenes.current === 'title');
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(() => window.__wingController.wing.scenes.current === 'field');
  await page.keyboard.up('ArrowRight');
  await page.evaluate(async () => {
    const module = performance.getEntriesByType('resource').find(entry => entry.name.includes('/src/state.ts'));
    window.fixtureState = (await import(module.name)).state;
  });
  // Inspect live rules and pixels separately. A broken near actor can be invisible while its batch still draws.
  const seen = new Set();
  const deadline = Date.now() + 30000;
  while (seen.size < 4 && Date.now() < deadline) {
    const poses = await page.evaluate(
      slots => {
        const run = window.fixtureState.run;
        const game = window.__wingController.runtime.rawGame;
        const nearActors = [];
        function walk(node) {
          if (!node.visible) return;
          if (Object.values(slots).includes(node.__wingEntityId)) nearActors.push(node);
          for (let i = 0; i < node.numChildren; i++) walk(node.getChildAt(i));
        }
        walk(game.world);
        return run.foes
          .filter(f => Object.hasOwn(slots, f.kind) && f.hp > 0 && f.telegraph <= 0)
          .map(f => ({
            id: f.kind,
            x: f.x - game.view.x,
            y: f.y - game.view.y - 5,
            distance: Math.hypot(f.x - run.x, f.y - run.y),
            hasActor: nearActors.some(
              a => a.__wingEntityId === slots[f.kind] && Math.abs(a.x - f.x) < 3 && Math.abs(a.y - f.y + 5) < 4
            )
          }));
      },
      Object.fromEntries(additions.map(row => [row.id, row.slot]))
    );
    const { rgba, width, height } = decodePngToRgba(await page.screenshot());
    for (const pose of poses) {
      if (pose.x < 15 || pose.x > width - 15 || pose.y < 65 || pose.y > height - 15) continue;
      const mode = pose.distance < 85 && pose.hasActor ? 'near' : pose.distance > 170 && !pose.hasActor ? 'far' : null;
      if (!mode) continue;
      const color = additions.find(row => row.id === pose.id).color;
      let matching = 0;
      for (let y = Math.floor(pose.y) - 12; y <= pose.y + 12; y++) {
        for (let x = Math.floor(pose.x) - 12; x <= pose.x + 12; x++) {
          const offset = (y * width + x) * 4;
          if (color.every((v, i) => Math.abs(v - rgba[offset + i]) < 38)) matching++;
        }
      }
      if (matching >= 12) seen.add(pose.id + '/' + mode);
    }
  }
  assert.deepEqual(faults, []);
  assert.deepEqual([...seen].sort(), additions.flatMap(row => [row.id + '/far', row.id + '/near']).sort());
  console.log('Wing field rendered live wave enemies at both distances:', [...seen].sort().join(', '));
} finally {
  await browser?.close();
  await preview?.close();
  rmSync(dir, { recursive: true, force: true });
}
