import { catalog, openingSword, enemyMove, phaseFor, sword } from './data.ts';
import { direction } from './footwork.ts';
import { addPosture, closeRiposte, openRiposte, takeRiposte } from './posture.ts';
import { spendFullQi } from './qi.ts';
import { formValue, learnedEffect } from './forms.ts';
import { startExecution } from './execution.ts';
import type { GameState } from './state.ts';
import type { CombatEvent, CombatInput } from './duelInput.ts';
function coversCost(stamina:number,cost:number) {
    return stamina + 1e-8 >= cost;
}
function pay(s: GameState, cost: number) {
    if (!coversCost(s.stamina,cost))
        return false;
    s.stamina = Math.max(0, s.stamina - cost);
    s.lastSpendFrame = s.frame;
    return true;
}
function clearSword(s: GameState) {
    s.comboNode = 'idle';
    s.heroActionFrame = 0;
    s.queuedNode = '';
    s.lastNode = '';
    s.chainUntil = -1;
    s.swordBonusDamage = 0;
}
function drawSword(s: GameState, id: string, events: CombatEvent[]) {
    const m = sword(id);
    const ultimate = id === 'ultimate';
    if (!m || (ultimate ? !spendFullQi(s) : !pay(s, Math.max(0,m.cost+formValue(s,'cost',id))))) {
        events.push({ kind: 'deny', move: id, shortage:m?(ultimate?'qi':'stamina'):undefined });
        return false;
    }
    s.comboNode = m.id;
    s.heroActionFrame = 1;
    s.swordHit = false;
    s.queuedNode = '';
    s.lastNode = '';
    s.swordYaw = s.heroYaw;
    s.swordBonusDamage = m.kind === 'light' ? takeRiposte(s) : 0;
    if (s.swordBonusDamage > 0) {
        const slide = formValue(s,'advance','riposte'), towards = direction(s);
        s.heroX += slide * towards.x;
        s.heroZ += slide * towards.z;
        events.push({ kind: 'riposte', move: id });
    }
    events.push({ kind: ultimate ? 'ultimate' : m.kind === 'light' ? 'light' : 'heavy', move: id });
    return true;
}
function nextNode(id: string, i: CombatInput) {
    const m = sword(id);
    return i.heavy ? m?.nextHeavy : i.light ? m?.nextLight : '';
}
function dodge(s: GameState, i: CombatInput, events: CombatEvent[]) {
    const p = catalog.playerStats[0];
    if (s.frame < s.dodgeReady || !pay(s, p.dodgeCost)) {
        events.push({ kind: 'deny', move: 'dodge', shortage:s.frame>=s.dodgeReady?'stamina':undefined });
        return false;
    }
    clearSword(s);
    s.defenseMode = 'dodge';
    s.defenseCount++;
    s.defenseFrame = 1;
    s.dodgeReady = s.frame + p.dodgeCooldown;
    const length = Math.hypot(i.x || 0, i.z || 0);
    const a = direction(s);
    s.dodgeX = length ? (i.x || 0) / length : -a.x;
    s.dodgeZ = length ? (i.z || 0) / length : -a.z;
    events.push({ kind: 'dodge' });
    return true;
}
export function heroIntent(s: GameState, i: CombatInput, events: CombatEvent[]) {
    const p = catalog.playerStats[0], rules = catalog.duelRules[0];
    const newGuard = !!i.guard && !s.guardHeld;
    s.guardHeld = !!i.guard;
    if (s.riposteUntil >= 0 && s.frame > s.riposteUntil) closeRiposte(s);
    if (s.defenseMode === 'dodge' || s.defenseMode === 'hurt') {
        s.defenseFrame++;
        const duration = s.defenseMode === 'dodge' ? p.dodgeFrames : s.hurtLength;
        if (s.defenseFrame <= duration)
            return;
        if (s.defenseMode === 'hurt')
            s.safeUntil = s.frame + p.wakeProtection - 1;
        s.defenseMode = 'idle';
        s.defenseFrame = 0;
    }
    if (s.defenseMode === 'guard') {
        if ((i.heavy || i.execute) && startExecution(s, events)) return;
        if (i.dodge && dodge(s, i, events)) {
            s.guardReady = s.frame + p.guardRelease;
            return;
        }
        if (i.guard) {
            if (i.light && s.riposteBonusDamage > 0 && drawSword(s, openingSword('light').id, events)) {
                s.guardReady = s.frame + p.guardRelease;
                s.defenseMode = 'idle';
                s.defenseFrame = 0;
                return;
            }
            s.defenseFrame++;
            return;
        }
        s.guardReady = s.frame + p.guardRelease;
        s.defenseMode = 'idle';
        s.defenseFrame = 0;
    }
    const current = sword(s.comboNode);
    if (current) {
        const duration = current.windup + current.active + Math.max(0,current.recovery + formValue(s,'recovery',current.id));
        s.heroActionFrame++;
        if (s.heroActionFrame <= duration) {
            if (i.dodge && s.heroActionFrame > duration - rules.dodgeCancel && dodge(s, i, events))
                return;
            // A confirmed hit opens one follow-up slot. Recovery and stamina still gate its release.
            if (s.swordHit || s.heroActionFrame > duration - rules.comboBuffer) {
                const next = nextNode(current.id, i);
                if (next)
                    s.queuedNode = next;
            }
            return;
        }
        const buffered = s.queuedNode;
        clearSword(s);
        s.lastNode = current.id;
        s.chainUntil = s.frame + rules.comboGrace + formValue(s,'grace',current.id) - 1;
        if (buffered && !(i.guard && s.frame >= s.guardReady)) {
            drawSword(s, buffered, events);
            return;
        }
    }
    if ((i.heavy || i.execute) && startExecution(s, events)) return;
    if (i.dodge && dodge(s, i, events))
        return;
    if (i.guard && s.frame >= s.guardReady) {
        s.defenseMode = 'guard';
        s.defenseFrame = 1;
        s.parryPressedFrame = newGuard ? s.frame : -1;
        if(newGuard)s.lastNode = '';
        events.push({ kind: 'guard' });
        return;
    }
    if (i.ultimate && drawSword(s,'ultimate',events)) return;
    if (i.light || i.heavy) {
        const chained = s.frame <= s.chainUntil ? nextNode(s.lastNode, i) : '';
        drawSword(s, chained || openingSword(i.heavy ? 'heavy' : 'light').id, events);
    }
}
export function committedSwing(s:GameState){
    const move=sword(s.comboNode);
    return !!move && s.heroActionFrame<=move.windup+move.active;
}

