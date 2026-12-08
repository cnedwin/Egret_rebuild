import test from 'node:test';
import assert from 'node:assert/strict';
import { ring, incoming } from './fixture.ts';
import { step } from '../src/rules.ts';
import { state, fresh, restore, snapshot } from '../src/state.ts';
import { beginPractice,formChoices } from '../src/campaign.ts';
import { rewardFor } from '../src/data.ts';
import { begin,duelPauseItems,learnAndSave, fightNext, enter, persist,rewardCheckpoint, rewardPauseItems, resume } from '../src/journey.ts';
import type { Game, Wing } from '../src/presentation.ts';

test('渡口新行程轮过十二种种子，续行不跳号，第十三趟回到第一种',()=>{
    let disk:typeof state|null=null;
    const w={autoplay:false,progress:{load:()=>disk,save:(_slot:string,s:typeof state)=>{disk=snapshot(s);return true;}},
        commercial:{track(){}},scenes:{goto:async()=>{}}} as unknown as Wing;
    for(let i=0;i<13;i++){
        enter();begin({} as Game,w);
        assert.equal(state.seed,1+i%12);
        enter();resume({} as Game,w);
        assert.deepEqual([state.rng,state.chapterRng,state.learnedForms],[1+i%12,1+i%12,[]]);
    }
    enter();
});

test('正篇歇剑可保存，试剑歇剑可留场或离场，保留六式并从关首再试',async()=>{
    const visits:string[]=[],sounds:string[]=[];
    let disk=fresh(),saves=0,leaveNow=false,questions=0;
    const w={text:(id:string)=>id,pause:{close(){}},progress:{
        save:(_slot:string,data:typeof state)=>{disk=structuredClone(data);saves++;return true;},load:()=>structuredClone(disk)},
        scenes:{current:'arena',goto:async(id:string)=>{visits.push(id);}}} as unknown as Wing;
    const g={sfx:{play:(id:string)=>sounds.push(id)},confirm:async(note:string,buttons:{yes:string;no:string})=>{
        assert.equal(note,'leavePracticeNote');assert.deepEqual([buttons.yes,buttons.no],['leavePractice','keepPracticing']);
        questions++;return leaveNow;
    }} as unknown as Game;
    enter();Object.assign(state,fresh());step(state);
    const normal=duelPauseItems(g,w)[0];
    assert.equal(normal.text,'saveReturn');await normal.tap();
    assert.deepEqual([saves,visits.pop(),disk.frame],[1,'title',1]);
    Object.assign(state,fresh(17,'bell'),{bossPhase:2,bossHp:0,outcome:'won',campaignStage:'ending',resumePoint:'ending',
        defeatedBossIds:['pole','heron','winch','cup','eave','bell'],
        learnedForms:['pith','echo','splice','shard','tile','ring']});
    disk=snapshot(state);
    const ending=snapshot(state);
    enter();assert.ok(beginPractice(state));step(state,{light:true});
    const playing=snapshot(state);
    const items=duelPauseItems(g,w);
    assert.deepEqual(items.map(x=>x.text),['leavePractice','chart']);
    await items[0].tap();
    assert.deepEqual(state,playing);assert.deepEqual(visits,[]);
    leaveNow=true;await items[0].tap();
    assert.deepEqual(visits,['title']);assert.equal(questions,2);
    assert.deepEqual(sounds,['save']);assert.equal(saves,1);assert.deepEqual(disk,ending);
    enter();resume(g,w);assert.deepEqual(visits,['title','end']);
    assert.ok(beginPractice(state));assert.equal(state.frame,0);assert.deepEqual(state.learnedForms,ending.learnedForms);
    enter();
});

test('末式试剑落败或重开时保留完整听钟存档，回渡口可续回六声归岸',()=>{
    Object.assign(state,fresh(17,'bell'),{bossPhase:2,bossHp:0,outcome:'won',campaignStage:'ending',resumePoint:'ending',
        defeatedBossIds:['pole','heron','winch','cup','eave','bell'],
        learnedForms:['pith','echo','splice','shard','tile','ring']});
    const ending=snapshot(state),screens:string[]=[];
    const w={progress:{save(){assert.fail('试剑不写入正篇存档');},load:()=>structuredClone(ending)},
        scenes:{goto:async(id:string)=>{screens.push(id);}}} as unknown as Wing;
    enter();assert.ok(beginPractice(state));assert.ok(persist(w));
    state.playerHp=0;assert.ok(step(state).some(e=>e.kind==='lose'));assert.ok(persist(w));
    assert.ok(beginPractice(state));assert.ok(persist(w));
    resume({} as Game,w);
    assert.deepEqual(screens,['end']);assert.deepEqual(state,ending);enter();
});

