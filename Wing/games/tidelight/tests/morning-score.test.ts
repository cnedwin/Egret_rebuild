import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scoreNotes,renderScore} from '../src/chapter-score.ts';
const song=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8')).music.rows.find(row=>row.id==='daybreak');

test('四幅归港曲共享同一旋律，前三章停在属和声，终章回到完整 G 大三和弦',()=>{
  const chapter=scoreNotes(song,false),finale=scoreNotes(song,true);
  assert.deepEqual(chapter.filter(n=>n.beat<14),finale.filter(n=>n.beat<14));
  const chord=(notes:typeof chapter)=>Array.from(new Set(notes.filter(n=>n.beat===14).map(n=>n.midi%12))).sort((a,b)=>a-b);
  assert.deepEqual(chord(chapter),[2,9]);
  assert.deepEqual(chord(finale),[2,7,11]);
});

test('晨曲导出可解码的双声道 PCM，低音、旋律和终止和弦有能量且循环首尾安静',()=>{
  const rate=16000,bytes=renderScore(song,true,rate),data=new DataView(bytes.buffer);
  assert.equal(song.play.tempo,76);
  const frames=data.getUint32(40,true)/4;
  assert.equal(new TextDecoder().decode(bytes.subarray(0,4)),'RIFF');
  assert.equal(data.getUint16(22,true),2);
  assert.equal(data.getUint32(24,true),rate);
  assert.equal(frames,Math.ceil(16*60/song.play.tempo*rate));
  assert.equal(bytes.length,44+frames*4);
  assert.equal(data.getInt16(44,true),0);
  assert.equal(data.getInt16(bytes.length-2,true),0);
  let peak=0,stereo=false;
  const energy=[0,0,0,0];
  for(let i=0;i<frames;i++){
    const l=data.getInt16(44+i*4,true),r=data.getInt16(46+i*4,true);
    peak=Math.max(peak,Math.abs(l),Math.abs(r));
    stereo ||= l!==r;
    energy[Math.min(3,Math.floor(i/frames*4))]+=l*l+r*r;
  }
  assert.ok(peak>3000 && peak<32000);
  assert.ok(stereo);
  assert.ok(energy.every(n=>n>1e8));
});
