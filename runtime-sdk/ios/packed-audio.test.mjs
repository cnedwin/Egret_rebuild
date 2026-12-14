// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {deflateRawSync} from 'node:zlib';
import {packAudio} from './packed-audio.mjs';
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
