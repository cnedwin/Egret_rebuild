import {canExecute} from './execution.ts';
import { snapshot, type GameState } from './state.ts';
import { step } from './rules.ts';
import { catalog, openingSword, enemyMove, sword, windupFor } from './data.ts';
import { coastingPosition,direction } from './footwork.ts';
import { formValue } from './forms.ts';
import { canBlockAt, swordReach } from './swordplay.ts';
import { crossedRuler, cupLanding, insideKeeperStrike } from './keeper.ts';
import { floodPush } from './phase.ts';
import type {GuideDevice} from './actionBindings.ts';
export function compactLandscape(width: number, height: number) {
    return height > 0 && width >= height && height <= 480 && width <= 1024;
}
/** A small landscape stage starts with its on-screen controls, even before its first touch. */
export function guideDevice(last: GuideDevice | undefined, coarse: boolean, width: number, height: number): GuideDevice {
    return last ?? (coarse || compactLandscape(width,height) ? 'touch' : 'keyboard');
}

/** 只看尚能命中的有效帧；松杆时剑客会滑行，脚下和停下处可能分属两个圈。 */
function glazeFooting(s:GameState) {
    if(enemyMove(s.bossMoveId)?.motion !== 'fixedLandings'||(s.bossStage!=='windup'&&s.bossStage!=='active'))return;
    const move=enemyMove(s.bossMoveId)!,beats=move.beats!;
    const current=s.signatureBeat,wind=windupFor(move.id,s.bossPhase,current);
    if(current===0 && s.bossStage==='windup' && s.bossActionFrame<wind-catalog.duelRules[0].aimLock)
        return {x:s.bossAimZ,z:-s.bossAimX};
    const untilImpact=(s.bossStage==='windup'?wind:0)+1-s.bossActionFrame;
    const first=current+Number(s.bossStage==='active' && s.bossHit);
    for(let i=first;i<beats.length;i++){
        const beat=beats[i],center=cupLanding(s,i);
        const start=untilImpact+beat.frame-beats[current].frame;
        for(let tick=Math.max(1,start);tick<start+move.active;tick++){
            const foot=coastingPosition(s,tick),dx=foot.x-center.x,dz=foot.z-center.z;
            const distance=Math.hypot(dx,dz);
            if(distance>beat.range)continue;
            const side=beat.lateral>0?-1:1;
            return distance>.001?{x:dx/distance,z:dz/distance}:{x:s.bossAimZ*side,z:-s.bossAimX*side};
        }
    }
    return {x:0,z:0};
}
/** 只有仍会掠过脚下的弹体需要侧移，飞远的弹体不能转走追身箭头。 */
export function shotArrival(s:GameState) {
    const shot=enemyMove(s.shotMoveId);
    if(!shot)return Infinity;
    const dx=s.heroX-s.shotX,dz=s.heroZ-s.shotZ,along=dx*s.shotDirX+dz*s.shotDirZ;
    if(along<0||along>s.shotRemaining||Math.abs(dx*s.shotDirZ-dz*s.shotDirX)>shot.width/2)return Infinity;
    return Math.ceil((along-shot.width/2)*catalog.duelRules[0].fps/shot.speed);
}
export function guidedStep(s:GameState) {
    const escape=s.floodStage!=='clear' && floodPush(s,s.heroX,s.heroZ);
    if(escape)return escape;
    const shot=Number.isFinite(shotArrival(s));
    if(!shot){
        const footing=glazeFooting(s);
        if(footing)return footing;
        if(s.bossStage==='windup'||s.bossStage==='active'){
            const family=enemyMove(s.bossMoveId)?.family;
            if(family==='sweep'||family==='charge'){
                const facing=direction(s);
                return {x:-facing.x,z:-facing.z};
            }
            if(enemyMove(s.bossMoveId)?.motion === 'opposedSweeps')return {x:-s.bossAimX,z:-s.bossAimZ};
            if(family==='leap'||(enemyMove(s.bossMoveId)?.motion === 'mixedStrikes' && s.signatureBeat===2)){
                const x=s.heroX-s.bossTargetX,z=s.heroZ-s.bossTargetZ,len=Math.hypot(x,z);
                return len>.01?{x:x/len,z:z/len}:{x:s.bossAimZ,z:-s.bossAimX};
            }
        }
    }
    const facing=direction(s);
    if(shot || s.bossStage==='windup' || s.bossStage==='active'){
        const dx=shot?s.shotDirZ:s.bossAimZ, dz=shot?-s.shotDirX:-s.bossAimX;
        const ruler=enemyMove(s.bossMoveId)?.motion === 'crossedThrust'?crossedRuler(s,s.signatureBeat):undefined;
        const originX=shot?s.shotX:ruler?.x??s.bossX,originZ=shot?s.shotZ:ruler?.z??s.bossZ;
        const offset=(s.heroX-originX)*dx+(s.heroZ-originZ)*dz;
        const sign=Math.abs(offset)>.03?Math.sign(offset):(s.heroX*dx+s.heroZ*dz>0?-1:1);
        // 第二点锁线后斜向篙衣身侧闪入，落脚处仍能赶上收桨的空当。
        if(enemyMove(s.bossMoveId)?.motion === 'pairedThrust' && s.signatureBeat===1 && primaryAction(s)==='dodge'){
            const x=sign*dx+facing.x,z=sign*dz+facing.z,length=Math.hypot(x,z);
            if(length>.001)return {x:x/length,z:z/length};
        }
        return {x:sign*dx,z:sign*dz};
    }
    return {x:facing.x,z:facing.z};
}
/** 接触前能付格挡耗力才教持防；最后八帧的新起防能以弹反接招。 */
export function guardCue(s:GameState) {
    if(s.campaignStage!=='duel'||s.outcome!=='playing'||s.bossStage!=='windup')return;
    if(s.comboNode!=='idle'||(s.defenseMode!=='idle'&&s.defenseMode!=='guard'))return;
    if(s.floodStage!=='clear' && floodPush(s,s.heroX,s.heroZ))return;
    const m=enemyMove(s.bossMoveId);
    if(!m||m.family==='grab'||m.beats?.[s.signatureBeat]?.blockable===false)return;
    const left=windupFor(m.id,s.bossPhase,s.signatureBeat)-s.bossActionFrame+1;
    if(s.guardReady>s.frame+1 || left<=0 || (!s.firstSweepLesson&&!insideKeeperStrike(s)))return;
    const contact=s.frame+left, window=catalog.duelRules[0].parryWindow;
    if(left<=window && insideKeeperStrike(s)){
        if(s.defenseMode==='idle' && !s.guardHeld)return 'parry';
        if(s.defenseMode==='guard' && s.parryPressedFrame>=0 && contact-s.parryPressedFrame<window)return 'parrying';
    }
    return canBlockAt(s,contact)?'guard':undefined;
}
export interface RiposteCue {
    kind:'step'|'ready'|'rest';
    gap:number;
}

