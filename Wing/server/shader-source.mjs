// SPDX-License-Identifier: Apache-2.0
/**
 * Reads the shaders a game declares without running the game: every `createShader2D({ ... })` of a module, its options as
 * values, and for each character of a shader function the place in the author's file it was written at. What is found by
 * the syntax alone is understood: text, numbers, colours, lists, objects, constants of the module and of the modules
 * it imports, text put together with `+`, `${}` or `[...].join()`. Anything else is reported as written by code.
 *
 * The same reading rewrites a module: `rewriteShaders` puts tuned values and translated texts into the declarations, and
 * tells the workbench's stage about each shader and material.
 */
import path from 'node:path';
import { parse } from 'acorn';
import { transform } from 'sucrase';
import { resolveModule } from './project-modules.mjs';

/** Modules that make or use custom shaders name one of these. */
const MENTIONS = /createShader(?:2D|Material2D|Filter2D)\b/;
export const mentionsShaders = source => MENTIONS.test(source);
/** Whether a module may declare a shader. */
export const declaresShaders = source => /\bcreateShader2D\b/.test(source);

class NotStatic extends Error {
  constructor(node, module) {
    super('written by code');
    this.node = node;
    this.module = module;
  }
}

/** Text with the place each of its characters was written at: the module and the offset in its JavaScript. */
class Written {
  constructor(text, places) {
    this.text = text;
    this.places = places;
  }
}

/** The characters of a piece of a string or a template, with their escapes read, and where each began. */
function readPiece(code, from, to, module, isTemplate) {
  let text = '';
  const places = [];
  const put = (value, at) => {
    for (let i = 0; i < value.length; i++) places.push({ module, at });
    text += value;
  };
  for (let i = from; i < to; ) {
    const at = i,
      c = code[i++];
    if (isTemplate && c === '\r') {
      if (code[i] === '\n') i++;
      put('\n', at);
    } else if (c !== '\\') put(c, at);
    else {
      const e = code[i++];
      if (e === 'n') put('\n', at);
      else if (e === 't') put('\t', at);
      else if (e === 'r') put('\r', at);
      else if (e === 'b') put('\b', at);
      else if (e === 'f') put('\f', at);
      else if (e === 'v') put('\v', at);
      else if (e === '0') put('\0', at);
      else if (e === '\n') continue;
      else if (e === '\r') i += code[i] === '\n' ? 1 : 0;
      else if (e === 'x') {
        put(String.fromCharCode(parseInt(code.slice(i, i + 2), 16)), at);
        i += 2;
      } else if (e === 'u') {
        const wide = code[i] === '{',
          end = wide ? code.indexOf('}', i) : i + 4;
        put(String.fromCodePoint(parseInt(code.slice(wide ? i + 1 : i, end), 16)), at);
        i = wide ? end + 1 : end;
      } else put(e, at);
    }
  }
  return new Written(text, places);
}
const joined = parts =>
  new Written(
    parts.map(one => one.text).join(''),
    parts.flatMap(one => one.places)
  );
const plain = value =>
  value instanceof Written
    ? value.text
    : Array.isArray(value)
      ? value.map(plain)
      : value !== null && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]))
        : value;
const asWritten = (value, node, module) =>
  value instanceof Written
    ? value
    : new Written(
        String(value),
        Array.from(String(value), () => ({ module, at: node.start }))
      );

