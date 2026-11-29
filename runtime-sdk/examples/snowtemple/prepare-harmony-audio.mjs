// SPDX-License-Identifier: Apache-2.0
// Offline conversion for the actual SnowTemple dialogue. The Harmony PCM16-only
// host can use the same named-asset playback contract without a new runtime codec.
import {createHash} from 'node:crypto';
import {cp,lstat,mkdir,mkdtemp,readFile,realpath,rename,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {samePhysicalPath} from '../../../tools/lib/file-identity.mjs';

const SAMPLE_RATE=24000,MAX_FRAMES=SAMPLE_RATE*30;
export const DIALOGUE_IDS=Object.freeze(['lin-opening','lin-yard','lin-wave','lin-gate','lu-meet','lu-demand','lu-rage','lu-end']);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>JSON.stringify(value,null,2)+'\n';

export function encodeDialogueWave(samples) {
  if(!Array.isArray(samples) && !(samples instanceof Float32Array)) throw TypeError('Expected decoded dialogue samples');
  if(!samples.length || samples.length>MAX_FRAMES) throw RangeError('Unexpected dialogue duration');
  const bytes=Buffer.alloc(44+samples.length*2);
  bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(SAMPLE_RATE,24);bytes.writeUInt32LE(SAMPLE_RATE*2,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);
  bytes.write('data',36);bytes.writeUInt32LE(samples.length*2,40);
  let peak=0;
  for(let i=0;i<samples.length;i++) {
    const sample=samples[i];
    if(!Number.isFinite(sample)) throw TypeError('Invalid decoded dialogue sample');
    const clamped=Math.max(-1,Math.min(1,sample));
    const integer=Math.round(clamped<0?clamped*32768:clamped*32767);
    bytes.writeInt16LE(integer,44+i*2);peak=Math.max(peak,Math.abs(integer));
  }
  if(!peak)throw Error('Dialogue decode is silent');
  return {bytes,peak};
}

function within(owner,folder) {
  const relative=path.relative(owner,folder);
  return !relative || (!path.isAbsolute(relative) && relative!=='..' && !relative.startsWith('..'+path.sep));
}

export async function prepareDialoguePcm({source,target,decode,decoderVersion}) {
  const sourcePath=path.resolve(source),sourceState=await lstat(sourcePath);
  if(!sourceState.isDirectory()||sourceState.isSymbolicLink()) throw TypeError('Expected a regular prepared project');
  const owner=await realpath(sourcePath),output=path.resolve(target);
  if(within(owner,output))throw Error('Output must be outside the prepared game');
  try {await lstat(output);throw Error('Output must be a new directory');}
  catch(error) {if(error.code!=='ENOENT')throw error;}
  if(typeof decode!=='function'||typeof decoderVersion!=='string'||!decoderVersion.length)
    throw TypeError('Supply a dialogue decoder and version');
  async function file(name) {
    const location=path.join(owner,name),info=await lstat(location);
    if(!info.isFile()||info.isSymbolicLink()||!samePhysicalPath(location,await realpath(location)))
      throw Error('Non-regular prepared source: '+name);
    return readFile(location);
  }
  const manifest=JSON.parse(await file('project.json'));
  if(!Array.isArray(manifest.assets)||new Set(manifest.assets).size!==manifest.assets.length||
     !['full-scene.mjs','full-playtest.mjs'].includes(manifest.portableEntry)||manifest.orientation!=='landscape')
    throw Error('Expected a prepared SnowTemple full game');
  const lockBytes=await file('source-lock.json'),lock=JSON.parse(lockBytes);
  const catalog=JSON.parse(await file('audio/cues.json'));
  if(!catalog.cues||catalog.dialogueAssets||lock.version!==1||!lock.audio)
    throw Error('Expected the original prepared audio catalog and source lock');

  const input=[];
  for(const id of DIALOGUE_IDS) {
    const name='dialogue/'+id+'.mp3',derived='dialogue/'+id+'.wav';
    if(!manifest.assets.includes(name)||manifest.assets.includes(derived))throw Error('Unexpected dialogue asset: '+name);
    const bytes=await file(name);
    if(sha(bytes)!==(lock.audio['assets/'+name]??lock.audio[name]))throw Error('Dialogue source lock differs: '+name);
    input.push({id,name,bytes});
  }
  // The existing full preparer copies this same shared driver. A stale exported
  // game needs to be prepared again, rather than applying text replacements.
  if(!(await file('full-audio-driver.mjs')).equals(await readFile(new URL('./full-audio.mjs',import.meta.url))))
    throw Error('Prepare the game with the current shared full-audio driver first');
  if(manifest.assets.includes('dialogue/pcm-provenance.json'))throw Error('Unexpected derived audio receipt');
  await mkdir(path.dirname(output),{recursive:true});
  const parent=await realpath(path.dirname(output));
  if(within(owner,parent))throw Error('Output must be outside the prepared game');
  const stage=await mkdtemp(path.join(parent,'.egret-snowtemple-pcm-'));
  try {
    const localDirs=new Set(['.git','.sign','.idea','.hvigor','node_modules','dist','build','target']);
    await cp(owner,stage,{recursive:true,force:false,filter:async name=>{
      const parts=path.relative(owner,name).split(path.sep);
      if(parts.some(part=>localDirs.has(part)))return false;
      if(/\.(?:p12|pfx|pem|cer|crt|key|p7b|hap|app)$/i.test(name))return false;
      const info=await lstat(name);
      if(info.isSymbolicLink()||(!info.isDirectory()&&!info.isFile()))throw Error('Unexpected prepared input');
      return true;
    }});
    const derived=[],dialogueAssets={};
    for(const {id,name,bytes} of input) {
      const samples=await decode(bytes);
      const {bytes:wav,peak}=encodeDialogueWave(samples);
      const outputPath='dialogue/'+id+'.wav';
      await writeFile(path.join(stage,outputPath),wav,{flag:'wx'});
      derived.push({id,original:name,originalBytes:bytes.length,originalSha256:sha(bytes),
        output:outputPath,outputBytes:wav.length,outputSha256:sha(wav),
        sampleRate:SAMPLE_RATE,channels:1,frames:samples.length,maxSample:peak});
      dialogueAssets[id]=outputPath;
      manifest.assets.push(outputPath);
    }
    // Keep the original samples and cue offsets of all other assets intact.
    await writeFile(path.join(stage,'audio/cues.json'),json({...catalog,dialogueAssets}));
    const receipt={schema:1,algorithm:'Chromium OfflineAudioContext 24 kHz mono decode; quantize to signed PCM16 RIFF',
      browserVersion:decoderVersion,sourceLockSha256:sha(lockBytes),originalAssetsRetained:true,derived};
    manifest.assets.push('dialogue/pcm-provenance.json');
    await writeFile(path.join(stage,'dialogue/pcm-provenance.json'),json(receipt),{flag:'wx'});
    await writeFile(path.join(stage,'project.json'),json(manifest));
    await rename(stage,output);
    return receipt;
  } finally {
    // The only recursive cleanup is the unique sibling staging directory.
    if(path.dirname(stage)===parent && path.basename(stage).startsWith('.egret-snowtemple-pcm-'))
      await rm(stage,{recursive:true,force:true});
  }
}

async function main(args) {
  const {positionals,values}=parseArgs({args,allowPositionals:true,options:{
    playwright:{type:'string'},browser:{type:'string'}
  }});
  if(positionals.length!==2||!values.playwright||!values.browser)
    throw Error('Usage: node prepare-harmony-audio.mjs <prepared SnowTemple directory> <new output> --playwright <module-directory> --browser <Chromium executable>');
  const {chromium}=createRequire(import.meta.url)(path.resolve(values.playwright));
  const browser=await chromium.launch({executablePath:path.resolve(values.browser),headless:true});
  try {
    const page=await browser.newPage();
    // This is a local decode, with no page navigation, uploads or external service.
    const decode=bytes=>page.evaluate(async data=>{
      const decoder=new OfflineAudioContext(1,1,24000);
      const sound=await decoder.decodeAudioData(new Uint8Array(data).buffer);
      if(sound.sampleRate!==24000||sound.numberOfChannels!==1||sound.length<1||sound.length>24000*30)
        throw Error('Unexpected SnowTemple dialogue decode');
      return Array.from(sound.getChannelData(0));
    },Array.from(bytes));
    console.log(json(await prepareDialoguePcm({source:positionals[0],target:positionals[1],
      decode,decoderVersion:browser.version()})).trimEnd());
  } finally {await browser.close();}
}
if(process.argv[1]&&samePhysicalPath(path.resolve(process.argv[1]),fileURLToPath(import.meta.url)))
  await main(process.argv.slice(2));