/** 只在回剑可操作时试走一次轻击。用副本逐帧走到有效段末，包含借檐、冰面余速和守关者恢复走动。
 *  距离仅供标尺使用，亮剑必须等到这次出招在副本里真正命中。 */
export function riposteCue(s:GameState):RiposteCue|undefined {
    if(!s.riposteBonusDamage || s.frame>=s.riposteUntil || s.campaignStage!=='duel' || s.outcome!=='playing' ||
        s.comboNode!=='idle' || (s.defenseMode!=='idle' && s.defenseMode!=='guard') ||
        (s.bossStage!=='parried' && s.bossStage!=='approach' && s.bossStage!=='recover' && s.bossStage!=='hurt') ||
        (s.floodStage!=='clear' && floodPush(s,s.heroX,s.heroZ)) || Number.isFinite(shotArrival(s)))return;
    const copy=snapshot(s);
    let events=step(copy,{light:true,guard:s.defenseMode==='guard'});
    const draw=events.find(e=>e.kind==='riposte');
    if(!draw)return events.some(e=>e.shortage==='stamina')?{kind:'rest',gap:0}:undefined;
    const move=sword(draw.move!)!,reach=swordReach(s,move);
    let gap=Infinity;
    for(let f=1;f<=move.windup+move.active;f++){
        if(f>1)events=step(copy);
        if(events.some(e=>e.kind==='hit' && e.move===move.id))return {kind:'ready',gap:0};
        if(copy.comboNode!==move.id || copy.outcome!=='playing')return;
        if(f>move.windup)gap=Math.min(gap,direction(copy).distance-reach);
    }
    return {kind:'step',gap:Math.max(0,gap)};
}

