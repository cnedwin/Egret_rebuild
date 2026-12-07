import { effectiveRank, type Content } from './content.ts';
import type { Fact } from './rules.ts';
import { strongestSlow, type Enemy, type Run } from './state.ts';

export function refreshFields(run: Run, c: Content, dt = 0, events: Fact[] = []) {
    const sources = run.towers.flatMap(tower => {
        const rank = effectiveRank(c, tower, run.research);
        if (!rank?.boost) return [];
        return [{ rank, plot: c.plots.find(p => p.id === tower.plot)! }];
    });
    for (const tower of run.towers) {
        const plot = c.plots.find(p => p.id === tower.plot)!;
        const receives = !sources.some(s => s.plot.id === plot.id);
        let boost = 0;
        if (receives) {
            for (const source of sources) {
                if (Math.hypot(source.plot.x - plot.x, source.plot.z - plot.z) <= source.rank.range) {
                    boost = Math.max(boost, source.rank.boost!);
                }
            }
        }
        if (boost !== (tower.boost ?? 0)) {
            tower.cooldown *= (1 + (tower.boost ?? 0)) / (1 + boost);
            tower.boost = boost;
        }
    }
    for (const foe of run.foes) {
        const species = c.enemies[foe.type];
        const wasHiddenPhase = !!foe.hidden;
        const wasConcealed = !!foe.hidden && (foe.revealedFor ?? 0) <= 0;
        if (species.visibleTime && species.hiddenTime) {
            const period = species.visibleTime + species.hiddenTime;
            const next = (foe.cloakClock ?? 0) + dt;
            foe.cloakClock = Math.max(0, next - period * Math.floor((next + 1e-8) / period));
            foe.hidden = foe.cloakClock + 1e-8 >= species.visibleTime;
        } else if (!foe.hidden && !foe.revealedFor) continue;
        let duration = Math.max(0, (foe.revealedFor ?? 0) - dt);
        for (const { rank, plot } of sources) {
            if (Math.hypot(foe.x - plot.x, foe.z - plot.z) <= rank.range) {
                duration = Math.max(duration, rank.reveal ?? 0);
            }
        }
        foe.revealedFor = duration < 1e-8 ? 0 : duration;
        const litAtFade = !wasHiddenPhase && foe.hidden && foe.revealedFor > 0;
        if (litAtFade || (wasConcealed && (!foe.hidden || foe.revealedFor > 0))) {
            events.push({ kind: 'reveal', id: foe.id, x: foe.x, z: foe.z });
        }
    }
}

// Integrate across expiry boundaries so crossing the end of a freeze in one tick
// preserves both the slowed and the normal portion of the enemy's movement.
export function travelTime(foe: Enemy, dt: number): number {
    if (!foe.slows?.length) return dt;
    let left = dt, travel = 0;
    while (left > 1e-8 && foe.slows.length) {
        const untilExpiry = Math.min(left, ...foe.slows.map(s => s.remaining));
        travel += untilExpiry * (1 - strongestSlow(foe));
        left -= untilExpiry;
        for (const slow of foe.slows) slow.remaining -= untilExpiry;
        foe.slows = foe.slows.filter(s => s.remaining > 1e-8);
    }
    return travel + left;
}
