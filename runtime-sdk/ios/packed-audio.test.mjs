// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {deflateRawSync} from 'node:zlib';
import {packAudio,packOgg,readsOgg} from './packed-audio.mjs';
import {stageIosAssets} from './prepare-media.mjs';

function wave(channels, rate, frames, noise = false) {
  const stride = channels * 2;
  const bytes = Buffer.alloc(44 + frames * stride);
  bytes.write('RIFF',0);
  bytes.writeUInt32LE(bytes.length-8,4);
  bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20);
  bytes.writeUInt16LE(channels,22);
  bytes.writeUInt32LE(rate,24);
  bytes.writeUInt32LE(rate*stride,28);
  bytes.writeUInt16LE(stride,32);
  bytes.writeUInt16LE(16,34);
  bytes.write('data',36);
  bytes.writeUInt32LE(bytes.length-44,40);
  let seed = 1103;
  for (let i=0;i<frames*channels;i++) {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    const tone = Math.round(27000*Math.sin(i*(i%channels ? 0.07 : 0.11)));
    bytes.writeInt16LE(noise ? (seed>>>16)-32768 : tone,44+i*2);
  }
  return bytes;
}

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(),'egret audio '));
  t.after(() => rm(dir,{recursive:true,force:true}));
  return dir;
}

test('noncanonical WAV, arbitrary data and unprofitable compression leave the staged bytes alone', async t => {
  const dir = await fixture(t), target = path.join(dir,'asset.data');
  const extensible = wave(1,22050,5000);
  extensible.writeUInt16LE(0xfffe,20);
  const float = wave(1,22050,5000);
  float.writeUInt16LE(3,20);
  const malformed = wave(2,48000,5000);
  malformed.writeUInt16LE(2,32);
  const extra = Buffer.concat([wave(1,44100,5000),Buffer.from('JUNK0000')]);
  extra.writeUInt32LE(extra.length-8,4);
  for (const data of [Buffer.alloc(512),extensible,float,malformed,extra,wave(1,22050,2),
    wave(1,7999,4096),wave(2,48000,32768,true)]) {
    await writeFile(target,data);
    assert.equal(await packAudio(target),undefined);
    assert.deepEqual(await readFile(target),data);
  }
  assert.deepEqual(await readdir(dir),['asset.data']);
});

test('ALAC assets preserve every WAV byte, native seeks, stream boundaries and physical identity',
  {skip:process.platform!=='darwin'}, async t => {
    const dir = await fixture(t), check = path.join(dir,'audio-check');
    execFileSync('xcrun',['--sdk','macosx','clang','-Wall','-Wextra','-Werror','-O2','-fobjc-arc',
      '-framework','Foundation','-framework','AVFoundation','test-packed-audio.m','app/AssetReads.m','-o',check],
      {cwd:import.meta.dirname});
    const source = path.join(dir,'source.wav'), damaged = path.join(dir,'bad.data');
    for (const input of [wave(1,22050,28665),wave(2,48000,70001)]) {
      await writeFile(source,input);
      const bundle=path.join(dir,'audio-'+input.length);
      await mkdir(bundle);
      const credit=await stageIosAssets(bundle,['cue.wav','copy.wav'].map(name=>({name,source})),true);
      const manifest=JSON.parse(await readFile(path.join(bundle,'assets.json')));
      const cue=manifest['cue.wav'];
      assert.equal(cue.sha256,createHash('sha256').update(input).digest('hex'));
      assert.deepEqual(cue,manifest['copy.wav']);
      const packed=await readFile(path.join(bundle,cue.resource));
      assert.equal(credit,deflateRawSync(input).length-deflateRawSync(packed).length);
      assert.deepEqual((await readdir(bundle)).sort(),[cue.resource,'assets.json']);
      execFileSync(check,[source,path.join(bundle,cue.resource),cue.storedSha256]);
      let previous;
      for (const name of ['clip.data','duplicate.data']) {
        const target = path.join(dir,name);
        await writeFile(target,input);
        const meta = await packAudio(target), bytes = await readFile(target);
        assert.ok(bytes.length<input.length);
        assert.deepEqual(meta,{codec:'alac-caf-v1',storedBytes:bytes.length,
          storedSha256:createHash('sha256').update(bytes).digest('hex')});
        if (previous) assert.deepEqual(bytes,previous);
        previous = bytes;
        const invalid = Buffer.from(bytes);
        invalid.fill(0,0,8);
        await writeFile(damaged,invalid);
        execFileSync(check,[source,target,meta.storedSha256,damaged]);
      }
      assert.deepEqual(await readFile(source),input);
    }
    assert.ok((await readdir(dir)).every(name=>!name.startsWith('.audio-')));
  });

const music=path.resolve(import.meta.dirname,'../../Wing/games/fogharbor-lamplighter/assets/bgm-berth.ogg');
test('an Ogg file is packed as AAC of the same length to the sample, and stays as it is where it cannot be read',
  {skip:!readsOgg(music) && 'this system does not read Ogg'}, async t => {
    const dir = await fixture(t), bundle = path.join(dir,'bundle'), broken = path.join(dir,'broken.ogg');
    await mkdir(bundle);
    await writeFile(broken,'OggS and vorbis');
    await stageIosAssets(bundle,[{name:'berth.ogg',source:music},{name:'broken.ogg',source:broken}]);
    const manifest = JSON.parse(await readFile(path.join(bundle,'assets.json')));
    const entry = manifest['berth.ogg'], ogg = await readFile(music), aac = await readFile(path.join(bundle,entry.resource));
    // A player of an earlier version reads the entry too, for it describes the file as it is.
    assert.deepEqual(entry,{resource:'asset-'+entry.sha256+'.data',bytes:aac.length,
      sha256:createHash('sha256').update(aac).digest('hex')});
    assert.equal(aac.toString('latin1',4,8),'ftyp');
    const frames = Number(ogg.readBigInt64LE(ogg.lastIndexOf('OggS')+6));
    assert.equal(parseInt(/iTunSMPB[^]{16} \w{8} \w{8} \w{8} (\w{16}) /.exec(aac.toString('latin1'))[1],16),frames);
    assert.equal(await readFile(path.join(bundle,manifest['broken.ogg'].resource),'utf8'),'OggS and vorbis');
    assert.equal(await packOgg(path.join(bundle,manifest['broken.ogg'].resource)),false);
    assert.equal((await readdir(bundle)).length,3);
  });