export function fighterYaw(s:GameState){
    return committedSwing(s)?s.swordYaw:s.heroYaw;
}

export function swordReach(s: GameState, move: ReturnType<typeof openingSword>) {
    return move.range + formValue(s,'range',move.id);
}
export function heroContact(s: GameState, events: CombatEvent[]) {
    const m = sword(s.comboNode);
    if (!m || s.swordHit)
        return false;
    const f = s.heroActionFrame - m.windup;
    if (f === m.active + 1)
        events.push({ kind: 'miss', move: m.id });
    if (f < 1 || f > m.active)
        return false;
    const a = direction(s);
    return a.distance <= swordReach(s,m) && a.x * Math.sin(s.swordYaw) + a.z * Math.cos(s.swordYaw) >= Math.cos((m.arc+formValue(s,'arc',m.id)) * Math.PI / 360);
}
export function strikeKeeper(s: GameState, events: CombatEvent[]) {
    const m = sword(s.comboNode)!;
    s.swordHit = true;
    const floor = Math.round(s.maxBossHp * phaseFor(s.bossId, s.bossPhase).hpFraction);
    const damage = Math.min(m.damage + formValue(s,'damage',m.id) + s.swordBonusDamage, Math.max(0, s.bossHp - floor));
    s.bossHp -= damage;
    const a = direction(s), r = catalog.duelRules[0];
    const push = m.kind === 'heavy' ? r.heavyPush : r.lightPush;
    s.bossX += a.x * push;
    s.bossZ += a.z * push;
    if (s.bossStage === 'approach') {
        s.bossStage = 'hurt';
        s.bossActionFrame = 1;
    }
    const returned = Math.min(s.maxStamina-s.stamina,formValue(s,'refund',m.id));
    s.stamina += returned;
    const hit:CombatEvent = { kind: 'hit', move: m.id, amount: damage };
    events.push(hit);
    if (returned>0) {
        const form=learnedEffect(s,'refund',m.id);
        if(form)hit.formGain={id:form.id,amount:returned};
    }
    const ripostePosture = s.swordBonusDamage > 0 ? formValue(s,'posture','riposte') : 0;
    if (s.bossHp > floor) {
        const base = m.posture + formValue(s,'posture',m.id);
        const before = s.bossPosture;
        addPosture(s,base+ripostePosture,m.id,events);
        const extra = s.bossPosture-before-base;
        if (extra>0 && ripostePosture>0) {
            const form=learnedEffect(s,'posture','riposte');
            if(form)hit.formGain={id:form.id,amount:extra};
        }
    }
}
export function invincible(s: GameState) {
    const p = catalog.playerStats[0];
    return s.frame <= s.safeUntil || (s.comboNode === 'ultimate' && s.heroActionFrame <= catalog.duelRules[0].ultimateInvFrames)
        || s.defenseMode === 'dodge' && s.defenseFrame >= p.dodgeInvStart && s.defenseFrame <= p.dodgeInvEnd;
}
export function strikeHero(s: GameState, damage: number, events: CombatEvent[], moveId = s.bossMoveId, flying = false) {
    if (!flying) s.bossHit = true;
    if (invincible(s)) {
        events.push({ kind: 'miss', move: moveId });
        return;
    }
    const p = catalog.playerStats[0], r = catalog.duelRules[0];
    const a = flying ? { x: -s.shotDirX, z: -s.shotDirZ } : direction(s);
    const front = a.x * Math.sin(s.heroYaw) + a.z * Math.cos(s.heroYaw) >= Math.cos(p.guardArc * Math.PI / 360);
    let hurt = p.hurtFrames;
    const attack = enemyMove(moveId);
    if (s.defenseMode === 'guard' && front && attack?.family !== 'grab' && attack?.beats?.[s.signatureBeat]?.blockable !== false) {
        if (s.parryPressedFrame >= 0 && s.frame - s.parryPressedFrame < r.parryWindow) {
            openRiposte(s, moveId, events);
            return;
        }
        if (pay(s, p.blockCost)) {
            s.defenseCount++;
            events.push({ kind: 'block', move: moveId });
            return;
        }
        s.stamina = 0;
        s.lastSpendFrame = s.frame;
        damage = Math.ceil(damage * r.guardBreakDamageFactor);
        hurt = p.guardBreak;
        events.push({ kind: 'stumble', move: moveId });
    }
    s.playerHp = Math.max(0, s.playerHp - damage);
    if (attack?.motion === 'retreatSweep' && s.signatureBeat===0 && s.bossStage==='active') {
        // 已经抓实就收网；无敌帧躲过时仍要面对回扫。
        s.bossStage='recover';
        s.bossActionFrame=1;
    }
    s.defenseMode = 'hurt';
    s.defenseFrame = 1;
    s.hurtLength = hurt;
    clearSword(s);
    s.heroVx = 0;
    s.heroVz = 0;
    s.heroX -= a.x * catalog.duelRules[0].hurtPush;
    s.heroZ -= a.z * catalog.duelRules[0].hurtPush;
    events.push({ kind: 'hurt', move: moveId, amount: damage });
}
function staminaAfterRecovery(s:GameState,firstFrame:number,lastFrame:number,guarding:boolean) {
    const p = catalog.playerStats[0];
    const firstEligible=Math.max(firstFrame,s.lastSpendFrame+p.regenDelay+1);
    const ticks=Math.max(0,lastFrame-firstEligible+1);
    const rate=p.regenPerSecond*(guarding?p.guardRegenFactor:1);
    return Math.min(s.maxStamina,s.stamina+ticks*rate/catalog.duelRules[0].fps);
}
export function canBlockAt(s:GameState,contactFrame:number) {
    // 接触先扣体力，本帧末尾恢复的部分只能付下一击。
    const beforeContact=staminaAfterRecovery(s,s.frame+1,contactFrame-1,true);
    return coversCost(beforeContact,catalog.playerStats[0].blockCost);
}
export function breathe(s: GameState) {
    s.stamina=staminaAfterRecovery(s,s.frame,s.frame,s.defenseMode==='guard');
}
