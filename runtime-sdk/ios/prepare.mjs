// SPDX-License-Identifier: Apache-2.0
// Stage the selected customer entry and its distribution notices into a fresh bundle.
import {chmod, copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {fingerprintFile,samePhysicalPath} from '../../tools/lib/file-identity.mjs';
import {workspaceModules} from '../../tools/pack-single-file.mjs';
import {stageIosAssets} from './prepare-media.mjs';
import {readProject, writeReferenceAssets} from './packaged-assets.mjs';
import {prepareAstc} from './prepare-astc.mjs';
import {readNetworkProfile} from '../project/network-profile.mjs';
import {omitWebRenderers} from '../project/web-renderers.mjs';
import {analyzeGameCapabilities, enforceGameCapabilities} from '../project/game-capabilities.mjs';
const {values} = parseArgs({options: {esbuild:{type:'string'}, out:{type:'string'}, entry:{type:'string'}, project:{type:'string'}, 'app-icon':{type:'string'}, network:{type:'string'}, 'observe-project':{type:'boolean'}, 'capability-report':{type:'boolean'}, 'private-symbols':{type:'boolean'}, 'remote-assets-stdin':{type:'boolean'}, sourcemap:{type:'boolean', default:false}}});
const privateMap=values['private-symbols'];
if (privateMap && values.sourcemap) throw Error('Choose either private release symbols or an inline development map');
if (values['observe-project'] && !values.project) throw Error('A QA checkpoint requires --project');
if (values.entry && values.project) throw Error('Supply either --entry or --project, not both');
if (!values.esbuild || !values.out) throw Error('Supply --esbuild <module-directory> --out <new-directory>');
const network = values.network ? await readNetworkProfile(values.network) : undefined;
const root = fileURLToPath(new URL('../..', import.meta.url));
const target = path.resolve(values.out);
// esbuild resolves parent aliases on imported modules (notably /var on macOS).
// Start from the same physical owner and leave exact project-relative validation to readProject.
const projectRoot=values.project ? await realpath(path.resolve(values.project)) : undefined;
const project=projectRoot ? await readProject(projectRoot,true) : undefined;
const remoteAssets=new Set();
if (values['remote-assets-stdin']) {
  const paths=JSON.parse(readFileSync(0,'utf8'));
  const declared=new Set(project?.assets.map(asset=>asset.name));
  if (!Array.isArray(paths) || !paths.length || paths.length>4096 ||
      !paths.every(name=>declared.delete(name))) throw Error('Expected unique remote project assets');
  for (const name of paths) remoteAssets.add(name);
}
const gameEntry = project?.entry ?? (values.entry ? path.resolve(values.entry) : path.join(root,'runtime-sdk/ios/fixture-game.mjs'));
try { await lstat(target); throw Error('Prepared bundle destination already exists'); }
catch(error) { if(error.code!=='ENOENT') throw error; }
await mkdir(path.dirname(target), {recursive:true});
const stage = await mkdtemp(path.join(path.dirname(target), '.egret-ios-'));
try {
  if (values['app-icon']) {
    const file = values['app-icon'];
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw Error('Expected a local PNG icon up to 8 MiB');
    const png = await readFile(file);
    if (png.length < 33 || png.readUInt32BE(16) !== 1024 || png.readUInt32BE(20) !== 1024)
      throw Error('Expected a 1024 × 1024 AppIcon PNG');
    const { PNG } = await import('pngjs');
    const image = PNG.sync.read(png);
    for (let i = 3; i < image.data.length; i += 4)
      if (image.data[i] !== 255) throw Error('The iOS app icon must be opaque');
    // Even an all-opaque RGBA source must not leave an alpha channel in the marketing icon.
    const catalog = path.join(stage, 'Assets.xcassets');
    const icons = path.join(catalog, 'AppIcon.appiconset');
    const info = { author:'xcode', version:1 };
    const images = [{ idiom:'universal', platform:'ios', size:'1024x1024', filename:'Icon.png' }];
    await mkdir(icons, {recursive:true});
    await writeFile(path.join(catalog, 'Contents.json'), JSON.stringify({info}) + '\n');
    await writeFile(path.join(icons, 'Contents.json'), JSON.stringify({info, images}) + '\n');
    await writeFile(path.join(icons, 'Icon.png'), PNG.sync.write(image, {colorType:2}));
  }
  const esbuild = createRequire(import.meta.url)(path.resolve(values.esbuild));
  if (esbuild.version !== '0.28.2') throw Error('Prepare requires esbuild 0.28.2.');
  const modules = workspaceModules(root);
  modules.set('@egret/spine',path.join(root,'packages/spine/dist/index.js'));
  const spineRequire=createRequire(path.join(root,'packages/spine/package.json'));
  const result = await esbuild.build({entryPoints:[path.join(root, 'runtime-sdk/ios/entry.mjs')], outfile:path.join(stage,'scene.js'),
    bundle:true, minify:true, sourcemap:privateMap ? 'external' : values.sourcemap ? 'inline' : false, target:'safari16.4', platform:'browser', format:'iife', legalComments:'eof', metafile:true,
    plugins:[{name:'built-egret-modules', setup(builder) {
      omitWebRenderers(builder, project);
      builder.onResolve({filter:/^egret-ios:game$/}, () => ({path:values['observe-project']
        ? path.join(root,'runtime-sdk/ios/observe-project.mjs') : gameEntry}));
      if (values['observe-project']) builder.onResolve({filter:/^egret-ios:observed-game$/}, () => ({path:gameEntry}));
      builder.onResolve({filter:/^egret-ios:options$/}, () => ({path:'options',namespace:'egret-ios'}));
      builder.onLoad({filter:/^options$/,namespace:'egret-ios'}, () => ({loader:'json',
        contents:JSON.stringify({dynamicViewport:project?.dynamicViewport === true})}));
      builder.onResolve({filter:/^@egret\/native-world3d$/}, () => ({path:path.join(root,'runtime-sdk/project/portable-world3d.mjs')}));
      builder.onResolve({filter:/^@egret\/(android|native)-player-network$/}, () => ({path:path.join(root,'runtime-sdk/project/network.mjs')}));
      builder.onResolve({filter:/^@egret\/native-world-pages$/}, () => ({path:path.join(root,'runtime-sdk/project/native-world-pages.mjs')}));
      builder.onResolve({filter:/^@egret\/native-atlas-labels$/}, () => ({path:path.join(root,'runtime-sdk/project/native-atlas-labels.mjs')}));
      builder.onResolve({filter:/^@egret\/native-ui-host$/}, () => ({path:path.join(root,'runtime-sdk/project/native-ui-host.mjs')}));
      builder.onResolve({filter:/^@egret\/native-engine-project$/}, () => ({path:path.join(root,'runtime-sdk/project/portable-engine-project.mjs')}));
      builder.onResolve({filter:/^@egret\/native-audio$/}, () => ({path:path.join(root,'runtime-sdk/project/native-audio.mjs')}));
      builder.onResolve({filter:/^@egret\/native-game$/}, () => ({path:path.join(root,'runtime-sdk/project/shared-game.mjs')}));
      builder.onResolve({filter:/^@egret\/native-assets$/}, () => ({path:path.join(root,'runtime-sdk/project/native-asset-reader.mjs')}));
      builder.onResolve({filter:/^@egret\/native-play3d-session$/}, () => ({path:path.join(root,'runtime-sdk/project/native-play3d-session.mjs')}));
      builder.onResolve({filter:/^@esotericsoftware\/spine-core$/}, () => ({path:spineRequire.resolve('@esotericsoftware/spine-core')}));
      builder.onResolve({filter:/^(@egret\/|#)/}, args => {
        const found = modules.get(args.path);
        if (!found) throw Error('Unknown workspace export ' + args.path);
        return {path:found};
      });
    }}]});
  if (project?.capabilities !== undefined || values['capability-report']) {
    const report=analyzeGameCapabilities({target:'ios',required:project?.capabilities,metafile:result.metafile,
      projectRoot:projectRoot ?? path.dirname(gameEntry),workspaceRoot:root,networkEnabled:Boolean(network),senses:project?.senses,enforced:project?.capabilities!==undefined});
    if (project?.capabilities !== undefined) enforceGameCapabilities(report);
    await writeFile(path.join(stage,'native-capabilities.json'),JSON.stringify(report,null,2)+'\n');
  }
  // Package source as text so Xcode does not consume it as a compile phase input.
  await copyFile(path.join(root,'runtime-sdk/ios/app/Quad.metal'),path.join(stage,'Quad.metal.txt'));
  await copyFile(path.join(root,'runtime-sdk/ios/app/World.metal'),path.join(stage,'World.metal.txt'));
  await copyFile(path.join(root,'runtime-sdk/ios/app/Shader2D.metal'),path.join(stage,'Shader2D.metal.txt'));
  for (const [source,name] of [['LICENSE','LICENSE'],['NOTICE','NOTICE'],
      ['third-party/robust-predicates-3.0.3.LICENSE','robust-predicates.LICENSE']])
    await copyFile(path.join(root,source),path.join(stage,name));
  // Only a bundle that actually contains the optional runtime carries its unmodified license.
  const usesSpine=Object.values(result.metafile.outputs).some(output=>
    Object.entries(output.inputs).some(([file,use])=>use.bytesInOutput>0 && file.replaceAll('\\','/').includes('/@esotericsoftware/spine-core/')));
  if (usesSpine) await copyFile(path.join(root,'third-party/spine-core-4.3.13.LICENSE'),path.join(stage,'spine-core-4.3.13.LICENSE'));
  // Use the same AbortController contract as the bare Android V8 host. iOS supplies its timer callbacks.
  const bootstrap = await readFile(path.join(root,'runtime-sdk/android/player/v8/project-bootstrap.js'),'utf8');
  await writeFile(path.join(stage,'bootstrap.js'),bootstrap);
  const usesNativePages = Object.values(result.metafile.outputs).some(output =>
    Object.entries(output.inputs).some(([file,use]) => use.bytesInOutput>0 &&
      samePhysicalPath(path.resolve(file),path.join(root,'runtime-sdk/project/native-world-pages.mjs'))));
  const usesWingWorld = Object.values(result.metafile.outputs).some(output =>
    Object.entries(output.inputs).some(([file,use]) => use.bytesInOutput>0 &&
      samePhysicalPath(path.resolve(file),path.join(path.dirname(gameEntry),'wing-world.mjs'))));
  // Older Wing exports have no model declaration or world-only slot guarantee.
  if (!values.entry && !project) await writeReferenceAssets(stage);
  else {
    const cache=process.platform==='darwin' && !!project?.nativeModels && usesNativePages && usesWingWorld;
    const savings=await stageIosAssets(stage,project?.assets,cache,remoteAssets);
    if (cache) await prepareAstc(stage,savings,remoteAssets);
  }
  // Apple permits explicit refusal of WebSocket handshake redirects; publish a strict runtime profile.
  if (network) await writeFile(path.join(stage,'network-profile.json'),JSON.stringify({schemaVersion:2,origins:network.origins,webSocketRedirects:'reject'})+'\n');
  if (project?.nativeMetal !== undefined) {
    await writeFile(path.join(stage,'metal-plan.json'),JSON.stringify(project.nativeMetal)+'\n');
  }
  if (project?.orientation) await writeFile(path.join(stage,'orientation.txt'),project.orientation+'\n');
  if (project?.nativeFrameRate) await writeFile(path.join(stage,'frame-rate.txt'),String(project.nativeFrameRate)+'\n');
  // The player is built with these alone, and Apple is told the reason that the user reads.
  if (project?.senses.length) await writeFile(path.join(stage,'senses.txt'),project.senses.join('\n')+'\n');
  if (project?.locationPurpose) await writeFile(path.join(stage,'purposes.xml'),'<key>NSLocationWhenInUseUsageDescription</key><string>'+
    project.locationPurpose.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</string>\n');
  if (privateMap) {
    // Sibling directories preserve esbuild's relative source paths. Keep both
    // the mapping and its binding to this exact script outside the app.
    const symbols=path.join(path.dirname(target),'symbols');
    if (target===symbols) throw Error('The symbols directory cannot be the prepared scene');
    const owner=await realpath(stage);
    const sceneSha256=fingerprintFile(owner,'scene.js').sha256;
    const sourceMapSha256=fingerprintFile(owner,'scene.js.map').sha256;
    await chmod(path.join(stage,'scene.js.map'),0o600);
    await mkdir(symbols,{mode:0o700});
    await rename(path.join(stage,'scene.js.map'),path.join(symbols,'scene.js.map'));
    await writeFile(path.join(symbols,'source-map.json'),
      JSON.stringify({schemaVersion:1,sceneSha256,sourceMapSha256})+'\n',{flag:'wx',mode:0o600});
  }
  await rename(stage,target);
} finally { await rm(stage,{recursive:true,force:true}); }
