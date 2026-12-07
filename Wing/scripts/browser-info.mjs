// SPDX-License-Identifier: Apache-2.0
/**
 * Prints the browser Wing's tests and playtests run, as CI's runners have it: its version, its WebGL2 and WebGL
 * renderers and vendors, and whether WebGPU gives an adapter. The browser is the one `findBrowser` names
 * (`WING_BROWSER_EXE`, `WING_TEST_BROWSER_EXE`, else Edge or Chrome where they install), started headless as the tests
 * start it, on an empty page of a loopback server: WebGPU is offered only to a secure context, as the stage is. It
 * reports and never fails: a browser that does not start is said so, for the tests to fail on it.
 *
 *   node scripts/browser-info.mjs
 */
import http from 'node:http';
import { graphicsInfo, graphicsLine } from '../server/graphics-info.mjs';
import { findBrowser } from '../server/playtest.mjs';

const executablePath = findBrowser();
if (!executablePath) {
  console.log('Browser: none found (set WING_BROWSER_EXE or WING_TEST_BROWSER_EXE)');
} else {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>Wing browser info</title>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({ executablePath, headless: true, timeout: 30_000 });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    console.log(graphicsLine(await graphicsInfo(page)));
  } catch (error) {
    console.log(`Browser at ${executablePath} did not start: ${String(error?.message || error).split('\n')[0]}`);
  } finally {
    await browser?.close().catch(() => {});
    server.close();
  }
}
