import { bossFor, catalog, chargeBeatFrames,enemyMove, phaseFor, windupFor } from './data.ts';
import { direction } from './footwork.ts';
import type { GameState } from './state.ts';
import type { CombatEvent } from './duelInput.ts';

/** 第二刺的转轴是第一道尺印的中点。落脚点、冰上的两道墨线和窄带接触共用这个坐标。 */
export function crossedRuler(s: GameState, index: number) {
    const beats = enemyMove(s.bossMoveId)!.beats!;
    const yaw = s.bossYaw + (beats[index].yawOffsetDeg - beats[s.signatureBeat].yawOffsetDeg) * Math.PI / 180;
    const dx = Math.sin(yaw), dz = Math.cos(yaw), half = beats[index].range / 2;
    if (!s.signatureBeat && s.bossStage === 'windup') return {x:s.bossX,z:s.bossZ,dx,dz,yaw};
    return { x:s.bossTargetX - dx*half, z:s.bossTargetZ - dz*half, dx, dz, yaw };
}
function aim(s: GameState, yawOffset = 0, lateral = 0) {
    const a = direction(s);
    s.bossYaw = Math.atan2(-a.x, -a.z) + yawOffset * Math.PI / 180;
    s.bossAimX = Math.sin(s.bossYaw);
    s.bossAimZ = Math.cos(s.bossYaw);
    s.bossTargetX = s.heroX + s.bossAimZ * lateral;
    s.bossTargetZ = s.heroZ - s.bossAimX * lateral;
}
/** 盏雨共用首次锁下的横轴。存档内的当前圈心足以还原其余两圈。 */
export function cupLanding(s: GameState, index: number) {
    const beats = enemyMove(s.bossMoveId)!.beats!;
    const offset = beats[index].lateral - beats[s.signatureBeat].lateral;
    return {x:s.bossTargetX + s.bossAimZ * offset, z:s.bossTargetZ - s.bossAimX * offset};
}
function prepare(s: GameState, events: CombatEvent[]) {
    const a = direction(s), boss = bossFor(s.bossId), rules = catalog.duelRules[0];
    aim(s);
    const phase = phaseFor(s.bossId, s.bossPhase);
    const available = catalog.bossMoves.filter(m => phase.moves.includes(m.id) &&
        a.distance >= m.minDistance && a.distance <= m.maxDistance && m.cost <= s.bossStamina &&
        m.id !== s.previousMove && (!m.cooldown || s.frame >= s.signatureReady));
    let move = available[0];
    if (s.openingSweep) {
        move = available.find(m => m.family === 'sweep' && a.distance <= rules.firstSweepDistance);
    }
    else if (s.frame >= s.bossReady && available.length > 1) {
        s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
        const weight = (m: typeof available[number]) => m.weight ?? (boss.preferred.includes(m.family) ? rules.preferredWeight : rules.defaultWeight);
        let choice = (s.rng / 4294967296) * available.reduce((v, m) => v + weight(m), 0);
        move = available.find(m => (choice -= weight(m)) < 0) || available[0];
    }
    if (s.frame >= s.bossReady && move) {
        s.bossMoveId = move.id;
        s.previousMove = move.id;
        s.firstSweepLesson = s.openingSweep;
        s.openingSweep = false;
        s.bossStage = 'windup';
        s.bossActionFrame = 1;
        s.bossHit = false;
        s.signatureBeat = 0;
        if (move.cooldown) s.signatureReady = s.frame + move.cooldown;
        aim(s, move.beats?.[0]?.yawOffsetDeg, move.beats?.[0]?.lateral);
        s.bossStamina -= move.cost;
        events.push({ kind: 'telegraph', move: move.id });
        return;
    }
    // 收招后可拉开到突刺的最短起手距离；禁连发不应使贴身的首领站死。
    const next = catalog.bossMoves.find(m => phase.moves.includes(m.id) && m.id !== s.previousMove);
    const retreat = !s.openingSweep && next && a.distance < next.minDistance;
    const advance = a.distance > rules.firstSweepDistance || (!s.openingSweep && next && a.distance > next.maxDistance);
    const stride = (retreat ? 1 : advance ? -1 : 0) * boss.speed / rules.fps;
    s.bossX += a.x * stride;
    s.bossZ += a.z * stride;
}
export function advanceKeeper(s: GameState, events: CombatEvent[]) {
    const b = bossFor(s.bossId);
    if (s.bossStage === 'approach' || s.bossStage === 'recover')
        s.bossStamina = Math.min(b.stamina, s.bossStamina + b.regen / catalog.duelRules[0].fps);
    if (s.bossStage === 'approach') {
        prepare(s, events);
        return;
    }
    const move = enemyMove(s.bossMoveId);
    s.bossActionFrame++;
    if (s.bossStage === 'hurt') {
        if (s.bossActionFrame > b.hurtFrames) {
            s.bossStage = 'approach';
            s.bossActionFrame = 0;
        }
        return;
    }
    if (!move)
        return;
    if (s.bossStage === 'windup') {
        const duration = windupFor(move.id, s.bossPhase, s.signatureBeat);
        if(move.family==='charge' && chargeBeatFrames(move.id,s.bossPhase).includes(s.bossActionFrame))
            events.push({kind:'chargeBeat',move:move.id});
        const lockAt = duration - catalog.duelRules[0].aimLock;
        if (move.motion === 'crossedThrust' && s.signatureBeat === 1) {
            const foot = crossedRuler(s, 1);
            const left = Math.max(1, lockAt - s.bossActionFrame + 1);
            s.bossX += (foot.x - s.bossX) / left;
            s.bossZ += (foot.z - s.bossZ) / left;
        } else if (move.motion === 'retreatSweep' && s.signatureBeat === 1) {
            // 沿旧轴拖回半身。仅在前摇早段退步，扫到哪里在出钳前就能看清。
            if (s.bossActionFrame <= lockAt && lockAt > 1) {
                const retreat = b.radius / (lockAt - 1);
                s.bossX -= s.bossAimX * retreat;
                s.bossZ -= s.bossAimZ * retreat;
            }
        } else if (s.bossActionFrame <= lockAt && !(s.signatureBeat > 0 && (move.motion === 'fixedLandings' || move.motion === 'opposedSweeps')))
            aim(s, move.beats?.[s.signatureBeat]?.yawOffsetDeg, move.beats?.[s.signatureBeat]?.lateral);
        else if (move.family === 'leap' && s.bossActionFrame <= duration) {
            // 最后十帧朝原落点运动；桨尖砸环心，身体停在环心近侧，避免推走站在原地的人。
            const reach = b.radius + catalog.playerStats[0].radius;
            const left = duration - s.bossActionFrame + 1;
            s.bossX += (s.bossTargetX - s.bossAimX * reach - s.bossX) / left;
            s.bossZ += (s.bossTargetZ - s.bossAimZ * reach - s.bossZ) / left;
        }
        if (s.bossActionFrame > duration) {
            s.bossStage = 'active';
            s.bossActionFrame = 1;
            if (move.family === 'shot') {
                s.shotX = s.bossX;
                s.shotZ = s.bossZ;
                s.shotDirX = s.bossAimX;
                s.shotDirZ = s.bossAimZ;
                s.shotMoveId = move.id;
                s.shotRemaining = move.range;
            }
            const strike: CombatEvent = { kind: 'bossStrike', move: move.id };
            if (move.motion === 'crossedThrust' && s.signatureBeat === 0) {
                s.bossTargetX = s.bossX + s.bossAimX * move.beats[0].range / 2;
                s.bossTargetZ = s.bossZ + s.bossAimZ * move.beats[0].range / 2;
            }
            const part = move.beats?.[s.signatureBeat];
            if (part?.shape === 'circle') {
                strike.tap = {x:s.bossTargetX,z:s.bossTargetZ,beat:s.signatureBeat};
            } else if (part) {
                const reach = part.range;
                strike.tap = { x: s.bossX + s.bossAimX * reach,
                    z: s.bossZ + s.bossAimZ * reach, beat: s.signatureBeat };
            }
            events.push(strike);
        }
    }
    else if (s.bossStage === 'active' && s.bossActionFrame <= move.active && move.motion === 'crossedThrust') {
        const line = crossedRuler(s,s.signatureBeat);
        const stride = move.beats[s.signatureBeat].range / (2 * move.active);
        s.bossX += line.dx * stride;
        s.bossZ += line.dz * stride;
    }
    else if (s.bossStage === 'active' && s.bossActionFrame > move.active) {
        const nextBeat = move.beats?.[s.signatureBeat + 1];
        if (nextBeat) {
            const turn = move.motion === 'crossedThrust' ? crossedRuler(s, s.signatureBeat + 1) : undefined;
            const landing = move.motion === 'fixedLandings' ? cupLanding(s,s.signatureBeat+1) : undefined;
            s.signatureBeat++;
            s.bossHit = false;
            s.bossStage = 'windup';
            if (turn) {
                s.bossYaw = turn.yaw;
                s.bossAimX = turn.dx;
                s.bossAimZ = turn.dz;
            } else if (move.motion === 'opposedSweeps') {
                // 首袖锁下的中缝贯穿整个动作，第二袖只翻到中缝另一侧。
                const prior = move.beats[s.signatureBeat - 1];
                s.bossYaw += (nextBeat.yawOffsetDeg - prior.yawOffsetDeg) * Math.PI / 180;
                s.bossAimX = Math.sin(s.bossYaw);
                s.bossAimZ = Math.cos(s.bossYaw);
            } else if (landing) {
                s.bossTargetX = landing.x;
                s.bossTargetZ = landing.z;
            } else if (move.motion !== 'retreatSweep') aim(s, nextBeat.yawOffsetDeg, nextBeat.lateral);
            events.push({ kind: 'telegraph', move: move.id });
        } else {
            s.bossStage = 'recover';
        }
        s.bossActionFrame = 1;
    }
    else if (s.bossStage === 'recover' && s.bossActionFrame > move.recovery) {
        s.bossStage = 'approach';
        s.bossActionFrame = 0;
        s.bossReady = s.frame + phaseFor(s.bossId, s.bossPhase).thinkFrames;
        s.bossMoveId = '';
    }
}
export function keeperContact(s: GameState) {
    return s.bossStage === 'active' && !s.bossHit && insideKeeperStrike(s);
}
export function insideKeeperStrike(s: GameState) {
    const m = enemyMove(s.bossMoveId);
    if (!m)
        return false;
    if (m.family === 'shot') return false;
    const beat = m.beats?.[s.signatureBeat];
    const shape = beat?.shape ?? catalog.moveFamilies.find(family => family.id === m.family)?.shape;
    const range = beat?.range ?? m.range;
    if (m.motion === 'crossedThrust') {
        const line = crossedRuler(s, s.signatureBeat);
        const x = s.heroX - line.x, z = s.heroZ - line.z;
        const along = x*line.dx + z*line.dz;
        return along >= 0 && along <= range && Math.abs(x*line.dz - z*line.dx) <= beat!.width / 2;
    }
    if (shape === 'circle')
        return Math.hypot(s.heroX - s.bossTargetX, s.heroZ - s.bossTargetZ) <= range;
    const a = direction(s), forward = (-a.x * s.bossAimX - a.z * s.bossAimZ) * a.distance;
    if (shape === 'line' || shape === 'grab') {
        const side = Math.abs(a.x * s.bossAimZ - a.z * s.bossAimX) * a.distance;
        return forward >= 0 && forward <= range && side <= (beat?.width ?? m.width) / 2;
    }
    return a.distance <= range && forward >= a.distance * Math.cos((beat?.arc ?? m.arc) * Math.PI / 360);
}
export function keeperDamage(s: GameState, moveId: string): number {
    const move = enemyMove(moveId);
    if (!move) return 0;
    const damage = move.beats?.[s.signatureBeat]?.damage ?? move.damage;
    if (move.beats && !move.scaleBeatDamage) return damage;
    const boss = catalog.bosses.find(row => row.id === move.bossId)!;
    return Math.round(damage * boss.damageFactor);
}
/** 远射的独立轨道。按本帧经过的线段测距，首领收招后仍可格挡或避开飞苇。 */
export function advanceShot(s: GameState): string {
    if (!s.shotMoveId) return '';
    const m = enemyMove(s.shotMoveId);
    if (!m) {
        s.shotMoveId = '';
        s.shotRemaining = 0;
        return '';
    }
    const distance = Math.min(m.speed / catalog.duelRules[0].fps, s.shotRemaining);
    const dx = s.heroX - s.shotX, dz = s.heroZ - s.shotZ;
    const along = Math.max(0, Math.min(distance, dx * s.shotDirX + dz * s.shotDirZ));
    const contact = Math.hypot(dx - along * s.shotDirX, dz - along * s.shotDirZ) <= m.width / 2;
    s.shotX += s.shotDirX * distance;
    s.shotZ += s.shotDirZ * distance;
    s.shotRemaining = Math.max(0, s.shotRemaining - distance);
    if (contact || s.shotRemaining < 1e-8) {
        s.shotMoveId = '';
        s.shotRemaining = 0;
    }
    return contact ? m.id : '';
}
