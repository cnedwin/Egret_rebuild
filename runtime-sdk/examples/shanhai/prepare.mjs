// SPDX-License-Identifier: Apache-2.0
// Adapt the reviewed PortedGamesEgret/Shanhai input locally. Nothing in the
// game checkout is rewritten, and no game source or artwork ships in the SDK.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { canonicalTextBytes, fingerprintFile, logicalPath } from '../../../tools/lib/file-identity.mjs';
import { nativeMaterials } from './materials.mjs';
import {createComposableGlslRegistry,createComposableMetalRegistry} from '../../project/world3d-glsl-hooks.mjs';
import { wingCapabilities } from '../../project/wing-profile.mjs';

const revision = 'f35ed3d0a020043eade3468389523bcc8cb8e002';
const sourceHash = '8a8f9c447b2901c765047451d03814b04081825f4503ece501fb605cdd7f54a4';
const sdk = path.resolve(import.meta.dirname, '../../project');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Check exactly the bytes handed to the packager, including the score module
// we will execute offline. Reject links, extra scripts, and spelling drift.
function readSource(root) {
  const files = new Map();
  function visit(dir) {
    for (const item of readdirSync(path.join(root,dir),{withFileTypes:true})) {
      const name = logicalPath(dir + '/' + item.name);
      if (item.isDirectory()) visit(name);
      else if (item.isFile() && /\.(?:mjs|glb|webp|ttf|txt)$/.test(name)) {
        const identity = fingerprintFile(root,name);
        const bytes = readFileSync(path.join(root,name));
        if (identity.sha256 !== sha(bytes)) throw Error('Shanhai input changed while reading ' + name);
        files.set(name,bytes);
      } else if (item.name !== '.DS_Store') throw Error('Unexpected Shanhai input ' + name);
    }
  }
  const digest = createHash('sha256');
  for (const dir of ['src','assets']) {
    visit(dir);
    for (const name of [...files.keys()].filter(k => k.startsWith(dir + '/')).sort())
      digest.update(name + '\0' + sha(files.get(name)) + '\n');
  }
  if (digest.digest('hex') !== sourceHash) throw Error('Expected complete original Shanhai src/ and assets/ from ' + revision);
  return files;
}

