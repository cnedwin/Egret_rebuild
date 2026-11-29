// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const pinned = {
  'src/sound.mjs':'6b1c2a6a4e94eb56f9b17bc5be3091a506f15f41b972e6dc124c8588994f4624',
  'src/foley.mjs':'160d9631ed0de2c707fb5952307caacb226cc68396d15b4d3e52fd38dd6d78a9',
  'tools/compose-score.py':'62b361399f5a6373e26cc764ade1512da18dbeb5582d72bfd5a28e875f216828'
};
// All explicit playback rates used by the pinned campaign. Runtime voice
// offsets select these pre-rendered versions without extending host.audio.
const rates = {
  clap:[1,1.9],smallGong:[1,1.2,0.89],gong:[1,0.9,0.82,0.84],
  drum:[1,0.5,0.6,0.84],swish:[1,1.04,0.9,0.78,1.1,1.7,1.5,1.3,0.7,0.8,1.2],
  whirl:[1,1.13,0.8,0.7,1.6,0.55,1.2,1.7],tap:[1,1.18,1.8,0.6,0.66,1.5,0.5,1.4],
  smash:[1,0.9],parry:[1,0.88,1.25,0.83],guard:[1,0.72],land:[1,0.82,0.86],
  ember:[1,1.12],magic:[1,0.9]
};
const SCORE_RATE=16000, FOLEY_RATE=32000, ASSET_LIMIT=16*1024*1024, CACHE_LIMIT=24*1024*1024;
const SCORE_NAMES={act1:'act1-gate',act2:'act2-orchard',act3:'act3-furnace'};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

export function readPcm16(bytes, rate, channels) {
  const input=Buffer.from(bytes);
  if(input.length<44||input.toString('ascii',0,4)!=='RIFF'||input.toString('ascii',8,12)!=='WAVE'||
    input.readUInt32LE(4)+8!==input.length) throw Error('Invalid original WAV master');
  let format,data;
  for(let offset=12;offset<input.length;){
    if(offset+8>input.length)throw Error('Incomplete WAV chunk');
    const name=input.toString('ascii',offset,offset+4),size=input.readUInt32LE(offset+4);
    const start=offset+8,end=start+size;
    if(end>input.length)throw Error('Incomplete WAV chunk bytes');
    if(name==='fmt '){
      if(format||size<16)throw Error('Invalid WAV format');
      format=input.subarray(start,end);
    }else if(name==='data'){
      if(data)throw Error('Duplicate WAV data');
      data=input.subarray(start,end);
    }
    offset=end+(size&1);
  }
  if(!format||!data||format.readUInt16LE(0)!==1||format.readUInt16LE(2)!==channels||
    format.readUInt32LE(4)!==rate||format.readUInt32LE(8)!==rate*channels*2||
    format.readUInt16LE(12)!==channels*2||format.readUInt16LE(14)!==16||data.length%(channels*2)!==0)
    throw Error('Unexpected original PCM16 parameters');
  const samples=new Int16Array(data.length/2);
  for(let i=0;i<samples.length;i++)samples[i]=data.readInt16LE(i*2);
  return samples;
}
function wav(samples,rate,channels) {
  if(samples.length%channels!==0)throw Error('Invalid PCM frames');
  const bytes=Buffer.alloc(44+samples.length*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(channels,22);
  bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*channels*2,28);
  bytes.writeUInt16LE(channels*2,32);bytes.writeUInt16LE(16,34);
  bytes.write('data',36);bytes.writeUInt32LE(samples.length*2,40);
  for(let i=0;i<samples.length;i++)bytes.writeInt16LE(samples[i],44+i*2);
  return bytes;
}
function gcd(a,b){while(b){const remainder=a%b;a=b;b=remainder;}return a;}
const sinc=value=>Math.abs(value)<1e-12?1:Math.sin(Math.PI*value)/(Math.PI*value);
// Band-limited resampling with reusable fractional-phase coefficients. Score
// loops use periodic edge samples; short effects are padded with silence.
export function renderRate(input,channels,numerator,denominator,loop=false) {
  const common=gcd(numerator,denominator);numerator/=common;denominator/=common;
  if(numerator===denominator)return input.slice();
  const frames=input.length/channels;
  const output=new Int16Array(Math.max(1,Math.round(frames*denominator/numerator))*channels);
  const radius=16,taps=radius*2,cutoff=Math.min(1,denominator/numerator)*0.95;
  const filters=Array.from({length:denominator},(_,phase)=>{
    const fraction=phase/denominator;
    const values=Float64Array.from({length:taps},(_,tap)=>{
      const offset=tap-radius+1-fraction;
      return Math.abs(offset)>=radius?0:cutoff*sinc(offset*cutoff)*(0.5+0.5*Math.cos(Math.PI*offset/radius));
    });
    const sum=values.reduce((a,b)=>a+b,0);
    return values.map(v=>v/sum);
  });
  for(let frame=0;frame<output.length/channels;frame++){
    const position=frame*numerator,center=Math.floor(position/denominator),weights=filters[position%denominator];
    for(let channel=0;channel<channels;channel++){
      let value=0;
      for(let tap=0;tap<taps;tap++){
        let source=center+tap-radius+1;
        if(source<0||source>=frames){
          if(!loop)continue;
          source=((source%frames)+frames)%frames;
        }
        value+=input[source*channels+channel]*weights[tap];
      }
      output[frame*channels+channel]=Math.max(-32768,Math.min(32767,Math.round(value)));
    }
  }
  return output;
}

