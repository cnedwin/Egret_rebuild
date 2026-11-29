// SPDX-License-Identifier: Apache-2.0
// Exercise the production iOS packet encoder with the prepared game, a file asset port and a
// controlled glyph rasterizer. Physical glyph shapes, compositing and sound need device results.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {loadCheckedBot} from './check-full-modules.mjs';
import {workspaceModules} from '../../../tools/pack-single-file.mjs';
import {createIntentDriver,tapFullButton} from './full-test-driver.mjs';

const [directory,bundler,mode,receiptFile]=process.argv.slice(2);
const qa=mode==='--qa-receipt',upstream=qa?undefined:mode;
if(!directory || !bundler || (qa?!receiptFile:receiptFile!==undefined) || process.argv.length>6)
  throw Error('Usage: node full-scene-check.mjs <project> <esbuild> [<pinned-SnowTemple> | --qa-receipt <new-file>]');
const root=fileURLToPath(new URL('../../../',import.meta.url)),project=path.resolve(directory);
const modules=workspaceModules(root),esbuild=createRequire(import.meta.url)(path.resolve(bundler));
const imports=[['createIosScene',path.join(root,'runtime-sdk/ios/scene.mjs')]];
if(qa) {
  const manifest=JSON.parse(await readFile(path.join(project,'project.json'),'utf8'));
  assert.equal(manifest.portableEntry,'full-playtest.mjs','The full QA project is required');
  imports.push(['openGame',path.join(project,manifest.portableEntry)]);
} else {
  imports.push(['openFullScene',path.join(project,'full-scene.mjs')],['createFullGame',path.join(project,'full-game.mjs')],
    ['createFullAudio',path.join(project,'full-audio.mjs')]);
}
const source=imports.map(([name,file])=>'export { '+name+' } from '+JSON.stringify(file)+';').join('\n');
const bundle=await esbuild.build({stdin:{contents:source,resolveDir:root},write:false,bundle:true,platform:'node',format:'esm',
  plugins:[{name:'full-game-workspace',setup(build){
    build.onResolve({filter:/^@egret\/native-world3d$/},()=>({path:path.join(root,'runtime-sdk/project/portable-world3d.mjs')}));
    build.onResolve({filter:/^(@egret\/|#)/},({path:name})=>({path:modules.get(name)}));
  }}]});
const folder=await mkdtemp(path.join(tmpdir(),'egret-full-scene-check-'));
try {
  const file=path.join(folder,'scene.mjs');await writeFile(file,bundle.outputFiles[0].contents);
  const {createIosScene,openGame,openFullScene,createFullGame,createFullAudio}=await import(pathToFileURL(file));
  const assets={
    async readBytes(name){return new Uint8Array(await readFile(path.join(project,name)));},
    async *readChunks(name,signal){const b=await this.readBytes(name);for(let i=0;i<b.length;i+=65536){signal?.throwIfAborted();yield b.subarray(i,i+65536);}}
  };
  const uploads=new Set(),saved=new Map();let campaign, rasterized='';
  const port={upload(slot){uploads.add(slot);return true;},release(slot){uploads.delete(slot);return true;},
    saveRead(key){return JSON.stringify({value:saved.get(key)??null});},saveWrite(key,value){saved.set(key,value);return true;},saveRemove(key){saved.delete(key);return true;},
    rasterizeGlyphs(text,cell,size,buffer){
      rasterized+=text;const chars=[...text],cols=Math.min(32,chars.length),width=cols*cell;
      const pixels=new Uint8Array(buffer),n=width*cell*Math.ceil(chars.length/cols);
      for(const [i,c] of chars.entries()){
        pixels[(Math.floor(i/cols)*cell+8)*width+i%cols*cell+4]=255;
        pixels[n+i]=c.charCodeAt(0)>127?size:Math.ceil(size*0.65);
      }return true;
    }};
  const scene=createIosScene(port,async host=>{
    const local={...host,assets};
    if(qa)return openGame(local);
    campaign=createFullGame({storage:host.storage,seed:1});
    return openFullScene(local,campaign,await createFullAudio(local));
  });
  let last=-1, epoch=1, wires=0;
  function draw() {
    const n=last+1,bytes=Buffer.from(scene.frame(n,epoch,last)),draws=bytes.readUInt32LE(16)&65535;
    assert.equal(bytes.readUInt32LE(),0x37443345);assert.ok(draws>0);
    const count=bytes.readUInt32LE(168);let uploaded=0;
    for(let i=0;i<count;i++){
      const batch=Buffer.from(scene.worldGeometryBatch(epoch,n,i)); assert.ok(batch.length<=2*1024*1024);
      uploaded+=batch.length;
    }
    last=n;wires++;return {draws,count,uploaded};
  }
  const start=performance.now();
  assert.deepEqual(await scene.start(),{width:768,height:432});assert.equal(scene.publish(),true);
  for(const instruction of ['红色预警不可挡，闪避离开范围。','现在出枪可接回马枪。'])
    assert.ok([...instruction].every(character=>rasterized.includes(character)), 'Missing native tutorial glyph: '+instruction);
  async function checkRoute() {
    const key='snow-temple-device-playtest';
    let lastRaw, receipt;
    try {
      // Only the prepared QA entry drives input, advances rules, and writes the v2 receipt.
      // Verify each real encoded frame and retrieve all of its mesh batches.
      while(wires<120000) {
        draw();
        const raw=saved.get(key);
        if(raw===undefined || raw===lastRaw)continue;
        lastRaw=raw;receipt=JSON.parse(raw);
        if(receipt.status==='passed' || receipt.status==='failed')break;
      }
    } finally {
      const raw=saved.get(key);
      if(raw!==undefined)await writeFile(receiptFile,raw+'\n',{flag:'wx'});
    }
    assert.equal(receipt?.status,'passed',receipt?.error??'The controlled diagnostic route did not finish');
    assert.equal(receipt.sceneCaptures,wires);
    execFileSync(process.execPath,[fileURLToPath(new URL('./check-full-playtest.mjs',import.meta.url)),receiptFile],
      {stdio:'inherit'});
    return {schemaVersion:receipt.schemaVersion,frames:wires,playFrames:receipt.playFrames,milestones:receipt.milestones.length};
  }
  async function checkProduction() {
    assert.ok([...campaign.model().title].every(c=>rasterized.includes(c)));
    assert.equal(campaign.model().title,'风雪山神庙');const title=draw();
    for(const type of ['down','up'])scene.touch(type,1,196,216,768,432);
    const road=draw();assert.equal(campaign.game.stage,'road');const t=campaign.game.time;
    scene.frame(last,epoch,last-1);assert.equal(campaign.game.time,t);
    scene.pause();scene.resume();epoch++;last=-1;assert.equal(scene.publish(),true);
    const rebuilt=draw();assert.ok(rebuilt.uploaded>0);
    const ready=performance.now();
    for(let i=0;i<60;i++)draw();
    assert.ok(campaign.game.time>t);
    const duration=performance.now()-ready;
    const progression=[];
    if(upstream) {
      const {createBot}=await loadCheckedBot(upstream,project);
      const input={
        get game(){return campaign.game;},get screen(){return campaign.screen;},model:()=>campaign.model(),
        input(e){scene.touch(e.type,e.id,e.x,e.y,768,432);}
      };
      const milestones=new Set();
      function play(mode) {
        const player=createIntentDriver(input,createBot());
        for(let i=0;i<150000&&campaign.screen==='play';i++){
          const game=campaign.game;
          player.input();const native=draw();
          const phase=mode==='yard'?'wave'+game.wave:game.stage==='boss'?'boss'+game.boss.phase:game.stage;
          const key=mode+':'+phase;
          if(!milestones.has(key)){milestones.add(key);progression.push({phase:key,draws:native.draws,tick:i});}
        }
        player.release();assert.equal(campaign.screen,'result');
        return draw();
      }
      play('chapter');
      for(const phase of ['road','yard','gate','boss1','boss2','done'])assert.ok(milestones.has('chapter:'+phase),phase);
      tapFullButton(input,'title');draw();tapFullButton(input,'yard');draw();
      play('yard');assert.ok(milestones.has('yard:wave8'));
    }
    return {title,road,rebuilt,frames:wires,openAndRecoveryMs:Math.round(ready-start),steady60Ms:Math.round(duration),progression};
  }
  const summary=qa?await checkRoute():await checkProduction();
  assert.ok(uploads.size>=15);
  assert.deepEqual(await scene.close(),{releases:1});
  assert.throws(()=>scene.frame(99,epoch,last),/unavailable/);
  console.log(JSON.stringify({result:'pass',...summary}));
} finally {await rm(folder,{recursive:true,force:true});}
