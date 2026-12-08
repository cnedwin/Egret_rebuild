import { catalog, offeredForms, rewardFor } from './data.ts';
import { fresh } from './state.ts';
import type { GameState } from './state.ts';
import type { CombatEvent } from './duelInput.ts';

export function formChoices(s: GameState) {
    if(s.campaignStage !== 'reward' || s.practice || s.pendingReward !== s.bossId ||
        s.defeatedBossIds.at(-1) !== s.bossId || s.learnedForms.length + 1 !== s.defeatedBossIds.length) return [];
    const ids = offeredForms(s.pendingReward, s.seed);
    return ids.flatMap(id => catalog.swordForms.filter(row => row.id === id));
}

export function clearChapter(s: GameState, events: CombatEvent[]) {
    if (s.campaignStage !== 'duel') return;
    if (s.practice) {
        s.campaignStage = 'ending';
        s.outcome = 'won';
        s.resumePoint = 'ending';
        events.push({kind:'win'});
        return;
    }
    if (s.defeatedBossIds.includes(s.bossId)) return;
    s.defeatedBossIds.push(s.bossId);
    s.pendingReward = s.bossId;
    s.campaignStage = 'reward';
    s.resumePoint = 'reward/' + s.bossId;
    events.push({kind:'reward', move:s.bossId});
}

/** 选中卡片只改界面；确认才一次性消费当前首领的三折剑谱。 */
export function chooseForm(s: GameState, id: string) {
    if (!formChoices(s).some(row => row.id === id) || s.learnedForms.includes(id)) return false;
    const next = rewardFor(s.pendingReward).nextBossId;
    s.learnedForms.push(id);
    s.pendingReward = '';
    s.campaignStage = next ? 'travel' : 'ending';
    s.outcome = next ? 'playing' : 'won';
    s.resumePoint = next ? 'map/' + next : 'ending';
    return true;
}

function openDuel(s: GameState, id: string, qi: number, rng: number, advance: boolean) {
    const chapter = fresh(s.seed, id);
    Object.assign(chapter, {
        chapterQi:qi, qi, chapterRng:rng, rng, practice:s.practice, tutorialDefense:s.tutorialDefense,
        defeatedBossIds:[...s.defeatedBossIds], learnedForms:[...s.learnedForms], pithQiShown:s.pithQiShown,
        defenseCount:s.defenseCount, perfectParries:s.perfectParries, executionDamage:s.executionDamage, totalFrames:s.totalFrames + (advance ? s.frame : 0)
    });
    Object.assign(s, chapter);
}

export function enterNextDuel(s: GameState) {
    if (s.campaignStage !== 'travel') return false;
    const id = rewardFor(s.bossId).nextBossId;
    if (!id) return false;
    openDuel(s,id,Math.min(catalog.duelRules[0].carryQi, s.qi),s.rng,true);
    return true;
}

export function retryDuel(s: GameState) {
    if (s.outcome !== 'lost' || s.campaignStage !== 'duel') return false;
    openDuel(s,s.bossId,s.chapterQi,s.chapterRng,false);
    return true;
}

export function beginPractice(s: GameState) {
    if (s.campaignStage !== 'ending' || s.learnedForms.length !== catalog.rewards.length) return false;
    const qi=s.practice?s.chapterQi:Math.min(catalog.duelRules[0].carryQi,s.qi);
    const rng=s.practice?s.chapterRng:s.rng;
    s.practice = true;
    openDuel(s,s.bossId,qi,rng,false);
    return true;
}
