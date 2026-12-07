import { pairedItem } from '../src/data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { step, chooseCard, xpNeeded } from '../src/rules.ts';
import { draft, draftBatchSize } from '../src/drafting.ts';
import { data, supplyDescription, weaponLevel } from '../src/data.ts';
import { report, restore, snapshot, state } from '../src/state.ts';
import { launch, tick, idle } from './fixtures.ts';

test('overflow XP is retained, a real draft pauses time, and a saved offer resumes exactly', () => {
  const r = launch(3);
  r.xp = 5;
  r.gems.push({id: 42, x: 0, y: 0, value: 6, pulling: false, speed: 0});
  for (let n = 0; n < 12; n++) step(tick, idle);
  assert.equal(r.level, 2);
  assert.equal(r.xp, 5);
  assert.equal(xpNeeded(r.level), 10);
  assert.equal(r.phase, 'draft');
  assert.equal(new Set(r.cards).size, 3);
  const t = r.time;
  step(1, idle);
  assert.equal(r.time, t);
  const save = snapshot();
  const card = r.cards.indexOf('wire');
  assert.ok(chooseCard(card));
  assert.equal(r.owned.wire, 2);
  assert.equal(chooseCard(card), false);
  const result = snapshot();
  assert.ok(restore(JSON.parse(JSON.stringify(save))));
  assert.ok(chooseCard(card));
  assert.deepEqual(snapshot(), result);
});

test('17 XP earns two levels and presents one combined supply choice when every equipment rank is full', () => {
  const r=launch();
  r.owned={wire:5,bell:5,knife:5,wick:5};
  r.passives={braid:3,shell:3,boot:3,longOil:3};
  r.hp=40;
  r.gems.push({id:r.nextId++,x:0,y:0,value:17,pulling:false,speed:0});
  step(0.3,idle);
  assert.equal(r.level,3);
  assert.equal(r.xp,1);
  assert.equal(r.pendingDrafts,2);
  assert.deepEqual(r.cards,['patch','coins','oil']);
  const healthAtChoice = r.hp;
  chooseCard(r.cards.indexOf('patch'));
  assert.equal(r.hp,healthAtChoice + 30);
  assert.equal(r.pendingDrafts,0);
  assert.equal(chooseCard(1),false);
  assert.equal(r.phase,'field');
});

test('late levels grow during the final equipment ranks while early upgrades retain their original costs',()=>{
  launch();
  assert.deepEqual([1,21,22,23,27,32].map(xpNeeded),[6,86,90,100,260,730]);
});

test('eight weapons each have five consecutive tiers and eight different partners', () => {
  launch();
  assert.ok(data.weapons.length>=8 && data.passives.length>=8);
  const supplyCount=data.upgrades.filter(c=>c.kind!=='weapon' && c.kind!=='passive').length;
  assert.equal(data.upgrades.length,data.weapons.length+data.passives.length+supplyCount);
  const pairs = new Set<string>();
  for (const w of data.weapons) {
    pairs.add(pairedItem(w.id));
    assert.ok(data.passives.some(part => part.id === pairedItem(w.id) && part.maxRank === 3));
    const first=weaponLevel(w.id,1)!;
    for (let rank=1;rank<=5;rank++) {
      const tier=weaponLevel(w.id,rank)!;
      assert.equal(tier.level,rank);
      assert.ok(Math.abs(tier.cooldown - first.cooldown * (1 - (rank-1)*0.05)) < 1e-7);
      if (rank>1) assert.ok(tier.damage > weaponLevel(w.id,rank-1)!.damage);
    }
    assert.equal(weaponLevel(w.id,6), undefined);
  }
  assert.equal(pairs.size,8);
});

test('all fourteen other equipment choices appear in seat three, while seats one and two teach the starting recipe', () => {
  const r=launch();
  const seen=new Set<string>();
  for (let seed=1;seed<=256;seed++) {
    r.rng=seed;
    draft(r);
    assert.deepEqual(r.cards.slice(0,2),['wire','braid']);
    assert.equal(new Set(r.cards).size,3);
    seen.add(r.cards[2]);
  }
  assert.equal(seen.size,14);
  r.owned.wire=5;
  for (let seed=1;seed<32;seed++) {
    r.rng=seed;
    draft(r);
    assert.equal(r.cards[1],'braid');
    assert.ok(!r.cards.includes('wire'));
  }
});

