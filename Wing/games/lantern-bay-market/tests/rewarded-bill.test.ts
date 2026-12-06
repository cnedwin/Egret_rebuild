import assert from 'node:assert/strict'
import test from 'node:test'
import { createBillVideo,hasRewardedPlacement } from '../src/rewarded-bill.ts'
import { act } from '../src/rules.ts'
import { restoreState,snapshotForSave } from '../src/state.ts'
import { data,fresh } from './market-fixture.ts'

function reopen(){
  const s=fresh()
  act(s,data,{type:'drop',from:30,to:31})
  act(s,data,{type:'stock',from:31})
  return restoreState(snapshotForSave(s,data),data,9*3600000)
}
type Callbacks={onReward:()=>void;onSkip:()=>void}

test('an unfinished, skipped or unavailable video preserves the entire ordinary eight-hour bill',()=>{
  for(const outcome of ['skip','interrupted','no fill']){
    const state=reopen(),video=createBillVideo()
    const id=state.pendingBills[0].id
    let callbacks:Callbacks
    const claimTwice=()=>act(state,data,{type:'claimOffline',billId:id,multiplier:2})
    video.watch(id,args=>{
      callbacks=args
      if(outcome==='no fill')throw new Error('no inventory')
      if(outcome==='skip')args.onSkip()
    },claimTwice)
    assert.equal(video.state(id),outcome==='interrupted'?'watching':'unavailable')
    assert.equal(state.gold,0)
    assert.equal(act(state,data,{type:'claimOffline',billId:id,multiplier:1}).gold,2880)
    video.reset()
    callbacks!.onReward()
    assert.equal(state.offlineGoldClaimed,2880)
  }
})

test('a completion pays double once and a late callback from a previous attempt pays nothing',()=>{
  const state=reopen(),video=createBillVideo(),id=state.pendingBills[0].id
  let first:Callbacks,second:Callbacks
  const reward=()=>act(state,data,{type:'claimOffline',billId:id,multiplier:2})
  video.watch(id,callbacks=>{first=callbacks},reward)
  video.watch(id,()=>assert.fail('duplicate video opened'),reward)
  first!.onSkip()
  video.watch(id,callbacks=>{second=callbacks},reward)
  first!.onReward()
  assert.equal(state.gold,0)
  second!.onReward()
  second!.onReward()
  assert.equal(state.gold,5760)
  assert.equal(state.pendingBills.length,0)
})

test('standalone export without a rewarded-video provider leaves double collection unavailable',()=>{
  assert.equal(hasRewardedPlacement({__WING_INLINE_BOOT__:{}}),false)
  assert.equal(hasRewardedPlacement({__WING_INLINE_BOOT__:{},__WING_REWARDED_AD__:()=>{}}),true)
  assert.equal(hasRewardedPlacement({__WING_INLINE_BOOT__:{},__WING_WEAPP_REWARDED_AD__:()=>{}}),true)
})