export async function prepareLanternAudio(source,game,work,python) {
  for(const [file,expected] of Object.entries(pinned))
    if(hash(await readFile(path.join(source,file)))!==expected)throw Error('Pinned audio input differs: '+file);
  const {createFoley}=await import(pathToFileURL(path.join(source,'src/foley.mjs')).href);
  const foley=createFoley(),cueData={},parts=[];
  let frames=0;
  for(const [name,takes] of Object.entries(foley)){
    const originals=takes.map(take=>readPcm16(take,FOLEY_RATE,1));
    cueData[name]=(rates[name]??[1]).map(rate=>({rate,takes:originals.map(original=>{
      const samples=renderRate(original,1,Math.round(rate*100),100);
      const first=frames;frames+=samples.length;parts.push(samples);
      return {first,count:samples.length};
    })}));
  }
  if(Object.keys(cueData).length!==19||frames*2+44>ASSET_LIMIT)throw Error('Unexpected portable Foley budget');
  const bank=new Int16Array(frames);
  let offset=0;for(const part of parts){bank.set(part,offset);offset+=part.length;}
  const files=[],measurements={};
  async function publish(file,bytes){
    if(bytes.length>ASSET_LIMIT)throw Error('Portable audio exceeds the native asset budget: '+file);
    await writeFile(path.join(game,file),bytes);
    files.push(file);measurements[file]={bytes:bytes.length,sha256:hash(bytes)};
  }
  const foleyFile='assets/lantern-foley.wav';
  await publish(foleyFile,wav(bank,FOLEY_RATE,1));
  // The source generator can render WAV masters without FFmpeg. Keeping its
  // original notes/seeds avoids substituting unrelated music for the game.
  const masterDir=path.join(work,'score-masters');
  execFileSync(python,[path.join(source,'tools/compose-score.py'),masterDir],{stdio:'inherit'});
  const scoreReceipt=JSON.parse(await readFile(path.join(masterDir,'receipt.json'),'utf8'));
  const scores={};
  const sizes=[];
  for(const [act,name] of Object.entries(SCORE_NAMES)){
    const pcm=readPcm16(await readFile(path.join(masterDir,'master',name+'.wav')),44100,2);
    const original=scoreReceipt.find(entry=>entry.cue===name);
    if(original?.frames!==pcm.length/2)throw Error('Score master length differs from receipt');
    const samples=renderRate(pcm,2,44100,SCORE_RATE,true);
    const file='assets/'+name+'-portable.wav';
    await publish(file,wav(samples,SCORE_RATE,2));
    scores[act]={file,rate:SCORE_RATE,frames:samples.length/2};
    sizes.push(samples.length*2);
  }
  sizes.sort((a,b)=>b-a);
  if(bank.length*2+sizes[0]+sizes[1]>CACHE_LIMIT)throw Error('Two score decks and Foley exceed the native cache');
  const catalogFile='assets/lantern-audio.json';
  const catalog={schemaVersion:1,foley:foleyFile,foleyFrames:frames,foleyRate:FOLEY_RATE,cues:cueData,scores};
  await publish(catalogFile,Buffer.from(JSON.stringify(catalog)+'\n'));
  const notice='notices/portable-audio-source.json';
  await publish(notice,Buffer.from(JSON.stringify({
    source:'cnedwin/PortedGamesEgret@7b774670237666d73247cc793c55530f7f7c1e5f',
    pinned,scoreReceipt,measurements,foleyRate:FOLEY_RATE,scoreRate:SCORE_RATE,
    simultaneousDecodedBytes:bank.length*2+sizes[0]+sizes[1],
    presentation:'Original deterministic foley with baked native rate variants; original three stereo scores resampled from WAV masters. Portable saturation/mixing differs from browser compressor and higher-rate music.'
  },null,2)+'\n'));
  return files;
}
