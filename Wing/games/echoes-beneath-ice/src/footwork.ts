import { arenaFor, bossFor, catalog } from './data.ts';
import type { GameState } from './state.ts';
import type { CombatInput } from './duelInput.ts';
export function direction(s: GameState) {
    const x = s.bossX - s.heroX, z = s.bossZ - s.heroZ;
    const distance = Math.hypot(x, z);
    return { x: distance ? x / distance : Math.sin(s.heroYaw), z: distance ? z / distance : Math.cos(s.heroYaw), distance };
}
/** 松杆后每帧先减速再移动。只累加仍有余速的帧，与 moveHero 的冰面滑行相同。 */
export function coastingPosition(s:GameState, frames:number) {
    const speed=Math.hypot(s.heroVx,s.heroVz);
    if(!speed)return {x:s.heroX,z:s.heroZ};
    const fps=catalog.duelRules[0].fps,brake=catalog.playerStats[0].deceleration/fps;
    const n=brake>0?Math.min(frames,Math.floor(speed/brake)):frames;
    const seconds=n*(1-brake*(n+1)/(2*speed))/fps;
    return {x:s.heroX+s.heroVx*seconds,z:s.heroZ+s.heroVz*seconds};
}
export function constrain(s: GameState) {
    const arena = arenaFor(s.bossId), p = catalog.playerStats[0], b = bossFor(s.bossId);
    function stayOnIce(x:number,z:number,radius:number) {
        const inset = arena.radius - radius;
        const halfX = arena.halfX - inset, halfZ = arena.halfZ - inset;
        if (arena.shape === 'rect')
            return { x:Math.max(-halfX,Math.min(halfX,x)), z:Math.max(-halfZ,Math.min(halfZ,z)) };
        const k = Math.min(1,1 / (Math.hypot(x/halfX,z/halfZ) || 1));
        return { x:x*k, z:z*k };
    }
    const h = stayOnIce(s.heroX, s.heroZ, arena.radius - p.radius);
    const e = stayOnIce(s.bossX, s.bossZ, arena.radius - b.radius);
    s.heroX = h.x;
    s.heroZ = h.z;
    s.bossX = e.x;
    s.bossZ = e.z;
    const axis = direction(s), overlap = p.radius + b.radius - axis.distance;
    if (overlap > 0) {
        const hh = stayOnIce(h.x - axis.x * overlap / 2, h.z - axis.z * overlap / 2, arena.radius - p.radius);
        const remaining = Math.max(0, p.radius + b.radius - Math.hypot(e.x - hh.x, e.z - hh.z));
        const ee = stayOnIce(e.x + axis.x * remaining, e.z + axis.z * remaining, arena.radius - b.radius);
        const rest = Math.max(0, p.radius + b.radius - Math.hypot(ee.x - hh.x, ee.z - hh.z));
        const end = stayOnIce(hh.x - axis.x * rest, hh.z - axis.z * rest, arena.radius - p.radius);
        s.heroX = end.x;
        s.heroZ = end.z;
        s.bossX = ee.x;
        s.bossZ = ee.z;
    }
}
export function moveHero(s: GameState, input: CombatInput) {
    const p = catalog.playerStats[0], fps = catalog.duelRules[0].fps;
    if (s.defenseMode === 'dodge') {
        const stride = p.dodgeDistance / p.dodgeFrames;
        s.heroX += s.dodgeX * stride;
        s.heroZ += s.dodgeZ * stride;
        s.heroVx = 0;
        s.heroVz = 0;
    }
    else {
        let x = input.x || 0, z = input.z || 0;
        const length = Math.hypot(x, z);
        if (length > 1) {
            x /= length;
            z /= length;
        }
        const speed = s.defenseMode === 'hurt' || s.comboNode !== 'idle' ? 0 : s.defenseMode === 'guard' ? p.guardSpeed : p.speed;
        const dx = x * speed - s.heroVx, dz = z * speed - s.heroVz;
        const maxStep = (length && speed ? p.acceleration : p.deceleration) / fps;
        const factor = Math.min(1, maxStep / (Math.hypot(dx, dz) || 1));
        s.heroVx += dx * factor;
        s.heroVz += dz * factor;
        s.heroX += s.heroVx / fps;
        s.heroZ += s.heroVz / fps;
    }
}
