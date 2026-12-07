import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { report,restore,snapshot,state } from '../src/state.ts';
import { selectContent,unlockContent } from '../src/roster.ts';
import { nextVoyage,launch,idle,tick } from './fixtures.ts';
import { step } from '../src/rules.ts';
import { runStats } from '../src/stats.ts';

test('new camp starts with Cen and the bank, 370 buys all three licenses once, then selection takes effect next departure',()=>{
  const first=launch();
  const licenses=[...data.characters.map(row=>({kind:'character' as const,row})),
    ...data.maps.map(row=>({kind:'map' as const,row}))].filter(({row})=>row.price>0);
  const budget=licenses.reduce((sum,{row})=>sum+row.price,0);
  const tooLittle=data.characters.find(row=>row.id==='qi')!.price-1;
  state.career.coins=tooLittle;
  assert.equal(unlockContent('character','qi'),false);assert.equal(state.career.coins,tooLittle);state.career.coins=budget;
  assert.deepEqual([report().unlockedCharacters,report().unlockedMaps],[1,1]);
  assert.equal(selectContent('character','qi'),false);assert.equal(unlockContent('character','dock'),false);
  assert.equal(unlockContent('character','qi',()=>false),false);assert.equal(state.career.coins,budget);
  for(const {kind,row:{id,price:cost}} of licenses){
    const before=state.career.coins;assert.ok(unlockContent(kind,id));
    assert.equal(state.career.coins,before-cost);assert.equal(unlockContent(kind,id),false);
  }
  assert.deepEqual([state.career.coins,report().unlockedCharacters,report().unlockedMaps],[0,3,2]);
  assert.equal(state.career.selectedCharacter,'cen');assert.equal(state.career.selectedMap,'bank');
  assert.ok(selectContent('character','qi'));assert.ok(selectContent('map','dock'));
  assert.equal(first.characterId,'cen');assert.equal(data.map.id,'bank');restore(snapshot());
  assert.deepEqual([data.character.id,data.map.id],['cen','bank']);
  const r=nextVoyage();assert.deepEqual([r.characterId,r.mapId],['qi','dock']);assert.deepEqual(r.owned,{bell:1});
  assert.equal(data.character.id,'qi');assert.equal(data.landmarks.length,5);
  const old=snapshot();delete (old.run as any).characterId;delete (old.run as any).mapId;
  assert.ok(restore(old));assert.deepEqual([data.character.id,data.map.id],['cen','bank']);
});
test('Qi adds 18% to ring and echo radii, allowing the evolved echo to reach beyond 205 units',()=>{
  launch();state.career.coins=90;unlockContent('character','qi');selectContent('character','qi');const r=nextVoyage();
  assert.equal(runStats(r).area,1.18);
  r.foes[0].telegraph=0;r.foes[0].x=99;
  assert.equal(step(tick,idle).find(e=>e.type==='attack')!.value,86*1.18);
  const radius=data.evolutions.find(e=>e.weapon==='bell')!.range;
  r.evolved.bell='echo';r.owned.bell=5;r.cooldowns.bell=0;r.foes=[{id:300,hp:150,x:radius*1.18-1,y:0,facing:-1,flash:0,telegraph:0}];
  assert.ok(step(tick,idle).some(e=>e.type==='hit'&&e.targetId===300));
});
test('the same two targets 100 apart conduct in Cen’s 109-unit jump and stay outside Qi’s 85-unit jump',()=>{
  for(const who of ['cen','qi']){
    let r=launch();
    if(who==='qi'){state.career.coins=90;unlockContent('character','qi');selectContent('character','qi');r=nextVoyage()}
    r.owned={wire:2};r.cooldowns={wire:0};r.foes=[30,130].map((x,i)=>({id:100+i,x,y:0,hp:100,facing:-1,flash:0,telegraph:0}));
    assert.equal(step(tick,idle).filter(e=>e.type==='hit').length,who==='cen'?2:1);
  }
});
test('Lu needs one moving second to gain 12% speed and loses the talent when the stick is released',()=>{
  launch();state.career.coins=160;unlockContent('character','lu');selectContent('character','lu');const r=nextVoyage();
  assert.deepEqual(r.owned,{knife:1});r.foes=[];data.waves[0].rate=0;
  step(.9,{x:1,y:0});assert.equal(runStats(r).walkSpeed,175);
  const saved=snapshot();step(.18,{x:1,y:0});assert.ok(Math.abs(r.vx-196)<1e-8);
  assert.ok(restore(saved));step(.18,{x:1,y:0});assert.ok(Math.abs(state.run!.vx-196)<1e-8);
  step(tick,idle);assert.equal(state.run!.movingSeconds,0);assert.equal(runStats(state.run!).walkSpeed,175);
});
