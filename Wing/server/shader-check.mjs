// SPDX-License-Identifier: Apache-2.0
/**
 * Custom 2D shaders of a game: `src/shaders/<name>.ts`, each with one `export const <name> = createShader2D({ ... })`.
 * They are checked and translated by the compiler of the engine the game runs on, so what Wing says is what a player
 * would. The game itself is never run for it (`shader-source.mjs`).
 *
 * HTTP, all JSON:
 *
 *   GET  /api/projects/<id>/shaders                      -> { shaders: ShaderItem[], params: Params, engine: { supported } }
 *   POST /api/projects/<id>/shaders/check  { path, source } -> ShaderItem & { targets, stage, shape }
 *        `source` is a draft that is not saved; without it the saved file is checked. A file with several shaders gives them all in `items`, the first on top.
 *        The stage asks the same of its own server: POST /games-live/<id>/shader-check.
 *   PUT  /api/projects/<id>/shaders/params { path, values } -> { projectId, autoForked, params: Params }
 *        Saves `src/shaders/params.json`. `null` for a name returns it to the default; `values: null` returns them all.
 *        A template is copied first, as for every edit: `projectId` is then the copy.
 *   GET  /api/shader-effects                             -> { effects: Effect[] }
 *
 *   ShaderItem = { path, key, name, export, kind: 'material'|'filter'|'both', params: Param[], textures: [{ name, kind }],
 *                  usesTime, usesScreen, usesVertex, problems: Problem[],
 *                  batching: { rowVectors, perDraw: string, note: { en, zh } } }
 *   Param   = { name, type: 'float'|'vec2'|'vec3'|'vec4'|'color', value, declared, min, max, step, label: { en, zh }, color?: true }
 *             `value` is what the game uses now (params.json, then the file), `declared` what the file says.
 *   Problem = { path, line, column, endColumn?, severity: 'error'|'warning', code, message: { en, zh } }
 *             Lines and columns count from 1 in the author's .ts file.
 *   targets = { webgl2, webgpu, metal }, each { ok, text, problems }; android, harmony, mini-games read the webgl2 text.
 *   stage   = { fragment, vertex, uniforms, textures, lines } or null: what the stage swaps in; `lines[part][i]` is
 *             [line, column, path?] in the file of line i + 1 of that function; `path` when it stands in another file.
 *   shape   = a digest of what a running game cannot change: parameters with their types, textures, alpha, reach, grid.
 *   Effect  = { id, export, use, name: { en, zh }, about: { en, zh }, goodFor, avoid, advice, cost, suggested, thumbnail, source, path }
 *             `source` can be saved as it is to `path` (`src/shaders/<id>.ts`).
 *   Params  = { version: 1, shaders: { [key]: { [name]: number | number[] } } }; `key` is ShaderItem.key.
 *
 * Messages between the workbench and the stage (`public/stage.html`, `public/runtime/wing-shaders.mjs`). To the stage
 * with `target: 'egret-wing-stage'` (so an object goes by `object`), from it with `source: 'egret-wing-stage'` and `stage` as every other message:
 *
 *   -> { type: 'shader-source', path, source, requestId? }     swaps the functions while the game runs on
 *   -> { type: 'shader-params', path, object?, values }        `path` is ShaderItem.key; `object` the id of a stage object
 *   -> { type: 'shader-apply',  path, object | at, values?, textures?, place?, requestId? }   `path: null` takes the
 *        material off again; `at: { x, y }` is a point of the stage page, for a drop; `textures` gives picture slots by
 *        the names of the shader; `place`, given back to a stage that started anew, refuses another object that has the
 *        id now; `requestId` comes back with every answer
 *   -> { type: 'shader-picture', requestId, url, port }        a picture from a slot of the current project only
 *        The private port replies with { requestId, width, height, pixels } (RGBA at most 512 px on each side)
 *        or just { requestId } if the stage could not read the picture.
 *   -> { type: 'shader-stats' }
 *   <- { type: 'shader-state', path, state: 'compiling'|'ready'|'failed', problems: Problem[], compileMs, requestId?,
 *        kept?: boolean, reload?: boolean }                    `kept`: the picture before it stays. `reload`: names or
 *        types of parameters, textures or `reach` changed, which only a fresh start of the stage takes over.
 *   <- { type: 'shader-applying', requestId?, path, object, label?, place }   at once, before the shader is compiled
 *   <- { type: 'shader-applied', requestId?, path, object, label?, place, ok, problems, pictures, lasts }  then
 *        `layout-updated` with the layout to save. What one object is given is put on in the order it was asked for.
 *        `label` names the object found at `at`; `place` says `at` which id the layout keeps it and what it `looks` like
 *        if it has no name; `pictures: true` says that chosen pictures were taken;
 *        `lasts: false` that the object has no name and is known by the order it is made in; `seen: false` that it is
 *        hidden now, so that nothing on the stage looks different yet.
 *   <- { type: 'shader-stats', draws, batches, programs, compiling, refused, screenCopies, gpuMs?, compileMs }
 *
 * A mistake in a shader is only ever told by `shader-state`, never by `runtime-error`: the latter asks an agent to
 * repair the game and spends the user's credit.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { projectEngineDir } from './engine-versions.mjs';
import { publicModule } from './project-modules.mjs';
import { writeFileDurable } from './durable-file.mjs';
import { makesShadersItself } from './shader-compiler-part.mjs';
import {
  declaresShaders,
  openShaderModule,
  projectReader,
  readShaders,
  rewriteShaders,
  shaderFileName,
  shaderKey
} from './shader-source.mjs';

export const SHADER_DIR = 'src/shaders';
export const SHADER_PARAMS_FILE = 'src/shaders/params.json';
export const EFFECTS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'shader-effects');
/** Files larger than this are no shader an author wrote. */
const SOURCE_BYTES = 256 * 1024;
/** One draw reads its rows of parameters from a window of this many vectors; one of them is the header. */
const WINDOW_VECTORS = 1023;

