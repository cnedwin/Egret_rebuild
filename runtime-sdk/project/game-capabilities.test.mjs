// SPDX-License-Identifier: Apache-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {access,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {exportProject} from '../android/player/export-project.mjs';
const run=promisify(execFile);

import {analyzeGameCapabilities, enforceGameCapabilities, readNativeCapabilityRequirements, readNativeFrameRate, readNativeSenses} from './game-capabilities.mjs';

test('native frame-rate opt-in admits only supported integer requests',()=>{
  assert.equal(readNativeFrameRate(undefined),undefined);
  for(const rate of [30,60,90,120])assert.equal(readNativeFrameRate(rate),rate);
  for(const rate of [null,0,24,59.94,144,'60',[],{},true])assert.throws(()=>readNativeFrameRate(rate),/nativeFrameRate/);
});
test('a package asks for the senses that its game names, and gives a reason for the location',()=>{
  assert.deepEqual(readNativeSenses({}),{senses:[]});
  assert.deepEqual(readNativeSenses({nativeSenses:['motion','vibrate']}),{senses:['motion','vibrate']});
  const {locationPurpose}=readNativeSenses({nativeSenses:['location']});
  assert.match(locationPurpose,/位置.*location/);
  assert.equal(readNativeSenses({nativeSenses:['location'],locationPurpose:'在图上标出您的位置'}).locationPurpose,'在图上标出您的位置');
  for(const nativeSenses of [null,'motion',['camera'],['motion','motion']])assert.throws(()=>readNativeSenses({nativeSenses}),/nativeSenses/);
  for(const purpose of ['',' ','a\nb','$(HOME)','x'.repeat(201),5])
    assert.throws(()=>readNativeSenses({nativeSenses:['location'],locationPurpose:purpose}),/locationPurpose/);
  assert.throws(()=>readNativeSenses({locationPurpose:'where you are'}),/needs location/);
  const metafile={inputs:{}},required=['host.motion'];
  for(const target of ['android','ios','harmonyos']){
    assert.equal(analyzeGameCapabilities({target,required,metafile}).admitted,false,target);
    assert.equal(analyzeGameCapabilities({target,required,metafile,senses:['motion']}).admitted,true,target);
  }
});
test('window and keyboard availability belong only to the explicit standalone Android profile',()=>{
  const required=['host.windowControls','input.keyboard'],metafile={inputs:{'game.mjs':{imports:[]}}};
  assert.equal(analyzeGameCapabilities({target:'android',required,metafile}).admitted,false);
  assert.equal(analyzeGameCapabilities({target:'android',required,metafile,windowControlsEnabled:true}).admitted,true);
  assert.throws(()=>analyzeGameCapabilities({target:'ios',required,metafile,windowControlsEnabled:true}),/require Android/);
});

