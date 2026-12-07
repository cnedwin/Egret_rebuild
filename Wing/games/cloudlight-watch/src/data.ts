import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Tuning } from './settings.ts';
import { compile, type Content, type Tables } from './content.ts';
import { campaignStats, islandOpen, newCampaign, purchaseResearch, recoverCampaign, researchEligibility, settleSortie, startSortie, type Campaign } from './campaign.ts';
import { newRun, SAVE_VERSION, snapshot, type Archive, type Run } from './state.ts';

export type Game = Play3DGame;
export type Wing = WingContext<Game>;
export let content: Content;
export let run: Run;
export let campaign: Campaign;
export let bestTrialHp = 0;
let islands: Map<string, Content>;
let chartFocus: string | null = null;

export function islandContent(id: string): Content {
    const c = islands.get(id);
    if (!c) throw new Error('Unknown island: ' + id);
    return c;
}

function recover(archive: Archive | null) {
    const c = archive?.run && islands.get(archive.run.island);
    return archive && c ? recoverCampaign(archive, c) : null;
}

function useArchive(archive: Archive & {campaign: Campaign}) {
    chartFocus = null;
    content = islandContent(archive.run.island);
    run = archive.run;
    campaign = archive.campaign;
    bestTrialHp = archive.bestTrialHp;
}

function loadCheckpoint(wing: Wing) {
    const archive: Archive | null = wing.progress.load('auto');
    return recover(archive);
}

export function loadData(w: Wing, defaults: Partial<Tables> = {}, tuning?: Tuning) {
    chartFocus = null;
    const t: Tables = {
        levels: w.table('levels', defaults.levels),
        routes: w.table('routes', defaults.routes),
        plots: w.table('plots', defaults.plots),
        waves: w.table('waves', defaults.waves),
        enemies: w.table('enemies', defaults.enemies),
        towers: w.table('towers', defaults.towers),
        branches: w.table('branches', defaults.branches),
        towerLevels: w.table('towerLevels', defaults.towerLevels),
        rulesets: w.table('rulesets', defaults.rulesets),
        research: w.table('research', defaults.research),
        strings: w.table('strings', defaults.strings),
        credits: w.table('credits', defaults.credits)
    };
    const feel = tuning ?? {
        bossSlow: w.tune('bossSlow'), bossSweep: w.tune('bossSweep'),
        orbitSensitivity: w.tune('orbitSensitivity'), shellArc: w.tune('shellArc'), shellTrail: w.tune('shellTrail')
    };
    if (!t.levels.length || !t.rulesets.length || Object.values(feel).some(value => !Number.isFinite(value)))
        throw new Error('守岛配置缺失，请检查关卡、战役规则与手感参数。');
    islands = new Map(t.levels.map(level => [level.id, compile(t, feel, level.id)]));
    content = islandContent(t.levels[0].id);
    campaign = newCampaign(t.levels);
    run = newRun(content);
    run.wait = null;
    bestTrialHp = 0;
    const unchanged = (archive: unknown) => archive;
    const migrate = (archive: unknown) => recover(archive as Archive) ?? archive;
    w.progress.configure({version: SAVE_VERSION, migrations: {0: unchanged, 1: unchanged, 2: unchanged,
        3: unchanged, 4: unchanged, 5: unchanged, 6: migrate, 7: migrate, 8: migrate}});
    const saved = loadCheckpoint(w);
    if (saved) useArchive(saved);
}

export function battleMetrics() {
    return {
        level: content.levels.findIndex(level => level.id === run.island) + 1,
        island: run.island, runId: run.runId, wave: run.wave + 1, waveId: content.waves[run.wave].id,
        seconds: Math.round(run.elapsed), hp: run.hp, sand: run.sand
    };
}

export function completeBuildTutorial(w: Wing) {
    if (campaign.tutorialCompleted) return;
    campaign.tutorialCompleted = true;
    w.commercial.track('tutorial_complete', { ...battleMetrics(), step: 'build' });
}

export function campaignReport() { return { ...campaignStats(campaign, content.levels), learnedNodes: campaign.learned.length }; }
export function isIslandOpen(id: string) { return islandOpen(campaign, content.levels, id); }