const engines = new Map();
/**
 * The shader compiler of an engine, in an instance of its own: the language of its messages is set for each check and
 * must not change that of anything else. `null` for an engine from before custom shaders.
 */
export async function shaderEngine(vendorDir) {
  const file = path.join(vendorDir, 'egret2d', 'egret2d.mjs');
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  const key = `${file}?${stat.size}-${Math.floor(stat.mtimeMs)}`;
  if (!engines.has(key))
    engines.set(
      key,
      import(`${pathToFileURL(file).href}?wing-shaders=${stat.size}-${Math.floor(stat.mtimeMs)}`).then(module =>
        typeof module.compileShader2D === 'function' && typeof module.setErrorLanguage === 'function' ? module : null
      )
    );
  return engines.get(key);
}

// The language of the engine's messages is one setting: checks take turns.
let turn = Promise.resolve();
const inTurn = run => (turn = turn.then(run, run));

/** The rules of a declaration in Chinese; the engine words them in English only. */
const RULES = [
  [/^must be a GLSL name/, '必须是 1 到 48 个字母、数字或下划线组成的名字，以字母开头'],
  [/^is already a name of the shader language/, '是着色器语言已有的名字，请换一个'],
  [/^is not needed: the shader reads time/, '不用声明，着色器里直接写 time'],
  [/^must be the text of a shader function/, '必须是着色器函数的源码文字'],
  [/^must be 1 to 64 visible characters/, '必须是 1 到 64 个可见字符'],
  [/^is missing/, '没有写'],
  [/^must be float, vec2, vec3, vec4 or color/, '必须是 float、vec2、vec3、vec4 或 color'],
  [/^must be above min/, '必须大于 min'],
  [/^take more than/, '参数太多，超过 16 个四元数'],
  [/^are more than/, '太多，最多 4 张'],
  [/^belongs to a shader with a vertex function/, '只有写了 customVertex 才能用'],
  [/^must say how far customVertex moves/, '要写明 customVertex 最多把角移动多远'],
  [/^must be 0 to 4096/, '必须在 0 到 4096 之间'],
  [/^must be \[columns, rows\]/, '必须是 [列, 行]，各 1 到 64'],
  [/^is not one of (.*)/, '不认识，可用的有：$1'],
  [/^must be a plain object/, '必须是普通对象'],
  [/^must hold plain values only/, '只能放普通的值'],
  [/^must be (\w+) or (\w+)$/, '必须是 $1 或 $2']
];
const ruleZh = rule => {
  for (const [from, to] of RULES) if (from.test(rule)) return rule.replace(from, to).trim();
  return rule;
};
const sentence = (text, fix) => (fix ? `${text} ${fix}` : text);
const problem = (place, severity, code, en, zh, length = 0) => ({
  path: place.path,
  line: place.line,
  column: place.column,
  ...(length > 0 ? { endColumn: place.column + length } : {}),
  severity,
  code,
  message: { en, zh }
});

