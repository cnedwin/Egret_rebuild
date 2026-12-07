import type { Content, Level, Research } from './content.ts';
import { newRun, restore, snapshot, type Archive, type Run } from './state.ts';

export interface ResultReceipt {
    runId: number;
    island: string;
    stars: number;
    previousBest: number;
    best: number;
    earnedWicks: number;
}

export interface Campaign {
    best: Record<string, number>;
    wicks: number;
    learned: string[];
    tutorialCompleted?: boolean;
    selectedIsland: string;
    latestRunId: number;
    receipt: ResultReceipt | null;
}

export function newCampaign(levels: Level[]): Campaign {
    return { best: Object.fromEntries(levels.map(l => [l.id, 0])), wicks: 0, learned: [],
        selectedIsland: levels[0].id, latestRunId: 0, receipt: null };
}

export type ResearchStatus = 'available' | 'owned' | 'locked' | 'unaffordable' | 'unknown';

export function researchEligibility(profile: Campaign, node: Research | undefined): ResearchStatus {
    if (!node) return 'unknown';
    if (profile.learned.includes(node.id)) return 'owned';
    if (node.requires && !profile.learned.includes(node.requires)) return 'locked';
    return profile.wicks >= node.cost ? 'available' : 'unaffordable';
}

export function purchaseResearch(profile: Campaign, node: Research | undefined) {
    if (!node) return { status: 'unknown' } as const;
    const status = researchEligibility(profile, node);
    if (status !== 'available') return { status } as const;
    const next: Campaign = { ...profile, wicks: profile.wicks - node.cost, learned: [...profile.learned, node.id] };
    return { status: 'purchased', profile: next } as const;
}

export function islandOpen(profile: Campaign, levels: Level[], id: string) {
    const index = levels.findIndex(l => l.id === id);
    return index >= 0
        && (index === 0 || profile.best[levels[index - 1].id] > 0);
}

export function campaignStats(profile: Campaign, levels: Level[]) {
    const stars = levels.map(l => profile.best[l.id] ?? 0);
    const clearedIslands = stars.filter(s => s > 0).length;
    return { campaignStars: stars.reduce((sum, s) => sum + s, 0), wicks: profile.wicks,
        clearedIslands, campaignComplete: clearedIslands === levels.length };
}

// A landfall opens outfitting and the next passage. The final island has its own ceremony.
export function resultScene(run: Run, levels: readonly Level[]) {
    if (run.outcome === 'lost') return 'end';
    if (run.outcome === 'playing') return 'arena';
    return run.island === levels.at(-1)?.id ? 'finale' : 'landfall';
}

export function startSortie(profile: Campaign, c: Content, selection: string | null = null) {
    if (!islandOpen(profile, c.levels, c.level.id)) return null;
    profile.selectedIsland = c.level.id;
    profile.receipt = null;
    const r = newRun(c, 1, ++profile.latestRunId, profile.learned);
    if (r.runId === 1 && c.level.id === c.levels[0].id) r.wait = null;
    r.selected = c.plots.some(p => p.id === selection) ? selection : null;
    return r;
}

function completedDefence(r: Run, c: Content) {
    const final = c.waves.at(-1)!;
    const needsWhale = final.groups.some(group => c.enemies[group.enemy].boss);
    return r.hp > 0 && r.wave === c.waves.length - 1 && (!needsWhale || r.bossPhase === 4);
}

export function settleSortie(profile: Campaign, r: Run, c: Content): ResultReceipt | null {
    if (r.island !== c.level.id || r.runId !== profile.latestRunId || r.outcome === 'playing') return null;
    if (profile.receipt?.runId === r.runId) return profile.receipt;
    const won = r.outcome === 'won';
    if (won && !completedDefence(r, c)) return null;
    const previousBest = profile.best[r.island] ?? 0;
    const stars = won ? c.rules.starHp.filter(threshold => r.hp >= threshold).length : 0;
    const best = Math.max(previousBest, stars);
    const earnedWicks = (best - previousBest) * c.rules.wicksPerNewStar
        + (won && previousBest === 0 ? c.rules.firstWinWicks : 0);
    profile.best[r.island] = best;
    profile.wicks += earnedWicks;
    return profile.receipt = { island: r.island, runId: r.runId, previousBest, best, stars, earnedWicks };
}

// Older trial archives can contain a healthy crystal and a win before the whale existed.
// Only the saved terminal battle itself can establish a first island victory.
export function recoverCampaign(archive: Archive, c: Content) {
    let r = restore(archive, c);
    if (!r) return null;
    const legacyVersion = archive.run.contentVersion;
    const profile = archive.campaign
        ? { ...archive.campaign, best: { ...archive.campaign.best }, learned: [...new Set(archive.campaign.learned ?? [])],
            receipt: archive.campaign.receipt ? { ...archive.campaign.receipt } : null }
        : newCampaign(c.levels);
    if (r.outcome !== 'playing' && (legacyVersion < 5 ||
        (r.outcome === 'won' && !completedDefence(r, c)))) {
        r = newRun(c, 1, r.runId);
    }
    profile.latestRunId = Math.max(profile.latestRunId, r.runId);
    if (!archive.campaign) profile.selectedIsland = r.island;
    profile.tutorialCompleted ??= !!r.tutorialBuilt;
    settleSortie(profile, r, c);
    return snapshot(r, archive.bestTrialHp ?? 0, profile) as Archive & {campaign: Campaign};
}
