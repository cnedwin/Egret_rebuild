import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setupAudio, music, sound, stepAudio, drumSound } from '../src/audio.ts';

const sheets = JSON.parse(readFileSync(new URL('../tables.json', import.meta.url), 'utf8'));

function concert() {
  const definitions = new Map();
  const tunes: unknown[] = [];
  const hits: { id:string; pitch:number; pan:number }[] = [];
  const game = {
    scope:{},
    music:{intensity:0, play(score:unknown){tunes.push(score);return Promise.resolve();}},
    sfx:{define(id:string,recipe:unknown){definitions.set(id,recipe);},
      play(id:string,options:{pitch:number;pan:number}){hits.push({id,...options});}}
  };
  const g=game as unknown as Parameters<typeof setupAudio>[0];
  setupAudio(g,{table(id:string){return sheets[id].rows;}} as Parameters<typeof setupAudio>[1]);
  return {g,definitions,tunes,hits};
}

test('六曲按场景换拍，同柜翻页接原曲；二十一种声效和六条双语口白都有对应槽',()=>{
  const {g,definitions,tunes}=concert();
  for(const [song,tempo] of [['front',72],['lane',96],['boss',108],['stall',80],['dawn',88],['mist',60]] as const) {
    music(g,song);music(g,song);
    assert.equal((tunes.at(-1) as {tempo:number}).tempo,tempo);
  }
  assert.equal(new Set(tunes).size,6);assert.equal(tunes.length,6);
  const manifest=JSON.parse(readFileSync(new URL('../wing.game.json',import.meta.url),'utf8'));
  const sfx=manifest.slots.filter((s:{kind:string})=>s.kind==='audio_sfx').flatMap((s:{sounds:string[]})=>s.sounds);
  assert.deepEqual([...definitions.keys()].sort(),sfx.sort());
  assert.equal(definitions.size,21);
  assert.equal(definitions.get('omen').length,3);
  assert.equal(definitions.get('win').length,3);
  for(const {id:hero} of sheets.heroes.rows) for(const cue of ['start','fuse']) {
    const id='voice-'+hero+'-'+cue;
    const line=sheets.voices.rows.find((s:{id:string})=>s.id===id);
    assert.ok(line.zh && line.en && line.rate>0 && line.pitch>0);
    assert.ok(manifest.slots.some((s:{id:string;kind:string;line:string})=>s.id===id && s.kind==='audio_voice' && s.line===line.zh));
  }
});

test('同局新画面换用另一层代理时沿用混音状态，不串到另一局',()=>{
  const {g,tunes}=concert();
  music(g,'lane');
  const next=new Proxy(g,{});
  music(next,'lane');
  music(next,'boss');
  assert.equal(tunes.length,2);
  const another=concert();
  music(another.g,'boss');
  assert.equal(another.tunes.length,1);
});

test('右手敲鼓用现有两种音色叠出鼓槌与鼓皮，满响前不压低伴奏',()=>{
  const {g,hits,definitions}=concert();
  music(g,'lane');
  const level=g.music.intensity;
  drumSound(g);
  assert.equal(hits.length,2);
  assert.ok(hits.every(h=>definitions.has(h.id) && h.pan>0));
  const [stick,skin]=hits.map(h=>definitions.get(h.id).from*h.pitch);
  assert.ok(stick>skin*2 && skin<150);
  assert.equal(g.music.intensity,level);
});

test('左右两坊的撞点分别送至左右声道，满响让出伴奏后回到本波强度',()=>{
  const {g,hits}=concert();
  music(g,'boss');const level=g.music.intensity;
  sound(g,'bounce',1,20);sound(g,'bounce',2,430);
  assert.ok(hits[0].pan<0 && hits[1].pan>0);
  assert.deepEqual(hits.map(h=>h.pitch),[1,2]);
  sound(g,'salvo');assert.ok(g.music.intensity<level);
  stepAudio(g,.2);assert.ok(g.music.intensity<level);
  stepAudio(g,.3);assert.equal(g.music.intensity,level);
});
