// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { parse, tokenizer } from 'acorn';
import { build, transformSync } from 'esbuild';
import { shippedAssets } from './art-weight.mjs';
import { importedSpecifiers, publicModule, resolveModule } from './project-modules.mjs';
import { SPINE_CORE_FILE, SPINE_RUNTIME_VERSION, projectUsesSpine } from './spine-runtime.mjs';
import { buildShaderModule, wornShaders } from './shader-check.mjs';
import { isEngineSpecifier } from './ts-modular.mjs';

export const bonesModules = ['bones-player.mjs', 'egret-bones.mjs', 'motionforge/pose.mjs', 'motionforge/atlas.mjs'];
export function projectUsesBones(projectDir) {
  const root = path.join(projectDir, 'assets');
  if (!fs.existsSync(root)) return false;
  const hasSlots = fs.existsSync(path.join(projectDir, 'slots.json'));
  let shipped;
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.bones\.json$/i.test(entry.name)) continue;
    // Legacy games may construct names at runtime. With a slot manifest, use the same
    // asset references as the game export so replaced rigs can stay on disk for recovery.
    if (!hasSlots) return true;
    shipped ??= shippedAssets(projectDir);
    const file = path.join(entry.parentPath ?? entry.path, entry.name);
    if (shipped.has(path.relative(root, file).split(path.sep).join('/'))) return true;
  }
  return false;
}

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
  const match = resolveModule(projectDir, importer, specifier);
  return match && { path: match.file, namespace: 'wing-project', suffix: match.suffix };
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
  const pending = [publicModule(projectDir, entryModule) ? entryModule : 'game.mjs'];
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

/**
 * Bundle the reachable game modules for inline HTML or for the static site in the source ZIP. With `start`, the bundle
 * runs as the body of a function, where nothing may be exported: only what the game's entry does is kept.
 *
 * Custom 2D shaders are translated here, into the language `shaderTarget` of the player (`page`, `glsl`, `wgsl`,
 * `msl` or `all`), so that a finished game neither waits for that nor needs the translator. `shaderNotes` receives each of them.
 */
