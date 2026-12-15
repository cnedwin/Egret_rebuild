import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, tick } from '../src/rules.ts'
import { restoreState, type Guest } from '../src/state.ts'
import { keeperOffsetX, residentMotion } from '../src/resident-motion.ts'

const sample=(guest:Guest,ms:number,calm=false)=>residentMotion(guest,ms,ms/1000,data.economy.walkSpeed,calm)

test('the vertical first step keeps the boatman facing the counter; the parcel lands before he walks away',()=>{
  const state=fresh()
  const guest=state.guests[0]
  assert.equal(sample(guest,0).parcelAlpha,0)
  act(state,data,{type:'generate'})
  act(state,data,{type:'deliver',ticket:1})
  assert.equal(guest.phase,'leaving')
  const offer=sample(guest,0)
  tick(state,data,180)
  assert.equal(guest.direction,1) // The vertical leg has equal path x coordinates.
  const thanks=sample(guest,state.streetMs)
  assert.equal(thanks.facing,-1)
  assert.ok(thanks.angle < -3 && thanks.keeperBow>0)
  assert.ok(thanks.parcelX>offer.parcelX && thanks.parcelX<0)
  tick(state,data,800)
  const carried=sample(guest,state.streetMs)
  assert.equal(carried.facing,-1)
  assert.equal(carried.parcelAlpha,1)
  assert.ok(carried.parcelX<0 && carried.parcelY>thanks.parcelY)
  assert.equal(carried.keeperBow,0)
  assert.equal(carried.joy,0)
})

test('the keeper offers first, then releases the parcel into the boatman’s hand before the turn',()=>{
  const state=fresh(),guest=state.guests[0]
  act(state,data,{type:'generate'})
  act(state,data,{type:'deliver',ticket:1})
  const offer=sample(guest,96),bow=sample(guest,176),release=sample(guest,288)
  assert.ok(offer.keeperBow>bow.keeperBow && bow.keeperBow>release.keeperBow)
  assert.ok(bow.angle<offer.angle && bow.angle<release.angle)
  assert.ok(offer.parcelX<bow.parcelX && bow.parcelX<release.parcelX)
  // Leave time to see the parcel between both hands, even at 30 fps.
  assert.ok(Math.abs(sample(guest,112).parcelX-sample(guest,160).parcelX)<.6)
  // Stay within reach through the catch, then draw the steamer back.
  assert.ok(sample(guest,224).keeperBow>0 && release.keeperBow<0)
  // The knot hangs below the painted knuckles, 8 units left of centre.
  assert.ok(Math.abs(release.parcelX+8)<=1 && release.parcelY > -14)
  // After the exchange the 15-unit parcel must clear the apron. Allow for
  // rotation and the apron edge 16 units to the right of the keeper's feet.
  const stall=data.street.stalls.find(s=>s.id===guest.stall)!
  const apronRight=stall.x+keeperOffsetX+16
  for(let ms=224;ms<=336;ms+=16){
    tick(state,data,ms)
    const left=guest.x+sample(guest,state.streetMs).parcelX-8
    assert.ok(left-apronRight>=2,`parcel crowds the apron at ${ms} ms`)
  }
  assert.equal(release.parcelAlpha,1)
})

test('a rightward departure transfers the parcel across the chest instead of teleporting it',()=>{
  const guest:Guest={...fresh().guests[0],phase:'leaving',entry:'west',id:'bookbinder',direction:1}
  assert.equal(sample(guest,80).facing,-1)
  assert.equal(sample(guest,600).facing,1)
  let previous=sample(guest,0)
  for(let ms=16;ms<=800;ms+=16){
    const next=sample(guest,ms)
    assert.ok(Math.abs(next.parcelX-previous.parcelX)<3)
    previous=next
  }
  assert.ok(previous.parcelX>0)
})

test('walking depends on distance; restored motion does not replay a handoff or accumulate a new gait',()=>{
  const state=restoreState({...fresh(),xp:8},data)
  tick(state,data,4500)
  const guest=state.guests.find(g=>g.phase==='approaching')!
  const before=structuredClone(guest)
  const pose=sample(guest,state.streetMs)
  assert.equal(pose.parcelAlpha,0)
  assert.equal(pose.keeperBow,0)
  assert.deepEqual(pose,sample(restoreState(state,data).guests.find(g=>g.id===guest.id)!,state.streetMs))
  assert.deepEqual(guest,before)
  assert.notDeepEqual(pose,sample({...guest,id:'courier'},state.streetMs))
  assert.notDeepEqual(sample(fresh().guests[0],100),sample(fresh().guests[0],520))
})

test('calm keeps the parcel readable without a bounce, a gesture or a delayed reveal',()=>{
  const guest:Guest={...fresh().guests[0],phase:'leaving'}
  const still=sample(guest,0,true)
  assert.deepEqual(sample(guest,760,true),still)
  assert.equal(still.parcelAlpha,1)
  assert.equal(still.joy+still.keeperBow,0)
  assert.equal(still.angle,0)
  assert.equal(still.lift,0)
})

test('the reaction rises through the fade and the parcel reaches each painted grip',()=>{
  const guest:Guest={...fresh().guests[0],phase:'leaving'}
  const peak=sample(guest,350), fading=sample(guest,530)
  assert.ok(peak.joy>fading.joy && fading.joy>0)
  assert.ok(peak.joyLift<fading.joyLift)
  const hand=sample({...guest,id:'courier'},850,true)
  const basket=sample({...guest,id:'papercutter'},850,true)
  assert.ok(hand.parcelY<basket.parcelY)
  const added=sample({...guest,id:'visitor'},850)
  assert.ok(Object.values(added).every(Number.isFinite))
})
