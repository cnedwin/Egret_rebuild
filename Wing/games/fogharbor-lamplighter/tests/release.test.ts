import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root=new URL('../',import.meta.url);
const read=(name:string)=>readFileSync(new URL(name,root));
const json=(name:string)=>JSON.parse(read(name).toString('utf8'));
const game=json('wing.game.json'),book=json('tables.json');
type Slot={id:string;file?:string;kind:string;line?:string};
const slots:Slot[]=game.slots;

test('the bilingual 1.0.0 store kit declares its lamp emblem and the entire planned catalog',()=>{
  const release=json('release.json');
  assert.equal(release.version,'1.0.0');
  for(const lang of ['zh','en']){
    assert.ok(release.name[lang].trim() && release.summary[lang].trim());
    assert.ok(release.description[lang].trim().split(/\n\s*\n/).length>=2);
    assert.ok(release.keywords[lang].length && release.keywords[lang].every((word:string)=>word.trim()));
  }
  const icon=slots.find(s=>s.id==='icon');
  assert.equal(icon?.kind,'sprite2d');
  assert.match(icon.file??'',/^assets\/.+\.png$/);
  const counts=json('plan.json').scale.counts;
  assert.deepEqual(Object.keys(counts).sort(),Object.keys(book).sort());
  for(const [name,count] of Object.entries(counts)){
    assert.equal(book[name].rows.length,count,name);
    assert.equal(new Set(book[name].rows.map((row:{id:string})=>row.id)).size,count,name);
  }
  for(const row of book.strings.rows){
    assert.ok(row.zh.trim() && row.en.trim(),row.id);
    assert.deepEqual(row.zh.match(/\{\w+\}/g)?.sort()??[],row.en.match(/\{\w+\}/g)?.sort()??[],row.id);
  }
});

test('the opening names the same whale as the encounter and the seventh wave has its own English name',()=>{
  const whale=book.encounters.rows.find(row=>row.rank==='boss');
  const hint=book.strings.rows.find(row=>row.id==='openingHint');
  assert.equal(whale.en,'Silent Bellwhale');
  assert.ok(hint.en.includes(whale.en));
  const wave=book.waves.rows.find(row=>row.id==='w7');
  assert.equal(wave.en,'Empty Husks');
  assert.ok(book.passives.rows.every(row=>row.en!==wave.en));
  const tally=book.strings.rows.find(row=>row.id==='elite.kills');
  for(const words of [tally.zh,tally.en])assert.match(words,/\{n\} \/ \{total\}/);
});

test('each keeper has matching bilingual voice slots and each scoring mood declares a track',()=>{
  for(const keeper of book.characters.rows){
    for(const moment of ['out','fuse']){
      const row=book.voiceLines.rows.find((v:{id:string})=>v.id===keeper.id+'-'+moment);
      assert.ok(row.zh && row.en);
      for(const lang of ['zh','en']){
        const voice=slots.find(s=>s.id===row.slot+(lang==='en'?'-en':''));
        assert.equal(voice?.kind,'audio_voice');
        assert.equal(voice.line,row[lang]);
        assert.match(voice.file??'',/^assets\/.+\.wav$/);
      }
    }
  }
  assert.ok(book.credits.rows.some(row=>row.name.includes('Terry, 1921')));
  for (const track of book.scores.rows) {
    const slot=slots.find(row=>row.id===track.slot);
    assert.equal(slot?.kind,'audio_bgm');
    assert.equal(slot?.file, 'assets/'+track.slot+'.ogg');
    assert.ok(track.tempo>=60 && track.tempo<=150);
  }
  for(const mood of ['bank','dock','surge','whale','berth','fog']){
    const score=slots.find(s=>s.id==='bgm-'+mood);
    assert.equal(score?.kind,'audio_bgm');
    assert.match(score.file??'',/^assets\/.+\.ogg$/);
  }
});

test('editable content has a declared picture or sound, and the credits identify its creators',()=>{
  const pictures=new Set(slots.filter(s=>s.kind==='sprite2d').map(s=>s.id));
  for(const name of ['weapons','passives','evolutions','upgrades','metaUpgrades','characters','enemies','landmarks','pickups']){
    for(const row of book[name].rows)assert.ok(pictures.has(row.slot),row.slot);
  }
  for(const port of book.maps.rows)for(const key of ['sky','chart','floor'])assert.ok(pictures.has(port[key]));
  const sounds=new Set(game.slots.filter(s=>s.kind==='audio_sfx').flatMap(s=>s.sounds));
  for(const cue of book.soundEffects.rows)assert.ok(sounds.has(cue.id),cue.id);
  const credit=book.credits.rows.filter(row=>row.name.includes('OpenAI Codex')).map(row=>row.role).join(' ');
  for(const role of ['策划','编写','绘制','编曲'])assert.ok(credit.includes(role));
});
