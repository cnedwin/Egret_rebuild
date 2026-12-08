import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from '../src/state.ts';
import { autoForm, chooseInput, previewRate } from '../src/autoplay.ts';
import type { CombatInput } from '../src/duelInput.ts';
import type { GameState } from '../src/state.ts';
import { chooseForm, enterNextDuel, formChoices } from '../src/campaign.ts';
import { step } from '../src/rules.ts';
import { arenaFor, bossFor, catalog, sword } from '../src/data.ts';
import { tuneDefault } from '../src/tuning.ts';
const hero = catalog.playerStats[0];
const rules = catalog.duelRules[0];

function zh(id:string) {
    return catalog.strings.find(row => row.id === id)!.zh;
}
function readingSeconds(copy:string) {
    // 普通话初次细读的建模假设：每秒四个非标点字符，单独记录比较、选择和确认。
    return Array.from(copy.replace(/[\p{P}\p{S}\s]/gu,'')).length/4;
}
function median(values:number[]) {
    const sorted=[...values].sort((a,b)=>a-b);
    return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
}
function rounded(value:number) { return Number(value.toFixed(2)); }
test('白茭埠十二种子，熟读桨势可过，站定无防必败，体力始终在界内', t => {
    const times: number[] = [];
    let wins = 0, idleLosses = 0, blocks = 0, dodges = 0;
    for (let seed = 1; seed <= 12; seed++) {
        const s = fresh(seed), idle = fresh(seed);
        for (let i = 0; i < 7200 && s.outcome === 'playing' && s.campaignStage==='duel'; i++) {
            for (const e of step(s, chooseInput(s))) {
                if (e.kind === 'block')
                    blocks++;
                if (e.kind === 'dodge')
                    dodges++;
            }
            assert.ok(s.stamina >= 0 && s.stamina <= hero.stamina && s.playerHp >= 0 && s.playerHp <= hero.hp);
        }
        if (s.campaignStage === 'reward') {
            wins++;
            times.push(s.frame / rules.fps);
        }
        for (let i = 0; i < 7200 && idle.outcome === 'playing'; i++)
            step(idle);
        if (idle.outcome === 'lost')
            idleLosses++;
    }
    times.sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    const medianSeconds = times.length % 2 ? times[middle] : (times[middle - 1] + times[middle]) / 2;
    t.diagnostic('slice ' + JSON.stringify({ runs: 12, wins, idleLosses, medianSeconds, minSeconds: times[0], maxSeconds: times.at(-1), blocks, dodges }));
    assert.equal(wins, 12);
    assert.equal(idleLosses, 12);
    assert.ok(medianSeconds >= 8 && medianSeconds <= 35);
    assert.ok(blocks > 0 && dodges > 0);
    assert.ok(times[0] >= 6 && times[times.length - 1] <= 60);
});