// The game owns commands, camera, simulation, saves, controls and all screens.
// Replace browser startup, loading, lifecycle and the test-only DOM observer.
function main(text) {
  return text
    .replace(/import \{createWebGL2Renderer3D[^]*?import \{createGame/, 'import {createGame')
    .replace("import {withModelURL} from './model-url.mjs';", '')
    .replace(/const params=[^]*?const shared=browserSaveStorage\(\)/, `
export async function start({play3dAttached, services, egret, hostPorts}) {
  const {loadGltfFromUrl3D,loadTexture3D}=egret;
  const touch=true,low=true,verify=false,still=false,reduced=false;
  const warrior=(scene,id,signal)=>loadHero(scene,HERO_FILES[id],{signal},loadGltfFromUrl3D);
  const shared={persistent:true,getItem:key=>services.storage.getItem(key),
    setItem:(key,value)=>services.storage.setItem(key,value)}`)
    .replace(/  if\(params.has\('lang'\)[^]*?  let hasSave/, '  let hasSave')
    .replaceAll('syncLocale();','')
    .replace(/  const typeReady=[^]*?  let fitting/,'  let fitting')
    .replace(/  const opening=[^]*?  const environment=/,'  const environment=')
    .replace('let fitting,originSlots=[];', 'let fitting,originSlots=[],tint;')
    .replace('fx=createEffects(scene,{low,reduced})', 'fx=createEffects(scene,{low,reduced,tint:()=>tint})')
    .replace('hud=createHud(game);',`tint=game.ui.addChild(game.scope.use(new egret.Sprite()));
      tint.visible=tint.touchEnabled=false;
      hud=createHud(game);`)
    .replace('sky:loadSky','sky:signal=>loadSky(signal,loadTexture3D)')
    .replace(/  const renderer=await opening;[^]*?  let prepared=0,/, `
  const audio=soundscape(hostPorts.host);audio.setMute(settings.muted);
  const library=creatureLibrary((kind,options)=>
    loadGltfFromUrl3D('assets/creatures/'+kind+'.glb',options),actors.setCreature);
  let `)
    .replace(/if\(!ready&&renderer.info[^]*?if\(title\)library.request/, 'if(!ready){ready=true; if(title)library.request')
    .replace(/    parent:document[^]*?    async setup/, "    width:1100,height:630,fit:'expand',audio:false,\n    async setup")
    .replace(/      if\(window.egretGame[^]*?      if\(error\)throw error;/,'      const {hero,error}=await model;\n      if(error)throw error;')
    .replace('game.canvas.focus({preventScroll:true});','')
    .replace(/      const hidden=[^]*/, `      const paused=()=>{input.reset();if(playing())command('pause');if(!title)checkpoint()};
      game.canvas.addEventListener('blur',paused);
      game.scope.use({dispose(){game.canvas.removeEventListener('blur',paused)}});
    },
    world:()=>({scene,camera}),
    update
  });
}
`);
}

// Use the original synthesized score as packaged PCM. The portable mixer
// accepts native PCM assets, one playback rate and a fixed pan per voice.
function sound(text) {
  return text
    .replace(/import \{createBrowserAudio[^]*?import \{levelMilestone/,
      "import {createNativeAudio} from '@egret/native-audio';\nimport {levelMilestone")
    .replace(/\/\/ Both editions[^]*?\/\/ Dip/,'// Dip')
    .replace(/rate:ultimate[^\n]+/, 'rate:1});')
    .replace(/function soundscape\(\)\{[^]*?  const m=/,
      "function soundscape(host){\n  const audio=createNativeAudio(host,{limiter:true,maxVoices:14,buses:['music','cues']});\n  const m=")
    .replace(/  \/\/ Synthesize later[^]*?  const accents/,'  const accents')
    .replaceAll('synth?.close();synth=undefined;', '')
    .replace('let synth,offThread=false,','let offThread=false,')
    .replace(/      synth\?\?=[^]*?      if\(requested===region/,
      "      const requested=region;\n      const bytes=await audio.readBytes('audio/'+name+'.wav');\n      if(closed)return;\n      const clip=await m.decode(bytes);\n      if(requested===region")
    .replace('synth?.close();','');
}
const transforms = new Map([
  ['src/main.mjs',main],
  ['src/land/batch.mjs',text => {
    const packed=text.replace("surface(material,'color',this.colors,3)",
      "surface(material,'color',surfaceColors(material,this.colors),3)");
    if(packed===text)throw Error('Expected Shanhai batch color input');
    return "import {surfaceColors} from '../../surface-colors.mjs';\n"+packed;
  }],
  ['src/audio/sound.mjs',sound],
  // The native world and HUD share one output. Place the same tint on the
  // first display layer so it stays above the scenery and below the controls.
  ['src/effects.mjs',text => text.replace('createScreenLayer3D, ','')
    .replace('createEffects(scene,{low=false','createEffects(scene,{tint,low=false')
    .replace(/  \/\/ Keep the transient[^]*?  const warnings=/, '  const warnings=')
    .replace('    pulse.visible=', '    const pulse=tint();\n    pulse.visible=')
    .replace('pulse.material.setColor(flash>0?flashColor:0xbd2409);',
      'pulse.graphics.clear().beginFill(flash>0?flashColor:0xbd2409).drawRect(0,0,1100,630).endFill();')
    .replace('pulse.material.opacity=','pulse.alpha=')
    .replace('mesh.setColorAt(i,r,g,b,a);','mesh.setColorAt(i,r,g,b,a/256);')
    .replace('tint[2],opacity);','tint[2],opacity/256);')],

  ['src/actors/wuzu.mjs',text => text.replace(/import \{loadGltfFromUrl3D.*/,'')
    .replace('loadHero(scene,url,options)','loadHero(scene,url,options,loadGltfFromUrl3D)')],
  ['src/land/skyline.mjs',text => text.replace(/import \{loadTexture3D.*/,'')
    .replace('u[6]=light[slot];','u[6]=light[slot];texture.repeat.set([544/1672,306/941]);texture.offset.set([u[4],u[5]]);')
    .replace(/loadSky\(signal\)\{\n  const url=.*/, "loadSky(signal,loadTexture3D){\n  const url='assets/realms.webp';")],
  ['src/ui/accessibility.mjs',text => text.replace(/import \{createBrowserSemantics.*/,'')
    .replace(/  try\{\n    const \{width,height\}=game.browser.screen;[^]*?  function paint/, '  function paint')]
]);

async function stage(files, output) {
  function put(name,bytes) {
    const target=path.join(output,logicalPath(name));
    mkdirSync(path.dirname(target),{recursive:true});
    writeFileSync(target,typeof bytes === 'string' ? canonicalTextBytes(bytes) : bytes,{flag:'wx'});
  }
  const assets=[];
  for (const [name,bytes] of files) {
    if (name.startsWith('assets/')) assets.push(name);
    const transform = transforms.get(name);
    let input=transform ? transform(bytes.toString('utf8')) : bytes;
    if (name.endsWith('.mjs') && bytes.includes('createCustomShader3D')) {
      const relative=path.posix.relative(path.posix.dirname(name),'native-materials.mjs');
      input="import {nativeShader as createCustomShader3D} from '"+relative+"';\n" +
        input.toString('utf8').replace(/createCustomShader3D,?\s*/,'');
    }
    put(name,input);
  }
  for (const file of ['wing-session.mjs','wing-assets.mjs','wing-world.mjs','wing-profile.mjs','wing-palette.mjs','wing-vector.mjs','wing-textures.mjs',
    'wing-glyphs.mjs','wing-particles.mjs','wing-residency.mjs','texture-memory.mjs','wing-bake.mjs','wing-blend.mjs','wing-erase.mjs','wing-photo.mjs','wing-frame.mjs','wing-glow.mjs','wing-ground.mjs','wing-hover.mjs','wing-names.mjs','wing-packet.mjs','wing-page.mjs','wing-skin.mjs','wing-text-input.mjs',
    'player-text-assets.mjs'])
    put(file,readFileSync(path.join(sdk,file)));

  let nativeMetal;
  put('surface-colors.mjs',readFileSync(new URL('./surface-colors.mjs',import.meta.url)));
  put('native-materials.mjs',nativeMaterials(files,(materials,programs)=>{
    // Reject a broken pair before emitting either platform, even if this
    // invocation only packages one of them.
    createComposableGlslRegistry(programs);
    createComposableMetalRegistry(materials);
    nativeMetal={materials};
  }));
  const {compose} = await import(pathToFileURL(path.join(output,'src/audio/score.mjs')));
  const soundSource = files.get('src/audio/sound.mjs').toString('utf8');
  const cues = ['breakCast','caves','hunt','ripple','moon','eclipse','glass'];
  for (let chapter=4; chapter<=10; chapter++) cues.push('travel'+chapter,'duel'+chapter);
  for (const id of ['queue','accents']) {
    const list = soundSource.match(new RegExp(id + '=\\[([^\\]]+)\\]'))[1];
    for (const [,name] of list.matchAll(/'([a-zA-Z0-9]+)'/g)) cues.push(name);
  }
  for (const cue of cues) {
    const name='audio/'+cue+'.wav';
    put(name,new Uint8Array(compose(cue)));
    assets.push(name);
  }
  assets.sort();
  const project={name:'山海·夺天',width:1100,height:630,orientation:'landscape',entry:'main.mjs',script:'main.mjs',
    nativeModels:assets.filter(name=>name.endsWith('.glb')),
    portableEntry:'game.mjs',pages:[],assets,nativeMetal,nativeCapabilities:{required:wingCapabilities('3d')}};
  put('project.json',JSON.stringify(project,null,2));
  put('main.mjs',`import { installAndroidPortableProject } from '@egret/android-player-portable';
import { openGame } from './game.mjs';
installAndroidPortableProject({width:1100,height:630,openGame});`);
  put('game.mjs',`import { openWingGame } from './wing-session.mjs';
import { start } from './src/main.mjs';
import { materialHooks } from './native-materials.mjs';
const assets=Object.fromEntries(${JSON.stringify(assets)}.map(path=>[path,path]));
export function openGame(host,options) {
  return openWingGame(host,{width:1100,height:630,mode:'3d',assets,start,materialHooks},options);
}`);
  return {revision,sha256:sourceHash,modules:files.size-assets.length+cues.length,
    assets:assets.length,cues:cues.length,models:assets.filter(file=>file.endsWith('.glb')).length};
}

export async function prepare(source, target) {
  const input=readSource(realpathSync(source));
  const output=path.resolve(target);
  if (existsSync(output)) throw Error('Use a new output directory');
  const temp = mkdtempSync(output+'.stage-');
  try {
    const receipt=await stage(input,temp);
    renameSync(temp,output);
    return receipt;
  } catch (error) {
    rmSync(temp,{force:true,recursive:true});
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [source,target,...rest]=process.argv.slice(2);
  if (!source || !target || rest.length) throw Error('Supply <Shanhai directory> <new output directory>');
  console.log(JSON.stringify(await prepare(source,target)));
}