/** What the engine says of one declaration: `{ messages: { en, zh }, compiled }` or `{ refused }`. */
const readings = new Map();
async function translate(engine, options) {
  const key = JSON.stringify([options]);
  const known = readings.get(engine) ?? readings.set(engine, new Map()).get(engine);
  if (known.has(key)) return known.get(key);
  const result = inTurn(async () => {
    const messages = {};
    let failed = false;
    try {
      for (const language of ['en', 'zh']) {
        engine.setErrorLanguage(language);
        const report = await engine.createShader2D(options).ready;
        messages[language] = report.messages;
        failed ||= report.state === 'failed';
      }
      return { messages, compiled: failed ? null : await engine.compileShader2D(options) };
    } catch (error) {
      return {
        refused: {
          field: String(error.cause?.field ?? ''),
          rule: String(error.cause?.message ?? error).replace(/^[^:\s]*:\s+/, '')
        }
      };
    }
  });
  if (known.size >= 256) known.delete(known.keys().next().value);
  known.set(key, result);
  return result;
}

const CJK = /[\u3400-\u9fff]/;
/** `Amount / 强度` as its two languages. */
function labelOf(label, name) {
  const parts = String(label ?? name)
    .split(/\s+\/\s+/)
    .map(one => one.trim());
  const zh = parts.find(one => CJK.test(one)),
    en = parts.find(one => !CJK.test(one));
  return { en: en ?? zh ?? name, zh: zh ?? en ?? name };
}
function paramOf(name, one, tuned) {
  const list = Array.isArray(one.value) ? one.value : [one.value];
  const min = one.min ?? Math.min(0, ...list),
    max = one.max ?? Math.max(1, ...list.map(value => value * 2));
  return {
    name,
    type: one.type,
    value: acceptsValue(one, tuned) ? tuned : one.value,
    declared: one.value,
    ...(one.type === 'color' ? { color: true } : { min, max, step: one.step ?? (max - min) / 100 }),
    label: labelOf(one.label, name)
  };
}
/** What `replaceSource` keeps: a shader whose declarations changed is loaded anew with the stage. */
function shapeOf({ uniforms = {}, textures = {}, alpha = 'straight', reach = null, grid = null, vertex }) {
  const types = Object.entries(uniforms).map(([name, one]) => [name, one?.type]);
  return hashOf(JSON.stringify([types, Object.entries(textures), alpha, reach, grid, vertex !== undefined])).slice(
    0,
    16
  );
}
const SIZES = { float: 0, color: 0, vec2: 2, vec3: 3, vec4: 4 };
export function acceptsValue(declared, value) {
  const size = SIZES[declared?.type];
  if (size === undefined) return false;
  const isNumber = one => typeof one === 'number' && Number.isFinite(one);
  if (size > 0) return Array.isArray(value) && value.length === size && value.every(isNumber);
  if (declared.type === 'color') return Number.isInteger(value) && value >= 0 && value <= 0xffffff;
  return isNumber(value);
}

