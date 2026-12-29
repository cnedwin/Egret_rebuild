// SPDX-License-Identifier: Apache-2.0
// Pack a scene module for the desktop host's browser renderer: the host then runs the engine's WebGPURenderer3D itself
// on its own WebGPU, in place of its built-in renderer.
//
//   node runtime-sdk/desktop/webgpu/prepare.mjs --esbuild <esbuild module dir> --out <new dir>
//     (--entry <module that exports start(canvas)> | --example <examples/open-world/NAME.mjs>)
//     [--assets <dir>] [--search <?name=value&...>] [--width 1280 --height 720] [--title <text>] [--id <id>] [--sourcemap]
//
// `start(canvas)` may be async. What it returns may have a `dispose()`, which runs when the window closes. A file of
// --assets is there for `fetch('its/path.glb')`. --search is what the scene reads from `location.search`.
import {copyFile, lstat, mkdir, mkdtemp, readdir, rename, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {workspaceModules} from '../../../tools/pack-single-file.mjs';
import {stageAssets} from '../../ios/packaged-assets.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const here = fileURLToPath(new URL('.', import.meta.url));

/** The files under a directory, named as a scene asks for them. */
async function filesOf(directory) {
  const entries = await readdir(directory, {recursive: true, withFileTypes: true});
  const files = entries.filter(entry => entry.isFile() && !entry.name.startsWith('.'));
  return files.map(entry => {
    const source = path.join(entry.parentPath, entry.name);
    return {name: path.relative(directory, source).split(path.sep).join('/'), source};
  }).sort((a, b) => a.name < b.name ? -1 : 1);
}

/** Writes a scene directory for the desktop host's browser renderer and gives what its desktop-scene.json holds. */
export async function prepareWebGpuScene({esbuild: directory, out, entry, example, assets, search = '', width = 1280, height = 720, title, id, sourcemap = false}) {
  if (!directory || !out || !entry === !example) throw Error('Supply --esbuild, --out and one of --entry or --example');
  for (const [name, side] of Object.entries({width, height}))
    if (!Number.isInteger(side) || side < 1 || side > 4096) throw Error(`--${name} takes 1 to 4096`); // As the host reads them.
  if (id !== undefined && !/^(?!\.)(?!.*\.\.)[A-Za-z0-9._-]{1,128}$/.test(id)) throw Error('--id takes 1 to 128 letters, digits, dots, hyphens and underscores');
  if (search && !search.startsWith('?')) throw Error('--search starts with a question mark');
  const target = path.resolve(out);
  try { await lstat(target); throw Error('Prepared scene destination already exists'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const esbuild = createRequire(import.meta.url)(path.resolve(directory));
  if (esbuild.version !== '0.28.2') throw Error('Prepare requires esbuild 0.28.2.');
  if (path.dirname(target) !== path.parse(target).root) await mkdir(path.dirname(target), {recursive: true});
  const stage = await mkdtemp(path.join(path.dirname(target), '.egret-desktop-'));
  try {
    const modules = workspaceModules(root);
    await esbuild.build({
      entryPoints: [path.join(here, 'entry.mjs')], outfile: path.join(stage, 'scene.js'),
      bundle: true, minify: true, sourcemap: sourcemap ? 'inline' : false, target: 'es2024',
      platform: 'browser', format: 'iife', legalComments: 'eof', define: {'import.meta.url': 'location.href'},
      plugins: [{name: 'built-egret-modules', setup(builder) {
        builder.onResolve({filter: /^egret-desktop:game$/}, () => ({path: entry ? path.resolve(entry) : path.join(here, 'example.mjs')}));
        builder.onResolve({filter: /^egret-desktop:example$/}, () => ({path: path.resolve(example)}));
        builder.onResolve({filter: /^(@egret\/|#)/}, args => {
          const found = modules.get(args.path);
          if (!found) throw Error('Unknown workspace export ' + args.path);
          return {path: found};
        });
      }}]
    });
    for (const [source, name] of [['LICENSE', 'LICENSE'], ['NOTICE', 'NOTICE'],
        ['third-party/robust-predicates-3.0.3.LICENSE', 'robust-predicates.LICENSE'],
        // A bare V8 isolate needs the same timer and AbortController services as the Android player.
        ['runtime-sdk/android/player/v8/project-bootstrap.js', 'bootstrap.js']])
      await copyFile(path.join(root, source), path.join(stage, name));
    await stageAssets(stage, assets ? await filesOf(path.resolve(assets)) : []);
    const scene = {schemaVersion: 1, renderer: 'webgpu', dynamicViewport: true, width, height,
      ...(id && {id}), ...(title && {title}), ...(search && {search})};
    await writeFile(path.join(stage, 'desktop-scene.json'), JSON.stringify(scene, null, 2) + '\n');
    await rename(stage, target);
    return scene;
  } finally { await rm(stage, {recursive: true, force: true}); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const {values} = parseArgs({options: {
    esbuild: {type: 'string'}, out: {type: 'string'}, entry: {type: 'string'}, example: {type: 'string'}, assets: {type: 'string'},
    search: {type: 'string'}, width: {type: 'string', default: '1280'}, height: {type: 'string', default: '720'},
    title: {type: 'string'}, id: {type: 'string'}, sourcemap: {type: 'boolean', default: false}
  }});
  await prepareWebGpuScene({...values, width: Number(values.width), height: Number(values.height)});
}
