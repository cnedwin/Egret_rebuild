// SPDX-License-Identifier: Apache-2.0
/** Draws every shader of a rewrite and of its original for `review`, and has them judged. */
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { isFile } from '../classic-project.mjs';
import { decodePng } from '../rewrite/png.mjs';
import { keysUnder } from '../rewrite/resources.mjs';
import { cardName, drawOldShader, openNewShader, showNewShader } from './bench-page.mjs';
import { judgeMoments, judgeUse, withUse } from './judge.mjs';

/** Everything of these pages comes from here: no server is asked, on this computer or elsewhere. */
const HOME = 'http://localhost/',
  GROUND = 0x808080,
  /** The scripts of Egret 5 that draw, under the names that its builds gave them. */
  CORE = [/(?:^|\/)egret(?:\.min)?(?:[_-]\w+)?\.js$/, /(?:^|\/)egret\.web(?:\.min)?(?:[_-]\w+)?\.js$/];
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const firstLine = error =>
  String(error?.message ?? error)
    .split('\n')[0]
    .slice(0, 400);

/** The files of the shaders in a project: `design/shaders.json` says which file each one became. */
export function shaderFiles(project) {
  const file = project && path.join(project, 'design/shaders.json');
  return file && isFile(file) ? readJson(file).shaders : [];
}

/** Opens a page that is given `files(name)` for everything it asks: `{ body, type }`, or nothing. */
async function openPage(browser, size, files, density = 1) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: density });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const found = url.origin === new URL(HOME).origin ? files(decodeURIComponent(url.pathname.slice(1))) : undefined;
    return found
      ? route.fulfill({ contentType: found.type, body: found.body })
      : route.fulfill({ status: 404, contentType: 'text/plain', body: '' });
  });
  await page.goto(`${HOME}bench.html`);
  return page;
}
const asPng = address => Buffer.from(address.slice(address.indexOf(',') + 1), 'base64');
const script = file => ({ type: 'text/javascript', body: fs.readFileSync(file, 'utf8') });

/** The original's side of one shader, drawn by the Egret 5 that came with the game. */
async function drawOld(browser, { root, scripts, plan }) {
  const html = `<!doctype html><meta charset="utf-8"><body style="margin:0">${scripts.map(one => `<script src="/${encodeURI(one)}"></script>`).join('')}`;
  const page = await openPage(browser, plan.size, name =>
    name === 'bench.html'
      ? { type: 'text/html', body: html }
      : scripts.includes(name)
        ? script(path.join(root, name))
        : undefined
  );
  try {
    const told = await page.evaluate(drawOldShader, plan.old);
    return {
      renderer: await page.evaluate(cardName),
      ...(told.trouble && { trouble: told.trouble }),
      ...(told.density && { density: told.density }),
      ...(told.plain && { plain: asPng(told.plain), frames: told.frames.map(asPng) })
    };
  } finally {
    await page.close();
  }
}