/** The tuned values of a game's shaders. A file that does not read is taken as empty. */
export function readShaderParams(dir, files = null) {
  let text;
  if (files && Object.hasOwn(files, SHADER_PARAMS_FILE)) text = files[SHADER_PARAMS_FILE];
  else
    try {
      text = fs.readFileSync(path.join(dir, SHADER_PARAMS_FILE), 'utf8');
    } catch {}
  try {
    const { shaders } = JSON.parse(text);
    if (shaders !== null && typeof shaders === 'object' && !Array.isArray(shaders)) return { version: 1, shaders };
  } catch {}
  return { version: 1, shaders: {} };
}
/** `params.json` or `layout.json` after files were renamed (`moves`, from old to new), or null if it names none of them. */
export function renameShaderFiles(name, text, moves) {
  const moved = key => {
    if (typeof key !== 'string') return key;
    const [file, ...rest] = key.split('#');
    return moves.has(file) ? [moves.get(file), ...rest].join('#') : key;
  };
  let changed = false;
  try {
    const data = JSON.parse(text);
    if (name === SHADER_PARAMS_FILE) {
      const entries = Object.entries(data.shaders ?? {}).map(([key, values]) => [moved(key), values]);
      changed = entries.some(([key]) => !Object.hasOwn(data.shaders, key));
      data.shaders = Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
    } else
      for (const one of Object.values(data.overrides ?? {})) {
        const key = moved(one?.shader);
        if (key === one?.shader) continue;
        one.shader = key;
        changed = true;
      }
    return changed ? JSON.stringify(data, null, 2) + '\n' : null;
  } catch {
    return null;
  }
}
/** The tuned values that still fit the declaration of a shader. */
export function tunedValues(params, key, options) {
  const values = params.shaders[key];
  return Object.fromEntries(
    Object.entries(values !== null && typeof values === 'object' ? values : {}).filter(
      ([name, value]) => Object.hasOwn(options.uniforms ?? {}, name) && acceptsValue(options.uniforms[name], value)
    )
  );
}

function batchingOf(rowVectors, extra) {
  const rows = Math.floor(WINDOW_VECTORS / Math.max(1, rowVectors + extra));
  return {
    rowVectors,
    perDraw: String(rows),
    note: {
      en: `Objects with the same shader, blend and pictures are drawn together, up to ${rows} with different values in one draw.`,
      zh: `着色器、混合方式和贴图相同的对象会合在一起画，一次绘制最多容纳 ${rows} 组不同的参数。`
    }
  };
}

/** Checks one shader file of a game: its shaders in order, and with `full` the texts for each platform. */
export async function checkShaderSource({
  dir,
  file,
  source,
  files = null,
  vendorDir = projectEngineDir(dir),
  full = false
}) {
  const engine = await shaderEngine(vendorDir);
  const at = (line, column) => ({ path: file, line, column });
  let module, shaders;
  try {
    module = openShaderModule(file, source, {
      read: projectReader(dir, { ...files, [file]: source }, name => sourceOf(dir, name))
    });
    shaders = readShaders(module);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    const [, line = 1, column = 0] = /\((\d+):(\d+)\)/.exec(error.message) ?? [];
    const said = error.message.replace(/^Error transforming [^:]*: /, '').replace(/\s*\(\d+:\d+\)/, '');
    return [
      emptyItem(file, [
        problem(at(Number(line), Number(column) + 1), 'error', 'SYNTAX', said, `这个文件的语法有错：${said}`)
      ])
    ];
  }
  if (shaders.length === 0)
    return [
      emptyItem(file, [
        problem(
          at(1, 1),
          'warning',
          'SHADER_MISSING',
          'No shader is declared here. Write `export const name = createShader2D({ ... })`.',
          '这个文件里没有着色器。写成 `export const 名字 = createShader2D({ ... })`。'
        )
      ])
    ];
  const params = readShaderParams(dir, files);
  const items = [];
  for (const entry of shaders) items.push(await itemOf({ engine, module, shaders, entry, params, full }));
  return items;
}
function emptyItem(file, problems) {
  return {
    path: file,
    key: file,
    name: shaderFileName(file),
    export: null,
    kind: 'both',
    params: [],
    textures: [],
    usesTime: false,
    usesScreen: false,
    usesVertex: false,
    problems,
    batching: batchingOf(0, 0)
  };
}

