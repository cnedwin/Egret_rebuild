import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh } from './fixture.ts';
import { location } from '../src/content.ts';
import { advance, build, callWave, step } from '../src/rules.ts';
import { newCampaign, startSortie } from '../src/campaign.ts';
import { snapshot, restore } from '../src/state.ts';
test('两条航路均抵达岛心，弧长插值在西栈桥转弯', () => {
    const road = c.routes.A;
    assert.deepEqual(location(road, 4), { x: -6, z: 3, yaw: 90 });
    for (const route of Object.values(c.routes)) {
        const p = location(route, route.length);
        assert.ok(Math.hypot(p.x, p.z) < 1e-8);
    }
});
test('常规出征四秒派出一只掠风兽，相隔 0.72 秒派第二只', () => {
    const r = fresh();
    for (let i = 0; i < 119; i++)
        step(r, c, c.rules.step);
    assert.equal(r.foes.length, 0);
    step(r, c, c.rules.step);
    assert.equal(r.foes[0].route, 'A');
    for (let i = 0; i < 22; i++)
        step(r, c, c.rules.step);
    assert.equal(r.foes.length, 2);
    assert.ok(r.foes[0].travel > r.foes[1].travel);
});

test('首次守岛可无限布防和续档；建塔或主动迎敌才派出首队', () => {
    const campaign=newCampaign(c.levels);
    const run=startSortie(campaign,c)!;
    advance(run,c,60,[]);
    assert.deepEqual([run.phase,run.wait,run.foes.length,run.sand,run.elapsed],['prepare',null,0,135,0]);
    assert.equal(build(run,c,'missing','arrow'),false);
    const loaded=restore(snapshot(run,0,campaign),c)!;
    advance(loaded,c,8,[]);
    assert.equal(loaded.wait,null);
    assert.ok(build(loaded,c,c.plots[0].id,'arrow'));
    step(loaded,c,c.rules.step);
    assert.deepEqual([loaded.phase,loaded.foes.length,loaded.sand],['march',1,95]);

    callWave(run);
    step(run,c,c.rules.step);
    assert.deepEqual([run.phase,run.foes.length,run.sand],['march',1,135]);
    for(let i=0;i<1800 && run.wave===0;i++)step(run,c,c.rules.step);
    assert.equal(run.wave,1);
    assert.equal(run.wait,4);
    advance(run,c,3.9,[]);
    assert.equal(run.phase,'prepare');
    advance(run,c,.1,[]);
    assert.equal(run.phase,'march');
    assert.equal(startSortie(campaign,c)!.wait,4);
});

test('旧首航准备档可安心选塔，已发出的迎敌命令仍然有效',()=>{
    const archive=snapshot(fresh(),0);
    archive.run.contentVersion=7;
    archive.run.wait=.6;
    assert.equal(restore(archive,c)!.wait,null);
    archive.run.wait=0;
    assert.equal(restore(archive,c)!.wait,0);
    archive.run.runId=2;
    archive.run.wait=.6;
    assert.equal(restore(archive,c)!.wait,.6);
});
