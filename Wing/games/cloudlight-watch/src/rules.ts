import { effectiveRank, topRank, location, type Content } from './content.ts';
import { advanceWeapons, fireTowers } from './weapons.ts';
import { refreshFields, travelTime } from './fields.ts';
import { advanceHealing } from './healing.ts';
import { bossCinematicActive, bossPose, marchSpeed } from './boss.ts';
import { settleWave } from './settleWave.ts';
import { rankPrice, crownPrice } from './research.ts';
import type { Run, Enemy } from './state.ts';

export interface Fact {
    kind: 'build' | 'shoot' | 'hit' | 'die' | 'leak' | 'wave' | 'clear' | 'spawn' | 'impact' | 'arc' | 'frost' | 'upgrade' | 'split'
        | 'crown' | 'healWindup' | 'heal' | 'shieldHit' | 'reveal' | 'bossArrival' | 'bossRupture' | 'bossDown' | 'bossBreach';
    weapon?: string;
    branch?: string;
    sourceId?: number;
    broken?: boolean;
    deepened?: boolean;
    fromX?: number; fromY?: number; fromZ?: number; hop?: number; crossRoute?: boolean; fromRoute?: string;
    id?: number;
    plot?: string;
    x?: number;
    z?: number;
    amount?: number;
    route?: string;
}

export function build(r: Run, c: Content, plot: string, type = c.towers[0].id, events: Fact[] = []) {
    const price = c.ranks.find(t => t.tower === type && t.level === 1)?.price;
    if (r.outcome !== 'playing' || bossCinematicActive(r) || price === undefined || !c.plots.some(p => p.id === plot) || r.towers.some(t => t.plot === plot) || r.sand < price)
        return false;
    r.sand -= price;
    r.spent += price;
    r.towers.push({ plot, type, level: 1, cooldown: 0, yaw: 180 });
    if (r.wait === null) callWave(r);
    refreshFields(r, c, 0, events);
    events.push({ kind: 'build', plot });
    return true;
}

export function upgrade(r: Run, c: Content, plot: string, events: Fact[] = [], expectedLevel?: number) {
    const tower = r.towers.find(t => t.plot === plot);
    if (!tower || r.outcome !== 'playing' || bossCinematicActive(r) || (expectedLevel !== undefined && expectedLevel !== tower.level)) return false;
    const current = c.ranks.find(t => t.tower === tower.type && t.level === tower.level);
    const next = c.ranks.find(t => t.tower === tower.type && t.level === tower.level + 1);
    if (!current || !next) return false;
    const cost = rankPrice(next, r.research);
    if (r.sand < cost) return false;
    r.sand -= cost;
    r.spent += cost;
    tower.cooldown = current.reload > 0 ? tower.cooldown * next.reload / current.reload : 0;
    tower.level = next.level;
    refreshFields(r, c, 0, events);
    const site = c.plots.find(p => p.id === plot)!;
    events.push({ kind: 'upgrade', plot, weapon: tower.type, x: site.x, z: site.z, amount: tower.level });
    return true;
}

export function callWave(r: Run) { if (r.outcome === 'playing' && r.phase === 'prepare')
    r.wait = 0; }

export function selectCrown(r: Run, c: Content, plot: string, branchId: string, events: Fact[] = []) {
    const tower = r.towers.find(t => t.plot === plot);
    if (r.outcome !== 'playing' || bossCinematicActive(r) || !tower || tower.level !== topRank(c,tower.type) || tower.branch) return false;
    const branch = c.branches.find(b => b.id === branchId && b.tower === tower.type);
    if (!branch) return false;
    const cost = crownPrice(branch, r.research);
    if (r.sand < cost) return false;
    const previous = effectiveRank(c, tower, r.research);
    tower.branch = branch.id;
    r.sand -= cost;
    r.spent += cost;
    if (previous.reload > 0) tower.cooldown *= effectiveRank(c, tower, r.research).reload / previous.reload;
    const site = c.plots.find(p => p.id === plot)!;
    events.push({ kind: 'crown', plot, weapon: tower.type, branch: branch.id, x: site.x, z: site.z });
    refreshFields(r, c, 0, events);
    return true;
}

