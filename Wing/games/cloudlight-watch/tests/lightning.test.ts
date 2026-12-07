import test from 'node:test';
import assert from 'node:assert/strict';
import {c,fresh} from './fixture.ts';
import {build,type Fact} from '../src/rules.ts';
import {advanceWeapons,fireTowers} from '../src/weapons.ts';
import {combatFrames} from '../src/combatFrames.ts';

function battery() {
    const run=fresh();
    build(run,c,'cape-7','tesla');
    run.foes=[0,.9,2,2.7].map((x,i)=>{
        const route=i%2?'B':'A';
        return {id:100+i,x,z:0,yaw:0,route,travel:c.routes[route].length-i-1,hp:100,maxHp:100,type:'armor'};
    });
    return run;
}

test('三段雷链跨路依次命中，以 0.07 秒间隔造成 22、17、12 点元素伤害',()=>{
    const run=battery(),facts:Fact[]=[];
    fireTowers(run,c,0,facts);
    assert.deepEqual(run.foes.map(f=>f.hp),[78,100,100,100]);
    assert.deepEqual(run.chains[0].targets.map(f=>f.id),[100,101,102]);
    advanceWeapons(run,c,.069,facts);
    assert.equal(run.secondaryShockDamage,0);
    advanceWeapons(run,c,.001,facts);
    assert.equal(run.secondaryShockDamage,17);
    advanceWeapons(run,c,.07,facts);
    assert.deepEqual(run.foes.map(f=>f.hp),[78,83,88,100]);
    assert.equal(run.secondaryShockDamage,29);
    assert.equal(run.chains.length,0);
    assert.deepEqual(facts.filter(e=>e.kind==='arc').map(e=>e.crossRoute),[false,true,true]);
});

test('雷链锁定时检查 2.6 跳距，放电时跳过隐身者，只给真实击杀一次赏金',()=>{
    const run=battery(),facts:Fact[]=[];
    run.foes[3].x=10;
    run.foes[2].hp=4;
    fireTowers(run,c,0,facts);
    run.foes[1].hidden=true;
    advanceWeapons(run,c,.15,facts);
    advanceWeapons(run,c,.15,facts);
    assert.deepEqual(run.foes.map(f=>f.hp),[78,100,0,100]);
    assert.equal(run.secondaryShockDamage,4);
    assert.equal(run.earnedSand,c.enemies.armor.bounty);
    const isolated=battery();
    for(const foe of isolated.foes.slice(1))foe.x+=4;
    fireTowers(isolated,c,0,[]);
    assert.equal(isolated.chains.length,0);
});

test('快进跨过多次放电时，逐帧显示同一条雷链三个真实接点和跨路次序',()=>{
    const r=battery(),facts:Fact[]=[],draw=combatFrames();
    fireTowers(r,c,0,facts);
    advanceWeapons(r,c,.18,facts);
    const arcs=facts.filter(f=>f.kind==='arc');
    const other=arcs.map(f=>({...f,sourceId:f.sourceId!+100,id:f.id!+100}));
    const frame=(events:Fact[],dt:number)=>draw(events,dt,true).filter(f=>f.kind==='arc');
    assert.deepEqual(frame([...facts,...other],.016),[arcs[0]]);
    assert.deepEqual(frame([],.055),[]);
    assert.deepEqual(frame([],.035),[arcs[1]]);
    assert.deepEqual(frame([],.09),[arcs[2]]);
    assert.deepEqual(frame([],.5),[]);
});
