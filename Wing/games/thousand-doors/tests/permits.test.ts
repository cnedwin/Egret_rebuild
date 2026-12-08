import test from 'node:test';
import assert from 'node:assert/strict';
import {openingBalance,firstStreet,takeFirstSign} from './fixture.ts';
import {content} from '../src/data.ts';
import {report,state} from '../src/state.ts';
import {initializeFront,beginPlay,newRun,restoreGame,snapshotGame,corridorAimAngle,fireShot,simulateShot} from '../src/rules.ts';
import {equip,nextPrice,purchase,rankOf,shortfall} from '../src/workshop.ts';

test('先逛柜台与直接开街共用同一份迎年封，未付的钱在部分购置后仍保留',()=>{
  initializeFront();
  assert.equal(state.wallet,content.rules.openingPurse);
  assert.equal(equip('hero','bang'),false);
  // The counter shows the same reserve the purchase keeps: the opening keeper and venue stay paid for.
  const opening=content.heroes[content.rules.defaultHero].price+content.arenas[content.rules.defaultArena].price;
  assert.equal(shortfall('craft','door'),content.permanentUpgrades.door.prices[0]+opening-state.wallet);
  assert.equal(shortfall('hero','bang'),content.heroes.bang.price+opening-state.wallet);
  assert.equal(shortfall('arena','lane'),0);
  assert.equal(purchase('craft','door',0),false);
  assert.ok(purchase('arena','lane',0));
  assert.equal(state.wallet,content.rules.openingPurse-content.arenas.lane.price);
  const partial=snapshotGame();
  assert.ok(restoreGame(partial));
  initializeFront();
  assert.equal(state.wallet,content.rules.openingPurse-content.arenas.lane.price);
  assert.equal(purchase('arena','lane',0),false);
  beginPlay();
  assert.deepEqual([state.wallet,state.ownedPermitCount,state.profileOpened],[openingBalance(),2,true]);
  assert.ok(restoreGame(snapshotGame()));
  newRun();
  assert.deepEqual([state.wallet,state.ownedPermitCount],[openingBalance(),2]);
});

test('试玩付清开台钱后购入一级长瓦尺，首局开射前可以读到手艺升级',()=>{
  initializeFront();
  assert.equal(report().permanentRanks,0);
  let spent=0;
  for(const order of content.previewOrders.filter(order=>order.visit==='opening')) {
    const price=nextPrice(order.kind,order.item);
    assert.notEqual(price,null);
    assert.ok(purchase(order.kind,order.item,rankOf(order.kind,order.item)));
    spent+=price!;
  }
  assert.equal(state.wallet,content.rules.openingPurse-spent);
  assert.equal(report().outcome,'playing');
  assert.equal(report().permanentRanks,1);
  beginPlay();
  assert.equal(state.runCraftRanks.rule,1);
});

test('以实际六妖九文的收据连续攒钱，实付请人开埠，下局从右岸打满三十二响',()=>{
  for(let i=0;i<10;i++){
    firstStreet(i+1);
    fireShot(corridorAimAngle());simulateShot();takeFirstSign();
    assert.equal(state.earnings,9);
    assert.equal(state.wallet,openingBalance()+(i+1)*9);
  }
  assert.ok(purchase('hero','bang',0));
  assert.ok(purchase('arena','quay',0));
  assert.equal(state.wallet,openingBalance()+90-content.heroes.bang.price-content.arenas.quay.price);
  assert.ok(equip('hero','bang'));assert.ok(equip('arena','quay'));
  assert.ok(restoreGame(snapshotGame()));
  assert.equal(content.arena.id,'lane');assert.equal(content.hero.id,'he');
  newRun();
  assert.equal(content.arena.id,'quay');assert.equal(content.hero.id,'bang');assert.deepEqual(state.inventory,{whistle:1});
  assert.ok(corridorAimAngle()>0);
  const shot=fireShot(corridorAimAngle())!;
  assert.equal(shot.projectiles[0].tubeId,'whistle');
  const contacts:string[]=[];simulateShot(event=>contacts.push(event.solid));
  assert.equal(contacts[0],'rail-left');assert.equal(contacts.length,32);assert.equal(state.kills,6);
  assert.equal(report().ownedPermitCount,4);
  state.wallet=64;
  assert.equal(purchase('hero','rong',0),false);
  state.wallet++;
  assert.ok(purchase('hero','rong',0));assert.equal(state.wallet,0);assert.equal(rankOf('hero','rong'),1);
  assert.equal(purchase('hero','rong',0),false);assert.ok(equip('hero','rong'));newRun();
  assert.equal(content.tube.id,'bloom');assert.equal(report().ownedPermitCount,5);
});

test('旧二版初访、在局钱包和收据迁移一次；无效上阵或手艺快照不污染当前阵面',()=>{
  initializeFront();
  const legacy=(s:ReturnType<typeof snapshotGame>)=>{
    const old:Record<string,unknown>={...s,version:2};
    for(const key of ['ownedHeroes','ownedArenas','craftRanks','runCraftRanks','activeHero','activeArena']) delete old[key];
    return old;
  };
  assert.ok(restoreGame(legacy(snapshotGame())));assert.equal(state.wallet,content.rules.openingPurse);assert.equal(state.ownedPermitCount,0);
  firstStreet();fireShot(corridorAimAngle());simulateShot();takeFirstSign();
  assert.ok(restoreGame(legacy(snapshotGame())));assert.equal(state.wallet,openingBalance()+9);assert.equal(state.lastSettledRun,state.runId);
  assert.equal(state.ownedPermitCount,2);assert.deepEqual(state.craftRanks,{});
  const receipt=snapshotGame();
  for(const invalid of [{activeArena:'quay'},{ownedHeroes:['he','he']},{runCraftRanks:{scale:2}},
    {craftRanks:{scale:3}},{craftRanks:{unknown:1}},{ownedPermitCount:5},{selectedHero:'rong'}]) {
    assert.equal(restoreGame({...receipt,...invalid}),false);
    assert.deepEqual(snapshotGame(),receipt);assert.equal(content.arena.id,'lane');
  }
});