test('致胜一剑写盘失败可原地重存，成功才报胜一次，关闭选谱再继续仍有原来的三式',()=>{
    Object.assign(state,ring(),{bossPhase:2,bossHp:1});
    let disk=snapshot(state),refuse=true,cues=0,writes=0;
    const visits:string[]=[];
    const w={progress:{save:(_slot:string,next:typeof state)=>{
        writes++;
        if(refuse)return false;
        disk=structuredClone(next);return true;
    },load:()=>structuredClone(disk)},scenes:{goto:async(name:string)=>{visits.push(name);}}} as unknown as Wing;
    enter();
    const checkpoint=rewardCheckpoint(w,()=>{cues++;});
    step(state,{light:true});
    for(let f=0;f<32&&state.campaignStage==='duel';f++)step(state);
    const choices=formChoices(state).map(f=>f.id);
    assert.deepEqual(choices,['pith','reed','nail']);
    const earned=snapshot(state);
    for(let retry=0;retry<2;retry++){
        assert.equal(checkpoint.record(),false);
        assert.equal(checkpoint.saved,false);
        assert.equal(cues,0);
        assert.deepEqual(step(state,{light:true}),[]);
        assert.deepEqual(state,earned);
        assert.equal(state.bossHp,0);
        assert.equal(disk.campaignStage,'duel');
    }
    refuse=false;
    assert.ok(checkpoint.record());assert.ok(checkpoint.record());
    assert.equal(writes,3);assert.equal(cues,1);assert.ok(checkpoint.saved);
    Object.assign(state,fresh());
    resume({} as Game,w);
    assert.deepEqual(visits,['reward']);
    assert.equal(state.resumePoint,'reward/pole');
    assert.deepEqual(state.defeatedBossIds,['pole']);
    assert.deepEqual(state.learnedForms,[]);
    assert.deepEqual(formChoices(state).map(f=>f.id),choices);
    enter();
});

test('致胜一剑写盘失败时，暂停菜单只有一条先写岸印再回渡口的路，写不进就照实说明并留在原处',()=>{
    Object.assign(state,ring(),{bossPhase:2,bossHp:1});
    let disk=snapshot(state),refuse=true,cues=0;
    const visits:string[]=[],toasts:string[]=[],sounds:string[]=[];
    const w={text:(key:string)=>key,ui:{toast:(key:string)=>toasts.push(key)},pause:{close(){}},progress:{
        save:(_slot:string,next:typeof state)=>{if(refuse)return false;disk=structuredClone(next);return true;},
        load:()=>structuredClone(disk)},scenes:{goto:async(id:string)=>{visits.push(id);}}} as unknown as Wing;
    const g={sfx:{play:(id:string)=>sounds.push(id)}} as unknown as Game;
    enter();
    const reward=rewardCheckpoint(w,()=>{cues++;});
    step(state,{light:true});
    for(let f=0;f<32&&state.campaignStage==='duel';f++)step(state);
    assert.equal(reward.record(),false);
    // Marked leave, the item takes the place of Wing's own Title screen, which leaves without saving.
    const items=rewardPauseItems(g,w,reward);
    assert.deepEqual(items.map(item=>[item.text,item.leave]),[['saveReturn',true]]);
    items[0].tap();
    assert.deepEqual([visits,toasts,sounds,cues,state.victoryRecorded,disk.campaignStage],[[],['saveFailed'],[],0,false,'duel']);
    refuse=false;items[0].tap();
    assert.deepEqual([visits,sounds,cues,disk.campaignStage,disk.victoryRecorded],[['title'],['save'],1,'reward',true]);
    enter();
});

test('领谱和转岸保存失败留在原处，重读后可重试，成功的剑式只领一次',()=>{
    for(const last of [false,true]){
        Object.assign(state,fresh(17,last?'bell':'pole'));
        if(last){
            state.defeatedBossIds=['pole','heron','winch','cup','eave'];
            state.learnedForms=state.defeatedBossIds.map(id=>rewardFor(id).forms[0]);
        }
        state.bossPhase=2;state.bossHp=0;step(state);
        let disk=snapshot(state),fail=true,toasts=0,visits=0;
        const w={progress:{save:(_slot:string,data:typeof state)=>{
            if(fail)return false;
            disk=structuredClone(data);return true;
        }},ui:{toast:()=>toasts++},text:(key:string)=>key,commercial:{track(){}},
            scenes:{goto:async()=>{visits++;}}} as unknown as Wing;
        const id=formChoices(state)[2].id;
        assert.equal(learnAndSave(w,id),false);
        assert.deepEqual(state,disk);
        assert.ok(restore(disk,state));
        fail=false;assert.ok(learnAndSave(w,id));
        assert.equal(learnAndSave(w,id),false);
        assert.ok(restore(disk,state));
        assert.equal(state.learnedForms.filter(f=>f===id).length,1);
        if(last){assert.equal(state.resumePoint,'ending');continue;}
        fail=true;fightNext(w);
        assert.equal(visits,0);assert.equal(toasts,2);
        assert.deepEqual(state,disk);assert.equal(state.resumePoint,'map/heron');
        assert.ok(restore(disk,state));fail=false;fightNext(w);
        assert.equal(visits,1);assert.ok(restore(disk,state));
        assert.equal(state.resumePoint,'gate/heron');assert.deepEqual(state.learnedForms,[id]);
        enter();
    }
});
test('篙衣200生命，两段俱尽才盖岸印，结算后不能二次报胜', () => {
    const s = ring();
    assert.equal(s.bossHp, 200);
    s.bossPhase = 2;
    s.bossHp = 9;
    step(s, { light: true });
    const kinds: string[] = [];
    for (let i = 0; i < 35; i++)
        kinds.push(...step(s).map(e => e.kind));
    assert.equal(kinds.filter(k => k === 'reward').length, 1);
    assert.equal(s.defeatedBossIds.length, 1);
    assert.equal(s.outcome, 'playing');
    assert.equal(s.campaignStage,'reward');
});
test('同帧双方均倒下判负，不盖印', () => {
    const s = ring();
    s.bossPhase = 2;
    s.playerHp = 1;
    s.bossHp = 1;
    step(s, { light: true });
    for (let i = 1; i < 7; i++)
        step(s);
    incoming(s);
    step(s);
    assert.equal(s.bossHp, 0);
    assert.equal(s.playerHp, 0);
    assert.equal(s.outcome, 'lost');
    assert.equal(s.defeatSource,'pole-sweep');
    assert.equal(s.defeatedBossIds.length, 0);
});
