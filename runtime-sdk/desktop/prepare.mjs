// SPDX-License-Identifier: Apache-2.0
// Stage one game entry, its notices and its named assets for the Rust desktop host.
import {copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {workspaceModules} from '../../tools/pack-single-file.mjs';
import {readProject, stageAssets, writeReferenceAssets} from '../ios/packaged-assets.mjs';
import {readNetworkProfile} from '../project/network-profile.mjs';
import {omitWebRenderers} from '../project/web-renderers.mjs';
import {readIcon, SCENE_ICON, sceneIconBytes} from './icons.mjs';

const {values} = parseArgs({options: {
  esbuild: {type: 'string'}, out: {type: 'string'}, entry: {type: 'string'}, project: {type: 'string'},
  network: {type: 'string'}, sourcemap: {type: 'boolean', default: false}, id: {type: 'string'}, title: {type: 'string'},
  icon: {type: 'string'}, post: {type: 'string'}
}});
if (values.entry && values.project) throw Error('Supply either --entry or --project, not both');
if (!values.esbuild || !values.out) throw Error('Supply --esbuild <module-directory> --out <new-directory>');
// A shipped game names its save folder by its identifier and its window by
// its title; the host reads both from desktop-scene.json.
if (values.id !== undefined && !/^(?!\.)(?!.*\.\.)[A-Za-z0-9._-]{1,128}$/.test(values.id))
  throw Error('--id takes 1 to 128 letters, digits, dots, hyphens and underscores, not starting with a dot or holding two');
const title = values.title?.trim();
if (values.title !== undefined && (!title || [...title].length > 128 || /\p{Cc}/u.test(title)))
  throw Error('--title takes 1 to 128 characters without control characters');
// A game that is to look on a PC as it does in a page goes without the PC post chain.
if (values.post !== undefined && !['on', 'off'].includes(values.post)) throw Error('--post takes on or off');
// The game's icon, a square PNG: the host shows it on its window, and
// package.mjs gives it to the Windows executable or the macOS bundle.
const icon = values.icon === undefined ? null : readIcon(await readFile(path.resolve(values.icon)), '--icon');
const root = fileURLToPath(new URL('../..', import.meta.url));
const target = path.resolve(values.out);
const projectRoot = values.project ? await realpath(path.resolve(values.project)) : undefined;
const project = projectRoot ? await readProject(projectRoot) : undefined;
// A game that fills the window says so, and with it the size that its window opens with.
const fills = project?.dynamicViewport === true;
const {width, height} = fills ? JSON.parse(await readFile(path.join(projectRoot, 'project.json'), 'utf8')) : {};
if (fills && ![width, height].every(side => Number.isInteger(side) && side > 0 && side <= 4096))
  throw Error('A project with dynamicViewport requires a width and a height of 1 to 4096');
const gameEntry = project?.entry ?? (values.entry ? path.resolve(values.entry) : path.join(root, 'runtime-sdk/ios/fixture-game.mjs'));
// The same canonical origin profile as the iOS and Android exports. Without
// one the host offers no network, so a project that requires it stops here.
const network = values.network ? await readNetworkProfile(values.network) : undefined;
if (!network && project?.capabilities?.includes('network'))
  throw Error('The project requires network: supply --network <network-profile.json> with the origins it may reach.');
try { await lstat(target); throw Error('Prepared scene destination already exists'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
// Windows refuses to make the root of a drive, which is there already.
if (path.dirname(target) !== path.parse(target).root) await mkdir(path.dirname(target), {recursive: true});
const stage = await mkdtemp(path.join(path.dirname(target), '.egret-desktop-'));
try {
  const esbuild = createRequire(import.meta.url)(path.resolve(values.esbuild));
  if (esbuild.version !== '0.28.2') throw Error('Prepare requires esbuild 0.28.2.');
  const modules = workspaceModules(root);
  modules.set('@egret/spine', path.join(root, 'packages/spine/dist/index.js'));
  const spineRequire = createRequire(path.join(root, 'packages/spine/package.json'));
  // The same portable aliases as the iOS and Android native bundles.
  const portable = {
    '@egret/native-world3d': 'runtime-sdk/project/portable-world3d.mjs',
    '@egret/android-player-network': 'runtime-sdk/project/network.mjs',
    '@egret/native-player-network': 'runtime-sdk/project/network.mjs',
    '@egret/native-world-pages': 'runtime-sdk/project/native-world-pages.mjs',
    '@egret/native-atlas-labels': 'runtime-sdk/project/native-atlas-labels.mjs',
    '@egret/native-ui-host': 'runtime-sdk/project/native-ui-host.mjs',
    '@egret/native-engine-project': 'runtime-sdk/project/portable-engine-project.mjs',
    '@egret/native-audio': 'runtime-sdk/project/native-audio.mjs',
    '@egret/native-game': 'runtime-sdk/project/shared-game.mjs',
    '@egret/native-assets': 'runtime-sdk/project/native-asset-reader.mjs',
    '@egret/native-play3d-session': 'runtime-sdk/project/native-play3d-session.mjs'
  };
  const result = await esbuild.build({
    entryPoints: [path.join(root, 'runtime-sdk/desktop/entry.mjs')], outfile: path.join(stage, 'scene.js'),
    bundle: true, minify: true, sourcemap: values.sourcemap ? 'inline' : false, target: 'es2024',
    platform: 'browser', format: 'iife', legalComments: 'eof', metafile: true,
    plugins: [{name: 'built-egret-modules', setup(builder) {
      omitWebRenderers(builder, project);
      builder.onResolve({filter: /^egret-desktop:game$/}, () => ({path: gameEntry}));
      builder.onResolve({filter: /^egret-desktop:options$/}, () => ({path: 'options', namespace: 'egret-desktop'}));
      builder.onLoad({filter: /^options$/, namespace: 'egret-desktop'}, () =>
        ({loader: 'json', contents: JSON.stringify({dynamicViewport: fills})}));
      builder.onResolve({filter: /^@esotericsoftware\/spine-core$/}, () => ({path: spineRequire.resolve('@esotericsoftware/spine-core')}));
      builder.onResolve({filter: /^(@egret\/|#)/}, args => {
        const local = portable[args.path];
        if (local) return {path: path.join(root, local)};
        const found = modules.get(args.path);
        if (!found) throw Error('Unknown workspace export ' + args.path);
        return {path: found};
      });
    }}]
  });
  for (const [source, name] of [['LICENSE', 'LICENSE'], ['NOTICE', 'NOTICE'],
      ['third-party/robust-predicates-3.0.3.LICENSE', 'robust-predicates.LICENSE']])
    await copyFile(path.join(root, source), path.join(stage, name));
  // Only a bundle that actually contains the optional runtime carries its unmodified license.
  const usesSpine = Object.values(result.metafile.outputs).some(output =>
    Object.entries(output.inputs).some(([file, use]) => use.bytesInOutput > 0 && file.replaceAll('\\', '/').includes('/@esotericsoftware/spine-core/')));
  if (usesSpine) await copyFile(path.join(root, 'third-party/spine-core-4.3.13.LICENSE'), path.join(stage, 'spine-core-4.3.13.LICENSE'));
  // A bare V8 isolate needs the same timer and AbortController services as the Android player.
  await writeFile(path.join(stage, 'bootstrap.js'), await readFile(path.join(root, 'runtime-sdk/android/player/v8/project-bootstrap.js'), 'utf8'));
  if (!values.entry && !project) await writeReferenceAssets(stage);
  else await stageAssets(stage, project?.assets);
  if (network) await writeFile(path.join(stage, 'network-profile.json'),
    JSON.stringify({schemaVersion: 2, origins: network.origins, webSocketRedirects: 'reject'}) + '\n');
  if (icon) await writeFile(path.join(stage, SCENE_ICON), sceneIconBytes(icon), {flag: 'wx'});
  await writeFile(path.join(stage, 'desktop-scene.json'), JSON.stringify({schemaVersion: 1,
    ...(values.id && {id: values.id}), ...(title && {title}), ...(icon && {icon: SCENE_ICON}),
    ...(project?.orientation && {orientation: project.orientation}), ...(fills && {dynamicViewport: true, width, height}),
    ...(project?.nativeFrameRate && {frameRate: project.nativeFrameRate}), ...(values.post === 'off' && {post: false})}, null, 2) + '\n');
  await rename(stage, target);
} finally { await rm(stage, {recursive: true, force: true}); }
