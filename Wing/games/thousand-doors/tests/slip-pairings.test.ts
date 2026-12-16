import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { content } from '../src/data.ts';
import { state } from '../src/state.ts';
import { slipPairings } from '../src/slip-pairings.ts';
import { claimUpgrade, eligibleRecipes, newRun, snapshotGame } from '../src/rules.ts';

test('花签不花钱也不偷升等级，预览对应收签后的真实合花',()=>{
  newRun(1);
  const cap=content.rules.maxTubeLevel;
  state.phase='draft';
  state.inventory={twin:cap-1,bloom:cap,whistle:1};
  state.draftOffers=['level-twin'];
  const before=snapshotGame();
  const pairs=slipPairings('level-twin');
  assert.deepEqual(pairs.map(p=>[p.pair.id,p.steps,p.ready]),[['bloom',0,true],['whistle',cap-1,false]]);
  assert.deepEqual(snapshotGame(),before);
  assert.ok(claimUpgrade('level-twin'));
  assert.deepEqual(eligibleRecipes().map(r=>r.result),pairs.filter(p=>p.ready).map(p=>p.result.id));
});

test('竹筒已满、已合花和器物不误报下一签可合',()=>{
  newRun(1);
  state.inventory={twin:1,snap:1,spool:1,canopy:1};
  const pairs=slipPairings('level-twin');
  assert.ok(pairs[0].owned && !pairs[0].ready);
  assert.ok(pairs[1].blocked && !pairs[1].ready);
  assert.deepEqual(slipPairings('charm-wide'),[]);
  assert.deepEqual(slipPairings('missing'),[]);
});
