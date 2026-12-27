// SPDX-License-Identifier: Apache-2.0
// One module boundary for the editor, stage, historical snapshots and export.
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'acorn';

export function validSegment(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('.') &&
    !/[. ]$/.test(value) &&
    !/[<>:"/\\|?*\x00-\x1f]/.test(value) &&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)
  );
}

// Resolve every game read under the selected physical directory, including boot metadata.
export function projectFile(dir, relative) {
  const root = fs.realpathSync.native(dir);
  const candidate = path.join(root, relative);
  if (!fs.existsSync(candidate) || fs.realpathSync.native(candidate) !== candidate || !fs.statSync(candidate).isFile())
    return null;
  return candidate;
}

export const moduleExtension = /\.(?:[cm]?js|tsx?)$/i;

export function publicModule(dir, file) {
  if (!moduleExtension.test(file) || /\.d\.ts$/i.test(file)) return null;
  const parts = file.split('/');
  if (!parts.every(validSegment) || parts.some(p => /^(?:private|node_modules|backups|assets)$/i.test(p))) return null;
  let parent = dir;
  for (const part of parts.slice(0, -1)) {
    parent = path.join(parent, part);
    if (fs.existsSync(path.join(parent, 'wing.project.json'))) return null;
  }
  return projectFile(dir, file);
}

/**
 * The module names a JavaScript module imports: static imports and re-exports, `import()` and `require()` of a
 * literal name. A module that does not parse imports nothing, so nothing beyond it becomes reachable.
 */
export function importedSpecifiers(code) {
  return inspectSpecifiers(code);
}

function moduleProgram(code) {
  try {
    return parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
  } catch {
    return null;
  }
}

// Only a direct static import links the bridge unconditionally. A literal in
// import() or require() may live in a dead branch or a function never called.
export function staticImports(code) {
  return (moduleProgram(code)?.body ?? [])
    .filter(node => node.type === 'ImportDeclaration' && !node.attributes?.length)
    .map(node => node.source.value);
}

export function inspectSpecifiers(code, note) {
  const program = moduleProgram(code);
  if (!program) return [];
  const names = [];
  const literal = node =>
    node?.type === 'Literal' && typeof node.value === 'string'
      ? node.value
      : node?.type === 'TemplateLiteral' && node.expressions.length === 0
        ? node.quasis[0].value.cooked
        : undefined;
  const visit = node => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node.type !== 'string') return;
    let name;
    if (
      node.type === 'ImportDeclaration' ||
      node.type === 'ExportAllDeclaration' ||
      node.type === 'ExportNamedDeclaration'
    )
      name = literal(node.source);
    else if (node.type === 'ImportExpression') name = literal(node.source);
    else if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require')
      name = literal(node.arguments[0]);
    if (name !== undefined) {
      names.push(name);
      if (node.source) note?.(node.source, name);
    }
    for (const key of Object.keys(node)) if (key !== 'type' && typeof node[key] === 'object') visit(node[key]);
  };
  visit(program);
  return names;
}

/** Resolve only relative project modules. A snapshot is closed over its own sources.
 * A draft overlays the project. A null draft member hides the old name after a move. */
export function resolveModule(dir, importer, specifier, files = null, snapshot = false) {
  if (!/^\.\.?\//.test(specifier)) return null;
  const encoded = specifier.split(/[?#]/, 1)[0];
  let relative;
  try {
    relative = decodeURIComponent(encoded);
  } catch {
    return null;
  }
  if (relative.includes('\\')) return null;
  const base = path.posix.join(path.posix.dirname(importer), relative).replace(/\/$/, '');
  const suffixes = relative.endsWith('/')
    ? ['/index.ts', '/index.mjs', '/index.js']
    : ['', '.ts', '.mjs', '.js', '/index.ts', '/index.mjs', '/index.js'];
  for (const suffix of suffixes) {
    const file = base + suffix;
    const virtual = files && Object.hasOwn(files, file);
    if (virtual ? typeof files[file] !== 'string' : snapshot || !publicModule(dir, file)) continue;
    return { file, suffix: specifier.slice(encoded.length) };
  }
  return null;
}
