import {campaign as tables} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {bindCredits} from '../src/credits.ts';
import {renderScore} from '../src/chapter-score.ts';
import {initialize,beginHint,grantHint,perform,snapshot,state} from '../src/state.ts';
import {solve} from '../src/rules.ts';



test('Native credits follow language and revised table rows with one listener per settings service',()=>{
  let rows=structuredClone(tables.credits.rows);
  const changes:Function[]=[],edits:Function[]=[];
  const wing={language:'zh',settings:{onChange:(fn:Function)=>changes.push(fn)},table:()=>rows,
    onTable:(_id:string,fn:Function)=>edits.push(fn)};
  bindCredits(wing as Parameters<typeof bindCredits>[0]);
  bindCredits({...wing} as Parameters<typeof bindCredits>[0]);
  assert.equal(changes.length,1);
  assert.equal(edits.length,1);
  wing.language='en';changes[0]({}, {languageChanged:true});
  assert.ok(rows.every((row:any)=>row.role===row.roleEn && row.name===row.nameEn));
  rows=[Object.freeze({role:'Guest',name:'River'}),...structuredClone(tables.credits.rows)];
  wing.language='zh';edits[0]();
  assert.deepEqual(rows[0],{role:'Guest',name:'River'});
  assert.deepEqual(rows.slice(1),tables.credits.rows);
});

test('Snapshot while awaiting video resumes the same real board and requires a new reward',()=>{
  const level=tables.levels.rows[59];initialize([level]);
  const path=solve(level,state.board)!;assert.ok(path.length>1);
  assert.ok(perform(path[0]));
  const token=beginHint()!,saved=snapshot(),expected=structuredClone(state.board);
  assert.ok(grantHint(token));
  assert.deepEqual(state.hintAction,solve(level,state.board)![0]);
  assert.deepEqual(snapshot(),saved);
  initialize([level],JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(state.board,expected);assert.equal(state.moves,1);
  assert.equal(state.hintAction,null);assert.equal(grantHint(token),false);
  assert.ok(grantHint(beginHint()!));
  assert.deepEqual(state.hintAction,solve(level,state.board)![0]);
});

test('Chapter and sea chart scores render audible stereo loops at their configured tempos',()=>{
  for(const mood of tables.music.rows.filter(row=>!row.finale)) {
    const rate=4000,bytes=renderScore(mood,false,rate),view=new DataView(bytes.buffer);
    assert.equal(view.getUint32(40,true)/4,Math.ceil(rate*16*60/mood.play.tempo));
    let energy=0,stereo=false;
    for(let pos=44;pos<bytes.length;pos+=4) {
      const left=view.getInt16(pos,true),right=view.getInt16(pos+2,true);
      energy+=left*left;stereo ||= left!==right;
    }
    assert.ok(energy>1e8);assert.ok(stereo);
  }
});
