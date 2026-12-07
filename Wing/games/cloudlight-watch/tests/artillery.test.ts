import test from 'node:test';
import assert from 'node:assert/strict';
import {c, fresh} from './fixture.ts';
import {location} from '../src/content.ts';
import {build,step,type Fact} from '../src/rules.ts';
import {advanceWeapons, fireTowers, shellPosition} from '../src/weapons.ts';

test('炮弹预判 0.72 秒的路径，在固定落点对 1.35 内地面敌人造成 30 点物理伤害', () => {
    const run = fresh();
    const content = {...c, enemies:{...c.enemies, flyer:{...c.enemies.runner,id:'flyer',airborne:true}}};
    assert.ok(build(run,content,'cape-3','cannon'));
    const first = {id:101, route:'A', type:'runner', hp:100, maxHp:100, travel:8, ...location(c.routes.A,8)};
    run.foes = [first];
    const facts:Fact[] = [];
    fireTowers(run,content,0,facts);
    assert.equal(run.shells.length,1);
    const shell = run.shells[0];
    const end = location(c.routes.A,first.travel+.72*content.enemies.runner.speed);
    assert.deepEqual([shell.endX,shell.endZ,shell.flight,shell.radius],[end.x,end.z,.72,1.35]);
    assert.ok(shellPosition(shell,.36,2.8).y>shellPosition(shell,0,2.8).y);
    first.x=end.x+3;
    const nearby = (id:number,offset:number,type='runner',hidden=false) => ({...first,id,x:end.x+offset,z:end.z,type,hidden});
    run.foes.push(nearby(102,1.34),nearby(103,1.36),nearby(104,0,'armor'),nearby(105,0,'flyer'),nearby(106,0,'runner',true));
    advanceWeapons(run,content,.71,facts);
    assert.ok(run.foes.every(f=>f.hp===100));
    advanceWeapons(run,content,.01,facts);
    assert.deepEqual(run.foes.map(f=>f.hp),[100,70,100,85,100,100]);
    assert.equal(run.shells.length,0);
    assert.equal(facts.filter(e=>e.kind==='impact').length,1);
});

test('波末敌人已经离场时，在途炮弹仍先落地，然后发放补给',()=>{
    const run=fresh();
    run.phase='march';
    run.spawned=c.waves[0].groups.map(group=>group.count);
    run.shells.push({id:900,x:1,z:1,endX:0,endZ:0,age:0,flight:.72,radius:1.35,damage:30});
    const facts:Fact[]=[];
    for(let i=0;i<21;i++)step(run,c,1/30,facts);
    assert.equal(run.wave,0);
    assert.equal(run.earnedSand,0);
    step(run,c,1/30,facts);
    assert.deepEqual(facts.map(e=>e.kind),['impact','clear']);
    assert.equal(run.wave,1);
    assert.equal(run.earnedSand,c.waves[0].reward);
});

test('弹道拖尾取自真实弹道过去0.22秒，连续四帧越过顶点，落点保持锁定',()=>{
    const shell={id:1,x:-4,z:-3,endX:3,endZ:1,age:0,flight:.72,radius:1.35,damage:30};
    const frames=[0,1,2,3].map(i=>shellPosition(shell,i/6,2.8));
    assert.ok(frames[1].y>frames[0].y && frames[2].y>frames[1].y && frames[3].y<frames[2].y);
    assert.ok(frames.every((point,i)=>!i||point.x>frames[i-1].x));
    const tail=shellPosition(shell,.5-.22,2.8);
    assert.ok(tail.y>frames[3].y && tail.x<frames[3].x && tail.z<frames[3].z);
    assert.deepEqual(shellPosition(shell,.72,2.8),{x:3,y:.18,z:1});
});
