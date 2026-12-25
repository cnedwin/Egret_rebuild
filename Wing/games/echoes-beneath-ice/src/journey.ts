import { clearPlacements, type Game, type Wing } from './presentation.ts';
import { fresh, restore, snapshot, state, type GameState } from './state.ts';
import { retryDuel,enterNextDuel,chooseForm } from './campaign.ts';
import { catalog } from './data.ts';
import type { CombatEvent } from './duelInput.ts';

type ScreenName = 'title'|'arena'|'chart'|'folio'|'reward'|'end';
let retire:(()=>void)|undefined;
let navigating=false;
export let backTo:ScreenName='title';
export let browsingChart=false;
let firstInput:{x?:number;z?:number;light?:boolean;heavy?:boolean;dodge?:boolean;guard?:boolean}|undefined;

export function enter(dispose?:()=>void) {
  retire?.();
  retire=dispose;
  clearPlacements();
  navigating=false;
}
export function go(w:Wing,id:ScreenName,browse=false) {
  if(navigating) return;
  navigating=true;
  browsingChart=id==='chart' && browse;
  retire?.();
  retire=undefined;
  void w.scenes.goto(id).catch(()=>{navigating=false;});
}
export function persist(w:Wing) {
  if(state.practice)return true;
  return w.progress.save('auto',snapshot(state));
}

function levelMetrics() {
  return {level:state.bossIndex+1, boss:state.bossId, seconds:state.frame/catalog.duelRules[0].fps,
    score:state.defeatedBossIds.length};
}
export function shoreCount(w:Wing,n:number){
  return w.language==='zh'?new Intl.NumberFormat('zh-Hans-u-nu-hanidec').format(n):String(n);
}
export function trackBattleResult(w:Wing,won:boolean) {
  w.commercial.track(state.practice?'practice_result':won?'level_win':'level_lose',{
    ...levelMetrics(),result:won?'won':'lost'
  });
}
export function noteFirstDefense(w:Wing,events:CombatEvent[]) {
  if(state.practice || state.bossIndex!==0 || state.tutorialDefense ||
      !events.some(e=>e.kind==='block'||e.kind==='dodge'||e.kind==='parry'))return;
  state.tutorialDefense=true;
  if(!persist(w)){state.tutorialDefense=false;return;}
  w.commercial.track('tutorial_step',{...levelMetrics(),step:'first_defense'});
}

export function duelPauseItems(g:Game,w:Wing) {
  const leave=state.practice ? {
    text:w.text('leavePractice'),leave:true,
    async tap(){
      if(g.asking)return;
      w.pause.close();
      const leaveNow=await g.confirm(w.text('leavePracticeNote',{n:shoreCount(w,state.learnedForms.length)}),{
        title:w.text('leavePractice'),yes:w.text('leavePractice'),no:w.text('keepPracticing')
      });
      if(leaveNow && w.scenes.current==='arena')go(w,'title');
    }
  } : {
    text:w.text('saveReturn'),leave:true,
    tap(){
      if(!persist(w)){w.ui.toast(w.text('saveFailed'));return;}
      g.sfx.play('save');w.pause.close();go(w,'title');
    }
  };
  return [leave,{text:w.text('chart'),tap(){
    if(!persist(w)){w.ui.toast(w.text('saveFailed'));return;}
    w.pause.close();readPage(w,'chart','arena');
  }}];
}
/**
 * The pause menu while the winning blow's reward is not yet written: one way back to the shore, which writes it first.
 * Wing's own Title screen leaves without saving, and an item marked `leave` takes its place. A refused write is said
 * plainly and keeps the player where they are, to try again from here or from the panel.
 */
export function rewardPauseItems(g:Game,w:Wing,reward:{record():boolean}) {
  return [{text:w.text('saveReturn'),leave:true,tap(){
    if(!reward.record()){w.ui.toast(w.text('saveFailed'));return;}
    g.sfx.play('save');w.pause.close();go(w,'title');
  }}];
}
/** 裁决已留下岸印和待领剑谱。重试只写这一份结果，成功后才报胜。 */
export function rewardCheckpoint(w:Wing,onSaved:()=>void) {
  return {
    get saved(){return state.victoryRecorded;},
    record(){
      if(state.campaignStage!=='reward'||!state.pendingReward)return false;
      if(state.victoryRecorded)return true;
      state.victoryRecorded=true;
      if(!persist(w)){state.victoryRecorded=false;return false;}
      onSaved();
      return true;
    }
  };
}
function commit(w:Wing,next:GameState) {
  if(!w.progress.save('auto',next)){
    w.ui.toast(w.text('saveFailed'));
    return false;
  }
  Object.assign(state,next);
  return true;
}
export function learnAndSave(w:Wing,id:string) {
  const next=snapshot(state);
  if(!chooseForm(next,id) || !commit(w,next))return false;
  const props={...levelMetrics(),form:id,forms:state.learnedForms.length};
  w.commercial.track('upgrade',props);
  if(state.learnedForms.length===1){
    w.commercial.track('tutorial_step',{...props,step:'first_form'});
    w.commercial.track('tutorial_complete',props);
  }
  return true;
}
export function fightNext(w:Wing) {
  if(navigating || state.campaignStage!=='travel')return;
  const next=snapshot(state);
  if(!enterNextDuel(next)||!commit(w,next))return;
  w.commercial.track('level_start',levelMetrics());
  go(w,'arena');
}
export function retry(w:Wing) {
  if(navigating)return;
  const next=snapshot(state);
  if(!retryDuel(next)||!commit(w,next))return;
  w.commercial.track('level_start',levelMetrics());
  go(w,'arena');
}
export function begin(g:Game,w:Wing,input=firstInput) {
  if(navigating) return;
  const previous=w.progress.load<{seed:number}>('auto');
  const seed=w.autoplay?17:1+(Number.isInteger(previous?.seed)?previous.seed>>>0:0)%12;
  if(!commit(w,fresh(seed)))return;
  firstInput=input;
  w.commercial.track('level_start',levelMetrics());
  go(w,'arena');
}
export function takeFirstInput() {
  const input=firstInput;
  firstInput=undefined;
  return input;
}
export function resume(g:Game,w:Wing) {
  if(navigating) return;
  const raw=w.progress.load('auto');
  if(!raw || !restore(raw,state)) {begin(g,w);return;}
  if(state.outcome==='lost') {retry(w);return;}
  if(state.campaignStage==='reward' && !state.victoryRecorded){go(w,'arena');return;}
  if(state.campaignStage==='travel')backTo='title';
  go(w,state.campaignStage==='travel'?'chart':state.campaignStage==='reward'?'reward':state.campaignStage==='ending'?'end':'arena');
}
export function readPage(w:Wing,page:'chart'|'folio',origin:ScreenName) {
  backTo=origin;
  go(w,page,true);
}
