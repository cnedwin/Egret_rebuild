import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { callLine } from '../src/voice.ts';
import type { WingContext } from '@egret/wing/runtime';

const read = (name: string) => readFileSync(new URL('../' + name, import.meta.url));
const rows = JSON.parse(read('tables.json').toString()).music.rows;

test('配乐关联可替换录音，旋律各声部的总拍数与曲谱小节数一致', () => {
  const slots = JSON.parse(read('wing.game.json').toString()).slots;
  for (const song of rows) {
    const slot = slots.find(row => row.id === song.slot);
    assert.equal(slot.kind,'audio_bgm');
    assert.match(slot.file,/\.wav$/i);
    assert.ok(song.play.tempo > 0 && song.play.bars > 0 && song.parts.length > 0);
    for (const part of song.parts) {
      if (part.notes) {
        const beats=part.notes.split(/\s+/).map(token=>Number(token.split('/')[1]));
        assert.ok(beats.every(n=>n>0));
        assert.equal(beats.reduce((sum,n)=>sum+n,0),song.play.bars*4,song.id);
      } else assert.match(part.pattern,/^[0-9.]+$/);
    }
  }
});

test('六声口各有双语字幕、可替换录音和断网备份，静音仍显示字幕', () => {
  const lines = JSON.parse(read('tables.json').toString()).voices.rows;
  const slots = JSON.parse(read('wing.game.json').toString()).slots;
  const heroes = JSON.parse(read('tables.json').toString()).heroes.rows;
  for (const hero of heroes) for (const cue of ['enter','trio'])
    assert.ok(lines.some(line => line.id === 'voice-'+hero.id+'-'+cue));
  for (const line of lines) for (const language of ['zh','en']) {
    const played: string[] = [];
    const fallback = line.id.replace('voice-','call-')+'-'+language;
    const recording = line.id + (language==='en'?'-en':'');
    const wing = { language, pause:{paused:false}, settings:{values:{voice:0}},
      table:() => lines, say(id: string) { played.push(id); return id===fallback; } };
    assert.equal(callLine(wing as unknown as WingContext,line.id),line[language]);
    assert.deepEqual(played,[]);
    wing.settings.values.voice = .6;
    assert.equal(callLine(wing as unknown as WingContext,line.id),line[language]);
    assert.deepEqual(played,[recording,fallback]);
    assert.equal(slots.find(row => row.id===recording).line,line[language]);
    const take = slots.find(row => row.id===fallback);
    assert.equal(take.line,line[language]);
    assert.equal(take.kind,'audio_voice');
    assert.match(take.file,/\.wav$/i);
    assert.ok(line.phrasing[language].length && line.delivery.hz>0);
  }
});