test('首关全程经过弹反、回剑、破势和起身，沉湖后躲过双点渡并夺回第一声', () => {
    const s=fresh(17);
    const sequence:string[]=[];
    let brokeAt=-1, roseAt=-1;
    let submerged=0, emerged=0, jabBeats=0, crest=false, countered=false;
    let warningSeconds=0, crestSeconds=0;
    let cutSeconds=0, artSeconds=0, fullSeconds=0, executionHits=0;
    const highlights:string[]=[];
    for(let tick=0; tick<3600 && s.outcome==='playing' && s.campaignStage==='duel'; tick++){
        const seconds=1/(catalog.duelRules[0].fps*previewRate(s));
        if(s.bossStage==='execution')cutSeconds+=seconds;
        if(s.comboNode==='ultimate')artSeconds+=seconds;
        if(s.qi===catalog.playerStats[0].qi)fullSeconds+=seconds;
        if(s.activeFloodZone==='wharf-left'){
            if(s.floodStage==='warning')warningSeconds+=seconds;
            if(s.floodStage==='active')crestSeconds+=seconds;
        }
        for(const event of step(s,chooseInput(s))){
            if(event.kind==='parry' && !highlights.length)highlights.push('parry');
            if(event.kind==='phaseRise'||event.kind==='execution')highlights.push(event.kind);
            if(event.kind==='hit'&&event.move==='ultimate'&&event.amount===sword('ultimate')!.damage)highlights.push('ultimateHit');
            if(event.kind==='executeHit'){
                executionHits++;
                assert.ok(event.amount!>0);
                assert.equal(event.amount,s.executionDamage);
                assert.equal(s.bossHp,0);
            }
            if(event.kind==='phaseBreak')submerged++;
            if(event.kind==='phaseRise')emerged++;
            if(event.kind==='floodSurge')crest=true;
            if(event.kind==='bossStrike' && event.move==='pole-double'){
                assert.equal(event.tap?.beat,s.signatureBeat);
                assert.ok(Math.abs(Math.hypot(event.tap!.x-s.bossX,event.tap!.z-s.bossZ)-3)<1e-6);
                jabBeats|=1<<s.signatureBeat;
            }
            if(event.kind==='hurt')assert.notEqual(event.move,'pole-double');
            if(event.kind==='hit' && jabBeats===3 && s.bossStage==='recover' && s.bossMoveId==='pole-double')countered=true;
            if(event.kind==='parry' || event.kind==='riposte' || event.kind==='break' || event.kind==='rise')
                sequence.push(event.kind);
            if(event.kind==='break' && brokeAt<0)brokeAt=s.frame;
            if(event.kind==='rise' && roseAt<0)roseAt=s.frame;
        }
    }
    assert.ok(sequence.indexOf('parry')>=0 && sequence.indexOf('parry')<sequence.indexOf('riposte'));
    assert.ok(sequence.indexOf('break')>sequence.indexOf('riposte'));
    assert.equal(roseAt-brokeAt,150);
    assert.ok(s.playerHp>0 && s.playerHp<s.maxHp);
    assert.deepEqual([submerged,emerged,jabBeats,crest,s.defeatedBossIds.length],[1,1,3,true,1]);
    assert.equal(s.campaignStage,'reward');
    assert.ok(countered,'第二桨收势时打中篙衣');
    assert.deepEqual(highlights,['parry','phaseRise','ultimateHit','execution']);
    assert.equal(executionHits,1);
    assert.ok(fullSeconds>=.14 && artSeconds>=.17 && cutSeconds>=1.44,'满气提示、渡音全招与侧镜落雪各自可见');
    assert.ok(warningSeconds>=.18 && crestSeconds>=.10,'首轮警纹展开和浪峰经过各自占一段可辨的时间');
});

type CampaignPolicy = 'strong' | 'casual';

/** 新手每五帧重新判断一次，保持步向与格挡，等前剑收完再按下一击。 */
function campaignInput(policy: CampaignPolicy) {
    let held: CombatInput = {};
    return (s: GameState): CombatInput => {
        if (policy === 'strong') return chooseInput(s);
        if (s.frame % 5 === 0) {
            const intent = chooseInput(s);
            held = { x: intent.x, z: intent.z, guard: intent.guard };
            if (s.comboNode !== 'idle') {
                intent.light = false;
                intent.heavy = false;
            }
            return intent;
        }
        return held;
    };
}

