import assert from 'node:assert/strict';
import test from 'node:test';
import { data } from '../src/data.ts';
import { inscribedPages } from '../src/inscriptions.ts';
import { beginRun, submitSelected, toggleCard } from '../src/rules.ts';
import { state } from '../src/state.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();

test('the first accepted seat opens one sheet, preserving its 200 points, target 180, six wen and Crossing form', () => {
  beginRun(43);
  assert.deepEqual(inscribedPages(state),[]);
  data.runRules[0].openingCards.forEach(toggleCard);
  assert.ok(submitSelected());
  const snapshot=structuredClone(state);
  const [page]=inscribedPages(state);
  assert.equal(page.verse.id,'v01');
  assert.equal(page.seats.length,1);
  const [{encounter,receipt,form}]=page.seats;
  assert.deepEqual([encounter.seat,receipt.score,receipt.target,receipt.reward,form.id],['small',200,180,6,'p04']);
  assert.deepEqual(state,snapshot);
});

test('earned pages arrange all three signed seats in order and preserve recorded figures through a catalog price or goal change', () => {
  beginRun(65);
  data.runRules[0].openingCards.forEach(toggleCard);
  assert.ok(submitSelected());
  const source=structuredClone(state.receipts[0]);
  const archive={verseIds:data.stages.map(s=>s.verseId),receipts:data.encounters.map((encounter,i)=>{
    const stage=data.stages.find(row=>row.id===encounter.stageId)!;
    return {...source,encounterId:encounter.id,stageId:stage.id,verseId:stage.verseId,
      target:encounter.target-1,score:encounter.target+2,reward:i+20,
      bill:{...source.bill,patternId:data.patterns[i%data.patterns.length].id}};
  }).reverse()};
  const snapshot=structuredClone(archive);
  const pages=inscribedPages(archive);
  assert.deepEqual(pages.map(p=>p.verse.id),archive.verseIds);
  for(const [i,page] of pages.entries()){
    assert.deepEqual(page.seats.map(s=>s.encounter.seat),['small','middle','large']);
    page.seats.forEach(({encounter,receipt,form},j)=>{
      assert.deepEqual([receipt.target,receipt.score,receipt.reward,form.id],
        [encounter.target-1,encounter.target+2,i*3+j+20,data.patterns[(i*3+j)%data.patterns.length].id]);
    });
  }
  assert.deepEqual(archive,snapshot);
  const partial={...archive,receipts:archive.receipts.slice(1)};
  assert.equal(inscribedPages(partial).at(-1)!.seats.length,2);
  assert.equal(inscribedPages({...archive,verseIds:[]}).length,0);
});