export function researchStatus(id: string) {
    return researchEligibility(campaign, content.research.find(node => node.id === id));
}

function writeCheckpoint(w: Wing, archive: Archive) {
    try {
        return w.progress.save('auto', archive);
    } catch {
        return false;
    }
}

export function buyResearch(w: Wing, id: string) {
    const node = content.research.find(row => row.id === id);
    const purchase = purchaseResearch(campaign, node);
    if (purchase.status !== 'purchased') return purchase.status;
    const archive = snapshot(run, bestTrialHp, purchase.profile);
    if (!writeCheckpoint(w, archive)) return 'saveFailed';
    campaign = purchase.profile;
    w.commercial.track('upgrade', { ...battleMetrics(), type: 'research', node: id, cost: node!.cost, wicks: campaign.wicks });
    return 'purchased';
}

export function nextIsland(id = run.island): string | null {
    const i = content.levels.findIndex(l => l.id === id);
    const next = i >= 0 && content.levels[i + 1];
    return next && isIslandOpen(next.id) ? next.id : null;
}

export function portIsland() { return chartFocus ?? campaign.selectedIsland; }

export function selectIsland(w: Wing, id: string) {
    if (!isIslandOpen(id)) return false;
    chartFocus = id;
    if (campaign.latestRunId > 0 && loadCheckpoint(w)?.run.outcome === 'playing') return true;
    campaign.selectedIsland = id;
    if (campaign.latestRunId > 0) return save(w);
    return true;
}

export interface DepartureConflict {
    island: string;
    wave: number;
    destination: string;
    checkpoint: string;
}

export function departureConflict(w: Wing, destination: string): DepartureConflict | null {
    const saved = loadCheckpoint(w);
    if (!saved || saved.run.outcome !== 'playing' || saved.run.island === destination) return null;
    return { island: saved.run.island, wave: saved.run.wave + 1, destination, checkpoint: JSON.stringify(saved) };
}

export function beginIsland(w: Wing, id: string, selection: string | null = null) {
    if (!isIslandOpen(id)) return false;
    const saved = loadCheckpoint(w);
    if (saved?.run.island === id && saved.run.outcome === 'playing') {
        useArchive(saved);
        if (selection && content.plots.some(plot => plot.id === selection)) run.selected = selection;
        void w.scenes.goto('arena');
        return true;
    }
    return restartIsland(w, id, selection);
}

export function restartIsland(w: Wing, id: string, selection: string | null = null, consent?: DepartureConflict) {
    if (!isIslandOpen(id)) return false;
    const saved = loadCheckpoint(w);
    if (consent) {
        if (!saved || saved.run.outcome !== 'playing' || saved.run.island === id ||
            consent.destination !== id || consent.checkpoint !== JSON.stringify(saved)) return false;
    } else if (saved?.run.outcome === 'playing' && saved.run.island !== id) return false;
    const c = islandContent(id);
    const profile = { ...(saved?.campaign ?? campaign) };
    const sortie = startSortie(profile, c, selection);
    if (!sortie) return false;
    const archive = snapshot(sortie, saved?.bestTrialHp ?? bestTrialHp, profile) as Archive & {campaign: Campaign};
    if (!writeCheckpoint(w, archive)) return false;
    useArchive(archive);
    w.commercial.track('level_start', { ...battleMetrics(), score: 0 });
    void w.scenes.goto('arena');
    return true;
}

export function begin(w: Wing, selection: string | null = null) {
    return beginIsland(w, content.levels[0].id, selection);
}

export function save(wing: Wing) {
    settleSortie(campaign, run, content);
    if (run.outcome === 'won' && run.island === content.levels[0].id)
        bestTrialHp = Math.max(bestTrialHp, run.hp);
    return writeCheckpoint(wing, snapshot(run, bestTrialHp, campaign));
}

export function resume(_g: Game, wing: Wing) {
    const saved = loadCheckpoint(wing);
    if (!saved) return false;
    useArchive(saved);
    const finale = run.outcome === 'won' && run.island === content.levels.at(-1)?.id && campaignReport().campaignComplete;
    void wing.scenes.goto(run.outcome === 'playing' ? 'arena' : finale ? 'finale' : 'end');
    return true;
}
