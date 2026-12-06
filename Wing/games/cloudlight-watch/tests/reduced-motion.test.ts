import test from 'node:test';
import assert from 'node:assert/strict';
import { completeCape as c } from './fixture.ts';
import { newRun } from '../src/state.ts';
import { location } from '../src/content.ts';
import { battleMotion } from '../src/motion.ts';
import { advanceBossCinematic, resolveBossHit } from '../src/boss.ts';
import { arrivalCamera, cameraFrame, finaleCamera } from '../src/camera.ts';
import type { Fact } from '../src/rules.ts';

test('鲸落只在致命一击触发；减少动态时岸灯立即亮稳，镜头静止，奖励与普通模式相同', () => {
    const ordinary=battleMotion(false,false);
    const results=[];
    for(const mode of [ordinary,battleMotion(true,false),battleMotion(false,true)]){
        const r=newRun(c),facts:Fact[]=[];
        r.wave=c.waves.length-1;
        const group=c.waves[r.wave].groups.find(g=>c.enemies[g.enemy].boss)!;
        const route=c.routes[group.route];
        const hp=c.level.bossHp;
        const whale={type:group.enemy,id:1,route:route.id,travel:0,...location(route,0),hp:1,maxHp:hp};
        r.bossPhase=2;
        resolveBossHit(r,c,whale,facts);
        assert.equal(r.litLamps,0);
        assert.ok(!facts.some(e=>e.kind==='bossDown'));
        whale.hp=0;
        resolveBossHit(r,c,whale,facts);
        assert.equal(facts.filter(e=>e.kind==='bossDown').length,1);
        assert.equal(mode.lamps(r.litLamps,true,0,c.rules.lightDelay),mode.still?c.level.lamps.length:0);
        assert.equal(mode.lamps(r.litLamps,true,c.rules.lightDelay,c.rules.lightDelay),c.level.lamps.length);
        assert.equal(mode.fallRate(c.tuning.bossSlow),mode.still?1:c.tuning.bossSlow);
        assert.equal(mode.arcSegments,mode.still?1:5);
        assert.equal(mode.shellTrail,!mode.still);
        const frame=cameraFrame(r.camera,false,c.level.lens),id=c.level.lens;
        if(mode.still){
            assert.deepEqual(arrivalCamera(frame,...route.points[0],0,true,id),arrivalCamera(frame,...route.points[0],.65,true,id));
            assert.deepEqual(finaleCamera(frame,0,true,id,c.rules.fallSeconds),finaleCamera(frame,1.5,true,id,c.rules.fallSeconds));
        }
        advanceBossCinematic(r,c,c.rules.fallSeconds+c.rules.coastHold,facts);
        results.push([r.outcome,r.litLamps,r.sand,r.hp]);
    }
    assert.deepEqual(results[0],results[1]);
    assert.deepEqual(results[1],results[2]);
});
