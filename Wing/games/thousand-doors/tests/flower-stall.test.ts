import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import {content} from '../src/data.ts';
import {state} from '../src/state.ts';
import {applyUpgrade,consumeEffect,dealOffers,finishBlessings,legalUpgrade,partnersOf,passiveValue,slipDetails,turnCapacity} from '../src/rewards.ts';
import {advanceEnemies} from '../src/enemy-turn.ts';
import {chooseShotAngle,claimUpgrade,fireShot,newRun,restoreGame,selectTube,simulateShot,snapshotGame} from '../src/rules.ts';

test('十筒各有开签和药签；两次添药使每发基伤依次加一，再添无效',()=>{
  assert.equal(Object.keys(content.upgrades).length,26);
  assert.equal(Object.keys(content.baseTubes).length,10);
  assert.equal(Object.keys(content.passives).length,6);
  assert.equal(content.recipes.length,6);
  assert.deepEqual(partnersOf('twin'),['bloom','whistle']);
  assert.deepEqual(partnersOf('whistle'),['snap','twin']);
  for(const tube of Object.values(content.baseTubes)){
    assert.ok(partnersOf(tube.id).length);
    for(const rank of [1,2,3]){
      newRun();
      const open=content.upgrades['new-'+tube.id],pack=content.upgrades['level-'+tube.id];
      if(tube.id!==content.hero.tube){
        assert.ok(legalUpgrade(open));applyUpgrade(open);
      }
      assert.ok(!legalUpgrade(open));
      for(let i=1;i<rank;i++){assert.ok(legalUpgrade(pack));applyUpgrade(pack);}
      assert.equal(state.inventory[tube.id],rank);
      if(rank===3){assert.ok(!legalUpgrade(pack));applyUpgrade(pack);assert.equal(state.inventory[tube.id],3);}
      for(const lang of ['zh','en'] as const) assert.doesNotMatch(slipDetails(pack.id,lang),/undefined|NaN|[{}]/);
      selectTube(tube.id);
      const p=fireShot(0)!.projectiles[0];
      assert.equal(p.damage,tube.damage+(rank-1));
    }
  }
});

test('八次不同局种，从初始双节跳实打两波选签，十种筒全部可入囊发射',()=>{
  const fired=new Set<string>();
  for(let seed=1;seed<=8;seed++){
    newRun(seed);
    for(let wave=1;wave<=2;wave++){
      while(state.phase==='aim' && state.ammoSpent<80){
        const p=fireShot(chooseShotAngle())!.projectiles[0];
        fired.add(p.tubeId!);simulateShot();
      }
      assert.equal(state.phase,'draft');
      const card=content.upgrades[state.draftOffers[0]];
      assert.equal(card.kind,'new');
      if(wave===1) assert.equal(card.target,'bloom');
      assert.ok(claimUpgrade(card.id));assert.ok(selectTube(card.target));
    }
    fired.add(fireShot(0)!.projectiles[0].tubeId!);
  }
  assert.deepEqual(fired,new Set(Object.keys(content.baseTubes)));
});

test('空囊、满囊、部分满级和全部满级的各局种都只发三张合法异签',()=>{
  const bags:Record<string,number>[]=[{}, {twin:1}, {twin:1,snap:3,seal:2,wick:1},{twin:3,snap:3,seal:3,wick:3}];
  for(let seed=1;seed<=12;seed++) for(const bag of bags){
    newRun(seed);state.inventory={...bag};state.passives={wide:1,knot:1,ruler:2};
    const cards=dealOffers();
    assert.equal(new Set(cards).size,3);assert.deepEqual(dealOffers(),cards);
    for(const id of cards) assert.ok(legalUpgrade(content.upgrades[id]));
    if(Object.keys(bag).length===4) assert.ok(cards.every(id=>content.upgrades[id].kind!=='new'));
    if(Object.keys(bag).length===4 && Object.values(bag).every(rank=>rank===3)){
      assert.deepEqual(new Set(cards),new Set(['charm-incense','charm-mend','charm-powder']));
    }
  }
});

test('已确认的签恢复后仍在下一波；重复确认不会再给竹、再推进或再记账',()=>{
  newRun(17);fireShot(chooseShotAngle());simulateShot();
  const options=state.draftOffers.slice();
  assert.ok(claimUpgrade(options[0]));
  const paid=snapshotGame();newRun(18);
  assert.ok(restoreGame(paid));
  for(const id of options) assert.equal(claimUpgrade(id),false);
  assert.deepEqual(snapshotGame(),paid);
  assert.equal(state.inventory.bloom,1);assert.equal(state.wave,2);
});

test('六种器物遵守本局层数、完整回合、实际门火上限和单次消耗',()=>{
  newRun();
  const take=(id:string)=>applyUpgrade(content.upgrades['charm-'+id]);
  take('wide');take('wide');assert.equal(turnCapacity(),4);
  take('ruler');take('ruler');take('ruler');assert.equal(passiveValue('radius'),16);
  take('knot');take('knot');assert.equal(passiveValue('shield'),1);
  state.enemies[0].row=8;advanceEnemies();
  assert.equal(state.hp,6);assert.equal(passiveValue('shield'),0);
  assert.ok(legalUpgrade(content.upgrades['charm-knot']));
  take('incense');take('incense');assert.equal(turnCapacity(),6);
  take('powder');take('powder');assert.equal(passiveValue('turnDamage'),4);
  state.hp=5;take('mend');take('mend');assert.equal(state.hp,6);
  assert.match(slipDetails('charm-mend','en'),/6 → 6/);
  assert.equal(passiveValue('firstHit'),2);
  consumeEffect('firstHit');assert.equal(passiveValue('firstHit'),0);
  finishBlessings();
  assert.equal(turnCapacity(),4);assert.equal(passiveValue('turnDamage'),0);
  assert.equal(passiveValue('radius'),16);
});
