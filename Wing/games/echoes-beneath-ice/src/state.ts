import { arenaFor, bossFor, catalog, enemyMove, floodForBoss, rewardFor, sword } from './data.ts';
type DefenseMode = 'idle' | 'guard' | 'dodge' | 'hurt';
type BossStage = 'approach' | 'windup' | 'active' | 'recover' | 'hurt' | 'parried' | 'broken' | 'submerged' | 'execution';
type Outcome = 'playing' | 'won' | 'lost';
export const SAVE_VERSION = 1;
export function fresh(seed = 17, bossId = catalog.bosses[0].id) {
    const p = catalog.playerStats[0], b = bossFor(bossId), a = arenaFor(bossId);
    const yaw = Math.atan2(a.bossX - a.heroX, a.bossZ - a.heroZ);
    return {
        version: SAVE_VERSION, seed: seed >>> 0, rng: seed >>> 0, frame: 0, bossId: b.id,
        bossIndex: catalog.bosses.indexOf(b), chapterRng: seed >>> 0, chapterQi: 0,
        campaignStage: 'duel' as 'duel'|'reward'|'travel'|'ending', pendingReward: '',
        defeatedBossIds: [] as string[], learnedForms: [] as string[], pithQiShown: false, practice: false,
        tutorialDefense: false, victoryRecorded: false,
        totalFrames: 0, executionFrame: 0, executionDamage: 0, executionCommitted: false,
        bossPhase: 1, phaseFrame: 0, signatureReady: 0, signatureBeat: 0,
        floodStage: 'clear' as 'clear'|'warning'|'active', floodFrame: 0, nextFloodFrame: 0,
        floodIndex: -1, activeFloodZone: '', floodHit: false,
        heroX: a.heroX, heroZ: a.heroZ, bossX: a.bossX, bossZ: a.bossZ,
        heroYaw: yaw, bossYaw: yaw + Math.PI, heroVx: 0, heroVz: 0,
        maxHp: p.hp, playerHp: p.hp, maxBossHp: b.hp, bossHp: b.hp,
        stamina: p.stamina, maxStamina: p.stamina, qi: 0, bossStamina: b.stamina,
        comboNode: 'idle', heroActionFrame: 0, swordHit: false, queuedNode: '',
        lastNode: '', chainUntil: -1, swordYaw: yaw, lastSpendFrame: -999,
        defenseMode: 'idle' as DefenseMode, defenseFrame: 0, defenseCount: 0, guardHeld: false,
        guardReady: 0, dodgeReady: 0, dodgeX: 0, dodgeZ: 0, hurtLength: 0, safeUntil: -1,
        bossStage: 'approach' as BossStage, bossActionFrame: 0, bossMoveId: '',
        bossAimX: -Math.sin(yaw), bossAimZ: -Math.cos(yaw), bossHit: false,
        bossTargetX: a.heroX, bossTargetZ: a.heroZ, shotMoveId: '', shotRemaining: 0,
        shotX: 0, shotZ: 0, shotDirX: 0, shotDirZ: 0,
        bossPosture: 0, maxBossPosture: b.posture, lastPostureFrame: 0,
        parryPressedFrame: -1, perfectParries: 0, riposteBonusDamage: 0, riposteUntil: -1, swordBonusDamage: 0,
        previousMove: '', openingSweep: b.id === catalog.bosses[0].id, firstSweepLesson:false, bossReady: catalog.duelRules[0].openingDelay,
        defeatSource: '', outcome: 'playing' as Outcome, resumePoint: 'gate/' + b.id
    };
}
export type GameState = ReturnType<typeof fresh>;
export const state = fresh();
export function reset(seed = 17) { return Object.assign(state, fresh(seed)); }
export function snapshot(s = state): GameState { return { ...s, defeatedBossIds:[...s.defeatedBossIds], learnedForms:[...s.learnedForms] }; }
function validJourney(s: GameState) {
    const cleared = s.defeatedBossIds.length;
    if (catalog.bosses[s.bossIndex]?.id !== s.bossId ||
        !s.defeatedBossIds.every((id,i) => catalog.bosses[i]?.id === id) ||
        !s.learnedForms.every((id,i) => catalog.rewards.some(r => r.bossId === s.defeatedBossIds[i] && r.forms.includes(id)))) return false;
    if (s.campaignStage === 'reward') {
        return !s.practice && s.outcome === 'playing' && s.playerHp > 0 && s.bossHp === 0 && s.bossPhase === 2 &&
            cleared === s.bossIndex+1 && s.learnedForms.length+1 === cleared &&
            s.pendingReward === s.bossId && s.resumePoint === 'reward/'+s.bossId;
    }
    if (s.pendingReward || s.learnedForms.length !== cleared) return false;
    if (s.practice && (cleared !== catalog.bosses.length || s.bossIndex !== cleared-1)) return false;
    if (s.campaignStage === 'travel') {
        const next = rewardFor(s.bossId).nextBossId;
        return !s.practice && !!next && s.outcome === 'playing' && s.bossHp === 0 && s.playerHp > 0 &&
            cleared === s.bossIndex+1 && s.resumePoint === 'map/'+next;
    }
    if (s.campaignStage === 'ending') {
        if (cleared !== catalog.bosses.length || s.bossIndex !== cleared-1 || s.resumePoint !== 'ending') return false;
        return s.practice && s.outcome === 'lost' ? s.playerHp === 0 :
            s.outcome === 'won' && s.bossPhase === 2 && s.bossHp === 0 && s.playerHp > 0;
    }
    if (s.campaignStage !== 'duel' || !s.practice && cleared !== s.bossIndex) return false;
    if (s.outcome === 'lost') return s.playerHp === 0 && s.resumePoint === 'lost/'+s.bossId;
    if (s.outcome !== 'playing' || s.playerHp <= 0) return false;
    if (s.bossStage === 'submerged' || s.bossStage === 'execution') return s.resumePoint === s.bossStage+'/'+s.bossId;
    return s.resumePoint === 'duel/'+s.bossId || s.frame === 0 && s.resumePoint === 'gate/'+s.bossId;
}

