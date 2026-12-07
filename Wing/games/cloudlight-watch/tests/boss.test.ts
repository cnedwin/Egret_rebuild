import test from 'node:test';
import assert from 'node:assert/strict';
import { completeCape as c } from './fixture.ts';
import { advance, build, step, type Fact } from '../src/rules.ts';
import { advanceBossCinematic, cinematicClock, skipBossArrival, whalefallStep } from '../src/boss.ts';
import { newRun, report, restore, snapshot, strongestSlow, type Run } from '../src/state.ts';
import { advanceWeapons, fireTowers } from '../src/weapons.ts';

function afterEscorts() {
    const r = newRun(c);
    r.wave = c.waves.length - 1;
    r.phase = 'march';
    r.spawned = c.waves[r.wave].groups.map(g => g.afterEscorts ? 0 : g.count);
    r.waveTime = 12;
    return r;
}

function shoot(r: Run, raw: number, facts: Fact[]) {
    const foe = r.foes[0];
    r.arrows.push({id:r.nextId++,tower:'cape-1',target:foe.id,x:foe.x,z:foe.z,y:.65,speed:20,damage:raw});
    advanceWeapons(r,c,0,facts);
}

test('巡岛跨长帧累计2.4真实秒，暂停与后台不计时；鲸落跨界只推进0.242动画秒', () => {
    const r=afterEscorts(),timer=cinematicClock();
    step(r,c,c.rules.step);
    timer.sample(500,true);
    timer.sample(900,true);
    timer.sample(900,false);
    timer.sample(5800,false);
    timer.sample(6200,true);
    timer.sample(8199,true);
    advanceBossCinematic(r,c,timer.consume());
    assert.equal(r.bossPhase,1);
    assert.ok(Math.abs(r.bossClock-2.399)<1e-8);
    timer.sample(8200,true);
    advanceBossCinematic(r,c,timer.consume());
    assert.equal(r.bossPhase,2);
    shoot(r,2000,[]);
    let movement=0;
    for(const seconds of [.017,.12,.54,.52,.702]){
        movement+=whalefallStep(r.bossClock,seconds,c.tuning.bossSlow,c.rules.fallSeconds);
        advanceBossCinematic(r,c,seconds);
    }
    assert.ok(Math.abs(movement-.242)<1e-9);
    assert.equal(r.outcome,'playing');
    const resumed=restore(snapshot(r,0),c)!;
    advanceBossCinematic(resumed,c,.001);
    assert.equal(resumed.outcome,'won');
});

test('首领等待两路护卫、未出的队列和分裂子体全部离场；入镜冻结战斗，2.4 秒后交还原相机', () => {
    const r = afterEscorts(), facts: Fact[] = [];
    r.camera = {yaw:125, pitch:43, distance:30};
    r.spawned[0] = 2;
    r.waveTime = .1;
    step(r,c,c.rules.step,facts);
    assert.equal(r.bossPhase,0);
    r.waveTime = 12;
    step(r,c,c.rules.step,facts);
    assert.equal(r.foes[0].type,'shield');
    assert.equal(r.bossPhase,0);
    // A defeated brood remains a blocker until the next split-resolution step.
    Object.assign(r.foes[0],{type:'splitter',hp:0});
    step(r,c,c.rules.step,facts);
    assert.equal(r.splitChildren,2);
    assert.equal(r.foes.length,2);
    step(r,c,c.rules.step,facts);
    assert.equal(r.bossPhase,0);
    for (const child of r.foes) child.travel = c.routes.A.length;
    step(r,c,c.rules.step,facts);
    assert.equal(r.foes.length,0);
    r.shells.push({id:90,x:0,z:0,endX:1,endZ:1,age:.2,flight:1,radius:1,damage:25});
    assert.equal(build(r,c,'cape-1','arrow'),true);
    r.towers[0].cooldown = .44;
    step(r,c,c.rules.step,facts);
    const boss = r.foes[0];
    assert.deepEqual([boss.route,boss.type,boss.hp,boss.maxHp,boss.travel],['A','boss',820,820,0]);
    assert.equal(facts.filter(f => f.kind === 'bossArrival').length,1);
    const frozen = snapshot(r,0).run;
    advance(r,c,300,facts);
    assert.deepEqual(r,frozen);
    advanceBossCinematic(r,c,2.39,facts);
    assert.equal(r.bossPhase,1);
    const restored = restore(snapshot(r,6),c)!;
    advanceBossCinematic(restored,c,.01,facts);
    assert.equal(restored.bossPhase,2);
    assert.deepEqual(restored.camera,frozen.camera);
    assert.equal(restored.towers[0].cooldown,.44);
    assert.equal(restored.shells[0].age,.2);
    step(restored,c,c.rules.step,facts);
    assert.ok(Math.abs(restored.foes[0].travel-.68*c.rules.step)<1e-9);
    skipBossArrival(r);
    assert.equal(r.bossPhase,2);
    assert.deepEqual(r.camera,frozen.camera);
});