export async function bundlePlayableProject({
  projectDir,
  engineModulePath,
  sdkPath,
  externalEngineUrl,
  native = false,
  start = native,
  shaderTarget = 'page',
  shaderNotes = [],
  /** Hears the text of each module of the game and of Wing's own that is taken in, as its author wrote it. */
  onSource = () => {}
}) {
  if (externalEngineUrl !== undefined && !sourceEngineUrls.has(externalEngineUrl)) {
    throw new TypeError('Unsupported source ZIP engine module URL');
  }
  // Only a game with a Spine 4.3 character carries the official Spine runtime, and says so at the head of its bundle.
  const spine = projectUsesSpine(projectDir);
  const bones = projectUsesBones(projectDir);
  const entry = native && !publicModule(projectDir, entryModule) ? 'game.mjs' : entryModule;
  // Shaders put on objects by hand are named by layout.json only: the game's own modules may import none of them.
  const worn = await wornShaders(projectDir);
  const result = await build({
    ...(spine
      ? {
          banner: {
            js:
              '/*! Includes the Spine Runtimes ' +
              SPINE_RUNTIME_VERSION +
              ' by Esoteric Software, under the Spine Runtimes License Agreement ' +
              '(https://esotericsoftware.com/spine-runtimes-license); using them requires a Spine Editor licence. */'
          }
        }
      : {}),
    bundle: true,
    entryPoints: [entry],
    format: 'esm',
    minify: native,
    sourcemap: false,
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
            if (kind === 'entry-point' && (start || worn.length)) return { path: entry, namespace: 'wing-start' };
            if (namespace === 'wing-start' && specifier === 'wing-worn-shaders')
              return { path: specifier, namespace: 'wing-worn' };
            if (namespace === 'wing-worn') return { path: specifier, namespace: 'wing-project' };
            if (kind === 'entry-point' || namespace === 'wing-start') return { path: entry, namespace: 'wing-project' };
            if (namespace === 'wing-engine' && externalEngineUrl && specifier === externalEngineUrl) {
              return { path: externalEngineUrl, external: true };
            }
            if (runtimeImports.has(specifier)) {
              return externalEngineUrl
                ? { path: sourceRuntimeUrl, external: true }
                : { path: 'wing-sdk.mjs', namespace: 'wing-runtime' };
            }
            // Only the installed first-party runtime can reach these modules.
            if (namespace === 'wing-runtime' && specifier === './bones-player.mjs') {
              return { path: 'bones-player.mjs', namespace: 'wing-bones' };
            }
            if (namespace === 'wing-bones' && specifier.startsWith('./')) {
              const file = path.posix.join(path.posix.dirname(importer), specifier);
              if (bonesModules.includes(file)) return { path: file, namespace: 'wing-bones' };
            }
            // The runtime loads the player of the official Spine runtime, beside it, for a Spine 4.3 character.
            if (namespace === 'wing-runtime' && specifier === './spine-player.mjs') {
              return { path: 'spine-player.mjs', namespace: 'wing-runtime-player' };
            }
            if (namespace === 'wing-runtime-player' && specifier === '../' + SPINE_CORE_FILE) {
              return { path: SPINE_CORE_FILE, namespace: 'wing-spine-core' };
            }
            // All supported aliases access the engine selected for this export.
            if (isEngineSpecifier(specifier) || engineImports.has(specifier)) {
              return { path: 'engine.mjs', namespace: 'wing-engine' };
            }
            const local = namespace === 'wing-project' && resolveProjectModule(projectDir, importer, specifier);
            return local || { errors: [{ text: `Unsupported Wing export import ${JSON.stringify(specifier)}` }] };
          });

          // Native startup and a mini-game need only the module's side effects. Its exports
          // belong to the game, not the surrounding function.
          onLoad({ filter: /.*/, namespace: 'wing-start' }, () => ({
            contents:
              (worn.length ? "import 'wing-worn-shaders';\n" : '') +
              (start ? 'import ' : 'export * from ') +
              JSON.stringify(entry) +
              ';',
            loader: 'js'
          }));
          onLoad({ filter: /.*/, namespace: 'wing-worn' }, () => ({
            contents: [
              ...worn.map(
                ({ file, exported }, i) => `import { ${exported} as shader${i} } from ${JSON.stringify(file)};`
              ),
              'globalThis.__WING_SHADER_FILES__ = {',
              ...worn.map(
                ({ key, textures, kind }, i) =>
                  `${JSON.stringify(key)}: { shader: shader${i}, ...${JSON.stringify({ textures, kind })} },`
              ),
              '};'
            ].join('\n'),
            loader: 'js'
          }));
          onLoad({ filter: /.*/, namespace: 'wing-project' }, async ({ path: ownerPath }) => {
            const file = publicModule(projectDir, ownerPath);
            if (!file) return { errors: [{ text: `Unavailable project module ${JSON.stringify(ownerPath)}` }] };
            const written = fs.readFileSync(file, 'utf8');
            onSource(written);
            const translated = await buildShaderModule({
              dir: projectDir,
              file: ownerPath,
              source: written,
              target: shaderTarget,
              vendorDir: path.dirname(path.dirname(engineModulePath)),
              notes: shaderNotes
            });
            const contents = translated ?? written;
            const loader = translated === null ? projectLoader(ownerPath) : 'js';
            // RSDK has no page URL. Preserve the authored module directory for relative asset references.
            if (native && contents.includes('import.meta'))
              return {
                contents: transformSync(contents, {
                  loader,
                  sourcefile: ownerPath,
                  define: { 'import.meta.url': JSON.stringify('/' + ownerPath) }
                }).code,
                loader: 'js'
              };
            return { contents, loader };
          });

          onLoad({ filter: /.*/, namespace: 'wing-runtime' }, () => {
            const contents = fs.readFileSync(sdkPath, 'utf8');
            onSource(contents);
            return { contents, loader: 'js' };
          });

          onLoad({ filter: /.*/, namespace: 'wing-bones' }, ({ path: file }) => ({
            contents: bones
              ? fs.readFileSync(path.join(path.dirname(sdkPath), file), 'utf8')
              : "export function prepareBones(){throw Error('No bones in this project')}",
            loader: 'js'
          }));

          // A game without a Spine character gets a player that has no runtime to play with.
          onLoad({ filter: /.*/, namespace: 'wing-runtime-player' }, () => ({
            contents: spine
              ? fs.readFileSync(path.join(path.dirname(sdkPath), 'spine-player.mjs'), 'utf8')
              : "export async function mountSpine() { throw new Error('This game carries no Spine runtime'); }\n",
            loader: 'js'
          }));

          onLoad({ filter: /.*/, namespace: 'wing-spine-core' }, () => ({
            contents: fs.readFileSync(path.join(path.dirname(sdkPath), '..', SPINE_CORE_FILE), 'utf8'),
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