test('source exporters admit the v13 image-based lighting profile on all three native backends',()=>{
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableIbl'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);
    assert.ok(report.profile.composableVersion>=13,target);
  }
});
test('source exporters admit advanced v14 shadow atlas on all three native backends',()=>{
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableAdvancedShadows'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);
    assert.ok(report.profile.composableVersion>=14,target);
  }
});
test('both independent surface lanes are available in the v16 native source exporters',()=>{
  for(const target of ['android','ios','harmonyos','openharmony-api20'])for(const required of ['world3d.composableUvTransform','world3d.composableBillboards']){
    const report=analyzeGameCapabilities({target,required:[required],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target+' '+required);
    assert.ok(report.profile.composableVersion>=16,target);
  }
});
test('linear fog and shared sky cube exporters declare independent v17/v18 lanes',()=>{
  for(const target of ['android','ios','harmonyos','openharmony-api20'])for(const [required,version] of [['world3d.composableLinearFog',17],['world3d.composableSkyCube',18]]){
    const report=analyzeGameCapabilities({target,required:[required],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target+' '+required);
    assert.ok(report.profile.composableVersion>=version,target);
  }
});
test('native source exporters recognize the typed water profile only on its implemented host',()=>{
  for(const target of ['android','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableWater'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);assert.ok(report.profile.composableVersion>=19,target);
  }
  const apple=analyzeGameCapabilities({target:"ios",required:["world3d.composableWater"],metafile:{inputs:{}}});assert.equal(apple.admitted,true);assert.equal(apple.profile.waterRequiresPost,true);
});
test('thin transmission source profile is independently versioned',()=>{
  for(const target of ['android','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['world3d.composableThinTransmission'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);assert.ok(report.profile.composableVersion>=20,target);
  }
  const apple=analyzeGameCapabilities({target:'ios',required:['world3d.composableThinTransmission'],metafile:{inputs:{}}});assert.equal(apple.admitted,true);assert.equal(apple.profile.thinTransmissionRequiresPost,true);
});
test('native capability declaration is explicit, bounded and unique', () => {
  assert.equal(readNativeCapabilityRequirements(undefined), undefined);
  assert.deepEqual(readNativeCapabilityRequirements({required:['world3d','ui']}), ['ui','world3d']);
  for (const invalid of [null, [], {}, {required:'ui'}, {required:['ui','ui']}, {required:[' bad']},
      {required:Array.from({length:65}, (_,i) => 'f.'+i)}, {required:[], optional:[]}]) {
    assert.throws(() => readNativeCapabilityRequirements(invalid), /nativeCapabilities/);
  }
});

test('target profiles distinguish explicit rendering and network admission', () => {
  const required=['network','host.textEditor','ui.text','world3d.streamGeometry','world3d.advanced',
    'world3d.transparent','world3d.customFragment','world3d.planarReflection','world3d.instancing','world3d.future'];
  const metadata={inputs:{}};
  const android=analyzeGameCapabilities({target:'android',required,metafile:metadata});
    assert.deepEqual(android.unsupportedRequirements,['network','world3d.future']);
  assert.equal(android.profile.instancingVersion,1);
  assert.ok(android.available.includes('world3d.instancing'));
  assert.ok(['host.textEditorPassword','host.textEditorValue'].every(name=>android.available.includes(name)));
  assert.deepEqual(analyzeGameCapabilities({target:'android',required,metafile:metadata,networkEnabled:true}).unsupportedRequirements,
    ['world3d.future']);
  const ios=analyzeGameCapabilities({target:'ios',required,metafile:metadata});
  assert.deepEqual(ios.unsupportedRequirements,['network','world3d.advanced',
    'world3d.customFragment','world3d.future','world3d.planarReflection','world3d.transparent']);
  const iosNetwork=analyzeGameCapabilities({target:'ios',required,metafile:metadata,networkEnabled:true});
  assert.ok(!iosNetwork.unsupportedRequirements.includes('network'));
  const harmony=analyzeGameCapabilities({target:'harmonyos',required,metafile:metadata,networkEnabled:true,advancedWorld3D:true});
  assert.ok(['host.textEditorPassword','host.textEditorValue'].every(name=>harmony.available.includes(name)));
  assert.deepEqual(harmony.unsupportedRequirements,['world3d.customFragment','world3d.future',
    'world3d.planarReflection','world3d.transparent']);
  const oh=analyzeGameCapabilities({target:'openharmony-api20',required,metafile:metadata,advancedWorld3D:false});
  assert.ok(oh.unsupportedRequirements.includes('network'));
  assert.ok(oh.unsupportedRequirements.includes('world3d.advanced'));
  assert.throws(() => analyzeGameCapabilities({target:'openharmony-api20',metafile:metadata,networkEnabled:true}), /network/i);
});

test('actual dependency graph identifies browser-only entries, including relative imports', () => {
  const metafile={inputs:{
    'game/main.mjs':{imports:[
      {original:'@egret/native-game',path:'runtime-sdk/project/shared-game.mjs',kind:'import-statement'},
      {original:'@egret/engine',path:'packages/engine/dist/index.js',kind:'import-statement'},
      {original:'@egret/engine/play',path:'packages/engine/dist/web/play.js',kind:'import-statement'},
      {original:'./view.mjs',path:'game/view.mjs',kind:'import-statement'},
    ]},
    'game/view.mjs':{imports:[
      {original:'@egret/engine/webgl2/world3d',path:'packages/engine/dist/web/world3d/index.js',kind:'dynamic-import'},
      {original:'../renderer.js',path:'packages/engine/dist/web/webgpu.js',kind:'import-statement'},
      {original:'./egret3d.mjs',path:'game/egret3d.mjs',kind:'import-statement'},
    ]},
    'runtime-sdk/project/shared-game.mjs':{imports:[]},
  }};
  const report=analyzeGameCapabilities({target:'android',required:['ui'],metafile});
  assert.equal(report.schemaVersion,1);
  assert.equal(report.admitted,false);
  assert.equal(report.analysis.complete,false);
  assert.deepEqual(report.unsupportedImports.map(({importer,specifier}) => [importer,specifier]),[
    ['game/main.mjs','@egret/engine/play'],
    ['game/view.mjs','../renderer.js'],
    ['game/view.mjs','@egret/engine/webgl2/world3d'],
  ]);
  assert.equal(report.potentialBrowserBundles.length,1);
  assert.doesNotThrow(() => JSON.stringify(report));
  assert.throws(() => enforceGameCapabilities(report), error =>
    error.code==='NATIVE_CAPABILITY_UNSUPPORTED' && error.report===report && /@egret\/engine\/play/.test(error.message));
});

test('the session alias alone reaches into the browser entries, and only for the modules it names', () => {
  const root='C:/kit', edge=(original,file)=>({original,path:root+'/packages/engine/dist/web/'+file,kind:'import-statement'});
  const report=(importer,edges)=>analyzeGameCapabilities({target:'ios',workspaceRoot:root,projectRoot:'C:/game',
    metafile:{inputs:{[importer]:{imports:edges}}}}).unsupportedImports.map(finding=>finding.resolved);
  const alias=root+'/runtime-sdk/project/native-play3d-session.mjs', web='workspace/packages/engine/dist/web/';
  const named=['play.js','skin.js','kit.js','screen.js','gamepad.js','loop.js','world3d/OrbitControls3D.js','world3d/regionHandoff3D.js'].map(file=>edge('../../packages/engine/dist/web/'+file,file));
  assert.deepEqual(report(alias,named),[]);
  assert.deepEqual(report('C:/game/main.mjs',[named.at(-1)]),[web+'world3d/regionHandoff3D.js']);
  assert.deepEqual(report(alias,[edge('../../packages/engine/dist/web/webgl2.js','webgl2.js')]),[web+'webgl2.js']);
  // A game that takes the skin UI from its browser entry is told of the shared definition instead.
  assert.deepEqual(report('C:/game/main.mjs',[edge('@egret/engine/web/skin','skin.js')]),[web+'skin.js']);
});

test('reports unsupported declarations without treating optional warnings as proof', () => {
  const metafile={inputs:{'game/main.mjs':{imports:[{original:'./egret2d.mjs',path:'game/egret2d.mjs',kind:'import-statement'}]}}};
  const warning=analyzeGameCapabilities({target:'ios',required:['storage'],metafile});
  assert.equal(warning.admitted,true);
  assert.equal(warning.analysis.complete,false);
  assert.equal(warning.potentialBrowserBundles.length,1);
  assert.doesNotThrow(() => enforceGameCapabilities(warning));
  const unsupported=analyzeGameCapabilities({target:'ios',required:['ui','network'],metafile});
  assert.throws(() => enforceGameCapabilities(unsupported), /network/);
});

test('reports deterministic owner-relative import names from real absolute inputs without leaking paths', () => {
  const projectRoot='C:/private/game',workspaceRoot='C:/private/engine';
  const metafile={inputs:{
    'C:/private/game/main.mjs':{imports:[{original:'@egret/engine/web/input',path:'C:/private/engine/packages/engine/dist/web/input.js',kind:'import-statement'}]},
  }};
  // Graph paths are generated by esbuild; the public report uses portable names.
  const report=analyzeGameCapabilities({target:'android',metafile,projectRoot,workspaceRoot});
  assert.deepEqual(report.unsupportedImports.map(({importer,specifier})=>[importer,specifier]),[['project/main.mjs','@egret/engine/web/input']]);
  assert.doesNotMatch(JSON.stringify(report),/C:\/private/);
});

// Compile a native game against the same alias used by the offline build kit.
// Check both directions so a missing declaration or a type-only promise of a value fails.
test('TypeScript games can use exactly the session values exported by the native player', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'egret-native-session-types-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const session = await import('./native-play3d-session.mjs');
  const declaration = fileURLToPath(new URL('./native-play3d-session.d.ts', import.meta.url));
  const compiler = fileURLToPath(new URL('../../node_modules/typescript/bin/tsc', import.meta.url));
  const names = Object.keys(session).map(name => '  ' + JSON.stringify(name) + ': true,');
  await writeFile(path.join(directory, 'game.ts'), [
    "import * as session from '@egret/native-play3d-session';",
    'const settings: session.TemporalAA3D = session.createTemporalAA3D({sharpness: 0.3});',
    'settings.reset();',
    'const exportsInPlayer: Record<keyof typeof session, true> = {',
    ...names,
    '};'
  ].join('\n'));
  await writeFile(path.join(directory, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      strict: true, noEmit: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler',
      types: [], paths: {'@egret/native-play3d-session': [declaration]}
    },
    files: ['game.ts']
  }));
  await run(process.execPath, [compiler, '--project', directory, '--pretty', 'false']).catch(error => {
    assert.fail(error.stdout || error.stderr || error.message);
  });
});

