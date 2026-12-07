import test from 'node:test'
import assert from 'node:assert/strict'
import { data,fresh } from './market-fixture.ts'
import { act,canDeliver,tick } from '../src/rules.ts'
import { restoreState, type GameState } from '../src/state.ts'

function fillFor(s:GameState,serial:number) {
  const ticket=Object.values(s.ordersByStall).find(t=>t.ticket===serial)!
  const needs=data.orders[ticket.id].needs.flatMap(n=>Array(n.qty).fill(n.item))
  s.board.fill(null)
  needs.forEach((id,index)=>{s.board[index]=id})
}
test('deliver an unfocused serial without replacing another head, then reject a second redemption', () => {
  const s=restoreState({...fresh(),xp:80},data)
  tick(s,data,60000)
  const east=s.ordersByStall.east
  const west=s.ordersByStall.west
  act(s,data,{type:'selectOrder',stall:'middle'})
  const focus={...s.order}
  fillFor(s,east.ticket)
  assert.equal(canDeliver(s,data,east.ticket),true)
  assert.equal(canDeliver(s,data,west.ticket),false)
  assert.equal(act(s,data,{type:'deliver',ticket:east.ticket}).ok,true)
  assert.deepEqual(s.order,focus)
  assert.deepEqual(s.ordersByStall.west,west)
  assert.equal(s.ordersByStall.east,undefined)
  tick(s,data,s.clockMs+60000)
  assert.notEqual(s.ordersByStall.east.ticket,east.ticket)
  assert.equal(act(s,data,{type:'deliver',ticket:east.ticket}).reason,'err_ticket')
  assert.equal(canDeliver(s,data,east.ticket),false)
})
test('all eighteen ticket definitions appear, require available recipes and alternate whenever eligible', () => {
  const fixedXp={...data,orders:Object.fromEntries(Object.values(data.orders).map(o=>[o.id,{...o,xp:0}]))}
  const seen=new Set<string>()
  const customers=new Set<string>()
  for(const {xp} of data.levels) {
    const s=restoreState({...fresh(89),xp},fixedXp)
    tick(s,fixedXp,60000)
    for(let draw=0;draw<80;draw++) for(const [stall,t] of Object.entries(s.ordersByStall)) {
      seen.add(t.id)
      customers.add(t.customer)
      const heads=Object.values(s.ordersByStall)
      assert.equal(new Set(heads.map(head=>head.customer)).size,heads.length)
      const row=data.orders[t.id]
      assert.equal(row.stall,stall)
      assert.ok(row.minLevel<=s.marketLevel)
      assert.ok(row.needs.every(n=>data.chains[data.items[n.item].chain].minLevel<=s.marketLevel))
      fillFor(s,t.ticket)
      assert.ok(act(s,fixedXp,{type:'deliver',ticket:t.ticket}).ok)
      tick(s,fixedXp,s.clockMs+60000)
      const candidates=Object.values(data.orders).filter(o=>o.stall===stall && o.minLevel<=s.marketLevel && o.id!==data.economy.firstOrder)
      if(candidates.length>1) assert.notEqual(s.ordersByStall[stall].id,t.id)
    }
  }
  assert.deepEqual(seen,new Set(Object.keys(data.orders)))
  assert.equal(customers.size,Object.values(data.residents).filter(r=>r.customer).length)
})
test('save and reload preserves active chain, focused order, independent serials and subsequent draws', () => {
  const s=restoreState({...fresh(315),xp:240},data)
  tick(s,data,60000)
  act(s,data,{type:'selectChain',chain:'C'})
  act(s,data,{type:'selectOrder',stall:'east'})
  const clone=restoreState(JSON.parse(JSON.stringify(s)),data)
  for(let i=0;i<14;i++) {
    for(const current of [s,clone]) {
      tick(current,data,current.clockMs+60000)
      fillFor(current,current.order.ticket)
      act(current,data,{type:'deliver',ticket:current.order.ticket})
    }
    assert.deepEqual(s,clone)
  }
})

test('two open counters can both request the last sugar parcel, but only one may spend it', () => {
  const s=restoreState({...fresh(),xp:80},data)
  tick(s,data,60000)
  // Send-to-the-pier asks for A3 and B2; the pocket candy ticket asks for B1 and B2.
  s.ordersByStall.west.id='west04'
  s.ordersByStall.middle.id='middle01'
  s.board.fill(null)
  s.board.splice(0,3,'A3','B1','B2')
  const first=s.ordersByStall.west.ticket
  const second=s.ordersByStall.middle.ticket
  assert.equal(canDeliver(s,data,first),true)
  assert.equal(canDeliver(s,data,second),true)
  assert.equal(act(s,data,{type:'deliver',ticket:first}).gold,42)
  assert.equal(act(s,data,{type:'deliver',ticket:second}).reason,'err_missing')
  assert.equal(s.board[1],'B1')
  assert.equal(s.deliveredOrders,1)
})
