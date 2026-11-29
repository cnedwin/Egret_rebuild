// SPDX-License-Identifier: Apache-2.0
// Included only by the explicitly prepared diagnostic game.
import {createIntentDriver,tapFullButton} from './full-test-driver.mjs';

export const playtestKey='snow-temple-device-playtest';
const prefix='snow-temple-playtest/';
const savedKeys=['snow-temple-progress','snow-temple-native-settings','snow-temple-native-campaign'];
export function isolatedStorage(storage) {
  for (const key of savedKeys) storage.removeItem(prefix+key);
  return {getItem:key=>storage.getItem(prefix+key),setItem:(key,v)=>storage.setItem(prefix+key,v),
    removeItem:key=>storage.removeItem(prefix+key)};
}

// The real scene calls advance once per new drawable index. Holds only repeat
// the real game state to leave a screenshot window, without advancing rules.
export function playtestRoute(app,storage,botFactory) {
  const rows=[], seen=new Set(), counts={down:0,move:0,up:0,cancel:0};
  const receipt={schemaVersion:2,seed:4,status:'ready',inputSource:'Original test player through the production logical touch controls',
    contacts:counts,manualContacts:0,playFrames:0,sceneCaptures:0,startedAt:new Date().toISOString(),milestones:rows};
  let driver,dispatch,ownInput=false,hold=60,phase='start',dirty=true,previousFrame;
  const hands={get game(){return app.game;},model:()=>app.model(),
    input(e) {ownInput=true;try{dispatch(e);}finally{ownInput=false;}}};
  function publish() {storage.setItem(playtestKey,JSON.stringify(receipt)); dirty=false;}
  function mark(id,freeze=0) {
    if (seen.has(id)) return;
    seen.add(id);
    const g=app.game;
    const entryLoadout=id==='rematch-start' || id==='tier2-boss1'
      ? {will:g.hero.will,power:g.hero.power,coins:g.coins,bag:{...g.bag},boons:[...g.boons],tier:g.tier}
      : undefined;
    rows.push({id,loadout:entryLoadout,climbAvailable:app.model().buttons.some(b=>b.id==='climb'),frame:receipt.sceneCaptures+1,at:new Date().toISOString(),holdFrames:freeze,screen:app.screen,
      stage:g.stage,tier:g.tier,party:g.party+1,mode:g.mode,wave:g.wave,heroHp:g.hero.hp,bossHp:g.boss.hp,
      bossMax:g.boss.maxHp,bossPhase:g.boss.phase,bossState:g.boss.state,over:g.over,
      unlocked:app.progress.open,mark:app.progress.marks[g.tier]??null,bestWave:app.progress.wave});
    hold=Math.max(hold,freeze); dirty=true;
  }
  function start(action,next) {
    tapFullButton(hands,action);
    phase=next;driver=createIntentDriver(hands,botFactory());mark(next+'-start');
  }
  function advance() {
    if (['passed','failed'].includes(receipt.status)) return [];
    if (hold>0) {hold--;return [];}
    if (phase==='start') {receipt.status='running'; start('chapter','tier1');return [];}
    if (app.screen==='result') {
      if (phase==='tier1') start('climb','tier2');
      else if (phase==='tier2') {
        receipt.rematchProgressBefore=JSON.parse(storage.getItem(prefix+'snow-temple-progress')).data;
        start('temple','rematch');
      } else if (phase==='rematch') { tapFullButton(hands,'title'); start('yard','yard'); }
      return [];
    }
    driver.input();
    const events=app.advance(),g=app.game;
    receipt.playFrames++;
    if (app.screen==='result') driver.release();
    if (receipt.playFrames>110000) throw Error('The original controls did not finish this route within 110000 play frames');
    if (phase==='yard') {
      if (g.wave>0) mark('yard-wave'+g.wave,g.wave===8?240:0);
      if (app.screen==='result') {
        mark('yard-over');
        receipt.savedProgress=JSON.parse(storage.getItem(prefix+'snow-temple-progress')).data;
        receipt.status='passed';receipt.finishedAt=new Date().toISOString();
      }
    } else {
      if (phase!=='rematch') {
        if (g.party===1) mark(phase+'-party2',phase==='tier1'?120:0);
        if (g.stage==='gate') mark(phase+'-gate');
      }
      if (g.stage==='boss') mark(phase+'-boss'+g.boss.phase,180);
      if (app.screen==='result') {
        if (phase==='rematch') receipt.rematchProgressAfter=JSON.parse(storage.getItem(prefix+'snow-temple-progress')).data;
        mark(phase+'-clear',240);
      }
    }
    if (receipt.playFrames%600===0) dirty=true;
    return events;
  }
  publish();
  return {
    get game(){return app.game;},get screen(){return app.screen;},
    model:()=>app.model(),touches:()=>app.touches(),drainUi:()=>app.drainUi(),pause:()=>app.pause(),resume:()=>app.resume(),
    advance,input(e){if(ownInput)counts[e.type]++;else receipt.manualContacts++;app.input(e);},
    bind(send){dispatch=send;},
    captured(frame){if(frame!==previousFrame){receipt.sceneCaptures++;previousFrame=frame;}if(dirty)publish();},
    fail(error){receipt.status='failed';receipt.error=String(error?.message??error).slice(0,300);publish();}
  };
}