function validCombat(s: GameState) {
    const p = catalog.playerStats[0], b = bossFor(s.bossId);
    const inRange = (value:number,max:number) => value >= 0 && value <= max;
    if (![s.seed,s.rng,s.chapterRng].every(n=>Number.isInteger(n) && inRange(n,0xffffffff))) return false;
    if (![s.frame,s.totalFrames,s.perfectParries,s.executionFrame,s.phaseFrame,s.heroActionFrame,s.bossActionFrame,s.floodFrame,s.signatureBeat,
        s.defenseFrame,s.defenseCount,s.hurtLength,s.guardReady,s.dodgeReady,s.bossReady,s.lastPostureFrame,s.nextFloodFrame,s.signatureReady]
        .every(n=>Number.isSafeInteger(n) && n>=0)) return false;
    if ([s.shotRemaining,s.executionDamage,s.riposteBonusDamage,s.swordBonusDamage].some(n=>n<0)) return false;
    if (s.maxHp!==p.hp || s.maxBossHp!==b.hp || s.maxStamina!==p.stamina || s.maxBossPosture!==b.posture ||
        !inRange(s.playerHp,p.hp) || !inRange(s.bossHp,b.hp) || !inRange(s.stamina,p.stamina) || !inRange(s.bossStamina,b.stamina) ||
        !inRange(s.qi,p.qi) || !inRange(s.chapterQi,catalog.duelRules[0].carryQi) || !inRange(s.bossPosture,b.posture)) return false;
    if (![1,2].includes(s.bossPhase) || !['clear','warning','active'].includes(s.floodStage) ||
        !['idle','guard','dodge','hurt'].includes(s.defenseMode) ||
        !['approach','windup','active','recover','hurt','parried','broken','submerged','execution'].includes(s.bossStage)) return false;
    if ((s.comboNode !== 'idle' && !sword(s.comboNode)) || [s.lastNode,s.queuedNode].some(id=>id && !sword(id))) return false;
    const move = enemyMove(s.bossMoveId);
    if ([s.bossMoveId,s.previousMove,s.shotMoveId].some(id=>id && enemyMove(id)?.bossId !== s.bossId)) return false;
    if (['windup','active'].includes(s.bossStage) && !move) return false;
    if (move && s.signatureBeat >= (move.beats?.length ?? 1)) return false;
    if (s.shotRemaining > 0 && enemyMove(s.shotMoveId)?.family !== 'shot') return false;
    const duel = catalog.duelRules[0];
    if (s.bossStage === 'execution' && (s.executionFrame >= duel.executionFrames ||
        s.executionCommitted !== (s.executionFrame >= duel.executionContact))) return false;
    const flood = floodForBoss(s.bossId);
    if (!Number.isInteger(s.floodIndex) || s.floodIndex < -1 || s.floodIndex >= flood.zones.length) return false;
    if (s.floodStage === 'clear' ? s.activeFloodZone !== '' : s.bossPhase !== 2 || flood.zones[s.floodIndex] !== s.activeFloodZone) return false;
    return !s.defeatSource || s.outcome === 'lost' && (enemyMove(s.defeatSource)?.bossId === s.bossId || flood.zones.includes(s.defeatSource));
}

