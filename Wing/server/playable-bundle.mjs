// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { parse, tokenizer } from 'acorn';
import { build, transformSync } from 'esbuild';
import { importedSpecifiers, publicModule } from './play-preview.mjs';
import { isEngineSpecifier } from './ts-modular.mjs';

const entryModule = 'src/main.ts';
const runtimeImports = new Set(['@egret/wing/runtime', '/runtime/wing-sdk.mjs']);
const engineImports = new Set(['/vendor/egret/egret2d.mjs', '/vendor/egret/egret3d.mjs']);
const sourceEngineUrls = new Set([...engineImports].map(specifier => '.' + specifier));
const sourceRuntimeUrl = './runtime/wing-sdk.mjs';

/** The packed engine lists its browser entry's named exports in a single ESM export list. */
function engineBindings(engineModulePath, externalEngineUrl) {
  const code = fs.readFileSync(engineModulePath, 'utf8');
  const program = parse(code, { ecmaVersion: 'latest', sourceType: 'module' });
  const bindings = program.body
    .flatMap(node =>
      node.type === 'ExportNamedDeclaration'
        ? node.specifiers.map(({ exported }) => exported.name ?? exported.value)
        : []
    )
    .filter(name => name !== 'default');
  if (externalEngineUrl) {
    const url = JSON.stringify(externalEngineUrl);
    const exports = bindings.map(name => JSON.stringify(name)).join(', ');
    return [`import * as engine from ${url};`, 'export default engine;', `export { ${exports} } from ${url};`].join(
      '\n'
    );
  }
  const source = ['export default globalThis.Egret;'];
  for (const [index, name] of bindings.entries()) {
    const property = JSON.stringify(name);
    source.push(`const binding${index} = globalThis.Egret[${property}];`, `export { binding${index} as ${property} };`);
  }
  return source.join('\n');
}

function resolveProjectModule(projectDir, importer, specifier) {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
  const encoded = specifier.split(/[?#]/, 1)[0];
  let relative;
  try {
    relative = decodeURIComponent(encoded);
  } catch {
    return null;
  }
  if (relative.includes('\\')) return null;
  const ownerPath = path.posix.join(path.posix.dirname(importer), relative);
  for (const extension of ['', '.ts', '.mjs']) {
    const candidate = ownerPath + extension;
    if (!publicModule(projectDir, candidate)) continue;
    return { path: candidate, namespace: 'wing-project', suffix: specifier.slice(encoded.length) };
  }
  return null;
}

function projectLoader(ownerPath) {
  const extension = path.extname(ownerPath).toLowerCase();
  return extension === '.ts' || extension === '.tsx' ? extension.slice(1) : 'js';
}

function namesWingPlay3d(code) {
  try {
    for (const token of tokenizer(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true })) {
      if (token.type.label === 'name' && token.value === 'wingPlay3d') return true;
    }
  } catch {
    // The actual export build reports syntax errors.
  }
  return false;
}

/** Older modular projects may omit the mode and start Wing's 3D runtime from an imported module. */
export function playableProjectIs3d(projectDir, mode) {
  if (mode === '2d' || mode === '3d') return mode === '3d';
  const pending = [entryModule];
  const visited = new Set();
  while (pending.length) {
    const ownerPath = pending.pop();
    if (visited.has(ownerPath)) continue;
    visited.add(ownerPath);
    const file = publicModule(projectDir, ownerPath);
    if (!file) continue;

    let code = fs.readFileSync(file, 'utf8');
    const loader = projectLoader(ownerPath);
    if (loader !== 'js') {
      try {
        code = transformSync(code, { loader, sourcefile: ownerPath }).code;
      } catch {
        // The actual export build reports syntax errors.
        continue;
      }
    }
    if (namesWingPlay3d(code)) return true;
    for (const specifier of importedSpecifiers(code)) {
      const relative = resolveProjectModule(projectDir, ownerPath, specifier);
      if (relative) pending.push(relative.path);
    }
  }
  return false;
}

/** Bundle the reachable game modules for inline HTML or for the static site in the source ZIP. */
export async function bundlePlayableProject({ projectDir, engineModulePath, sdkPath, externalEngineUrl }) {
  if (externalEngineUrl !== undefined && !sourceEngineUrls.has(externalEngineUrl)) {
    throw new TypeError('Unsupported source ZIP engine module URL');
  }
  const result = await build({
    bundle: true,
    entryPoints: [entryModule],
    format: 'esm',
    platform: 'browser',
    legalComments: 'inline',
    logLevel: 'silent',
    tsconfigRaw: {},
    write: false,
    plugins: [
      {
        name: 'wing-playable-project',
        setup({ onResolve, onLoad }) {
          onResolve({ filter: /.*/ }, ({ path: specifier, importer, namespace, kind }) => {
            if (kind === 'entry-point') return { path: entryModule, namespace: 'wing-project' };
            if (namespace === 'wing-engine' && externalEngineUrl && specifier === externalEngineUrl) {
              return { path: externalEngineUrl, external: true };
            }
            if (runtimeImports.has(specifier)) {
              return externalEngineUrl
                ? { path: sourceRuntimeUrl, external: true }
                : { path: 'wing-sdk.mjs', namespace: 'wing-runtime' };
            }
            // The runtime loads MotionForge's player, which sits beside it, when a game has a MotionForge character.
            if (namespace === 'wing-runtime' && specifier === './motionforge-player.mjs') {
              return { path: 'motionforge-player.mjs', namespace: 'wing-runtime-player' };
            }
            // All supported aliases access the engine selected for this export.
            if (isEngineSpecifier(specifier) || engineImports.has(specifier)) {
              return { path: 'engine.mjs', namespace: 'wing-engine' };
            }
            const local = namespace === 'wing-project' && resolveProjectModule(projectDir, importer, specifier);
            return local || { errors: [{ text: `Unsupported Wing export import ${JSON.stringify(specifier)}` }] };
          });

          onLoad({ filter: /.*/, namespace: 'wing-project' }, ({ path: ownerPath }) => {
            const file = publicModule(projectDir, ownerPath);
            if (!file) return { errors: [{ text: `Unavailable project module ${JSON.stringify(ownerPath)}` }] };
            return { contents: fs.readFileSync(file, 'utf8'), loader: projectLoader(ownerPath) };
          });

          onLoad({ filter: /.*/, namespace: 'wing-runtime' }, () => ({
            contents: fs.readFileSync(sdkPath, 'utf8'),
            loader: 'js'
          }));

          onLoad({ filter: /.*/, namespace: 'wing-runtime-player' }, () => ({
            contents: fs.readFileSync(path.join(path.dirname(sdkPath), 'motionforge-player.mjs'), 'utf8'),
            loader: 'js'
          }));

          onLoad({ filter: /.*/, namespace: 'wing-engine' }, () => ({
            contents: engineBindings(engineModulePath, externalEngineUrl),
            loader: 'js'
          }));
        }
      }
    ]
  });
  return result.outputFiles[0].text;
}
