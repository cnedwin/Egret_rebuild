import { compile, tables } from './project.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { newCampaign, startSortie, settleSortie, recoverCampaign, campaignStats,
    purchaseResearch, resultScene } from '../src/campaign.ts';
import { snapshot } from '../src/state.ts';
import { chooseOrder } from '../src/autoplay.ts';
import { step, build, upgrade, selectCrown, type Fact } from '../src/rules.ts';
import { advanceBossCinematic, bossCinematicActive } from '../src/boss.ts';


test('完整航程按十五、十八、二十波靠港，越岛保留研究；途中续档仍能点亮六、八、十盏岸灯', t => {
    let profile = newCampaign(tables.levels);
    const scenes: string[] = [], waves: number[] = [], lamps: number[] = [];
    for (const level of tables.levels) {
        const c = compile(tables,level.id);
        let run = startSortie(profile,c)!;
        assert.equal(resultScene(run,c.levels),'arena');
        const received = new Set<string>();
        let reloaded = false;
        for (let tick = 0; tick < 30000 && run.outcome === 'playing'; tick++) {
            const facts: Fact[] = [];
            if (bossCinematicActive(run)) advanceBossCinematic(run,c,c.rules.step,facts);
            else {
                const order = chooseOrder(run,c);
                if (order?.branch) assert.ok(selectCrown(run,c,order.plot,order.branch,facts));
                else if (order && (order.level ?? 1) > 1) assert.ok(upgrade(run,c,order.plot,facts,order.level!-1));
                else if (order) assert.ok(build(run,c,order.plot,order.type,facts));
                step(run,c,c.rules.step,facts);
            }
            for (const fact of facts) received.add(fact.kind);
            if (!reloaded && run.bossPhase===4 && run.bossClock>.6) {
                const saved = recoverCampaign(snapshot(run,0,profile),c)!;
                assert.deepEqual(saved.run,run);
                profile = saved.campaign;
                run = saved.run;
                reloaded = true;
            }
        }
        assert.ok(reloaded);
        assert.equal(run.outcome,'won');
        for(const kind of ['impact','arc','bossArrival','bossRupture','bossDown']) assert.ok(received.has(kind),kind);
        scenes.push(resultScene(run,c.levels));
        waves.push(run.wave+1);
        lamps.push(run.litLamps);
        const receipt = settleSortie(profile,run,c)!;
        assert.equal(receipt.stars,3);
        assert.equal(receipt.earnedWicks,5);
        for (const node of c.research) {
            const order = purchaseResearch(profile,node);
            if(order.status==='purchased') profile=order.profile;
        }
        const saved = recoverCampaign(snapshot(run,0,profile),c)!;
        assert.equal(saved.campaign.wicks,0);
        assert.deepEqual(saved.campaign.receipt,receipt);
        profile = saved.campaign;
    }
    assert.deepEqual(scenes,['landfall','landfall','finale']);
    assert.deepEqual(waves,[15,18,20]);
    assert.deepEqual(lamps,[6,8,10]);
    assert.deepEqual(campaignStats(profile,tables.levels),{campaignStars:9,wicks:0,clearedIslands:3,campaignComplete:true});
    assert.equal(profile.learned.length,12);
    const cape = compile(tables,'cape');
    const replay = startSortie(profile,cape)!;
    assert.equal(replay.sand,150);
    assert.equal(replay.towers.length,0);
    for(let i=0;i<5000 && replay.outcome==='playing';i++) step(replay,cape,cape.rules.step);
    assert.equal(resultScene(replay,cape.levels),'end');
    assert.equal(settleSortie(profile,replay,cape)!.earnedWicks,0);
    assert.equal(profile.best.cape,3);
    t.diagnostic('voyage '+JSON.stringify({waves,lamps,stars:9,learned:12}));
});
