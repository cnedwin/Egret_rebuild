import { effectiveRank, inRange, type Content, type Course, type Plot } from './content.ts';
import type { Run } from './state.ts';
import { canTarget, visible } from './weapons.ts';

interface Span {
    from: number;
    to: number;
    x: number;
    z: number;
    dx: number;
    dz: number;
}

// Clip in road distance, including both ends of a bend. A single tangent has no length.
function clip(road: Course, plot: Plot, range: number, earliest: number) {
    const spans: Span[] = [];
    let start = 0, covered = 0;
    for (const [i, length] of road.lengths.entries()) {
        if (!length) continue;
        const [x,z] = road.points[i], [ex,ez] = road.points[i+1];
        const dx = (ex-x)/length, dz = (ez-z)/length;
        const along = (plot.x-x)*dx + (plot.z-z)*dz;
        const across = (plot.x-x)*dz - (plot.z-z)*dx;
        if (Math.abs(across) < range) {
            const half = Math.sqrt(range*range - across*across);
            const a = Math.max(0, earliest-start, along-half), b = Math.min(length, along+half);
            if (b > a) {
                spans.push({ from: start+a, to: start+b, x: x+a*dx, z: z+a*dz, dx, dz });
                covered += b-a;
            }
        }
        start += length;
    }
    return { id: road.id, spans, fraction: covered/road.length };
}

export type SitePreview = ReturnType<typeof sitePreview>;

/** Primary targeting windows for this wave. Splash, chain hops and kills are not guaranteed. */
export function sitePreview(c: Content, r: Run, plot: Plot, type: string) {
    const rank = effectiveRank(c, { type, level: 1 }, r.research);
    const { attack } = c.towers.find(t => t.id === type)!;
    const support = attack === 'aura';
    const allies: Plot[] = [];
    if (support) {
        for (const tower of r.towers) {
            const target = c.plots.find(p => p.id === tower.plot)!;
            if ((tower.boost ?? 0) >= (rank.boost ?? 0) || !inRange(plot, target, rank.range)) continue;
            if (!effectiveRank(c, tower, r.research).boost) allies.push(target);
        }
    }
    const first = new Map<string, number>();
    let groundOnly = false, cloaked = false, hiddenInReach = false;
    function include(id: string, enemy: string, travel: number, seen: boolean) {
        const species = c.enemies[enemy];
        if (support) {
            if (!species.hiddenTime || !rank.reveal) return;
        } else {
            if (!canTarget(attack, species)) { groundOnly = true; return; }
            if (species.hiddenTime) cloaked = true;
            if (!seen) {
                hiddenInReach ||= clip(c.routes[id], plot, rank.range, travel).spans.length > 0;
                return;
            }
        }
        first.set(id, Math.min(first.get(id) ?? Infinity, travel));
    }
    c.waves[r.wave].groups.forEach((group,i) => {
        if (r.phase === 'prepare' || (r.spawned[i] ?? 0) < group.count) include(group.route, group.enemy, 0, true);
    });
    if (r.phase === 'march') {
        for (const foe of r.foes) if (foe.hp > 0) include(foe.route, foe.type, foe.travel, visible(foe));
    }
    const lanes = Array.from(first, ([id, travel]) => clip(c.routes[id], plot, rank.range, travel))
        .filter(lane => lane.spans.length > 0);
    return { plot, type, range: rank.range, support, allies, lanes, groundOnly, cloaked, hiddenInReach };
}
