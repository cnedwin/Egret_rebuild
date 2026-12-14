import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, restore, snapshot, state } from '../src/state.ts';
import { duelReplay, step } from '../src/rules.ts';
import { chooseInput } from '../src/autoplay.ts';
import { chooseForm, enterNextDuel, formChoices } from '../src/campaign.ts';
import { duelPauseItems, enter, resume } from '../src/journey.ts';
import type { Game, Wing } from '../src/presentation.ts';

test('第二岸起招时从歇剑保存回渡口，经前台续行后，同样的六十帧输入逐步得到同一结果', async () => {
    enter();
    Object.assign(state,fresh(17));
    for(let i=0;i<12000 && state.campaignStage==='duel';i++)step(state,chooseInput(state,true));
    assert.ok(chooseForm(state,formChoices(state)[0].id) && enterNextDuel(state));
    for(let i=0;i<12000 && state.bossStage!=='windup';i++)step(state,chooseInput(state,true));
    assert.equal(state.bossId,'heron');
    assert.equal(state.bossStage,'windup');
    const uninterrupted=snapshot(state),visited:string[]=[];
    let disk:typeof state|undefined;
    const wing={
        text:(key:string)=>key,pause:{close(){}},
        progress:{save:(_slot:string,data:typeof state)=>{disk=structuredClone(data);return true;},load:()=>structuredClone(disk)},
        scenes:{goto:async(id:string)=>{visited.push(id);}}
    } as unknown as Wing;
    const game={sfx:{play(){}}} as unknown as Game;
    const saveAndLeave=duelPauseItems(game,wing).find(item=>item.text==='saveReturn')!;
    await saveAndLeave.tap();
    assert.deepEqual(visited,['title']);
    assert.deepEqual(disk,uninterrupted);
    enter();
    Object.assign(state,fresh(111));
    resume(game,wing);
    assert.deepEqual(visited,['title','arena']);
    assert.deepEqual(state,uninterrupted);
    for(let i=0;i<60;i++){
        const intent=chooseInput(uninterrupted,true);
        assert.deepEqual(step(state,intent),step(uninterrupted,intent));
        assert.deepEqual(state,uninterrupted);
    }
    enter();
});
test('行程从关首到交锋，恢复锁招与单次接触标记，后续逐帧完全一致', () => {
    const s = fresh(5);
    assert.equal(s.resumePoint, 'gate/pole');
    for (let i = 0; i < 95; i++)
        step(s, chooseInput(s));
    assert.equal(s.resumePoint, 'duel/pole');
    const copy = fresh(99);
    assert.ok(restore(JSON.parse(JSON.stringify(snapshot(s))), copy));
    for (let i = 0; i < 400; i++)
        assert.deepEqual(step(s, chooseInput(s)), step(copy, chooseInput(copy)));
    assert.deepEqual(s, copy);
    const before = snapshot(copy);
    assert.equal(restore({ version: 999 }, copy), false);
    assert.deepEqual(copy, before);
});

test('残缺或矛盾的快照不能改动当前行程', () => {
    const s=fresh(8);
    const original=snapshot(s);
    for(const changes of [
        {chapterQi:undefined},{rng:1.5},{frame:-1},{stamina:Infinity},{bossHp:-5},
        {bossMoveId:'bell-recall'},{comboNode:'unwritten'},{queuedNode:'absent'},
        {bossStage:'active',bossMoveId:''},{resumePoint:'map/bell'},
        {campaignStage:'ending',outcome:'won',resumePoint:'ending'}
    ]){
        assert.equal(restore({...original,...changes},s),false,JSON.stringify(changes));
        assert.deepEqual(s,original);
    }
});

test('a duel clip repeats resolved guard and art inputs on an isolated checkpoint and rejects foreign actions',()=>{
    const live=fresh(8);
    const adapter=duelReplay(live);
    const wire=JSON.parse(JSON.stringify(adapter.capture()));
    const actions=Array.from({length:180},(_,i)=>({x:Math.sin(i*.06),z:0,light:i===88,guard:i>=40&&i<63,
        dodge:i===74,heavy:i===110,ultimate:i===150}));
    for(const action of actions)step(live,action);
    const expected=snapshot(live);
    live.tutorialDefense=true; // the application successfully persisted a first dodge
    assert.deepEqual(adapter.capture(),expected);
    const copy=adapter.restore(wire);
    for(const action of actions)adapter.advance(copy,action);
    assert.deepEqual(adapter.capture(copy),expected);
    assert.deepEqual(live,{...expected,tutorialDefense:true});
    assert.notEqual(copy.learnedForms,live.learnedForms);
    assert.equal(wire.frame,0);
    for(const bad of [null,[],{x:2},{x:NaN},{guard:'no'},{save:true}])
        assert.throws(()=>adapter.advance(copy,bad as never));
    assert.deepEqual(copy,expected);
    assert.throws(()=>adapter.restore({...wire,bossId:'heron'}));
    assert.deepEqual(live,{...expected,tutorialDefense:true});
});