function spawn(r: Run, c: Content, dt: number, events: Fact[]) {
    const wave = c.waves[r.wave];
    if (r.phase === 'prepare') {
        if (r.wait === null) return;
        r.wait = Math.max(0, r.wait - dt);
        if (r.wait > 1e-8)
            return;
        r.phase = 'march';
        r.waveTime = 0;
        r.spawned = wave.groups.map(() => 0);
        events.push({ kind: 'wave' });
    }
    wave.groups.forEach((g, i) => {
        if (g.afterEscorts && (r.foes.length > 0 || wave.groups.some((group, j) => !group.afterEscorts && r.spawned[j] < group.count))) return;
        while (r.spawned[i] < g.count && r.waveTime + 1e-8 >= g.at + r.spawned[i] * g.interval) {
            const e = c.enemies[g.enemy], route = c.routes[g.route];
            const hp = e.boss ? c.level.bossHp : Math.ceil(e.hp * c.level.strength * (1 + c.rules.waveGrowth * r.wave));
            const foe: Enemy = { id: r.nextId++, type: e.id, route: route.id, hp, maxHp: hp, travel: 0, ...location(route, 0) };
            if (e.shield) foe.shield = Math.ceil(e.shield * c.level.strength);
            r.foes.push(foe);
            r.spawned[i]++;
            events.push({ kind: 'spawn', id: foe.id, route: g.route, x: foe.x, z: foe.z });
            if (e.boss) {
                r.bossPhase = 1;
                r.bossClock = 0;
                r.bossPose = bossPose(foe);
                events.push({kind: 'bossArrival', ...r.bossPose});
            }
        }
    });
    if (!bossCinematicActive(r)) r.waveTime += dt;
}

function move(r: Run, c: Content, dt: number, events: Fact[]) {
    const survivors: Enemy[] = [];
    for (const [index, foe] of r.foes.entries()) {
        const route = c.routes[foe.route], e = c.enemies[foe.type];
        foe.travel += travelTime(foe, dt) * marchSpeed(r, e);
        if (foe.travel >= route.length) {
            const leak = e.boss ? r.hp : foe.leak ?? e.leak;
            if (e.boss) {
                Object.assign(foe, location(route, route.length));
                r.bossPhase = 5;
                r.bossPose = bossPose(foe);
                events.push({kind: 'bossBreach', ...r.bossPose});
            }
            r.hp = Math.max(0, r.hp - leak);
            r.leaked++;
            r.lastLeak = foe.route;
            events.push({ kind: 'leak', id: foe.id, amount: leak });
            if (!r.hp) {
                r.outcome = 'lost';
                r.foes = survivors.concat(r.foes.slice(index + 1));
                return;
            }
        }
        else {
            Object.assign(foe, location(route, foe.travel));
            survivors.push(foe);
        }
    }
    r.foes = survivors;
}

function replaceDefeated(r: Run, c: Content, events: Fact[]) {
    const survivors: Enemy[] = [];
    for (const foe of r.foes) {
        if (foe.hp > 0) { survivors.push(foe); continue; }
        const split = c.enemies[foe.type].split;
        if (!split) continue;
        const hp = Math.ceil(split.hp * c.level.strength * (1 + c.rules.waveGrowth * r.wave));
        events.push({ kind: 'split', id: foe.id, x: foe.x, z: foe.z, route: foe.route, amount: split.count });
        for (let i = 0; i < split.count; i++) {
            const id = r.nextId++;
            survivors.push({ id, type: split.type, route: foe.route, travel: foe.travel, x: foe.x, z: foe.z,
                yaw: foe.yaw, scale: split.scale, bounty: split.bounty, leak: split.leak, hp, maxHp: hp });
            events.push({ kind: 'spawn', id, x: foe.x, z: foe.z, route: foe.route });
            r.splitChildren++;
        }
    }
    r.foes = survivors;
}

export function step(r: Run, c: Content, dt: number, events: Fact[] = []) {
    if (r.wait === null || r.outcome !== 'playing' || bossCinematicActive(r))
        return;
    spawn(r, c, dt, events);
    if (bossCinematicActive(r)) return;
    r.elapsed += dt;
    if (r.phase === 'prepare')
        return;
    move(r, c, dt, events);
    if (r.hp === 0)
        return;
    refreshFields(r, c, dt, events);
    advanceHealing(r, c, dt, events);
    advanceWeapons(r, c, dt, events);
    if (!bossCinematicActive(r)) fireTowers(r, c, dt, events);
    replaceDefeated(r, c, events);
    if (bossCinematicActive(r)) return;
    const wave = c.waves[r.wave];
    if (r.foes.length || r.shells.length || r.chains.length || !wave.groups.every((g, i) => r.spawned[i] === g.count))
        return;
    settleWave(r, c, events);
}

export function advance(r: Run, c: Content, seconds: number, events: Fact[]) {
    if (r.wait === null || r.outcome !== 'playing' || bossCinematicActive(r)) return;
    r.carry += seconds;
    while (r.carry + 1e-9 >= c.rules.step && r.outcome === 'playing') {
        r.carry = Math.max(0, r.carry - c.rules.step);
        step(r, c, c.rules.step, events);
        if (bossCinematicActive(r)) {
            r.carry = 0;
            return;
        }
    }
}