function nativeExporters(project) {
  const esbuild=process.env.EGRET_PLAYER_ESBUILD;
  return {
    android:(out,reportOnly=false)=>exportProject(project,out,esbuild,{capabilityReport:reportOnly}),
    ios:(out,reportOnly=false)=>run(process.execPath,[fileURLToPath(new URL('../ios/prepare.mjs',import.meta.url)),
      '--project',project,'--out',out,'--esbuild',esbuild,...(reportOnly ? ['--capability-report'] : [])]),
    harmonyos:(out,reportOnly=false)=>run(process.execPath,[fileURLToPath(new URL('../harmonyos/prepare.mjs',import.meta.url)),
      '--project',project,'--out',out,'--esbuild',esbuild,...(reportOnly ? ['--capability-report'] : [])])
  };
}

test('Wind Pennant admits the portable World3D helper but game imports of its browser module stay blocked', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply pinned esbuild 0.28.2 for the exporter integration.'
}, async t => {
  const directory=await mkdtemp(path.join(os.tmpdir(),'egret-pennant-report-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const game=path.join(directory,'game');
  await run(process.execPath,[fileURLToPath(new URL('../examples/preview-game/prepare.mjs',import.meta.url)),game]);
  const descriptor=path.join(game,'project.json');
  const project=JSON.parse(await readFile(descriptor,'utf8'));
  const exporters=nativeExporters(game);
  for(const mode of ['diagnostic','required']){
    if(mode==='required')await writeFile(descriptor,JSON.stringify({...project,nativeCapabilities:{required:[]}}));
    for(const [target,exportGame] of Object.entries(exporters)){
      const out=path.join(directory,mode+'-'+target);
      await exportGame(out,mode==='diagnostic');
      const report=JSON.parse(await readFile(path.join(out,'native-capabilities.json'),'utf8'));
      assert.equal(report.profile.platform,target);
      assert.equal(report.mode,mode);
      assert.equal(report.admitted,true,JSON.stringify(report.unsupportedImports));
      assert.equal(report.unsupportedImportCount,0);
      assert.equal(report.potentialBrowserBundleCount,0);
      assert.deepEqual(report.unsupportedRequirements,[]);
    }
  }
  // Even an unused direct import must fail when the same module also arrives through the adapter.
  const module=fileURLToPath(new URL('../../packages/engine/dist/web/world3d/textureStreaming3D.js',import.meta.url));
  const entry=path.join(game,project.portableEntry);
  await writeFile(entry,await readFile(entry,'utf8')+'\nimport '+JSON.stringify(module)+';\n');
  for(const [target,exportGame] of Object.entries(exporters)){
    const out=path.join(directory,'direct-'+target);
    await assert.rejects(exportGame(out),/Native capability admission refused.*game\.mjs imports .*textureStreaming3D\.js/s);
    await assert.rejects(access(out),{code:'ENOENT'});
  }
});

// Actual esbuild graph and destination transaction, separate from device execution.
test('all three exporters admit the narrow native entry and enforce the same strict report', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply pinned esbuild 0.28.2 for the exporter integration.'
}, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'egret-native-report-'));
  t.after(() => rm(directory,{recursive:true,force:true}));
  const project=path.join(directory,'game');
  await mkdir(project);
  const descriptor={width:64,height:64,entry:'index.html',script:'main.mjs',assets:[],pages:[],nativeFrameRate:30};
  async function writeGame(source, required) {
    const data=required===undefined ? descriptor : {...descriptor,nativeCapabilities:{required}};
    await writeFile(path.join(project,'project.json'),JSON.stringify(data));
    await writeFile(path.join(project,'main.mjs'),source);
  }
  await writeFile(path.join(project,'index.html'),'<script src="game.js"></script>');
  const esbuild=process.env.EGRET_PLAYER_ESBUILD;
  const publicExport=nativeExporters(project);
  const goodSource=[
    "import {defineSharedGame} from '@egret/native-game';",
    "import {createPlay3DSession,createRegionHandoff3D,createTemporalAA3D} from '@egret/native-play3d-session';",
    "import {TextureStreamingSettings3D} from '@egret/native-world3d';",
    'export async function openGame() { return [defineSharedGame, createPlay3DSession, createRegionHandoff3D, createTemporalAA3D, new TextureStreamingSettings3D()]; }',
    'globalThis.fixture = openGame;'
  ].join('\n');
  const browserSource=[
    "import {play} from '@egret/engine/play';",
    'export async function openGame() { return play; }',
    'globalThis.fixture = openGame;'
  ].join('\n');
  await writeGame(goodSource,['ui','ui.text','host.textEditor']);
  for (const [target,exportGame] of Object.entries(publicExport)) {
    const out=path.join(directory,'admitted-'+target);
    await exportGame(out);
    const report=JSON.parse(await readFile(path.join(out,'native-capabilities.json'),'utf8'));
    assert.equal(report.mode,'required');
    assert.equal(report.profile.platform,target);
    assert.equal(report.admitted,true,JSON.stringify(report.unsupportedImports));
    assert.deepEqual(report.required,['host.textEditor','ui','ui.text']);
    if(target==='android')assert.equal(JSON.parse(await readFile(path.join(out,'project.json'),'utf8')).nativeFrameRate,30);
    else assert.equal(await readFile(path.join(out,target==='ios'?'frame-rate.txt':'entry/src/main/resources/rawfile/frame-rate.txt'),'utf8'),'30\n');
  }
  await writeGame(goodSource,['world3d','world3d.instancing','world3d.mixedMaterials']);
  for (const [target,exportGame] of Object.entries(publicExport)) {
    const out=path.join(directory,'mixed-'+target);
    await exportGame(out);
    const report=JSON.parse(await readFile(path.join(out,'native-capabilities.json'),'utf8'));
    assert.equal(report.admitted,true);
    assert.equal(report.profile.mixedMaterialsVersion,1);
    assert.deepEqual(report.required,['world3d','world3d.instancing','world3d.mixedMaterials']);
    if(target!=='android')assert.ok(!report.available.includes('world3d.transparent'));
  }
  // Portable display functions share the same runtime objects as the main engine.
  const displaySource=[
    "import {Sprite} from '@egret/engine';",
    "import {observeDisplay, enablePixelHit, setZIndex, getZIndex} from '@egret/engine/display';",
    'export function openGame() {',
    '  const sprite = new Sprite();',
    '  setZIndex(sprite, 3);',
    '  return [getZIndex(sprite), typeof observeDisplay, typeof enablePixelHit];',
    '}',
    'globalThis.fixture = openGame;'
  ].join('\n');
  await writeGame(displaySource,['ui']);
  for (const [target,exportGame] of Object.entries(publicExport)) {
    const out=path.join(directory,'display-'+target);
    await exportGame(out);
    const report=JSON.parse(await readFile(path.join(out,'native-capabilities.json'),'utf8'));
    assert.equal(report.mode,'required');
    assert.equal(report.admitted,true,target);
    assert.equal(report.unsupportedImportCount,0,target);
  }
  // Even an unused browser import alongside the portable entry must still fail before publication.
  await writeGame(displaySource+"\nimport '@egret/engine/web/input';",['ui']);
  for (const [target,exportGame] of Object.entries(publicExport)) {
    const out=path.join(directory,'display-browser-'+target);
    await assert.rejects(exportGame(out), /Native capability admission refused.*@egret\/engine\/web\/input/s);
    await assert.rejects(access(out),{code:'ENOENT'});
  }
  await writeGame(browserSource,['ui']);
  for (const [target,exportGame] of Object.entries(publicExport)) {
    const out=path.join(directory,'refused-'+target);
    await assert.rejects(exportGame(out), /Native capability admission refused.*@egret\/engine\/play/s);
    await assert.rejects(access(out),{code:'ENOENT'});
  }
  await writeGame(browserSource,undefined);
  const oldOut=path.join(directory,'legacy');
  // The existing exporter remains permissive by default and adds no report.
  await exportProject(project,oldOut,esbuild);
  await assert.rejects(access(path.join(oldOut,'native-capabilities.json')),{code:'ENOENT'});
  const reportOnly=path.join(directory,'report-only');
  await exportProject(project,reportOnly,esbuild,{capabilityReport:true});
  const legacy=JSON.parse(await readFile(path.join(reportOnly,'native-capabilities.json'),'utf8'));
  assert.equal(legacy.mode,'diagnostic');
  assert.equal(legacy.admitted,false);
  assert.ok(legacy.unsupportedImports.some(finding=>finding.specifier==='@egret/engine/play'));
  // The generated Gradle source carries the diagnostic through the actual app exporter.
  // Its dummy archive is never compiled or installed by this source-only test.
  const aar=path.join(directory,'fixture.aar');
  await writeFile(aar,'source generator fixture');
  const app=path.join(directory,'app');
  await run(process.execPath,[fileURLToPath(new URL('../android/player/create-app.mjs',import.meta.url)),
    '--project',project,'--out',app,'--esbuild',esbuild,'--aar',aar,'--id','org.egret.report','--capability-report']);
  const appReport=JSON.parse(await readFile(path.join(app,'src/main/assets/game/native-capabilities.json'),'utf8'));
  assert.deepEqual(appReport,legacy);
  await writeGame(goodSource,['network']);
  await assert.rejects(exportProject(project,path.join(directory,'no-network'),esbuild), /missing network/);
  await assert.rejects(access(path.join(directory,'no-network')),{code:'ENOENT'});
  const configured=path.join(directory,'network-configured');
  await exportProject(project,configured,esbuild,{networkEnabled:true});
  assert.equal(JSON.parse(await readFile(path.join(configured,'native-capabilities.json'),'utf8')).profile.networkEnabled,true);
  await writeGame(goodSource.replaceAll('createPlay3DSession','play3d'),['ui']);
  const bypass=path.join(directory,'browser-launcher-via-native-alias');
  await assert.rejects(exportProject(project,bypass,esbuild), /No matching export/);
  await assert.rejects(access(bypass),{code:'ENOENT'});
});


