// SPDX-License-Identifier: Apache-2.0
// The stage, editor and exports need the same answer, even for a project with no recorded mode.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'acorn';
import { transformSync } from 'esbuild';
import { importedSpecifiers, publicModule, resolveModule } from './project-modules.mjs';
import { playableEntry } from './project/source-files.mjs';

export function projectLoader(ownerPath) {
  const extension = path.extname(ownerPath).toLowerCase();
  return extension === '.ts' || extension === '.tsx' ? extension.slice(1) : 'js';
}

function namesWingPlay3d(code) {
  if (!code.includes('wingPlay3d') && !code.includes('\\u')) return false;
  try {
    const program = parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
    const names = new Set(['wingPlay3d']);
    for (const node of program.body) {
      if (node.type !== 'ImportDeclaration') continue;
      for (const spec of node.specifiers) {
        if (spec.imported?.name === 'wingPlay3d') names.add(spec.local.name);
      }
    }
    const uses3d = node => {
      if (Array.isArray(node)) return node.some(uses3d);
      if (!node?.type || node.type === 'ImportDeclaration') return false;
      // Wing's older module upgrade emitted this binding for every game, even if only wingPlay ran.
      // A later use of either name still counts, including a call inside another function.
      if (node.type === 'VariableDeclarator' && node.id.name === 'wingPlay3d' && node.init?.name === 'rawWingPlay3d')
        return false;
      if (node.type === 'Identifier') return names.has(node.name);
      return Object.values(node).some(uses3d);
    };
    return uses3d(program);
  } catch {
    // The actual export build reports syntax errors.
    return false;
  }
}

// Every module request in an older game needs this answer. Reuse the work of parsing identical source,
// but resolve paths afresh in the current project or revision.
const inspected = new Map();
function modeImports(source, ownerPath) {
  const loader = projectLoader(ownerPath);
  const key = createHash('sha256').update(loader).update(source).digest('hex');
  if (inspected.has(key)) return inspected.get(key);
  let code = source;
  if (loader !== 'js') {
    try {
      code = transformSync(source, { loader, sourcefile: ownerPath }).code;
    } catch {
      // The actual stage or export reports syntax errors.
      return { three: false, imports: [] };
    }
  }
  const result = { three: namesWingPlay3d(code), imports: importedSpecifiers(code) };
  if (inspected.size >= 256) inspected.delete(inspected.keys().next().value);
  inspected.set(key, result);
  return result;
}

/** Older modular projects may omit the mode and start Wing's 3D runtime from an imported module. */
export function playableProjectIs3d(projectDir, mode, files, snapshot = false) {
  if (mode === '2d' || mode === '3d') return mode === '3d';
  // A draft edits the live project, including any authored game.mjs bridge. Only revisions start at main.
  const pending = [snapshot ? 'src/main.ts' : playableEntry(projectDir)];
  const visited = new Set();
  while (pending.length) {
    const ownerPath = pending.pop();
    if (visited.has(ownerPath)) continue;
    visited.add(ownerPath);
    let code;
    if (files && Object.hasOwn(files, ownerPath)) {
      code = files[ownerPath];
      if (typeof code !== 'string') continue;
    } else {
      if (snapshot) continue;
      const file = publicModule(projectDir, ownerPath);
      if (!file) continue;
      code = fs.readFileSync(file, 'utf8');
    }
    const { three, imports } = modeImports(code, ownerPath);
    if (three) return true;
    for (const specifier of imports) {
      const relative = resolveModule(projectDir, ownerPath, specifier, files, snapshot);
      if (relative) pending.push(relative.file);
    }
  }
  return false;
}
