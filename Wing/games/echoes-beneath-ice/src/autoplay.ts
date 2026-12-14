import { catalog, enemyMove, offeredForms, sword, windupFor } from './data.ts';
import { tuneDefault } from './tuning.ts';
import { step } from './rules.ts';
import { direction } from './footwork.ts';
import { floodGeometry, floodPush, lakeFrame } from './phase.ts';
import { formValue } from './forms.ts';
import { insideKeeperStrike } from './keeper.ts';
import type { GameState } from './state.ts';
import type { CombatInput, CombatEvent } from './duelInput.ts';

/** 只记录镜头已看到的动作，战斗与存档无须读取。 */
export function previewSequence() {
    return {secondThrust:false,learnedHitAt:-1,shoreSignatureSeen:false,lastSignatureImpact:-1,signatureWait:0};
}
type PreviewSequence = ReturnType<typeof previewSequence>;

export function watchPreviewBeat(s:GameState, events:CombatEvent[], seen:PreviewSequence) {
    // 只计出水后的规则步。某些种子下对手会一直消耗体力，未必能使出独招。
    if(!seen.shoreSignatureSeen && s.bossIndex>=2 && s.bossPhase===2 && s.bossStage!=='submerged')
        seen.signatureWait++;
    if(!seen.shoreSignatureSeen && events.some(e=>e.kind==='bossStrike' && e.tap && e.tap.beat+1===enemyMove(e.move!)?.beats?.length)){
        seen.shoreSignatureSeen=true;
        seen.lastSignatureImpact=s.frame;
    }
    if (s.bossId !== 'heron' || seen.learnedHitAt >= 0) return;
    for (const ev of events) {
        if (ev.kind === 'bossStrike' && enemyMove(ev.move ?? '')?.motion === 'crossedThrust' && ev.tap?.beat === 1)
            seen.secondThrust = true;
        if (!seen.secondThrust || ev.kind !== 'hit') continue;
        const form = catalog.swordForms.find(row => row.id === s.learnedForms[0]);
        if (form && (form.node === ev.move || form.node === 'riposte' && s.swordBonusDamage > 0))
            seen.learnedHitAt = s.frame;
    }
}

/** 首岸的弹反、下潜和处决以显示时间演出。常规战斗只加快读取玩家输入的规则步。 */
export function previewRate(s: GameState, seen?: PreviewSequence, ordinary=tuneDefault('previewCombatRate')) {
    const first = s.bossIndex === 0;
    if (first && s.bossStage === 'execution') return 1;
    if (s.bossStage === 'submerged') {
        const frame = lakeFrame(s);
        if (first) return frame >= 48 && frame < 57 ? .75 : 1.8;
        return 10;
    }
    if (first && (s.openingSweep || s.bossPhase === 1 && s.bossHp === s.maxBossHp
        && s.bossMoveId === 'pole-sweep' && s.bossStage === 'windup')) return 3;
    if (first && s.floodIndex === 0 && s.floodStage !== 'clear') return 3;
    if (first && (s.comboNode === 'ultimate' || s.qi >= catalog.playerStats[0].qi)) return 4;
    const move = enemyMove(s.bossMoveId);
    if (move?.beats && !seen?.shoreSignatureSeen && s.bossStage === 'windup') {
        const windup = windupFor(move.id, s.bossPhase, s.signatureBeat);
        return Math.min(ordinary, windup / (catalog.duelRules[0].fps * .10));
    }
    return ordinary;
}

export function previewBoundary(s: GameState, events: CombatEvent[]) {
    if (s.bossIndex === 0)
        return events.some(e => e.kind === 'phaseBreak' || e.kind === 'phaseRise'
            || e.kind === 'execution' || e.kind === 'executeHit' || e.kind === 'executeEnd');
    return events.some(e => e.kind === 'phaseBreak');
}

export function previewOutro(s: GameState) {
    return s.bossIndex === 0 ? .15 : 0;
}