// The actual Android launcher must reach the very same portable entry selected
// by iOS and HarmonyOS. The legacy direct launcher is still valid without opt-in.
test('Android strict manifests cannot package an unrelated launcher instead of the declared portable entry', {
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply pinned esbuild 0.28.2 for Android entry validation.'
},async t=>{
  const project=await mkdtemp(path.join(os.tmpdir(),'egret-native-entry-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  const manifest={width:64,height:64,entry:'index.html',script:'main.mjs',portableEntry:'portable/shared.mjs',assets:[],pages:[],
    nativeCapabilities:{required:['ui']}};
  const save=()=>writeFile(path.join(project,'project.json'),JSON.stringify(manifest));
  await save();
  await writeFile(path.join(project,'index.html'),'<script src="game.js"></script>');
  for(const name of ['portable','other']) {
    await mkdir(path.join(project,name));
    await writeFile(path.join(project,name,'shared.mjs'),"export function openGame(){return globalThis.fixture;}");
  }
  const esbuild=process.env.EGRET_PLAYER_ESBUILD;
  const script=source=>writeFile(path.join(project,'main.mjs'),source);
  await script('globalThis.fixture = "old launcher";');
  const unrelated=path.join(project,'unrelated');
  await assert.rejects(exportProject(project,unrelated,esbuild),/Android.*main\.mjs.*portable\/shared\.mjs/);
  await assert.rejects(access(unrelated),{code:'ENOENT'});
  await script("import {openGame} from './other/shared.mjs'; globalThis.openGame = openGame;");
  const collision=path.join(project,'collision');
  await assert.rejects(exportProject(project,collision,esbuild),/Android.*main\.mjs.*portable\/shared\.mjs/);
  await assert.rejects(access(collision),{code:'ENOENT'});
  await script("import {openGame} from './portable/shared.mjs'; globalThis.openGame = openGame;");
  manifest.portableEntry='portable/Shared.mjs';
  await save();
  await assert.rejects(exportProject(project,path.join(project,'wrong-case'),esbuild),/Missing project file.*portable\/Shared\.mjs/);
  manifest.portableEntry='portable/shared.mjs';
  await save();
  const correct=path.join(project,'correct');
  await exportProject(project,correct,esbuild);
  const report=JSON.parse(await readFile(path.join(correct,'native-capabilities.json'),'utf8'));
  assert.deepEqual(report.androidEntry,{script:'main.mjs',portableEntry:'portable/shared.mjs',included:true});
  delete manifest.nativeCapabilities;
  await save();
  await script('globalThis.fixture = "legacy launcher";');
  await exportProject(project,path.join(project,'legacy-direct'),esbuild);
});


// An iOS shared game may bundle the same optional Spine runtime as other
// native hosts. Preserve its original licensing text in the prepared bundle.
test('iOS shared export carries the exact Spine notice only when its runtime is bundled',{
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply pinned esbuild 0.28.2 for the iOS bundle.'
},async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'egret-ios-spine-notice-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const project=path.join(directory,'game');
  await mkdir(project);
  await writeFile(path.join(project,'project.json'),JSON.stringify({script:'main.mjs',assets:[],nativeCapabilities:{required:['ui']}}));
  const notice='spine-core-4.3.13.LICENSE';
  const exportGame=out=>run(process.execPath,[fileURLToPath(new URL('../ios/prepare.mjs',import.meta.url)),
    '--project',project,'--out',out,'--esbuild',process.env.EGRET_PLAYER_ESBUILD]);
  await writeFile(path.join(project,'main.mjs'),'export function openGame(){return undefined;}');
  const plain=path.join(directory,'plain');
  await exportGame(plain);
  await assert.rejects(access(path.join(plain,notice)),{code:'ENOENT'});
  await writeFile(path.join(project,'main.mjs'),[
    "import {createSpineDisplay} from '@egret/spine';",
    "import {Skeleton} from '@esotericsoftware/spine-core';",
    'export function openGame(){return [createSpineDisplay,Skeleton];}'
  ].join('\n'));
  const spine=path.join(directory,'spine');
  await exportGame(spine);
  assert.deepEqual(await readFile(path.join(spine,notice)),await readFile(new URL('../../third-party/'+notice,import.meta.url)));
});

