import type { Content } from './content.ts';
import type { Fact } from './rules.ts';
import type { Enemy, Run } from './state.ts';

function patient(healer: Enemy, run: Run, radius: number) {
    let best: Enemy | undefined;
    for (const ally of run.foes) {
        if (ally === healer || ally.hp <= 0 || ally.hp >= ally.maxHp) continue;
        if (Math.hypot(ally.x - healer.x, ally.z - healer.z) > radius) continue;
        const difference = best ? ally.hp * best.maxHp - best.hp * ally.maxHp : 0;
        if (!best || difference < 0 || (difference === 0 && ally.id < best.id)) best = ally;
    }
    return best;
}

export function advanceHealing(run: Run, c: Content, dt: number, events: Fact[]) {
    for (const healer of run.foes) {
        const ability = c.enemies[healer.type];
        if (!ability.healInterval || healer.hp <= 0) continue;
        const next = (healer.healClock ?? 0) + dt;
        healer.healClock = next;
        if (!healer.windingUp && next + 1e-8 >= ability.healInterval - (ability.healWindup ?? 0)) {
            healer.windingUp = true;
            events.push({ kind: 'healWindup', id: healer.id, x: healer.x, z: healer.z });
        }
        if (next + 1e-8 < ability.healInterval) continue;
        healer.healClock = Math.max(0, next - ability.healInterval);
        healer.windingUp = false;
        const target = patient(healer, run, ability.healRange!);
        if (!target) continue;
        const amount = Math.min(ability.healAmount!, target.maxHp - target.hp);
        target.hp += amount;
        run.healedHp += amount;
        events.push({ kind: 'heal', sourceId: healer.id, fromX: healer.x, fromZ: healer.z,
            id: target.id, x: target.x, z: target.z, amount });
    }
}