/** The new game's side, drawn by the engine that its pages hold and by the file of its project. */
async function drawNew(browser, { engine, project, plan }) {
  const names = Object.fromEntries(
      ['@egret/2d', '@egret/engine', '@egret/wing/runtime'].map(name => [name, '/engine.mjs'])
    ),
    map = JSON.stringify({ imports: { ...names, '@egret/engine/': '/engine/' } }),
    html = `<!doctype html><meta charset="utf-8"><script type="importmap">${map}</script><body style="margin:0">`;
  const files = name => {
    if (name === 'bench.html') return { type: 'text/html', body: html };
    if (name === 'engine.mjs') return script(engine);
    if (name.startsWith('engine/')) return { type: 'text/javascript', body: "export * from '/engine.mjs';" };
    const file = name.startsWith('project/src/') && path.join(project, name.slice('project/'.length));
    if (!file || !isFile(file)) return undefined;
    const text = fs.readFileSync(file, 'utf8');
    return { type: 'text/javascript', body: file.endsWith('.ts') ? stripTypeScriptTypes(text) : text };
  };
  const page = await openPage(browser, plan.size, files, plan.density);
  const errors = [];
  page.on('pageerror', error => errors.push(firstLine(error)));
  page.on(
    'console',
    one =>
      one.type() === 'error' && !/Failed to load resource/.test(one.text()) && errors.push(one.text().slice(0, 400))
  );
  let backend;
  try {
    if (plan.next.backend === 'webgl2')
      await page.evaluate(() =>
        Object.defineProperty(Navigator.prototype, 'gpu', { configurable: true, get: () => undefined })
      );
    const renderer = await page.evaluate(cardName),
      opened = await page.evaluate(openNewShader, { ...plan.next, density: plan.density });
    backend = opened.backend;
    if (opened.trouble) return { renderer, backend, trouble: opened.trouble };
    const shoot = async uniforms => {
      await page.evaluate(showNewShader, uniforms);
      return page.screenshot({ clip: { x: 0, y: 0, ...plan.size } });
    };
    const plain = await shoot(null),
      frames = [];
    for (const uniforms of plan.next.moments) frames.push(await shoot(uniforms));
    return { renderer, backend, plain, frames, ...(errors.length && { errors: [...new Set(errors)].slice(0, 8) }) };
  } catch (error) {
    return { backend, renderer: await page.evaluate(cardName).catch(() => ''), trouble: errors[0] ?? firstLine(error) };
  } finally {
    await page.close().catch(() => {});
  }
}

/** Decodes what was drawn and has it judged. Pictures that are none count as not drawn. */
export function judgeDrawn({ old, next, moments, still }) {
  const read = side => {
    if (!side?.frames) return side;
    return { ...side, plain: decodePng(side.plain), frames: side.frames.map(one => decodePng(one)) };
  };
  return judgeMoments({ old: read(old), next: read(next), moments, still });
}

/**
 * Compares all shaders that the study saw. `seen` holds what the new game wore while it was played, one list of looks
 * for each, and `wasWorn` the sources that the original drew with in the same steps. `draw` may stand in for the browser: `(side, plan) => { plain, frames, renderer, backend }`.
 */
