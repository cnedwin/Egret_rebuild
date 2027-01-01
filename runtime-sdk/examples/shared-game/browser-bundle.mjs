// SPDX-License-Identifier: Apache-2.0
// Bundle a browser page module together with a prepared portable game. The
// page imports the game as `egret-shared:game` and the game's project.json as
// `egret-shared:manifest`; engine and runtime modules resolve to this checkout.
import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {workspaceModules} from '../../../tools/pack-single-file.mjs';

const root=fileURLToPath(new URL('../../..',import.meta.url));
const portableModules={
  '@egret/native-world3d':'runtime-sdk/project/portable-world3d.mjs',
  '@egret/android-player-network':'runtime-sdk/project/network.mjs',
  '@egret/native-player-network':'runtime-sdk/project/network.mjs',
  '@egret/native-world-pages':'runtime-sdk/project/native-world-pages.mjs',
  '@egret/native-atlas-labels':'runtime-sdk/project/native-atlas-labels.mjs',
  '@egret/native-ui-host':'runtime-sdk/project/native-ui-host.mjs',
  '@egret/native-engine-project':'runtime-sdk/project/portable-engine-project.mjs',
  '@egret/native-audio':'runtime-sdk/project/native-audio.mjs',
  '@egret/native-game':'runtime-sdk/project/shared-game.mjs',
  '@egret/native-assets':'runtime-sdk/project/native-asset-reader.mjs',
  '@egret/native-play3d-session':'runtime-sdk/project/native-play3d-session.mjs'
};

/**
 * How a page mixes the colours of a game. A 2D game of Wing is made for a page, which mixes their codes unless the game
 * asks for linear light. Any other portable game looks as a native player draws it, and that mixes linear light.
 */
function pageOptions(project,entry) {
  const required=project.nativeCapabilities?.required??[];
  const wing=existsSync(path.join(path.dirname(entry),'wing-session.mjs'));
  const isFlatWing=wing&&!required.includes('world3d');
  // A Wing session captures subtree effects on both the flat stage and a world's HUD.
  const enableEffects=wing||required.some(id=>['ui.alphaMask','ui.affineClip','ui.spineTintScreen','ui.groupErase'].includes(id));
  const blendSpace=isFlatWing&&!/\bblendSpace\s*:\s*(["'`])linear\1/.test(readFileSync(entry,'utf8'))?'srgb':'linear';
  return {blendSpace,enableEffects};
}

/**
 * Bundle `page` into `outfile` with esbuild, resolving the game to `entry`
 * and the manifest to `project`, with the page's `blendSpace` for the game.
 */
export async function bundleSharedBrowserPage(bundler,{page,outfile,project,entry}) {
  const spineRequire=createRequire(path.join(root,'packages/spine/package.json'));
  const modules=workspaceModules(root);
  modules.set('@egret/spine',path.join(root,'packages/spine/dist/index.js'));
  // The portable aliases the native bundles resolve, so that a game exported
  // for them, such as a Wing template, bundles here too.
  for(const [name,file] of Object.entries(portableModules))modules.set(name,path.join(root,file));
  await bundler.build({entryPoints:[page],outfile,
    platform:'browser',format:'esm',bundle:true,minify:true,target:'es2022',legalComments:'eof',
    plugins:[{name:'shared-browser',setup(builder){
      builder.onResolve({filter:/^egret-shared:game$/},()=>({path:entry}));
      builder.onResolve({filter:/^egret-shared:manifest$/},()=>({path:'manifest',namespace:'shared-manifest'}));
      builder.onLoad({filter:/.*/,namespace:'shared-manifest'},()=>({contents:JSON.stringify({...project,...pageOptions(project,entry)}),loader:'json'}));
      builder.onResolve({filter:/^@esotericsoftware\/spine-core$/},()=>({path:spineRequire.resolve('@esotericsoftware/spine-core')}));
      builder.onResolve({filter:/^(@egret\/|#)/},args=>{const found=modules.get(args.path);return found?{path:found}:undefined;});
    }}]});
}
