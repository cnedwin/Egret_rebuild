// SPDX-License-Identifier: Apache-2.0
/**
 * Draws a shader of a game at fixed moments, in a headless browser that reaches nothing but this file's own answers: the
 * page is that of `tools/shader-2d/preview-page.mjs`, the engine the one the game runs on. The shader's source is read by
 * its syntax (`shader-source.mjs`); no module of the game is run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectEngineDir } from './engine-versions.mjs';
import { benchBrowserOptions } from './model-look-browser.mjs';
import { findBrowser } from './playtest.mjs';
import { projectFile, validSegment } from './project-modules.mjs';
import { acceptsValue, checkShaderDraft, shaderRequestError } from './shader-check.mjs';
import { difference } from './shader-preview-measure.mjs';

const ORIGIN = 'https://shader.invalid';
const PAGE_MS = 20_000;
const MOMENTS = [0, 0.5, 1.5];
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const here = path.dirname(fileURLToPath(import.meta.url));

function pictureFile(dir, name, field) {
  const isPlain = typeof name === 'string' && /^assets\//.test(name) && name.split('/').every(validSegment);
  const file = isPlain && TYPES[path.extname(name).toLowerCase()] ? projectFile(dir, name) : null;
  if (!file)
    throw shaderRequestError('SHADER_PICTURE_INVALID', `${field} 要写成 assets/ 下面的一张 PNG、JPEG 或 WebP。`);
  return file;
}
const readPixels = ({ width, height, pixels }) => ({
  width,
  height,
  data: new Uint8Array(Buffer.from(pixels, 'base64'))
});
/** The average color and opacity of what is drawn, 0 to 255. */
function average({ data }) {
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
  return sum.map(value => Math.round((4 * value) / data.length));
}

/**
 * `{ ok, shader, problems, backend, moments: [{ time, changed, moved, average }], picture }`: `changed` is the share of
 * the pixels the shader changed, `moved` the share that changed since the moment before, `picture` a PNG with the moments
 * side by side on a checkered ground. `sweep` takes one parameter from its `min` to its `max` over the moments. When
 * nothing changed, `note` says what to try. A shader with a mistake gives its problems and no picture.
 */
