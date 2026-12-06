import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh } from './fixture.ts';
import { advanceHealing } from '../src/healing.ts';
import { refreshFields } from '../src/fields.ts';
import { callWave, step, type Fact } from '../src/rules.ts';
import { report, restore, snapshot, type Enemy } from '../src/state.ts';
import { advanceWeapons, visible } from '../src/weapons.ts';

function enemy(id: number, type: string, x = 0): Enemy {
    const hp = c.enemies[type].hp;
    return { id, type, x, z:0, yaw:0, travel:0, route:'A', hp, maxHp:hp };
}

test('缝灯蛾在 2.1 秒张灯，2.5 秒给 2.4 格内血量比例最低且最早出生的其他生物治疗 12', () => {
    const run = fresh(), facts: Fact[] = [];
    const moth = {...enemy(10,'healer'), hp:1};
    const early = {...enemy(3,'runner'), hp:5, maxHp:20};
    const late = {...enemy(4,'armor'), hp:10, maxHp:40};
    const outside = {...enemy(2,'runner',2.41), hp:1};
    const healthy = {...enemy(1,'runner'), hp:6, maxHp:20};
    run.foes = [late,moth,outside,healthy,early];
    for (let i=0; i<62; i++) advanceHealing(run,c,1/30,facts);
    assert.equal(facts.length,0);
    advanceHealing(run,c,1/30,facts);
    assert.equal(moth.windingUp,true);
    assert.deepEqual(facts.map(f=>[f.kind,f.id]),[['healWindup',10]]);
    const loaded = restore(snapshot(run,0),c)!;
    const continued: Fact[] = [];
    for(let i=0;i<12;i++) {
        advanceHealing(run,c,1/30,facts);
        advanceHealing(loaded,c,1/30,continued);
    }
    assert.deepEqual(loaded,run);
    assert.equal(moth.windingUp,false);
    assert.deepEqual(continued.map(f=>[f.kind,f.id,f.amount,f.sourceId]),[['heal',3,12,10]]);
    assert.deepEqual(run.foes.map(f=>f.hp),[10,1,1,6,17]);
    late.hp = late.maxHp;
    healthy.hp = healthy.maxHp;
    for (let i=0;i<75;i++) advanceHealing(run,c,1/30,facts);
    assert.equal(early.hp,20);
    assert.equal(report(run).healedHp,15);
});

test('镜盾龟从真实波次获得独立的 32 点基础盾；岛屿强度放大护盾和生命，波次成长仅放大生命', () => {
    const g = { enemy:'shield', route:'A', count:1, at:0, interval:1 };
    const content = {...c,level:{...c.level,strength:1.25},waves:c.waves.map(w=>({...w,groups:[g]}))};
    const run = fresh();
    run.wave = 2;
    callWave(run);
    step(run,content,1/30);
    const turtle = run.foes[0];
    assert.equal(turtle.shield,40);
    assert.equal(turtle.hp,Math.ceil(48*1.25*1.14));
    const facts: Fact[] = [];
    run.arrows.push({id:5,tower:'cape-1',target:turtle.id,x:turtle.x,z:turtle.z,y:.65,speed:18,damage:50});
    advanceWeapons(run,content,1/30,facts);
    assert.deepEqual([turtle.shield,turtle.hp,run.absorbedByShield],[0,turtle.maxHp-9,40]);
    assert.equal(facts.find(f=>f.kind==='shieldHit')?.broken,true);
});

test('折影狐出生先现 2 秒，隐 2 秒再现；已离弦的箭验命中可见性，隐身与技能时钟可读档续行', () => {
    const run = fresh(), facts: Fact[] = [];
    const fox = enemy(99,'cloak');
    run.foes = [fox];
    assert.ok(visible(fox));
    for(let i=0;i<59;i++) refreshFields(run,c,1/30,facts);
    assert.ok(visible(fox));
    run.arrows.push({id:101,tower:'cape-1',target:fox.id,x:fox.x,z:fox.z,y:.65,damage:20,speed:18});
    refreshFields(run,c,1/30,facts);
    assert.equal(visible(fox),false);
    advanceWeapons(run,c,1/30,facts);
    assert.equal(run.arrows.length,0);
    assert.equal(fox.hp,34);
    const loaded = restore(snapshot(run,0),c)!;
    for(let i=0;i<60;i++) {
        refreshFields(run,c,1/30,facts);
        refreshFields(loaded,c,1/30);
    }
    assert.deepEqual(loaded,run);
    assert.ok(visible(fox));
    assert.equal(facts.filter(f=>f.kind==='reveal' && f.id===99).length,1);
});

test('治疗、护盾和隐身敌漏过分别扣 1、2、1 命；击杀分别付 5、6、5 砂，仅领一次', () => {
    for (const [type,leak,bounty] of [['healer',1,5],['shield',2,6],['cloak',1,5]] as const) {
        const content = {...c,waves:[{...c.waves[0],groups:[{enemy:type,route:'A',count:1,at:0,interval:1}]}]};
        for (const escaped of [true,false]) {
            const run = fresh(), events: Fact[] = [];
            callWave(run);
            step(run,content,c.rules.step,events);
            const foe = run.foes[0];
            if (escaped) {
                foe.travel = c.routes.A.length-.001;
            } else {
                run.arrows.push({id:44,tower:'cape-1',target:foe.id,x:foe.x,z:foe.z,y:.65,damage:1000,speed:18});
            }
            step(run,content,c.rules.step,events);
            step(run,content,c.rules.step,events);
            assert.equal(run.hp,c.level.hp-(escaped?leak:0));
            assert.equal(run.earnedSand,content.waves[0].reward+(escaped?0:bounty));
            assert.equal(events.filter(f=>f.kind==='die').length,escaped?0:1);
            assert.equal(run.outcome,'won');
        }
    }
});
