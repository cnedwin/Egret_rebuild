// SPDX-License-Identifier: Apache-2.0
// Draws checked shaders in a headless browser for check.mjs --preview. The page comes from a server on this computer
// and loads the engine the project installed; nothing is fetched from elsewhere.
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { coverage, darkEdges, difference } from './measure.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)),
  TYPES = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp'
  };

async function loadPlaywright(named) {
  const asked = named ?? process.env.EGRET_PLAYWRIGHT;
  if (asked) {
    const file = path.resolve(asked),
      found = fs.statSync(file, { throwIfNoEntry: false })?.isDirectory() ? path.join(file, 'index.mjs') : file;
    return (await import(pathToFileURL(found).href)).chromium;
  }
  const require = createRequire(path.join(process.cwd(), 'package.json'));
  for (const name of ['playwright', 'playwright-core'])
    try {
      return require(name).chromium;
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }
  throw new Error(
    'A preview needs Playwright, which was not found. Install playwright-core in the project, or name its index.mjs with --playwright.'
  );
}

async function launch(chromium) {
  const failures = [];
  // An installed browser first, then the one Playwright brings.
  for (const channel of ['msedge', 'chrome', undefined])
    try {
      return await chromium.launch({ ...(channel && { channel }), args: ['--use-mock-keychain'] });
    } catch (error) {
      failures.push(`${channel ?? 'chromium'}: ${String(error.message).split('\n')[0]}`);
    }
  throw new Error('No browser for the preview could be started.\n' + failures.join('\n'));
}

/** The import map of the engine and the packages it needs, from their own package.json files. */
export function engineImports(engine) {
  const folders = new Map(),
    imports = {};
  const add = (name, folder) => {
    if (folders.has(name)) return;
    folders.set(name, folder);
    const {
        exports,
        imports: inner,
        main,
        dependencies
      } = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')),
      url = target => `/pkg/${name}/${target.replace(/^\.\//, '')}`,
      file = target => (typeof target === 'string' ? target : (target.import ?? target.default ?? target.browser));
    if (typeof exports === 'object')
      for (const [entry, target] of Object.entries(exports)) {
        const at = entry.startsWith('.') ? file(target) : file(exports),
          key = entry.startsWith('.') ? entry.slice(1) : '';
        if (typeof at === 'string' && !entry.includes('*') && /\.m?js$/.test(at)) imports[name + key] = url(at);
      }
    else imports[name] = url(main ?? 'index.js');
    for (const [key, target] of Object.entries(inner ?? {}))
      if (typeof file(target) === 'string') imports[key] = url(file(target));
    for (const next of Object.keys(dependencies ?? {})) {
      for (let at = folder; ; at = path.dirname(at)) {
        const beside = path.join(at, 'node_modules', next);
        if (fs.existsSync(path.join(beside, 'package.json'))) {
          add(next, fs.realpathSync(beside));
          break;
        }
        if (at === path.dirname(at)) throw new Error(`The engine needs ${next}, which is not installed`);
      }
    }
  };
  add('@egret/engine', engine);
  return { imports, folders };
}

const number = text => {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) throw new Error(`"${text}" is not a number`);
  return value;
};
const pairs = list =>
  Object.fromEntries(
    list.map(item => {
      const at = item.indexOf('=');
      if (at < 1) throw new Error(`"${item}" is not name=value`);
      return [item.slice(0, at), item.slice(at + 1)];
    })
  );

