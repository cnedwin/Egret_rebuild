import test from 'node:test';
import assert from 'node:assert/strict';
import {returnEchoes} from '../src/audio.ts';
import {catalog} from '../src/data.ts';

test('钟殿按六次还声的原声和顺序各奏一次，铜钟余音落下才说归岸台词',()=>{
    const score=catalog.rewards.map(r=>r.echoSound);
    const heard:string[]=[], answering:string[]=[];
    const shores=catalog.rewards.map(r=>r.bossId);
    const advance=returnEchoes(shores,(sound,shore)=>{heard.push(sound);answering.push(shore);},()=>heard.push('home'));
    advance(0);
    assert.deepEqual(heard,[score[0]]);
    for(let frame=0;frame<110;frame++)advance(1/60);
    assert.deepEqual(heard,score.slice(0,3));
    assert.equal(answering.at(-1),shores[2]);
    for(let frame=110;frame<270;frame++)advance(1/60);
    assert.deepEqual(heard,score);
    assert.deepEqual(answering,shores);
    for(let frame=270;frame<600;frame++)advance(1/60);
    assert.deepEqual(heard,[...score,'home']);
});

test('经过三秒后铜钟仍在响时，归岸台词会等到实际播放完毕',async()=>{
    let endSound!:()=>void,answered=0;
    const ring=()=>new Promise<void>(resolve=>{endSound=resolve;});
    const advance=returnEchoes(['bell'],ring,()=>{answered++;});
    advance(0);
    for(let i=0;i<200;i++)advance(1/60);
    assert.equal(answered,0);
    endSound();
    await Promise.resolve();
    advance(1/60);
    assert.equal(answered,1);
});
