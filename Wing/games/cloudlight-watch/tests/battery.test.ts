import test from 'node:test';
import assert from 'node:assert/strict';
import {c,fresh} from './fixture.ts';
import {build,step,type Fact} from '../src/rules.ts';
import {chooseOrder} from '../src/autoplay.ts';
import {restore,snapshot,SAVE_VERSION} from '../src/state.ts';

test('十二个种子凭 135 初始晶砂在汇流口布炮、雷双塔，真实波次出现跨队跳电',t=>{
    const result=[];
    for(let seed=1;seed<=12;seed++){
        const run=fresh(seed);
        let impacts=0,cross=0,peak=0;
        const purchases:number[]=[];
        for(let i=0;i<9000&&run.outcome==='playing';i++){
            const order=chooseOrder(run,c);
            if(order){
                assert.ok(build(run,c,order.plot,order.type));
                purchases.push(run.sand);
            }
            const facts:Fact[]=[];
            step(run,c,c.rules.step,facts);
            peak=Math.max(peak,run.shells.length);
            cross+=facts.filter(f=>f.kind==='arc'&&f.crossRoute).length;
            impacts+=facts.filter(f=>f.kind==='impact').length;
        }
        assert.deepEqual(purchases.slice(0,2),[70,0]);
        assert.deepEqual(run.towers.slice(0,2).map(f=>f.type),['cannon','tesla']);
        assert.equal(run.outcome,'won');
        assert.ok(run.elapsed>=24 && run.elapsed<=90);
        assert.ok(run.earnedSand>=.75*105 && run.earnedSand<=105);
        assert.ok(peak>=1 && cross>=1 && impacts>=1 && run.secondaryShockDamage>0);
        assert.equal(run.sand,135+run.earnedSand-run.spent);
        result.push({outcome:run.outcome,seed,cross,impacts,secondary:run.secondaryShockDamage,life:run.hp,seconds:run.elapsed});
    }
    const wins=result.filter(run=>run.outcome==='won').length;
    t.diagnostic('balance '+JSON.stringify({runs:result.length,wins,winRate:wins/result.length,...result[0]}));
});

test('在途炮弹与尚未跳完的雷链支持精确续战，旧版存档补入空弹道',()=>{
    const run=fresh();
    for(let i=0;i<1600 && !(run.shells.length&&run.chains.length);i++){
        const order=chooseOrder(run,c);
        if(order)build(run,c,order.plot,order.type);
        step(run,c,c.rules.step);
    }
    assert.ok(run.shells.length && run.chains.length);
    const saved=snapshot(run,12);
    const copy=restore(saved,c)!;
    for(let i=0;i<500;i++){step(run,c,c.rules.step);step(copy,c,c.rules.step);}
    assert.deepEqual(copy,run);
    const legacy=JSON.parse(JSON.stringify(saved));
    legacy.run.contentVersion=1;
    delete legacy.run.shells;delete legacy.run.chains;delete legacy.run.secondaryShockDamage;
    const old=restore(legacy,c)!;
    assert.deepEqual([old.shells,old.chains,old.secondaryShockDamage,old.contentVersion],[[],[],0,SAVE_VERSION]);
});