/** One module, as far as its syntax tells: its JavaScript, its constants and what it imports. */
class ShaderModule {
  constructor(file, source, load) {
    this.file = file;
    this.source = source;
    this.load = load;
    this.values = new Map();
    this.reading = new Set();
    try {
      // Most shader files hold no types: their positions are those of the file.
      this.program = parse(source, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
      this.code = source;
    } catch {
      this.code = transform(source, { transforms: ['typescript'], disableESTransforms: true }).code;
      this.program = parse(this.code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
    }
    this.constants = new Map();
    this.imports = new Map();
    this.engineNames = new Map();
    for (const node of this.program.body) {
      const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
      if (declaration?.type === 'VariableDeclaration' && declaration.kind === 'const')
        for (const one of declaration.declarations)
          if (one.id.type === 'Identifier' && one.init) this.constants.set(one.id.name, one.init);
      if (node.type === 'ImportDeclaration')
        for (const one of node.specifiers)
          if (one.type === 'ImportSpecifier') {
            const imported = one.imported.name ?? one.imported.value;
            this.imports.set(one.local.name, { from: node.source.value, name: imported });
            if (/^@egret\//.test(node.source.value)) this.engineNames.set(one.local.name, imported);
          }
    }
  }

  /** Line and column, from 1, in the author's file. Without types the file is the JavaScript; with them, lines stay. */
  place(at) {
    const start = this.code.lastIndexOf('\n', at - 1) + 1;
    let line = 1;
    for (let i = this.code.indexOf('\n'); i !== -1 && i < at; i = this.code.indexOf('\n', i + 1)) line++;
    let column = at - start;
    if (this.code !== this.source) {
      this.lines ??= this.source.split(/\r\n|\n/);
      const end = this.code.indexOf('\n', at),
        here = this.code.slice(at, Math.min(end === -1 ? this.code.length : end, at + 24)),
        author = this.lines[line - 1] ?? '';
      if (!author.startsWith(this.code.slice(start, at) + here)) {
        const found = here ? author.indexOf(here, column) : -1;
        column = found === -1 ? Math.max(0, author.indexOf(here)) : found;
      }
    }
    return { line, column: column + 1 };
  }

  /** The value of an expression, or NotStatic at the part that only running the game would tell. */
  value(node) {
    switch (node.type) {
      case 'Literal':
        if (typeof node.value === 'string') return readPiece(this.code, node.start + 1, node.end - 1, this, false);
        if (node.regex || node.bigint !== undefined) break;
        return node.value;
      case 'TemplateLiteral': {
        const parts = [];
        node.quasis.forEach((quasi, i) => {
          parts.push(readPiece(this.code, quasi.start, quasi.end, this, true));
          if (i < node.expressions.length) {
            const inner = this.value(node.expressions[i]);
            if (inner !== null && typeof inner === 'object' && !(inner instanceof Written))
              throw new NotStatic(node.expressions[i], this);
            parts.push(asWritten(inner, node.expressions[i], this));
          }
        });
        return joined(parts);
      }
      case 'TaggedTemplateExpression':
        // Editors colour /* glsl */ and glsl`...`; the tag is a name only.
        break;
      case 'ArrayExpression':
        return node.elements.map(one => {
          if (one === null || one.type === 'SpreadElement') throw new NotStatic(one ?? node, this);
          return this.value(one);
        });
      case 'ObjectExpression': {
        const value = {};
        for (const one of node.properties) {
          if (one.type === 'SpreadElement') Object.assign(value, this.value(one.argument));
          else if (one.computed || one.kind !== 'init' || one.method) throw new NotStatic(one, this);
          else value[one.key.name ?? one.key.value] = this.value(one.value);
        }
        return value;
      }
      case 'UnaryExpression': {
        const value = plain(this.value(node.argument));
        if (node.operator === '-') return -value;
        if (node.operator === '+') return +value;
        if (node.operator === '!') return !value;
        break;
      }
      case 'BinaryExpression': {
        const a = this.value(node.left),
          b = this.value(node.right);
        if (node.operator === '+' && (a instanceof Written || b instanceof Written))
          return joined([asWritten(a, node.left, this), asWritten(b, node.right, this)]);
        if (typeof a !== 'number' || typeof b !== 'number') break;
        if (node.operator === '+') return a + b;
        if (node.operator === '-') return a - b;
        if (node.operator === '*') return a * b;
        if (node.operator === '/') return a / b;
        if (node.operator === '**') return a ** b;
        break;
      }
      case 'Identifier':
        if (node.name === 'undefined') return undefined;
        return this.named(node.name, node);
      case 'MemberExpression': {
        const math = node.object.type === 'Identifier' && node.object.name === 'Math' && !node.computed;
        if (math && typeof Math[node.property.name] === 'number') return Math[node.property.name];
        const owner = this.value(node.object),
          key = node.computed ? plain(this.value(node.property)) : node.property.name;
        if (owner !== null && typeof owner === 'object' && !(owner instanceof Written) && Object.hasOwn(owner, key))
          return owner[key];
        break;
      }
      case 'CallExpression': {
        const call = node.callee;
        if (call.type !== 'MemberExpression' || call.computed) break;
        if (call.object.type === 'Identifier' && call.object.name === 'Object' && call.property.name === 'freeze')
          return this.value(node.arguments[0]);
        if (call.property.name === 'join' && node.arguments.length === 1) {
          const list = this.value(call.object),
            between = this.value(node.arguments[0]);
          if (!Array.isArray(list)) break;
          return joined(
            list.flatMap((one, i) => [
              ...(i ? [asWritten(between, node.arguments[0], this)] : []),
              asWritten(one, call.object, this)
            ])
          );
        }
        if (call.property.name === 'trim' && node.arguments.length === 0) {
          const { text, places } = asWritten(this.value(call.object), call.object, this);
          const start = text.length - text.trimStart().length,
            end = start + text.trim().length;
          return new Written(text.slice(start, end), places.slice(start, end));
        }
        break;
      }
    }
    throw new NotStatic(node, this);
  }

  named(name, node) {
    if (this.values.has(name)) return this.values.get(name);
    if (this.reading.has(name)) throw new NotStatic(node, this);
    this.reading.add(name);
    try {
      let value;
      if (this.constants.has(name)) value = this.value(this.constants.get(name));
      else {
        const imported = this.imports.get(name),
          module = imported && this.load?.(this.file, imported.from);
        if (!module) throw new NotStatic(node, this);
        value = module.named(imported.name, node);
      }
      this.values.set(name, value);
      return value;
    } finally {
      this.reading.delete(name);
    }
  }
}

function each(node, visit, parents = []) {
  if (!node || typeof node.type !== 'string') return;
  visit(node, parents);
  parents.push(node);
  for (const [key, child] of Object.entries(node)) {
    if (key === 'type') continue;
    if (Array.isArray(child)) for (const one of child) each(one, visit, parents);
    else if (child && typeof child === 'object') each(child, visit, parents);
  }
  parents.pop();
}
/** The engine's name a call goes to: `createShader2D(...)`, under the name it was imported by, or `Egret.createShader2D(...)`. */
function calledName(module, node) {
  if (node.type !== 'CallExpression') return null;
  const { callee } = node;
  if (callee.type === 'Identifier') return module.engineNames.get(callee.name) ?? callee.name;
  if (callee.type === 'MemberExpression' && !callee.computed) return callee.property.name;
  return null;
}
/** The part of an object expression a field such as `uniforms.glow.max` names, as deep as it is written. */
function nodeOf(options, field) {
  let node = options;
  for (const key of String(field)
    .split(/[.[\]]+/)
    .filter(Boolean)) {
    const next =
      node.type === 'ObjectExpression'
        ? node.properties.find(one => one.type === 'Property' && String(one.key.name ?? one.key.value) === key)?.value
        : node.type === 'ArrayExpression'
          ? node.elements[Number(key)]
          : undefined;
    if (!next) break;
    node = next;
  }
  return node;
}

/** Reads a module and, when asked for, those it imports: from `files` (a draft) and then from `dir`. */
export function openShaderModule(file, source, { read } = {}) {
  const modules = new Map();
  const load = (importer, specifier) => {
    const found = read?.(importer, specifier);
    if (!found) return null;
    if (!modules.has(found.file)) {
      let module = null;
      try {
        module = new ShaderModule(found.file, found.source, load);
      } catch {}
      modules.set(found.file, module);
    }
    return modules.get(found.file);
  };
  const module = new ShaderModule(file, source, load);
  modules.set(file, module);
  return module;
}
/** How a module of a project finds the ones it imports; `files` holds sources that are not saved yet. */
export function projectReader(dir, files, readFile) {
  return (importer, specifier) => {
    const match = resolveModule(dir, importer, specifier, files ?? null);
    if (!match) return null;
    const source = files && Object.hasOwn(files, match.file) ? files[match.file] : readFile(match.file);
    return typeof source === 'string' ? { file: match.file, source } : null;
  };
}

/**
 * The shaders a module declares, in order: `{ name, exported, options, place(part, line, column), at(field), dynamic }`.
 * `options` are the values of the declaration, `place` finds a line and column of a shader function in the author's
 * files, `at` that of a declared field. `dynamic` is the part that only running the game would tell; it then has no options.
 */
export function readShaders(module) {
  const found = [];
  each(module.program, (node, parents) => {
    if (calledName(module, node) !== 'createShader2D' || node.arguments.length === 0) return;
    const holder = parents.findLast(one => one.type === 'VariableDeclarator'),
      topLevel = parents.length <= 4 && parents.some(one => one.type === 'ExportNamedDeclaration');
    const entry = {
      call: node,
      exported: topLevel && holder?.id.type === 'Identifier' ? holder.id.name : null,
      variable: holder?.id.type === 'Identifier' ? holder.id.name : null,
      at: field => ({ path: module.file, ...module.place(nodeOf(node.arguments[0], field).start) })
    };
    try {
      const written = module.value(node.arguments[0]);
      if (written === null || typeof written !== 'object' || written instanceof Written)
        throw new NotStatic(node.arguments[0], module);
      entry.options = plain(written);
      delete entry.options.compiled;
      entry.place = (part, line, column) => {
        const { text, places } = written[part] instanceof Written ? written[part] : { text: '', places: [] };
        let index = 0;
        for (let i = 1; i < line && index !== -1; i++) index = text.indexOf('\n', index) + 1 || -1;
        const spot = index === -1 ? undefined : places[Math.min(index + Math.max(0, column - 1), places.length - 1)];
        return spot ? { path: spot.module.file, ...spot.module.place(spot.at) } : entry.at(part);
      };
    } catch (error) {
      if (!(error instanceof NotStatic)) throw error;
      // The part named may be in a module this one imports.
      entry.dynamic = { path: error.module.file, ...error.module.place(error.node.start) };
    }
    found.push(entry);
  });
  return found;
}

/**
 * The module as JavaScript with its shader declarations changed: `values(entry)` gives values that replace declared
 * defaults, `compiled(entry)` the texts a build translated ahead, and with `track(entry)`, the shape of a shader, each shader,
 * material and filter is told to the stage (`public/runtime/wing-shaders.mjs`). Nothing moves to another line.
 */
export function rewriteShaders(module, { shaders = readShaders(module), values, compiled, track } = {}) {
  const edits = [];
  for (const entry of shaders) {
    const options = entry.call.arguments[0];
    for (const [name, value] of Object.entries(entry.options ? (values?.(entry) ?? {}) : {})) {
      const declared = nodeOf(options, `uniforms.${name}`);
      const own =
        declared.type === 'ObjectExpression' &&
        declared.properties.find(one => (one.key?.name ?? one.key?.value) === 'value')?.value;
      if (own && Object.hasOwn(entry.options.uniforms ?? {}, name))
        edits.push([
          own.start,
          own.end,
          JSON.stringify(value) + '\n'.repeat(module.code.slice(own.start, own.end).split('\n').length - 1)
        ]);
    }
    const texts = entry.options && compiled?.(entry);
    if (texts && options.type === 'ObjectExpression')
      edits.push([options.start + 1, options.start + 1, ` compiled: ${JSON.stringify(texts)},`]);
  }
  if (track)
    each(module.program, node => {
      const name = calledName(module, node);
      if (!['createShader2D', 'createShaderMaterial2D', 'createShaderFilter2D'].includes(name)) return;
      const entry = shaders.find(one => one.call === node);
      const [given] = node.arguments;
      const lines = (from, to) => '\n'.repeat(module.code.slice(from, to).split('\n').length - 1);
      if (entry?.options && node.arguments.length === 1) {
        // The stage makes these itself: a declaration the engine refuses must not stop the game.
        const about = [module.file, entry.exported ?? entry.variable ?? null, track(entry)];
        edits.push([
          node.start,
          node.start,
          `(globalThis.__WING_SHADERS__?.declare ?? ((make, options) => make(options)))(`
        ]);
        edits.push([node.callee.end, given.start, ',' + lines(node.callee.end, given.start)]);
        edits.push([
          given.end,
          node.end,
          `, ${about.map(one => JSON.stringify(one)).join(', ')}${lines(given.end, node.end)})`
        ]);
        return;
      }
      const about = [
        module.file,
        ...(name === 'createShader2D'
          ? [entry?.exported ?? entry?.variable ?? null, entry ? track(entry) : null]
          : [name])
      ];
      edits.push([node.start, node.start, `(globalThis.__WING_SHADERS__?.made ?? (made => made))(`]);
      edits.push([node.end, node.end, `, ${about.map(one => JSON.stringify(one)).join(', ')})`]);
    });
  return edits
    .map((edit, i) => [...edit, i])
    .sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[3] - a[3])
    .reduce((code, [from, to, text]) => code.slice(0, from) + text + code.slice(to), module.code);
}

/** The name a shader has in `params.json`: its file, and its own name too when the file holds several. */
export const shaderKey = (file, entry, shaders) =>
  shaders.length < 2 || shaders[0] === entry
    ? file
    : `${file}#${entry.exported ?? entry.variable ?? shaders.indexOf(entry)}`;
export const shaderFileName = file => path.posix.basename(file).replace(/\.\w+$/, '');
