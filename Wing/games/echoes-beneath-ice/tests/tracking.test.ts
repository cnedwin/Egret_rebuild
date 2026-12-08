import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog } from '../src/data.ts';
import { step } from '../src/rules.ts';
import { formChoices } from '../src/campaign.ts';
import { restore,snapshot,state } from '../src/state.ts';
import { begin,enter,fightNext,learnAndSave,noteFirstDefense,persist,resume,rewardCheckpoint,trackBattleResult } from '../src/journey.ts';
import type { Game,Wing } from '../src/presentation.ts';

test('首次防守、败后重试、胜后领式与教程完成按真实关口记录，续行和重复确认都不重报',()=>{
  const events:{name:string;props:Record<string,unknown>}[]=[];
  let disk:typeof state|null=null,refuse=false;
  const w={progress:{load:()=>disk,save:(_slot:string,data:typeof state)=>{
    if(refuse)return false;
    disk=snapshot(data);return true;
  }},commercial:{track:(name:string,props:Record<string,unknown>)=>events.push({name,props})},
    ui:{toast(){}},text:(id:string)=>id,scenes:{goto:async()=>{}}} as unknown as Wing;
  const g={} as Game;
  const names=()=>events.map(e=>e.name);
  enter();begin(g,w);
  assert.deepEqual(events[0],{name:'level_start',props:{level:1,boss:catalog.bosses[0].id,seconds:0,score:0}});
  enter();resume(g,w);
  assert.deepEqual(names(),['level_start']);
  enter();
  noteFirstDefense(w,step(state,{dodge:true}));
  assert.equal(events.at(-1)?.props.step,'first_defense');
  assert.equal(events.at(-1)?.props.seconds,state.frame/catalog.duelRules[0].fps);
  assert.ok(disk && restore(disk,state));
  noteFirstDefense(w,[{kind:'block'}]);
  state.playerHp=0;
  assert.ok(step(state).some(e=>e.kind==='lose'));trackBattleResult(w,false);persist(w);
  assert.equal(events.at(-1)?.props.result,'lost');
  resume(g,w);enter();
  assert.equal(state.frame,0);assert.equal(state.tutorialDefense,true);
  noteFirstDefense(w,step(state,{dodge:true}));
  assert.deepEqual(names(),['level_start','tutorial_step','level_lose','level_start']);
  state.bossPhase=2;state.bossHp=0;
  assert.ok(step(state).some(e=>e.kind==='reward'));
  const checkpoint=()=>rewardCheckpoint(w,()=>trackBattleResult(w,true));
  refuse=true;assert.equal(checkpoint().record(),false);
  refuse=false;assert.ok(checkpoint().record());
  const form=formChoices(state)[0].id,seconds=state.frame/catalog.duelRules[0].fps;
  assert.ok(disk && restore(disk,state));assert.ok(checkpoint().record());
  assert.deepEqual(events.at(-1),{name:'level_win',props:{
    level:1,boss:state.bossId,seconds,score:1,result:'won'
  }});
  refuse=true;assert.equal(learnAndSave(w,form),false);
  refuse=false;assert.ok(learnAndSave(w,form));
  assert.ok(disk && restore(disk,state));assert.equal(learnAndSave(w,form),false);
  fightNext(w);enter();noteFirstDefense(w,step(state,{dodge:true}));
  assert.deepEqual(names(),['level_start','tutorial_step','level_lose','level_start','level_win','upgrade','tutorial_step','tutorial_complete','level_start']);
  assert.deepEqual(events.at(-2)?.props,{level:1,boss:catalog.bosses[0].id,seconds,score:1,form,forms:1});
  assert.deepEqual(events.at(-1)?.props,{level:2,boss:catalog.bosses[1].id,seconds:0,score:1});
});
