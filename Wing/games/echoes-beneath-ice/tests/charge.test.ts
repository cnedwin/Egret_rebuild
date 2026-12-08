import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog,chargeBeatFrames,windupFor} from '../src/data.ts';
import {fresh} from '../src/state.ts';
import {step} from '../src/rules.ts';
import {combatSound} from '../src/audio.ts';

test('六岸两相蓄力都只响三拍，第三拍踏入弹反窗并亮起第三道刻痕',()=>{
    for(const move of catalog.bossMoves.filter(m=>m.family==='charge')){
        for(const phase of [1,2]){
            const s=fresh(17,move.bossId);
            Object.assign(s,{bossStage:'windup',bossMoveId:move.id,bossActionFrame:1,bossPhase:phase});
            const sounds:number[]=[];
            assert.equal(combatSound({kind:'telegraph',move:move.id}),undefined);
            while(s.bossStage==='windup'){
                const events=step(s);
                if(events.some(e=>combatSound(e)==='charge'))sounds.push(s.bossActionFrame);
            }
            assert.equal(sounds.length,3);
            assert.equal(new Set(sounds).size,3);
            assert.deepEqual(sounds,chargeBeatFrames(move.id,phase));
            assert.equal(windupFor(move.id,phase)-sounds[2]+1,catalog.duelRules[0].parryWindow);
        }
    }
});
