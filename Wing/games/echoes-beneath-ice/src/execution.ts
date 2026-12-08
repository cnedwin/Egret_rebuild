import { catalog, phaseFor } from './data.ts';
import { direction } from './footwork.ts';
import { closeRiposte } from './posture.ts';
import type { GameState } from './state.ts';
import type { CombatEvent } from './duelInput.ts';

export function canExecute(s: GameState) {
    return s.bossStage === 'broken' && s.comboNode === 'idle' && (s.defenseMode === 'idle' || s.defenseMode === 'guard')
        && direction(s).distance <= catalog.duelRules[0].executionRange;
}

export function startExecution(s: GameState, events: CombatEvent[]) {
    if (!canExecute(s)) return false;
    if(s.defenseMode==='guard')s.guardReady=s.frame+catalog.playerStats[0].guardRelease;
    s.defenseMode='idle';
    s.defenseFrame=0;
    s.parryPressedFrame=-1;
    s.bossStage = 'execution';
    s.bossMoveId = '';
    s.executionFrame = 0;
    s.executionCommitted = false;
    s.heroVx = s.heroVz = 0;
    s.shotMoveId = '';
    s.shotRemaining = 0;
    s.chainUntil = -1;
    closeRiposte(s);
    s.resumePoint = 'execution/' + s.bossId;
    events.push({kind:'execution',move:'execution'});
    return true;
}

/** 美术分镜以第 31 帧为落刀点，编辑处决时长后仍对齐实际接触。 */
export function cutFrame(frame: number) {
    const r = catalog.duelRules[0];
    if (frame <= r.executionContact) return 31 * frame / Math.max(1, r.executionContact);
    return 31 + 56 * (frame - r.executionContact) / Math.max(1, r.executionFrames - r.executionContact);
}

/** 致命落刀后直到领谱一直沿用这一刀的倒地姿态，包括一个显示帧越过落刀和收势的情况。 */
export function holdExecutionFall(s: GameState, held: boolean, events: readonly CombatEvent[]) {
    return s.bossPhase === 2 && s.bossHp === 0 && s.executionCommitted
        && (held || s.bossStage === 'execution' || events.some(event => event.kind === 'executeEnd'));
}

export function advanceExecution(s: GameState, events: CombatEvent[]) {
    const row = catalog.duelRules[0];
    s.executionFrame++;
    if (!s.executionCommitted && s.executionFrame >= row.executionContact) {
        const floor = Math.round(s.maxBossHp * phaseFor(s.bossId,s.bossPhase).hpFraction);
        const damage = Math.max(0,s.bossHp-floor);
        s.bossHp -= damage;
        s.executionDamage += damage;
        s.executionCommitted = true;
        events.push({kind:'executeHit',move:'execution',amount:damage});
    }
    if (s.executionFrame < row.executionFrames) return false;
    s.bossStage = 'recover';
    events.push({kind:'executeEnd',move:'execution'});
    return true;
}