async function itemOf({ engine, module, shaders, entry, params, full }) {
  const file = module.file,
    key = shaderKey(file, entry, shaders),
    { options } = entry;
  const item = { ...emptyItem(file, []), key, export: entry.exported };
  if (entry.exported === null)
    item.problems.push(
      problem(
        entry.at(''),
        'warning',
        'SHADER_NOT_EXPORTED',
        'Export this shader as a constant of the module, so that the workbench can use it.',
        '把这个着色器写成模块的 `export const`，工作台才能把它用到对象上。'
      )
    );
  if (!options) {
    item.problems.push(
      problem(
        entry.dynamic,
        'warning',
        'SHADER_DYNAMIC',
        'This is only known when the game runs, so it can be neither checked nor translated ahead. Write it as a constant.',
        '这里要等游戏运行才知道内容，没法提前检查和转换。请写成常量。'
      )
    );
    return item;
  }
  item.name = String(options.name ?? item.name);
  const tuned = tunedValues(params, key, options);
  item.params = Object.entries(options.uniforms ?? {})
    .filter(([, one]) => one !== null && typeof one === 'object' && one.type in SIZES)
    .map(([name, one]) => paramOf(name, one, tuned[name]));
  item.textures = Object.entries(options.textures ?? {}).map(([name, one]) => ({ name, kind: one?.kind ?? 'color' }));
  item.usesVertex = typeof options.vertex === 'string';
  item.kind = item.usesVertex ? 'material' : (libraryUse(options.name) ?? 'both');
  if (!engine) {
    item.problems.push(
      problem(
        entry.at(''),
        'error',
        'SHADER_ENGINE',
        'The engine this game runs on has no custom 2D shaders. Choose Egret Engine 7.5.0 or newer for it.',
        '这个游戏用的引擎版本还没有 2D 自定义着色器，请换成 7.5.0 或更新的版本。'
      )
    );
    return item;
  }
  const result = await translate(engine, options);
  if (result.refused) {
    const { field, rule } = result.refused;
    item.problems.push(
      problem(entry.at(field), 'error', 'SHADER_DECLARATION', `${field} ${rule}`, `${field} ${ruleZh(rule)}`)
    );
  } else {
    const { en, zh } = result.messages;
    en.forEach((one, i) => {
      const place = one.line > 0 ? entry.place(one.part, one.line, one.column) : entry.at(one.part);
      item.problems.push(
        problem(
          place,
          one.severity,
          one.code,
          sentence(one.text, one.fix),
          [zh[i]?.text ?? one.text, zh[i]?.fix ?? one.fix].join(''),
          one.length
        )
      );
    });
  }
  const { compiled } = result;
  if (compiled) {
    item.usesTime = compiled.inputs.includes('$time');
    item.usesScreen = compiled.inputs.includes('$screen');
    const isLocal = item.usesVertex || compiled.inputs.includes('$localPosition');
    item.batching = batchingOf(compiled.rowVectors, isLocal ? 2 : 0);
  }
  if (full) {
    item.shape = shapeOf(options);
    const target = name => {
      const texts = compiled?.texts[name];
      return {
        ok: Boolean(texts),
        text: texts ? [texts.fragment.text, texts.vertex?.text].filter(Boolean).join('\n') : '',
        problems: item.problems.filter(one => one.severity === 'error')
      };
    };
    item.targets = { webgl2: target('glsl'), webgpu: target('wgsl'), metal: target('msl') };
    const lines = part =>
      typeof options[part] === 'string'
        ? options[part].split('\n').map((_, i) => {
            const place = entry.place(part, i + 1, 1);
            return [place.line, place.column, ...(place.path === file ? [] : [place.path])];
          })
        : [];
    item.stage = compiled
      ? {
          name: options.name,
          fragment: options.fragment,
          vertex: options.vertex,
          uniforms: options.uniforms ?? {},
          textures: options.textures ?? {},
          ...(options.reach === undefined ? {} : { reach: options.reach }),
          ...(options.grid === undefined ? {} : { grid: options.grid }),
          ...(options.alpha === undefined ? {} : { alpha: options.alpha }),
          lines: { fragment: lines('fragment'), vertex: lines('vertex') }
        }
      : null;
  }
  return item;
}

