import test from 'node:test';
import assert from 'node:assert/strict';
import {campaignCape as c} from './fixture.ts';
import {newRun,restore,snapshot,report,type Run} from '../src/state.ts';
import {build,selectCrown,step,upgrade,type Fact} from '../src/rules.ts';
import {chooseOrder} from '../src/autoplay.ts';

function playFrame(r:Run,defend=true){
    const order=defend?chooseOrder(r,c):null;
    const facts:Fact[]=[];
    if(order){
        const paid=order.branch?selectCrown(r,c,order.plot,order.branch,facts):
            (order.level??1)>1?upgrade(r,c,order.plot,facts,order.level!-1):build(r,c,order.plot,order.type,facts);
        assert.ok(paid);
    }
    step(r,c,c.rules.step,facts);
    return facts;
}

test('十四波混编实战能从零塔位到胜负，所有塔冠按价购入，护盾、显形与治疗均真实生效',t=>{
    const seconds:number[]=[], incomes:number[]=[],spends:number[]=[];
    let won=0,emptyLosses=0,peakEnemies=0,peakShots=0;
    for(let seed=1;seed<=12;seed++){
        const r=newRun(c,seed), empty=newRun(c,seed);
        let revealed=0,healed=0;
        for(let i=0;i<12000 && r.outcome==='playing';i++){
            const facts=playFrame(r);
            if(empty.outcome==='playing')playFrame(empty,false);
            revealed+=facts.filter(f=>f.kind==='reveal').length;
            healed+=facts.filter(f=>f.kind==='heal').length;
            peakEnemies=Math.max(peakEnemies,r.foes.length);
            peakShots=Math.max(peakShots,r.shells.length+r.arrows.length);
            assert.ok(r.sand>=0);
            assert.equal(r.sand,c.level.sand+r.earnedSand-r.spent);
        }
        assert.notEqual(r.outcome,'playing');
        if(empty.outcome==='lost')emptyLosses++;
        if(r.outcome==='lost')continue;
        won++;
        const stats=report(r);
        assert.ok(revealed>0 && healed>0 && r.healedHp>0 && r.absorbedByShield>0);
        assert.ok(stats.crownedTowerCount>=1);
        assert.equal(stats.splitChildren,22);
        assert.equal(stats.waveNumber,14);
        assert.ok(r.elapsed>=180 && r.elapsed<=300);
        assert.ok(r.earnedSand>=.75*726 && r.earnedSand<=726);
        seconds.push(r.elapsed);incomes.push(r.earnedSand);spends.push(r.spent);
    }
    assert.ok(won>=9);assert.equal(emptyLosses,12);
    seconds.sort((a,b)=>a-b);
    t.diagnostic('balance '+JSON.stringify({runs:12,wins:won,winRate:won/12,emptyLosses,minutes:seconds[Math.floor(seconds.length/2)]/60,
        p10:seconds[1],p90:seconds.at(-2),earnedRange:[Math.min(...incomes),Math.max(...incomes)],
        spentRange:[Math.min(...spends),Math.max(...spends)],peakEnemies,peakShots}));
});

test('折影狐隐身期间续档，保留已选塔冠，逐步重演相同的尾段',()=>{
    const r=newRun(c,1);
    for(let i=0;i<12000 && r.outcome==='playing' && !r.foes.some(f=>f.type==='cloak'&&f.hidden);i++)playFrame(r);
    assert.ok(r.foes.some(f=>f.type==='cloak'&&f.hidden));
    assert.ok(r.towers.some(t=>t.branch));
    const resumed=restore(snapshot(r,0),c)!;
    while(r.outcome==='playing'){
        assert.deepEqual(playFrame(r),playFrame(resumed));
    }
    assert.deepEqual(resumed,r);
});