test('a full four-by-four loadout admits only its remaining rank or supply, and stale offers cannot add a fifth item', () => {
  const r=launch();
  r.owned={wire:5,bell:5,knife:5,wick:5};
  r.passives={braid:3,shell:3,boot:3,longOil:2};
  r.pendingDrafts=2;
  draft(r);
  assert.deepEqual(r.cards,['longOil','patch','coins']);
  assert.equal(draftBatchSize(r),1);
  assert.ok(chooseCard(0));
  assert.equal(r.passives.longOil,3);
  assert.equal(report().passiveRanks,12);
  assert.deepEqual(r.cards,['patch','coins','oil']);
  const prior=r.cards.slice();
  for (const blocked of ['nail','sand','wire','longOil']) {
    r.cards[0]=blocked;
    assert.equal(chooseCard(0),false);
    assert.equal(r.pendingDrafts,1);
  }
  r.cards=prior;
  assert.ok(chooseCard(2));
  assert.equal(r.oilLeft,5);
  assert.equal(r.passives.longOil,3);
});

test('each supply from a first-milestone saved hand remains selectable after more equipment is introduced', () => {
  const r=launch(16);
  r.hp=64;
  r.owned={wire:5,bell:5};
  r.phase='draft';
  r.pendingDrafts=1;
  r.cards=['patch','coins','oil'];
  const old=JSON.parse(JSON.stringify(snapshot()));
  for (const key of ['passives','ordnance','aimX','aimY']) delete old.run[key];
  for (let index=0;index<3;index++) {
    assert.ok(restore(old));
    assert.equal(snapshot().run!.rng,old.run.rng);
    assert.deepEqual(snapshot().run!.cards,old.run.cards);
    assert.ok(chooseCard(index));
    const after=snapshot().run!;
    assert.equal(after.phase,'field');
    assert.equal(after.pendingDrafts,0);
    assert.equal(after.hp,index===0?79:64);
    assert.equal(after.coins,index===1?6:0);
    assert.equal(after.oilLeft,index===2?5:0);
  }
});
test('fully equipped keepers settle a four-level supply queue with one choice of money, duration, or capped healing',()=>{
  launch();const original=snapshot();
  for(const [pick,expected] of [[0,100],[1,24],[2,20]]){
    assert.ok(restore(original));const s=state.run!;
    s.owned={wire:5,bell:5,knife:5,wick:5};s.passives={braid:3,shell:3,boot:3,longOil:3};
    s.pendingDrafts=4;s.hp=47;draft(s);const saved=snapshot();assert.ok(restore(saved));
    const restored=state.run!;assert.equal(draftBatchSize(restored),4);
    assert.ok(chooseCard(pick));assert.equal(restored.pendingDrafts,0);assert.equal(restored.phase,'field');
    assert.equal(pick===0?restored.hp:pick===1?restored.cardCoins:restored.oilLeft,expected);
    assert.equal(chooseCard(pick),false);
  }
  const oil=data.upgrades.find(c=>c.kind==='regen')!,coins=data.upgrades.find(c=>c.kind==='coins')!;
  assert.equal(supplyDescription(oil,'en',4),'Heal 4/s for 20s');
  assert.equal(supplyDescription(coins,'zh',4),'收入 24 枚港币');
});
test('a restored all-supply hand still consumes just one pending level when a later draw can offer real equipment',()=>{
  const r=launch();r.cards=['patch','coins','oil'];r.phase='draft';r.pendingDrafts=3;
  assert.equal(draftBatchSize(r),1);assert.ok(chooseCard(1));
  assert.equal(r.pendingDrafts,2);assert.equal(r.cardCoins,6);assert.ok(r.cards.includes('wire'));
});
