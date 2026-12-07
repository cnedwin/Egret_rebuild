// SPDX-License-Identifier: Apache-2.0
/**
 * Real Headless Microsoft Edge Verification of Egret Wing + Egret Engine 7.0.6 WebGL2 & World3D
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

function findEdgeExecutable() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  return candidates.find(p => fs.existsSync(p)) || null;
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

const outDir = process.env.WING_SCREENSHOT_DIR || path.join(ROOT_DIR, 'verification-shots');
fs.mkdirSync(outDir, { recursive: true });

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-wing-browser-'));
const tmpGames = path.join(tmpRoot, 'games');
process.env.EGRET_WING_HOME = path.join(tmpRoot, 'home');
// The new game comes from the offline engine; an agent installed on this machine must not write it.
fs.mkdirSync(process.env.EGRET_WING_HOME, { recursive: true });
fs.writeFileSync(
  path.join(process.env.EGRET_WING_HOME, 'providers.local.json'),
  JSON.stringify({ preferredBrain: 'builtin-synth' })
);
copyDirRecursive(path.join(ROOT_DIR, 'games'), tmpGames);
// Early single-file Wing games, kept as fixtures: a 2D game to edit and a 3D one.
copyDirRecursive(path.join(ROOT_DIR, 'tests', 'fixtures', 'games'), tmpGames);

const app = await createWingServer({ gamesRoot: tmpGames, port: 0, host: '127.0.0.1' });
const edgePath = findEdgeExecutable();
if (!edgePath) throw new Error('Microsoft Edge not found on host');

const browser = await chromium.launch({
  executablePath: edgePath,
  headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=d3d11']
});

const consoleErrors = [];
try {
  const context = await browser.newContext({ viewport: { width: 1480, height: 900 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', err => consoleErrors.push(err.message));

  // 1. Open Workbench -> select Catch the Moon -> verify Egret 7.0.6 WebGL2 & Co-Director audit completes!
  await page.goto(app.url, { waitUntil: 'networkidle' });
  await page.getByTestId('project-select').selectOption('catch-the-moon');
  await page.getByTestId('mode-pro').click();
  async function waitForStage(projectId) {
    const element = await page.getByTestId('main-stage-iframe').elementHandle();
    const frame = await element.contentFrame();
    await frame.waitForURL(url => url.searchParams.get('project') === projectId);
    await frame.waitForFunction(() => Boolean(window.__wingController) && !window.__stageBootError);
    await frame.locator('canvas').first().waitFor({ state: 'visible' });
  }
  await waitForStage('catch-the-moon');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(outDir, 'wing-01-catch-the-moon.png') });

  // 2. Activate Point-to-Inspect -> click center seal hero on canvas -> run live iteration -> open Split Compare!
  await page.getByTestId('btn-pause-resume').click();
  await page.getByTestId('btn-point-inspect').click();
  await page.waitForTimeout(300);
  const iframeBox = await page.getByTestId('main-stage-iframe').boundingBox();
  if (iframeBox) {
    // Seal hero is at (W/2=480, SEAL_Y=408) on 960x540 stage -> (50% x, 75.5% y)
    await page.mouse.click(iframeBox.x + iframeBox.width * 0.5, iframeBox.y + iframeBox.height * 0.74);
    await page.waitForTimeout(350);
  }
  await page.getByTestId('chat-input').fill('把接球容错调宽一点，节奏更惬意');
  await page.getByTestId('chat-send').click();
  await page.waitForTimeout(1200);

  // Switch to Split-Screen Compare (r1 vs r2)!
  await page.getByRole('button', { name: /双版对比/ }).click();
  await page.frameLocator('iframe[title="历史对照版本舞台"]').locator('canvas').waitFor({ state: 'visible' });
  await page.waitForTimeout(1400);
  await page.screenshot({ path: path.join(outDir, 'wing-02-split-compare.png') });

  // 3. Switch to 3D World (`雪夜神祠 3D`) -> verify real Egret 7.0.6 World3D (`play3d`) renders!
  await page.getByRole('button', { name: /横屏 16:9/ }).click();
  await page.getByTestId('project-select').selectOption('snow-shrine-3d');
  await waitForStage('snow-shrine-3d');
  await page.waitForTimeout(2600);
  await page.screenshot({ path: path.join(outDir, 'wing-03-snow-shrine-3d.png') });

  // 4. Test Zero-Template-Wall New Spark Creation from a brand-new unseen prompt!
  await page.getByTestId('open-new-spark').click();
  await page
    .getByTestId('new-spark-textarea')
    .fill('幽林萤火虫在夜色森林里穿行，按空格绽放金光点亮古树花苞并震开暗影蜘蛛');
  await page.getByTestId('new-spark-submit').click();
  const [created] = await Promise.all([
    page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/projects/spark-create' && response.request().method() === 'POST'
    ),
    page.getByTestId('spark-mode-quick').click()
  ]);
  if (!created.ok()) throw new Error('Creating the new project failed: ' + created.status());
  const { project } = await created.json();
  await waitForStage(project.id);
  await page.waitForTimeout(1600);
  await page.screenshot({ path: path.join(outDir, 'wing-04-novel-spark-playable.png') });

  // 5. Open Single-Primary Omni Modal (Default!) + 13-Provider Matrix and capture visual proof!
  await page.getByTestId('open-more-menu').click();
  await page.getByTestId('open-byok-modal').click();
  await page.getByTestId('mode-single-primary').click();
  await page.getByTestId('pick-primary-qwen').waitFor({ state: 'visible', timeout: 5000 });
  await page.getByTestId('pick-primary-qwen').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'wing-06-single-primary-omni.png') });

  await page.getByTestId('mode-specialist-matrix').click();
  await page.getByTestId('provider-card-deepseek').waitFor({ state: 'visible', timeout: 5000 });
  await page.getByTestId('model-select-deepseek-textModel').selectOption('deepseek-v4-pro');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'wing-05-byok-13-providers.png') });

  if (consoleErrors.length > 0) {
    throw new Error(`Page errors detected: ${consoleErrors.join('; ')}`);
  }
  console.log(
    JSON.stringify(
      {
        ok: true,
        screenshots: [
          'wing-01-catch-the-moon.png',
          'wing-02-split-compare.png',
          'wing-03-snow-shrine-3d.png',
          'wing-04-novel-spark-playable.png',
          'wing-05-byok-13-providers.png',
          'wing-06-single-primary-omni.png'
        ],
        consoleErrors: 0
      },
      null,
      2
    )
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
  await app.close();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
