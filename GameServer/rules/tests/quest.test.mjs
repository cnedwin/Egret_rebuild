// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate } from '../index.ts';

test('the host protects the turn, keeps original indices after filtering and hands control back', () => {
  let state = null;
  let n = 0;
  const step = (nowMs, seat, type, payload = {}) => {
    const ctx = { config:{playerCount:3,minPlayers:2,turnLimit:4}, seed:42, nowMs, seq:String(++n) };
    const result = evaluate({game:'quest',state,input:{seat,type,payload},ctx});
    if (result.state) state = result.state;
    return result;
  };
  step(0,'system','init');
  const saved = state;
  state = {...saved, round:2, scores:{...saved.scores,p1:18}};
  assert.equal(step(0,'p1','start').error,'INVALID_STATE');
  state = {...saved,phase:'playing',turn:'p2'};
  assert.equal(step(0,'p2','choose',{choice:0}).error,'INVALID_STATE');
  state = saved;
  assert.equal(step(1,'p2','start').error,'FORBIDDEN');
  step(2,'p1','start');
  assert.equal(step(3,'p3','choose',{choice:1}).error,'NOT_YOUR_TURN');
  assert.equal(step(4,'p1','choose',{choice:0,points:9}).error,'INVALID_INPUT');
  const a = step(5,'p1','choose',{choice:0});
  assert.equal(a.views.p1.energy,0);
  assert.deepEqual(a.views.p1.choices,[]);
  assert.equal(a.views.spectator.energy,null);
  assert.equal(a.views.p2.scene,'礁湾');
  assert.equal(a.views.p2.energy,2);
  assert.deepEqual(a.views.p2.scores,{p1:3,p2:0,p3:0});
  step(6,'system','control',{seat:'p2',bot:true});
  assert.equal(step(7,'p2','choose',{choice:0}).error,'NOT_YOUR_TURN');
  assert.equal(step(504,'system','tick').error,'IDLE');
  assert.equal(step(505,'system','tick').views.p3.scores.p2,4);
  step(506,'system','control',{seat:'p2',bot:false});
  const b = step(507,'p3','choose',{choice:0});
  assert.deepEqual(b.views.p1.choices.map(m=>m.choice),[1]);
  assert.equal(step(508,'p1','choose',{choice:0}).error,'INVALID_INPUT');
  const end = step(509,'p1','choose',{choice:1});
  assert.equal(end.winner,'p1');
  assert.deepEqual(end.views.p2.bots,[]);
  assert.equal(end.views.spectator.phase,'finished');
  assert.equal(step(510,'p1','choose',{choice:1}).error,'FINISHED');
});
