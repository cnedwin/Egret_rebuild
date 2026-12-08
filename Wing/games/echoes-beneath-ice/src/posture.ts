import { catalog, phaseFor } from './data.ts';
import { formValue } from './forms.ts';
import type { GameState } from './state.ts';
import type { CombatEvent } from './duelInput.ts';

function interrupt(s: GameState, stage: 'broken' | 'parried') {
    s.bossStage = stage;
    s.bossActionFrame = 1;
    s.bossHit = true;
    s.shotMoveId = '';
    s.shotRemaining = 0;
}

export function addPosture(s: GameState, points: number, move: string, events: CombatEvent[]) {
    if (s.bossStage === 'broken') return;
    s.bossPosture = Math.min(s.maxBossPosture, s.bossPosture + points);
    s.lastPostureFrame = s.frame;
    if (s.bossPosture >= s.maxBossPosture) {
        interrupt(s, 'broken');
        events.push({ kind: 'break', move });
    }
}

export function closeRiposte(s: GameState) {
    s.riposteBonusDamage = 0;
    s.riposteUntil = -1;
}

export function takeRiposte(s: GameState) {
    const bonus = s.frame <= s.riposteUntil ? s.riposteBonusDamage : 0;
    closeRiposte(s);
    return bonus;
}

function riposteWindow(s:GameState) {
    return catalog.duelRules[0].riposteWindow + formValue(s,'window','parry');
}

export function riposteFraction(s:GameState) {
    return s.riposteBonusDamage>0 ? Math.max(0,Math.min(1,(s.riposteUntil-s.frame)/riposteWindow(s))) : 0;
}

export function openRiposte(s: GameState, move: string, events: CombatEvent[]) {
    const r = catalog.duelRules[0];
    s.perfectParries++;
    s.parryPressedFrame = -1;
    s.riposteBonusDamage = r.riposteDamage + formValue(s,'damage','riposte');
    s.riposteUntil = s.frame + riposteWindow(s);
    s.stamina = Math.min(s.maxStamina,s.stamina + formValue(s,'refund','parry'));
    if (s.bossStage !== 'broken') interrupt(s, 'parried');
    events.push({ kind: 'parry', move });
    addPosture(s, r.parryPosture, move, events);
}

/** 硬直由模拟帧推进，演出的慢放不会偷走玩家的回剑或破势窗口。 */
export function recoverPosture(s: GameState, events: CombatEvent[]) {
    const r = catalog.duelRules[0];
    if (s.bossStage !== 'broken' && s.bossStage !== 'parried') return false;
    const broken = s.bossStage === 'broken';
    if (++s.bossActionFrame > (broken ? r.breakWindow : r.parryStun)) {
        if (broken) {
            s.bossPosture = Math.round(s.maxBossPosture * r.standPostureFactor);
            s.lastPostureFrame = s.frame;
            events.push({ kind: 'rise', move: s.bossMoveId });
        }
        s.bossMoveId = '';
        s.bossStage = 'approach';
        s.bossActionFrame = 0;
        s.bossReady = s.frame + phaseFor(s.bossId, s.bossPhase).thinkFrames;
    }
    return true;
}

export function decayPosture(s: GameState) {
    const r = catalog.duelRules[0];
    if (s.bossStage !== 'broken' && s.frame - s.lastPostureFrame > r.postureDecayDelay)
        s.bossPosture = Math.max(0, s.bossPosture - r.postureDecayPerSecond / r.fps);
}
