import { answer } from '../src/feedback.ts'
import { buildCounter, type CounterActions } from '../src/scenes/counter.ts'
import { deliveryCells } from '../src/rules/orders.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, data } from './market-fixture.ts'
import { act, canDeliver, tick } from '../src/rules.ts'

test('only complete, current tickets consume board stock and pay once', () => {
  const s = fresh()
  const ticket = s.order.ticket
  const original = [...s.board]
  assert.equal(act(s,data,{type:'deliver',ticket}).reason,'err_missing')
  assert.deepEqual(s.board,original)
  act(s,data,{type:'drop',from:30,to:31})
  act(s,data,{type:'stock',from:31})
  act(s,data,{type:'generate'})
  assert.equal(canDeliver(s,data),true)
  assert.equal(act(s,data,{type:'deliver',ticket}).gold,48)
  assert.equal(s.board.filter(Boolean).length,0)
  assert.equal(s.stalls.west.item,'A3')
  assert.equal(s.gold,48)
  assert.equal(s.xp,8)
  assert.equal(s.deliveredOrders,1)
  assert.equal(act(s,data,{type:'deliver',ticket}).reason,'err_ticket')
  assert.equal(s.gold,48)
  assert.equal(s.ordersByStall.west,undefined)
  tick(s,data,30000)
  assert.equal(s.ordersByStall.west.id,'west02')
})

test('counter display does not fill a customer ticket', () => {
  const s = fresh()
  s.stalls.west.item='A3'
  s.board.fill(null)
  s.board[0]='A1'
  assert.equal(canDeliver(s,data),false)
  assert.equal(act(s,data,{type:'deliver',ticket:s.order.ticket}).ok,false)
  assert.equal(s.board[0],'A1')
})

test('the painted saucers follow the exact order through a move, extra stock and a completed sale',()=>{
  const s=fresh()
  const ticket=s.order.ticket
  s.board.fill(null)
  s.board[30]='A2'
  assert.equal(deliveryCells(s,data,ticket),null)
  s.board[32]='A2'
  s.board[2]=s.board[28]='A1'
  const before=structuredClone(s)
  assert.deepEqual(deliveryCells(s,data,ticket),[2,30])
  assert.deepEqual(s,before)
  assert.ok(act(s,data,{type:'drop',from:2,to:41}).ok)
  const preview=deliveryCells(s,data,ticket)
  assert.deepEqual(preview,[28,30])
  const receipt=act(s,data,{type:'deliver',ticket})
  assert.deepEqual(receipt.served?.map(row=>row.cell),preview)
  assert.equal(s.board[32],'A2')
  assert.equal(s.board[41],'A1')
  assert.equal(deliveryCells(s,data,ticket),null)
})

test('serving releases only the paid square and skips the empty Serve button in both directions',()=>{
  // Run the counter's input and order rules without mounting artwork.
  const pen:object=new Proxy({},{get:()=>()=>pen})
  const noop=()=>{}
  const sceneResources:{dispose():void}[]=[]
  let claims=0
  let keys:string[]=[]
  const game={
    world:{},reducedMotion:true,scope:{signal:{},use:noop},sfx:{play:noop},
    keys:{claim:(key:string)=>{assert.equal(key,'Tab');claims++;return ()=>{claims--}},down:(key:string)=>keys.includes(key),pressed:(...names:string[])=>names.some(k=>keys.includes(k))},
    sprite:(_draw:unknown,parent:object)=>({parent,graphics:pen}),button:()=>({label:{},graphics:pen}),
    text:(text:string)=>({text,width:1}),rect:noop,onTap:noop,gestures:noop,toFront:noop
  } as unknown as Parameters<typeof buildCounter>[0]
  const wing={
    language:'en',settings:{values:{}},scenes:{current:'market',scope:{use:(item:{dispose():void})=>sceneResources.push(item)}},text:(key:string)=>key,
    slot2d:()=>({}),tag:noop,asset:noop
  } as unknown as Parameters<typeof buildCounter>[1]
  // The ticket takes cell 2. Cell 3 holds a spare, and 4 is an intentional empty target.
  for(const [selected,kept,landing] of [[2,-1,0],[3,3,0],[4,4,4]]){
    const s=fresh()
    s.board[2]=s.board[3]='A1'
    const api:CounterActions={act:action=>act(s,data,action),open:page=>assert.fail('Unexpected page: '+page),start:noop}
    const counter=buildCounter(game,wing,s,data,api,false,selected)
    const press=(...input:string[])=>{keys=input;counter.update(.016)}
    press('tab')
    press('enter')
    assert.equal(s.deliveredOrders,1)
    assert.equal(counter.boardFocus().selected,kept)
    assert.equal(counter.boardFocus().usingKeys,false)
    press('enter')
    assert.equal(counter.boardFocus().selected,kept)
    press('tab')
    press('pad:a')
    assert.equal(s.board[landing],'A1')
    assert.equal(s.prepEnergySpent,1)
    if(selected===2){
      assert.equal(counter.boardFocus().selected,-1)
      press('pad:l1')
      press('enter')
      assert.equal(counter.boardFocus().selected,2)
    }
    assert.equal(claims,1)
    for(const resource of sceneResources.splice(0)) resource.dispose()
    assert.equal(claims,0)
  }
})

test('calm delivery keeps the level message above both rewards for the entire rise',()=>{
  const s=fresh()
  s.board[0]='A1'
  const sale=act(s,data,{type:'deliver',ticket:s.order.ticket})
  const rows=new Map<string,{y:number;rise:number}>()
  const game={reducedMotion:true,sfx:{play:()=>{}}} as Parameters<typeof answer>[0]
  const wing={
    language:'en',scenes:{current:'market'},text:(key:string)=>key,
    juice:{popup:(_x:number,y:number,key:string,{rise}:{rise:number})=>rows.set(key,{y,rise})}
  } as unknown as Parameters<typeof answer>[1]
  answer(game,wing,data,sale)
  const lights=rows.get('marketLights')!
  assert.ok(lights.rise>0)
  for(const key of ['counter.experience','+48']){
    const reward=rows.get(key)!
    assert.equal(reward.rise,lights.rise)
    assert.ok(reward.y-lights.y>=22)
  }
})