/** The files of a game that declare shaders, `src/shaders/` first; `files` are drafts that are not saved. */
export function shaderFiles(dir, files = null) {
  const names = new Set(Object.keys(files ?? {}).filter(name => name.startsWith('src/')));
  const root = path.join(dir, 'src');
  if (fs.existsSync(root))
    for (const one of fs.readdirSync(root, { recursive: true, withFileTypes: true }))
      if (one.isFile()) names.add(path.relative(dir, path.join(one.parentPath, one.name)).split(path.sep).join('/'));
  const found = [];
  for (const file of names) {
    if (!/\.(?:ts|mts|mjs|js)$/.test(file) || /\.d\.ts$/.test(file)) continue;
    let source;
    if (files && Object.hasOwn(files, file)) source = files[file];
    else {
      const real = publicModule(dir, file);
      if (!real || fs.statSync(real).size > SOURCE_BYTES) continue;
      source = fs.readFileSync(real, 'utf8');
    }
    if (typeof source === 'string' && declaresShaders(source)) found.push({ file, source });
  }
  const rank = file => (file.startsWith(SHADER_DIR + '/') ? 0 : 1);
  return found.sort((a, b) => rank(a.file) - rank(b.file) || a.file.localeCompare(b.file));
}

/** Every shader of a game, checked. */
export async function checkProjectShaders(dir, { files = null, full = false } = {}) {
  const vendorDir = projectEngineDir(dir);
  const items = [];
  for (const { file, source } of shaderFiles(dir, files))
    items.push(...(await checkShaderSource({ dir, file, source, files, vendorDir, full })));
  return items;
}

/** GET /api/projects/<id>/shaders */
export async function listShaders(dir) {
  const engine = await shaderEngine(projectEngineDir(dir));
  return {
    shaders: await checkProjectShaders(dir),
    params: readShaderParams(dir),
    engine: { supported: engine !== null }
  };
}
/** POST /api/projects/<id>/shaders/check */
export async function checkShaderDraft(dir, { path: file, source } = {}, { files = null } = {}) {
  if (typeof file !== 'string' || !/^src\/(?:[^/\\]+\/)*[^/\\]+\.(?:ts|mjs|js)$/.test(file) || file.includes('..'))
    throw shaderRequestError('SHADER_PATH_INVALID', '着色器文件要写在 src/shaders/ 下面，以 .ts 结尾。');
  if (source === undefined) {
    source = files && Object.hasOwn(files, file) ? files[file] : sourceOf(dir, file);
    if (typeof source !== 'string') throw shaderRequestError('SHADER_NOT_FOUND', '没有找到这个着色器文件。', 404);
  }
  if (typeof source !== 'string' || Buffer.byteLength(source) > SOURCE_BYTES)
    throw shaderRequestError('SHADER_SOURCE_INVALID', '请提供着色器源码，不超过 256 KB。');
  const items = await checkShaderSource({ dir, file, source, files, full: true });
  const none = { ok: false, text: '', problems: [] };
  return {
    targets: { webgl2: none, webgpu: none, metal: none },
    stage: null,
    ...items[0],
    ...(items.length > 1 ? { items } : {})
  };
}
export class ShaderRequestError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = this.statusCode = status;
  }
}
export const shaderRequestError = (code, message, status = 400) => new ShaderRequestError(code, message, status);

