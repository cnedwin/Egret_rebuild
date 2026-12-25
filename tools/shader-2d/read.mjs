// SPDX-License-Identifier: Apache-2.0
// Reads the shaders of a .mjs or .ts file without running a game: `createShader2D` of the file notes what it is given,
// and the real `compileShader2D` of the engine then translates it for the three targets. Every finding is told at the
// line and column of the author's file.
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The package folder of the engine for a file: the one its project installed, else the one of this repository. */
export function engineFolder(from) {
  for (let folder = path.resolve(from); ; folder = path.dirname(folder)) {
    const installed = path.join(folder, 'node_modules/@egret/engine');
    if (fs.existsSync(path.join(installed, 'package.json'))) return fs.realpathSync(installed);
    if (folder === path.dirname(folder)) break;
  }
  const own = path.resolve(here, '../../packages/engine');
  if (fs.existsSync(path.join(own, 'dist/web/shader2d.js'))) return own;
  throw new Error('No @egret/engine was found. Install the packages of the game first, or give --engine <folder>.');
}

const settings = { engine: undefined },
  noted = [];
/** What a shader file sees as `@egret/engine/shader2d`: nothing is drawn, only noted. */
const STUB = `
const { note } = globalThis[Symbol.for('egret.shader-2d.check')];
export const createShader2D = options => note(options);
export const createShaderMaterial2D = () => ({ uniforms: {}, setTexture() {}, dispose() {} });
export const createShaderFilter2D = createShaderMaterial2D;
export const compileShader2D = async () => undefined;
export const prepareShaders2D = async () => [];
export class CustomFilter { constructor(vertex, fragment, uniforms) { this.uniforms = uniforms; } }
`;
globalThis[Symbol.for('egret.shader-2d.check')] = {
  note(options) {
    const shader = { options };
    noted.push(shader);
    return shader;
  }
};
const manifest = () => JSON.parse(fs.readFileSync(path.join(settings.engine, 'package.json'), 'utf8'));
function entry(name) {
  const target = manifest().exports[name];
  if (!target)
    throw new Error(`This @egret/engine (${manifest().version}) has no "${name}"; custom shaders came in 7.5.0.`);
  return pathToFileURL(path.join(settings.engine, target.import ?? target)).href;
}
let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '@egret/engine/shader2d')
        return { url: 'egret-shader2d:check', format: 'module', shortCircuit: true };
      if (/^@egret\/engine(\/|$)/.test(specifier))
        return { url: entry('.' + specifier.slice('@egret/engine'.length)), shortCircuit: true };
      try {
        return next(specifier, context);
      } catch (error) {
        // TypeScript files name their neighbours without an ending, or with the .js that a build makes of them.
        if (/^\.\.?\//.test(specifier) && context.parentURL?.startsWith('file:'))
          for (const ending of ['.ts', '.mjs', '.js']) {
            const file = new URL(specifier.replace(/\.js$/, '') + ending, context.parentURL);
            if (fs.existsSync(file)) return { url: file.href, shortCircuit: true };
          }
        throw error;
      }
    },
    load(url, context, next) {
      return url === 'egret-shader2d:check'
        ? { format: 'module', source: STUB, shortCircuit: true }
        : next(url, context);
    }
  });
}

const placeOf = (text, at) => {
  const before = text.slice(0, at).split('\n');
  return { line: before.length, column: before.at(-1).length + 1 };
};

/** Where in the file each of a shader's functions starts; undefined when it is put together while the file runs. */
function locate(text, shaders) {
  const from = { fragment: 0, vertex: 0 };
  for (const shader of shaders) {
    shader.starts = {};
    for (const part of ['fragment', 'vertex']) {
      const source = shader.options?.[part];
      if (typeof source !== 'string' || source === '') continue;
      const at = text.indexOf(source, from[part]);
      if (at < 0) continue;
      from[part] = at + source.length;
      shader.starts[part] = at;
    }
  }
}

const quoted = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The place of a declaration in the file, such as `uniforms.glow.type`: its last part after the ones before it. */
function placeOfField(text, shader, index, field) {
  let at = -1;
  for (let count = 0; count <= index; count++) at = text.indexOf('createShader2D(', at + 1);
  if (at < 0) at = 0;
  for (const part of String(field ?? '').split(/[.[\]]+/)) {
    if (!part) continue;
    const found = new RegExp(`(?<![\\w$])['"]?${quoted(part)}['"]?\\s*:`).exec(text.slice(at));
    if (!found) break;
    at += found.index;
  }
  return placeOf(text, at);
}

/** What an editor needs of a parameter to show a control for it. These are advice: the shader works without them. */
function hints(options) {
  const found = [];
  for (const [name, input] of Object.entries(options.uniforms ?? {})) {
    if (input.type !== 'color' && [input.min, input.max, input.step].some(value => value === undefined))
      found.push({
        field: `uniforms.${name}`,
        en: `"${name}" has no min, max and step, so an editor can show no slider for it.`,
        zh: `“${name}”没有写 min、max、step，编辑器无法给它滑块。`
      });
    if (input.label === undefined)
      found.push({
        field: `uniforms.${name}`,
        en: `"${name}" has no label. Write one in both languages: label: 'Strength / 强度'.`,
        zh: `“${name}”没有 label。请写中英两种：label: 'Strength / 强度'。`
      });
  }
  return found;
}

let engine;
async function loadEngine(folder) {
  if (engine) return engine;
  settings.engine = folder;
  const [{ compileShader2D, createShader2D }, { setErrorLanguage }] = await Promise.all([
    import(entry('./shader2d')),
    import(entry('.'))
  ]);
  return (engine = { compileShader2D, createShader2D, setErrorLanguage });
}

