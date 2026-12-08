import { arenaFor, catalog, phaseFor } from './data.ts';
import { invincible } from './swordplay.ts';
import { closeRiposte } from './posture.ts';
import type { GameState } from './state.ts';
import type { CombatEvent } from './duelInput.ts';

export const floodFor = (s: GameState) =>
    catalog.floods.find(row => row.id === phaseFor(s.bossId, s.bossPhase).floodId);

/** 将实际换相进度映到美术的 96 帧分镜；读档、变速与自定义演出时长均共用。 */
export function lakeFrame(s: GameState) {
    const duration = Math.max(1, phaseFor(s.bossId, 1).transitionFrames);
    return 96 * Math.min(1, Math.max(0, s.phaseFrame / duration));
}

/** 0 为立在冰上，1 为全身潜没；水面合拢的九帧让下一次出水有可见的起点。 */
export function keeperImmersion(frame:number){
    const ease=(v:number)=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t);};
    return ease((frame-22)/26)*(1-ease((frame-56)/40));
}

/** 预告、渲染与实浪读取同一条边线。圆形湖岸以场地半径裁边。 */
export function floodBounds(s: GameState) {
    const row = floodFor(s);
    const outer = arenaFor(s.bossId).halfX;
    return { side: (s.floodIndex % 2 === 1 ? 1 : -1) as -1 | 1, inner: outer - (row?.width ?? 0), outer };
}

export function floodGeometry(s: GameState) {
    const row = floodFor(s), bank = floodBounds(s), index = Math.max(0,s.floodIndex);
    const center = row?.centers[index] ?? [0,0];
    const x = row?.shape === 'lineX' ? bank.side * row.offset : center[0];
    return { ...bank, shape:row?.shape ?? 'edge', width:row?.width ?? 0,
        radius:row?.radius ?? 0, x, z:center[1], axis:(row?.shape === 'cross' && index === 1 ? 'z' : 'x') as 'x'|'z' };
}

/** 返回去最近安全面的推出方向。预告、实浪与闪避策略共读同一几何。 */
export function floodPush(s: GameState,x:number,z:number) {
    const g = floodGeometry(s);
    if (g.shape === 'edge') return x * g.side >= g.inner ? {x:-g.side,z:0} : null;
    const dx=x-g.x, dz=z-g.z;
    if (g.shape === 'ring' || g.shape === 'corners') {
        const length = Math.hypot(dx,dz);
        const ring = g.shape === 'ring';
        if (ring ? Math.abs(length-g.radius)>g.width/2 : length>g.radius) return null;
        const sign = ring && length<g.radius ? -1 : 1;
        return { x:length ? sign*dx/length : 1, z:length ? sign*dz/length : 0 };
    }
    const d = g.axis === 'x' ? dx : dz;
    if (Math.abs(d) > g.width/2) return null;
    const sign = Math.sign(d) || -g.side;
    return g.axis === 'x' ? {x:sign,z:0} : {x:0,z:sign};
}

export function clearFlood(s: GameState) {
    s.activeFloodZone = '';
    s.floodStage = 'clear';
    s.floodFrame = 0;
    s.floodHit = false;
}

export function touchMidpoint(s: GameState, events: CombatEvent[]) {
    if (s.bossPhase !== 1 || s.bossHp > Math.round(s.maxBossHp * phaseFor(s.bossId, 1).hpFraction)) return;
    s.bossPhase = 2;
    s.phaseFrame = 0;
    s.bossStage = 'submerged';
    s.bossActionFrame = 0;
    s.bossMoveId = '';
    s.bossHit = false;
    s.previousMove = '';
    s.openingSweep = false;
    s.signatureBeat = 0;
    s.signatureReady = s.frame;
    s.shotMoveId = '';
    s.shotRemaining = 0;
    s.bossPosture = 0;
    s.lastPostureFrame = s.frame;
    s.comboNode = 'idle';
    s.heroActionFrame = 0;
    s.queuedNode = '';
    s.lastNode = '';
    s.chainUntil = -1;
    s.swordHit = false;
    closeRiposte(s);
    s.swordBonusDamage = 0;
    s.parryPressedFrame = -1;
    s.defenseMode = 'idle';
    s.defenseFrame = 0;
    s.hurtLength = 0;
    s.heroVx = s.heroVz = 0;
    s.dodgeX = s.dodgeZ = 0;
    s.floodIndex = -1;
    clearFlood(s);
    s.resumePoint = 'submerged/' + s.bossId;
    events.push({ kind: 'phaseBreak' });
}

/** 只推进可存续的演出游标；交锋帧、体力、攻防与冷却在水下一起停住。 */
export function advanceSubmersion(s: GameState, guard: boolean, events: CombatEvent[]) {
    s.guardHeld = guard;
    if (++s.phaseFrame < phaseFor(s.bossId, 1).transitionFrames) return;
    const a = arenaFor(s.bossId), row = floodFor(s);
    s.heroX = a.heroX;
    s.heroZ = a.heroZ;
    s.bossX = a.bossX;
    s.bossZ = a.bossZ;
    s.heroYaw = Math.atan2(s.bossX - s.heroX, s.bossZ - s.heroZ);
    s.bossYaw = s.heroYaw + Math.PI;
    s.bossTargetX = s.heroX;
    s.bossTargetZ = s.heroZ;
    s.bossAimX = Math.sin(s.bossYaw);
    s.bossAimZ = Math.cos(s.bossYaw);
    s.bossStage = 'approach';
    s.bossReady = s.frame + phaseFor(s.bossId, s.bossPhase).thinkFrames;
    s.nextFloodFrame = s.frame + (row?.safeFrames ?? 0);
    s.resumePoint = 'duel/' + s.bossId;
    events.push({ kind: 'phaseRise' });
}

export function advanceFlood(s: GameState, events: CombatEvent[]) {
    const row = floodFor(s);
    if (!row) return;
    if (s.floodStage === 'clear') {
        if (s.frame < s.nextFloodFrame) return;
        s.floodIndex = (s.floodIndex + 1) % row.zones.length;
        s.activeFloodZone = row.zones[s.floodIndex];
        s.floodStage = 'warning';
        s.floodFrame = 0;
        s.nextFloodFrame = s.frame + row.period;
        s.floodHit = false;
        events.push({ kind: 'floodWarn', move: s.activeFloodZone });
        return;
    }
    s.floodFrame++;
    if (s.floodStage === 'warning') {
        if (s.floodFrame < row.warning) return;
        s.floodStage = 'active';
        s.floodFrame = 0;
        events.push({ kind: 'floodSurge', move: s.activeFloodZone });
    }
    if (s.floodFrame >= row.active) {
        clearFlood(s);
        return;
    }
    const push = floodPush(s,s.heroX,s.heroZ);
    if (s.floodHit || invincible(s) || !push) return;
    s.floodHit = true;
    const amount = Math.min(s.playerHp, row.damage);
    s.playerHp -= amount;
    s.heroX += push.x * row.push;
    s.heroZ += push.z * row.push;
    events.push({ kind: 'floodHit', move: s.activeFloodZone, amount });
}