export async function previewShaders(reports, options) {
  const moments = options.at.split(',').map(number),
    backends = options.backend === 'both' ? ['webgl2', 'webgpu'] : [options.backend],
    given = pairs(options.texture),
    served = new Map(),
    { imports, folders } = engineImports(options.engine);
  if (
    moments.length === 0 ||
    moments.length > 8 ||
    moments.some((time, index) => time < (moments[index - 1] ?? 0) || time > 600)
  )
    throw new Error('--at takes up to eight rising moments between 0 and 600 seconds');
  const serve = file => {
    const full = path.resolve(file);
    if (!fs.existsSync(full)) throw new Error(`${file} does not exist`);
    const url = `/given/${served.size}${path.extname(full).toLowerCase()}`;
    served.set(url, full);
    return url;
  };
  const picture = options.picture === 'white' ? 'white' : options.picture && serve(options.picture),
    textures = Object.fromEntries(Object.entries(given).map(([name, file]) => [name, serve(file)]));
  let wanted;
  const page = `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><script type="importmap">${JSON.stringify({ imports })}</script><style>html,body{margin:0;background:#000}</style><canvas></canvas><script type="module" src="/page.mjs"></script>`;
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url, 'http://x').pathname),
      send = (body, type) => {
        response.writeHead(200, { 'content-type': type });
        response.end(body);
      };
    if (name === '/') return send(page, 'text/html; charset=utf-8');
    if (name === '/preview.json') return send(JSON.stringify(wanted), 'application/json');
    let file = name === '/page.mjs' ? path.join(here, 'preview-page.mjs') : served.get(name);
    if (name.startsWith('/pkg/'))
      for (const [pack, folder] of folders)
        if (name.startsWith(`/pkg/${pack}/`)) {
          const inside = path.resolve(folder, name.slice(`/pkg/${pack}/`.length));
          if (inside.startsWith(folder + path.sep)) file = inside;
        }
    if (!file || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      response.writeHead(404);
      return response.end();
    }
    send(fs.readFileSync(file), TYPES[path.extname(file)] ?? 'application/octet-stream');
  });
  const results = [],
    chromium = await loadPlaywright(options.playwright),
    browser = await launch(chromium);
  fs.mkdirSync(options.output, { recursive: true });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    for (const report of reports) {
      const { compiled: _ignored, ...shader } = report.options,
        inputs = shader.uniforms ?? {},
        uniforms = {};
      for (const [name, text] of Object.entries(pairs(options.set))) {
        if (!(name in inputs))
          throw new Error(
            `${report.name} has no parameter "${name}"; it has ${Object.keys(inputs).join(', ') || 'none'}`
          );
        const parts = text.split(',').map(number);
        uniforms[name] = parts.length === 1 ? parts[0] : parts;
      }
      const swept = options.sweep && inputs[options.sweep];
      if (options.sweep && typeof swept?.value !== 'number')
        throw new Error(`--sweep needs a parameter of one number; ${report.name} has no such "${options.sweep}"`);
      for (const backend of backends) {
        wanted = { backend, shader, uniforms, textures, picture, as: options.as, padding: number(options.padding) };
        const tab = await browser.newPage({ viewport: { width: 700, height: 700 } }),
          said = [];
        tab.on('pageerror', error => said.push(error.message));
        try {
          await tab.goto(`http://127.0.0.1:${server.address().port}/`);
          await tab
            .waitForFunction(() => globalThis.__previewReady === true, null, { timeout: 30_000 })
            .catch(error => {
              throw new Error(`${report.name} on ${backend}: ${said.join('\n') || error.message}`);
            });
          const shot = async (time, index, on = true, ground = 'scene') => {
            const value = swept && {
              // The last moment is at the max: with three of them a third of the way, two thirds and all of it.
              [options.sweep]:
                (swept.min ?? 0) + (((swept.max ?? 1) - (swept.min ?? 0)) * (index + 1)) / moments.length
            };
            const { pixels, ...size } = await tab.evaluate(
              ([at, how]) => __preview.draw(at, how),
              [time, { on, ground, uniforms: { ...uniforms, ...value } }]
            );
            return { ...size, data: Buffer.from(pixels, 'base64') };
          };
          const frames = [await shot(moments[0], 0, false)];
          let changed = 0,
            dark = 0;
          for (const [index, time] of moments.entries()) {
            const on = await shot(time, index);
            frames.push(on);
            changed = Math.max(changed, difference(on, frames[0]).apart);
            const [black, white, plainBlack, plainWhite] = [
              await shot(time, index, true, 'black'),
              await shot(time, index, true, 'white'),
              await shot(time, index, false, 'black'),
              await shot(time, index, false, 'white')
            ];
            if (!report.usesScreen)
              dark = Math.max(
                dark,
                darkEdges(black, coverage(black, white)).share -
                  darkEdges(plainBlack, coverage(plainBlack, plainWhite)).share
              );
          }
          const { state, warnings } = await tab.evaluate(() => ({
              state: { state: __preview.report.state, messages: __preview.report.messages },
              warnings: __preview.warnings
            })),
            problems = [],
            notes = [];
          if (state.state !== 'ready')
            problems.push({
              en: `The driver refused it: ${state.messages.map(one => one.text).join(' ')}`,
              zh: `显卡驱动没有接受：${state.messages.map(one => one.text).join(' ')}`
            });
          for (const text of [...said, ...warnings]) problems.push({ en: text, zh: text });
          if (changed < 0.002)
            notes.push({
              en: 'Nothing changed. Its parameters may rest at values without an effect: try --sweep <name> or --set <name>=<value>.',
              zh: '画面没有变化。参数可能停在没有效果的值上：试试 --sweep <名字> 或 --set <名字>=<值>。'
            });
          // A shader that paints a white picture chooses its own edge, so there is nothing to compare it with.
          if (dark > 0.15 && picture !== 'white')
            notes.push({
              en: `${Math.round(dark * 100)} % more of the soft edge is dark than without the shader. If that is not meant, return straight colors, not colors multiplied by alpha.`,
              zh: `柔和边缘里变暗的部分比不带着色器时多 ${Math.round(dark * 100)} %。若不是有意的，请返回未预乘的颜色，不要先乘 alpha。`
            });
          const file = path.join(options.output, `${report.name.replace(/[^\w.-]+/g, '-')}-${backend}.png`);
          fs.writeFileSync(file, await sheet(tab, frames));
          results.push({
            name: report.name,
            backend,
            picture: path.relative(process.cwd(), file).split(path.sep).join('/'),
            moments,
            changed,
            darkEdges: dark,
            problems,
            notes
          });
        } finally {
          await tab.close();
        }
      }
    }
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
  return results;
}

/** The picture without the shader and then every moment, side by side. */
async function sheet(tab, frames) {
  const text = await tab.evaluate(
    async list => {
      const size = 360,
        canvas = new OffscreenCanvas(size * list.length, size),
        paint = canvas.getContext('2d');
      paint.imageSmoothingQuality = 'high';
      for (const [index, { width, height, pixels }] of list.entries()) {
        const bytes = Uint8ClampedArray.from(atob(pixels), one => one.charCodeAt(0));
        paint.drawImage(await createImageBitmap(new ImageData(bytes, width, height)), index * size, 0, size, size);
      }
      const out = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let words = '';
      for (let at = 0; at < out.length; at += 0x8000) words += String.fromCharCode(...out.subarray(at, at + 0x8000));
      return btoa(words);
    },
    frames.map(({ width, height, data }) => ({ width, height, pixels: data.toString('base64') }))
  );
  return Buffer.from(text, 'base64');
}
