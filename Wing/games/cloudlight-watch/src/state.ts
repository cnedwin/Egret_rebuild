import { emptyResearch, type Content, type ResearchSnapshot } from './content.ts';
import { makeResearchSnapshot, startingSand } from './research.ts';
import type { Campaign } from './campaign.ts';
export const SAVE_VERSION = 9;

export interface Camera {
    yaw: number;
    pitch: number;
    distance: number;
}

export interface Tower {
    plot: string;
    type: string;
    level: number;
    cooldown: number;
    boost?: number;
    branch?: string;
    yaw: number;
}

export interface Enemy {
    id: number;
    type: string;
    route: string;
    travel: number;
    hp: number;
    maxHp: number;
    hidden?: boolean;
    cloakClock?: number;
    healClock?: number;
    windingUp?: boolean;
    revealedFor?: number;
    slows?: { strength: number; remaining: number }[];
    shield?: number;
    scale?: number;
    bounty?: number;
    leak?: number;
    x: number;
    z: number;
    yaw: number;
}

export interface Arrow {
    id: number;
    tower: string;
    target: number;
    x: number;
    z: number;
    y: number;
    damage: number;
    speed: number;
    armorPierce?: number;
}

export interface Shell {
    id: number; x: number; z: number; endX: number; endZ: number;
    age: number; flight: number; radius: number; damage: number;
}
export interface ArcTarget { id: number; x: number; z: number; route: string }
export interface Discharge {
    id: number; x: number; y: number; z: number; targets: ArcTarget[];
    lastRoute?:string;
    index: number; age: number; delay: number; damage: number; retention: number;
    shieldMultiplier?: number;
}
export interface Run {
    research: ResearchSnapshot;
    runId: number;
    bossPhase: 0 | 1 | 2 | 3 | 4 | 5;
    bossClock: number;
    bossPose: Pick<Enemy, 'id' | 'route' | 'x' | 'z' | 'yaw'> | null;
    litLamps: number;
    island: string;
    contentVersion: number;
    outcome: 'playing' | 'won' | 'lost';
    wave: number;
    phase: 'prepare' | 'march';
    /** A null countdown reserves the first departure for the commander's order. */
    wait: number | null;
    elapsed: number;
    carry: number;
    waveTime: number;
    spawned: number[];
    hp: number;
    sand: number;
    earnedSand: number;
    spent: number;
    defeated: number;
    leaked: number;
    nextId: number;
    towers: Tower[];
    foes: Enemy[];
    arrows: Arrow[];
    shells: Shell[];
    chains: Discharge[];
    secondaryShockDamage: number;
    absorbedByShield: number;
    healedHp: number;
    splitChildren: number;
    camera: Camera;
    selected: string | null;
    speed: number;
    seed: number;
    tutorialBuilt: boolean;
    lastLeak: string | null;
}

export function initialCamera(c: Content): Camera {
    const { yaw, pitch, distance } = c.level;
    return { yaw, pitch, distance };
}

export function newRun(c: Content, seed = 1, runId = 1, learnedIds: readonly string[] = []): Run {
    const research = makeResearchSnapshot(c, learnedIds);
    return { island: c.level.id, research, runId, contentVersion: SAVE_VERSION, bossPhase: 0, bossClock: 0, bossPose: null, litLamps: 0,
        outcome: 'playing', wave: 0, phase: 'prepare', wait: c.rules.prepare, elapsed: 0, carry: 0,
        waveTime: 0, spawned: [], hp: c.level.hp, sand: startingSand(c, research), earnedSand: 0, spent: 0, defeated: 0, leaked: 0, nextId: 1, towers: [], foes: [], arrows: [], shells: [], chains: [], secondaryShockDamage: 0,
        absorbedByShield: 0, healedHp: 0, splitChildren: 0, camera: initialCamera(c), selected: null, speed: 1, seed, tutorialBuilt: false, lastLeak: null };
}

export interface Archive {
    run: Run;
    bestTrialHp: number;
    campaign?: Campaign;
}

export function snapshot(r: Run, bestTrialHp: number, campaign?: Campaign): Archive {
    const copy = JSON.parse(JSON.stringify({ run: r, bestTrialHp, campaign })) as Archive;
    const values = copy.run.research;
    copy.run.research = values && Object.keys(values).length ? Object.freeze(values) : emptyResearch;
    return copy;
}

export function restore(a: Archive | null, c: Content): Run | null {
    const r = a?.run;
    if (!r || !Number.isInteger(r.contentVersion) || r.contentVersion < 1 || r.contentVersion > SAVE_VERSION ||
        r.island !== c.level.id || !c.waves[r.wave] || !Array.isArray(r.arrows))
        return null;
    const copy = snapshot(r, a.bestTrialHp).run;
    if (r.contentVersion < 9) {
        // Stored headings used the former -Z nose. The orbit camera is independent.
        for (const actor of [...copy.foes, ...copy.towers]) actor.yaw = (actor.yaw ?? 0) + 180;
        if (copy.bossPose) copy.bossPose.yaw += 180;
    }
    copy.contentVersion = SAVE_VERSION;
    copy.runId ??= 1;
    if (r.contentVersion < 8 && copy.island === c.levels[0].id && copy.runId === 1 && copy.phase === 'prepare' && copy.wave === 0 &&
        copy.towers.length === 0 && copy.wait !== null && copy.wait > 0) copy.wait = null;
    copy.bossPhase ??= 0;
    copy.bossClock ??= 0;
    copy.bossPose ??= null;
    copy.litLamps ??= 0;
    copy.shells ??= [];
    copy.chains ??= [];
    copy.secondaryShockDamage ??= 0;
    copy.absorbedByShield ??= 0;
    copy.healedHp ??= 0;
    copy.splitChildren ??= 0;
    return copy;
}

export function report(r: Run) {
    return { outcome: r.outcome, waveNumber: r.wave + 1, occupiedPlots: r.towers.length, earnedSand: r.earnedSand, crystalHp: r.hp,
        bossPhase: r.bossPhase, litLamps: r.litLamps,
        shellsInFlight: r.shells.length, secondaryShockDamage: r.secondaryShockDamage,
        strongestSlow: Math.max(0, ...r.foes.filter(f => f.hp > 0).map(strongestSlow)),
        boostedTowerCount: r.towers.filter(t => (t.boost ?? 0) > 0).length,
        highestTowerLevel: Math.max(0, ...r.towers.map(t => t.level)),
        crownedTowerCount: r.towers.filter(t => t.branch).length,
        healedHp: r.healedHp, hiddenFoes: r.foes.filter(f => f.hp > 0 && f.hidden && (f.revealedFor ?? 0) <= 0).length,
        splitChildren: r.splitChildren, absorbedByShield: r.absorbedByShield,
        orbitYaw: r.camera.yaw, orbitDistance: r.camera.distance, sand: r.sand, defeated: r.defeated, leaked: r.leaked, seconds: r.elapsed };
}

export function strongestSlow(foe: Enemy) {
    return Math.max(0, ...(foe.slows ?? []).filter(s => s.remaining > 0).map(s => s.strength));
}
