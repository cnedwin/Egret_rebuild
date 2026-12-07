import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './fixture.ts';
import { content, installTables,loadData,feel } from '../src/data.ts';
import { state } from '../src/state.ts';
import { newRun, corridorAimAngle, fireShot, simulateShot, claimUpgrade, selectTube, enemyPoint, impactEnemy } from '../src/rules.ts';
import { mountPrint } from '../src/scenes/prints.ts';

test('仅追加一筒并指定画槽，第十一筒可正常领签、挂画、发射并炸中邻格',async()=>{
  const original=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8'));
  const sheets=structuredClone(original);
  const tube={...sheets.firecrackers.rows.find((r:{id:string})=>r.id==='bloom'),
    id:'peony',slot:'spring-peony',zh:'牡丹盏',en:'Peony Cup'};
  sheets.firecrackers.rows.push(tube);
  try {
    installTables(sheets);
    newRun(1);newRun(8);
    fireShot(corridorAimAngle());simulateShot();
    assert.ok(state.draftOffers.includes('new-peony'));
    assert.ok(claimUpgrade('new-peony'));selectTube(tube.id);
    assert.equal(content.upgrades['level-peony'].target,tube.id);
    const shot=fireShot(0)!;
    assert.equal(shot.projectiles[0].tubeId,tube.id);
    const target=state.enemies.find(a=>state.enemies.some(b=>a!==b&&Math.hypot(enemyPoint(a).x-enemyPoint(b).x,enemyPoint(a).y-enemyPoint(b).y)<=tube.blastRadius))!;
    const impact=impactEnemy(shot.projectiles[0].id,target.id)!;
    assert.equal(impact.blastRadius,tube.blastRadius);assert.ok(impact.hits.length>=2);
    const url='assets/spring-peony.png';
    const frame={graphics:{clear(){}},isDisposed:false};
    const loaded:string[]=[];
    const game={sprite:()=>frame,image:async(src:string)=>{loaded.push(src);return {};}};
    const w={slots:{[tube.slot]:url},tag(){}};
    assert.equal(mountPrint(game as never,w as never,content.tubes[tube.id].slot,{x:225,y:270}),frame);
    assert.deepEqual(loaded,[url]);
  } finally { installTables(original); }
});


test('增加一道阵谱与一门同类手艺，无需更改终波号或手艺清单',async()=>{
  const original=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8'));
  const sheets=structuredClone(original);
  const waves=sheets.waves.rows;
  waves.push({...waves.at(-1),id:'lantern-return',number:waves.length+1});
  const crafts=sheets.permanentUpgrades.rows;
  const originalCraft=crafts.find((row:{effect:string})=>row.effect==='gateHp');
  const extra={...originalCraft,id:'spare-door',prices:[1],values:[3]};
  crafts.push(extra);
  try {
    installTables(sheets);
    newRun();
    const {purchase,gateCapacity}=await import('../src/workshop.ts');
    assert.equal(state.runLength,waves.length);
    assert.equal(content.rules.fullNight,waves.length);
    state.wallet=originalCraft.prices[0]+extra.prices[0];
    assert.ok(purchase('craft',extra.id,0) && purchase('craft',originalCraft.id,0));
    assert.equal(gateCapacity(),content.rules.gateHp);
    newRun();
    assert.equal(state.hp,content.rules.gateHp+extra.values[0]+originalCraft.values[0]);
  } finally { installTables(original); }
});

test('混合加载优先采用编辑器改动，缺失的表和调节值回到游戏自己的配置',async()=>{
  const tables=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8'));
  const tuning=JSON.parse(readFileSync(new URL('../tuning.json',import.meta.url),'utf8'));
  const defaults=Object.fromEntries(tuning.parameters.map((p:{key:string;value:number})=>[p.key,p.value]));
  const liveRules={...tables.runRules.rows[0],ammo:tables.runRules.rows[0].ammo+1};
  const previous=globalThis.fetch;
  const requests=new Set<string>();
  const host={
    table:(id:string,fallback:unknown[])=>id==='runRules'?[liveRules]:fallback,
    tune:(key:string,fallback:number)=>key==='hitShake'?0:fallback
  } as Parameters<typeof loadData>[0];
  try {
    globalThis.fetch=async url=>{
      const name=new URL(String(url)).pathname.split('/').pop()!;
      requests.add(name);
      assert.ok(['tables.json','tuning.json'].includes(name));
      return Response.json(name==='tables.json'?tables:tuning);
    };
    await loadData(host);
    assert.deepEqual(requests,new Set(['tables.json','tuning.json']));
    assert.equal(content.rules.ammo,liveRules.ammo);
    assert.deepEqual(content.waves,tables.waves.rows);
    assert.equal(feel(host,'hitShake'),0);
    assert.equal(feel(host,'hitStop'),defaults.hitStop);
  } finally { globalThis.fetch=previous;installTables(tables); }
});