function measureCampaign(t: TestContext, policy: CampaignPolicy) {
    const wins:number[]=[], winningJourneys:number[]=[];
    const failures:Record<string,number>={};
    const frequencies=catalog.bosses.map(boss=>catalog.swordForms.filter(f=>f.bossId===boss.id).map(()=>0));
    const runs=[];
    let reservedStamina=false;
    for(let seed=1;seed<=12;seed++){
        const s=fresh(seed);
        const decide=campaignInput(policy);
        const chosen:string[]=[];
        let filled=0,ultimate=0,execution=0,presentationTicks=0,parries=0,outros=0;
        let reading=0,travel=0;
        for(let ticks=0;ticks<72000 && s.outcome==='playing';ticks++){
            if(s.campaignStage==='reward'){
                const count=s.learnedForms.length;
                assert.equal(s.defeatedBossIds.length,count+1);
                const options=formChoices(s);
                const selected=autoForm(s);
                frequencies[s.bossIndex][catalog.rewards.find(row=>row.bossId===s.bossId)!.forms.indexOf(selected)]++;
                const cardText=options.map(f=>f.nameZh+f.descZh).join('');
                reading+=readingSeconds(zh('learnOne').replace('{name}',bossFor(s.bossId).nameZh)
                    +cardText+zh('learn'))+3; // 比较三张已读卡片，点选和确认。
                assert.ok(chooseForm(s,selected));
                chosen.push(selected);
                assert.deepEqual(s.learnedForms,chosen);
                assert.equal(s.learnedForms.length,count+1);
            }else if(s.campaignStage==='travel'){
                const place=arenaFor(catalog.bosses[s.defeatedBossIds.length].id).nameZh;
                travel+=readingSeconds(zh('chart')+zh('sailTo').replace('{place}',place)+place+zh('nextShore'))+1.5;
                assert.ok(enterNextDuel(s));
                assert.deepEqual(s.learnedForms,chosen);
                assert.ok(s.qi<=rules.carryQi && s.stamina===hero.stamina && s.playerHp===hero.hp);
            }else{
                const before=s.qi, input=decide(s);
                if(policy==='strong' && seed===1 && !reservedStamina && s.bossStage==='recover' && s.comboNode==='idle'
                    && s.riposteBonusDamage===0 && (input.light||input.heavy)) {
                    // 对同一个可出剑时机做反事实对照，原样本的体力、随机数和结局原封不动。
                    const tired=chooseInput({...s,stamina:17});
                    assert.ok(!tired.light && !tired.heavy);
                    reservedStamina=true;
                }
                if(s.bossStage==='execution'||s.bossStage==='submerged')presentationTicks++;
                const events=step(s,input);
                if(events.some(e=>e.kind==='parry'))parries++;
                if(events.some(e=>e.kind==='reward'||e.kind==='lose'))outros++;
                if(before<hero.qi && s.qi===hero.qi)filled++;
                if(events.some(e=>e.kind==='ultimate'))ultimate++;
                if(events.some(e=>e.kind==='executeHit'))execution++;
            }
            assert.ok(s.qi>=0 && s.qi<=hero.qi && s.stamina>=0 && s.stamina<=hero.stamina);
            assert.ok(s.playerHp>=0 && s.playerHp<=hero.hp && s.bossHp>=0 && s.bossHp<=s.maxBossHp);
        }
        assert.notEqual(s.outcome,'playing','every run must finish');
        const fps=catalog.duelRules[0].fps;
        const seconds=(s.totalFrames+s.frame)/fps;
        // 处决与沉湖不推进规则帧。触刃与收势按场景普通速率折算；短命中停顿不另加。
        const presentation=presentationTicks/fps+parries*tuneDefault('parryHoldSeconds')*(1-tuneDefault('parryTimeScale'))+outros*.80;
        const journey=seconds+presentation+reading+travel;
        runs.push({seed,outcome:s.outcome,lossAt:s.outcome==='lost'?s.bossId:null,combatS:rounded(seconds),
            presentationS:rounded(presentation),readingS:rounded(reading),travelS:rounded(travel),
            estimatedJourneyS:rounded(journey),learned:s.learnedForms.length,forms:[...s.learnedForms],filled,ultimate,execution});
        if(s.outcome==='won'){
            assert.equal(s.learnedForms.length,catalog.bosses.length);
            assert.ok(ultimate>0 && filled>0 && execution>0);
            wins.push(seconds/60);
            winningJourneys.push(journey/60);
        }else{
            assert.equal(s.learnedForms.length,s.defeatedBossIds.length);
            failures[s.bossId]=(failures[s.bossId]||0)+1;
        }
    }
    const minutes=median(wins),journeyMinutes=median(winningJourneys);
    t.diagnostic('balance '+JSON.stringify({policy,runs:12,firstAttemptClears:wins.length,wins:wins.length,losses:12-wins.length,
        combatMedianMinutes:rounded(minutes),estimatedJourneyMedianMinutes:rounded(journeyMinutes),
        timingBasis:'60 Hz pure rules; normal-speed presentation; modeled Chinese reader (4 chars/s), 3s/card decision, 1.5s/map action; excludes pauses, loading and impact freezes',
        failures,formSelections:frequencies,journeys:runs}));
    assert.ok(minutes>=2.5 && minutes<=6.5);
    assert.ok(journeyMinutes>=5 && journeyMinutes<=9);
    assert.deepEqual(frequencies[0],[4,4,4]);
    if (policy==='strong') {
        for(const counts of frequencies) {
            assert.ok(counts.every(count=>count>0),'each available form must be sampled');
            assert.ok(Math.max(...counts)-Math.min(...counts)<=2,'each surviving cohort covers its three folds');
        }
        assert.ok(reservedStamina);
    }
    return wins.length;
}

test('同一组十二个种子从白茭埠首试六岸，携已学剑式续战，熟练旅人与新手各自结算', t=>{
    const strong=measureCampaign(t,'strong');
    const casual=measureCampaign(t,'casual');
    assert.ok(strong>=10 && strong<=12,`熟练旅人首试通关 ${strong}/12`);
    assert.ok(casual>=6 && casual<=9,`新手首试通关 ${casual}/12`);
    assert.ok(strong>casual);
});
test('熟练策略逐关走完两段生命，六位守关者均可击败',()=>{
    for(const {id} of catalog.bosses){
        const s=fresh(17,id);
        for(let ticks=0;ticks<10000 && s.outcome==='playing' && s.campaignStage==='duel';ticks++)
            step(s,chooseInput(s,true));
        assert.equal(s.campaignStage,'reward',id);
        assert.equal(s.bossPhase,2);
    }
});