test('iOS exporter stages a canonical network profile only after explicit opt-in',{
  skip: !process.env.EGRET_PLAYER_ESBUILD && 'Supply pinned esbuild 0.28.2 for the iOS bundle.'
},async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'egret-ios-network-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const project=path.join(directory,'game'),profile=path.join(directory,'network.json');
  await mkdir(project);
  await writeFile(path.join(project,'project.json'),JSON.stringify({script:'main.mjs',assets:[],
    nativeCapabilities:{required:['network']}}));
  await writeFile(path.join(project,'main.mjs'),"import {createPlayerNetwork} from '@egret/native-player-network';\nexport function openGame(host){return createPlayerNetwork(host.host);}");
  const exportGame=(out,...args)=>run(process.execPath,[fileURLToPath(new URL('../ios/prepare.mjs',import.meta.url)),
    '--project',project,'--out',out,'--esbuild',process.env.EGRET_PLAYER_ESBUILD,...args]);
  const offline=path.join(directory,'denied');
  await assert.rejects(exportGame(offline),/Native capability admission refused.*network/s);
  await assert.rejects(access(offline),{code:'ENOENT'});
  const origins=['https://unit.example','wss://unit.example:444'];
  await writeFile(profile,JSON.stringify({schemaVersion:1,origins}));
  const enabled=path.join(directory,'enabled');
  await exportGame(enabled,'--network',profile);
  assert.deepEqual(JSON.parse(await readFile(path.join(enabled,'network-profile.json'),'utf8')),
    {schemaVersion:2,origins,webSocketRedirects:'reject'});
  const report=JSON.parse(await readFile(path.join(enabled,'native-capabilities.json'),'utf8'));
  assert.ok(report.admitted && report.available.includes('network') && report.profile.networkEnabled);
  await writeFile(profile,JSON.stringify({schemaVersion:2,origins:['http://unit.example'],webSocketRedirects:'reject'}));
  const invalid=path.join(directory,'invalid');
  await assert.rejects(exportGame(invalid,'--network',profile),/canonical HTTPS\/WSS origin/);
  await assert.rejects(access(invalid),{code:'ENOENT'});
});