export async function previewShader(
  dir,
  { path: file, source, name, at = MOMENTS, params = {}, sweep, picture, textures = {}, as, backend = 'webgl2' } = {},
  { browserPath = findBrowser(), timeoutMs = PAGE_MS } = {}
) {
  if (
    !Array.isArray(at) ||
    at.length === 0 ||
    at.length > 6 ||
    at.some((time, i) => typeof time !== 'number' || !(time >= (at[i - 1] ?? 0) && time <= 120))
  )
    throw shaderRequestError('SHADER_MOMENTS_INVALID', 'at 是 1 到 6 个从小到大的时刻，单位秒，不超过 120。');
  if (!['webgl2', 'webgpu'].includes(backend))
    throw shaderRequestError('SHADER_BACKEND_INVALID', 'backend 是 webgl2 或 webgpu。');
  const checked = await checkShaderDraft(dir, { path: file, source });
  const item = name ? (checked.items ?? [checked]).find(one => one.name === name || one.export === name) : checked;
  if (!item) throw shaderRequestError('SHADER_NOT_FOUND', `文件里没有叫 ${name} 的着色器。`, 404);
  const answer = { ok: false, shader: item.name, path: item.path, problems: item.problems, params: item.params };
  if (!item.stage) return answer;
  for (const [key, value] of Object.entries(params))
    if (!acceptsValue(item.stage.uniforms[key], value))
      throw shaderRequestError('SHADER_PARAM_INVALID', `参数 ${key} 不存在，或者值的类型不对。`);
  const swept = sweep === undefined ? null : item.stage.uniforms[sweep];
  if (sweep !== undefined && (typeof swept?.min !== 'number' || typeof swept.max !== 'number'))
    throw shaderRequestError('SHADER_PARAM_INVALID', `参数 ${sweep} 不存在，或者没有 min 和 max。`);
  const served = new Map([
    ['/page.mjs', [path.join(here, 'shader-preview-page.mjs'), 'text/javascript']],
    ['/engine.mjs', [path.join(projectEngineDir(dir), 'egret2d', 'egret2d.mjs'), 'text/javascript']]
  ]);
  const serve = (given, field) => {
    const real = pictureFile(dir, given, field);
    const url = `/given/${served.size}`;
    served.set(url, [real, TYPES[path.extname(real).toLowerCase()]]);
    return url;
  };
  const { lines: _lines, ...shader } = item.stage;
  const wanted = {
    backend,
    shader,
    uniforms: { ...Object.fromEntries(item.params.map(one => [one.name, one.value])), ...params },
    picture: picture && serve(picture, 'picture'),
    textures: Object.fromEntries(
      Object.entries(textures).map(([key, given]) => [key, serve(given, `textures.${key}`)])
    ),
    as: as ?? (item.kind === 'filter' ? 'filter' : 'material'),
    padding: 32
  };
  if (!browserPath)
    throw shaderRequestError('BROWSER_MISSING', '这台电脑上没有找到 Edge、Chrome 或 Chromium，画不了预览。', 503);
  const imports = Object.fromEntries(
    ['@egret/engine', '@egret/engine/shader2d', '@egret/engine/web/game'].map(entry => [entry, '/engine.mjs'])
  );
  const page = `<!doctype html><meta charset="utf-8"><script type="importmap">${JSON.stringify({ imports })}</script><style>html,body{margin:0;background:#000}</style><canvas></canvas><script type="module" src="/page.mjs"></script>`;
  const { chromium } = await import('playwright-core');
  const { args, ...options } = benchBrowserOptions();
  const browser = await chromium.launch({
    executablePath: browserPath,
    ...options,
    args: [...args, ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : [])]
  });
  const said = [];
  try {
    const tab = await browser.newPage();
    tab.setDefaultTimeout(timeoutMs);
    tab.on('pageerror', error => said.push(String(error?.message ?? error)));
    await tab.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== ORIGIN) return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: page });
      if (url.pathname === '/preview.json')
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(wanted) });
      const known = served.get(url.pathname);
      return known
        ? route.fulfill({ contentType: known[1], body: fs.readFileSync(known[0]) })
        : route.fulfill({ status: 404, body: '' });
    });
    await tab.goto(ORIGIN + '/');
    try {
      await tab.waitForFunction(() => globalThis.__previewReady === true);
    } catch (error) {
      throw new Error(said[0] ?? String(error.message).split('\n')[0]);
    }
    const draw = (time, on, uniforms = {}) =>
      tab.evaluate(
        ([time, on, uniforms]) => globalThis.__preview.draw(time, { on, ground: 'scene', uniforms }),
        [time, on, uniforms]
      );
    const frames = [],
      moments = [];
    for (const [index, time] of at.entries()) {
      const value = swept && swept.min + ((swept.max - swept.min) * index) / Math.max(1, at.length - 1),
        drawn = await draw(time, true, swept ? { [sweep]: value } : {}),
        shown = readPixels(drawn),
        plain = readPixels(await draw(time, false)),
        before = frames.length ? readPixels(frames.at(-1)) : shown;
      frames.push(drawn);
      moments.push({
        time,
        ...(swept ? { [sweep]: round(value) } : {}),
        changed: round(difference(shown, plain).apart),
        moved: round(difference(shown, before).apart),
        average: average(shown)
      });
    }
    const { report, warnings } = await tab.evaluate(() => ({
      report: { state: __preview.report.state, messages: __preview.report.messages },
      warnings: __preview.warnings
    }));
    const sheet = await tab.evaluate(frames => {
      const size = 320,
        canvas = new OffscreenCanvas(size * frames.length, size),
        paint = canvas.getContext('2d');
      frames.forEach(({ width, height, pixels }, i) => {
        const bytes = Uint8ClampedArray.from(atob(pixels), c => c.charCodeAt(0)),
          one = new OffscreenCanvas(width, height);
        one.getContext('2d').putImageData(new ImageData(bytes, width, height), 0, 0);
        paint.drawImage(one, i * size, 0, size, size);
      });
      return canvas.convertToBlob({ type: 'image/png' }).then(
        blob =>
          new Promise(resolve => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.readAsDataURL(blob);
          })
      );
    }, frames);
    const refused = report.messages
      .filter(one => one.severity === 'error')
      .map(one => {
        const [line, column, where = item.path] = item.stage.lines[one.part]?.[one.line - 1] ?? [1, 1];
        const text = [one.text, one.fix].filter(Boolean).join(' ');
        return { path: where, line, column, severity: 'error', code: one.code, message: { en: text, zh: text } };
      });
    return {
      ...answer,
      ok: report.state === 'ready' && said.length === 0,
      problems: [...item.problems, ...refused],
      backend,
      as: wanted.as,
      moments,
      ...(moments.every(one => one.changed < 0.002)
        ? {
            note: 'Nothing changed: its parameters rest at values without an effect. Give `params`, or `sweep` one. 画面没变：参数停在没有效果的值上，请给 params，或用 sweep 扫一个参数。'
          }
        : {}),
      ...(said.length + warnings.length ? { warnings: [...new Set([...said, ...warnings])].slice(0, 8) } : {}),
      picture: Buffer.from(sheet, 'base64')
    };
  } finally {
    await browser.close();
  }
}
const round = value => Math.round(value * 1000) / 1000;
