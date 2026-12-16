import type {IslandLight, IslandTerrain} from './islandTerrain.ts';
import type { Tuning } from './settings.ts';

export type Point = [
    number,
    number
];

export interface Name {
    id: string;
    zh: string;
    en: string;
}

export interface Lens {
    cx: number;
    cz: number;
    fov: number;
    frontShift: number;
    frontDistance: number;
    finalDistance: number;
}

export interface Level extends Name {
    lens: Lens;
    light: IslandLight;
    terrain?: IslandTerrain;
    landscape: string;
    ruleset: string;
    sand: number;
    yaw: number;
    pitch: number;
    distance: number;
    hp: number;
    bossHp: number;
    strength: number;
    lamps: Point[];
    openings: string[][];
    /** Plot substitutions for scouting commanders who favour different approaches. */
    formations?: Record<string, string>[];
    battery?: {plot:string;type:string;at:number}[];
    defence?: {plot:string;type:string;level:number;alternatives?:string[]}[];
    finalDefence?: {plot:string;type:string;level:number;branch?:string;alternatives?:string[]}[];
    mixedDefence?: {plot:string;type:string;level:number;branch?:string;alternatives?:string[]}[];
}

export interface Route extends Name {
    level: string;
    gate?: string;
    points: Point[];
}

export interface Plot {
    id: string;
    level: string;
    x: number;
    z: number;
}

export interface Group {
    afterEscorts?: boolean;
    enemy: string;
    route: string;
    count: number;
    at: number;
    interval: number;
}

export interface Wave {
    id: string;
    level: string;
    number: number;
    reward: number;
    groups: Group[];
}

interface SpeciesTraits extends Name {
    skin: string;
    openedArmor?: number;
    openedSpeed?: number;
    slowResistance?: number;
    openFraction?: number;
    speed: number;
    armor: number;
    airborne?: boolean;
    height?: number;
    shield?: number;
    healInterval?: number;
    healRange?: number;
    healAmount?: number;
    healWindup?: number;
    visibleTime?: number;
    hiddenTime?: number;
    split?: { count: number; type: string; hp: number; scale: number; bounty: number; leak: number };
    bounty: number;
}

export type Species = SpeciesTraits & (
    | { boss: true; hp?: never; leak?: never }
    | { boss?: false; hp: number; leak: number }
);

export interface TowerType extends Name {
    attack: 'arrow' | 'shell' | 'chain' | 'frost' | 'aura';
    kit: string;
    accent: number;
    traitZh: string;
    traitEn: string;
}

export interface Rank {
    id: string;
    tower: string;
    level: number;
    price: number;
    damage: number;
    range: number;
    reload: number;
    shotSpeed?: number;
    flight?: number;
    splash?: number;
    links?: number;
    jumpRange?: number;
    retention?: number;
    hopDelay?: number;
    slow?: number;
    duration?: number;
    boost?: number;
    reveal?: number;
    armorPierce?: number;
    targets?: number;
    area?: number;
    shieldMultiplier?: number;
}

export interface Branch extends Name {
    tower: string;
    price: number;
    descriptionZh: string;
    descriptionEn: string;
    modifiers: Partial<Omit<Rank, 'id' | 'tower' | 'level' | 'price'>> & { damageMultiplier?: number };
}

export interface Standard {
    id: string;
    fallSeconds: number;
    coastHold: number;
    lightDelay: number;
    step: number;
    prepare: number;
    warning: number;
    waveGrowth: number;
    tapSlop: number;
    minPitch: number;
    maxPitch: number;
    minDistance: number;
    maxDistance: number;
    scoutDelays: number[];
    starHp: number[];
    firstWinWicks: number;
    wicksPerNewStar: number;
}

export interface Research extends Name {
    descriptionZh: string;
    descriptionEn: string;
    line: string;
    lineZh: string;
    lineEn: string;
    rank: number;
    cost: number;
    requires: string | null;
    effect: ResearchEffect;
    value: number;
}

export type ResearchEffect = 'startSand' | 'waveReward' | 'rankDiscount' | 'crownDiscount'
    | 'arrowRange' | 'cannonDamage' | 'chainRetention' | 'reloadFactor'
    | 'auraRange' | 'slowDuration' | 'revealDuration' | 'towerRange';
export type ResearchSnapshot = Readonly<Partial<Record<ResearchEffect, number>>>;
export const emptyResearch: ResearchSnapshot = Object.freeze({});

