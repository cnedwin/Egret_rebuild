import test from 'node:test';
import assert from 'node:assert/strict';
import {c, fresh} from './fixture.ts';
import {location} from '../src/content.ts';
import {build,step,type Fact} from '../src/rules.ts';
import {mortarMotion, mortarMuzzle, registerMortar, shellFlight} from '../src/motion.ts';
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
    assert.deepEqual(facts.filter(e=>e.kind==='hit' && e.sourceId===shell.id).map(e=>e.id),[102,104]);
});

test('The mortar on Cape plot 3 raises before launch and locks through flight, with bounties for each victim', () => {
    const run = fresh();
    run.wait = null;
    const plot = c.plots[2], dt = c.rules.step;
    assert.ok(build(run,c,plot.id,'cannon'));
    const tower = run.towers[0], pose = mortarMotion(tower), still = mortarMotion(tower);
    const salvos: {victims:number[]; sand:number}[] = [];
    let raised = 0, peak = 0, firstShot = false;
    for (let i = 0; i < 250 && salvos.length < 3; i++) {
        const facts: Fact[] = [];
        step(run,c,dt,facts);
        const before = structuredClone(run);
        const gun = pose(run,c,plot,dt,false);
        const calm = still(run,c,plot,dt,true);
        assert.equal(calm.recoil,0);
        assert.deepEqual(run,before);
        const shell = run.shells[0];
        if (!firstShot && !shell) {
            if (gun.pitch < 0 && gun.yaw !== 180) raised++;
            assert.equal(gun.recoil,0);
            assert.equal(run.sand,70);
        }
        if (shell) {
            firstShot = true;
            const locked = Math.atan2(shell.endX-plot.x,shell.endZ-plot.z) * 180 / Math.PI;
            assert.equal(gun.yaw,locked);
            if (shell.age === 0) {
                assert.ok(raised >= 3);
                assert.equal(gun.recoil,0);
                const muzzle = {x:plot.x+.37*Math.sin(locked*Math.PI/180), y:2.12, z:plot.z+.37*Math.cos(locked*Math.PI/180)};
                assert.deepEqual(shellPosition(shell,0,c.tuning.shellArc,muzzle),muzzle);
                assert.deepEqual(shellPosition(shell,shell.flight,c.tuning.shellArc,muzzle),{x:shell.endX,y:.18,z:shell.endZ});
            }
            peak = Math.max(peak,gun.recoil);
            if (shell.age > .52) assert.ok(gun.pitch > 0 && gun.recoil === 0);
            assert.equal(calm.yaw,locked);
        }
        const impact = facts.find(e=>e.kind==='impact');
        if (impact) {
            const victims = facts.filter(e=>e.kind==='die' && e.sourceId===impact.id).map(e=>e.id!);
            salvos.push({victims,sand:run.sand});
        }
    }
    assert.ok(peak > .95);
    assert.deepEqual(salvos, [
        {victims:[1], sand:73}, {victims:[2], sand:76}, {victims:[3,4], sand:82}
    ]);
});

test('选冠后从当前炮口出膛，装座的升降、缩放和转向只影响下一发', () => {
    const shell={id:1,x:-4,z:-2,endX:3,endZ:1,age:0,flight:.72,radius:1.35,damage:30};
    const gun=(y:number)=>({
        visible:true, y, scale:1, yaw:Math.PI/2,
        localToWorld(out:number[], [x,h,z]:number[]) {
            out[0]=shell.x+this.scale*(x*Math.cos(this.yaw)+z*Math.sin(this.yaw));
            out[1]=this.y+this.scale*h;
            out[2]=shell.z+this.scale*(z*Math.cos(this.yaw)-x*Math.sin(this.yaw));
            return out;
        }
    });
    const base=gun(.32);
    registerMortar(base,'cannon');
    assert.deepEqual(mortarMuzzle(base),{x:-3.63,y:2.12,z:-2});
    for(const [branch,forward,height] of [['meteor',.61,1.36],['bloom',0,1.25]] as const){
        const top=gun(1.08);
        registerMortar(top,branch);
        const origin=mortarMuzzle(base,top);
        assert.deepEqual(origin,{x:shell.x+forward,y:1.08+height,z:shell.z});
        const flight=shellFlight(shell,origin,false);
        assert.deepEqual(flight.flash,origin);
        assert.equal(flight.visibleFrom,0);
        const head=flight.point(.18,2.8);
        top.y=1.72;top.scale=.72;top.yaw=0;
        assert.deepEqual(mortarMuzzle(base,top),{x:shell.x,y:1.72+.72*height,z:shell.z+.72*forward});
        assert.deepEqual(flight.point(.18,2.8),head);
        assert.deepEqual(flight.point(-.01,2.8),{x:shell.x+forward,y:1.08+height,z:shell.z});
        assert.deepEqual(flight.point(shell.flight,2.8),{x:3,y:.18,z:1});
        top.visible=false;
        assert.equal(mortarMuzzle(base,top),undefined);
    }
    assert.equal(mortarMuzzle(base,gun(1.08)),undefined);
    base.visible=false;
    assert.equal(mortarMuzzle(base),undefined);
});

test('替换模型没有已知炮口时省略火花，弹头和曳迹都从空中开始，落点不变', () => {
    const shell={id:1,x:-4,z:-2,endX:3,endZ:1,age:0,flight:.72,radius:1.35,damage:30};
    const flight=shellFlight(shell,undefined,false);
    assert.equal(flight.flash,undefined);
    assert.equal(flight.visibleFrom,.18);
    const first=shellPosition(shell,flight.visibleFrom,2.8);
    assert.ok(first.y>3 && first.x>shell.x);
    assert.deepEqual(flight.point(0,2.8),first);
    assert.deepEqual(flight.point(.19-.22/7,2.8),first);
    assert.deepEqual(flight.point(shell.flight,2.8),{x:3,y:.18,z:1});
    const muzzle={x:-3.39,y:2.44,z:-2};
    assert.equal(shellFlight(shell,muzzle,true).flash,undefined);
    assert.equal(shellFlight({...shell,age:.2},muzzle,false).flash,undefined);
});

test('A loaded mortar ignores air and concealed foes, and sighting cannot consume a slow', () => {
    const run = fresh(), plot = c.plots[2];
    assert.ok(build(run,c,plot.id,'cannon'));
    run.phase = 'march';
    const pose = mortarMotion(run.towers[0]);
    const fox = {id:101, type:'runner', route:'A', hp:18, maxHp:18, travel:6, ...location(c.routes.A,6)};
    const flyer = Object.values(c.enemies).find(e=>e.airborne)!;
    run.foes = [{...fox,hidden:true}, {...fox,id:102,type:flyer.id}];
    const idle = pose(run,c,plot,.4,false);
    assert.equal(idle.yaw,180);
    assert.equal(idle.recoil,0);
    run.foes[0].revealedFor = 1;
    run.foes[0].slows = [{strength:.25,remaining:.1}];
    const before = structuredClone(run);
    const tracking = pose(run,c,plot,.4,false);
    assert.notEqual(tracking.yaw,180);
    assert.ok(tracking.pitch < idle.pitch && tracking.recoil === 0);
    assert.deepEqual(run,before);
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