test('each source exporter declares the new pair of capabilities for affine native clipping',()=>{
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['ui','ui.affineClip','ui.spineTintScreen','ui.groupErase'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);
    assert.equal(report.profile.projectFrameVersion,9);
    assert.equal(report.profile.projectTintVersion,2);
    assert.equal(report.profile.projectClipVersion,1);
  }
});

test('each source exporter admits a game that requires custom 2D shaders',()=>{
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const report=analyzeGameCapabilities({target,required:['ui','ui.customShader2D'],metafile:{inputs:{}}});
    assert.equal(report.admitted,true,target);
    assert.equal(report.profile.projectShaderVersion,1);
  }
});

test('source exporters negotiate layered World3D HUD separately and refuse incomplete declarations',()=>{
  const required=['world3d','world3d.composable','ui.staticLayers','ui.staticLayersWorldHud'];
  for(const target of ['android','ios','harmonyos','openharmony-api20']){
    const profile=required=>analyzeGameCapabilities({target,required,metafile:{inputs:{}}});
    assert.equal(profile(required).admitted,true,target);
    assert.equal(profile(required).profile.projectLayerVersion,2);
    assert.equal(profile(required.filter(id=>id!=='ui.staticLayersWorldHud')).admitted,false);
    assert.equal(profile(required.filter(id=>id!=='world3d.composable')).admitted,false);
  }
});