export async function compareShaders({
  study,
  project,
  root,
  engine,
  out,
  seen = [],
  wasWorn = [],
  backend,
  browser,
  tell,
  draw
}) {
  const file = path.join(study, 'shaders.json');
  if (!isFile(file)) return [];
  const { shaders } = readJson(file),
    own = new Map(shaderFiles(project).map(one => [one.name, one])),
    scripts = draw
      ? []
      : keysUnder(root)
          .filter(key => CORE.some(one => one.test(key)))
          .sort((a, b) => CORE.findIndex(one => one.test(a)) - CORE.findIndex(one => one.test(b)));
  const results = [];
  for (const shader of shaders) {
    const { name, run, picture, still, vertex, fragment } = shader,
      made = own.get(name),
      ways = ['direct', 'offscreen'].filter(way => run?.ways?.[way] > 0),
      base = { name, at: shader.places.map(one => `${one.file}:${one.line}`), ...(made?.file && { file: made.file }) };
    const without = (code, en, zh) =>
      results.push({ ...base, status: 'not compared', renderer: {}, reasons: [{ code, en, zh }] });
    if (!ways.length || !picture) {
      without(
        'SHADER_NOT_SEEN',
        'The study never saw this shader draw, so nothing tells what it looked like. Write steps that come to it and study the original again.',
        '`study` 没有看到这个着色器画出来，不知道它的样子。写步骤走到那里，再运行一次 `study`。'
      );
      continue;
    }
    const png = fs.readFileSync(path.join(study, picture)),
      { width: wide, height: high } = decodePng(png),
      image = `data:image/png;base64,${png.toString('base64')}`,
      { moments } = run,
      names = Object.keys(run.begins),
      use = judgeUse({
        worn: seen.filter(one => names.every(key => one.names.includes(key))).map(one => one.looks),
        ...{ still, wasWorn: wasWorn.includes(fragment) }
      });
    const exists = made?.file && isFile(path.join(project, made.file));
    for (const way of ways) {
      // Study keeps the largest padding of all uses of a source. Any padding forces an offscreen draw.
      const padding = way === 'direct' ? 0 : Math.ceil(run.padding || 0),
        size = { width: wide + 2 * padding, height: high + 2 * padding },
        shared = { ...size, padding, way, ground: GROUND, picture: image },
        stem = ways.length === 1 ? name : `${name}.${way}`;
      const plan = {
        ...{ name, size },
        old: {
          ...{ ...shared, vertex, fragment },
          moments: moments.map(one => one.uniforms)
        },
        next: {
          ...(way === 'direct' && ways.length === 2 && run.padding > 0 && { clearPadding: true }),
          ...{ ...shared, backend, engine: '/engine.mjs', module: `/project/${made?.file}`, create: made?.create },
          moments: moments.map(one => one.uniforms)
        }
      };
      tell?.(`Comparing the shader ${name} (${way})`);
      let old, next;
      try {
        old = draw
          ? await draw('old', plan)
          : scripts.length > 1
            ? await drawOld(browser, { root, scripts, plan })
            : { trouble: 'the pages of the original hold no scripts of Egret 5 by themselves' };
      } catch (error) {
        old = { trouble: firstLine(error) };
      }
      // The original says at what density it draws a group without a blur of its own.
      plan.density = old.density ?? 1;
      if (!exists)
        next = {
          trouble: made?.file ? `there is no ${made.file} in the project` : 'design/shaders.json names no file for it'
        };
      else if (draw) next = await draw('new', plan);
      else if (!engine)
        next = { trouble: 'the pages of the new game hold no egret2d.mjs or Wing vendor/egret/egret2d.js' };
      else next = await drawNew(browser, { engine, project, plan });
      const judged = judgeDrawn({ old, next, moments, still }),
        pictures = {};
      for (const [side, { plain, frames = [] }] of Object.entries({ old, new: next }))
        if (plain) {
          fs.mkdirSync(path.join(out, 'shaders'), { recursive: true });
          pictures[side] = [plain, ...frames].map((bytes, i) => {
            const to = `shaders/${stem}-${side}-${i ? i : 'plain'}.png`;
            fs.writeFileSync(path.join(out, to), bytes);
            return to;
          });
        }
      // The independent page can choose another backend even when the game used the requested one.
      if (backend && exists && (engine || draw) && next.backend !== backend) {
        judged.status = 'different';
        judged.reasons.push({
          code: 'SHADER_BACKEND_MISMATCH',
          en: `The shader page was asked for ${backend} and reported ${next.backend || 'no backend'}. Run it again on a device that supports ${backend}.`,
          zh: `要求着色器对照页使用 ${backend}，但${next.backend ? '实际使用了 ' + next.backend : '没有报告渲染后端'}。请在支持 ${backend} 的设备上重新对照。`
        });
      }
      results.push({
        ...{ ...base, way, ...withUse(judged, use), pictures },
        ...(plan.density > 1 && { density: plan.density }),
        ...(backend && { requestedBackend: backend }),
        ...(next.backend && { backend: next.backend }),
        ...(next.errors && { errors: next.errors })
      });
    }
  }
  return results;
}

/** Puts the looks of `wornShaders` together, one list for every filter. */
export function gatherLooks(looks) {
  const all = new Map();
  for (const { id, names, uniforms } of looks.flat()) {
    if (!all.has(id)) all.set(id, { names, looks: [] });
    all.get(id).looks.push(uniforms);
  }
  return [...all.values()];
}

/** The engine that the pages of a game hold. */
export const engineOf = web => {
  if (!web) return undefined;
  // Wing exports an ES module. The website builder renames it to .js unless that name was already taken.
  // Keep the previous lookup for other layouts. A loose .js file may be an unrelated classic script.
  const files = keysUnder(web);
  const key =
    ['vendor/egret/egret2d.mjs', 'vendor/egret/egret2d.js'].find(one => files.includes(one)) ??
    files.find(one => /(?:^|\/)egret2d\.mjs$/.test(one));
  return key && path.join(web, key);
};