/** 先完整读取并校验；损坏的关口、招式或计时器不会覆盖当前行程。 */
export function restore(raw: unknown, s = state): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const data = raw as Record<string,unknown>;
    if (data.version !== SAVE_VERSION || typeof data.seed !== 'number' || typeof data.bossId !== 'string') return false;
    const next = fresh(data.seed,data.bossId);
    for (const [key,example] of Object.entries(next)) {
        const value=data[key];
        if (Array.isArray(example)) {
            if (!Array.isArray(value) || !value.every(id=>typeof id === 'string') || new Set(value).size !== value.length) return false;
            Object.assign(next,{[key]:[...value]});
        } else {
            if (typeof value !== typeof example || typeof value === 'number' && !Number.isFinite(value)) return false;
            Object.assign(next,{[key]:value});
        }
    }
    if (!validJourney(next) || !validCombat(next)) return false;
    Object.assign(s,next);
    return true;
}
export function report(s = state): Record<string, unknown> {
    return {
        frame: s.frame, rng:s.rng, heroActionFrame:s.heroActionFrame, heroX: s.heroX, heroZ: s.heroZ, playerHp: s.playerHp, bossHp: s.bossHp,
        bossId: s.bossId, bossMoveId: s.bossMoveId, bossStage: s.bossStage, stamina: s.stamina,
        comboNode: s.comboNode, defenseMode: s.defenseMode, defenseCount: s.defenseCount, qi: s.qi, resumePoint: s.resumePoint,
        bossPosture: s.bossPosture, maxBossPosture: s.maxBossPosture, riposteBonusDamage: s.riposteBonusDamage, perfectParries:s.perfectParries,
        bossPhase: s.bossPhase, phaseFrame: s.phaseFrame, activeFloodZone: s.activeFloodZone, floodStage: s.floodStage,
        floodFrame: s.floodFrame, signatureBeat: s.signatureBeat, bossActionFrame: s.bossActionFrame,
        campaignStage:s.campaignStage, bossIndex:s.bossIndex, pendingReward:s.pendingReward,
        learnedForms:[...s.learnedForms], learnedFormCount:s.learnedForms.length, pithQiShown:s.pithQiShown, executionDamage:s.executionDamage, executionFrame:s.executionFrame, practice:s.practice,
        clearedBosses: s.defeatedBossIds.length, defeatSource: s.defeatSource, outcome: s.outcome,
        campaignOutcome:s.practice?'won':s.outcome, practiceOutcome:s.practice?s.outcome:undefined,
        battleSeconds: s.frame / catalog.duelRules[0].fps, campaignSeconds: (s.totalFrames+s.frame)/catalog.duelRules[0].fps
    };
}
