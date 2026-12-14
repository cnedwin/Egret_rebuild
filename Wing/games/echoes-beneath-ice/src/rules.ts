import { fresh, restore, snapshot, type GameState } from './state.ts';
import type { CombatInput, CombatEvent } from './duelInput.ts';
import { constrain, direction, moveHero } from './footwork.ts';
import { advanceKeeper, advanceShot, keeperContact, keeperDamage } from './keeper.ts';
import { advanceFlood, advanceSubmersion, clearFlood, touchMidpoint } from './phase.ts';
import { advanceExecution } from './execution.ts';
import { clearChapter } from './campaign.ts';
import { closeRiposte, decayPosture, recoverPosture } from './posture.ts';
import { collectQi } from './qi.ts';
import { breathe, heroIntent, heroContact, strikeHero, strikeKeeper } from './swordplay.ts';
export type { CombatEvent } from './duelInput.ts';
/** 唯一的 1/60 秒入口。先记录双方的合法接触，再结算，两败时剑客判负。 */
export function step(s: GameState, input: CombatInput = {}): CombatEvent[] {
    const events: CombatEvent[] = [];
    if (s.outcome !== 'playing' || s.campaignStage !== 'duel')
        return events;
    if (s.bossStage === 'execution') {
        s.guardHeld = !!input.guard;
        if (advanceExecution(s,events)) {
            if (s.bossPhase === 1) touchMidpoint(s,events);
            else clearChapter(s,events);
        }
        return events;
    }
    if (s.bossStage === 'submerged') {
        advanceSubmersion(s, !!input.guard, events);
        return events;
    }
    s.frame++;
    if (s.resumePoint === 'gate/' + s.bossId)
        s.resumePoint = 'duel/' + s.bossId;
    const from = direction(s);
    s.heroYaw = Math.atan2(from.x, from.z);
    heroIntent(s, input, events);
    if (events.some(e => e.kind === 'execution')) {
        clearFlood(s);
        return events;
    }
    moveHero(s, input);
    if (!recoverPosture(s, events))
        advanceKeeper(s, events);
    constrain(s);
    const to = direction(s);
    s.heroYaw = Math.atan2(to.x, to.z);
    const hitBoss = heroContact(s, events), hitHero = keeperContact(s);
    const meleeMove = s.bossMoveId, shotMove = advanceShot(s);
    const meleeDamage = hitHero ? keeperDamage(s, meleeMove) : 0;
    const hpBeforeContact = s.playerHp;
    if (hitBoss)
        strikeKeeper(s, events);
    if (hitHero)
        strikeHero(s, meleeDamage, events, meleeMove);
    if (shotMove)
        strikeHero(s, keeperDamage(s, shotMove), events, shotMove, true);
    advanceFlood(s, events);
    collectQi(s, events);
    constrain(s);
    breathe(s);
    decayPosture(s);
    if (s.playerHp <= 0) {
        let remaining = hpBeforeContact;
        for (const event of events) {
            if (remaining <= 0 || event.kind !== 'hurt' && event.kind !== 'floodHit') continue;
            remaining -= event.amount ?? 0;
            if (remaining <= 0) s.defeatSource = event.move ?? '';
        }
        s.outcome = 'lost';
        if (s.practice) s.campaignStage = 'ending';
        s.resumePoint = s.practice ? 'ending' : 'lost/' + s.bossId;
        events.push({ kind: 'lose' });
    }
    else if (s.bossPhase === 1) {
        touchMidpoint(s, events);
    }
    else if (s.bossHp <= 0) {
        clearChapter(s,events);
    }
    if (s.outcome !== 'playing' || s.campaignStage !== 'duel') {
        clearFlood(s);
        closeRiposte(s);
    }
    return events;
}

/** Reuse the save validator but never load a clip into the player's journey. */
export function duelReplay(live: GameState) {
    return {
        id: 'ice/v1/'+live.bossId,
        // Save acknowledgements belong to the device. Neither is a combat rule or a replay side effect.
        capture: (copy = live) => ({ ...snapshot(copy), tutorialDefense:false, victoryRecorded:false }),
        restore(raw: unknown) {
            const copy = fresh();
            if (!restore(raw,copy) || copy.bossId !== live.bossId || copy.practice !== live.practice ||
                copy.campaignStage !== 'duel' || copy.outcome !== 'playing') throw Error('Incompatible duel checkpoint');
            return copy;
        },
        advance(copy: GameState, input: CombatInput) {
            if (!input || typeof input !== 'object' || Array.isArray(input) ||
                !Object.entries(input).every(([key,value]) => key === 'x' || key === 'z'
                    ? Number.isFinite(value) && Math.abs(value) <= 1.000001
                    : ['light','heavy','dodge','guard','ultimate','execute'].includes(key) && typeof value === 'boolean'))
                throw Error('Invalid duel input');
            return step(copy,input);
        }
    };
}
