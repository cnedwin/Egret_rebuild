import {location, type Content, type Course, type Species} from './content.ts';
import type { Enemy, Run } from './state.ts';
import type { Fact } from './rules.ts';
import { settleWave } from './settleWave.ts';

/** The fatal volley drives the whale back along the causeway. Its shell cannot
 * settle inside the crystal or a battery, even when killed at the final bend. */
export function whaleFallPosition(route:Course,pose:{x:number;z:number},fall:number) {
    let previous=0, nearest=Infinity, travel=0;
    for(const [i,length] of route.lengths.entries()){
        const [x,z]=route.points[i],[ex,ez]=route.points[i+1];
        const u=Math.min(1,Math.max(0,((pose.x-x)*(ex-x)+(pose.z-z)*(ez-z))/(length*length||1)));
        const gap=Math.hypot(x+u*(ex-x)-pose.x,z+u*(ez-z)-pose.z);
        if(gap<nearest){nearest=gap;travel=previous+u*length;}
        previous+=length;
    }
    const end=location(route,Math.max(0,travel-4.8));
    const u=Math.min(1,Math.max(0,fall));
    const drift=u*u*(3-2*u);
    return {x:pose.x+(end.x-pose.x)*drift,z:pose.z+(end.z-pose.z)*drift};
}

// Egret bounds its update delta after a long frame. The camera uses foreground
// wall time instead; inactive samples close the interval without catching up.
export function cinematicClock() {
    let previous: number | undefined, accumulated = 0;
    return {
        sample(milliseconds: number, active: boolean) {
            if (active && previous !== undefined)
                accumulated += Math.max(0, milliseconds - previous) / 1000;
            previous = active ? milliseconds : undefined;
        },
        consume() {
            const seconds = accumulated;
            accumulated = 0;
            return seconds;
        }
    };
}

export function whalefallStep(clock: number, realSeconds: number, rate: number, fallSeconds: number) {
    return Math.max(0, Math.min(realSeconds, fallSeconds - clock)) * rate;
}

export function bossCinematicActive(run: Run) {
    return run.outcome === 'playing' && (run.bossPhase === 1 || run.bossPhase === 4);
}

export function skipBossArrival(run: Run) {
    if (run.outcome !== 'playing' || run.bossPhase !== 1) return;
    run.bossPhase = 2;
    run.bossClock = 0;
}

// The caller supplies unscaled display seconds, only while the arena is unpaused.
export function advanceBossCinematic(run: Run, c: Content, realSeconds: number, events: Fact[] = [], flyoverSeconds = c.tuning.bossSweep) {
    if (!bossCinematicActive(run) || !Number.isFinite(realSeconds) || realSeconds <= 0) return;
    const limit = run.bossPhase === 1 ? flyoverSeconds : c.rules.fallSeconds + c.rules.coastHold;
    run.bossClock = Math.min(limit, run.bossClock + realSeconds);
    if (run.bossClock + 1e-9 < limit) return;
    if (run.bossPhase === 1) skipBossArrival(run);
    else {
        run.bossClock = limit;
        settleWave(run, c, events);
    }
}

export function bossPose({id, route, x, z, yaw}: Enemy) {
    return {id, route, x, z, yaw};
}

export function marchSpeed(run: Run, species: Species) {
    return species.boss && run.bossPhase === 3 ? species.openedSpeed ?? species.speed : species.speed;
}

export function resolveBossHit(run: Run, c: Content, foe: Enemy, events: Fact[]) {
    const species = c.enemies[foe.type];
    if (!species.boss) return;
    const pose = bossPose(foe);
    if (run.bossPhase === 2 && foe.hp <= foe.maxHp * species.openFraction!) {
        run.bossPhase = 3;
        events.push({kind: 'bossRupture', ...pose});
    }
    if (foe.hp === 0) {
        run.bossPhase = 4;
        run.bossPose = pose;
        run.bossClock = 0;
        run.litLamps = c.level.lamps.length;
        events.push({kind: 'bossDown', ...pose});
    }
}
