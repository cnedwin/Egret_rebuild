import test from 'node:test';
import assert from 'node:assert/strict';
import {fullCape as c} from './fixture.ts';
import {newRun,report,restore,snapshot} from '../src/state.ts';
import {build,upgrade,step,type Fact} from '../src/rules.ts';
import {chooseOrder} from '../src/autoplay.ts';

function voyage(seed:number,defend=true){
    const run=newRun(c,seed), stats={maxBoost:0,maxFrost:0,maxEnemies:0,maxShots:0,airHits:0,cross:0};
    for(let frame=0;frame<10000 && run.outcome==='playing';frame++){
        const order=defend && chooseOrder(run,c);
        if(order){
            const placed=order.level>1?upgrade(run,c,order.plot,[],order.level-1):build(run,c,order.plot,order.type);
            assert.ok(placed);
        }
        const airborne=new Set(run.foes.filter(e=>c.enemies[e.type].airborne).map(e=>e.id));
        const facts:Fact[]=[];
        step(run,c,c.rules.step,facts);
        const state=report(run);
        stats.airHits+=facts.filter(f=>f.kind==='hit'&&airborne.has(f.id)).length;
        stats.cross+=facts.filter(f=>f.kind==='arc'&&f.crossRoute).length;
        stats.maxEnemies=Math.max(stats.maxEnemies,run.foes.length);
        stats.maxShots=Math.max(stats.maxShots,run.shells.length+run.arrows.length);
        stats.maxBoost=Math.max(stats.maxBoost,state.boostedTowerCount);
        stats.maxFrost=Math.max(stats.maxFrost,state.strongestSlow);
        assert.equal(run.sand,135+run.earnedSand-run.spent);
    }
    return {run,stats};
}

test('七波实战用击杀和补给配齐五塔，能对空、分裂、减速、加速和升至三级',t=>{
    const runs=Array.from({length:12},(_,i)=>voyage(i+1));
    const wins=runs.filter(({run})=>run.outcome==='won');
    const emptyLosses=runs.filter(({run})=>voyage(run.seed,false).run.outcome==='lost').length;
    const costs=wins.map(({run})=>run.spent);
    const seconds=wins.map(({run})=>run.elapsed).sort((a,b)=>a-b);
    const incomes=wins.map(({run})=>run.earnedSand);
    assert.ok(wins.length>=9);
    assert.equal(emptyLosses,12);
    for(const {run,stats} of wins){
        assert.equal(run.wave,6);
        assert.equal(new Set(run.towers.map(tower=>tower.type)).size,5);
        assert.equal(report(run).highestTowerLevel,3);
        assert.ok(stats.maxFrost>=.25&&stats.maxBoost>=2&&stats.airHits>0&&stats.cross>0);
        assert.equal(run.splitChildren,6);
        assert.ok(run.earnedSand>=.75*295&&run.earnedSand<=295);
        assert.ok(run.elapsed>=90 && run.elapsed<=150);
        const resumed=restore(snapshot(run,run.hp),c)!;
        step(resumed,c,c.rules.step);
        assert.deepEqual(resumed,run);
    }
    t.diagnostic('balance '+JSON.stringify({runs:runs.length,wins:wins.length,winRate:wins.length/runs.length,emptyLosses,
        p10:seconds[1],median:seconds[Math.floor(seconds.length/2)],p90:seconds[seconds.length-2],
        earnedRange:[Math.min(...incomes),Math.max(...incomes)],spentRange:[Math.min(...costs),Math.max(...costs)],
        peakEnemies:Math.max(...wins.map(s=>s.stats.maxEnemies)),peakShots:Math.max(...wins.map(s=>s.stats.maxShots))}));
});
