import { sheets, tables, tuning } from './project.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { newCampaign, purchaseResearch, researchEligibility } from '../src/campaign.ts';
import * as data from '../src/data.ts';
import { SAVE_VERSION, type Archive } from '../src/state.ts';
import { completeCape } from './fixture.ts';

const nodes = completeCape.research;

test('三线可交替投入，十二节点合计十五芯，各自检查前置并只从档案扣款一次', () => {
    let profile = newCampaign(completeCape.levels);
    assert.equal(researchEligibility(profile, undefined), 'unknown');
    assert.equal(researchEligibility(profile, nodes.find(n => n.id === 'stockpile')), 'unaffordable');
    profile.wicks = 15;
    assert.equal(purchaseResearch(profile, nodes.find(n => n.id === 'reclaim')).status, 'locked');
    for (const node of [...nodes].sort((a,b) => a.rank - b.rank)) {
        const before = profile.wicks;
        const purchase = purchaseResearch(profile, node);
        assert.equal(purchase.status, 'purchased');
        if (purchase.status !== 'purchased') assert.fail('unreachable');
        assert.equal(profile.wicks, before);
        assert.equal(purchase.profile.wicks, before - node.cost);
        profile = purchase.profile;
        assert.equal(purchaseResearch(profile, node).status, 'owned');
    }
    assert.deepEqual([profile.learned.length, profile.wicks], [12, 0]);
});

test('六版战中存档可购买研究；拒写可重试，续玩仍用旧数值，下一次出征才收到备料', () => {
    let archive: Archive | null = null;
    let writes = 0;
    let upgrades = 0;
    let scene = '';
    let storage: 'ok' | 'refuse' | 'throw' = 'ok';
    let configured: { version: number; migrations: Record<number,(value: Archive) => Archive> };
    const w = {
        table: (id: string) => sheets[id].rows,
        progress: { configure(v: typeof configured) { configured = v; }, load: () => structuredClone(archive),
            save(_slot: string, value: Archive) {
                writes++;
                if (storage === 'refuse') return false;
                if (storage === 'throw') throw Error('storage unavailable');
                archive = structuredClone(value);
                return true;
            }},
        commercial: { track(event: string) { if (event === 'upgrade') upgrades++; } },
        scenes: { goto(id: string) { scene = id; } }
    } as unknown as data.Wing;
    data.loadData(w, tables, tuning);
    data.begin(w);
    Object.assign(data.run, { wave: 14, hp: 8, bossPhase: 4, outcome: 'won' });
    data.save(w);
    assert.equal(data.campaign.wicks, 4);
    data.beginIsland(w, 'ring');
    Object.assign(data.run, { wave: 4, elapsed: 123.4, sand: 46 });
    data.save(w);
    data.selectIsland(w, 'cape');
    archive!.run.contentVersion = 6;
    Reflect.deleteProperty(archive!.campaign!, 'learned');
    Reflect.deleteProperty(archive!.run, 'research');
    assert.equal(configured!.version, SAVE_VERSION);
    archive = configured!.migrations[6](archive!);
    data.loadData(w, tables, tuning);
    assert.deepEqual(data.campaign.learned, []);
    const checkpoint = structuredClone(data.run);
    const beforeDisk = structuredClone(archive);
    const beforeWrites = writes;
    assert.equal(data.buyResearch(w, 'missing'), 'unknown');
    assert.equal(data.buyResearch(w, 'reclaim'), 'locked');
    assert.equal(writes, beforeWrites);
    for (const failure of ['refuse', 'throw'] as const) {
        storage = failure;
        assert.equal(data.buyResearch(w, 'stockpile'), 'saveFailed');
        assert.deepEqual(archive, beforeDisk);
        assert.deepEqual([data.campaign.wicks, data.campaignReport().learnedNodes, upgrades], [4, 0, 0]);
    }
    storage = 'ok';
    assert.equal(data.buyResearch(w, 'stockpile'), 'purchased');
    assert.equal(data.buyResearch(w, 'stockpile'), 'owned');
    assert.equal(data.buyResearch(w, 'reclaim'), 'purchased');
    assert.equal(upgrades, 2);
    assert.deepEqual(data.run, checkpoint);
    data.loadData(w, tables, tuning);
    data.resume({} as data.Game, w);
    assert.equal(scene, 'arena');
    assert.deepEqual(data.run, checkpoint);
    assert.deepEqual([data.campaign.selectedIsland, data.campaign.wicks, data.campaignReport().learnedNodes], ['ring', 2, 2]);
    assert.equal(data.beginIsland(w, 'crown'), false);
    const capeDeparture = data.departureConflict(w, 'cape')!;
    assert.equal(data.restartIsland(w, 'cape', null, capeDeparture), true);
    assert.equal(data.run.sand, 150);
    assert.equal(data.campaign.wicks, 2);
    for (const id of ['ring', 'crown']) {
        const conflict = data.departureConflict(w, id);
        assert.equal(conflict ? data.restartIsland(w, id, null, conflict) : data.beginIsland(w, id), true);
        assert.equal(data.run.sand, data.content.level.sand + 15);
        Object.assign(data.run, { wave: data.content.waves.length - 1, hp: 20, bossPhase: 4, outcome: 'won' });
        data.save(w);
    }
    const finalBalance = data.campaign.wicks;
    data.resume({} as data.Game, w);
    assert.equal(scene, 'finale');
    assert.equal(data.campaign.wicks, finalBalance);
    assert.equal(data.beginIsland(w, 'cape'), true);
    assert.deepEqual([data.run.sand, data.run.towers.length, data.campaign.learned.length], [150, 0, 2]);
});