test('负山鲸首次降至410血翻甲，物防25%转5%，速度0.68转0.95，冰针减速强度减半', () => {
    const r = afterEscorts(), facts: Fact[] = [];
    step(r,c,c.rules.step,facts);
    skipBossArrival(r);
    const foe = r.foes[0];
    foe.hp = 425;
    shoot(r,20,facts);
    assert.equal(foe.hp,410);
    assert.equal(r.bossPhase,3);
    shoot(r,20,facts);
    assert.equal(foe.hp,391);
    step(r,c,c.rules.step,facts);
    assert.ok(Math.abs(foe.travel-.95*c.rules.step)<1e-9);
    assert.equal(build(r,c,'cape-1','ice'),true);
    const plot=c.plots.find(p=>p.id==='cape-1')!;
    Object.assign(foe,{x:plot.x,z:plot.z});
    fireTowers(r,c,0,facts);
    assert.equal(strongestSlow(foe),.125);
    const before=foe.travel;
    step(r,c,c.rules.step,facts);
    assert.ok(Math.abs(foe.travel-before-.95*.875*c.rules.step)<1e-9);
    assert.equal(facts.filter(e=>e.kind==='bossRupture').length,1);
});

test('改岛表的首领生命和灯位后，出场、开甲与齐灯均读取本岛配置', () => {
    const changed={...c,level:{...c.level,bossHp:200,lamps:c.level.lamps.slice(0,3)}};
    const r=afterEscorts(),facts:Fact[]=[];
    step(r,changed,changed.rules.step,facts);
    skipBossArrival(r);
    const foe=r.foes[0];
    assert.equal(foe.maxHp,200);
    r.arrows.push({id:r.nextId++,tower:'cape-1',target:foe.id,x:foe.x,z:foe.z,y:.65,speed:20,damage:134});
    advanceWeapons(r,changed,0,facts);
    assert.equal(r.bossPhase,3);
    r.arrows.push({id:r.nextId++,tower:'cape-1',target:foe.id,x:foe.x,z:foe.z,y:.65,speed:20,damage:200});
    advanceWeapons(r,changed,0,facts);
    assert.deepEqual([r.bossPhase,r.litLamps],[4,3]);
});

test('一击翻甲并击倒，六盏灯同帧亮起，慢镜1.1秒及停留0.8秒结束才发末波补给；续档只结算一次', () => {
    const r=afterEscorts(), facts:Fact[]=[];
    step(r,c,c.rules.step,facts);
    skipBossArrival(r);
    const foe=r.foes[0];
    // Hit through the normal fixed step, preserving the world pose after removal.
    r.arrows.push({id:r.nextId++,tower:'cape-1',target:foe.id,x:foe.x,z:foe.z,y:.65,speed:90,damage:1200});
    step(r,c,c.rules.step,facts);
    assert.deepEqual(facts.filter(f=>f.kind==='bossRupture'||f.kind==='bossDown').map(f=>f.kind),['bossRupture','bossDown']);
    assert.deepEqual([r.foes.length,r.outcome,r.earnedSand,report(r).litLamps,r.bossPhase],[0,'playing',30,6,4]);
    assert.deepEqual(r.bossPose,{id:foe.id,route:'A',x:foe.x,z:foe.z,yaw:foe.yaw});
    advanceBossCinematic(r,c,.9,facts);
    // Version 8 could save the fall after the live whale had already been removed.
    const oldFall=snapshot(r,8);
    oldFall.run.contentVersion=8;
    oldFall.run.bossPose!.yaw-=180;
    const loaded=restore(oldFall,c)!;
    assert.deepEqual(loaded,r);
    advance(loaded,c,30,facts);
    assert.deepEqual(loaded,r);
    advanceBossCinematic(loaded,c,.2,facts);
    assert.ok(Math.abs(loaded.bossClock-1.1)<1e-8);
    advanceBossCinematic(loaded,c,.799,facts);
    assert.equal(loaded.outcome,'playing');
    const held=restore(snapshot(loaded,8),c)!;
    advanceBossCinematic(held,c,.001,facts);
    assert.deepEqual([held.outcome,held.bossPhase,held.earnedSand],['won',4,40]);
    const settled=restore(snapshot(held,8),c)!;
    advanceBossCinematic(settled,c,2,facts);
    step(settled,c,c.rules.step,facts);
    assert.deepEqual(settled,held);
    assert.equal(facts.filter(e=>e.kind==='clear').length,1);
});

test('鲸越过晶核先于同一步的炮击，生命直接归零，岸灯与结算收入均为零', () => {
    const r=afterEscorts(), facts:Fact[]=[];
    step(r,c,c.rules.step,facts);
    skipBossArrival(r);
    r.hp=17;
    r.foes[0].travel=c.routes.A.length-.001;
    r.shells.push({id:404,x:0,z:0,endX:0,endZ:0,age:1,flight:1,radius:100,damage:8000});
    step(r,c,c.rules.step,facts);
    assert.deepEqual([r.outcome,r.hp,r.bossPhase,r.lastLeak,r.earnedSand,r.litLamps],['lost',0,5,'A',0,0]);
    assert.ok(facts.some(e=>e.kind==='bossBreach'));
    assert.ok(!facts.some(e=>e.kind==='bossDown'||e.kind==='clear'));
});

test('第4版波中存档迁移保留敌人、装填、晶砂、相机和出兵游标', () => {
    const r=newRun(c,7);
    build(r,c,'cape-1','cannon');
    r.wave=13;
    r.wait=0;
    step(r,c,c.rules.step);
    const legacy=snapshot(r,11);
    legacy.run.contentVersion=4;
    // In version 4 the idle cannon faced -Z and the north-gate enemy walked +Z.
    legacy.run.towers[0].yaw=0;
    legacy.run.foes[0].yaw=-180;
    for(const key of ['bossPhase','bossClock','bossPose','litLamps']) Reflect.deleteProperty(legacy.run,key);
    assert.deepEqual(restore(legacy,c),r);
});
