import { compile, sheets, tables, tuning } from './project.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { type Content } from '../src/content.ts';
import { campaignStats, islandOpen, newCampaign, recoverCampaign, settleSortie, startSortie, type Campaign } from '../src/campaign.ts';
import { newRun, snapshot, type Archive } from '../src/state.ts';
import * as gameData from '../src/data.ts';
import { departures } from '../src/departure.ts';

const [cape, ring, crown] = tables.levels.map(level => compile(tables, level.id));
function finish(profile: Campaign, c: Content, hp: number) {
    const r = startSortie(profile, c)!;
    r.outcome = hp > 0 ? 'won' : 'lost';
    r.hp = hp;
    r.wave = c.waves.length - 1;
    r.bossPhase = hp > 0 ? 4 : 5;
    return r;
}

test('航线只在前岛胜利后开放；7、8、15、14 命各得 3、1、1、0 灯芯，三岛最多九星十五芯', () => {
    const profile = newCampaign(tables.levels);
    assert.equal(startSortie(profile, ring), null);
    assert.equal(islandOpen(profile, tables.levels, 'unknown'), false);
    assert.equal(settleSortie(profile, finish(profile, cape, 0), cape)!.stars, 0);
    assert.equal(profile.wicks, 0);
    assert.equal(islandOpen(profile, tables.levels, ring.level.id), false);
    const runs = [7, 8, 15, 14].map(hp => {
        const r = finish(profile, cape, hp);
        const receipt = settleSortie(profile, r, cape)!;
        assert.deepEqual(settleSortie(profile, r, cape), receipt);
        return [receipt.stars, receipt.best, receipt.earnedWicks];
    });
    assert.deepEqual(runs, [[1,1,3], [2,2,1], [3,3,1], [2,3,0]]);
    assert.equal(islandOpen(profile, tables.levels, crown.level.id), false);
    for (const c of [ring, crown]) settleSortie(profile, finish(profile, c, 20), c);
    assert.deepEqual(campaignStats(profile, tables.levels),
        {campaignStars: 9, wicks: 15, clearedIslands: 3, campaignComplete: true});
    const replay = finish(profile, cape, 1);
    assert.equal(settleSortie(profile, replay, cape)!.earnedWicks, 0);
    const previousRun = replay;
    startSortie(profile, ring);
    assert.equal(settleSortie(profile, previousRun, cape), null);
});

test('旧档十四波试航重开、十五波鲸落迁移评星；旧生命纪录、慢镜与未完成的战局各自保留', () => {
    const profile = newCampaign(tables.levels);
    const r = finish(profile, cape, 7);
    const firstWin = snapshot(r, 20);
    firstWin.run.contentVersion = 5;
    const migrated = recoverCampaign(firstWin, cape)!;
    assert.equal(migrated.bestTrialHp, 20);
    assert.equal(migrated.campaign.best.cape, 1);
    assert.equal(migrated.campaign.wicks, 3);
    assert.deepEqual(recoverCampaign(migrated, cape), migrated);
    const trial = structuredClone(firstWin);
    trial.run.wave = 13;
    trial.run.bossPhase = 0;
    const clean = recoverCampaign(trial, cape)!;
    assert.deepEqual([clean.run.wave, clean.run.outcome, clean.campaign.wicks], [0, 'playing', 0]);
    const mid = snapshot(newRun(cape, 5), 20);
    mid.run.contentVersion = 4;
    mid.run.wave = 13;
    mid.run.sand = 44;
    const active = recoverCampaign(mid, cape)!;
    assert.deepEqual([active.run.wave, active.run.sand, active.run.seed, active.campaign.wicks], [13,44,5,0]);
    const cinematic = structuredClone(firstWin);
    cinematic.run.outcome = 'playing';
    cinematic.run.bossClock = .85;
    const watching = recoverCampaign(cinematic, cape)!;
    assert.deepEqual([watching.campaign.wicks, watching.run.bossClock], [0, .85]);
});

test('航图浏览不覆盖岛内续点；重载回原岛继续；结算领取、重读、再次保存只发一份奖励', () => {
    let archive: Archive | null = null;
    let scene = '';
    const w = {
        table: (id: string) => sheets[id].rows,
        progress: { configure() {}, load: () => structuredClone(archive),
            save: (_slot: string, value: Archive) => { archive = structuredClone(value); return true; } },
        commercial: { track() {} }, scenes: { goto: (name: string) => { scene = name; } },
    } as unknown as gameData.Wing;
    gameData.loadData(w, tables, tuning);
    assert.equal(gameData.beginIsland(w, 'ring'), false);
    gameData.begin(w);
    Object.assign(gameData.run, {wave:14, hp:8, bossPhase:4, outcome:'won'});
    gameData.save(w);
    assert.equal(gameData.nextIsland(), 'ring');
    gameData.loadData(w, tables, tuning);
    gameData.resume({} as gameData.Game, w);
    assert.equal(scene, 'end');
    gameData.save(w);
    assert.equal(gameData.campaign.receipt!.earnedWicks, 4);
    assert.equal(gameData.campaign.wicks, 4);
    assert.equal(gameData.beginIsland(w, 'ring', ring.plots[0].id), true);
    gameData.run.wave = 7;
    gameData.run.sand = 83;
    gameData.save(w);
    const beforeFocus = structuredClone(archive);
    assert.equal(gameData.selectIsland(w, 'cape'), true);
    assert.equal(gameData.portIsland(), 'cape');
    assert.deepEqual(archive, beforeFocus);
    gameData.loadData(w, tables, tuning);
    gameData.resume({} as gameData.Game, w);
    assert.equal(scene, 'arena');
    assert.deepEqual([gameData.content.level.id, gameData.run.wave, gameData.run.sand,
        gameData.run.selected, gameData.campaign.selectedIsland, gameData.campaign.wicks],
        ['ring', 7, 83, ring.plots[0].id, 'ring', 4]);
});

