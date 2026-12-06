import { effectiveRank, emptyResearch, type Branch, type Content, type Rank, type Research,
    type TowerType, type ResearchEffect, type ResearchSnapshot, type Wave } from './content.ts';

// Take numeric values at departure. A later purchase or table edit only affects future sorties.
export function makeResearchSnapshot(c: Content, learnedIds: readonly string[]): ResearchSnapshot {
    if (!learnedIds.length) return emptyResearch;
    const values: Partial<Record<ResearchEffect, number>> = {};
    for (const node of c.research) {
        if (learnedIds.includes(node.id)) values[node.effect] = node.value;
    }
    return Object.freeze(values);
}

export function startingSand(c: Content, research: ResearchSnapshot) {
    return c.level.sand + (research.startSand ?? 0);
}

export function waveReward(wave: Wave, research: ResearchSnapshot) {
    return wave.reward + (research.waveReward ?? 0);
}

export function rankPrice(rank: Rank, research: ResearchSnapshot) {
    return rank.level > 1 ? Math.max(0, rank.price - (research.rankDiscount ?? 0)) : rank.price;
}

export function crownPrice(branch: Branch, research: ResearchSnapshot) {
    return Math.max(0, branch.price - (research.crownDiscount ?? 0));
}

export function researchPreview(c: Content, learnedIds: readonly string[], node: Research) {
    function read(research: ResearchSnapshot): number {
        const tower = (attack: TowerType['attack']) => c.towers.find(type=>type.attack===attack)!.id;
        const rank = (attack: TowerType['attack'], level = 1) => effectiveRank(c, { type:tower(attack), level }, research);
        switch (node.effect) {
            case 'startSand': return startingSand(c, research);
            case 'waveReward': return waveReward(c.waves[0], research);
            case 'rankDiscount': return rankPrice(rank('arrow', 2), research);
            case 'crownDiscount': return crownPrice(c.branches.find(b => b.tower === tower('arrow'))!, research);
            case 'arrowRange': case 'towerRange': return rank('arrow').range;
            case 'cannonDamage': return Math.round(rank('shell').damage);
            case 'chainRetention': return rank('chain').retention!;
            case 'reloadFactor': return rank('arrow').reload;
            case 'auraRange': return rank('aura').range;
            case 'slowDuration': return rank('frost').duration!;
            case 'revealDuration': return rank('aura').reveal!;
        }
    }
    return { before: read(makeResearchSnapshot(c, learnedIds)), after: read(makeResearchSnapshot(c, [...learnedIds, node.id])) };
}
