// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';
import { assertAcyclic, files, layerImports, repositoryPath, root, sceneGraphEdges, sceneRead } from './common.mjs';
import { currentSceneLiteralClosure } from './closures.mjs';
// Runtime imports, and engine imports outside the GPU Host and rendering closures, are held by layer
// rules rather than a row per file. The per-file rows above stay as history and as file lists for
// other checks, but only the retained closures are compared. The package scan above still limits bare
// specifiers to declared dependencies and keeps the cores DOM- and Node-free.

// Runtime: every file imports only within its own layer (src from src, dist from dist), through
// literal static specifiers, and the emitted value imports form no cycle.
for (const file of Object.keys(currentSceneLiteralClosure))
  if (file.startsWith('packages/runtime/')) delete currentSceneLiteralClosure[file];
const runtimeRoot = path.join(root, 'packages/runtime');
const runtimeValueGraph = new Map();
for (const layer of ['src', 'dist']) {
  const layerRoot = path.join(runtimeRoot, layer);
  for (const file of files(layerRoot)) {
    if (!/\.(?:ts|js)$/.test(file)) continue;
    const relative = repositoryPath(file),
      code = sceneRead(relative);
    if (/\bimport\s*\(/.test(code)) throw new Error('Runtime layers: dynamic import: ' + relative);
    const targets = [];
    for (const { target } of layerImports(code)) {
      if (!target.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), target);
      if (!resolved.startsWith(layerRoot + path.sep))
        throw new Error('Runtime layers: import leaves its layer: ' + relative + ' ' + target);
      targets.push(repositoryPath(resolved));
    }
    if (layer === 'dist' && file.endsWith('.js')) runtimeValueGraph.set(relative, targets);
  }
}
assertAcyclic(runtimeValueGraph, 'Runtime layers');
// Engine: the GPU Host and rendering closures keep their exact rows, as AGENTS.md states for the
// shared WebGL2 and WebGPU Hosts. Every other engine file follows the layer rules checked below.
const retainedEngineClosure =
  /^packages\/engine\/(?:dist\/)?(?:rendering\/|web\/(?:WebGL2Host|WebGPUHost|imageProjections2D|prepareSharedSubmission2D|shared[A-Z]\w*|webgl2\w*|webgpu\w*)\.)/;
for (const file of Object.keys(currentSceneLiteralClosure))
  if (file.startsWith('packages/engine/') && !retainedEngineClosure.test(file)) delete currentSceneLiteralClosure[file];
for (const [file, edges] of Object.entries(currentSceneLiteralClosure)) {
  const code = sceneRead(file);
  if (JSON.stringify(sceneGraphEdges(code)) !== JSON.stringify(edges))
    throw new Error('S3D1: scene entry imported outside approved closure: ' + file);
  // Non-literal dynamic imports cannot hide an additional dependency edge.
  if ((code.match(/\bimport\s*\(/g) ?? []).length !== edges.filter(edge => edge[0] === 'dynamic').length)
    throw new Error('S3D1: scene entry imported outside approved closure: ' + file);
}