test('保存回港后，守岛、塔基、航图与继续均恢复同一波；只有显式重开才清空塔与砂', () => {
    let archive: Archive | null = null;
    const scenes: string[] = [], events: string[] = [];
    let writes = 0;
    const wing = {
        table: (id: string) => sheets[id].rows,
        progress: { configure() {}, load: () => structuredClone(archive),
            save(_slot: string, value: Archive) { archive = structuredClone(value); writes++; return true; } },
        commercial: { track(event: string) { events.push(event); } },
        scenes: { goto(id: string) { scenes.push(id); } }
    } as unknown as gameData.Wing;
    gameData.loadData(wing, tables, tuning);
    const island = cape.level.id, site = cape.plots[0].id;
    assert.ok(gameData.beginIsland(wing, island));
    const tower = { plot: site, type: 'arrow', level: 2, cooldown: .19, yaw: 45 };
    Object.assign(gameData.run, { wave: 2, elapsed: 38, hp: 13, sand: 41, towers: [tower] });
    assert.ok(gameData.save(wing));
    const checkpoint = structuredClone(gameData.run);
    for (const entry of ['defend', 'plot', 'chart', 'continue']) {
        gameData.loadData(wing, tables, tuning);
        const selected = entry === 'plot' ? site : checkpoint.selected;
        const entered = entry === 'continue' ? gameData.resume({} as gameData.Game, wing)
            : gameData.beginIsland(wing, island, selected);
        assert.ok(entered);
        assert.equal(scenes.at(-1), 'arena');
        assert.deepEqual(gameData.run, { ...checkpoint, selected });
        assert.deepEqual(archive!.run, checkpoint);
        assert.equal(gameData.campaign.latestRunId, checkpoint.runId);
    }
    assert.equal(writes, 2);
    assert.deepEqual(events, ['level_start']);
    assert.ok(gameData.restartIsland(wing, island));
    assert.equal(writes, 3);
    assert.equal(gameData.run.runId, checkpoint.runId + 1);
    assert.deepEqual([gameData.run.wave, gameData.run.towers.length, gameData.run.hp, gameData.run.sand],
        [0, 0, cape.level.hp, cape.level.sand]);
});

test('跨岛出征先报原岛和波次；取消、重复点击、过期同意和写入失败都保留战局', async () => {
    const profile = newCampaign(tables.levels);
    settleSortie(profile, finish(profile, cape, 15), cape);
    const underway = startSortie(profile, ring)!;
    Object.assign(underway, {wave: 6, hp: 12, sand: 67});
    let archive = snapshot(underway, 15, profile);
    let writes = 0, starts = 0, savesWork = true, scene = 'chart';
    const wing = {
        language: 'en',
        table: (id: string) => sheets[id].rows,
        text(id: string, params: Record<string, unknown> = {}) {
            return id + ' ' + Object.values(params).join(' ');
        },
        progress: {configure() {}, load: () => structuredClone(archive),
            save(_key: string, value: Archive) {
                if (!savesWork) return false;
                archive = structuredClone(value); writes++; return true;
            }},
        commercial: {track() { starts++; }},
        scenes: {get current() { return scene; }, goto(id: string) { scene = id; }}
    } as unknown as gameData.Wing;
    const questions: string[] = [];
    let answer!: (yes: boolean) => void;
    const game = {confirm(text: string) {
        questions.push(text);
        return new Promise<boolean>(resolve => {answer = resolve;});
    }, sfx: {play() {}}} as unknown as gameData.Game;
    gameData.loadData(wing, tables, tuning);
    const previous = structuredClone(archive);
    const voyage = departures(game, wing);
    gameData.selectIsland(wing, 'cape');
    assert.equal(gameData.beginIsland(wing, 'cape'), false);
    assert.equal(gameData.restartIsland(wing, 'cape'), false);
    const first = voyage.sail('cape');
    await voyage.sail('cape');
    assert.deepEqual(questions, ['abandonCheckpoint '+ring.level.en+' 7\nabandonDestination '+cape.level.en]);
    answer(false); await first;
    assert.deepEqual(archive, previous);
    assert.equal(gameData.campaign.selectedIsland, 'ring');
    assert.deepEqual([writes, starts, scene, voyage.busy], [0, 0, 'chart', false]);
    const second = voyage.sail('cape');
    archive.run.sand++;
    answer(true); await second;
    assert.deepEqual([writes, starts, scene, archive.run.island, archive.run.sand], [0, 0, 'chart', 'ring', 68]);
    savesWork = false;
    const third = voyage.sail('cape');
    answer(true); await third;
    assert.deepEqual([gameData.run.runId, writes, starts, scene], [underway.runId, 0, 0, 'chart']);
    savesWork = true;
    const fourth = voyage.sail('cape', cape.plots[0].id);
    answer(true); await fourth;
    assert.deepEqual([writes, starts, scene, archive.run.island, archive.run.wave, archive.run.selected],
        [1, 1, 'arena', 'cape', 0, cape.plots[0].id]);
    assert.equal(archive.run.runId, underway.runId + 1);
    assert.deepEqual(archive.campaign!.best, previous.campaign!.best);
});