/** PUT /api/projects/<id>/shaders/params */
export async function saveShaderParams(dir, { path: key, values } = {}) {
  if (typeof key !== 'string' || (values !== null && (typeof values !== 'object' || Array.isArray(values))))
    throw shaderRequestError('SHADER_PARAMS_INVALID', '请给出着色器和参数值。');
  const item = (await checkProjectShaders(dir)).find(one => one.key === key);
  if (!item) throw shaderRequestError('SHADER_NOT_FOUND', '没有找到这个着色器，请先保存源码。', 404);
  const params = readShaderParams(dir);
  const next = values === null ? {} : { ...params.shaders[key] };
  for (const [name, value] of Object.entries(values ?? {})) {
    const declared = item.params.find(one => one.name === name);
    if (!declared) throw shaderRequestError('SHADER_PARAM_UNKNOWN', `这个着色器没有参数 ${name}。`);
    if (value === null) delete next[name];
    else if (acceptsValue(declared, value)) next[name] = value;
    else throw shaderRequestError('SHADER_PARAM_INVALID', `参数 ${name} 的值不对，类型是 ${declared.type}。`);
  }
  const shaders = { ...params.shaders, [key]: next };
  if (Object.keys(next).length === 0) delete shaders[key];
  const sorted = Object.fromEntries(Object.entries(shaders).sort(([a], [b]) => (a < b ? -1 : 1)));
  const file = path.join(dir, SHADER_PARAMS_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileDurable(file, JSON.stringify({ version: 1, shaders: sorted }, null, 2) + '\n', { keepPrevious: false });
  return { params: { version: 1, shaders: sorted } };
}

let library;
/** GET /api/shader-effects: the effects Wing carries, from `examples/shader-effects/` of the engine's repository. */
export function shaderEffects(root = EFFECTS_DIR) {
  if (root === EFFECTS_DIR && library) return library;
  const { effects } = JSON.parse(fs.readFileSync(path.join(root, 'effects.json'), 'utf8'));
  const made = {
    effects: effects.map(({ file, thumbnail, ...about }) => ({
      ...about,
      thumbnail: `/shader-effects/${thumbnail}`,
      path: `${SHADER_DIR}/${about.id}.ts`,
      source: fs.readFileSync(path.join(root, file), 'utf8')
    }))
  };
  if (root === EFFECTS_DIR) library = made;
  return made;
}
/** An effect of the library is known by the name of its shader: whether it is a material or a filter is then known too. */
function libraryUse(name) {
  try {
    return shaderEffects().effects.find(one => one.id === name)?.use ?? null;
  } catch {
    return null;
  }
}

/** Shader mistakes as the problems of the check a game passes before it is called done (`engine-check.mjs`). */
export async function shaderProblems(dir) {
  const problems = [];
  for (const item of await checkProjectShaders(dir))
    for (const one of item.problems) {
      if (one.severity !== 'error') continue;
      let source = '';
      try {
        source = fs.readFileSync(path.join(dir, one.path), 'utf8').split(/\r?\n/)[one.line - 1] ?? '';
      } catch {}
      problems.push({
        file: one.path,
        line: one.line,
        column: one.column,
        code: one.code,
        message: one.message.en,
        source: source.trim(),
        shader: item.name
      });
    }
  return problems;
}

const sourceOf = (dir, name) => {
  const real = publicModule(dir, name);
  return real && fs.readFileSync(real, 'utf8');
};
const hashOf = text => createHash('sha256').update(text).digest('hex');
const TARGETS = { page: ['glsl', 'wgsl'], glsl: ['glsl'], wgsl: ['wgsl'], msl: ['msl'], all: ['glsl', 'wgsl', 'msl'] };
/**
 * Translates the shaders of a module for a build. `target` is what the player reads: `page` for WebGL2 and WebGPU,
 * `glsl` for mini-games, Android and HarmonyOS, `msl` for iOS, `wgsl` for computers. The result is JavaScript with the texts in
 * `compiled` and the tuned values as defaults, or null for a module without shaders; `notes` receives each shader.
 * A shader with a mistake stays as written: the game draws without it, as on the stage.
 */
export async function buildShaderModule({
  dir,
  file,
  source,
  target = 'page',
  vendorDir = projectEngineDir(dir),
  notes
}) {
  if (makesShadersItself(source)) notes?.push({ file, isTranslated: false });
  if (!declaresShaders(source)) return null;
  const none = () => {
    notes?.push({ file, isTranslated: false });
    return null;
  };
  const engine = await shaderEngine(vendorDir);
  if (!engine) return none();
  let module;
  try {
    module = openShaderModule(file, source, {
      read: projectReader(dir, null, name => sourceOf(dir, name))
    });
  } catch (error) {
    if (error instanceof SyntaxError) return none();
    throw error;
  }
  const shaders = readShaders(module);
  if (shaders.length === 0) return none();
  const params = readShaderParams(dir),
    texts = new Map();
  for (const entry of shaders) {
    const { compiled, refused } = entry.options ? await translate(engine, entry.options) : {};
    // The engine throws on such a declaration as the module loads: the game would not start.
    if (refused) {
      const { line, column } = entry.at(refused.field);
      throw shaderRequestError(
        'SHADER_DECLARATION',
        `着色器的声明有错，游戏会打不开，请先修好再导出。${file}:${line}:${column} ${refused.field} ${ruleZh(refused.rule)}`
      );
    }
    notes?.push({
      file,
      name: entry.options?.name ?? entry.variable ?? shaderFileName(file),
      isTranslated: Boolean(compiled),
      isStatic: Boolean(entry.options),
      options: entry.options,
      compiled
    });
    if (!compiled) continue;
    // The engine tells by the glsl text of a vertex function that there is one, whatever language it draws with.
    const kept = new Set([...TARGETS[target], ...(compiled.texts.glsl.vertex ? ['glsl'] : [])]);
    texts.set(entry, {
      ...compiled,
      texts: Object.fromEntries(Object.entries(compiled.texts).filter(([name]) => kept.has(name)))
    });
  }
  return rewriteShaders(module, {
    shaders,
    values: entry => tunedValues(params, shaderKey(file, entry, shaders), entry.options),
    compiled: entry => texts.get(entry)
  });
}
/** A module for the stage: JavaScript that tells `public/runtime/wing-shaders.mjs` of its shaders, with tuned values. */
export function stageShaderModule({ dir, file, code, files = null }) {
  let module;
  try {
    module = openShaderModule(file, code, { read: projectReader(dir, files, name => sourceOf(dir, name)) });
  } catch {
    return code;
  }
  const params = readShaderParams(dir, files);
  const shaders = readShaders(module);
  return rewriteShaders(module, {
    shaders,
    values: entry => tunedValues(params, shaderKey(file, entry, shaders), entry.options),
    track: entry => (entry.options ? shapeOf(entry.options) : null)
  });
}

/** The shaders `layout.json` puts on objects of a game: `{ key, file, exported, textures, kind }`, each once. */
export async function wornShaders(dir) {
  let overrides;
  try {
    ({ overrides } = JSON.parse(fs.readFileSync(path.join(dir, 'layout.json'), 'utf8')));
  } catch {
    return [];
  }
  const keys = new Set(
    Object.values(overrides ?? {})
      .map(one => one?.shader)
      .filter(key => typeof key === 'string')
  );
  if (keys.size === 0) return [];
  return (await checkProjectShaders(dir))
    .filter(one => keys.has(one.key) && one.export !== null)
    .map(one => ({ key: one.key, file: one.path, exported: one.export, textures: one.textures, kind: one.kind }));
}

/** What the iOS player registers for these shaders (`runtime-sdk/project/portable-shaders.mjs`), so Xcode builds them. */
export function metalShaders(notes) {
  const seen = new Map();
  for (const { options, compiled } of notes) {
    const texts = options && compiled?.texts.msl;
    if (!texts) continue;
    const textures = Object.values(options.textures ?? {}).map(one => ({
      kind: one.kind ?? 'color',
      wrap: one.wrap ?? 'clamp',
      filter: one.filter ?? 'linear'
    }));
    for (const drawing of texts.vertex ? ['direct'] : ['direct', 'offscreen']) {
      const shader = {
        name: options.name,
        drawing,
        alpha: options.alpha ?? 'straight',
        appliesTint: false,
        usesLocal: Boolean(texts.vertex) || compiled.inputs.includes('$localPosition'),
        textures,
        fragment: texts.fragment.text,
        ...(texts.vertex ? { vertex: texts.vertex.text } : {})
      };
      seen.set(hashOf(JSON.stringify({ ...shader, name: '' })), shader);
    }
  }
  return [...seen.values()];
}