export interface Tables {
    strings: Name[];
    credits: { id: string; role: string; name: string }[];
    levels: Level[];
    routes: Route[];
    plots: Plot[];
    towers: TowerType[];
    towerLevels: Rank[];
    branches: Branch[];
    enemies: Species[];
    waves: Wave[];
    rulesets: Standard[];
    research: Research[];
}

export interface Course extends Route {
    lengths: number[];
    length: number;
}

export function compile(t: Tables, tuning: Tuning, id = t.levels[0].id) {
    const level = t.levels.find(row => row.id === id)!;
    const ranks = t.towers.flatMap(tower =>
        t.towerLevels.filter(rank => rank.tower === tower.kit).map(rank => ({ ...rank, tower: tower.id })));
    const branches = t.towers.flatMap(tower =>
        t.branches.filter(branch => branch.tower === tower.kit).map(branch => ({ ...branch, tower: tower.id })));
    const courses: Course[] = t.routes.filter(r => r.level === id).map(r => {
        const lengths = r.points.slice(1).map(([x, z], i) => Math.hypot(x - r.points[i][0], z - r.points[i][1]));
        return { ...r, id: r.gate ?? r.id, lengths, length: lengths.reduce((sum, n) => sum + n, 0) };
    });
    return { level, tuning, levels: t.levels, routes: Object.fromEntries(courses.map(r => [r.id, r])) as Record<string, Course>,
        plots: t.plots.filter(p => p.level === id), waves: t.waves.filter(w => w.level === id).sort((a, b) => a.number - b.number),
        enemies: Object.fromEntries(t.enemies.map(e => [e.id, e])) as Record<string, Species>, ranks, towers: t.towers,
        branches, research: t.research, rules: t.rulesets.find(rules => rules.id === level.ruleset)!, disciplines: [...new Set(t.research.map(n => n.line))].map(line => {
            const nodes = t.research.filter(n => n.line === line).sort((a, b) => a.rank - b.rank);
            return { id: line, zh: nodes[0].lineZh, en: nodes[0].lineEn, descriptionZh: nodes.map(n => n.zh).join(' → '), descriptionEn: nodes.map(n => n.en).join(' → ') };
        }) };
}

export type Content = ReturnType<typeof compile>;

export function topRank(c: Content, type: string) {
    return Math.max(...c.ranks.filter(rank => rank.tower === type).map(rank => rank.level));
}

export function effectiveRank(c: Content, tower: { type: string; level: number; branch?: string }, research = emptyResearch): Rank {
    const base = c.ranks.find(row => row.tower === tower.type && row.level === tower.level)!;
    const branch = tower.branch && c.branches.find(row => row.id === tower.branch && row.tower === tower.type);
    if (!branch && research === emptyResearch) return base;
    const { damageMultiplier = 1, ...overrides } = branch ? branch.modifiers : {};
    const rank: Rank = { ...base, ...overrides };
    rank.damage *= damageMultiplier;
    if (research === emptyResearch) return rank;
    const attack = c.towers.find(t => t.id === tower.type)!.attack;
    if (attack === 'aura') {
        rank.range += research.auraRange ?? 0;
        rank.reveal = (rank.reveal ?? 0) + (research.revealDuration ?? 0);
    } else {
        rank.range += research.towerRange ?? 0;
        rank.reload *= research.reloadFactor ?? 1;
        if (attack === 'arrow') rank.range += research.arrowRange ?? 0;
        if (attack === 'shell') rank.damage *= research.cannonDamage ?? 1;
        if (attack === 'chain') rank.retention = research.chainRetention ?? rank.retention;
        if (attack === 'frost') rank.duration = (rank.duration ?? 0) + (research.slowDuration ?? 0);
    }
    return rank;
}

export function inRange(a: {x:number; z:number}, b: {x:number; z:number}, radius: number) {
    return Math.hypot(a.x - b.x, a.z - b.z) <= radius;
}

export function location(route: Course, travel: number) {
    let left = Math.max(0, travel);
    for (let i = 0; i < route.lengths.length; i++) {
        const distance = route.lengths[i];
        if (left <= distance || i === route.lengths.length - 1) {
            const [x, z] = route.points[i], [ex, ez] = route.points[i + 1];
            const t = Math.min(1, left / (distance || 1));
            return { x: x + (ex - x) * t, z: z + (ez - z) * t, yaw: Math.atan2(ex - x, ez - z) * 180 / Math.PI };
        }
        left -= distance;
    }
    return { x: 0, z: 0, yaw: 0 };
}
