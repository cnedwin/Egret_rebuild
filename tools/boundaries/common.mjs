// SPDX-License-Identifier: Apache-2.0
// What every area of the boundary check reads with: the repository root, the file walk, and the readers and comparisons
// of sources, export surfaces and import edges.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const file = path.join(dir, item.name);
    return item.isDirectory() ? files(file) : [file];
  });
}

const assetGroupStrip = raw =>
  raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .trim();
const sceneRead = file => assetGroupStrip(readFileSync(path.join(root, file), 'utf8'));
const sceneEqual = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function sceneExports(code, label) {
  const value = [],
    type = [];
  if (/\bexport\s*(?:type\s*)?\*/.test(code) || /\bexport\s+default\b/.test(code))
    throw new Error(label + ': exact type-only export surface mismatch');
  for (const match of code.matchAll(/\bexport(\s+type)?\s*\{([^}]+)\}(?:\s*from\s*['"]([^'"]+)['"])?\s*;?/g)) {
    for (const name of match[2]
      .split(',')
      .map(name => name.trim())
      .filter(Boolean)) {
      if (!/^\w+$/.test(name)) throw new Error(label + ': exact type-only export surface mismatch');
      (match[1] ? type : value).push(name);
    }
  }
  for (const match of code.matchAll(/\bexport\s+(?:declare\s+)?(type|interface|function|const|class|enum)\s+(\w+)/g))
    (['type', 'interface'].includes(match[1]) ? type : value).push(match[2]);
  return { value, type };
}
function sceneSurface(code, label, expectedValues, expectedTypes) {
  const names = sceneExports(code, label);
  if (!sceneEqual(names.value, expectedValues)) throw new Error(label + ': exact runtime export surface mismatch');
  if (!sceneEqual(names.type, expectedTypes)) throw new Error(label + ': exact type-only export surface mismatch');
}
function sceneClauses(code, label, allowed) {
  // Direct quoted static clauses only. A computed/dynamic edge has no permission
  // on either facade, even when it would resolve into the same private subtree.
  if (/\bimport\s*\(/.test(code)) throw new Error('S3D1: scene entry imported outside approved closure: ' + label);
  for (const match of code.matchAll(/\b(import|export)(\s+type)?\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]\s*;?/g)) {
    const kind = match[2] ? 'type' : 'value',
      rule = allowed[match[4]]?.[kind];
    const names = match[3]
      .split(',')
      .map(name => name.trim().split(/\s+as\s+/)[0])
      .filter(Boolean);
    if (!rule || names.some(name => !rule.includes(name)) || new Set(names).size !== names.length)
      throw new Error('S3D1: scene entry imported outside approved closure: ' + label);
  }
  const stripped = code.replace(/\b(?:import|export)(?:\s+type)?\s*\{[^}]+\}\s*from\s*['"][^'"]+['"]\s*;?/g, '');
  if (/\bimport\b|\bfrom\s*['"]/.test(stripped))
    throw new Error('S3D1: scene entry imported outside approved closure: ' + label);
}
function sceneGraphEdges(code) {
  return [...code.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)]
    .map(match => [/^import\s*\(/.test(match[0]) ? 'dynamic' : 'static', match[1]])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
// Import specifiers of a module, read after its comments are removed. Complete quoted strings are
// consumed first, so text that only looks like an import inside a string is not one.
function layerImports(code) {
  const found = [];
  for (const match of code.matchAll(
    /"(?:\\(?:\r\n|[\s\S])|[^"\\\r\n])*"|'(?:\\(?:\r\n|[\s\S])|[^'\\\r\n])*'|\b(?:from\s*|import\s*\(\s*|import\s*)["']([^"']+)["']/g
  ))
    if (match[1]) found.push({ dynamic: /^import\s*\(/.test(match[0]), target: match[1] });
  return found;
}
// Refuses a cycle in a graph of emitted value imports, naming the whole cycle.
function assertAcyclic(graph, label) {
  const state = new Map(),
    trail = [];
  const visit = file => {
    state.set(file, 'open');
    trail.push(file);
    for (const target of graph.get(file) ?? []) {
      if (!graph.has(target)) continue;
      if (state.get(target) === 'open')
        throw new Error(
          label + ': value import cycle: ' + [...trail.slice(trail.indexOf(target)), target].join(' -> ')
        );
      if (!state.has(target)) visit(target);
    }
    trail.pop();
    state.set(file, 'done');
  };
  for (const file of [...graph.keys()].sort()) if (!state.has(file)) visit(file);
}
const repositoryPath = file => path.relative(root, file).split(path.sep).join('/');
const mouseSame = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function mouseExports(code, label) {
  if (/\bexport\s*(?:type\s*)?\*|\bexport\s+default\b/.test(code))
    throw new Error('MI1: exact optional export surface mismatch: ' + label);
  const values = [],
    types = [];
  for (const match of code.matchAll(/\bexport(\s+type)?\s*\{([^}]+)\}(?:\s*from\s*['"]([^'"]+)['"])?\s*;?/g))
    for (const name of match[2]
      .split(',')
      .map(value => value.trim())
      .filter(Boolean)) {
      if (!/^\w+$/.test(name)) throw new Error('MI1: exact optional export surface mismatch: ' + label);
      (match[1] ? types : values).push(name);
    }
  for (const match of code.matchAll(/\bexport\s+(?:declare\s+)?(type|interface|function|const|class|enum)\s+(\w+)/g))
    (['type', 'interface'].includes(match[1]) ? types : values).push(match[2]);
  return { values, types };
}
const uiRead = file =>
  readFileSync(path.join(root, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .trim();
const uiSame = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const uiGraphEdges = code =>
  [...code.matchAll(/\b(?:from\s*|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map(match => ['literal', match[1]]);

export {
  assertAcyclic,
  assetGroupStrip,
  files,
  layerImports,
  mouseExports,
  mouseSame,
  repositoryPath,
  root,
  sceneClauses,
  sceneEqual,
  sceneGraphEdges,
  sceneRead,
  sceneSurface,
  uiGraphEdges,
  uiRead,
  uiSame
};
