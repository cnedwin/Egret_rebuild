import type { Object3D } from '@egret/3d';
import { effectiveRank, inRange, location, type Content, type Plot } from './content.ts';
import { bossCinematicActive } from './boss.ts';
import type { Run, Shell, Tower } from './state.ts';
import { canTarget, projectedTravel, shellPosition, visible } from './weapons.ts';

function presentation(still: boolean) {
    return {
        still,
        arcSegments: still ? 1 : 5,
        shellTrail: !still,
        fallRate: (normal: number) => still ? 1 : normal,
        lamps: (lit: number, falling: boolean, clock: number, delay: number) =>
            falling && !still && clock < delay ? 0 : lit
    };
}

const full = presentation(false);
const reduced = presentation(true);

// Both Wing's setting and the platform preference apply on the next frame.
export function battleMotion(calm: boolean, reducedMotion: boolean) {
    return calm || reducedMotion ? reduced : full;
}

// The crowns are carved facing -Z. forwardModel turns the whole assembly to +Z.
export const meteorEmber: [number,number,number] = [0,1.36,-.61];
export const bloomRimY = 1.25;
const muzzlePoints = {
    // Firing elevation before recoil, even if a frame spans several rule steps.
    cannon: [0,1.80,.37],
    meteor: [0,meteorEmber[1],-meteorEmber[2]],
    bloom: [0,bloomRimY,0]
} as const;

type GunNode = Pick<Object3D, 'visible' | 'localToWorld'>;
const guns = new WeakMap<GunNode, keyof typeof muzzlePoints>();

export function registerMortar(node: GunNode, kind: keyof typeof muzzlePoints) {
    guns.set(node,kind);
}

export function mortarMuzzle(base?: GunNode, crown?: GunNode) {
    // A hidden stand-in may have been replaced. Never fire through the old gun underneath.
    const node = crown ?? base;
    if (!node?.visible) return;
    const kind = guns.get(node);
    if (!kind) return;
    const [x,y,z] = node.localToWorld([0,0,0],muzzlePoints[kind]);
    return {x,y,z};
}

// Capture once per shot. Without a known bore, reveal the shell a quarter of the
// way into flight and clip even the oldest trail sample to that same instant.
export function shellFlight(shell: Shell, muzzle: ReturnType<typeof mortarMuzzle>, still: boolean) {
    const visibleFrom = muzzle ? 0 : shell.flight / 4;
    return {
        visibleFrom,
        flash: !still && shell.age < .1 ? muzzle : undefined,
        point(age: number, height: number) {
            return shellPosition(shell, Math.max(visibleFrom,age), height, muzzle);
        }
    };
}

// Start traversing as a visible ground unit approaches the firing window.
// This sight is provisional. Only a live shell can pin the bearing and kick the gun.
function sight(run: Run, c: Content, tower: Tower, plot: Plot) {
    const lead = .48;
    if (tower.cooldown > lead || !run.foes.length || run.phase !== 'march' || bossCinematicActive(run)) return;
    const rank = effectiveRank(c, tower, run.research);
    let first: Run['foes'][number] | undefined, remaining = Infinity;
    for (const foe of run.foes) {
        if (!visible(foe) || !canTarget('shell', c.enemies[foe.type])) continue;
        const route = c.routes[foe.route];
        const left = route.length - foe.travel;
        if (left > remaining || (left === remaining && first && first.id < foe.id)) continue;
        const travel = projectedTravel(run, c, foe, lead);
        if (travel >= route.length || !inRange(location(route, travel), plot, rank.range)) continue;
        first = foe;
        remaining = left;
    }
    if (first) return location(c.routes[first.route], projectedTravel(run, c, first, tower.cooldown + rank.flight!));
}

function ease(u: number) {
    return u * u * (3 - 2 * u);
}

export function mortarMotion(tower: Tower) {
    let yaw = tower.yaw, lift = 0;
    return (run: Run, c: Content, plot: Plot, dt: number, still: boolean) => {
        const shell = run.shells.find(s => s.x === plot.x && s.z === plot.z);
        let recoil = 0;
        if (shell) {
            yaw = Math.atan2(shell.endX - plot.x, shell.endZ - plot.z) * 180 / Math.PI;
            // A short hard stroke, then a slower return against the spring.
            const age = shell.age;
            const back = Math.min(1, age / .066);
            const returnStroke = Math.max(0, 1 - (age - .066) / .32);
            recoil = still ? 0 : age < .066 ? back * (2 - back) : returnStroke ** 2;
            lift = Math.min(1, Math.max(0, (.52 - age) / .32));
        } else {
            const point = still ? undefined : sight(run, c, tower, plot);
            const previous = lift;
            lift = point ? Math.min(1, lift + dt / .36) : Math.max(0, lift - dt / .24);
            if (point) {
                const bearing = Math.atan2(point.x - plot.x, point.z - plot.z) * 180 / Math.PI;
                const turn = (bearing - yaw + 540) % 360 - 180;
                // Ease along the short arc, taking the remaining lead from the moving sight.
                const remaining = 1 - ease(previous);
                const fraction = remaining > 1e-8 ? 1 - (1 - ease(lift)) / remaining : 1;
                yaw = (yaw + turn * fraction + 540) % 360 - 180;
            }
        }
        const raised = still ? 1 : ease(lift);
        return { yaw, pitch: 15 - 23 * raised - 8 * recoil, recoil };
    };
}
