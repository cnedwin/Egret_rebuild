import test from 'node:test'
import assert from 'node:assert/strict'
import { act, canDeliver, nextOpeningAction, tick } from '../src/rules.ts'
import { planPrep } from '../src/rules/prep.ts'
import { prepLanding } from '../src/rules/board.ts'
import { ticketPool } from '../src/rules/progression.ts'
import { restoreState, snapshotForSave } from '../src/state.ts'
import { data, fresh } from './market-fixture.ts'

function afterBreakfast(seed=1) {
  const s=fresh(seed)
  for(let i=0;i<data.tutorial.length;i++){
    assert.equal(planPrep(s,data),null)
    const action=nextOpeningAction(s,data)!
    const before=[...s.board]
    const result=act(s,data,action)
    assert.ok(result.ok)
    if(action.type==='deliver'){
      assert.deepEqual(result.served,before.flatMap((item,cell)=>item?[{cell,item}]:[]))
      assert.equal(act(s,data,action).served,undefined)
    }
  }
  assert.equal(s.deliveredOrders,1)
  return s
}

test('the optional parcel fits both real menus without drawing a ticket or changing a restored street',()=>{
  const seen=new Set<string>()
  for(const seed of [1,1024,2000,4096]){
    const s=afterBreakfast(seed)
    const before=structuredClone(s)
    assert.deepEqual(ticketPool(s,data,'west').map(o=>o.id),['west02','west03'])
    assert.deepEqual(planPrep(s,data),{waiting:true,target:'A2',remaining:2,step:{type:'generate',chain:'A'}})
    assert.deepEqual(s,before)
    const restored=restoreState(JSON.parse(JSON.stringify(snapshotForSave(s,data))),data)
    for(const state of [s,restored]){
      for(const at of [62,61]){
        assert.equal(prepLanding(state,at),at)
        const hint=planPrep(state,data,at)!
        assert.equal(hint.step?.type,'generate')
        const cost=state.energy
        assert.equal(act(state,data,{type:'generate',at}).to,at)
        assert.equal(state.energy,cost-1)
        assert.equal(prepLanding(state,at),0)
      }
      const pair=planPrep(state,data,62)!
      assert.deepEqual(pair.step,{type:'drop',from:62,to:61,expected:'A1'})
      assert.equal(act(state,data,pair.step!).kind,'merge')
      assert.deepEqual(planPrep(state,data),{waiting:true,target:'A2',remaining:0,step:null})
      assert.equal(state.energy,37)
      tick(state,data,30000)
      assert.ok(!planPrep(state,data)?.waiting)
      assert.ok(data.orders[state.order.id].needs.some(n=>n.item==='A2'))
      seen.add(state.order.id)
    }
    tick(before,data,30000)
    assert.deepEqual(s.ordersByStall,before.ordersByStall)
    assert.equal(s.orderRng,before.orderRng)
    assert.deepEqual(s.guests,before.guests)
    assert.deepEqual(s,restored)
  }
  assert.deepEqual(seen,new Set(['west02','west03']))
})

test('skip speculative work without a shared need, enough space and energy, or an enabled guide',()=>{
  const s=afterBreakfast()
  const changed={...data,orders:{...data.orders,west03:{...data.orders.west03,needs:[{item:'A3',qty:1}]}}}
  assert.equal(planPrep(s,changed),null)
  s.tutorialHidden=true
  assert.equal(planPrep(s,data),null)
  s.tutorialHidden=false
  s.energy=1
  assert.equal(planPrep(s,data),null)
  s.energy=2
  s.board.fill('A3')
  s.board[4]=null
  assert.equal(planPrep(s,data),null)
  s.board[3]='A1'
  assert.equal(planPrep(s,data)?.remaining,1)
  s.board[4]='A1'
  s.energy=0
  assert.equal(planPrep(s,data)?.step?.type,'drop')
  s.stalls.middle={item:null,grade:1}
  assert.equal(planPrep(s,data),null)
})

test('an exact serving is kept even when the same ingredient appears in several need rows',()=>{
  const s=afterBreakfast()
  tick(s,data,30000)
  const order=data.orders[s.order.id]
  const changed={...data,orders:{...data.orders,[order.id]:{...order,needs:[
    {item:'A1',qty:1},{item:'A2',qty:1},{item:'A1',qty:1}
  ]}}}
  s.board.splice(0,3,'A1','A1','A1')
  assert.equal(planPrep(s,changed)?.remaining,1)
  s.board[3]='A1'
  const step=planPrep(s,changed,3)!.step!
  assert.equal(step.type,'drop')
  assert.ok(act(s,changed,step).ok)
  assert.deepEqual(s.board.slice(0,4),['A1','A1','A2',null])
  assert.ok(canDeliver(s,changed))
  assert.equal(planPrep(s,changed),null)
})

test('all 18 tickets can be filled one requested action at a time at exact ingredient cost',()=>{
  for(const order of Object.values(data.orders)){
    const s=restoreState({...afterBreakfast(),xp:data.levels.at(-1)!.xp},data)
    tick(s,data,60000)
    const ticket=s.ordersByStall[order.stall]
    ticket.id=order.id
    assert.ok(act(s,data,{type:'selectOrder',stall:order.stall}).ok)
    const before=s.energy
    const total=order.needs.reduce((sum,n)=>sum+n.qty*2**(data.items[n.item].tier-1),0)
    for(let i=0;i<total*2+3 && !canDeliver(s,data);i++){
      const snapshot=structuredClone(s)
      const hint=planPrep(s,data)
      assert.deepEqual(s,snapshot)
      assert.ok(hint && !hint.waiting && hint.step,order.id)
      const step=hint.step
      if(step.type==='generate')assert.equal(step.chain,s.activeChain)
      assert.ok(act(s,data,step).ok,order.id)
      assert.equal(s.energy,snapshot.energy-Number(step.type==='generate'))
    }
    assert.equal(s.energy,before-total,order.id)
    assert.equal(planPrep(s,data),null)
    assert.ok(canDeliver(s,data),order.id)
    assert.equal(s.deliveredOrders,1)
    const paid=act(s,data,{type:'deliver',ticket:ticket.ticket})
    assert.equal(paid.gold,order.gold)
    assert.equal(paid.served?.length,order.needs.reduce((n,r)=>n+r.qty,0))
    assert.ok(s.board.every(id=>id===null))
  }
})
