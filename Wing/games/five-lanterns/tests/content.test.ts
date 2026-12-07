import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProjectData, tables, sliders } from './project-data.ts';
import { actorAt, elementRules, isFinalStage, loadData, stageAt, stageCount, tuning } from '../src/data.ts';
import { claimReward, currentScene, restore, snapshot, startRun, swap } from '../src/rules.ts';
import { state } from '../src/state.ts';
import { winHere } from './journey-fixture.ts';
import { bundledTables, bundledParameters } from '../src/bundled-defaults.ts';

test('内置默认内容逐表逐行保留项目配置与调参顺序', ()=>{
  assert.deepEqual(bundledTables,tables);
  assert.deepEqual(bundledParameters,sliders.parameters);
});

test('追加一行即可过原末关领奖，在第四渡沿用指定初盘、起手、守关人和终局', t=>{
  t.after(loadProjectData);
  const first=tables.stages.rows[0];
  const extra={...first,id:'extra',openingHand:['shoot','spring','rampart','spark']};
  const rows=[...tables.stages.rows,extra];
  loadData(undefined,{...tables,stages:{...tables.stages,rows}},sliders.parameters);
  startRun(8);
  for(let i=0;i<rows.length-1;i++){
    assert.equal(isFinalStage(i),false);
    winHere();
    assert.equal(currentScene(),'reward');
    assert.ok(restore(snapshot()));
    assert.ok(claimReward(state.rewardOptions[0]));
  }
  assert.equal(stageCount(),rows.length);
  assert.equal(stageAt(state.stageIndex).id,extra.id);
  assert.deepEqual(state.board,extra.board);
  assert.deepEqual(state.player.hand,extra.openingHand);
  assert.equal(actorAt('foe',state.stageIndex).id,extra.foe);
  assert.ok(isFinalStage(state.stageIndex));
  winHere();
  assert.equal(state.gatesCleared,rows.length);
  assert.equal(state.outcome,'won');
  assert.ok(restore(snapshot()));
});

test('改动金珠掉落牌及行动额度，换珠、掉牌与单色封顶一起采用新配置', t=>{
  t.after(loadProjectData);
  const metal=tables.elements.rows.find(row=>row.id==='metal')!;
  const rows=tables.elements.rows.map(row=>row===metal ? {...row,dropCard:'shear'} : row);
  const limits={swapsPerTurn:3,castsPerTurn:1,energyCap:5};
  const parameters=sliders.parameters.map(p=>({...p,value:limits[p.key] ?? p.value}));
  loadData(undefined,{...tables,elements:{...tables.elements,rows}},parameters);
  startRun(16);
  assert.equal(state.player.castsLeft,1);
  assert.equal(state.foe.swapsLeft,3);
  assert.equal(elementRules[metal.index].dropCard,'shear');
  swap(21,22);
  const exchange=swap(22,30)!;
  assert.deepEqual(exchange.waves[0].drops,['shear']);
  assert.equal(state.player.energy[metal.index],tuning.energyCap);
  assert.equal(state.player.swapsLeft,1);
  assert.ok(restore(snapshot()));
});
