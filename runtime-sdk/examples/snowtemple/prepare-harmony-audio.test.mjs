// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import {encodeDialogueWave,prepareDialoguePcm,DIALOGUE_IDS} from './prepare-harmony-audio.mjs';
import {createFullAudio} from './full-audio.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const put=(directory,name,value)=>writeFile(path.join(directory,name),value);
const json=value=>JSON.stringify(value,null,2)+'\n';
async function fixture(t) {
  const root=await mkdtemp(path.join(tmpdir(),'egret-dialogue-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source=path.join(root,'original'),target=path.join(root,'export');
  await mkdir(path.join(source,'dialogue'),{recursive:true});
  await mkdir(path.join(source,'audio'));
  const audio={},assets=[];
  for(const id of DIALOGUE_IDS) {
    const name='dialogue/'+id+'.mp3',raw=Buffer.from('fictional fixture '+id);
    await put(source,name,raw); audio['assets/'+name]=sha(raw);assets.push(name);
  }
  await put(source,'project.json',json({portableEntry:'full-scene.mjs',orientation:'landscape',assets:['audio/cues.json',...assets]}));
  await put(source,'source-lock.json',json({version:1,audio}));
  await put(source,'audio/cues.json',json({cues:{short:['foley',2,1]},sampleRate:22050}));
  // A freshly prepared full project copies the shared adapter to this name.
  await put(source,'full-audio-driver.mjs',await readFile(new URL('./full-audio.mjs',import.meta.url)));
  return {root,source,target,assets};
}
const decoder=async()=>[-0.5,0,0.5];

test('PCM output is bounded, little-endian signed 24 kHz mono RIFF',()=>{
  const {bytes,peak}=encodeDialogueWave([-1.2,0,0.5,1.2]);
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.readUInt32LE(4),bytes.length-8);
  assert.equal(bytes.toString('ascii',8,16),'WAVEfmt ');
  assert.equal(bytes.readUInt16LE(20),1);assert.equal(bytes.readUInt16LE(22),1);
  assert.equal(bytes.readUInt32LE(24),24000);assert.equal(bytes.readUInt32LE(28),48000);
  assert.equal(bytes.readUInt16LE(34),16);assert.equal(bytes.readUInt32LE(40),8);
  assert.deepEqual([44,46,48,50].map(i=>bytes.readInt16LE(i)),[-32768,0,16384,32767]);
  assert.equal(peak,32768);
  for(const bad of [[], [NaN], [Infinity], [0,0], {length:720001}])
    assert.throws(()=>encodeDialogueWave(bad));
});

test('authenticated originals remain unchanged; the new manifest contains the derived paths and receipt',async t=>{
  const {source,target,assets}=await fixture(t);
  const receipt=await prepareDialoguePcm({source,target,decode:decoder,decoderVersion:'synthetic PCM fixture'});
  assert.equal(receipt.derived.length,8);
  const original=JSON.parse(await readFile(path.join(source,'project.json'),'utf8'));
  const result=JSON.parse(await readFile(path.join(target,'project.json'),'utf8'));
  const catalog=JSON.parse(await readFile(path.join(target,'audio/cues.json'),'utf8'));
  assert.equal(result.portableEntry,original.portableEntry);
  assert.equal(result.orientation,original.orientation);
  assert.deepEqual(catalog.cues,{short:['foley',2,1]});
  assert.equal(catalog.sampleRate,22050);
  assert.ok(result.assets.includes('dialogue/pcm-provenance.json'));
  for(const record of receipt.derived) {
    assert.ok(assets.includes(record.original));
    assert.ok(result.assets.includes(record.original));
    assert.ok(result.assets.includes(record.output));
    assert.equal(catalog.dialogueAssets[record.id],record.output);
    const originalCopy=await readFile(path.join(target,record.original));
    assert.equal(record.originalSha256,sha(originalCopy));
    assert.equal(record.originalSha256,sha(await readFile(path.join(source,record.original))));
    assert.equal(record.outputSha256,sha(await readFile(path.join(target,record.output))));
    assert.equal(record.frames,3);
  }
  assert.deepEqual(JSON.parse(await readFile(path.join(target,'dialogue/pcm-provenance.json'),'utf8')),receipt);
  assert.equal(JSON.parse(await readFile(path.join(source,'audio/cues.json'),'utf8')).dialogueAssets,undefined);
  await assert.rejects(prepareDialoguePcm({source,target,decode:decoder,decoderVersion:'fixture'}),/new directory/);
});

test('a changed original or outdated shared driver aborts without publishing an output',async t=>{
  const {root,source,target}=await fixture(t);
  await put(source,'dialogue/lin-opening.mp3','changed original');
  await assert.rejects(prepareDialoguePcm({source,target,decode:decoder,decoderVersion:'fixture'}),/source lock differs/);
  await assert.rejects(readFile(path.join(target,'project.json')),{code:'ENOENT'});
  await put(source,'dialogue/lin-opening.mp3','fictional fixture lin-opening');
  await put(source,'full-audio-driver.mjs','// old adapter');
  await assert.rejects(prepareDialoguePcm({source,target,decode:decoder,decoderVersion:'fixture'}),/shared full-audio driver/);
  await assert.rejects(readFile(path.join(target,'project.json')),{code:'ENOENT'});
  await assert.rejects(prepareDialoguePcm({source,target:path.join(source,'nested'),decode:decoder,decoderVersion:'fixture'}),/outside/);
});

test('all eight prepared speech paths select WAV; the old catalog still selects MP3',async()=>{
  const ids=DIALOGUE_IDS;
  const paths=Object.fromEntries(ids.map(id=>[id,'dialogue/'+id+'.wav']));
  let calls=[];
  const audio={play(name,options){calls.push({name,options});return calls.length;},gain:()=>true,stop:()=>true,alive:()=>true,master:()=>true};
  const host=catalog=>({audio,assets:{readText:async()=>json(catalog)}});
  for(const [catalog,extension] of [[{cues:{},dialogueAssets:paths},'wav'],[{cues:{}},'mp3']]) {
    calls=[];
    const mixer=await createFullAudio(host(catalog),{SCENES:{road:['road','wind']},forEvent:()=>undefined});
    mixer.start();
    for(const id of ids) {
      assert.equal(mixer.speak(id),true);
      assert.equal(calls.at(-1).name,'dialogue/'+id+'.'+extension);
      assert.equal(calls.at(-1).options.first,0);
      assert.equal(calls.at(-1).options.count,0);
    }
    assert.equal(mixer.speak('../unlisted'),false);
    mixer.close();
  }
});
