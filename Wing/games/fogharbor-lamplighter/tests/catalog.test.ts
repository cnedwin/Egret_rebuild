import test from 'node:test';
import assert from 'node:assert/strict';
import { data, loadData, maxWeaponLevel } from '../src/data.ts';
import { createVoyage } from '../src/rules.ts';
import { checkRecipes } from '../src/evolutions.ts';
import { makeFoe, advanceFoes } from '../src/enemies.ts';
import { readCatalog } from './fixtures.ts';

test('live edits override the packaged catalog and unavailable readers use those same JSON values',()=>{
  const book=readCatalog();
  const speed=book.tuning.walkSpeed+9;
  loadData({table:()=>{throw Error('offline');},tune:(key,value)=>key==='walkSpeed'?speed:value},book);
  assert.equal(data.rules.walkSpeed,speed);
  assert.equal(data.rules.hp,book.tables.runRules.rows[0].hp);
  loadData({table:(_key,rows)=>rows,tune:()=>{throw Error('offline');}},book);
  assert.equal(data.rules.walkSpeed,book.tuning.walkSpeed);
  assert.equal(data.input.stickDeadZone,book.tuning.stickDeadZone);
});

test('a new passive becomes a card, a new enemy inherits its movement, and an added weapon tier delays the seal',()=>{
  const book=readCatalog(),t=book.tables;
  const part={...t.passives.rows[0],id:'test-braid'};
  t.passives.rows.push(part);
  const crab=t.enemies.rows.find(row=>row.flankDegrees);
  t.enemies.rows.push({...crab,id:'test-crab'});
  const recipe=t.evolutions.rows[0];
  const top=t.weaponLevels.rows.filter(row=>row.weapon===recipe.weapon).at(-1);
  t.weaponLevels.rows.push({...top,level:top.level+1,id:'extra-tier'});
  loadData({table:(_key,rows)=>rows,tune:(_key,v)=>v},book);
  assert.equal(data.upgrades.find(c=>c.id===part.id)?.slot,part.slot);
  assert.equal(maxWeaponLevel(recipe.weapon),top.level+1);
  const r=createVoyage(1,1);
  r.owned={[recipe.weapon]:top.level};r.passives={[recipe.passive]:1};
  checkRecipes(r);assert.deepEqual(r.evolutionQueue,[]);
  r.owned[recipe.weapon]++;checkRecipes(r);assert.deepEqual(r.evolutionQueue,[recipe.weapon]);
  const foe=makeFoe(r,'test-crab',crab.closeRange+100,0);foe.telegraph=0;r.foes=[foe];
  advanceFoes(r,1/30,[]);assert.notEqual(foe.y,0);
});