/** 用实际经过的秒数逐帧驱动完整对决。展示分镜时留下尚未消费的时间给下一次刷新。 */
export function previewBattleClock(s: GameState, timing: {
    combatRate:number; parryHold:number; repeatHold:number; parrySpeed:number;
}) {
    const seen=previewSequence(), fps=catalog.duelRules[0].fps;
    let budget=0, slowUntil=0, shownParry=false;
    return (seconds:number, first?:CombatInput) => {
        const events:CombatEvent[]=[];
        const held=Math.min(slowUntil,seconds);
        budget+=held*timing.parrySpeed;
        slowUntil-=held;
        // 停顿期间每秒仍按真实规则帧推进，恢复时才重新使用试玩倍率。
        while(budget>=1/fps && held>0 && s.campaignStage==='duel' && s.outcome==='playing'){
            const beat=step(s,first??previewInput(s,seen));first=undefined;
            events.push(...beat);watchPreviewBeat(s,beat,seen);budget-=1/fps;
        }
        if(slowUntil>0)return events;
        budget+=seconds-held;
        for(let i=0;i<4096 && s.campaignStage==='duel' && s.outcome==='playing';i++){
            const cost=1/(fps*previewRate(s,seen,timing.combatRate));
            if(budget<cost)break;
            budget-=cost;
            const beat=step(s,first??previewInput(s,seen));first=undefined;
            events.push(...beat);watchPreviewBeat(s,beat,seen);
            if(s.bossIndex===0 && beat.some(e=>e.kind==='parry')){
                slowUntil=shownParry?timing.repeatHold:timing.parryHold;
                shownParry=true;
                budget=0;
                break;
            }
            if(previewBoundary(s,beat))break;
        }
        return events;
    };
}
/** 策略只发玩家可发的意图；停步、耗体、无敌、出剑与失误照常走 rules.step。 */
export function autoForm(s: GameState): string {
    const choices=offeredForms(s.bossId, s.seed);
    // 同一存档可复现选谱。三个相邻旅人各试一折，每组旅人在后续岸口轮换搭配。
    const group = Math.floor((s.seed - 1) / choices.length);
    const position = (s.seed + 1 + s.bossIndex * (group + 1)) % choices.length;
    return choices[(position + choices.length) % choices.length];
}