const TARGETS = { webgl2: 'glsl', webgpu: 'wgsl', metal: 'msl' },
  WINDOW = 1023;

async function check(file, text, shader, index, name) {
  const { compileShader2D, createShader2D, setErrorLanguage } = engine,
    { compiled: _ignored, ...options } = shader.options ?? {},
    problems = [],
    say = (place, more) => problems.push({ path: file, ...place, ...more });
  const report = {
    file,
    export: name,
    name: String(options.name ?? name),
    ok: false,
    parts: ['fragment', 'vertex'].filter(part => typeof options[part] === 'string'),
    problems
  };
  // The engine words its messages in one language at a time, when the source is read.
  const read = async language => {
    setErrorLanguage(language);
    return (await createShader2D(options).ready).messages;
  };
  let english, chinese;
  try {
    english = await read('en');
    chinese = await read('zh');
  } catch (error) {
    const field = error.cause?.field,
      rule = String(error.cause?.message ?? error.message).replace(/^.*?Error: /, '');
    say(placeOfField(text, shader, index, field), {
      severity: 'error',
      code: error.code ?? 'SHADER2D_INPUT_INVALID',
      message: { en: rule, zh: `这项声明不合格。${rule}` }
    });
    return report;
  } finally {
    setErrorLanguage('en');
  }
  for (const [order, one] of english.entries()) {
    const start = shader.starts[one.part],
      other = chinese[order];
    let place;
    if (start === undefined)
      place = { ...placeOfField(text, shader, index, one.part), within: `${one.part}:${one.line}:${one.column}` };
    else {
      const base = placeOf(text, start),
        line = Math.max(one.line, 1),
        column = Math.max(one.column, 1);
      place = { line: base.line + line - 1, column: line === 1 ? base.column + column - 1 : column };
    }
    if (one.length > 0) place.endColumn = place.column + one.length;
    say(place, {
      severity: one.severity,
      code: one.code,
      message: { en: [one.text, one.fix].filter(Boolean).join(' '), zh: other.text + other.fix }
    });
  }
  if (problems.some(problem => problem.severity === 'error')) return report;
  const result = await compileShader2D(options),
    inputs = new Set(result.inputs);
  report.ok = true;
  report.rowVectors = result.rowVectors;
  // A window of parameters holds 1,023 vectors, and a shader with places or corners has two more in each row.
  const local = report.parts.includes('vertex') || [...inputs].some(input => /local/i.test(input)),
    row = result.rowVectors + (local ? 2 : 0);
  report.objectsInADraw = row === 0 ? null : Math.floor(WINDOW / row);
  report.usesTime = [...inputs].some(input => /time/i.test(input) && input.startsWith('$'));
  report.usesScreen = [...inputs].some(input => /screen/i.test(input) && input.startsWith('$'));
  report.textures = Object.keys(options.textures ?? {});
  report.targets = Object.fromEntries(
    Object.entries(TARGETS).map(([target, key]) => {
      const parts = result.texts[key],
        characters = Object.values(parts ?? {}).reduce((sum, part) => sum + part.text.length, 0);
      return [target, { ok: parts !== undefined, characters }];
    })
  );
  for (const { field, en, zh } of hints(options))
    say(placeOfField(text, shader, index, field), {
      severity: 'advice',
      code: 'PARAMETER_HINTS',
      message: { en, zh }
    });
  return report;
}

/** Reads the shaders of a file. The result has one report for each, and `options` for whoever draws them. */
export async function readShaderFile(file, { engine: folder } = {}) {
  const full = path.resolve(file),
    near = path.relative(process.cwd(), full),
    shown = (near.startsWith('..') ? full : near).split(path.sep).join('/');
  if (!/\.(mjs|js|ts|mts)$/.test(full)) throw new Error(`${shown}: a shader file ends in .mjs, .js or .ts`);
  const text = fs.readFileSync(full, 'utf8');
  await loadEngine(folder ? path.resolve(folder) : engineFolder(path.dirname(full)));
  hook();
  noted.length = 0;
  let module;
  try {
    module = await import(pathToFileURL(full).href + '?check=' + Date.now());
  } catch (error) {
    const place = /:(\d+)(?::(\d+))?\)?$/m.exec(
      String(error.stack)
        .split('\n')
        .find(line => line.includes(path.basename(full))) ?? ''
    );
    return [
      {
        file: shown,
        export: null,
        name: path.basename(full),
        ok: false,
        parts: [],
        problems: [
          {
            path: shown,
            line: place ? Number(place[1]) : 1,
            column: place?.[2] ? Number(place[2]) : 1,
            severity: 'error',
            code: 'FILE_NOT_READ',
            message: { en: `The file cannot be run: ${error.message}`, zh: `这个文件无法运行：${error.message}` }
          }
        ]
      }
    ];
  }
  const shaders = noted.splice(0);
  locate(text, shaders);
  const reports = [];
  for (const [index, shader] of shaders.entries()) {
    const name = Object.entries(module).find(([, value]) => value === shader)?.[0] ?? null;
    const report = await check(shown, text, shader, index, name);
    Object.defineProperty(report, 'options', { value: shader.options });
    reports.push(report);
  }
  if (reports.length === 0)
    reports.push({
      file: shown,
      export: null,
      name: path.basename(full),
      ok: false,
      parts: [],
      problems: [
        {
          path: shown,
          line: 1,
          column: 1,
          severity: 'error',
          code: 'NO_SHADER',
          message: {
            en: 'The file makes no shader. Write: export const glow = createShader2D({ ... });',
            zh: '这个文件没有创建着色器。请写：export const glow = createShader2D({ ... });'
          }
        }
      ]
    });
  return reports;
}