export function primaryAction(s:GameState,counter=riposteCue(s)):'light'|'heavy'|'guard'|'dodge'|'stick'|'hold'|'ultimate'|undefined {
    if(s.campaignStage!=='duel'||s.outcome!=='playing'||s.bossStage==='submerged'||s.bossStage==='execution')return;
    if(s.floodStage!=='clear' && floodPush(s,s.heroX,s.heroZ))return 'stick';
    if(s.defenseMode==='hurt'||s.defenseMode==='dodge'||s.comboNode!=='idle')return;
    if(s.firstSweepLesson && guardCue(s))return 'guard';
    if(canExecute(s))return 'heavy';
    const p=catalog.playerStats[0],r=catalog.duelRules[0],distance=direction(s).distance;
    const dodgeAt=(frames:number)=>s.stamina>=p.dodgeCost && s.frame+1>=s.dodgeReady &&
        frames>=p.dodgeInvStart && frames<=Math.floor((p.dodgeInvStart+p.dodgeInvEnd)/2);
    const arrival=shotArrival(s);
    if(Number.isFinite(arrival))return dodgeAt(arrival)?'dodge':'stick';
    const footing=glazeFooting(s);
    if(footing){
        if(!footing.x&&!footing.z)return 'hold';
        const left=windupFor(s.bossMoveId,s.bossPhase,s.signatureBeat)-s.bossActionFrame+1;
        return s.bossStage==='windup' && insideKeeperStrike(s) && dodgeAt(left)?'dodge':'stick';
    }
    const m=enemyMove(s.bossMoveId);
    if(m && (s.bossStage==='windup'||s.bossStage==='active')){
        if(m.motion === 'pairedThrust' && s.signatureBeat===0)return 'stick';
        if(s.bossStage==='active')return;
        const left=windupFor(m.id,s.bossPhase,s.signatureBeat)-s.bossActionFrame+1;
        if(['signature','grab','leap','thrust','shot'].includes(m.family))
            return insideKeeperStrike(s)&&dodgeAt(left)?'dodge':'stick';
        if(guardCue(s))return 'guard';
        return insideKeeperStrike(s)?'stick':undefined;
    }
    if(s.bossStage==='broken'&&distance>r.executionRange)return 'stick';
    if(counter)return counter.kind==='ready'?'light':counter.kind==='step'?'stick':undefined;
    // 若试剑途中已被打断，不再用静止射程补出一次轻击指令。
    if(s.riposteBonusDamage>0 && s.frame<s.riposteUntil)return;
    if(s.qi>=p.qi && s.defenseMode==='idle' && !s.guardHeld && !s.riposteBonusDamage)
        return distance<=sword('ultimate')!.range?'ultimate':'stick';
    const chain=s.chainUntil>=s.frame+1?sword(s.lastNode):undefined;
    const light=sword(chain?.nextLight ?? '') ?? openingSword('light');
    const reaches=(move:typeof light)=>distance<=swordReach(s,move);
    const affordable=(move:typeof light)=>s.stamina>=Math.max(0,move.cost+formValue(s,'cost',move.id));
    if(s.defenseMode==='guard'){
        if(s.bossStage==='recover' && !reaches(light))return 'stick';
        return;
    }
    if(reaches(light)&&affordable(light))return 'light';
    if(s.bossStage==='recover' && !s.riposteBonusDamage){
        const heavy=sword(chain?.nextHeavy ?? '') ?? openingSword('heavy');
        if(reaches(heavy)&&affordable(heavy))return 'heavy';
    }
    if(!reaches(light))return 'stick';
}