function readingRoll(seed:number, start:number, index:number) {
    let value = Math.imul(seed + 1, 0x45d9f3b) ^ Math.imul(start, 0x27d4eb2d) ^ index;
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}
/** 后四岸的展演按熟练读招，仍由逐帧接触、体力与生命裁决胜负。 */
export function previewInput(s: GameState,seen?:PreviewSequence): CombatInput {
    const crossRecovery = enemyMove(s.bossMoveId)?.motion === 'crossedThrust' && s.bossStage === 'recover';
    const intent = chooseInput(s, s.bossIndex >= 2 || crossRecovery);
    // 等待上限只影响演示意图。未见末拍时仍保留未展示标记，正常出招和过关。
    if(seen && !seen.shoreSignatureSeen && seen.signatureWait<1200 && s.bossPhase===2 && s.bossStage!=='submerged' &&
        s.bossIndex>=2){
        // 留在可起独招的中距，观察到最后一拍再近身。只走步，不影响守关者的抽招。
        const d=direction(s);
        if(enemyMove(s.bossMoveId)?.motion === 'opposedSweeps' && (s.bossStage==='windup'||s.bossStage==='active'))
            return {x:-s.bossAimX,z:-s.bossAimZ};
        if(enemyMove(s.bossMoveId)?.motion === 'mixedStrikes' && (s.bossStage==='windup'||s.bossStage==='active')){
            if(s.signatureBeat===0)return {x:-d.x,z:-d.z};
            return {x:s.bossAimZ,z:-s.bossAimX};
        }
        if(enemyMove(s.bossMoveId)?.motion === 'fixedLandings'){
            const move=enemyMove(s.bossMoveId)!;
            if(s.signatureBeat===0 && s.bossActionFrame<windupFor(move.id,2)-catalog.duelRules[0].aimLock)return {};
            const left=move.beats![1].lateral,offset=move.beats![s.signatureBeat].lateral;
            const dx=s.bossTargetX+s.bossAimZ*(left/2-offset)-s.heroX;
            const dz=s.bossTargetZ-s.bossAimX*(left/2-offset)-s.heroZ;
            const span=Math.max(.15,Math.hypot(dx,dz));
            return {x:dx/span,z:dz/span};
        }
        if(s.floodStage!=='clear' && floodPush(s,s.heroX,s.heroZ))return intent;
        const stride=Math.max(-1,Math.min(1,(d.distance-4.1)*2));
        return {x:d.x*stride,z:d.z*stride,guard:intent.guard,dodge:intent.dodge};
    }
    if (s.bossId !== 'heron' || s.bossPhase !== 2 || s.bossStage === 'submerged') return intent;
    // 从西侧绕近量尺喙，警纹亮起时沿最近的法向脱身。只走玩家也能走的步法。
    if (s.floodIndex === -1) {
        const line = floodGeometry(s);
        const dx = line.x + line.width * .2 - s.heroX;
        return {x:Math.max(-1,Math.min(1,dx*3)),z:direction(s).z*.5};
    }
    if (s.activeFloodZone === 'gauge-west') {
        const line = floodGeometry(s);
        if (s.heroX < line.x + line.width / 2 + .32) return {x:1,z:0};
    }
    // 收喙后的第一刀已中，即使对方正在起身也接上本折的后手。
    if (enemyMove(s.previousMove)?.motion === 'crossedThrust' && s.comboNode === 'L1' && s.swordHit) {
        const first = sword('L1')!;
        if (s.heroActionFrame >= first.windup + first.active + first.recovery - 5) {
            if (formValue(s,'posture','LH')) return {...intent,heavy:true};
            return {...intent,light:true};
        }
    }
    return intent;
}
export function chooseInput(s: GameState, skilled=false): CombatInput {
    if (s.outcome !== 'playing' || s.campaignStage!=='duel' || s.bossStage==='submerged' || s.bossStage==='execution')
        return {};
    const a = direction(s), m = enemyMove(s.bossMoveId);
    const i: CombatInput = {};
    if (a.distance > 1.6) {
        i.x = a.x;
        i.z = a.z;
    }
    if (s.openingSweep || s.bossStage === 'windup') {
        const side = Math.sin((s.frame + s.seed) * .043) * .24;
        i.x = (i.x || 0) - a.z * side;
        i.z = (i.z || 0) + a.x * side;
    }
    if(s.floodStage!=='clear'){
        const escape=floodPush(s,s.heroX,s.heroZ);
        if(escape){
            i.x=escape.x;i.z=escape.z;
            if(s.floodStage==='active' && s.defenseMode==='idle')i.dodge=true;
            return i;
        }
    }
    // 看见刀弧后稍收腕再点轻击；与玩家共用回剑窗口、耗体与命中距离。
    if(s.riposteBonusDamage>0){
        if(s.frame>=s.riposteUntil-catalog.duelRules[0].riposteWindow+12 && a.distance<=2.05)i.light=true;
        return i;
    }
    // 跪地时让过一招，靠近等它撑桨起身。持续观察架势，不跳过恢复倒计时。
    if(s.bossStage==='broken') {
        if(s.bossIndex===0 && s.bossHp>s.maxBossHp*.36)return i;
        if(a.distance<=catalog.duelRules[0].executionRange && s.comboNode==='idle')i.heavy=true;
        return i;
    }
    if(s.qi>=catalog.playerStats[0].qi && a.distance<=3.3 && s.bossStage==='recover'){
        i.ultimate=true;return i;
    }
    if (s.bossStage === 'windup' && m) {
        const remaining = windupFor(m.id,s.bossPhase,s.signatureBeat) - s.bossActionFrame;
        if(m.motion === 'fixedLandings' && s.signatureBeat>0){
            // 站稳两圈之间的冰缝；面对已锁死的落点无需继续绕着首领跑。
            if(!insideKeeperStrike(s))return {};
            const side=s.bossAimZ*(s.heroX-s.bossTargetX)-s.bossAimX*(s.heroZ-s.bossTargetZ);
            const sign=Math.sign(side)||1;
            return {x:sign*s.bossAimZ,z:-sign*s.bossAimX};
        }
        // 上一剑已中，新招前摇足够长时把续剑送进缓冲，给分汊留出体力。
        if(s.bossId==='cup' && s.learnedForms.includes('knot') && s.swordHit && a.distance<=2.1){
            const current=sword(s.comboNode);
            const next=current?.id==='L1'?sword('L2'):current?.id==='L2'?sword('LLH'):undefined;
            if(next && current){
                const left=current.windup+current.active+current.recovery-s.heroActionFrame;
                if(left<catalog.duelRules[0].comboBuffer && remaining>left+next.windup && s.stamina>=next.cost){
                    i[next.kind==='heavy'?'heavy':'light']=true;
                    return i;
                }
            }
        }
        if(s.bossIndex>0 && !skilled){
            // 首次见到陌生兵器时会看错停顿。一次起手只采样一次判断，用招式的可见起手时间复现。
            const reading=readingRoll(s.seed,s.frame-s.bossActionFrame,s.bossIndex);
            const sidestep=m.family==='signature'||m.family==='grab'||m.family==='leap';
            if(sidestep){ i.x=-a.z;i.z=a.x; }
            if(reading<.03)return i;
            if(sidestep){ i.dodge=remaining<=5 && remaining>=3;return i; }
            if(m.family!=='shot')i.guard=remaining<=(reading<.62?15:4);
            return i;
        }
        if(m.family==='signature'){
            // 横走避第一道水线，把闪步留给第二点，第二桨收回时再接近。
            i.x=-a.z;i.z=a.x;
            if(s.signatureBeat===1 && remaining<=6 && remaining>=4 && s.defenseMode!=='dodge')i.dodge=true;
            return i;
        }
        const cautious = s.qi>0 && s.seed%3===0 && m.family==='sweep';
        // 有时把压舷的第二道刻纹当成放桨，过早松格。下一次吃过亏便等到第三声。
        if(m.family==='charge' && s.playerHp===s.maxHp && s.seed%4===1){
            i.guard=remaining<=20 && remaining>8;
        }else if(m.family==='grab'||m.family==='thrust' && s.bossPosture>=20 && s.seed%3===1){
            if (s.stamina >= catalog.playerStats[0].dodgeCost && remaining <= 7) {
                i.dodge = s.defenseMode !== 'dodge';
                i.x = -a.z;
                i.z = a.x;
            }
        }else if(m.family!=='shot' && remaining <= (cautious?13:3)) i.guard=true;
        return i;
    }
    if(s.shotMoveId && Math.hypot(s.shotX-s.heroX,s.shotZ-s.heroZ)<1.05){
        i.guard=true;return i;
    }
    if (s.bossStage === 'active') {
        i.guard = s.defenseMode === 'guard';
        return i;
    }
    if (s.openingSweep || s.stamina < 18 || a.distance > 2.04)
        return i;
    if(s.bossIndex>0 && !skilled && s.bossStage!=='recover' && s.bossStage!=='parried') return i;
    if(s.bossIndex>0 && !skilled && s.bossStage==='recover' && s.bossActionFrame<9) return i;
    const current = sword(s.comboNode);
    const useLift = formValue(s,'posture','LH') > 0 && s.bossPosture > s.maxBossPosture * .5;
    const useThirdLight = formValue(s,'cost','L3') < 0 || formValue(s,'damage','L3') > 0;
    if (current) {
        const end = current.windup + current.active + current.recovery;
        if (s.heroActionFrame >= end - 5 && s.bossStage !== 'approach') {
            if (current.id === 'L1')
                i[useLift ? 'heavy' : 'light'] = true;
            if (current.id === 'L2')
                i[useThirdLight ? 'light' : 'heavy'] = true;
        }
    }
    else if (s.lastNode === 'L2' && s.chainUntil >= s.frame)
        i[useThirdLight ? 'light' : 'heavy'] = true;
    else if (s.lastNode === 'L1' && s.chainUntil >= s.frame)
        i[useLift ? 'heavy' : 'light'] = true;
    else if (s.bossStage === 'recover' && s.bossActionFrame < 8 && s.frame % 3 === 0 && s.stamina >= 36)
        i.heavy = true;
    else
        i.light = true;
    return i;
}
